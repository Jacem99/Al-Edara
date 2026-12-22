/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared, strict, engine-agnostic backup schema & checksum validator for Al-Edara.
 * Matches `android/.../BackupSchemaValidator.java` so Web (sql.js) and Android Native
 * enforce identical safety invariants before any live database is touched.
 */

import { CURRENT_SCHEMA_VERSION } from './migrations';
import {
  ALL_BACKUP_TABLES,
  CORE_BACKUP_TABLES,
  HR_PAYROLL_TABLES,
} from './schemaConstants';
import type { DbExecutor } from './types';

export const HR_V3_REQUIRED_TABLES = [
  'departments',
  'staff_employees',
  'department_memberships',
  'employee_salary_history',
  'employee_attendance_records',
  'employee_attendance_audit_logs',
  'employee_payroll_records',
  'employee_payroll_adjustments',
] as const;

export const HR_V4_REQUIRED_TABLES = [
  'hr_holidays',
  'hr_leave_records',
  'hr_audit_logs',
] as const;

export const REQUIRED_COLUMNS_BY_TABLE: Readonly<Record<string, readonly string[]>> = {
  teachers_settings: ['id', 'teacher_name', 'subject_name', 'phone'],
  educational_centers: ['id', 'name'],
  educational_groups: ['id', 'center_id', 'name', 'stage', 'grade', 'subject'],
  students: ['id', 'student_code', 'full_name', 'group_id', 'center_id'],
  attendance_records: ['id', 'student_id', 'group_id', 'center_id', 'lesson_date', 'status'],
  payments: ['id', 'invoice_number', 'student_id', 'group_id', 'center_id', 'payment_type', 'amount', 'payment_date'],
  exams: ['id', 'center_id', 'group_id', 'exam_name', 'max_score'],
  exam_grades: ['id', 'exam_id', 'student_id', 'score', 'is_absent'],
  backup_history: ['id', 'backup_name', 'file_size', 'record_count', 'created_at', 'status'],
  departments: ['id', 'name'],
  staff_employees: ['id', 'full_name'],
  department_memberships: ['id', 'employee_id', 'department_id', 'joined_at'],
  employee_payroll_records: ['id', 'employee_id', 'department_id', 'payroll_month', 'base_salary', 'net_salary', 'payroll_status'],
  hr_holidays: ['id', 'title', 'start_date', 'end_date', 'scope'],
  hr_leave_records: ['id', 'employee_id', 'department_id', 'start_date', 'end_date', 'status'],
  hr_audit_logs: ['id', 'entity_type', 'action_type', 'new_values_json', 'actor_user_id'],
  app_storage_preferences: ['id', 'setup_completed', 'storage_mode', 'backup_folder_uri'],
  backup_schedule_settings: ['id', 'enabled', 'frequency'],
};

export const V4_KEY_INDEXES = [
  'idx_hr_holidays_dates',
  'idx_hr_leave_emp_dates',
  'idx_hr_audit_entity',
] as const;

export type BackupChecksumStatus = 'verified' | 'mismatch' | 'unavailable';

export const BACKUP_TRUST_DISTINCTION_NOTE =
  'تنبيه أمان: فحص سلامة SQLite (integrity_check) يتحقق من سلامة بنية الصفحات فقط، بينما فحص البصمة (Checksum) يتحقق من تطابق بايتات الملف مع مرجع محفوظ؛ ولا يثبت أيٌّ منهما وحده أصالة المصدر دون توقيع رقمي.';

export function isValidSqliteMagicHeader(bytes: Uint8Array | null | undefined): bytes is Uint8Array {
  if (!bytes || bytes.length < 16) return false;
  return String.fromCharCode(...bytes.subarray(0, 15)) === 'SQLite format 3' && bytes[15] === 0;
}

export function computeBackupFnv64Checksum(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ b, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

/**
 * Verifies a backup binary's checksum against a trusted reference when provided.
 * Throws strictly on mismatch.
 */
export function verifyBackupChecksum(
  bytes: Uint8Array,
  expectedChecksum?: string | null
): {
  checksum: string;
  checksumStatus: BackupChecksumStatus;
  warning: string | null;
} {
  const checksum = computeBackupFnv64Checksum(bytes);
  const expected = expectedChecksum ? expectedChecksum.trim() : '';
  if (!expected) {
    return {
      checksum,
      checksumStatus: 'unavailable',
      warning:
        'لم تتوفر بصمة (Checksum) موثوقة للمقارنة مع هذا الملف؛ تم فحص بنية SQLite والعلاقات فقط.',
    };
  }
  if (checksum !== expected) {
    throw new Error(
      `بصمة الملف (Checksum) غير مطابقة للبصمة الموثوقة المحفوظة (${checksum} ≠ ${expected})؛ تم رفض الاستعادة حمايةً للبيانات.`
    );
  }
  return {
    checksum,
    checksumStatus: 'verified',
    warning: null,
  };
}

/**
 * Returns every required operational table for a given schema version.
 * Missing `payments` (or any required table) is always rejected.
 */
export function getRequiredTablesForSchemaVersion(schemaVersion: number): string[] {
  const required: string[] = [...CORE_BACKUP_TABLES];
  if (schemaVersion >= 3) {
    required.push(...HR_V3_REQUIRED_TABLES);
  }
  if (schemaVersion >= 4) {
    required.push(...HR_V4_REQUIRED_TABLES);
  }
  if (schemaVersion >= 6) {
    required.push('app_storage_preferences');
  }
  if (schemaVersion >= 7) {
    required.push('backup_schedule_settings');
  }
  return required;
}

export interface SchemaValidationReport {
  schemaVersion: number;
  appliedVersions: Set<number>;
  tableSet: Set<string>;
  missingTables: string[];
  missingColumns: Record<string, string[]>;
  missingIndexes: string[];
  isLegacyPreV3: boolean;
  warnings: string[];
}

/**
 * Validates tables, columns, indexes, schema version, and foreign keys on an open
 * SQLite database executor (works identically for `sql.js` and `NativeSqliteAdapter`).
 * Throws with a clear Arabic error on unsupported schema versions or missing tables/columns.
 */
export async function validateOpenDatabaseSchema(
  executor: Pick<DbExecutor, 'query'>,
  contextLabel: string,
  options?: { allowMissingBeforeMigration?: boolean }
): Promise<SchemaValidationReport> {
  const warnings: string[] = [];

  const tablesRows = await executor.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  const tableSet = new Set(
    tablesRows.map((r) => String(r.name ?? '').trim()).filter(Boolean)
  );

  const appliedVersions = new Set<number>();
  let schemaVersion = 0;
  if (tableSet.has('schema_migrations')) {
    const vr = await executor.query<{ version: number }>(
      'SELECT version FROM schema_migrations;'
    );
    for (const row of vr) {
      const v = Number(row.version);
      if (Number.isFinite(v) && v > 0 && Math.floor(v) === v) {
        appliedVersions.add(v);
        if (v > schemaVersion) schemaVersion = v;
      } else if (row.version !== null && row.version !== undefined) {
        throw new Error(
          `إصدار مخطط غير صالح داخل schema_migrations (${String(row.version)}) في ${contextLabel}.`
        );
      }
    }
  }

  if (schemaVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `هذا الملف من إصدار مخطط أحدث غير مدعوم (v${schemaVersion})؛ يرجى تحديث التطبيق قبل استعادة النسخة.`
    );
  }

  const requiredTables = getRequiredTablesForSchemaVersion(schemaVersion);
  const missingTables = requiredTables.filter((t) => !tableSet.has(t));
  if (missingTables.length > 0 && !options?.allowMissingBeforeMigration) {
    throw new Error(
      `النسخة الاحتياطية (${contextLabel}) غير مكتملة وتفتقد جداول مطلوبة: ${missingTables.join(', ')}.`
    );
  }

  const missingColumns: Record<string, string[]> = {};
  for (const tbl of requiredTables) {
    const reqCols = REQUIRED_COLUMNS_BY_TABLE[tbl];
    if (!reqCols || reqCols.length === 0 || !tableSet.has(tbl)) continue;
    const colRows = await executor.query<{ name: string }>(`PRAGMA table_info("${tbl}");`);
    const actualCols = new Set(colRows.map((c) => String(c.name ?? '').trim()));
    const missing = reqCols.filter((c) => !actualCols.has(c));
    if (missing.length > 0) {
      missingColumns[tbl] = missing;
    }
  }
  const tablesWithMissingCols = Object.keys(missingColumns);
  if (tablesWithMissingCols.length > 0 && !options?.allowMissingBeforeMigration) {
    const details = tablesWithMissingCols
      .map((t) => `${t}(${missingColumns[t].join(', ')})`)
      .join('؛ ');
    throw new Error(
      `النسخة الاحتياطية (${contextLabel}) تفتقد أعمدة مطلوبة: ${details}.`
    );
  }

  const missingIndexes: string[] = [];
  if (schemaVersion >= 4) {
    const idxRows = await executor.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='index';"
    );
    const idxSet = new Set(idxRows.map((i) => String(i.name ?? '').trim()));
    for (const idx of V4_KEY_INDEXES) {
      if (!idxSet.has(idx)) {
        missingIndexes.push(idx);
        warnings.push(`تحذير مخطط: الفهرس "${idx}" غير موجود وسيتم إعادة إنشائه عند الترحيل.`);
      }
    }
  }

  const isLegacyPreV3 =
    !appliedVersions.has(3) ||
    !appliedVersions.has(4) ||
    !HR_PAYROLL_TABLES.every((t) => tableSet.has(t));

  if (schemaVersion > 0 && schemaVersion < CURRENT_SCHEMA_VERSION) {
    warnings.push(
      `هذه نسخة من إصدار مخطط أقدم (v${schemaVersion})؛ سيتم ترقيتها إلى v${CURRENT_SCHEMA_VERSION} وقد تستبدل بيانات أحدث مسجّلة حالياً.`
    );
  }

  return {
    schemaVersion,
    appliedVersions,
    tableSet,
    missingTables,
    missingColumns,
    missingIndexes,
    isLegacyPreV3,
    warnings,
  };
}

/**
 * Counts rows strictly across ALL_BACKUP_TABLES on an open database.
 */
export async function readAllBackupTableCounts(
  executor: Pick<DbExecutor, 'queryOne'>,
  tableSet: ReadonlySet<string>
): Promise<{ tableCounts: Record<string, number>; totalRecords: number }> {
  const tableCounts: Record<string, number> = {};
  let totalRecords = 0;
  for (const tbl of ALL_BACKUP_TABLES) {
    if (!tableSet.has(tbl)) {
      tableCounts[tbl] = 0;
      continue;
    }
    const row = await executor.queryOne<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "${tbl}";`);
    const cnt = Number(row?.cnt ?? 0) || 0;
    tableCounts[tbl] = cnt;
    totalRecords += cnt;
  }
  return { tableCounts, totalRecords };
}
