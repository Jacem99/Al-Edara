package com.aledara.teachermanager;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

/**
 * Fully isolated Android Instrumentation tests for native SQLite backup validation,
 * shared BackupRestoreLock mutual exclusion & ownerToken enforcement, multi-thread
 * worker/restore contention, atomic journal writes, WAL/SHM guard moves, and
 * all crash recovery phases (PREPARING, SAFETY_VERIFIED, SWAPPING, VERIFYING,
 * live_verified_pending_commit).
 *
 * Uses STRICTLY isolated temp files inside `cacheDir/test_aledara_backup_isolated`.
 * NEVER touches `al_edara_mainSQLite.db` or the real app `restore_journal.json`.
 *
 * NOTE: Requires Android SDK + emulator/device (`./gradlew connectedDebugAndroidTest`).
 */
@RunWith(AndroidJUnit4.class)
public class BackupRestoreInstrumentedTest {
    private Context context;
    private File testDir;
    private File isolatedDb;
    private File isolatedLockFile;
    private File isolatedJournalFile;
    private File isolatedSafetyFile;
    private File[] allowedRoots;

    @Before
    public void setUp() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        testDir = new File(context.getCacheDir(), "test_aledara_backup_isolated");
        if (testDir.exists()) {
            deleteRecursive(testDir);
        }
        //noinspection ResultOfMethodCallIgnored
        testDir.mkdirs();
        isolatedDb = new File(testDir, "test_aledara_restore_isolated.db");
        isolatedLockFile = new File(testDir, ".isolated_lock");
        isolatedJournalFile = new File(testDir, "isolated_restore_journal.json");
        isolatedSafetyFile = new File(testDir, "isolated_safety.db");
        allowedRoots = new File[] { testDir };
    }

    @After
    public void tearDown() {
        if (testDir != null && testDir.exists()) {
            deleteRecursive(testDir);
        }
    }

    private void createSyntheticValidDb(File dbFile, int schemaVersion, boolean includePayments, boolean includeInvoiceColumn, String studentName) {
        if (dbFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dbFile.delete();
        }
        SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(dbFile, null);
        try {
            db.execSQL("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT);");
            for (int v = 1; v <= Math.min(schemaVersion, 8); v++) {
                db.execSQL("INSERT INTO schema_migrations (version, name, applied_at) VALUES (" + v + ", 'm" + v + "', '2026-01-01');");
            }
            if (schemaVersion > 8) {
                db.execSQL("INSERT INTO schema_migrations (version, name, applied_at) VALUES (" + schemaVersion + ", 'future', '2026-01-01');");
            }

            db.execSQL("CREATE TABLE teachers_settings (id INTEGER PRIMARY KEY, teacher_name TEXT, subject_name TEXT, phone TEXT);");
            db.execSQL("CREATE TABLE staff_team (id INTEGER PRIMARY KEY, full_name TEXT);");
            db.execSQL("CREATE TABLE subjects (id INTEGER PRIMARY KEY, name TEXT);");
            db.execSQL("CREATE TABLE educational_centers (id INTEGER PRIMARY KEY, name TEXT);");
            db.execSQL("CREATE TABLE educational_groups (id INTEGER PRIMARY KEY, center_id INTEGER, name TEXT, stage TEXT, grade TEXT, subject TEXT);");
            db.execSQL("CREATE TABLE whatsapp_group_links (id INTEGER PRIMARY KEY, group_id INTEGER);");
            db.execSQL("CREATE TABLE students (id INTEGER PRIMARY KEY, student_code TEXT, full_name TEXT, group_id INTEGER, center_id INTEGER);");
            db.execSQL("CREATE TABLE attendance_records (id INTEGER PRIMARY KEY, student_id INTEGER, group_id INTEGER, center_id INTEGER, lesson_date TEXT, status TEXT);");
            if (includePayments) {
                String invoiceCol = includeInvoiceColumn ? "invoice_number TEXT, " : "";
                db.execSQL("CREATE TABLE payments (id INTEGER PRIMARY KEY, " + invoiceCol + "student_id INTEGER, group_id INTEGER, center_id INTEGER, payment_type TEXT, amount REAL, payment_date TEXT);");
            }
            db.execSQL("CREATE TABLE exams (id INTEGER PRIMARY KEY, center_id INTEGER, group_id INTEGER, exam_name TEXT, max_score REAL);");
            db.execSQL("CREATE TABLE exam_grades (id INTEGER PRIMARY KEY, exam_id INTEGER, student_id INTEGER, score REAL, is_absent INTEGER);");
            db.execSQL("CREATE TABLE custom_message_templates (id INTEGER PRIMARY KEY, title TEXT);");
            db.execSQL("CREATE TABLE whatsapp_logs (id INTEGER PRIMARY KEY, message TEXT);");
            db.execSQL("CREATE TABLE backup_history (id INTEGER PRIMARY KEY, backup_name TEXT, file_size INTEGER, record_count INTEGER, created_at TEXT, status TEXT);");

            if (schemaVersion >= 3) {
                db.execSQL("CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT);");
                db.execSQL("CREATE TABLE staff_employees (id INTEGER PRIMARY KEY, full_name TEXT);");
                db.execSQL("CREATE TABLE department_memberships (id INTEGER PRIMARY KEY, employee_id INTEGER, department_id INTEGER, joined_at TEXT);");
                db.execSQL("CREATE TABLE employee_salary_history (id INTEGER PRIMARY KEY, employee_id INTEGER);");
                db.execSQL("CREATE TABLE employee_attendance_records (id INTEGER PRIMARY KEY, employee_id INTEGER);");
                db.execSQL("CREATE TABLE employee_attendance_audit_logs (id INTEGER PRIMARY KEY, employee_id INTEGER);");
                db.execSQL("CREATE TABLE employee_payroll_records (id INTEGER PRIMARY KEY, employee_id INTEGER, department_id INTEGER, payroll_month TEXT, base_salary REAL, net_salary REAL, payroll_status TEXT);");
                db.execSQL("CREATE TABLE employee_payroll_adjustments (id INTEGER PRIMARY KEY, payroll_id INTEGER);");
            }
            if (schemaVersion >= 4) {
                db.execSQL("CREATE TABLE hr_holidays (id INTEGER PRIMARY KEY, title TEXT, start_date TEXT, end_date TEXT, scope TEXT);");
                db.execSQL("CREATE TABLE hr_leave_records (id INTEGER PRIMARY KEY, employee_id INTEGER, department_id INTEGER, start_date TEXT, end_date TEXT, status TEXT);");
                db.execSQL("CREATE TABLE hr_audit_logs (id INTEGER PRIMARY KEY, entity_type TEXT, action_type TEXT, new_values_json TEXT, actor_user_id TEXT);");
            }
            if (schemaVersion >= 6) {
                db.execSQL("CREATE TABLE app_storage_preferences (id INTEGER PRIMARY KEY, setup_completed INTEGER, storage_mode TEXT, backup_folder_uri TEXT);");
            }
            if (schemaVersion >= 7) {
                db.execSQL("CREATE TABLE backup_schedule_settings (id INTEGER PRIMARY KEY, enabled INTEGER, frequency TEXT);");
            }

            db.execSQL("INSERT INTO students (id, student_code, full_name, group_id, center_id) VALUES (1, 'S1', ?, 1, 1);", new Object[] { studentName });
            if (includePayments && includeInvoiceColumn) {
                db.execSQL("INSERT INTO payments (id, invoice_number, student_id, group_id, center_id, payment_type, amount, payment_date) VALUES (1, 'INV-1', 1, 1, 1, 'monthly', 100.0, '2026-01-01');");
            }
        } finally {
            db.close();
        }
    }

    private void createSyntheticValidDb(File dbFile, int schemaVersion, boolean includePayments) {
        createSyntheticValidDb(dbFile, schemaVersion, includePayments, true, "طالب اختبار");
    }

    @Test
    public void testValidBackupPassesAndChecksumVerified() throws Exception {
        createSyntheticValidDb(isolatedDb, 8, true);
        String checksum = SafBackupHelper.computeFileChecksum(isolatedDb);

        BackupSchemaValidator.ValidationResult res =
                BackupSchemaValidator.validateBackupFile(isolatedDb, checksum);
        assertEquals(8, res.schemaVersion);
        assertEquals("verified", res.checksumStatus);
        assertEquals(1L, (long) res.tableCounts.get("students"));
        assertEquals(1L, (long) res.tableCounts.get("payments"));
    }

    @Test
    public void testMissingPaymentsTableIsRejected() {
        createSyntheticValidDb(isolatedDb, 8, false);
        try {
            BackupSchemaValidator.validateBackupFile(isolatedDb, null);
            fail("Backup missing payments table MUST be rejected");
        } catch (Exception expected) {
            assertTrue(expected.getMessage().contains("payments"));
        }
    }

    @Test
    public void testMissingRequiredColumnIsRejectedViaApi24SafeJoin() {
        createSyntheticValidDb(isolatedDb, 8, true, false, "طالب");
        try {
            BackupSchemaValidator.validateBackupFile(isolatedDb, null);
            fail("Backup missing payments.invoice_number column MUST be rejected");
        } catch (Exception expected) {
            assertTrue(expected.getMessage().contains("invoice_number"));
        }
    }

    @Test
    public void testFutureSchemaVersionIsRejected() {
        createSyntheticValidDb(isolatedDb, 99, true);
        try {
            BackupSchemaValidator.validateBackupFile(isolatedDb, null);
            fail("Future schema v99 MUST be rejected");
        } catch (Exception expected) {
            assertTrue(expected.getMessage().contains("v99"));
        }
    }

    @Test
    public void testCorruptAndChecksumMismatchRejected() throws Exception {
        try (FileOutputStream fos = new FileOutputStream(isolatedDb)) {
            fos.write("CORRUPT DATA".getBytes(StandardCharsets.UTF_8));
        }
        try {
            BackupSchemaValidator.validateBackupFile(isolatedDb, null);
            fail("Corrupt file MUST be rejected");
        } catch (Exception expected) {
            assertNotNull(expected.getMessage());
        }

        File validDb = new File(testDir, "valid_checksum.db");
        createSyntheticValidDb(validDb, 8, true);
        try {
            BackupSchemaValidator.validateBackupFile(validDb, "invalid_checksum");
            fail("Checksum mismatch MUST be rejected");
        } catch (Exception expected) {
            assertTrue(expected.getMessage().contains("Checksum"));
        }
    }

    @Test
    public void testLockMutualExclusionAndOwnerTokenEnforcement() {
        BackupRestoreLock.LockHandle restoreLock = BackupRestoreLock.tryAcquireOnFile(
                isolatedLockFile, isolatedJournalFile, BackupRestoreLock.OWNER_RESTORE, false);
        assertNotNull("Restore lock should be acquired", restoreLock);
        try {
            BackupRestoreLock.LockHandle backupAttempt = BackupRestoreLock.tryAcquireOnFile(
                    isolatedLockFile, isolatedJournalFile, BackupRestoreLock.OWNER_BACKUP, false);
            assertNull("Backup lock MUST be blocked while restore holds lock", backupAttempt);

            BackupRestoreLock.LockHandle recoveryAttempt = BackupRestoreLock.tryAcquireOnFile(
                    isolatedLockFile, isolatedJournalFile, BackupRestoreLock.OWNER_BACKUP, true);
            assertNull("Worker recovery lock MUST ALSO be blocked while restore holds lock", recoveryAttempt);

            assertFalse("Wrong token MUST NOT release active lock",
                    BackupRestoreLock.releaseIfTokenMatches(restoreLock, "wrong-token-123"));
            assertTrue("Matching token MUST release active lock",
                    BackupRestoreLock.releaseIfTokenMatches(restoreLock, restoreLock.getToken()));
        } finally {
            BackupRestoreLock.release(restoreLock);
        }

        BackupRestoreLock.LockHandle backupAfter = BackupRestoreLock.tryAcquireOnFile(
                isolatedLockFile, isolatedJournalFile, BackupRestoreLock.OWNER_BACKUP, false);
        assertNotNull("Backup lock should succeed after restore releases lock", backupAfter);
        BackupRestoreLock.release(backupAfter);
    }

    @Test
    public void testMultiThreadWorkerAndRestoreContention() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch restoreAcquired = new CountDownLatch(1);
        CountDownLatch allowRestoreRelease = new CountDownLatch(1);
        AtomicBoolean workerBlockedDuringRestore = new AtomicBoolean(false);
        AtomicBoolean workerAcquiredAfterRelease = new AtomicBoolean(false);

        try {
            pool.submit(() -> {
                BackupRestoreLock.LockHandle h = BackupRestoreLock.tryAcquireOnFile(
                        isolatedLockFile, isolatedJournalFile, BackupRestoreLock.OWNER_RESTORE, false);
                assertNotNull(h);
                restoreAcquired.countDown();
                try {
                    allowRestoreRelease.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException ignored) {
                } finally {
                    BackupRestoreLock.release(h);
                }
            });

            assertTrue(restoreAcquired.await(5, TimeUnit.SECONDS));

            CountDownLatch workerDone = new CountDownLatch(1);
            pool.submit(() -> {
                try {
                    BackupRestoreLock.LockHandle during = BackupRestoreLock.tryAcquireOnFile(
                            isolatedLockFile, isolatedJournalFile, BackupRestoreLock.OWNER_BACKUP, true);
                    workerBlockedDuringRestore.set(during == null);
                    if (during != null) BackupRestoreLock.release(during);
                } finally {
                    workerDone.countDown();
                }
            });
            assertTrue(workerDone.await(5, TimeUnit.SECONDS));
            assertTrue("Worker MUST be blocked while foreground restore holds lock", workerBlockedDuringRestore.get());

            allowRestoreRelease.countDown();
            Thread.sleep(100);
            BackupRestoreLock.LockHandle after = BackupRestoreLock.tryAcquireOnFile(
                    isolatedLockFile, isolatedJournalFile, BackupRestoreLock.OWNER_BACKUP, true);
            workerAcquiredAfterRelease.set(after != null);
            if (after != null) BackupRestoreLock.release(after);
            assertTrue("Worker MUST acquire lock cleanly after restore finishes", workerAcquiredAfterRelease.get());
        } finally {
            allowRestoreRelease.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    public void testWriteJournalRenameFailurePreservesPreviousJournal() throws Exception {
        BackupRestoreLock.writeJournalToFile(
                isolatedJournalFile,
                BackupRestoreLock.PHASE_PREPARING,
                isolatedDb.getAbsolutePath(),
                null,
                null,
                isolatedSafetyFile.getAbsolutePath(),
                "abc_123",
                BackupRestoreLock.DEFAULT_FILE_OPS
        );
        assertTrue(BackupRestoreLock.isJournalPending(isolatedJournalFile));

        BackupRestoreLock.FileOps failRenameOps = new BackupRestoreLock.FileOps() {
            @Override
            public void copyFileFsync(File src, File dst) throws IOException {
                BackupRestoreLock.copyFileFsync(src, dst);
            }

            @Override
            public boolean rename(File src, File dst) {
                return false;
            }

            @Override
            public void fsyncDirectory(File dir) {
            }

            @Override
            public boolean isDbHealthyWithSchema(File dbFile, String expectedChecksum) {
                return BackupRestoreLock.DEFAULT_FILE_OPS.isDbHealthyWithSchema(dbFile, expectedChecksum);
            }

            @Override
            public boolean isDbQuickIntegrityOk(File dbFile) {
                return BackupRestoreLock.DEFAULT_FILE_OPS.isDbQuickIntegrityOk(dbFile);
            }
        };

        try {
            BackupRestoreLock.writeJournalToFile(
                    isolatedJournalFile,
                    BackupRestoreLock.PHASE_SWAPPING,
                    isolatedDb.getAbsolutePath(),
                    null,
                    null,
                    isolatedSafetyFile.getAbsolutePath(),
                    "xyz_999",
                    failRenameOps
            );
            fail("Expected IOException when journal rename fails");
        } catch (IOException expected) {
            assertTrue(expected.getMessage().contains("rename failed"));
        }

        // Previous journal must remain intact and pending
        assertTrue(isolatedJournalFile.exists());
        assertTrue(BackupRestoreLock.isJournalPending(isolatedJournalFile));
    }

    @Test
    public void testCrashInPreparingAndSafetyVerifiedLeavesLiveIntact() throws Exception {
        File liveDb = new File(testDir, "prep_live.db");
        createSyntheticValidDb(liveDb, 8, true);

        for (String phase : new String[] { BackupRestoreLock.PHASE_PREPARING, BackupRestoreLock.PHASE_SAFETY_VERIFIED }) {
            BackupRestoreLock.writeJournalToFile(
                    isolatedJournalFile,
                    phase,
                    liveDb.getAbsolutePath(),
                    new File(testDir, "prep_live.db.prev_guard").getAbsolutePath(),
                    new File(testDir, "prep_live.db.candidate_tmp").getAbsolutePath(),
                    isolatedSafetyFile.getAbsolutePath(),
                    "dead_beef",
                    BackupRestoreLock.DEFAULT_FILE_OPS
            );
            BackupRestoreLock.RecoveryResult rr = BackupRestoreLock.recoverInterruptedRestoreAtPaths(
                    isolatedJournalFile, liveDb, isolatedSafetyFile, allowedRoots, BackupRestoreLock.DEFAULT_FILE_OPS);
            assertTrue(rr.recoveryNeeded);
            assertTrue(rr.recovered);
            assertEquals("aborted_pre_swap_live_intact", rr.actionTaken);
            assertFalse(isolatedJournalFile.exists());
            assertTrue(BackupRestoreLock.isDbFileQuickIntegrityOk(liveDb));
        }
    }

    @Test
    public void testPendingCommitResolutionCommittedOriginalAndAmbiguous() throws Exception {
        File liveDb = new File(testDir, "pc_live.db");
        File prevGuard = new File(testDir, "pc_live.db" + BackupRestoreLock.PREV_GUARD_SUFFIX);

        // (a) Live DB matches expectedChecksum -> finalize commit & clear journal (NO deadlock!)
        createSyntheticValidDb(liveDb, 8, true, true, "نسخة جديدة");
        createSyntheticValidDb(prevGuard, 8, true, true, "نسخة قديمة");
        String candidateChecksum = SafBackupHelper.computeFileChecksum(liveDb);

        BackupRestoreLock.writeJournalToFile(
                isolatedJournalFile,
                BackupRestoreLock.PHASE_VERIFYING,
                liveDb.getAbsolutePath(),
                prevGuard.getAbsolutePath(),
                new File(testDir, "pc_cand.tmp").getAbsolutePath(),
                isolatedSafetyFile.getAbsolutePath(),
                candidateChecksum,
                BackupRestoreLock.DEFAULT_FILE_OPS
        );
        BackupRestoreLock.RecoveryResult committed = BackupRestoreLock.recoverInterruptedRestoreAtPaths(
                isolatedJournalFile, liveDb, isolatedSafetyFile, allowedRoots, BackupRestoreLock.DEFAULT_FILE_OPS);
        assertTrue(committed.recovered);
        assertEquals("committed_verified_candidate", committed.actionTaken);
        assertFalse(isolatedJournalFile.exists());
        assertFalse(prevGuard.exists());

        // (b) Live DB matches prevGuard checksum -> swap aborted cleanly
        createSyntheticValidDb(liveDb, 8, true, true, "نسخة أصلية");
        createSyntheticValidDb(prevGuard, 8, true, true, "نسخة أصلية");
        BackupRestoreLock.writeJournalToFile(
                isolatedJournalFile,
                BackupRestoreLock.PHASE_SWAPPING,
                liveDb.getAbsolutePath(),
                prevGuard.getAbsolutePath(),
                new File(testDir, "pc_cand.tmp").getAbsolutePath(),
                isolatedSafetyFile.getAbsolutePath(),
                "different_candidate_checksum",
                BackupRestoreLock.DEFAULT_FILE_OPS
        );
        BackupRestoreLock.RecoveryResult aborted = BackupRestoreLock.recoverInterruptedRestoreAtPaths(
                isolatedJournalFile, liveDb, isolatedSafetyFile, allowedRoots, BackupRestoreLock.DEFAULT_FILE_OPS);
        assertTrue(aborted.recovered);
        assertEquals("aborted_swap_original_intact", aborted.actionTaken);
        assertFalse(isolatedJournalFile.exists());

        // (c) Ambiguous state: liveDb matches neither candidate nor prevGuard -> FAIL CLOSED and KEEP journal & guard
        createSyntheticValidDb(liveDb, 8, true, true, "طالب ثالث غامض");
        createSyntheticValidDb(prevGuard, 8, true, true, "نسخة أصلية مختلفة");
        BackupRestoreLock.writeJournalToFile(
                isolatedJournalFile,
                BackupRestoreLock.PHASE_SWAPPING,
                liveDb.getAbsolutePath(),
                prevGuard.getAbsolutePath(),
                new File(testDir, "pc_cand.tmp").getAbsolutePath(),
                isolatedSafetyFile.getAbsolutePath(),
                "expected_other_checksum",
                BackupRestoreLock.DEFAULT_FILE_OPS
        );
        BackupRestoreLock.RecoveryResult ambiguous = BackupRestoreLock.recoverInterruptedRestoreAtPaths(
                isolatedJournalFile, liveDb, isolatedSafetyFile, allowedRoots, BackupRestoreLock.DEFAULT_FILE_OPS);
        assertTrue(ambiguous.recoveryNeeded);
        assertFalse("Ambiguous pending commit MUST fail closed", ambiguous.recovered);
        assertEquals("pending_commit_ambiguous", ambiguous.actionTaken);
        assertTrue("Journal MUST remain intact for diagnostics", isolatedJournalFile.exists());
        assertTrue("prevGuard MUST remain intact", prevGuard.exists());
    }

    @Test
    public void testWalShmGuardAndPartialCopyRecoveryPreservesData() throws Exception {
        File liveDb = new File(testDir, "sim_live.db");
        File prevGuard = new File(testDir, "sim_live.db" + BackupRestoreLock.PREV_GUARD_SUFFIX);
        File liveWal = new File(testDir, "sim_live.db" + BackupRestoreLock.WAL_SUFFIX);
        File liveShm = new File(testDir, "sim_live.db" + BackupRestoreLock.SHM_SUFFIX);

        createSyntheticValidDb(prevGuard, 8, true);
        createSyntheticValidDb(isolatedSafetyFile, 8, true);
        // Simulate partial/corrupt live DB remaining on disk after interrupted copyFileFsync
        try (FileOutputStream fos = new FileOutputStream(liveDb)) {
            fos.write("PARTIAL_CORRUPT_DB".getBytes(StandardCharsets.UTF_8));
        }
        try (FileOutputStream fos = new FileOutputStream(liveWal)) {
            fos.write("wal".getBytes(StandardCharsets.UTF_8));
        }
        try (FileOutputStream fos = new FileOutputStream(liveShm)) {
            fos.write("shm".getBytes(StandardCharsets.UTF_8));
        }

        BackupRestoreLock.moveWalShmToGuard(liveDb, prevGuard);
        assertFalse(liveWal.exists());
        assertFalse(liveShm.exists());
        assertTrue(new File(prevGuard.getAbsolutePath() + BackupRestoreLock.WAL_SUFFIX).exists());

        BackupRestoreLock.writeJournalToFile(
                isolatedJournalFile,
                BackupRestoreLock.PHASE_SWAPPING,
                liveDb.getAbsolutePath(),
                prevGuard.getAbsolutePath(),
                new File(testDir, "sim_candidate.tmp").getAbsolutePath(),
                isolatedSafetyFile.getAbsolutePath(),
                null,
                BackupRestoreLock.DEFAULT_FILE_OPS
        );

        BackupRestoreLock.RecoveryResult recovery = BackupRestoreLock.recoverInterruptedRestoreAtPaths(
                isolatedJournalFile, liveDb, isolatedSafetyFile, allowedRoots, BackupRestoreLock.DEFAULT_FILE_OPS);
        assertTrue(recovery.recoveryNeeded);
        assertTrue(recovery.recovered);
        assertEquals("recovered_from_prev_guard", recovery.actionTaken);
        assertTrue(liveDb.exists());
        assertTrue(BackupRestoreLock.isDbFileQuickIntegrityOk(liveDb));
        assertFalse(isolatedJournalFile.exists());
    }

    @Test
    public void testSafMissingPermissionAndCrossTreeUriRejected() {
        Uri fakeTree = Uri.parse("content://com.android.externalstorage.documents/tree/primary%3AAlEdara");
        Uri crossTreeDoc = Uri.parse("content://com.android.externalstorage.documents/tree/primary%3AOther/document/primary%3AOther%2Fbackup.db");
        assertFalse(SafBackupHelper.isDocumentWithinTree(fakeTree, crossTreeDoc));

        try {
            SafBackupHelper.streamSafDocumentToStagingFile(
                    context,
                    fakeTree,
                    crossTreeDoc,
                    new File(testDir, "should_not_exist.db"),
                    null
            );
            fail("Ungranted / cross-tree SAF read MUST throw");
        } catch (Exception expected) {
            assertNotNull(expected.getMessage());
        }
        assertFalse(new File(testDir, "should_not_exist.db").exists());
    }

    private void deleteRecursive(File file) {
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }
}
