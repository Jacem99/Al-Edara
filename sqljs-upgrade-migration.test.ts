/**
 * Isolated real sql.js + production migration compatibility tests.
 * Verifies in-place upgrade preservation (no migration, incremental migrations,
 * idempotent reopen, transactional rollback on failure, zero demo seeding, and
 * downgrade fail-closed guard) strictly in memory — NEVER touches real user data.
 *
 * Execute via: npx tsx tests/sqljs-upgrade-migration.test.ts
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
    // Match production createSqlJsAdapter.query() in src/db/sqlite.ts (prepare/step/free)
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

async function applyUpToVersion(db: any, targetVersion: number): Promise<void> {
  const { directExecutor, runInTx } = createDbHarness(db);
  await runInTx(async (tx) => {
    await tx.run(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )
    `);
    for (const m of MIGRATIONS.filter((x) => x.version <= targetVersion).sort(
      (a, b) => a.version - b.version
    )) {
      await m.up(tx);
      await tx.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
         VALUES (?, ?, datetime('now', 'localtime'))`,
        [m.version, m.name]
      );
    }
    await tx.query(`PRAGMA user_version = ${targetVersion};`);
  });
  void directExecutor;
}

function seedSyntheticUserDataV2(db: any): void {
  db.run(
    `UPDATE teachers_settings SET teacher_name = 'أستاذ اختبار', subject_name = 'رياضيات', phone = '01000000000' WHERE id = 1`
  );
  db.run(
    `INSERT INTO educational_centers (id, name, location, created_at) VALUES (1, 'سنتر اختبار', 'القاهرة', '2026-01-01 10:00:00')`
  );
  db.run(
    `INSERT INTO educational_groups (id, center_id, name, stage, grade, subject, lesson_days, start_time, end_time, created_at)
     VALUES (1, 1, 'مجموعة أ', 'ثانوي', 'الثالث', 'رياضيات', '["الأحد"]', '14:00', '16:00', '2026-01-01 10:00:00')`
  );
  db.run(
    `INSERT INTO students (id, student_code, full_name, group_id, center_id, stage, grade, registration_date, created_at)
     VALUES (1, 1001, 'طالب تجريبي قديم', 1, 1, 'ثانوي', 'الثالث', '2026-01-02', '2026-01-02 10:00:00')`
  );
  db.run(
    `INSERT INTO attendance_records (id, student_id, group_id, center_id, lesson_date, status, created_at)
     VALUES (1, 1, 1, 1, '2026-01-05', 'present', '2026-01-05 14:00:00')`
  );
  db.run(
    `INSERT INTO payments (id, invoice_number, student_id, group_id, center_id, payment_type, amount, payment_date, payment_time, associated_period, created_at)
     VALUES (1, 'INV-UPG-1', 1, 1, 1, 'monthly', 350.0, '2026-01-05', '14:05', '2026-01', '2026-01-05 14:05:00')`
  );
  db.run(
    `INSERT INTO exams (id, center_id, group_id, exam_name, month, week_number, exam_date, max_score, created_at)
     VALUES (1, 1, 1, 'اختبار شهر يناير', '2026-01', 1, '2026-01-10', 50, '2026-01-10 12:00:00')`
  );
  db.run(
    `INSERT INTO exam_grades (id, exam_id, student_id, score, is_absent, created_at)
     VALUES (1, 1, 1, 47.5, 0, '2026-01-10 13:00:00')`
  );
  db.run(
    `INSERT INTO staff_team (id, department, member_name, phone, is_active, created_at)
     VALUES (1, 'سكرتارية', 'موظف اختبار', '01111111111', 1, '2026-01-01 09:00:00')`
  );
  db.run(
    `INSERT INTO backup_history (id, backup_name, file_size, record_count, created_at, status)
     VALUES (1, 'Al-Edara-Full-Backup.db', 4096, 8, '2026-01-10 20:00:00', 'مكتمل')`
  );
}

async function runTests() {
  const SQL = await initSqlJs();
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  };

  await check('Fresh install (v0 -> v8) creates schema without demo students or payments', async () => {
    const db = new SQL.Database();
    try {
      const { directExecutor, runInTx } = createDbHarness(db);
      const res = await applyStructuredMigrations(runInTx, directExecutor);
      assert.equal(res.fromVersion, 0);
      assert.equal(res.toVersion, CURRENT_SCHEMA_VERSION);
      assert.equal(res.mutated, true);
      assert.deepEqual(res.appliedVersions, [1, 2, 3, 4, 5, 6, 7, 8]);
      assert.equal(db.exec('PRAGMA user_version;')[0].values[0][0], CURRENT_SCHEMA_VERSION);
      assert.equal(db.exec('SELECT COUNT(*) FROM teachers_settings;')[0].values[0][0], 1);
      assert.equal(db.exec('SELECT COUNT(*) FROM students;')[0].values[0][0], 0);
      assert.equal(db.exec('SELECT COUNT(*) FROM payments;')[0].values[0][0], 0);
      assert.equal(db.exec('SELECT COUNT(*) FROM staff_employees;')[0].values[0][0], 0);
    } finally {
      db.close();
    }
  });

  await check('In-place update with NO migration (v8 -> v8) preserves all records, SAF URI, and schedule', async () => {
    const dbV1 = new SQL.Database();
    let persistedBytes: Uint8Array;
    try {
      const { directExecutor, runInTx } = createDbHarness(dbV1);
      await applyStructuredMigrations(runInTx, directExecutor);
      seedSyntheticUserDataV2(dbV1);
      dbV1.run(
        `INSERT INTO app_storage_preferences (id, setup_completed, storage_mode, backup_folder_label, backup_folder_uri, backup_folder_verified, backup_folder_permission_ok, updated_at)
         VALUES (1, 1, 'saf', 'AlEdaraBackups', 'content://com.android.externalstorage.documents/tree/primary%3AAlEdaraBackups', 1, 1, '2026-01-12 09:00:00')`
      );
      dbV1.run(
        `INSERT OR REPLACE INTO backup_schedule_settings (id, enabled, frequency, last_backup_at, next_backup_at, last_backup_status, backup_schema_version, updated_at)
         VALUES (1, 1, 'daily', '2026-01-12T08:00:00.000Z', '2026-01-13T08:00:00.000Z', 'success', 8, '2026-01-12 08:00:00')`
      );
      persistedBytes = dbV1.export();
    } finally {
      dbV1.close();
    }

    // Reopen persisted DB as Version 2 APK
    const dbV2 = new SQL.Database(persistedBytes);
    try {
      const { directExecutor, runInTx } = createDbHarness(dbV2);
      const res = await applyStructuredMigrations(runInTx, directExecutor);
      assert.equal(res.fromVersion, 8);
      assert.equal(res.toVersion, 8);
      assert.equal(res.mutated, false);
      assert.deepEqual(res.appliedVersions, []);
      assert.equal(dbV2.exec("SELECT teacher_name FROM teachers_settings WHERE id = 1;")[0].values[0][0], 'أستاذ اختبار');
      assert.equal(dbV2.exec("SELECT full_name FROM students WHERE id = 1;")[0].values[0][0], 'طالب تجريبي قديم');
      assert.equal(dbV2.exec("SELECT amount FROM payments WHERE invoice_number = 'INV-UPG-1';")[0].values[0][0], 350.0);
      assert.equal(dbV2.exec("SELECT backup_folder_uri FROM app_storage_preferences WHERE id = 1;")[0].values[0][0], 'content://com.android.externalstorage.documents/tree/primary%3AAlEdaraBackups');
      assert.equal(dbV2.exec("SELECT frequency FROM backup_schedule_settings WHERE id = 1;")[0].values[0][0], 'daily');
      assert.equal(dbV2.exec("SELECT enabled FROM backup_schedule_settings WHERE id = 1;")[0].values[0][0], 1);
    } finally {
      dbV2.close();
    }
  });

  await check('Incremental upgrade (v2 -> v8) runs only pending migrations and preserves all v2 data', async () => {
    const legacyDb = new SQL.Database();
    let v2Bytes: Uint8Array;
    try {
      await applyUpToVersion(legacyDb, 2);
      seedSyntheticUserDataV2(legacyDb);
      v2Bytes = legacyDb.export();
    } finally {
      legacyDb.close();
    }

    const upgradedDb = new SQL.Database(v2Bytes);
    try {
      const { directExecutor, runInTx } = createDbHarness(upgradedDb);
      const res = await applyStructuredMigrations(runInTx, directExecutor);
      assert.equal(res.fromVersion, 2);
      assert.equal(res.toVersion, CURRENT_SCHEMA_VERSION);
      assert.equal(res.mutated, true);
      assert.deepEqual(res.appliedVersions, [3, 4, 5, 6, 7, 8]);
      assert.equal(upgradedDb.exec('PRAGMA user_version;')[0].values[0][0], CURRENT_SCHEMA_VERSION);

      // Verify custom settings & all v2 rows survived untouched
      assert.equal(upgradedDb.exec('SELECT teacher_name FROM teachers_settings WHERE id = 1;')[0].values[0][0], 'أستاذ اختبار');
      assert.equal(upgradedDb.exec('SELECT COUNT(*) FROM students;')[0].values[0][0], 1);
      assert.equal(upgradedDb.exec('SELECT COUNT(*) FROM attendance_records;')[0].values[0][0], 1);
      assert.equal(upgradedDb.exec('SELECT COUNT(*) FROM payments;')[0].values[0][0], 1);
      assert.equal(upgradedDb.exec('SELECT COUNT(*) FROM exams;')[0].values[0][0], 1);
      assert.equal(upgradedDb.exec('SELECT COUNT(*) FROM exam_grades;')[0].values[0][0], 1);
      assert.equal(upgradedDb.exec('SELECT COUNT(*) FROM staff_team;')[0].values[0][0], 1);
      assert.equal(upgradedDb.exec('SELECT COUNT(*) FROM backup_history;')[0].values[0][0], 1);

      // Verify new tables & columns exist
      const prefCols = upgradedDb
        .exec('PRAGMA table_info(app_storage_preferences);')[0]
        .values.map((r: any[]) => String(r[1]));
      assert.ok(prefCols.includes('backup_folder_uri'));
      assert.ok(prefCols.includes('backup_folder_permission_ok'));
      const schedCols = upgradedDb
        .exec('PRAGMA table_info(backup_schedule_settings);')[0]
        .values.map((r: any[]) => String(r[1]));
      assert.ok(schedCols.includes('frequency'));
      assert.equal(upgradedDb.exec('PRAGMA integrity_check;')[0].values[0][0], 'ok');

      // Reopen upgraded DB -> must be idempotent no-op
      const reopenedBytes = upgradedDb.export();
      const reopened = new SQL.Database(reopenedBytes);
      try {
        const h2 = createDbHarness(reopened);
        const res2 = await applyStructuredMigrations(h2.runInTx, h2.directExecutor);
        assert.equal(res2.mutated, false);
        assert.deepEqual(res2.appliedVersions, []);
        assert.equal(reopened.exec('SELECT COUNT(*) FROM students;')[0].values[0][0], 1);
      } finally {
        reopened.close();
      }
    } finally {
      upgradedDb.close();
    }
  });

  await check('Legacy upgrade (v5 -> v8) preserves attendance late_minutes and adds SAF/schedule tables', async () => {
    const v5Db = new SQL.Database();
    let v5Bytes: Uint8Array;
    try {
      await applyUpToVersion(v5Db, 5);
      seedSyntheticUserDataV2(v5Db);
      v5Db.run('UPDATE attendance_records SET late_minutes = 15 WHERE id = 1');
      v5Bytes = v5Db.export();
    } finally {
      v5Db.close();
    }

    const upgraded = new SQL.Database(v5Bytes);
    try {
      const { directExecutor, runInTx } = createDbHarness(upgraded);
      const res = await applyStructuredMigrations(runInTx, directExecutor);
      assert.equal(res.fromVersion, 5);
      assert.equal(res.toVersion, 8);
      assert.deepEqual(res.appliedVersions, [6, 7, 8]);
      assert.equal(upgraded.exec('SELECT late_minutes FROM attendance_records WHERE id = 1;')[0].values[0][0], 15);
      assert.equal(upgraded.exec('SELECT COUNT(*) FROM backup_schedule_settings;')[0].values[0][0], 1);
    } finally {
      upgraded.close();
    }
  });

  await check('Migration failure rolls back atomically leaving DB schema and user rows intact', async () => {
    const db = new SQL.Database();
    try {
      await applyUpToVersion(db, 6);
      seedSyntheticUserDataV2(db);
      db.run(
        `INSERT INTO app_storage_preferences (id, setup_completed, storage_mode, backup_folder_uri, updated_at)
         VALUES (1, 1, 'saf', 'content://tree/keep-me', '2026-01-12 09:00:00')`
      );
      const { runInTx } = createDbHarness(db);

      await assert.rejects(
        () =>
          runInTx(async (tx) => {
            await tx.run(`CREATE TABLE partial_migration_artifact (id INTEGER PRIMARY KEY)`);
            await tx.run(`INSERT INTO schema_migrations (version, name, applied_at) VALUES (99, 'broken', '2026-01-12')`);
            await tx.run(`INVALID SQL SYNTAX TO FORCE ROLLBACK`);
          }),
        /syntax/i
      );

      // Verify full rollback: artifact table absent, version stays 6, user data untouched
      const artifact = db.exec(
        `SELECT name FROM sqlite_master WHERE type='table' AND name='partial_migration_artifact';`
      );
      assert.equal(artifact.length, 0);
      assert.equal(db.exec('SELECT MAX(version) FROM schema_migrations;')[0].values[0][0], 6);
      assert.equal(db.exec('PRAGMA user_version;')[0].values[0][0], 6);
      assert.equal(db.exec('SELECT full_name FROM students WHERE id = 1;')[0].values[0][0], 'طالب تجريبي قديم');
      assert.equal(db.exec('SELECT backup_folder_uri FROM app_storage_preferences WHERE id = 1;')[0].values[0][0], 'content://tree/keep-me');
      assert.equal(db.exec('PRAGMA integrity_check;')[0].values[0][0], 'ok');
    } finally {
      db.close();
    }
  });

  await check('Downgrade guard fails closed if DB schema_migrations version exceeds CURRENT_SCHEMA_VERSION', async () => {
    const db = new SQL.Database();
    try {
      const { directExecutor, runInTx } = createDbHarness(db);
      await applyStructuredMigrations(runInTx, directExecutor);
      seedSyntheticUserDataV2(db);
      db.run(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES (99, 'future_release', '2027-01-01')`
      );

      await assert.rejects(
        () => applyStructuredMigrations(runInTx, directExecutor),
        /99/
      );

      // Ensure DB was NOT wiped or replaced
      assert.equal(db.exec('SELECT COUNT(*) FROM students;')[0].values[0][0], 1);
      assert.equal(db.exec('SELECT MAX(version) FROM schema_migrations;')[0].values[0][0], 99);
    } finally {
      db.close();
    }
  });

  await check('Every supported intermediate schema version (v1..v7 -> v8) upgrades cleanly with zero data loss, zero duplicates, valid FKs, and idempotent reopen', async () => {
    for (const startVersion of [1, 2, 3, 4, 5, 6, 7]) {
      const srcDb = new SQL.Database();
      let snapshotBytes: Uint8Array;
      try {
        await applyUpToVersion(srcDb, startVersion);
        srcDb.exec('PRAGMA foreign_keys = ON;');
        if (startVersion === 1) {
          srcDb.run(
            `INSERT INTO teachers_settings (
              id, teacher_name, subject_name, phone,
              whatsapp_attendance_template, whatsapp_absence_template,
              whatsapp_general_template, whatsapp_report_template, updated_at
            ) VALUES (1, 'أستاذ قديم', 'فيزياء', '01000000000', 'a', 'b', 'c', 'd', '2026-01-01 08:00:00')`
          );
        }
        seedSyntheticUserDataV2(srcDb);

        if (startVersion >= 3) {
          srcDb.run(
            `INSERT INTO departments (id, name, created_at) VALUES (1, 'قسم الدعم', '2026-01-03 10:00:00')`
          );
          srcDb.run(
            `INSERT INTO staff_employees (id, full_name, phone, created_at) VALUES (1, 'موظف موارد اختبار', '01222222222', '2026-01-03 10:00:00')`
          );
          srcDb.run(
            `INSERT INTO department_memberships (id, employee_id, department_id, joined_at, created_at)
             VALUES (1, 1, 1, '2026-01-03', '2026-01-03 10:00:00')`
          );
        }
        if (startVersion >= 4) {
          srcDb.run(
            `INSERT INTO hr_holidays (id, title, start_date, end_date, scope, department_id, created_at)
             VALUES (1, 'إجازة اختبار', '2026-01-25', '2026-01-25', 'all', NULL, '2026-01-04 10:00:00')`
          );
          srcDb.run(
            `INSERT INTO hr_audit_logs (id, entity_type, entity_id, action_type, old_values_json, new_values_json, actor_user_id, created_at)
             VALUES (1, 'holiday', 1, 'create', NULL, '{"title":"إجازة اختبار"}', 'tester', '2026-01-04 10:00:00')`
          );
        }
        if (startVersion >= 5) {
          srcDb.run(`UPDATE attendance_records SET late_minutes = 12 WHERE id = 1`);
        }
        if (startVersion >= 6) {
          srcDb.run(
            `INSERT INTO app_storage_preferences (id, setup_completed, storage_mode, backup_folder_label, backup_folder_uri, updated_at)
             VALUES (1, 1, 'saf', 'AlEdaraV6', 'content://tree/v${startVersion}-keep', '2026-01-12 09:00:00')`
          );
        }
        if (startVersion >= 7) {
          srcDb.run(
            `INSERT OR REPLACE INTO backup_schedule_settings (id, enabled, frequency, last_backup_status, updated_at)
             VALUES (1, 1, 'weekly', 'success', '2026-01-12 09:00:00')`
          );
        }

        snapshotBytes = srcDb.export();
      } finally {
        srcDb.close();
      }

      const upgraded = new SQL.Database(snapshotBytes);
      try {
        upgraded.exec('PRAGMA foreign_keys = ON;');
        const { directExecutor, runInTx } = createDbHarness(upgraded);
        const res = await applyStructuredMigrations(runInTx, directExecutor);
        assert.equal(res.fromVersion, startVersion, `v${startVersion} fromVersion`);
        assert.equal(res.toVersion, CURRENT_SCHEMA_VERSION, `v${startVersion} toVersion`);
        assert.equal(res.mutated, true, `v${startVersion} mutated`);
        const expectedApplied = Array.from(
          { length: CURRENT_SCHEMA_VERSION - startVersion },
          (_, i) => startVersion + 1 + i
        );
        assert.deepEqual(res.appliedVersions, expectedApplied, `v${startVersion} appliedVersions`);
        assert.equal(upgraded.exec('PRAGMA user_version;')[0].values[0][0], CURRENT_SCHEMA_VERSION, `v${startVersion} user_version`);
        assert.equal(upgraded.exec('PRAGMA integrity_check;')[0].values[0][0], 'ok', `v${startVersion} integrity_check`);
        assert.equal(upgraded.exec('PRAGMA foreign_key_check;').length, 0, `v${startVersion} foreign_key_check`);

        // Verify zero data loss & zero row duplication
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM teachers_settings;')[0].values[0][0], 1);
        assert.equal(upgraded.exec("SELECT teacher_name FROM teachers_settings WHERE id = 1;")[0].values[0][0], 'أستاذ اختبار');
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM students;')[0].values[0][0], 1);
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM attendance_records;')[0].values[0][0], 1);
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM payments;')[0].values[0][0], 1);
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM exams;')[0].values[0][0], 1);
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM exam_grades;')[0].values[0][0], 1);
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM staff_team;')[0].values[0][0], 1);
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM backup_history;')[0].values[0][0], 1);
        assert.equal(upgraded.exec('SELECT COUNT(*) FROM backup_schedule_settings;')[0].values[0][0], 1);

        if (startVersion >= 3) {
          assert.equal(upgraded.exec('SELECT COUNT(*) FROM departments;')[0].values[0][0], 1);
          assert.equal(upgraded.exec('SELECT COUNT(*) FROM staff_employees;')[0].values[0][0], 1);
          assert.equal(upgraded.exec('SELECT COUNT(*) FROM department_memberships;')[0].values[0][0], 1);
        }
        if (startVersion >= 4) {
          assert.equal(upgraded.exec('SELECT COUNT(*) FROM hr_holidays;')[0].values[0][0], 1);
          assert.equal(upgraded.exec('SELECT COUNT(*) FROM hr_audit_logs;')[0].values[0][0], 1);
          // Verify immutable audit log BEFORE DELETE trigger survived upgrade
          assert.throws(() => {
            upgraded.run('DELETE FROM hr_audit_logs WHERE id = 1');
          }, /immutable|لا يمكن|حذف|abort|delete/i);
          assert.equal(upgraded.exec('SELECT COUNT(*) FROM hr_audit_logs;')[0].values[0][0], 1);
        }
        if (startVersion >= 5) {
          assert.equal(upgraded.exec('SELECT late_minutes FROM attendance_records WHERE id = 1;')[0].values[0][0], 12);
        }
        if (startVersion >= 6) {
          assert.equal(
            upgraded.exec('SELECT backup_folder_uri FROM app_storage_preferences WHERE id = 1;')[0].values[0][0],
            `content://tree/v${startVersion}-keep`
          );
        }
        if (startVersion >= 7) {
          assert.equal(upgraded.exec('SELECT frequency FROM backup_schedule_settings WHERE id = 1;')[0].values[0][0], 'weekly');
          assert.equal(upgraded.exec('SELECT enabled FROM backup_schedule_settings WHERE id = 1;')[0].values[0][0], 1);
        }

        // Verify v5 late_minutes default (0) on new rows while keeping existing rows intact
        upgraded.run(
          `INSERT INTO attendance_records (id, student_id, group_id, center_id, lesson_date, status, created_at)
           VALUES (2, 1, 1, 1, '2026-01-06', 'present', '2026-01-06 14:00:00')`
        );
        assert.equal(upgraded.exec('SELECT late_minutes FROM attendance_records WHERE id = 2;')[0].values[0][0], 0);

        // Verify foreign key enforcement blocks orphan student payment
        assert.throws(() => {
          upgraded.run(
            `INSERT INTO payments (invoice_number, student_id, group_id, center_id, payment_type, amount, payment_date, payment_time, associated_period, created_at)
             VALUES ('INV-ORPHAN', 9999, 1, 1, 'monthly', 100.0, '2026-01-07', '10:00', '2026-01', '2026-01-07 10:00:00')`
          );
        }, /FOREIGN KEY/i);

        // Export & reopen upgraded DB -> verify strictly idempotent no-op
        const reopenedBytes = upgraded.export();
        const reopened = new SQL.Database(reopenedBytes);
        try {
          const h2 = createDbHarness(reopened);
          const res2 = await applyStructuredMigrations(h2.runInTx, h2.directExecutor);
          assert.equal(res2.mutated, false);
          assert.deepEqual(res2.appliedVersions, []);
          assert.equal(reopened.exec('PRAGMA user_version;')[0].values[0][0], CURRENT_SCHEMA_VERSION);
          assert.equal(reopened.exec('SELECT COUNT(*) FROM students;')[0].values[0][0], 1);
          assert.equal(reopened.exec('SELECT COUNT(*) FROM attendance_records;')[0].values[0][0], 2);
          assert.equal(reopened.exec('PRAGMA foreign_key_check;').length, 0);
        } finally {
          reopened.close();
        }
      } finally {
        upgraded.close();
      }
    }
  });

  await check('PRAGMA user_version rolls back atomically when a migration transaction fails', async () => {
    const db = new SQL.Database();
    try {
      await applyUpToVersion(db, 6);
      const { runInTx } = createDbHarness(db);
      await assert.rejects(() =>
        runInTx(async (tx) => {
          await tx.query('PRAGMA user_version = 99;');
          await tx.run('INVALID SQL TO TRIGGER ROLLBACK');
        })
      );
      assert.equal(db.exec('PRAGMA user_version;')[0].values[0][0], 6);
    } finally {
      db.close();
    }
  });

  console.log(`\nALL ${passed} isolated sql.js upgrade & migration compatibility tests PASSED.`);
}

runTests().catch((err) => {
  console.error('UPGRADE/MIGRATION TEST FAILED:', err);
  process.exit(1);
});
