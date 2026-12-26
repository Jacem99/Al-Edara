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

export const CURRENT_SCHEMA_VERSION = 8;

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
  late_minutes INTEGER DEFAULT 0,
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
  status TEXT NOT NULL,
  backup_type TEXT DEFAULT 'manual',
  frequency TEXT,
  file_name TEXT,
  checksum TEXT,
  schema_version INTEGER,
  backup_status TEXT DEFAULT 'success',
  verification_status TEXT DEFAULT 'verified',
  error_message TEXT,
  storage_destination TEXT,
  started_at TEXT,
  completed_at TEXT,
  expected_record_count INTEGER
);

CREATE TABLE IF NOT EXISTS app_storage_preferences (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  setup_completed INTEGER NOT NULL DEFAULT 0,
  storage_mode TEXT NOT NULL DEFAULT 'internal',
  backup_folder_label TEXT,
  backup_folder_uri TEXT,
  last_backup_at TEXT,
  last_backup_size INTEGER,
  last_backup_name TEXT,
  setup_completed_at TEXT,
  backup_folder_verified INTEGER NOT NULL DEFAULT 0,
  backup_folder_permission_ok INTEGER NOT NULL DEFAULT 0,
  backup_folder_last_checked_at TEXT,
  backup_folder_error TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_schedule_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  frequency TEXT NOT NULL DEFAULT 'disabled' CHECK (frequency IN ('disabled', 'daily', 'weekly', 'monthly', 'yearly')),
  last_backup_at TEXT,
  next_backup_at TEXT,
  last_backup_status TEXT,
  last_backup_error TEXT,
  backup_schema_version INTEGER,
  updated_at TEXT NOT NULL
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
  { table: 'attendance_records', column: 'late_minutes', definition: 'INTEGER DEFAULT 0' },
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

const MIGRATION_V3_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(trim(name)) > 0),
  description TEXT,
  staff_team_id INTEGER REFERENCES staff_team(id) ON DELETE SET NULL,
  work_days TEXT NOT NULL DEFAULT '["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس"]',
  start_time TEXT NOT NULL DEFAULT '09:00' CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  end_time TEXT NOT NULL DEFAULT '17:00' CHECK (end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  grace_minutes INTEGER NOT NULL DEFAULT 0 CHECK (grace_minutes >= 0 AND grace_minutes <= 240),
  lateness_method TEXT NOT NULL DEFAULT 'from_start' CHECK (lateness_method IN ('after_grace', 'from_start')),
  default_monthly_salary REAL CHECK (default_monthly_salary IS NULL OR default_monthly_salary >= 0),
  deduction_policy_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS staff_employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  phone TEXT,
  role_title TEXT,
  notes TEXT,
  staff_team_id INTEGER REFERENCES staff_team(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS department_memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES staff_employees(id) ON DELETE RESTRICT,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  joined_at TEXT NOT NULL CHECK (joined_at GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  ended_at TEXT CHECK (ended_at IS NULL OR (ended_at GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND ended_at >= joined_at)),
  membership_status TEXT NOT NULL DEFAULT 'active' CHECK (membership_status IN ('active', 'transferred', 'inactive', 'terminated')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  UNIQUE(id, employee_id, department_id)
);

CREATE TABLE IF NOT EXISTS employee_salary_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES staff_employees(id) ON DELETE RESTRICT,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  monthly_salary REAL NOT NULL CHECK (monthly_salary >= 0),
  salary_source TEXT NOT NULL DEFAULT 'custom' CHECK (salary_source IN ('department_default', 'custom')),
  effective_from TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  effective_to TEXT CHECK (effective_to IS NULL OR (effective_to GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND effective_to >= effective_from)),
  change_reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS employee_attendance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  employee_id INTEGER NOT NULL REFERENCES staff_employees(id) ON DELETE RESTRICT,
  membership_id INTEGER NOT NULL,
  work_date TEXT NOT NULL CHECK (work_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  attendance_status TEXT NOT NULL CHECK (attendance_status IN ('present', 'absent', 'leave', 'holiday', 'late')),
  expected_start_time TEXT NOT NULL CHECK (expected_start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  expected_end_time TEXT NOT NULL CHECK (expected_end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  grace_minutes_snapshot INTEGER NOT NULL DEFAULT 0 CHECK (grace_minutes_snapshot >= 0 AND grace_minutes_snapshot <= 240),
  lateness_method_snapshot TEXT NOT NULL DEFAULT 'from_start' CHECK (lateness_method_snapshot IN ('after_grace', 'from_start')),
  check_in_at TEXT,
  check_out_at TEXT,
  late_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  notes TEXT,
  recorded_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  UNIQUE(department_id, employee_id, work_date),
  FOREIGN KEY (membership_id, employee_id, department_id)
    REFERENCES department_memberships(id, employee_id, department_id) ON DELETE RESTRICT,
  CHECK (
    (attendance_status IN ('absent', 'leave', 'holiday') AND late_minutes = 0)
    OR (attendance_status = 'present' AND (check_in_at IS NOT NULL OR late_minutes = 0))
    OR (attendance_status = 'late' AND check_in_at IS NOT NULL AND late_minutes > 0)
  )
);

CREATE TABLE IF NOT EXISTS employee_attendance_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attendance_record_id INTEGER NOT NULL REFERENCES employee_attendance_records(id) ON DELETE RESTRICT,
  action_type TEXT NOT NULL CHECK (action_type IN ('create', 'update', 'correction', 'delete')),
  old_values_json TEXT,
  new_values_json TEXT NOT NULL,
  reason TEXT,
  actor_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS employee_payroll_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES staff_employees(id) ON DELETE RESTRICT,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  payroll_month TEXT NOT NULL CHECK (payroll_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  salary_history_id INTEGER REFERENCES employee_salary_history(id) ON DELETE RESTRICT,
  base_salary REAL NOT NULL CHECK (base_salary >= 0),
  attendance_summary_json TEXT NOT NULL DEFAULT '{}',
  deduction_policy_snapshot_json TEXT NOT NULL DEFAULT '{}',
  total_deductions REAL NOT NULL DEFAULT 0 CHECK (total_deductions >= 0),
  total_additions REAL NOT NULL DEFAULT 0 CHECK (total_additions >= 0),
  net_salary REAL NOT NULL CHECK (net_salary >= 0),
  currency TEXT NOT NULL DEFAULT 'ج.م',
  payroll_status TEXT NOT NULL DEFAULT 'draft' CHECK (payroll_status IN ('draft', 'approved', 'paid')),
  calculated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  approved_by TEXT,
  approved_at TEXT,
  paid_by TEXT,
  paid_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  UNIQUE(employee_id, department_id, payroll_month),
  CHECK (payroll_status != 'approved' OR (approved_by IS NOT NULL AND length(trim(approved_by)) > 0 AND approved_at IS NOT NULL)),
  CHECK (payroll_status != 'paid' OR (paid_by IS NOT NULL AND length(trim(paid_by)) > 0 AND paid_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS employee_payroll_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payroll_record_id INTEGER NOT NULL REFERENCES employee_payroll_records(id) ON DELETE RESTRICT,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('addition', 'deduction')),
  amount REAL NOT NULL CHECK (amount >= 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  created_by TEXT NOT NULL CHECK (length(trim(created_by)) > 0),
  approved_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_departments_staff_team ON departments(staff_team_id);
CREATE INDEX IF NOT EXISTS idx_departments_active ON departments(is_active);
CREATE INDEX IF NOT EXISTS idx_staff_employees_staff_team ON staff_employees(staff_team_id);
CREATE INDEX IF NOT EXISTS idx_staff_employees_active ON staff_employees(is_active);
CREATE UNIQUE INDEX IF NOT EXISTS idx_dept_memberships_active_unique ON department_memberships(employee_id, department_id) WHERE membership_status = 'active';
CREATE INDEX IF NOT EXISTS idx_dept_memberships_employee ON department_memberships(employee_id);
CREATE INDEX IF NOT EXISTS idx_dept_memberships_department ON department_memberships(department_id);
CREATE INDEX IF NOT EXISTS idx_dept_memberships_dates ON department_memberships(joined_at, ended_at);
CREATE INDEX IF NOT EXISTS idx_salary_history_emp_dept_dates ON employee_salary_history(employee_id, department_id, effective_from, effective_to);
CREATE INDEX IF NOT EXISTS idx_emp_attendance_dept_date ON employee_attendance_records(department_id, work_date);
CREATE INDEX IF NOT EXISTS idx_emp_attendance_emp_date ON employee_attendance_records(employee_id, work_date);
CREATE INDEX IF NOT EXISTS idx_emp_attendance_membership ON employee_attendance_records(membership_id);
CREATE INDEX IF NOT EXISTS idx_emp_att_audit_record ON employee_attendance_audit_logs(attendance_record_id);
CREATE INDEX IF NOT EXISTS idx_emp_att_audit_created ON employee_attendance_audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_payroll_dept_month ON employee_payroll_records(department_id, payroll_month);
CREATE INDEX IF NOT EXISTS idx_payroll_emp_month ON employee_payroll_records(employee_id, payroll_month);
CREATE INDEX IF NOT EXISTS idx_payroll_status ON employee_payroll_records(payroll_status);
CREATE INDEX IF NOT EXISTS idx_payroll_adj_record ON employee_payroll_adjustments(payroll_record_id);
`;

// Each trigger is executed as a single tx.run() statement so @capacitor-community/sqlite
// never mis-splits semicolons inside BEGIN ... END blocks.
const MIGRATION_V3_TRIGGERS: readonly string[] = [
  `CREATE TRIGGER IF NOT EXISTS trg_salary_history_no_overlap_insert
   BEFORE INSERT ON employee_salary_history
   WHEN EXISTS (
     SELECT 1 FROM employee_salary_history s
     WHERE s.employee_id = NEW.employee_id
       AND s.department_id = NEW.department_id
       AND NEW.effective_from <= COALESCE(s.effective_to, '9999-12-31')
       AND COALESCE(NEW.effective_to, '9999-12-31') >= s.effective_from
   )
   BEGIN
     SELECT RAISE(ABORT, 'Overlapping employee salary history period is not allowed');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_salary_history_immutable_fields
   BEFORE UPDATE ON employee_salary_history
   WHEN NEW.employee_id != OLD.employee_id
     OR NEW.department_id != OLD.department_id
     OR NEW.monthly_salary != OLD.monthly_salary
     OR NEW.salary_source != OLD.salary_source
     OR NEW.effective_from != OLD.effective_from
   BEGIN
     SELECT RAISE(ABORT, 'Salary history values are immutable; insert a new effective row instead');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_salary_history_no_overlap_update
   BEFORE UPDATE OF effective_to ON employee_salary_history
   WHEN EXISTS (
     SELECT 1 FROM employee_salary_history s
     WHERE s.id != OLD.id
       AND s.employee_id = NEW.employee_id
       AND s.department_id = NEW.department_id
       AND NEW.effective_from <= COALESCE(s.effective_to, '9999-12-31')
       AND COALESCE(NEW.effective_to, '9999-12-31') >= s.effective_from
   )
   BEGIN
     SELECT RAISE(ABORT, 'Overlapping employee salary history period is not allowed');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_salary_history_no_delete
   BEFORE DELETE ON employee_salary_history
   BEGIN
     SELECT RAISE(ABORT, 'Salary history records cannot be deleted');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_emp_attendance_membership_dates_insert
   BEFORE INSERT ON employee_attendance_records
   WHEN NOT EXISTS (
     SELECT 1 FROM department_memberships m
     WHERE m.id = NEW.membership_id
       AND m.employee_id = NEW.employee_id
       AND m.department_id = NEW.department_id
       AND NEW.work_date >= m.joined_at
       AND (m.ended_at IS NULL OR NEW.work_date <= m.ended_at)
   )
   BEGIN
     SELECT RAISE(ABORT, 'Attendance work_date is outside the linked department membership validity range');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_emp_attendance_membership_dates_update
   BEFORE UPDATE ON employee_attendance_records
   WHEN NOT EXISTS (
     SELECT 1 FROM department_memberships m
     WHERE m.id = NEW.membership_id
       AND m.employee_id = NEW.employee_id
       AND m.department_id = NEW.department_id
       AND NEW.work_date >= m.joined_at
       AND (m.ended_at IS NULL OR NEW.work_date <= m.ended_at)
   )
   BEGIN
     SELECT RAISE(ABORT, 'Attendance work_date is outside the linked department membership validity range');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_emp_att_audit_no_update
   BEFORE UPDATE ON employee_attendance_audit_logs
   BEGIN
     SELECT RAISE(ABORT, 'Employee attendance audit logs are immutable');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_emp_att_audit_no_delete
   BEFORE DELETE ON employee_attendance_audit_logs
   BEGIN
     SELECT RAISE(ABORT, 'Employee attendance audit logs cannot be deleted');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_payroll_no_update_when_paid
   BEFORE UPDATE ON employee_payroll_records
   WHEN OLD.payroll_status = 'paid'
   BEGIN
     SELECT RAISE(ABORT, 'Paid payroll records are immutable; use employee_payroll_adjustments');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_payroll_no_modify_when_approved
   BEFORE UPDATE ON employee_payroll_records
   WHEN OLD.payroll_status = 'approved'
     AND (
       NEW.payroll_status NOT IN ('approved', 'paid')
       OR NEW.employee_id != OLD.employee_id
       OR NEW.department_id != OLD.department_id
       OR NEW.payroll_month != OLD.payroll_month
       OR COALESCE(NEW.salary_history_id, -1) != COALESCE(OLD.salary_history_id, -1)
       OR NEW.base_salary != OLD.base_salary
       OR NEW.attendance_summary_json != OLD.attendance_summary_json
       OR NEW.deduction_policy_snapshot_json != OLD.deduction_policy_snapshot_json
       OR NEW.total_deductions != OLD.total_deductions
       OR NEW.total_additions != OLD.total_additions
       OR NEW.net_salary != OLD.net_salary
       OR NEW.currency != OLD.currency
     )
   BEGIN
     SELECT RAISE(ABORT, 'Approved payroll records cannot be modified directly; use employee_payroll_adjustments');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_payroll_no_delete_finalized
   BEFORE DELETE ON employee_payroll_records
   WHEN OLD.payroll_status IN ('approved', 'paid')
   BEGIN
     SELECT RAISE(ABORT, 'Approved or paid payroll records cannot be deleted');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_payroll_adj_no_update
   BEFORE UPDATE ON employee_payroll_adjustments
   BEGIN
     SELECT RAISE(ABORT, 'Payroll adjustment records are immutable');
   END`,

  `CREATE TRIGGER IF NOT EXISTS trg_payroll_adj_no_delete
   BEFORE DELETE ON employee_payroll_adjustments
   BEGIN
     SELECT RAISE(ABORT, 'Payroll adjustment records cannot be deleted');
   END`,
];

const MIGRATION_V4_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS hr_holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  start_date TEXT NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  end_date TEXT NOT NULL CHECK (end_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND end_date >= start_date),
  scope TEXT NOT NULL CHECK (scope IN ('all', 'department')),
  department_id INTEGER REFERENCES departments(id) ON DELETE CASCADE,
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  CHECK ((scope = 'all' AND department_id IS NULL) OR (scope = 'department' AND department_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS hr_leave_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES staff_employees(id) ON DELETE RESTRICT,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  start_date TEXT NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  end_date TEXT NOT NULL CHECK (end_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND end_date >= start_date),
  leave_type TEXT NOT NULL DEFAULT 'paid' CHECK (leave_type IN ('paid', 'unpaid', 'sick', 'annual', 'emergency')),
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  decided_by TEXT,
  decided_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS hr_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('department', 'employee', 'membership', 'salary', 'leave', 'holiday', 'payroll', 'settings')),
  entity_id INTEGER,
  department_id INTEGER,
  action_type TEXT NOT NULL CHECK (length(trim(action_type)) > 0),
  old_values_json TEXT,
  new_values_json TEXT NOT NULL,
  reason TEXT,
  actor_user_id TEXT NOT NULL CHECK (length(trim(actor_user_id)) > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_hr_holidays_dates ON hr_holidays(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_hr_holidays_dept ON hr_holidays(department_id, scope);
CREATE INDEX IF NOT EXISTS idx_hr_leave_emp_dates ON hr_leave_records(employee_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_hr_leave_dept_status ON hr_leave_records(department_id, status);
CREATE INDEX IF NOT EXISTS idx_hr_audit_entity ON hr_audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_hr_audit_dept ON hr_audit_logs(department_id, created_at);
`;

const MIGRATION_V4_TRIGGERS: readonly string[] = [
  `CREATE TRIGGER IF NOT EXISTS trg_hr_audit_no_update
   BEFORE UPDATE ON hr_audit_logs
   BEGIN
     SELECT RAISE(ABORT, 'HR audit logs are immutable');
   END`,
  `CREATE TRIGGER IF NOT EXISTS trg_hr_audit_no_delete
   BEFORE DELETE ON hr_audit_logs
   BEGIN
     SELECT RAISE(ABORT, 'HR audit logs cannot be deleted');
   END`,
];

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
  {
    version: 3,
    name: 'department_attendance_and_payroll_schema',
    async up(tx: TransactionRunner): Promise<void> {
      await tx.executeScript(MIGRATION_V3_SCHEMA_SQL);
      for (const triggerSql of MIGRATION_V3_TRIGGERS) {
        await tx.run(triggerSql);
      }
    },
  },
  {
    version: 4,
    name: 'hr_holidays_leaves_and_audit_logs',
    async up(tx: TransactionRunner): Promise<void> {
      await tx.executeScript(MIGRATION_V4_SCHEMA_SQL);
      for (const triggerSql of MIGRATION_V4_TRIGGERS) {
        await tx.run(triggerSql);
      }
    },
  },
  {
    version: 5,
    name: 'attendance_late_minutes_column',
    async up(tx: TransactionRunner): Promise<void> {
      const cols = await getTableColumns(tx, 'attendance_records');
      if (cols.size > 0 && !cols.has('late_minutes')) {
        await tx.run(`ALTER TABLE attendance_records ADD COLUMN late_minutes INTEGER DEFAULT 0`);
      }
    },
  },
  {
    version: 6,
    name: 'storage_preferences_table',
    async up(tx: TransactionRunner): Promise<void> {
      await tx.run(`
        CREATE TABLE IF NOT EXISTS app_storage_preferences (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          setup_completed INTEGER NOT NULL DEFAULT 0,
          storage_mode TEXT NOT NULL DEFAULT 'internal',
          backup_folder_label TEXT,
          backup_folder_uri TEXT,
          last_backup_at TEXT,
          last_backup_size INTEGER,
          last_backup_name TEXT,
          setup_completed_at TEXT,
          updated_at TEXT NOT NULL
        )
      `);
    },
  },
  {
    version: 7,
    name: 'periodic_backup_schedule_and_logs',
    async up(tx: TransactionRunner): Promise<void> {
      await tx.run(`
        CREATE TABLE IF NOT EXISTS backup_schedule_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
          frequency TEXT NOT NULL DEFAULT 'disabled' CHECK (frequency IN ('disabled', 'daily', 'weekly', 'monthly', 'yearly')),
          last_backup_at TEXT,
          next_backup_at TEXT,
          last_backup_status TEXT,
          last_backup_error TEXT,
          backup_schema_version INTEGER,
          updated_at TEXT NOT NULL
        )
      `);

      await tx.run(
        `INSERT OR IGNORE INTO backup_schedule_settings (
          id, enabled, frequency, updated_at
        ) VALUES (1, 0, 'disabled', datetime('now', 'localtime'))`
      );

      const historyCols = await getTableColumns(tx, 'backup_history');
      if (historyCols.size > 0) {
        const extraCols: ReadonlyArray<{ name: string; definition: string }> = [
          { name: 'backup_type', definition: "TEXT DEFAULT 'manual'" },
          { name: 'frequency', definition: 'TEXT' },
          { name: 'file_name', definition: 'TEXT' },
          { name: 'checksum', definition: 'TEXT' },
          { name: 'schema_version', definition: 'INTEGER' },
          { name: 'backup_status', definition: "TEXT DEFAULT 'success'" },
          { name: 'verification_status', definition: "TEXT DEFAULT 'verified'" },
          { name: 'error_message', definition: 'TEXT' },
          { name: 'storage_destination', definition: 'TEXT' },
        ];
        for (const col of extraCols) {
          if (!historyCols.has(col.name)) {
            await tx.run(`ALTER TABLE backup_history ADD COLUMN ${col.name} ${col.definition}`);
          }
        }
      }
    },
  },
  {
    version: 8,
    name: 'saf_backup_folder_verification_and_audit_columns',
    async up(tx: TransactionRunner): Promise<void> {
      const historyCols = await getTableColumns(tx, 'backup_history');
      if (historyCols.size > 0) {
        const extraHistoryCols: ReadonlyArray<{ name: string; definition: string }> = [
          { name: 'started_at', definition: 'TEXT' },
          { name: 'completed_at', definition: 'TEXT' },
          { name: 'expected_record_count', definition: 'INTEGER' },
        ];
        for (const col of extraHistoryCols) {
          if (!historyCols.has(col.name)) {
            await tx.run(`ALTER TABLE backup_history ADD COLUMN ${col.name} ${col.definition}`);
          }
        }
      }

      const prefsCols = await getTableColumns(tx, 'app_storage_preferences');
      if (prefsCols.size > 0) {
        const extraPrefsCols: ReadonlyArray<{ name: string; definition: string }> = [
          { name: 'backup_folder_verified', definition: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'backup_folder_permission_ok', definition: 'INTEGER NOT NULL DEFAULT 0' },
          { name: 'backup_folder_last_checked_at', definition: 'TEXT' },
          { name: 'backup_folder_error', definition: 'TEXT' },
        ];
        for (const col of extraPrefsCols) {
          if (!prefsCols.has(col.name)) {
            await tx.run(`ALTER TABLE app_storage_preferences ADD COLUMN ${col.name} ${col.definition}`);
          }
        }
      }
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

  if (fromVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `إصدار مخطط قاعدة البيانات (${fromVersion}) أحدث من إصدار التطبيق الحالي (${CURRENT_SCHEMA_VERSION})؛ تم إيقاف الفتح لحماية البيانات ومنع الرجوع لإصدار أقدم.`
    );
  }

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
    // Use query() (selectSQL / _db.query on Android) matching nativeSqliteAdapter PRAGMA convention
    // so PRAGMA never relies on SQLiteStatement.executeUpdateDelete().
    await tx.query(`PRAGMA user_version = ${finalVersion};`);
  });

  const toVersion = Math.max(fromVersion, ...newlyApplied);

  return {
    fromVersion,
    toVersion,
    appliedVersions: newlyApplied,
    mutated: true,
  };
}
