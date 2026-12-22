package com.aledara.teachermanager;

import org.junit.Test;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

/**
 * Pure JVM unit tests (no Android runtime / no org.json / no SQLiteDatabase stubs)
 * for Backup & Restore validation, minSdk 24 string joining, SAF containment checks,
 * checksum verification, lock staleness, journal phases, and fault-injected file swaps.
 *
 * NOTE: Requires JDK + Gradle to compile and run (`./gradlew testDebugUnitTest`).
 */
public class BackupRestoreUnitTest {

    private static byte[] makeFakeSqliteBytes(int totalSize, byte fill) {
        byte[] header = "SQLite format 3\0".getBytes(StandardCharsets.US_ASCII);
        byte[] data = new byte[Math.max(totalSize, 128)];
        System.arraycopy(header, 0, data, 0, header.length);
        for (int i = header.length; i < data.length; i++) {
            data[i] = (byte) ((fill + i) & 0x7f);
        }
        return data;
    }

    private static void writeBytes(File f, byte[] bytes) throws IOException {
        try (FileOutputStream fos = new FileOutputStream(f)) {
            fos.write(bytes);
            fos.flush();
        }
    }

    private static byte[] readBytes(File f) throws IOException {
        return Files.readAllBytes(f.toPath());
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    @Test
    public void testEligibleBackupFileNameFiltering() {
        assertTrue(SafBackupHelper.isEligibleBackupFileName("Al-Edara-Full-Backup.db"));
        assertTrue(SafBackupHelper.isEligibleBackupFileName("archive_2026.sqlite"));
        assertFalse(SafBackupHelper.isEligibleBackupFileName(null));
        assertFalse(SafBackupHelper.isEligibleBackupFileName(""));
        assertFalse(SafBackupHelper.isEligibleBackupFileName(".aledara_saf_probe_123.tmp"));
        assertFalse(SafBackupHelper.isEligibleBackupFileName("Al-Edara-Full-Backup.db.aledara_tmp_123.tmp"));
        assertFalse(SafBackupHelper.isEligibleBackupFileName("Al-Edara-Full-Backup.prev.123.db"));
        assertFalse(SafBackupHelper.isEligibleBackupFileName("notes.txt"));
        assertFalse(SafBackupHelper.isEligibleBackupFileName("backup.json"));
    }

    @Test
    public void testJoinStringsApi24Safe() {
        assertEquals("", BackupSchemaValidator.joinStrings(null, ", "));
        assertEquals("", BackupSchemaValidator.joinStrings(Collections.<String>emptyList(), ", "));
        assertEquals("payments", BackupSchemaValidator.joinStrings(Collections.singletonList("payments"), ", "));
        assertEquals("payments, students, exams",
                BackupSchemaValidator.joinStrings(Arrays.asList("payments", "students", "exams"), ", "));
        assertEquals("a,,b", BackupSchemaValidator.joinStrings(Arrays.asList("a", null, "b"), ","));
    }

    @Test
    public void testDocumentIdUnderTreeContainment() {
        assertTrue(SafBackupHelper.isDocumentIdUnderTree("primary:AlEdara", "primary:AlEdara"));
        assertTrue(SafBackupHelper.isDocumentIdUnderTree("primary:AlEdara", "primary:AlEdara/Al-Edara-Full-Backup.db"));
        assertTrue(SafBackupHelper.isDocumentIdUnderTree("primary:", "primary:Al-Edara-Full-Backup.db"));
        assertFalse(SafBackupHelper.isDocumentIdUnderTree("primary:AlEdara", "primary:AlEdara2/evil.db"));
        assertFalse(SafBackupHelper.isDocumentIdUnderTree("primary:AlEdara", "primary:AlEdara/../Other/secret.db"));
        assertFalse(SafBackupHelper.isDocumentIdUnderTree("primary:AlEdara", "primary:Other/a.db"));
        assertFalse(SafBackupHelper.isDocumentIdUnderTree("", "primary:AlEdara/a.db"));
        assertFalse(SafBackupHelper.isDocumentIdUnderTree("primary:AlEdara", null));
    }

    @Test
    public void testRequiredTablesIncludePaymentsForAllSchemaVersions() {
        int[] versions = new int[] { 0, 1, 2, 3, 4, 5, 6, 7, 8 };
        for (int v : versions) {
            List<String> tables = BackupSchemaValidator.getRequiredTablesForVersion(v);
            assertTrue("payments must be required for v" + v, tables.contains("payments"));
            assertTrue("students must be required for v" + v, tables.contains("students"));
            assertTrue("attendance_records must be required for v" + v, tables.contains("attendance_records"));
            assertTrue("backup_history must be required for v" + v, tables.contains("backup_history"));
            if (v >= 3) {
                assertTrue("employee_payroll_records required for v" + v, tables.contains("employee_payroll_records"));
            } else {
                assertFalse("employee_payroll_records not required pre-v3", tables.contains("employee_payroll_records"));
            }
            if (v >= 4) {
                assertTrue("hr_audit_logs required for v" + v, tables.contains("hr_audit_logs"));
            }
            if (v >= 6) {
                assertTrue("app_storage_preferences required for v" + v, tables.contains("app_storage_preferences"));
            }
            if (v >= 7) {
                assertTrue("backup_schedule_settings required for v" + v, tables.contains("backup_schedule_settings"));
            }
        }
    }

    @Test
    public void testVerifyInputStreamValidAndChecksumMismatch() throws Exception {
        byte[] payload = makeFakeSqliteBytes(128, (byte) 0x11);

        SafBackupHelper.VerifiedStreamResult res1 =
                SafBackupHelper.verifyInputStream(new ByteArrayInputStream(payload), null);
        assertEquals(128L, res1.length);

        SafBackupHelper.VerifiedStreamResult res2 =
                SafBackupHelper.verifyInputStream(new ByteArrayInputStream(payload), res1.checksum);
        assertEquals(res1.checksum, res2.checksum);

        try {
            SafBackupHelper.verifyInputStream(new ByteArrayInputStream(payload), "deadbeef_00000000");
            fail("Expected checksum mismatch exception");
        } catch (Exception expected) {
            assertTrue(expected.getMessage().contains("بصمة"));
        }
    }

    @Test
    public void testVerifyInputStreamRejectsNonSqlite15ByteAndEmpty() {
        try {
            SafBackupHelper.verifyInputStream(new ByteArrayInputStream(new byte[0]), null);
            fail("Expected empty stream rejection");
        } catch (Exception expected) {
            assertTrue(expected.getMessage() != null && !expected.getMessage().isEmpty());
        }

        byte[] bad16thByte = "SQLite format 3X".getBytes(StandardCharsets.US_ASCII);
        try {
            SafBackupHelper.verifyInputStream(new ByteArrayInputStream(bad16thByte), null);
            fail("Expected rejection when 16th SQLite header byte is not NUL");
        } catch (Exception expected) {
            assertTrue(expected.getMessage().contains("SQLite"));
        }

        byte[] junk = "NOT A SQLITE DATABASE FILE".getBytes(StandardCharsets.UTF_8);
        try {
            SafBackupHelper.verifyInputStream(new ByteArrayInputStream(junk), null);
            fail("Expected non-SQLite rejection");
        } catch (Exception expected) {
            assertTrue(expected.getMessage().contains("SQLite"));
        }
    }

    @Test
    public void testLockTimestampStalenessAndJournalPhases() {
        long now = 1_000_000_000L;
        assertFalse(BackupRestoreLock.isLockTimestampStale(BackupRestoreLock.OWNER_RESTORE, now - 60_000L, now));
        assertTrue(BackupRestoreLock.isLockTimestampStale(BackupRestoreLock.OWNER_RESTORE, now - 6 * 60_000L, now));
        assertFalse(BackupRestoreLock.isLockTimestampStale(BackupRestoreLock.OWNER_BACKUP, now - 6 * 60_000L, now));
        assertTrue(BackupRestoreLock.isLockTimestampStale(BackupRestoreLock.OWNER_BACKUP, now - 11 * 60_000L, now));

        assertTrue(BackupRestoreLock.isIncompleteJournalPhase(BackupRestoreLock.PHASE_PREPARING));
        assertTrue(BackupRestoreLock.isIncompleteJournalPhase(BackupRestoreLock.PHASE_SAFETY_VERIFIED));
        assertTrue(BackupRestoreLock.isIncompleteJournalPhase(BackupRestoreLock.PHASE_SWAPPING));
        assertTrue(BackupRestoreLock.isIncompleteJournalPhase(BackupRestoreLock.PHASE_VERIFYING));
        assertFalse(BackupRestoreLock.isIncompleteJournalPhase(BackupRestoreLock.PHASE_COMMITTED));
        assertFalse(BackupRestoreLock.isIncompleteJournalPhase(""));
    }

    @Test
    public void testReplaceLivePartialCopyFailureNeverTouchesLiveOrSource() throws Exception {
        File dir = Files.createTempDirectory("aledara_jvm_partial_copy").toFile();
        try {
            final byte[] originalLiveBytes = makeFakeSqliteBytes(256, (byte) 0x05);
            final byte[] sourceBackupBytes = makeFakeSqliteBytes(256, (byte) 0x2a);
            File liveDb = new File(dir, "live.db");
            File sourceDb = new File(dir, "source.db");
            writeBytes(liveDb, originalLiveBytes);
            writeBytes(sourceDb, sourceBackupBytes);

            BackupRestoreLock.FileOps failingCopyOps = new BackupRestoreLock.FileOps() {
                @Override
                public void copyFileFsync(File src, File dst) throws IOException {
                    writeBytes(dst, new byte[] { 'P', 'A', 'R', 'T' }); // simulate truncated partial write
                    throw new IOException("simulated disk full during copyFileFsync");
                }

                @Override
                public boolean rename(File src, File dst) {
                    return src.renameTo(dst);
                }

                @Override
                public void fsyncDirectory(File d) {
                }

                @Override
                public boolean isDbHealthyWithSchema(File dbFile, String expectedChecksum) {
                    return SafBackupHelper.hasValidSqliteHeader(dbFile);
                }

                @Override
                public boolean isDbQuickIntegrityOk(File dbFile) {
                    return SafBackupHelper.hasValidSqliteHeader(dbFile);
                }
            };

            try {
                BackupRestoreLock.replaceLiveFromVerifiedBackup(sourceDb, liveDb, failingCopyOps);
                fail("Expected IOException on partial copyFileFsync");
            } catch (IOException expected) {
                assertTrue(expected.getMessage().contains("disk full"));
            }

            assertArrayEquals("liveDb MUST remain intact when temp copy fails", originalLiveBytes, readBytes(liveDb));
            assertArrayEquals("sourceBackup MUST remain intact", sourceBackupBytes, readBytes(sourceDb));
            assertFalse("temp file MUST be cleaned up", new File(dir, "live.db" + BackupRestoreLock.RECOVERY_TMP_SUFFIX).exists());
        } finally {
            deleteRecursive(dir);
        }
    }

    @Test
    public void testReplaceLiveRenameFailureRestoresParkedOldFile() throws Exception {
        File dir = Files.createTempDirectory("aledara_jvm_rename_fail").toFile();
        try {
            final byte[] originalLiveBytes = makeFakeSqliteBytes(256, (byte) 0x07);
            final byte[] sourceBackupBytes = makeFakeSqliteBytes(256, (byte) 0x33);
            final File liveDb = new File(dir, "live.db");
            final File sourceDb = new File(dir, "source.db");
            writeBytes(liveDb, originalLiveBytes);
            writeBytes(sourceDb, sourceBackupBytes);
            final AtomicInteger renameCalls = new AtomicInteger(0);

            BackupRestoreLock.FileOps failingSecondRenameOps = new BackupRestoreLock.FileOps() {
                @Override
                public void copyFileFsync(File src, File dst) throws IOException {
                    BackupRestoreLock.copyFileFsync(src, dst);
                }

                @Override
                public boolean rename(File src, File dst) {
                    int callNum = renameCalls.incrementAndGet();
                    // Fail specifically on temp -> liveDb (2nd rename); allow parking & restoring old file
                    if (callNum == 2) {
                        return false;
                    }
                    return src.renameTo(dst);
                }

                @Override
                public void fsyncDirectory(File d) {
                }

                @Override
                public boolean isDbHealthyWithSchema(File dbFile, String expectedChecksum) {
                    return SafBackupHelper.hasValidSqliteHeader(dbFile);
                }

                @Override
                public boolean isDbQuickIntegrityOk(File dbFile) {
                    return SafBackupHelper.hasValidSqliteHeader(dbFile);
                }
            };

            try {
                BackupRestoreLock.replaceLiveFromVerifiedBackup(sourceDb, liveDb, failingSecondRenameOps);
                fail("Expected IOException on failed rename to liveDb");
            } catch (IOException expected) {
                assertTrue(expected.getMessage().contains("فشل إعادة تسمية"));
            }

            assertTrue("liveDb MUST be restored from .recovery_old", liveDb.exists());
            assertArrayEquals(originalLiveBytes, readBytes(liveDb));
            assertArrayEquals("sourceBackup MUST remain intact", sourceBackupBytes, readBytes(sourceDb));
        } finally {
            deleteRecursive(dir);
        }
    }

    @Test
    public void testReplaceLiveFsyncFailureThrowsAndKeepsOriginal() throws Exception {
        File dir = Files.createTempDirectory("aledara_jvm_fsync_fail").toFile();
        try {
            final byte[] originalLiveBytes = makeFakeSqliteBytes(256, (byte) 0x09);
            final byte[] sourceBackupBytes = makeFakeSqliteBytes(256, (byte) 0x44);
            File liveDb = new File(dir, "live.db");
            File sourceDb = new File(dir, "source.db");
            writeBytes(liveDb, originalLiveBytes);
            writeBytes(sourceDb, sourceBackupBytes);

            BackupRestoreLock.FileOps fsyncFailOps = new BackupRestoreLock.FileOps() {
                @Override
                public void copyFileFsync(File src, File dst) throws IOException {
                    throw new IOException("simulated fsync EIO failure");
                }

                @Override
                public boolean rename(File src, File dst) {
                    return src.renameTo(dst);
                }

                @Override
                public void fsyncDirectory(File d) {
                }

                @Override
                public boolean isDbHealthyWithSchema(File dbFile, String expectedChecksum) {
                    return SafBackupHelper.hasValidSqliteHeader(dbFile);
                }

                @Override
                public boolean isDbQuickIntegrityOk(File dbFile) {
                    return SafBackupHelper.hasValidSqliteHeader(dbFile);
                }
            };

            try {
                BackupRestoreLock.replaceLiveFromVerifiedBackup(sourceDb, liveDb, fsyncFailOps);
                fail("Expected IOException on fsync failure");
            } catch (IOException expected) {
                assertTrue(expected.getMessage().contains("fsync EIO"));
            }
            assertArrayEquals(originalLiveBytes, readBytes(liveDb));
            assertArrayEquals(sourceBackupBytes, readBytes(sourceDb));
        } finally {
            deleteRecursive(dir);
        }
    }
}
