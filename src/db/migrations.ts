/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Structured, idempotent SQLite schema migrations for Al-Edara.
 * Preserves existing tables and real user data; never injects demo students or financial records.
 */

import { DEFAULT_MESSAGE_TEMPLATES } from '../constants/messageTemplates';
import type {
  DbExecutor,
  MigrationDefinition,
  StructuredMigrationResult,
  TransactionFn,
  TransactionRunner,
} from './types';

export const CURRENT_SCHEMA_VERSION = 2;

const BASELINE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS teachers_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  teacher_name TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  app_password TEXT,
  invoice_footer TEXT,
  whatsapp_attendance_template TEXT NOT NULL,
  whatsapp_absence_template TEXT NOT NULL,
  whatsapp_general_template TEXT NOT NULL,
  whatsapp_report_template TEXT NOT NULL,
  whatsapp_excellence_template TEXT,
  whatsapp_missing_tools_template TEXT,
  whatsapp_complaint_template TEXT,
  whatsapp_group_template TEXT,
  whatsapp_compensation_template TEXT,
  whatsapp_exam_uncompleted_template TEXT,
  whatsapp_exam_grade_template TEXT,
  whatsapp_high_score_template TEXT,
  whatsapp_exam_codes_file_template TEXT,
  whatsapp_payment_template TEXT,
  whatsapp_unpaid_months_template TEXT,
  whatsapp_qr_template TEXT,
  whatsapp_student_chat_template TEXT,
  whatsapp_center_quick_template TEXT,
  whatsapp_center_direct_template TEXT,
  whatsapp_staff_chat_template TEXT,
  sound_preferences TEXT,
  currency_symbol TEXT DEFAULT 'ج.م',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_team (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  department TEXT NOT NULL,
  member_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  password TEXT,
  permissions TEXT DEFAULT '[]',
  notes TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS whatsapp_group_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_name TEXT NOT NULL,
  group_link TEXT NOT NULL,
  educational_group_id INTEGER REFERENCES educational_groups(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_message_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  stage TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS educational_centers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  location TEXT,
  teacher_name TEXT,
  teacher_phone TEXT,
  assistant_name TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS educational_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  center_id INTEGER NOT NULL REFERENCES educational_centers(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  stage TEXT NOT NULL,
  grade TEXT NOT NULL,
  subject TEXT NOT NULL,
  lesson_days TEXT NOT NULL,
  day_schedules TEXT,
  weekly_days_count INTEGER DEFAULT 2,
  hours_count INTEGER DEFAULT 2,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  price_per_lesson REAL DEFAULT 0,
  monthly_price REAL DEFAULT 0,
  whatsapp_group_link TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_code INTEGER UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  group_id INTEGER NOT NULL REFERENCES educational_groups(id) ON DELETE RESTRICT,
  center_id INTEGER NOT NULL REFERENCES educational_centers(id) ON DELETE RESTRICT,
  stage TEXT NOT NULL,
  grade TEXT NOT NULL,
  parent_whatsapp TEXT DEFAULT '',
  student_phone TEXT,
  registration_date TEXT NOT NULL,
  has_sibling INTEGER DEFAULT 0,
  discount_type TEXT DEFAULT 'none',
  discount_value REAL DEFAULT 0,
  notes TEXT,
  is_archived INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES educational_groups(id) ON DELETE CASCADE,
  center_id INTEGER NOT NULL REFERENCES educational_centers(id) ON DELETE CASCADE,
  lesson_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent')),
  attendance_time TEXT,
  homework_status TEXT DEFAULT 'completed',
  teacher_notes TEXT,
  session_number INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  UNIQUE(student_id, lesson_date, group_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT UNIQUE NOT NULL,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  group_id INTEGER NOT NULL REFERENCES educational_groups(id) ON DELETE RESTRICT,
  center_id INTEGER NOT NULL REFERENCES educational_centers(id) ON DELETE RESTRICT,
  payment_type TEXT NOT NULL CHECK (payment_type IN ('lesson', 'monthly', 'booklet', 'other')),
  amount REAL NOT NULL,
  payment_date TEXT NOT NULL,
  payment_time TEXT NOT NULL,
  associated_period TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  center_id INTEGER NOT NULL REFERENCES educational_centers(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES educational_groups(id) ON DELETE CASCADE,
  exam_name TEXT NOT NULL,
  month TEXT NOT NULL,
  week_number INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 5),
  exam_date TEXT NOT NULL,
  max_score REAL NOT NULL,
  is_no_exam INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_grades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score REAL,
  is_absent INTEGER DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS whatsapp_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  message_type TEXT NOT NULL,
  message_content TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  backup_name TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  record_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_students_code ON students(student_code);
CREATE INDEX IF NOT EXISTS idx_students_group ON students(group_id);
CREATE INDEX IF NOT EXISTS idx_students_center ON students(center_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_records(lesson_date);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_records(student_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
CREATE INDEX IF NOT EXISTS idx_exams_group_month ON exams(group_id, month);
`;

const ENSURE_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_students_code ON students(student_code);
CREATE INDEX IF NOT EXISTS idx_students_group ON students(group_id);
CREATE INDEX IF NOT EXISTS idx_students_center ON students(center_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_records(lesson_date);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_records(student_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
CREATE INDEX IF NOT EXISTS idx_exams_group_month ON exams(group_id, month);
`;

interface ColumnUpgradeSpec {
  table: string;
  column: string;
  definition: string;
}

const LEGACY_COLUMN_UPGRADES: ColumnUpgradeSpec[] = [
  { table: 'teachers_settings', column: 'app_password', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'invoice_footer', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_excellence_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_missing_tools_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_complaint_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_group_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_compensation_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_exam_uncompleted_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_exam_grade_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_high_score_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_exam_codes_file_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_payment_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_unpaid_months_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_qr_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_student_chat_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_center_quick_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_center_direct_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'whatsapp_staff_chat_template', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'sound_preferences', definition: 'TEXT' },
  { table: 'teachers_settings', column: 'currency_symbol', definition: "TEXT DEFAULT 'ج.م'" },

  { table: 'staff_team', column: 'password', definition: 'TEXT' },
  { table: 'staff_team', column: 'permissions', definition: "TEXT DEFAULT '[]'" },

  { table: 'educational_centers', column: 'teacher_name', definition: 'TEXT' },
  { table: 'educational_centers', column: 'teacher_phone', definition: 'TEXT' },
  { table: 'educational_centers', column: 'assistant_name', definition: 'TEXT' },

  { table: 'educational_groups', column: 'day_schedules', definition: 'TEXT' },
  { table: 'educational_groups', column: 'weekly_days_count', definition: 'INTEGER DEFAULT 2' },
  { table: 'educational_groups', column: 'hours_count', definition: 'INTEGER DEFAULT 2' },
  { table: 'educational_groups', column: 'whatsapp_group_link', definition: 'TEXT' },

  { table: 'students', column: 'has_sibling', definition: 'INTEGER DEFAULT 0' },
  { table: 'students', column: 'discount_type', definition: "TEXT DEFAULT 'none'" },
  { table: 'students', column: 'discount_value', definition: 'REAL DEFAULT 0' },

  { table: 'attendance_records', column: 'session_number', definition: 'INTEGER' },
  { table: 'attendance_records', column: 'updated_at', definition: 'TEXT' },

  { table: 'exams', column: 'is_no_exam', definition: 'INTEGER DEFAULT 0' },
];

async function ensureDefaultOperationalSettingsRow(tx: TransactionRunner): Promise<void> {
  const existing = await tx.queryOne<{ id: number }>(
    `SELECT id FROM teachers_settings WHERE id = 1`
  );
  if (existing) {
    return;
  }

  await tx.run(
    `INSERT OR IGNORE INTO teachers_settings (
      id,
      teacher_name,
      subject_name,
      phone,
      invoice_footer,
      whatsapp_attendance_template,
      whatsapp_absence_template,
      whatsapp_general_template,
      whatsapp_report_template,
      whatsapp_excellence_template,
      whatsapp_missing_tools_template,
      whatsapp_complaint_template,
      whatsapp_group_template,
      whatsapp_compensation_template,
      whatsapp_exam_uncompleted_template,
      whatsapp_exam_grade_template,
      whatsapp_high_score_template,
      whatsapp_exam_codes_file_template,
      whatsapp_payment_template,
      whatsapp_unpaid_months_template,
      whatsapp_qr_template,
      whatsapp_student_chat_template,
      whatsapp_center_quick_template,
      whatsapp_center_direct_template,
      whatsapp_staff_chat_template,
      currency_symbol,
      updated_at
    ) VALUES (
      1, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, datetime('now', 'localtime')
    )`,
    [
      'الأستاذ',
      'المادة الدراسية',
      '',
      'شكراً لثقتكم بنا، نتمنى لجميع طلابنا دوام التفوق والنجاح.',
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_attendance_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_absence_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_general_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_report_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_excellence_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_missing_tools_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_complaint_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_group_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_compensation_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_uncompleted_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_grade_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_high_score_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_codes_file_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_payment_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_unpaid_months_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_qr_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_student_chat_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_center_quick_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_center_direct_template,
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_staff_chat_template,
      'ج.م',
    ]
  );
}

async function getTableColumns(tx: TransactionRunner, tableName: string): Promise<Set<string>> {
  const rows = await tx.query<{ name: string }>(`PRAGMA table_info(${tableName})`);
  return new Set(rows.map((r) => String(r.name)));
}

export const MIGRATIONS: readonly MigrationDefinition[] = [
  {
    version: 1,
    name: 'baseline_schema',
    async up(tx: TransactionRunner): Promise<void> {
      await tx.executeScript(BASELINE_SCHEMA_SQL);
    },
  },
  {
    version: 2,
    name: 'ensure_legacy_columns_and_indexes',
    async up(tx: TransactionRunner): Promise<void> {
      const columnsByTable = new Map<string, Set<string>>();

      for (const spec of LEGACY_COLUMN_UPGRADES) {
        let cols = columnsByTable.get(spec.table);
        if (!cols) {
          cols = await getTableColumns(tx, spec.table);
          columnsByTable.set(spec.table, cols);
        }
        if (cols.size > 0 && !cols.has(spec.column)) {
          await tx.run(`ALTER TABLE ${spec.table} ADD COLUMN ${spec.column} ${spec.definition}`);
          cols.add(spec.column);
        }
      }

      await tx.executeScript(ENSURE_INDEXES_SQL);
      await ensureDefaultOperationalSettingsRow(tx);
    },
  },
];

export async function applyStructuredMigrations(
  runInTx: TransactionFn,
  directExecutor: DbExecutor
): Promise<StructuredMigrationResult> {
  const schemaTableRow = await directExecutor.queryOne<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'`
  );

  let appliedVersionsList: number[] = [];
  if (schemaTableRow) {
    const rows = await directExecutor.query<{ version: number }>(
      `SELECT version FROM schema_migrations ORDER BY version ASC`
    );
    appliedVersionsList = rows
      .map((r) => Number(r.version))
      .filter((v) => Number.isFinite(v) && v > 0);
  }

  const appliedSet = new Set<number>(appliedVersionsList);
  const fromVersion =
    appliedVersionsList.length > 0 ? Math.max(...appliedVersionsList) : 0;

  const pending = MIGRATIONS.filter((m) => !appliedSet.has(m.version)).sort(
    (a, b) => a.version - b.version
  );

  if (pending.length === 0) {
    return {
      fromVersion,
      toVersion: fromVersion,
      appliedVersions: [],
      mutated: false,
    };
  }

  const newlyApplied: number[] = [];

  await runInTx(async (tx) => {
    await tx.run(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )
    `);

    for (const migration of pending) {
      await migration.up(tx);
      await tx.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
         VALUES (?, ?, datetime('now', 'localtime'))`,
        [migration.version, migration.name]
      );
      newlyApplied.push(migration.version);
    }

    const finalVersion = Math.max(fromVersion, ...newlyApplied);
    await tx.run(`PRAGMA user_version = ${finalVersion}`);
  });

  const toVersion = Math.max(fromVersion, ...newlyApplied);

  return {
    fromVersion,
    toVersion,
    appliedVersions: newlyApplied,
    mutated: true,
  };
}
