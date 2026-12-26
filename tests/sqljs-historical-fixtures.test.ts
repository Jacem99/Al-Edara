/**
 * True historical SQLite schema fixture migration tests (v0..v8 -> v8).
 *
 * Unlike tests built from BASELINE_SCHEMA_SQL (which already carries v8 columns),
 * every fixture here is constructed to match the exact pre-migration schema shape
 * of that version so every ALTER TABLE, CREATE TABLE, CREATE INDEX, and CREATE TRIGGER
 * branch in v2, v3, v4, v5, v6, v7, and v8 genuinely executes against real missing structures.
 *
 * Runs strictly in memory via sql.js — NEVER touches any real database or user data.
 * Execute via: npx tsx tests/sqljs-historical-fixtures.test.ts
 */
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import {
  applyStructuredMigrations,
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
} from '../src/db/migrations';
import type { DbExecutor, SqlParam, TransactionRunner } from '../src/db/types';

function createDbHarness(db: any): {
  directExecutor: DbExecutor;
  runInTx: <T>(fn: (tx: TransactionRunner) => Promise<T>) => Promise<T>;
} {
  const execQuery = async <T = Record<string, any>>(
    sql: string,
    params: SqlParam[] = []
  ): Promise<T[]> => {
    const stmt = db.prepare(sql);
    try {
      if (params.length > 0) {
        stmt.bind(params);
      }
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  };

  const directExecutor: DbExecutor = {
    query: execQuery,
    async queryOne<T = Record<string, any>>(sql: string, params: SqlParam[] = []) {
      const rows = await execQuery<T>(sql, params);
      return rows.length > 0 ? rows[0] : null;
    },
    async run(sql: string, params: SqlParam[] = []) {
      db.run(sql, params);
      return { lastInsertRowId: 0, changes: 1 };
    },
    async executeBatch(statements) {
      for (const s of statements) {
        db.run(s.sql, s.params ?? []);
      }
      return { lastInsertRowId: 0, changes: statements.length };
    },
    async executeScript(sql: string) {
      db.exec(sql);
    },
  };

  const runInTx = async <T>(fn: (tx: TransactionRunner) => Promise<T>): Promise<T> => {
    db.exec('BEGIN TRANSACTION;');
    const tx: TransactionRunner = {
      isTransaction: true,
      query: directExecutor.query,
      queryOne: directExecutor.queryOne,
      run: directExecutor.run,
      executeBatch: directExecutor.executeBatch,
      executeScript: directExecutor.executeScript,
    };
    try {
      const res = await fn(tx);
      db.exec('COMMIT;');
      return res;
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore if already rolled back
      }
      throw err;
    }
  };

  return { directExecutor, runInTx };
}

function getTables(db: any): Set<string> {
  const res = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  return new Set((res[0]?.values ?? []).map((r: any[]) => String(r[0])));
}

function getColumns(db: any, table: string): Set<string> {
  const res = db.exec(`PRAGMA table_info(${table});`);
  return new Set((res[0]?.values ?? []).map((r: any[]) => String(r[1])));
}

function getColumnDefault(db: any, table: string, column: string): string | null {
  const res = db.exec(`PRAGMA table_info(${table});`);
  const row = (res[0]?.values ?? []).find((r: any[]) => String(r[1]) === column);
  if (!row || row[4] === null || row[4] === undefined) return null;
  return String(row[4]);
}

function getIndexes(db: any): Set<string> {
  const res = db.exec(
    "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%';"
  );
  return new Set((res[0]?.values ?? []).map((r: any[]) => String(r[0])));
}

function getTriggers(db: any): Set<string> {
  const res = db.exec("SELECT name FROM sqlite_master WHERE type='trigger';");
  return new Set((res[0]?.values ?? []).map((r: any[]) => String(r[0])));
}

/**
 * Genuine stripped historical v1 schema:
 * - Only the 14 original core tables
 * - Missing ALL 36 LEGACY_COLUMN_UPGRADES columns
 * - Missing ALL 8 ENSURE_INDEXES_SQL indexes
 * - Missing teachers_settings default row
 * - Missing ALL HR tables (v3, v4), attendance_records.late_minutes (v5),
 *   app_storage_preferences (v6/v8), backup_schedule_settings (v7),
 *   and backup_history extra columns (v7/v8) — backup_history has strictly 6 cols!
 */
const HISTORICAL_V1_CORE_SQL = `
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE teachers_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  teacher_name TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  whatsapp_attendance_template TEXT NOT NULL,
  whatsapp_absence_template TEXT NOT NULL,
  whatsapp_general_template TEXT NOT NULL,
  whatsapp_report_template TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE staff_team (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  department TEXT NOT NULL,
  member_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  notes TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE whatsapp_group_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_name TEXT NOT NULL,
  group_link TEXT NOT NULL,
  educational_group_id INTEGER REFERENCES educational_groups(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE custom_message_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  stage TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE educational_centers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  location TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE educational_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  center_id INTEGER NOT NULL REFERENCES educational_centers(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  stage TEXT NOT NULL,
  grade TEXT NOT NULL,
  subject TEXT NOT NULL,
  lesson_days TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  price_per_lesson REAL DEFAULT 0,
  monthly_price REAL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE students (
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
  notes TEXT,
  is_archived INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE attendance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES educational_groups(id) ON DELETE CASCADE,
  center_id INTEGER NOT NULL REFERENCES educational_centers(id) ON DELETE CASCADE,
  lesson_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent')),
  attendance_time TEXT,
  homework_status TEXT DEFAULT 'completed',
  teacher_notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(student_id, lesson_date, group_id)
);

CREATE TABLE payments (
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

CREATE TABLE exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  center_id INTEGER NOT NULL REFERENCES educational_centers(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES educational_groups(id) ON DELETE CASCADE,
  exam_name TEXT NOT NULL,
  month TEXT NOT NULL,
  week_number INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 5),
  exam_date TEXT NOT NULL,
  max_score REAL NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE exam_grades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score REAL,
  is_absent INTEGER DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(exam_id, student_id)
);

CREATE TABLE whatsapp_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  message_type TEXT NOT NULL,
  message_content TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE backup_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  backup_name TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  record_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL
);
`;

async function runMigrationSteps(db: any, versions: number[]): Promise<void> {
  const { runInTx } = createDbHarness(db);
  await runInTx(async (tx) => {
    for (const v of versions) {
      const m = MIGRATIONS.find((x) => x.version === v);
      assert.ok(m, `Missing migration definition for v${v}`);
      await m.up(tx);
      await tx.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
         VALUES (?, ?, datetime('now', 'localtime'))`,
        [m.version, m.name]
      );
    }
    const maxV = Math.max(...versions);
    await tx.query(`PRAGMA user_version = ${maxV};`);
  });
}

function seedCoreRows(db: any): void {
  db.run(
    `INSERT INTO teachers_settings (
      id, teacher_name, subject_name, phone,
      whatsapp_attendance_template, whatsapp_absence_template,
      whatsapp_general_template, whatsapp_report_template, updated_at
    ) VALUES (1, 'أستاذ تاريخي', 'علوم', '01099999999', 'att', 'abs', 'gen', 'rep', '2026-01-01 08:00:00')`
  );
  db.run(
    `INSERT INTO educational_centers (id, name, location, created_at)
     VALUES (1, 'سنتر النور', 'الجيزة', '2026-01-01 09:00:00')`
  );
  db.run(
    `INSERT INTO educational_groups (id, center_id, name, stage, grade, subject, lesson_days, start_time, end_time, created_at)
     VALUES (1, 1, 'مجموعة 1', 'إعدادي', 'الثاني', 'علوم', '["السبت"]', '15:00', '17:00', '2026-01-01 09:00:00')`
  );
  db.run(
    `INSERT INTO students (id, student_code, full_name, group_id, center_id, stage, grade, registration_date, created_at)
     VALUES (1, 5001, 'طالب تاريخي', 1, 1, 'إعدادي', 'الثاني', '2026-01-02', '2026-01-02 09:00:00')`
  );
  db.run(
    `INSERT INTO attendance_records (id, student_id, group_id, center_id, lesson_date, status, created_at)
     VALUES (1, 1, 1, 1, '2026-01-03', 'present', '2026-01-03 15:00:00')`
  );
  db.run(
    `INSERT INTO payments (id, invoice_number, student_id, group_id, center_id, payment_type, amount, payment_date, payment_time, associated_period, created_at)
     VALUES (1, 'INV-HIST-1', 1, 1, 1, 'monthly', 400.0, '2026-01-03', '15:05', '2026-01', '2026-01-03 15:05:00')`
  );
  db.run(
    `INSERT INTO exams (id, center_id, group_id, exam_name, month, week_number, exam_date, max_score, created_at)
     VALUES (1, 1, 1, 'امتحان تاريخي', '2026-01', 1, '2026-01-08', 40, '2026-01-08 10:00:00')`
  );
  db.run(
    `INSERT INTO exam_grades (id, exam_id, student_id, score, is_absent, created_at)
     VALUES (1, 1, 1, 38.5, 0, '2026-01-08 12:00:00')`
  );
  db.run(
    `INSERT INTO staff_team (id, department, member_name, phone, is_active, created_at)
     VALUES (1, 'إدارة', 'مساعد تاريخي', '01100000000', 1, '2026-01-01 09:00:00')`
  );
  db.run(
    `INSERT INTO backup_history (id, backup_name, file_size, record_count, created_at, status)
     VALUES (1, 'old-v1.db', 2048, 9, '2026-01-08 20:00:00', 'مكتمل')`
  );
}

/**
 * Builds a genuinely distinct historical SQLite database for version `v` (0..8).
 * NOTE: For v2..v4, attendance_records is kept WITHOUT late_minutes so upgrading
 * through v5 genuinely executes `ALTER TABLE attendance_records ADD COLUMN late_minutes`.
 */
async function buildHistoricalFixture(SQL: any, version: number): Promise<{
  bytes: Uint8Array;
  summary: {
    version: number;
    tables: number;
    indexes: number;
    triggers: number;
    attendanceCols: number;
    backupHistoryCols: number;
    appStoragePrefsCols: number | null;
    hasBackupSchedule: boolean;
    hasLateMinutes: boolean;
  };
}> {
  const db = new SQL.Database();
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    if (version >= 1) {
      db.exec(HISTORICAL_V1_CORE_SQL);
      db.run(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, 'baseline_schema', '2026-01-01 08:00:00')`
      );
      seedCoreRows(db);
      db.exec('PRAGMA user_version = 1;');
    }

    if (version >= 2) {
      // Apply v2 legacy columns EXCEPT late_minutes (so v2, v3, v4 truly lack v5's column)
      const { runInTx } = createDbHarness(db);
      await runInTx(async (tx) => {
        const v2 = MIGRATIONS.find((x) => x.version === 2)!;
        await v2.up(tx);
        await tx.run(
          `INSERT INTO schema_migrations (version, name, applied_at) VALUES (2, ?, '2026-01-02 08:00:00')`,
          [v2.name]
        );
        await tx.query('PRAGMA user_version = 2;');
      });
      if (version <= 4) {
        // Recreate attendance_records cleanly in fixture without late_minutes to simulate
        // genuine pre-v5 databases before late_minutes was introduced.
        db.exec('PRAGMA foreign_keys = OFF;');
        db.exec(`
          CREATE TABLE attendance_records_pre_v5 (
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
          INSERT INTO attendance_records_pre_v5 (id, student_id, group_id, center_id, lesson_date, status, attendance_time, homework_status, teacher_notes, session_number, created_at, updated_at)
            SELECT id, student_id, group_id, center_id, lesson_date, status, attendance_time, homework_status, teacher_notes, session_number, created_at, updated_at FROM attendance_records;
          DROP TABLE attendance_records;
          ALTER TABLE attendance_records_pre_v5 RENAME TO attendance_records;
          CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_records(lesson_date);
          CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_records(student_id);
        `);
        db.exec('PRAGMA foreign_keys = ON;');
      }
    }

    if (version >= 3) {
      await runMigrationSteps(db, [3]);
      db.run(
        `INSERT INTO departments (id, name, created_at) VALUES (1, 'قسم العمليات', '2026-01-03 09:00:00')`
      );
      db.run(
        `INSERT INTO staff_employees (id, full_name, phone, created_at) VALUES (1, 'موظف تاريخي', '01233333333', '2026-01-03 09:00:00')`
      );
      db.run(
        `INSERT INTO department_memberships (id, employee_id, department_id, joined_at, created_at)
         VALUES (1, 1, 1, '2026-01-03', '2026-01-03 09:00:00')`
      );
    }

    if (version >= 4) {
      await runMigrationSteps(db, [4]);
      db.run(
        `INSERT INTO hr_holidays (id, title, start_date, end_date, scope, department_id, created_at)
         VALUES (1, 'عطلة تاريخية', '2026-01-25', '2026-01-25', 'all', NULL, '2026-01-04 09:00:00')`
      );
      db.run(
        `INSERT INTO hr_audit_logs (id, entity_type, entity_id, action_type, old_values_json, new_values_json, actor_user_id, created_at)
         VALUES (1, 'holiday', 1, 'create', NULL, '{"title":"عطلة تاريخية"}', 'hist_admin', '2026-01-04 09:00:00')`
      );
    }

    if (version >= 5) {
      await runMigrationSteps(db, [5]);
      db.run(`UPDATE attendance_records SET late_minutes = 17 WHERE id = 1`);
    }

    if (version >= 6) {
      await runMigrationSteps(db, [6]);
      db.run(
        `INSERT INTO app_storage_preferences (id, setup_completed, storage_mode, backup_folder_label, backup_folder_uri, updated_at)
         VALUES (1, 1, 'saf', 'AlEdaraHistV6', 'content://tree/hist-v${version}', '2026-01-06 09:00:00')`
      );
    }

    if (version >= 7) {
      await runMigrationSteps(db, [7]);
      db.run(
        `INSERT OR REPLACE INTO backup_schedule_settings (id, enabled, frequency, last_backup_status, updated_at)
         VALUES (1, 1, 'daily', 'success', '2026-01-07 09:00:00')`
      );
    }

    if (version >= 8) {
      await runMigrationSteps(db, [8]);
      db.run(
        `UPDATE app_storage_preferences SET backup_folder_verified = 1, backup_folder_permission_ok = 1 WHERE id = 1`
      );
      db.run(
        `UPDATE backup_history SET started_at = '2026-01-08 19:59:00', completed_at = '2026-01-08 20:00:00', expected_record_count = 9 WHERE id = 1`
      );
    }

    const tables = getTables(db);
    const indexes = getIndexes(db);
    const triggers = getTriggers(db);
    const attCols = tables.has('attendance_records') ? getColumns(db, 'attendance_records') : new Set<string>();
    const bhCols = tables.has('backup_history') ? getColumns(db, 'backup_history') : new Set<string>();
    const prefCols = tables.has('app_storage_preferences') ? getColumns(db, 'app_storage_preferences') : null;

    return {
      bytes: db.export(),
      summary: {
        version,
        tables: tables.size,
        indexes: indexes.size,
        triggers: triggers.size,
        attendanceCols: attCols.size,
        backupHistoryCols: bhCols.size,
        appStoragePrefsCols: prefCols ? prefCols.size : null,
        hasBackupSchedule: tables.has('backup_schedule_settings'),
        hasLateMinutes: attCols.has('late_minutes'),
      },
    };
  } finally {
    db.close();
  }
}

async function runTests() {
  const SQL = await initSqlJs();
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  };

  const fixtures = new Map<number, Awaited<ReturnType<typeof buildHistoricalFixture>>>();
  for (let v = 0; v <= 8; v++) {
    const f = await buildHistoricalFixture(SQL, v);
    fixtures.set(v, f);
    console.log('FIXTURE:', JSON.stringify(f.summary));
  }

  await check('Historical fixtures v0..v8 have strictly distinct pre-migration schemas', () => {
    assert.equal(fixtures.get(0)!.summary.tables, 0);
    assert.equal(fixtures.get(1)!.summary.tables, 15); // 14 core + schema_migrations
    assert.equal(fixtures.get(1)!.summary.indexes, 0);
    assert.equal(fixtures.get(1)!.summary.hasLateMinutes, false);
    assert.equal(fixtures.get(1)!.summary.backupHistoryCols, 6);
    assert.equal(fixtures.get(1)!.summary.appStoragePrefsCols, null);

    assert.equal(fixtures.get(2)!.summary.tables, 15);
    assert.equal(fixtures.get(2)!.summary.indexes, 8);
    assert.equal(fixtures.get(2)!.summary.hasLateMinutes, false);

    assert.equal(fixtures.get(3)!.summary.tables, 23); // +8 HR v3
    assert.equal(fixtures.get(3)!.summary.triggers, 13);
    assert.equal(fixtures.get(3)!.summary.hasLateMinutes, false);

    assert.equal(fixtures.get(4)!.summary.tables, 26); // +3 HR v4
    assert.equal(fixtures.get(4)!.summary.triggers, 15);
    assert.equal(fixtures.get(4)!.summary.hasLateMinutes, false);

    assert.equal(fixtures.get(5)!.summary.tables, 26);
    assert.equal(fixtures.get(5)!.summary.hasLateMinutes, true);
    assert.equal(fixtures.get(5)!.summary.appStoragePrefsCols, null);

    assert.equal(fixtures.get(6)!.summary.tables, 27); // +app_storage_preferences (10 cols)
    assert.equal(fixtures.get(6)!.summary.appStoragePrefsCols, 10);
    assert.equal(fixtures.get(6)!.summary.hasBackupSchedule, false);
    assert.equal(fixtures.get(6)!.summary.backupHistoryCols, 6);

    assert.equal(fixtures.get(7)!.summary.tables, 28); // +backup_schedule_settings
    assert.equal(fixtures.get(7)!.summary.hasBackupSchedule, true);
    assert.equal(fixtures.get(7)!.summary.appStoragePrefsCols, 10); // missing 4 v8 cols!
    assert.equal(fixtures.get(7)!.summary.backupHistoryCols, 15); // 6 + 9 v7 cols (missing 3 v8 cols!)

    assert.equal(fixtures.get(8)!.summary.tables, 28);
    assert.equal(fixtures.get(8)!.summary.appStoragePrefsCols, 14); // 10 + 4 v8 cols
    assert.equal(fixtures.get(8)!.summary.backupHistoryCols, 18); // 15 + 3 v8 cols
  });

  await check('Upgrading every genuine historical fixture (v0..v8 -> v8) executes real ALTER TABLE / CREATE paths and preserves all data, FKs, indexes, and triggers', async () => {
    for (let startV = 0; startV <= 8; startV++) {
      const db = new SQL.Database(fixtures.get(startV)!.bytes);
      try {
        db.exec('PRAGMA foreign_keys = ON;');
        const beforeTables = getTables(db);
        const beforePrefsCols = beforeTables.has('app_storage_preferences')
          ? getColumns(db, 'app_storage_preferences')
          : new Set<string>();
        const beforeBhCols = beforeTables.has('backup_history')
          ? getColumns(db, 'backup_history')
          : new Set<string>();

        if (startV <= 4 && startV >= 1) {
          assert.equal(getColumns(db, 'attendance_records').has('late_minutes'), false, `v${startV} must lack late_minutes before upgrade`);
        }
        if (startV === 6 || startV === 7) {
          assert.equal(beforePrefsCols.has('backup_folder_verified'), false, `v${startV} must lack v8 SAF verification cols`);
          assert.equal(beforeBhCols.has('started_at'), false, `v${startV} must lack v8 backup_history audit cols`);
        }
        if (startV === 6) {
          assert.equal(beforeBhCols.has('checksum'), false, 'v6 must lack v7 backup_history checksum col');
        }

        const { directExecutor, runInTx } = createDbHarness(db);
        const res = await applyStructuredMigrations(runInTx, directExecutor);
        assert.equal(res.fromVersion, startV, `v${startV} fromVersion`);
        assert.equal(res.toVersion, startV === 8 ? 8 : CURRENT_SCHEMA_VERSION, `v${startV} toVersion`);
        assert.equal(res.mutated, startV < 8, `v${startV} mutated`);
        assert.equal(db.exec('PRAGMA user_version;')[0].values[0][0], CURRENT_SCHEMA_VERSION);
        assert.equal(db.exec('PRAGMA integrity_check;')[0].values[0][0], 'ok');
        assert.equal(db.exec('PRAGMA foreign_key_check;').length, 0);

        // Post-upgrade full structural assertions
        const afterTables = getTables(db);
        assert.equal(afterTables.size, 28, `v${startV}->v8 table count`);
        assert.equal(getIndexes(db).size, 32, `v${startV}->v8 index count`);
        assert.equal(getTriggers(db).size, 15, `v${startV}->v8 trigger count`);

        const attCols = getColumns(db, 'attendance_records');
        assert.ok(attCols.has('late_minutes'), `v${startV}->v8 must have late_minutes`);
        assert.equal(getColumnDefault(db, 'attendance_records', 'late_minutes'), '0', `v${startV}->v8 late_minutes DEFAULT 0`);

        const prefCols = getColumns(db, 'app_storage_preferences');
        assert.equal(prefCols.size, 14, `v${startV}->v8 app_storage_preferences cols`);
        for (const col of [
          'backup_folder_verified',
          'backup_folder_permission_ok',
          'backup_folder_last_checked_at',
          'backup_folder_error',
        ]) {
          assert.ok(prefCols.has(col), `v${startV}->v8 missing ${col}`);
        }

        const bhCols = getColumns(db, 'backup_history');
        assert.equal(bhCols.size, 18, `v${startV}->v8 backup_history cols`);
        for (const col of ['checksum', 'backup_type', 'started_at', 'completed_at', 'expected_record_count']) {
          assert.ok(bhCols.has(col), `v${startV}->v8 missing backup_history.${col}`);
        }

        // Data preservation & zero duplication checks
        if (startV >= 1) {
          assert.equal(db.exec('SELECT COUNT(*) FROM teachers_settings;')[0].values[0][0], 1);
          assert.equal(db.exec('SELECT teacher_name FROM teachers_settings WHERE id = 1;')[0].values[0][0], 'أستاذ تاريخي');
          assert.equal(db.exec('SELECT COUNT(*) FROM students;')[0].values[0][0], 1);
          assert.equal(db.exec('SELECT full_name FROM students WHERE id = 1;')[0].values[0][0], 'طالب تاريخي');
          assert.equal(db.exec('SELECT COUNT(*) FROM payments;')[0].values[0][0], 1);
          assert.equal(db.exec('SELECT amount FROM payments WHERE id = 1;')[0].values[0][0], 400.0);
          assert.equal(db.exec('SELECT COUNT(*) FROM backup_history;')[0].values[0][0], 1);
          assert.equal(db.exec('SELECT backup_name FROM backup_history WHERE id = 1;')[0].values[0][0], 'old-v1.db');
        }
        if (startV >= 3) {
          assert.equal(db.exec('SELECT COUNT(*) FROM departments;')[0].values[0][0], 1);
          assert.equal(db.exec('SELECT COUNT(*) FROM staff_employees;')[0].values[0][0], 1);
          assert.equal(db.exec('SELECT COUNT(*) FROM department_memberships;')[0].values[0][0], 1);
        }
        if (startV >= 4) {
          assert.equal(db.exec('SELECT COUNT(*) FROM hr_holidays;')[0].values[0][0], 1);
          assert.equal(db.exec('SELECT COUNT(*) FROM hr_audit_logs;')[0].values[0][0], 1);
          assert.throws(() => db.run('DELETE FROM hr_audit_logs WHERE id = 1'), /immutable|حذف|abort|delete|cannot/i);
          assert.equal(db.exec('SELECT COUNT(*) FROM hr_audit_logs;')[0].values[0][0], 1);
        }
        if (startV >= 5) {
          assert.equal(db.exec('SELECT late_minutes FROM attendance_records WHERE id = 1;')[0].values[0][0], 17);
        }
        if (startV >= 6) {
          assert.equal(
            db.exec('SELECT backup_folder_uri FROM app_storage_preferences WHERE id = 1;')[0].values[0][0],
            `content://tree/hist-v${startV}`
          );
        }
        if (startV >= 7) {
          assert.equal(db.exec('SELECT frequency FROM backup_schedule_settings WHERE id = 1;')[0].values[0][0], 'daily');
        }
        if (startV === 8) {
          assert.equal(db.exec('SELECT expected_record_count FROM backup_history WHERE id = 1;')[0].values[0][0], 9);
          assert.equal(db.exec('SELECT backup_folder_verified FROM app_storage_preferences WHERE id = 1;')[0].values[0][0], 1);
        }

        // Foreign key enforcement check (orphan payment must be blocked)
        if (startV >= 1) {
          assert.throws(() => {
            db.run(
              `INSERT INTO payments (invoice_number, student_id, group_id, center_id, payment_type, amount, payment_date, payment_time, associated_period, created_at)
               VALUES ('INV-BAD', 99999, 1, 1, 'monthly', 50, '2026-01-10', '10:00', '2026-01', '2026-01-10 10:00:00')`
            );
          }, /FOREIGN KEY/i);

          // New attendance row without specifying late_minutes must default to 0
          db.run(
            `INSERT INTO attendance_records (id, student_id, group_id, center_id, lesson_date, status, created_at)
             VALUES (2, 1, 1, 1, '2026-01-10', 'present', '2026-01-10 15:00:00')`
          );
          assert.equal(db.exec('SELECT late_minutes FROM attendance_records WHERE id = 2;')[0].values[0][0], 0);
        }

        // Export & reopen -> strictly idempotent no-op
        const reopened = new SQL.Database(db.export());
        try {
          const h2 = createDbHarness(reopened);
          const res2 = await applyStructuredMigrations(h2.runInTx, h2.directExecutor);
          assert.equal(res2.mutated, false);
          assert.deepEqual(res2.appliedVersions, []);
          assert.equal(reopened.exec('PRAGMA user_version;')[0].values[0][0], CURRENT_SCHEMA_VERSION);
          assert.equal(reopened.exec('PRAGMA integrity_check;')[0].values[0][0], 'ok');
          assert.equal(reopened.exec('PRAGMA foreign_key_check;').length, 0);
        } finally {
          reopened.close();
        }
      } finally {
        db.close();
      }
    }
  });

  await check('Mid-migration failure during genuine v7 -> v8 ALTER TABLE rolls back schema, columns, user_version, and rows atomically', async () => {
    const db = new SQL.Database(fixtures.get(7)!.bytes);
    try {
      const { runInTx } = createDbHarness(db);
      await assert.rejects(() =>
        runInTx(async (tx) => {
          await tx.run(`ALTER TABLE backup_history ADD COLUMN started_at TEXT`);
          await tx.run(`ALTER TABLE app_storage_preferences ADD COLUMN backup_folder_verified INTEGER NOT NULL DEFAULT 0`);
          await tx.query(`PRAGMA user_version = 8;`);
          await tx.run(`INVALID SQL TO FORCE ROLLBACK`);
        })
      );
      assert.equal(getColumns(db, 'backup_history').has('started_at'), false);
      assert.equal(getColumns(db, 'app_storage_preferences').has('backup_folder_verified'), false);
      assert.equal(getColumns(db, 'backup_history').size, 15);
      assert.equal(getColumns(db, 'app_storage_preferences').size, 10);
      assert.equal(db.exec('PRAGMA user_version;')[0].values[0][0], 7);
      assert.equal(db.exec('SELECT backup_folder_uri FROM app_storage_preferences WHERE id = 1;')[0].values[0][0], 'content://tree/hist-v7');
      assert.equal(db.exec('PRAGMA integrity_check;')[0].values[0][0], 'ok');
    } finally {
      db.close();
    }
  });

  console.log(`\nALL ${passed} true historical SQLite fixture migration tests PASSED.`);
}

runTests().catch((err) => {
  console.error('HISTORICAL FIXTURE TEST FAILED:', err);
  process.exit(1);
});
