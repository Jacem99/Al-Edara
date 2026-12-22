/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Canonical SQLite table ordering and backup/restore constants for Al-Edara.
 * Parent tables strictly precede child tables to preserve foreign-key integrity.
 */

export const CORE_BACKUP_TABLES = [
  'teachers_settings',
  'staff_team',
  'subjects',
  'educational_centers',
  'educational_groups',
  'whatsapp_group_links',
  'students',
  'attendance_records',
  'payments',
  'exams',
  'exam_grades',
  'custom_message_templates',
  'whatsapp_logs',
  'backup_history',
] as const;

export const HR_PAYROLL_TABLES = [
  'departments',
  'staff_employees',
  'department_memberships',
  'employee_salary_history',
  'employee_attendance_records',
  'employee_attendance_audit_logs',
  'employee_payroll_records',
  'employee_payroll_adjustments',
  'hr_holidays',
  'hr_leave_records',
  'hr_audit_logs',
] as const;

export const ALL_BACKUP_TABLES = [
  ...CORE_BACKUP_TABLES,
  ...HR_PAYROLL_TABLES,
] as const;

export const VERIFIED_COUNT_TABLES_LIST = [
  ...ALL_BACKUP_TABLES,
  'schema_migrations',
] as const;

export type CoreBackupTableName = (typeof CORE_BACKUP_TABLES)[number];
export type HrPayrollTableName = (typeof HR_PAYROLL_TABLES)[number];
export type BackupTableName = (typeof ALL_BACKUP_TABLES)[number];

export type RestoreLegacyHrPolicy = 'preserve_existing' | 'replace_all';

export interface RestoreBackupOptions {
  /**
   * Controls how pre-v3 backups (missing HR/Payroll tables) interact with
   * existing HR/Payroll data already stored in the active database.
   * Defaults to 'preserve_existing' so restoring an older backup never silently
   * wipes department, employee, attendance, audit, or payroll history.
   */
  legacyHrPolicy?: RestoreLegacyHrPolicy;
  /**
   * Optional trusted FNV-64 checksum to verify against the backup bytes.
   * Restore hard-fails if provided and mismatched.
   */
  expectedChecksum?: string | null;
  /**
   * Explicit user confirmation when restoring an older backup that may overwrite newer records.
   */
  confirmOlderBackup?: boolean;
}

export interface RestoreBackupResult {
  success: boolean;
  message: string;
  recordCount: number;
  preservedHrTables?: boolean;
  preservedHrRecordCount?: number;
  isLegacyPreV3Backup?: boolean;
  checksumStatus?: 'verified' | 'unavailable' | 'mismatch';
  checksum?: string;
  warnings?: string[];
}

/**
 * HR tables that carry an optional foreign key referencing staff_team(id).
 * When merging preserved HR rows over a restored older backup whose staff_team
 * table differs, missing staff_team_id references are safely nulled instead of
 * failing foreign-key checks or dropping HR history.
 */
export const HR_OPTIONAL_STAFF_TEAM_FK_TABLES: ReadonlySet<HrPayrollTableName> = new Set([
  'departments',
  'staff_employees',
]);
