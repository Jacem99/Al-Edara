/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Core database abstraction contracts for Al-Edara.
 * Decouples data services and migrations from the underlying SQLite engine.
 */

export type SqlParam = string | number | boolean | null | undefined | Uint8Array;

export interface SqlRunResult {
  lastInsertRowId: number;
  changes: number;
}

export interface SqlStatementBatchItem {
  sql: string;
  params?: SqlParam[];
}

export interface AdapterWriteOptions {
  inActiveTransaction?: boolean;
}

export interface DbExecutor {
  query<T = Record<string, any>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  queryOne<T = Record<string, any>>(sql: string, params?: SqlParam[]): Promise<T | null>;
  run(sql: string, params?: SqlParam[]): Promise<SqlRunResult>;
  executeBatch(statements: SqlStatementBatchItem[]): Promise<SqlRunResult>;
  executeScript(sql: string): Promise<void>;
}

export interface TransactionRunner extends DbExecutor {
  readonly isTransaction: true;
}

export type TransactionFn = <T>(fn: (tx: TransactionRunner) => Promise<T>) => Promise<T>;

export interface DatabaseAdapter {
  readonly adapterName: string;
  readonly isNative: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  isOpen(): boolean;
  query<T = Record<string, any>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  run(sql: string, params?: SqlParam[], options?: AdapterWriteOptions): Promise<SqlRunResult>;
  executeBatch(
    statements: SqlStatementBatchItem[],
    options?: AdapterWriteOptions
  ): Promise<SqlRunResult>;
  executeScript(sql: string, options?: AdapterWriteOptions): Promise<void>;
  beginTransaction(): Promise<void>;
  commitTransaction(): Promise<void>;
  rollbackTransaction(): Promise<void>;
  isInTransaction(): Promise<boolean>;
  afterMutation?(): Promise<void>;
  exportBinary?(): Promise<Uint8Array>;
}

export interface MigrationDefinition {
  readonly version: number;
  readonly name: string;
  up(tx: TransactionRunner): Promise<void>;
}

export interface StructuredMigrationResult {
  fromVersion: number;
  toVersion: number;
  appliedVersions: number[];
  mutated: boolean;
}
