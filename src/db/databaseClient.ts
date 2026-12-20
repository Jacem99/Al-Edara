/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Engine-agnostic database client and DatabaseManager for Al-Edara.
 * Handles deduplicated initialization, FIFO write serialization,
 * structured transaction lifecycle management, and raw transaction SQL guards.
 */

import type {
  DatabaseAdapter,
  DbExecutor,
  SqlParam,
  SqlRunResult,
  SqlStatementBatchItem,
  TransactionRunner,
} from './types';

const FORBIDDEN_RAW_TX_REGEX =
  /^(?:BEGIN(?:\s+(?:DEFERRED|IMMEDIATE|EXCLUSIVE))?(?:\s+TRANSACTION)?|COMMIT(?:\s+TRANSACTION)?|END(?:\s+TRANSACTION)?|ROLLBACK(?:\s+TRANSACTION)?|SAVEPOINT\b|RELEASE(?:\s+SAVEPOINT)?)\b/i;

function stripLeadingSqlCommentsAndWhitespace(sql: string): string {
  let remaining = sql.trimStart();
  while (remaining.length > 0) {
    if (remaining.startsWith('--')) {
      const newlineIdx = remaining.indexOf('\n');
      remaining = newlineIdx === -1 ? '' : remaining.slice(newlineIdx + 1).trimStart();
    } else if (remaining.startsWith('/*')) {
      const closeIdx = remaining.indexOf('*/');
      remaining = closeIdx === -1 ? '' : remaining.slice(closeIdx + 2).trimStart();
    } else {
      break;
    }
  }
  return remaining;
}

function splitTopLevelSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = i + 1 < sql.length ? sql[i + 1] : '';

    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      current += ch;
      if (ch === '*' && next === '/') {
        current += next;
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (inSingleQuote) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i++;
      } else if (ch === "'") {
        inSingleQuote = false;
      }
      continue;
    }
    if (inDoubleQuote) {
      current += ch;
      if (ch === '"' && next === '"') {
        current += next;
        i++;
      } else if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      current += ch + next;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      current += ch + next;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      current += ch;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      current += ch;
      continue;
    }
    if (ch === ';') {
      if (current.trim().length > 0) {
        statements.push(current);
      }
      current = '';
      continue;
    }
    current += ch;
  }

  if (current.trim().length > 0) {
    statements.push(current);
  }

  return statements;
}

function assertNoRawTransactionControlSql(sql: string): void {
  const statements = splitTopLevelSqlStatements(sql);
  let insideTriggerBody = false;

  for (const rawStmt of statements) {
    const cleaned = stripLeadingSqlCommentsAndWhitespace(rawStmt);
    if (cleaned.length === 0) continue;

    if (insideTriggerBody) {
      // Allow inner trigger statements and closing END;
      if (/^END\b/i.test(cleaned)) {
        insideTriggerBody = false;
      }
      continue;
    }

    if (/^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i.test(cleaned)) {
      // If the trigger body opened a BEGIN block that did not close before the first ';',
      // stay inside the trigger body until the matching END;.
      if (/\bBEGIN\b/i.test(cleaned) && !/\bEND\s*$/i.test(cleaned)) {
        insideTriggerBody = true;
      }
      continue;
    }

    if (FORBIDDEN_RAW_TX_REGEX.test(cleaned)) {
      throw new Error(
        'Raw SQL transaction control statements (BEGIN/COMMIT/ROLLBACK/SAVEPOINT) are not allowed. Use dbTransaction(...) instead.'
      );
    }
  }
}

function assertValidRunResult(result: SqlRunResult | null | undefined, operation: string): SqlRunResult {
  if (
    !result ||
    typeof result.lastInsertRowId !== 'number' ||
    !Number.isFinite(result.lastInsertRowId) ||
    typeof result.changes !== 'number' ||
    !Number.isFinite(result.changes)
  ) {
    throw new Error(`Invalid SQL execution result returned by adapter during ${operation}.`);
  }
  return result;
}

export class DatabaseManager implements DbExecutor {
  private adapterFactory: (() => DatabaseAdapter | Promise<DatabaseAdapter>) | null = null;
  private adapter: DatabaseAdapter | null = null;
  private initPromise: Promise<DatabaseAdapter> | null = null;
  private writeQueueTail: Promise<void> = Promise.resolve();
  private syncTxDepth = 0;

  registerAdapterFactory(factory: () => DatabaseAdapter | Promise<DatabaseAdapter>): void {
    this.adapterFactory = factory;
    if (this.adapter && !this.adapter.isOpen()) {
      this.adapter = null;
      this.initPromise = null;
    }
  }

  getActiveAdapter(): DatabaseAdapter | null {
    return this.adapter;
  }

  async ensureInitialized(): Promise<DatabaseAdapter> {
    if (this.adapter && this.adapter.isOpen()) {
      return this.adapter;
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    if (!this.adapterFactory) {
      throw new Error(
        'No DatabaseAdapter factory registered in DatabaseManager. Ensure src/db/sqlite.ts is loaded before executing queries.'
      );
    }

    const factory = this.adapterFactory;
    this.initPromise = (async () => {
      try {
        const nextAdapter = await factory();
        await nextAdapter.open();
        if (!nextAdapter.isOpen()) {
          throw new Error(
            `DatabaseAdapter "${nextAdapter.adapterName}" did not report open state after open().`
          );
        }
        this.adapter = nextAdapter;
        return nextAdapter;
      } catch (err) {
        this.adapter = null;
        this.initPromise = null;
        throw err;
      }
    })();

    return this.initPromise;
  }

  private runSerializedWrite<T>(task: () => Promise<T>): Promise<T> {
    const execution = this.writeQueueTail.then(task, task);
    this.writeQueueTail = execution.then(
      () => undefined,
      () => undefined
    );
    return execution;
  }

  async query<T = Record<string, any>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const adapter = await this.ensureInitialized();
    return adapter.query<T>(sql, params);
  }

  async queryOne<T = Record<string, any>>(
    sql: string,
    params: SqlParam[] = []
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  async run(sql: string, params: SqlParam[] = []): Promise<SqlRunResult> {
    if (this.syncTxDepth > 0) {
      throw new Error(
        'Re-entrant dbRun() inside dbTransaction() callback is forbidden. Use tx.run() instead.'
      );
    }
    assertNoRawTransactionControlSql(sql);

    return this.runSerializedWrite(async () => {
      const adapter = await this.ensureInitialized();
      const result = assertValidRunResult(
        await adapter.run(sql, params, { inActiveTransaction: false }),
        'run'
      );
      await adapter.afterMutation?.();
      return result;
    });
  }

  async executeBatch(statements: SqlStatementBatchItem[]): Promise<SqlRunResult> {
    if (this.syncTxDepth > 0) {
      throw new Error(
        'Re-entrant dbExecuteBatch() inside dbTransaction() callback is forbidden. Use tx.executeBatch() instead.'
      );
    }
    for (const item of statements) {
      assertNoRawTransactionControlSql(item.sql);
    }
    if (statements.length === 0) {
      await this.ensureInitialized();
      return { lastInsertRowId: 0, changes: 0 };
    }

    return this.runSerializedWrite(async () => {
      const adapter = await this.ensureInitialized();
      const result = assertValidRunResult(
        await adapter.executeBatch(statements, { inActiveTransaction: false }),
        'executeBatch'
      );
      await adapter.afterMutation?.();
      return result;
    });
  }

  async executeScript(sql: string): Promise<void> {
    if (this.syncTxDepth > 0) {
      throw new Error(
        'Re-entrant executeScript() inside dbTransaction() callback is forbidden. Use tx.executeScript() instead.'
      );
    }
    assertNoRawTransactionControlSql(sql);

    return this.runSerializedWrite(async () => {
      const adapter = await this.ensureInitialized();
      await adapter.executeScript(sql, { inActiveTransaction: false });
      await adapter.afterMutation?.();
    });
  }

  async transaction<T>(fn: (tx: TransactionRunner) => Promise<T>): Promise<T> {
    if (this.syncTxDepth > 0) {
      throw new Error('Nested dbTransaction() calls are forbidden.');
    }

    return this.runSerializedWrite(async () => {
      const adapter = await this.ensureInitialized();
      if (await adapter.isInTransaction()) {
        throw new Error('Cannot start a new transaction while an adapter transaction is active.');
      }

      await adapter.beginTransaction();
      const active = await adapter.isInTransaction();
      if (!active) {
        throw new Error('Adapter failed to enter active transaction state after beginTransaction().');
      }

      let txOpen = true;
      const assertTxOpen = () => {
        if (!txOpen) {
          throw new Error('TransactionRunner used after transaction has already completed.');
        }
      };

      const tx: TransactionRunner = {
        isTransaction: true,
        query: <R = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
          assertTxOpen();
          return adapter.query<R>(sql, params);
        },
        queryOne: async <R = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
          assertTxOpen();
          const rows = await adapter.query<R>(sql, params);
          return rows.length > 0 ? rows[0] : null;
        },
        run: async (sql: string, params: SqlParam[] = []) => {
          assertTxOpen();
          assertNoRawTransactionControlSql(sql);
          return assertValidRunResult(
            await adapter.run(sql, params, { inActiveTransaction: true }),
            'tx.run'
          );
        },
        executeBatch: async (statements: SqlStatementBatchItem[]) => {
          assertTxOpen();
          for (const item of statements) {
            assertNoRawTransactionControlSql(item.sql);
          }
          return assertValidRunResult(
            await adapter.executeBatch(statements, { inActiveTransaction: true }),
            'tx.executeBatch'
          );
        },
        executeScript: async (sql: string) => {
          assertTxOpen();
          assertNoRawTransactionControlSql(sql);
          await adapter.executeScript(sql, { inActiveTransaction: true });
        },
      };

      let result: T;
      try {
        this.syncTxDepth++;
        let pending: Promise<T>;
        try {
          pending = fn(tx);
        } finally {
          this.syncTxDepth--;
        }
        result = await pending;

        await adapter.commitTransaction();
        if (await adapter.isInTransaction()) {
          throw new Error('Adapter transaction remained active after commitTransaction().');
        }
        txOpen = false;
      } catch (err) {
        txOpen = false;
        try {
          if (await adapter.isInTransaction()) {
            await adapter.rollbackTransaction();
          }
        } catch (rollbackErr) {
          console.error('Failed to rollback transaction cleanly:', rollbackErr);
        }
        throw err;
      }

      await adapter.afterMutation?.();
      return result;
    });
  }
}

export const databaseManager = new DatabaseManager();

export async function dbQuery<T = Record<string, any>>(
  sql: string,
  params: SqlParam[] = []
): Promise<T[]> {
  return databaseManager.query<T>(sql, params);
}

export async function dbQueryOne<T = Record<string, any>>(
  sql: string,
  params: SqlParam[] = []
): Promise<T | null> {
  return databaseManager.queryOne<T>(sql, params);
}

export async function dbRun(sql: string, params: SqlParam[] = []): Promise<SqlRunResult> {
  return databaseManager.run(sql, params);
}

export async function dbExecuteBatch(statements: SqlStatementBatchItem[]): Promise<SqlRunResult> {
  return databaseManager.executeBatch(statements);
}

export async function dbTransaction<T>(
  fn: (tx: TransactionRunner) => Promise<T>
): Promise<T> {
  return databaseManager.transaction(fn);
}
