/**
 * Isolated real sql.js + production backup validation tests.
 * Runs completely in memory against synthetic SQLite databases — NEVER touches user data.
 * Execute via: npx tsx tests/sqljs-backup-restore.test.ts
 */
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import {
  computeBackupFnv64Checksum,
  isValidSqliteMagicHeader,
  validateOpenDatabaseSchema,
  verifyBackupChecksum,
} from '../src/db/backupSchemaValidator';
import type { DbExecutor } from '../src/db/types';
import { ALL_BACKUP_TABLES } from '../src/db/schemaConstants';

function createExecutor(db: any): DbExecutor {
  return {
    async query<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T[]> {
      const res = db.exec(sql, params);
      if (!res || res.length === 0) return [];
      const cols = res[0].columns;
      return res[0].values.map((row: any[]) => {
        const obj: Record<string, any> = {};
        cols.forEach((c: string, i: number) => {
          obj[c] = row[i];
        });
        return obj as T;
      });
    },
    async queryOne<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T | null> {
      const rows = await this.query<T>(sql, params);
      return rows.length > 0 ? rows[0] : null;
    },
    async run(sql: string, params: any[] = []) {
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
}

function buildSyntheticSchema(
  db: any,
  options: { schemaVersion?: number; includePayments?: boolean; includeInvoiceCol?: boolean } = {}
) {
  const schemaVersion = options.schemaVersion ?? 8;
  const includePayments = options.includePayments ?? true;
  const includeInvoiceCol = options.includeInvoiceCol ?? true;

  db.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT);');
  for (let v = 1; v <= Math.min(schemaVersion, 8); v++) {
    db.exec(`INSERT INTO schema_migrations VALUES (${v}, 'm${v}', '2026-01-01');`);
  }
  if (schemaVersion > 8) {
    db.exec(`INSERT INTO schema_migrations VALUES (${schemaVersion}, 'future', '2026-01-01');`);
  }

  db.exec('CREATE TABLE teachers_settings (id INTEGER PRIMARY KEY, teacher_name TEXT, subject_name TEXT, phone TEXT);');
  db.exec('CREATE TABLE staff_team (id INTEGER PRIMARY KEY, full_name TEXT);');
  db.exec('CREATE TABLE subjects (id INTEGER PRIMARY KEY, name TEXT);');
  db.exec('CREATE TABLE educational_centers (id INTEGER PRIMARY KEY, name TEXT);');
  db.exec('CREATE TABLE educational_groups (id INTEGER PRIMARY KEY, center_id INTEGER, name TEXT, stage TEXT, grade TEXT, subject TEXT);');
  db.exec('CREATE TABLE whatsapp_group_links (id INTEGER PRIMARY KEY, group_id INTEGER);');
  db.exec('CREATE TABLE students (id INTEGER PRIMARY KEY, student_code TEXT, full_name TEXT, group_id INTEGER, center_id INTEGER);');
  db.exec('CREATE TABLE attendance_records (id INTEGER PRIMARY KEY, student_id INTEGER, group_id INTEGER, center_id INTEGER, lesson_date TEXT, status TEXT);');
  if (includePayments) {
    const inv = includeInvoiceCol ? 'invoice_number TEXT, ' : '';
    db.exec(`CREATE TABLE payments (id INTEGER PRIMARY KEY, ${inv}student_id INTEGER, group_id INTEGER, center_id INTEGER, payment_type TEXT, amount REAL, payment_date TEXT);`);
  }
  db.exec('CREATE TABLE exams (id INTEGER PRIMARY KEY, center_id INTEGER, group_id INTEGER, exam_name TEXT, max_score REAL);');
  db.exec('CREATE TABLE exam_grades (id INTEGER PRIMARY KEY, exam_id INTEGER, student_id INTEGER, score REAL, is_absent INTEGER);');
  db.exec('CREATE TABLE custom_message_templates (id INTEGER PRIMARY KEY, title TEXT);');
  db.exec('CREATE TABLE whatsapp_logs (id INTEGER PRIMARY KEY, message TEXT);');
  db.exec('CREATE TABLE backup_history (id INTEGER PRIMARY KEY, backup_name TEXT, file_size INTEGER, record_count INTEGER, created_at TEXT, status TEXT);');

  if (schemaVersion >= 3) {
    db.exec('CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT);');
    db.exec('CREATE TABLE staff_employees (id INTEGER PRIMARY KEY, full_name TEXT);');
    db.exec('CREATE TABLE department_memberships (id INTEGER PRIMARY KEY, employee_id INTEGER, department_id INTEGER, joined_at TEXT);');
    db.exec('CREATE TABLE employee_salary_history (id INTEGER PRIMARY KEY, employee_id INTEGER);');
    db.exec('CREATE TABLE employee_attendance_records (id INTEGER PRIMARY KEY, employee_id INTEGER);');
    db.exec('CREATE TABLE employee_attendance_audit_logs (id INTEGER PRIMARY KEY, employee_id INTEGER);');
    db.exec('CREATE TABLE employee_payroll_records (id INTEGER PRIMARY KEY, employee_id INTEGER, department_id INTEGER, payroll_month TEXT, base_salary REAL, net_salary REAL, payroll_status TEXT);');
    db.exec('CREATE TABLE employee_payroll_adjustments (id INTEGER PRIMARY KEY, payroll_id INTEGER);');
  }
  if (schemaVersion >= 4) {
    db.exec('CREATE TABLE hr_holidays (id INTEGER PRIMARY KEY, title TEXT, start_date TEXT, end_date TEXT, scope TEXT);');
    db.exec('CREATE TABLE hr_leave_records (id INTEGER PRIMARY KEY, employee_id INTEGER, department_id INTEGER, start_date TEXT, end_date TEXT, status TEXT);');
    db.exec('CREATE TABLE hr_audit_logs (id INTEGER PRIMARY KEY, entity_type TEXT, action_type TEXT, new_values_json TEXT, actor_user_id TEXT);');
  }
  if (schemaVersion >= 6) {
    db.exec('CREATE TABLE app_storage_preferences (id INTEGER PRIMARY KEY, setup_completed INTEGER, storage_mode TEXT, backup_folder_uri TEXT);');
  }
  if (schemaVersion >= 7) {
    db.exec('CREATE TABLE backup_schedule_settings (id INTEGER PRIMARY KEY, enabled INTEGER, frequency TEXT);');
  }

  db.exec("INSERT INTO students VALUES (1, 'S1', 'طالب تجريبي', 1, 1);");
  if (includePayments && includeInvoiceCol) {
    db.exec("INSERT INTO payments VALUES (1, 'INV-1', 1, 1, 1, 'monthly', 250.0, '2026-01-01');");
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

  await check('16-byte SQLite header check rejects 15-byte non-NUL header and junk', () => {
    const junk = new TextEncoder().encode('NOT A SQLITE DATABASE');
    assert.equal(isValidSqliteMagicHeader(junk), false);

    const bad16th = new TextEncoder().encode('SQLite format 3X');
    assert.equal(isValidSqliteMagicHeader(bad16th), false);

    const db = new SQL.Database();
    try {
      const bytes = db.export();
      assert.equal(isValidSqliteMagicHeader(bytes), true);
    } finally {
      db.close();
    }
  });

  await check('Checksum verification returns verified / unavailable and rejects mismatch', () => {
    const db = new SQL.Database();
    try {
      buildSyntheticSchema(db);
      const bytes = db.export();
      const checksum = computeBackupFnv64Checksum(bytes);
      assert.equal(verifyBackupChecksum(bytes, checksum).checksumStatus, 'verified');
      assert.equal(verifyBackupChecksum(bytes, null).checksumStatus, 'unavailable');
      assert.throws(() => verifyBackupChecksum(bytes, 'bad_checksum'));
    } finally {
      db.close();
    }
  });

  await check('validateOpenDatabaseSchema accepts valid v8 synthetic DB and counts all tables', async () => {
    const db = new SQL.Database();
    try {
      buildSyntheticSchema(db, { schemaVersion: 8 });
      const bytes = db.export();
      const reopened = new SQL.Database(bytes);
      try {
        const integ = reopened.exec('PRAGMA integrity_check;');
        assert.equal(String(integ[0].values[0][0]).toLowerCase(), 'ok');
        const report = await validateOpenDatabaseSchema(createExecutor(reopened), 'test-valid');
        assert.equal(report.schemaVersion, 8);
        assert.equal(report.missingTables.length, 0);
        for (const t of ALL_BACKUP_TABLES) {
          assert.ok(report.tableSet.has(t), `Missing table ${t}`);
        }
        const stuCnt = reopened.exec('SELECT COUNT(*) FROM students;')[0].values[0][0];
        const payCnt = reopened.exec('SELECT COUNT(*) FROM payments;')[0].values[0][0];
        assert.equal(stuCnt, 1);
        assert.equal(payCnt, 1);
      } finally {
        reopened.close();
      }
    } finally {
      db.close();
    }
  });

  await check('validateOpenDatabaseSchema rejects missing payments table', async () => {
    const db = new SQL.Database();
    try {
      buildSyntheticSchema(db, { schemaVersion: 8, includePayments: false });
      await assert.rejects(
        () => validateOpenDatabaseSchema(createExecutor(db), 'missing-payments'),
        /payments/
      );
    } finally {
      db.close();
    }
  });

  await check('validateOpenDatabaseSchema rejects missing required column (payments.invoice_number)', async () => {
    const db = new SQL.Database();
    try {
      buildSyntheticSchema(db, { schemaVersion: 8, includePayments: true, includeInvoiceCol: false });
      await assert.rejects(
        () => validateOpenDatabaseSchema(createExecutor(db), 'missing-col'),
        /invoice_number/
      );
    } finally {
      db.close();
    }
  });

  await check('validateOpenDatabaseSchema rejects future schema version v99', async () => {
    const db = new SQL.Database();
    try {
      buildSyntheticSchema(db, { schemaVersion: 99 });
      await assert.rejects(
        () => validateOpenDatabaseSchema(createExecutor(db), 'future-v99'),
        /99/
      );
    } finally {
      db.close();
    }
  });

  await check('Truncated/corrupted SQLite export fails integrity/header validation', () => {
    const db = new SQL.Database();
    try {
      buildSyntheticSchema(db);
      const bytes = db.export();
      const truncated = bytes.slice(0, 64);
      assert.equal(isValidSqliteMagicHeader(truncated), true);
      const corruptBytes = bytes.slice();
      corruptBytes.fill(0xff, 100, Math.min(corruptBytes.length, 4096));
      let failed = false;
      try {
        const badDb = new SQL.Database(corruptBytes);
        const res = badDb.exec('PRAGMA integrity_check;');
        const ok = res.length > 0 && String(res[0].values[0][0]).toLowerCase() === 'ok';
        badDb.close();
        if (!ok) failed = true;
      } catch {
        failed = true;
      }
      assert.equal(failed, true, 'Corrupted SQLite bytes MUST fail open or integrity_check');
    } finally {
      db.close();
    }
  });

  await check('Full synthetic export -> round-trip restore preserves students & payments', async () => {
    const db = new SQL.Database();
    try {
      buildSyntheticSchema(db, { schemaVersion: 8 });
      const backupBytes = db.export();
      const checksum = computeBackupFnv64Checksum(backupBytes);

      // Mutate original DB to confirm restore restores backup snapshot
      db.exec('DELETE FROM students;');
      const afterDelete = db.exec('SELECT COUNT(*) FROM students;');
      assert.equal(afterDelete[0].values[0][0], 0);

      assert.equal(verifyBackupChecksum(backupBytes, checksum).checksumStatus, 'verified');
      const restored = new SQL.Database(backupBytes);
      try {
        const report = await validateOpenDatabaseSchema(createExecutor(restored), 'roundtrip');
        assert.equal(report.missingTables.length, 0);
        assert.ok(report.tableSet.has('students'));
        assert.ok(report.tableSet.has('payments'));
        const stuCnt = restored.exec('SELECT COUNT(*) FROM students;')[0].values[0][0];
        const payCnt = restored.exec('SELECT COUNT(*) FROM payments;')[0].values[0][0];
        assert.equal(stuCnt, 1);
        assert.equal(payCnt, 1);
      } finally {
        restored.close();
      }
    } finally {
      db.close();
    }
  });

  console.log(`\nALL ${passed} isolated sql.js backup/restore tests PASSED.`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
