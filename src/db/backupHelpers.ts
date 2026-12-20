/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure, engine-agnostic backup/restore helpers shared by Web (sql.js) and
 * Native Android (NativeSqliteAdapter). Handles allowlisted table ordering,
 * column validation, pre-v3 backup detection, and safe HR table preservation.
 */

import {
  ALL_BACKUP_TABLES,
  HR_OPTIONAL_STAFF_TEAM_FK_TABLES,
  HR_PAYROLL_TABLES,
  type HrPayrollTableName,
} from './schemaConstants';
import type { SqlParam, SqlStatementBatchItem, TransactionRunner } from './types';

export type HrTablesSnapshot = Partial<Record<HrPayrollTableName, Record<string, unknown>[]>>;

const ALLOWED_BACKUP_TABLE_SET: ReadonlySet<string> = new Set(ALL_BACKUP_TABLES);
const SAFE_IDENTIFIER_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function countRowsInSnapshot(snapshot: HrTablesSnapshot): number {
  let total = 0;
  for (const table of HR_PAYROLL_TABLES) {
    const rows = snapshot[table];
    if (Array.isArray(rows)) {
      total += rows.length;
    }
  }
  return total;
}

export function hasAnyRowsInSnapshot(snapshot: HrTablesSnapshot): boolean {
  return countRowsInSnapshot(snapshot) > 0;
}

export function isLegacyPreV3JsonTables(
  tables: Record<string, unknown>,
  schemaVersion?: unknown
): boolean {
  if (typeof schemaVersion === 'number' && Number.isFinite(schemaVersion) && schemaVersion < 4) {
    return true;
  }
  return !HR_PAYROLL_TABLES.every((tbl) => Array.isArray(tables[tbl]));
}

export function isLegacyPreV3BinarySchema(
  existingTableNames: ReadonlySet<string>,
  appliedMigrationVersions: ReadonlySet<number>
): boolean {
  if (!appliedMigrationVersions.has(3) || !appliedMigrationVersions.has(4)) {
    return true;
  }
  return !HR_PAYROLL_TABLES.every((tbl) => existingTableNames.has(tbl));
}

export async function readTableColumnsSet(
  tx: Pick<TransactionRunner, 'query'>,
  tableName: string
): Promise<Set<string>> {
  if (!SAFE_IDENTIFIER_REGEX.test(tableName)) {
    return new Set();
  }
  const rows = await tx.query<{ name: string }>(`PRAGMA table_info("${tableName}")`);
  return new Set(rows.map((r) => String(r.name)));
}

export async function captureHrTablesSnapshot(
  executor: Pick<TransactionRunner, 'query'>
): Promise<HrTablesSnapshot> {
  const existingTablesRows = await executor.query<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
  );
  const existingSet = new Set(existingTablesRows.map((r) => String(r.name)));
  const snapshot: HrTablesSnapshot = {};

  for (const table of HR_PAYROLL_TABLES) {
    if (!existingSet.has(table)) {
      continue;
    }
    snapshot[table] = await executor.query<Record<string, unknown>>(
      `SELECT * FROM "${table}" ORDER BY id ASC`
    );
  }

  return snapshot;
}

/**
 * Builds parameterized INSERT OR REPLACE statements for allowlisted tables in
 * strict parent-before-child foreign-key dependency order.
 * Throws if an allowlisted table contains malformed row data rather than silently skipping rows.
 */
export async function insertAllowlistedTablesInTx(
  tx: TransactionRunner,
  tables: Record<string, unknown>
): Promise<Record<string, number>> {
  const insertedCounts: Record<string, number> = {};

  for (const tableName of ALL_BACKUP_TABLES) {
    const rawRows = tables[tableName];
    if (!Array.isArray(rawRows) || rawRows.length === 0) {
      continue;
    }
    if (!ALLOWED_BACKUP_TABLE_SET.has(tableName)) {
      continue;
    }

    const validColumns = await readTableColumnsSet(tx, tableName);
    if (validColumns.size === 0) {
      throw new Error(`الجدول المطلوب غير موجود في المخطط بعد الترحيل: "${tableName}".`);
    }

    const batch: SqlStatementBatchItem[] = [];
    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new Error(`صف غير صالح داخل الجدول "${tableName}" (الفهرس ${i}).`);
      }
      const record = row as Record<string, unknown>;
      const columns = Object.keys(record).filter(
        (col) => SAFE_IDENTIFIER_REGEX.test(col) && validColumns.has(col)
      );
      if (columns.length === 0) {
        throw new Error(`لا توجد أعمدة صالحة للاستعادة داخل الجدول "${tableName}" (الفهرس ${i}).`);
      }
      const quotedCols = columns.map((c) => `"${c}"`).join(', ');
      const placeholders = columns.map(() => '?').join(', ');
      const params = columns.map((c) => record[c] as SqlParam);
      batch.push({
        sql: `INSERT OR REPLACE INTO "${tableName}" (${quotedCols}) VALUES (${placeholders});`,
        params,
      });
    }

    if (batch.length > 0) {
      await tx.executeBatch(batch);
      insertedCounts[tableName] = batch.length;
    }
  }

  return insertedCounts;
}

/**
 * Restores preserved HR/Payroll rows after a pre-v3 backup has been migrated to v3.
 * Any optional staff_team_id referencing a login row that no longer exists in the
 * restored backup is safely set to NULL so HR history is never lost and FK integrity holds.
 */
export async function mergePreservedHrSnapshotInTx(
  tx: TransactionRunner,
  snapshot: HrTablesSnapshot
): Promise<{ mergedCount: number; nulledStaffLinks: number }> {
  if (!hasAnyRowsInSnapshot(snapshot)) {
    return { mergedCount: 0, nulledStaffLinks: 0 };
  }

  const staffRows = await tx.query<{ id: number }>(`SELECT id FROM staff_team`);
  const validStaffIds = new Set<number>(staffRows.map((r) => Number(r.id)));

  let mergedCount = 0;
  let nulledStaffLinks = 0;

  for (const tableName of HR_PAYROLL_TABLES) {
    const rows = snapshot[tableName];
    if (!Array.isArray(rows) || rows.length === 0) {
      continue;
    }
    const validColumns = await readTableColumnsSet(tx, tableName);
    if (validColumns.size === 0) {
      throw new Error(`تعذر دمج الجدول المحفوظ "${tableName}" لأنه غير موجود بعد الترحيل.`);
    }

    const batch: SqlStatementBatchItem[] = [];
    for (const row of rows) {
      const normalized: Record<string, unknown> = { ...row };
      if (
        HR_OPTIONAL_STAFF_TEAM_FK_TABLES.has(tableName) &&
        normalized.staff_team_id !== null &&
        normalized.staff_team_id !== undefined
      ) {
        const refId = Number(normalized.staff_team_id);
        if (!Number.isFinite(refId) || !validStaffIds.has(refId)) {
          normalized.staff_team_id = null;
          nulledStaffLinks++;
        }
      }

      const columns = Object.keys(normalized).filter(
        (col) => SAFE_IDENTIFIER_REGEX.test(col) && validColumns.has(col)
      );
      if (columns.length === 0) continue;

      const quotedCols = columns.map((c) => `"${c}"`).join(', ');
      const placeholders = columns.map(() => '?').join(', ');
      const params = columns.map((c) => normalized[c] as SqlParam);
      batch.push({
        sql: `INSERT OR REPLACE INTO "${tableName}" (${quotedCols}) VALUES (${placeholders});`,
        params,
      });
    }

    if (batch.length > 0) {
      await tx.executeBatch(batch);
      mergedCount += batch.length;
    }
  }

  return { mergedCount, nulledStaffLinks };
}

/**
 * Verifies foreign-key integrity using a SELECT-like PRAGMA query (safe on both
 * sql.js and @capacitor-community/sqlite). Throws if any violation exists.
 */
export async function assertForeignKeyIntegrity(
  executor: Pick<TransactionRunner, 'query'>,
  contextLabel: string
): Promise<void> {
  const violations = await executor.query<Record<string, unknown>>('PRAGMA foreign_key_check;');
  if (violations.length > 0) {
    const first = violations[0];
    throw new Error(
      `تم اكتشاف تعارض في العلاقات المرجعية (${contextLabel}): الجدول "${String(first.table ?? 'unknown')}" (${violations.length} مخالفة).`
    );
  }
}
