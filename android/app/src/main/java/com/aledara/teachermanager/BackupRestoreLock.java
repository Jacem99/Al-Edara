package com.aledara.teachermanager;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.system.Os;
import android.system.OsConstants;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Coordinates exclusive access between backup (`PeriodicBackupWorker` / manual export)
 * and restore (`BackupSchedulerPlugin`) operations inside the app process and across
 * process restarts using an app-private OS FileLock and a crash-safe restore journal.
 *
 * Filesystem atomicity boundary note (Android ext4 / f2fs):
 * - A single `rename()` within the same directory is atomic, whereas a two-step swap
 *   (`live -> prev_guard`, then `candidate -> live`) is NOT a single atomic POSIX operation
 *   across both paths.
 * - Crash safety is therefore achieved by:
 *   (1) fsynced temp copy + checksum/integrity verification before touching `liveDb`,
 *   (2) durable `restore_journal.json` written via temp + fsync + rename (never in-place overwrite),
 *   (3) keeping `.prev_guard` + WAL/SHM until post-swap verification & commit succeed,
 *   (4) exclusive lock protection during startup & worker recovery so no concurrent job touches
 *       journal/guard/candidate files mid-flight.
 */
public final class BackupRestoreLock {
    public static final String LOCK_DIR_NAME = "al_edara_db";
    public static final String LOCK_FILE_NAME = ".backup_restore_lock";
    public static final String JOURNAL_FILE_NAME = "restore_journal.json";
    public static final String PREV_GUARD_SUFFIX = ".prev_guard";
    public static final String CANDIDATE_TMP_SUFFIX = ".candidate_tmp";
    public static final String RECOVERY_TMP_SUFFIX = ".recovery_tmp";
    public static final String RECOVERY_OLD_SUFFIX = ".recovery_old";
    public static final String WAL_SUFFIX = "-wal";
    public static final String SHM_SUFFIX = "-shm";
    public static final String PRE_RESTORE_SAFETY_FILE = "al_edara_pre_restore.bak.db";

    public static final String OWNER_BACKUP = "backup";
    public static final String OWNER_RESTORE = "restore";

    public static final String PHASE_PREPARING = "PREPARING";
    public static final String PHASE_SAFETY_VERIFIED = "SAFETY_VERIFIED";
    public static final String PHASE_SWAPPING = "SWAPPING";
    public static final String PHASE_VERIFYING = "VERIFYING";
    public static final String PHASE_COMMITTED = "COMMITTED";

    private static final long STALE_BACKUP_LOCK_MS = 10L * 60L * 1000L; // 10 minutes
    private static final long STALE_RESTORE_LOCK_MS = 5L * 60L * 1000L; // 5 minutes
    private static final ReentrantLock IN_PROCESS_LOCK = new ReentrantLock();
    private static volatile String currentInProcessOwner = null;
    private static volatile String currentInProcessToken = null;

    private BackupRestoreLock() {
    }

    /**
     * Seam allowing deterministic fault-injection tests for partial copy, rename failure,
     * and fsync failure without altering production file-handling logic.
     */
    public interface FileOps {
        void copyFileFsync(File src, File dst) throws IOException;
        boolean rename(File src, File dst);
        void fsyncDirectory(File dir);
        boolean isDbHealthyWithSchema(File dbFile, String expectedChecksum);
        boolean isDbQuickIntegrityOk(File dbFile);
    }

    public static final FileOps DEFAULT_FILE_OPS = new FileOps() {
        @Override
        public void copyFileFsync(File src, File dst) throws IOException {
            BackupRestoreLock.copyFileFsync(src, dst);
        }

        @Override
        public boolean rename(File src, File dst) {
            return src != null && dst != null && src.renameTo(dst);
        }

        @Override
        public void fsyncDirectory(File dir) {
            BackupRestoreLock.fsyncDirectory(dir);
        }

        @Override
        public boolean isDbHealthyWithSchema(File dbFile, String expectedChecksum) {
            try {
                BackupSchemaValidator.validateBackupFile(dbFile, expectedChecksum);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @Override
        public boolean isDbQuickIntegrityOk(File dbFile) {
            return BackupRestoreLock.isDbFileQuickIntegrityOk(dbFile);
        }
    };

    public static class LockHandle implements AutoCloseable {
        private final File lockFile;
        private final RandomAccessFile raf;
        private final FileChannel channel;
        private final FileLock fileLock;
        private final String owner;
        private final String token;
        private boolean closed = false;

        LockHandle(
                File lockFile,
                RandomAccessFile raf,
                FileChannel channel,
                FileLock fileLock,
                String owner,
                String token
        ) {
            this.lockFile = lockFile;
            this.raf = raf;
            this.channel = channel;
            this.fileLock = fileLock;
            this.owner = owner;
            this.token = token;
        }

        public String getOwner() {
            return owner;
        }

        public String getToken() {
            return token;
        }

        public boolean matchesToken(String candidateToken) {
            return candidateToken != null && !candidateToken.isEmpty() && token.equals(candidateToken);
        }

        @Override
        public void close() {
            release(this);
        }
    }

    public static class RecoveryResult {
        public final boolean recoveryNeeded;
        public final boolean recovered;
        public final String actionTaken;
        public final String errorCode;
        public final String error;

        public RecoveryResult(boolean recoveryNeeded, boolean recovered, String actionTaken, String error) {
            this(recoveryNeeded, recovered, actionTaken, recovered ? null : actionTaken, error);
        }

        public RecoveryResult(
                boolean recoveryNeeded,
                boolean recovered,
                String actionTaken,
                String errorCode,
                String error
        ) {
            this.recoveryNeeded = recoveryNeeded;
            this.recovered = recovered;
            this.actionTaken = actionTaken;
            this.errorCode = errorCode;
            this.error = error;
        }
    }

    public static File getLockDir(Context context) {
        File dir = new File(context.getFilesDir(), LOCK_DIR_NAME);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    public static File getLockFile(Context context) {
        return new File(getLockDir(context), LOCK_FILE_NAME);
    }

    public static File getJournalFile(Context context) {
        return new File(getLockDir(context), JOURNAL_FILE_NAME);
    }

    public static File getPreRestoreSafetyFile(Context context) {
        return new File(getLockDir(context), PRE_RESTORE_SAFETY_FILE);
    }

    public static boolean isRestoreJournalPending(Context context) {
        return isJournalPending(getJournalFile(context));
    }

    public static boolean isJournalPending(File journalFile) {
        if (journalFile == null || !journalFile.exists() || journalFile.length() == 0) {
            return false;
        }
        try {
            JSONObject obj = readJsonFile(journalFile);
            String phase = obj.optString("phase", "");
            return !phase.isEmpty() && !PHASE_COMMITTED.equals(phase);
        } catch (Throwable ignored) {
            // Corrupt/unreadable journal MUST be treated as pending (fail closed).
            return true;
        }
    }

    /**
     * Pure helper used by JVM unit tests and runtime stale-lock detection.
     */
    public static boolean isLockTimestampStale(String owner, long acquiredAtMs, long nowMs) {
        if (acquiredAtMs <= 0 || nowMs < acquiredAtMs) {
            return false;
        }
        long maxAge = OWNER_RESTORE.equals(owner) ? STALE_RESTORE_LOCK_MS : STALE_BACKUP_LOCK_MS;
        return (nowMs - acquiredAtMs) > maxAge;
    }

    /**
     * Pure helper determining whether a journal phase represents an incomplete swap.
     */
    public static boolean isIncompleteJournalPhase(String phase) {
        if (phase == null || phase.trim().isEmpty()) return false;
        return !PHASE_COMMITTED.equals(phase.trim());
    }

    /**
     * Standard lock acquisition: blocks `OWNER_BACKUP` if a restore journal is pending.
     */
    public static LockHandle tryAcquire(Context context, String owner) {
        return tryAcquireInternal(context, owner, false);
    }

    /**
     * Exclusive lock acquisition used strictly before running `recoverInterruptedRestoreIfNeeded`
     * so `PeriodicBackupWorker` or startup recovery NEVER touches journal/guard/candidate files
     * while an active restore owns the in-process or OS FileLock.
     */
    public static LockHandle tryAcquireForRecovery(Context context, String owner) {
        return tryAcquireInternal(context, owner, true);
    }

    private static LockHandle tryAcquireInternal(Context context, String owner, boolean allowPendingJournal) {
        if (context == null || owner == null || owner.trim().isEmpty()) {
            return null;
        }
        return tryAcquireOnFile(getLockFile(context), getJournalFile(context), owner, allowPendingJournal);
    }

    /**
     * Isolated lock acquisition helper (also callable directly by tests on temp files).
     */
    public static LockHandle tryAcquireOnFile(
            File lockFile,
            File journalFile,
            String owner,
            boolean allowPendingJournal
    ) {
        if (lockFile == null || owner == null || owner.trim().isEmpty()) {
            return null;
        }
        if (!IN_PROCESS_LOCK.tryLock()) {
            return null;
        }

        RandomAccessFile raf = null;
        FileChannel channel = null;
        FileLock fileLock = null;
        try {
            File parent = lockFile.getParentFile();
            if (parent != null && !parent.exists()) {
                //noinspection ResultOfMethodCallIgnored
                parent.mkdirs();
            }

            if (!allowPendingJournal && OWNER_BACKUP.equals(owner) && isJournalPending(journalFile)) {
                IN_PROCESS_LOCK.unlock();
                return null;
            }

            raf = new RandomAccessFile(lockFile, "rw");
            channel = raf.getChannel();
            fileLock = channel.tryLock();
            if (fileLock == null) {
                closeQuietly(channel);
                closeQuietly(raf);
                IN_PROCESS_LOCK.unlock();
                return null;
            }

            String token = UUID.randomUUID().toString();
            int pid = safeProcessPid();
            JSONObject meta = new JSONObject();
            meta.put("owner", owner);
            meta.put("token", token);
            meta.put("acquiredAtMs", System.currentTimeMillis());
            meta.put("pid", pid);
            byte[] payload = meta.toString().getBytes(StandardCharsets.UTF_8);

            raf.setLength(0);
            raf.seek(0);
            raf.write(payload);
            raf.getFD().sync();

            currentInProcessOwner = owner;
            currentInProcessToken = token;
            return new LockHandle(lockFile, raf, channel, fileLock, owner, token);
        } catch (Throwable err) {
            if (fileLock != null) {
                try {
                    fileLock.release();
                } catch (Throwable ignored) {
                }
            }
            closeQuietly(channel);
            closeQuietly(raf);
            IN_PROCESS_LOCK.unlock();
            return null;
        }
    }

    private static int safeProcessPid() {
        try {
            return android.os.Process.myPid();
        } catch (Throwable ignored) {
            return 0;
        }
    }

    public static String getCurrentInProcessOwner() {
        return currentInProcessOwner;
    }

    public static String getCurrentInProcessToken() {
        return currentInProcessToken;
    }

    /**
     * Releases `handle` only if `expectedToken` matches the handle's unique ownership token.
     */
    public static boolean releaseIfTokenMatches(LockHandle handle, String expectedToken) {
        if (handle == null || !handle.matchesToken(expectedToken)) {
            return false;
        }
        release(handle);
        return true;
    }

    public static void release(LockHandle handle) {
        if (handle == null || handle.closed) {
            return;
        }
        handle.closed = true;
        try {
            handle.raf.setLength(0);
            handle.raf.getFD().sync();
        } catch (Throwable ignored) {
        }
        try {
            if (handle.fileLock != null && handle.fileLock.isValid()) {
                handle.fileLock.release();
            }
        } catch (Throwable ignored) {
        }
        closeQuietly(handle.channel);
        closeQuietly(handle.raf);
        if (handle.token.equals(currentInProcessToken)) {
            currentInProcessOwner = null;
            currentInProcessToken = null;
        }
        try {
            if (IN_PROCESS_LOCK.isHeldByCurrentThread()) {
                IN_PROCESS_LOCK.unlock();
            }
        } catch (Throwable ignored) {
        }
    }

    public static void writeJournal(
            Context context,
            String phase,
            String dbFilePath,
            String prevGuardPath,
            String candidatePath,
            String safetyBackupPath,
            String expectedChecksum
    ) throws IOException {
        writeJournalToFile(
                getJournalFile(context),
                phase,
                dbFilePath,
                prevGuardPath,
                candidatePath,
                safetyBackupPath,
                expectedChecksum,
                DEFAULT_FILE_OPS
        );
    }

    /**
     * Atomically writes the recovery journal via temp file + fsync + JSON verification + rename.
     * NEVER overwrites the existing journal in-place if rename fails so a crash can never truncate
     * the previous valid recovery record.
     */
    public static void writeJournalToFile(
            File journalFile,
            String phase,
            String dbFilePath,
            String prevGuardPath,
            String candidatePath,
            String safetyBackupPath,
            String expectedChecksum,
            FileOps ops
    ) throws IOException {
        FileOps effectiveOps = ops != null ? ops : DEFAULT_FILE_OPS;
        File parent = journalFile.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }
        File tmp = new File(parent, journalFile.getName() + ".tmp");
        try {
            JSONObject json = new JSONObject();
            json.put("phase", phase);
            json.put("updatedAtMs", System.currentTimeMillis());
            json.put("dbFilePath", dbFilePath != null ? dbFilePath : JSONObject.NULL);
            json.put("prevGuardPath", prevGuardPath != null ? prevGuardPath : JSONObject.NULL);
            json.put("candidatePath", candidatePath != null ? candidatePath : JSONObject.NULL);
            json.put("safetyBackupPath", safetyBackupPath != null ? safetyBackupPath : JSONObject.NULL);
            json.put("expectedChecksum", expectedChecksum != null ? expectedChecksum : JSONObject.NULL);

            byte[] data = json.toString().getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(data);
                fos.flush();
                fos.getFD().sync();
            }
            // Read back and validate JSON before replacing existing journal
            JSONObject verify = readJsonFile(tmp);
            if (!phase.equals(verify.optString("phase", ""))) {
                throw new IOException("فشل التحقق من محتوى سجل الاستعادة المؤقت قبل التبديل.");
            }
            if (!effectiveOps.rename(tmp, journalFile)) {
                throw new IOException("تعذر استبدال ملف سجل الاستعادة (rename failed)؛ تم الإبقاء على السجل السابق دون تعديل.");
            }
            effectiveOps.fsyncDirectory(parent);
        } catch (IOException ioe) {
            deleteFileQuietly(tmp);
            throw ioe;
        } catch (Throwable err) {
            deleteFileQuietly(tmp);
            throw new IOException("تعذر كتابة سجل حالة الاستعادة: " + err.getMessage(), err);
        }
    }

    public static void clearJournal(Context context) {
        clearJournalFile(getJournalFile(context));
    }

    public static void clearJournalFile(File journalFile) {
        if (journalFile == null) return;
        File parent = journalFile.getParentFile();
        if (journalFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            journalFile.delete();
        }
        File tmp = new File(parent, journalFile.getName() + ".tmp");
        if (tmp.exists()) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
        fsyncDirectory(parent);
    }

    /**
     * Checks whether a previous restore was interrupted (process kill / crash).
     * CALLER MUST HOLD `BackupRestoreLock` (`tryAcquireForRecovery` or active restore lock).
     * Never silently accepts a missing, empty, corrupt, or ambiguous database.
     */
    public static RecoveryResult recoverInterruptedRestoreIfNeeded(Context context) {
        File journalFile = getJournalFile(context);
        File defaultLiveDb = context.getDatabasePath(PeriodicBackupWorker.DB_FILE_NAME);
        File defaultSafetyFile = getPreRestoreSafetyFile(context);
        File[] allowedRoots = new File[] {
                context.getFilesDir(),
                defaultLiveDb.getParentFile()
        };
        return recoverInterruptedRestoreAtPaths(
                journalFile,
                defaultLiveDb,
                defaultSafetyFile,
                allowedRoots,
                DEFAULT_FILE_OPS
        );
    }

    /**
     * Core recovery state machine operating purely on explicit `File` paths so both runtime
     * startup/worker recovery and isolated tests execute the exact same production code path.
     */
    public static RecoveryResult recoverInterruptedRestoreAtPaths(
            File journalFile,
            File defaultLiveDb,
            File defaultSafetyFile,
            File[] allowedRoots,
            FileOps ops
    ) {
        FileOps effectiveOps = ops != null ? ops : DEFAULT_FILE_OPS;
        if (journalFile == null || !journalFile.exists() || journalFile.length() == 0) {
            return new RecoveryResult(false, true, "none", null);
        }

        JSONObject journal;
        try {
            journal = readJsonFile(journalFile);
        } catch (Throwable err) {
            return new RecoveryResult(
                    true,
                    false,
                    "corrupt_journal",
                    "CORRUPT_JOURNAL",
                    "تم العثور على سجل استعادة غير مكتمل وتالف؛ يرجى فحص قاعدة البيانات ونسخة الأمان قبل المتابعة."
            );
        }

        String phase = journal.optString("phase", "");
        if (!isIncompleteJournalPhase(phase)) {
            clearJournalFile(journalFile);
            return new RecoveryResult(false, true, "cleared_committed", null);
        }

        File liveDb = resolveAllowedPath(
                journal.optString("dbFilePath", ""),
                defaultLiveDb,
                allowedRoots
        );
        File prevGuard = resolveAllowedPath(
                journal.optString("prevGuardPath", ""),
                new File(liveDb.getAbsolutePath() + PREV_GUARD_SUFFIX),
                allowedRoots
        );
        File candidateTmp = resolveAllowedPath(
                journal.optString("candidatePath", ""),
                new File(liveDb.getAbsolutePath() + CANDIDATE_TMP_SUFFIX),
                allowedRoots
        );
        File safetyBackup = resolveAllowedPath(
                journal.optString("safetyBackupPath", ""),
                defaultSafetyFile,
                allowedRoots
        );
        String expectedChecksum = journal.isNull("expectedChecksum")
                ? ""
                : journal.optString("expectedChecksum", "").trim();

        // Clean leftover candidate temp file only (NEVER touch prev_guard until live DB verified!)
        if (candidateTmp.exists()) {
            deleteFileQuietly(candidateTmp);
        }

        boolean liveHealthy = isLiveDbFileHealthy(liveDb, effectiveOps);

        // Case 1: Pre-swap crash (PREPARING or SAFETY_VERIFIED) — live DB should still be intact.
        if (liveHealthy && (PHASE_PREPARING.equals(phase) || PHASE_SAFETY_VERIFIED.equals(phase))) {
            deleteFileQuietly(prevGuard);
            deleteWalShmFiles(prevGuard);
            clearJournalFile(journalFile);
            return new RecoveryResult(true, true, "aborted_pre_swap_live_intact", null);
        }

        // Case 2: Post-swap crash (SWAPPING or VERIFYING) while live DB passes standalone quick integrity.
        // Resolve safely instead of deadlocking automatic backups indefinitely:
        //  (a) If liveDb matches expectedChecksum AND passes full schema validation -> finalize commit.
        //  (b) If liveDb matches prevGuard byte checksum AND passes full schema validation -> swap aborted cleanly.
        //  (c) If no prevGuard and no expectedChecksum, commit only if full schema validation succeeds.
        //  (d) Otherwise -> FAIL CLOSED and preserve journal + prevGuard + error diagnostics.
        if (liveHealthy && (PHASE_SWAPPING.equals(phase) || PHASE_VERIFYING.equals(phase))) {
            try {
                String liveChecksum = SafBackupHelper.computeFileChecksum(liveDb);

                if (!expectedChecksum.isEmpty()
                        && expectedChecksum.equals(liveChecksum)
                        && effectiveOps.isDbHealthyWithSchema(liveDb, expectedChecksum)) {
                    deleteFileQuietly(prevGuard);
                    deleteWalShmFiles(prevGuard);
                    clearJournalFile(journalFile);
                    return new RecoveryResult(true, true, "committed_verified_candidate", null);
                }

                if (prevGuard.exists() && isLiveDbFileHealthy(prevGuard, effectiveOps)) {
                    String prevChecksum = SafBackupHelper.computeFileChecksum(prevGuard);
                    if (liveChecksum.equals(prevChecksum)
                            && effectiveOps.isDbHealthyWithSchema(liveDb, null)) {
                        deleteFileQuietly(prevGuard);
                        deleteWalShmFiles(prevGuard);
                        clearJournalFile(journalFile);
                        return new RecoveryResult(true, true, "aborted_swap_original_intact", null);
                    }
                    // Ambiguous state: liveDb matches neither candidate expectedChecksum nor prevGuard.
                    return new RecoveryResult(
                            true,
                            false,
                            "pending_commit_ambiguous",
                            "PENDING_COMMIT_AMBIGUOUS",
                            "تم اكتشاف استعادة سابقة غير محسومة؛ قاعدة البيانات الحالية لا تطابق النسخة الجديدة ولا النسخة الأصلية المحفوظة. تم إيقاف الفتح والنسخ التلقائي لحماية البيانات."
                    );
                }

                if (expectedChecksum.isEmpty() && effectiveOps.isDbHealthyWithSchema(liveDb, null)) {
                    deleteFileQuietly(prevGuard);
                    deleteWalShmFiles(prevGuard);
                    clearJournalFile(journalFile);
                    return new RecoveryResult(true, true, "committed_no_guard_schema_verified", null);
                }

                return new RecoveryResult(
                        true,
                        false,
                        "pending_commit_unverified",
                        "PENDING_COMMIT_UNVERIFIED",
                        "تم اكتشاف استعادة سابقة غير مكتملة وتعذر التحقق من تطابق البصمة والمخطط لقاعدة البيانات الحالية. تم الاحتفاظ بسجل الاستعادة وملفات الحماية."
                );
            } catch (Throwable verifyErr) {
                return new RecoveryResult(
                        true,
                        false,
                        "pending_commit_check_failed",
                        "PENDING_COMMIT_CHECK_FAILED",
                        "فشل التحقق من حالة الاستعادة المعلقة: " + verifyErr.getMessage()
                );
            }
        }

        // Case 3: Live DB is missing, empty, or corrupt! Restore from prev_guard first, then safety backup.
        if (prevGuard.exists() && prevGuard.length() >= 100 && effectiveOps.isDbQuickIntegrityOk(prevGuard)) {
            try {
                restoreGuardFilesOverLive(prevGuard, liveDb, effectiveOps);
                if (!effectiveOps.isDbQuickIntegrityOk(liveDb) || !effectiveOps.isDbHealthyWithSchema(liveDb, null)) {
                    throw new IOException("فشلت النسخة المستردة من ملف الحماية في فحص السلامة والمخطط.");
                }
                deleteFileQuietly(prevGuard);
                deleteWalShmFiles(prevGuard);
                clearJournalFile(journalFile);
                return new RecoveryResult(true, true, "recovered_from_prev_guard", null);
            } catch (Throwable err) {
                return new RecoveryResult(
                        true,
                        false,
                        "prev_guard_restore_failed",
                        "PREV_GUARD_RESTORE_FAILED",
                        "تعذر استرداد النسخة السابقة تلقائياً: " + err.getMessage()
                );
            }
        }

        if (safetyBackup.exists() && safetyBackup.length() >= 100 && effectiveOps.isDbQuickIntegrityOk(safetyBackup)) {
            try {
                replaceLiveFromVerifiedBackup(safetyBackup, liveDb, effectiveOps);
                if (!effectiveOps.isDbQuickIntegrityOk(liveDb) || !effectiveOps.isDbHealthyWithSchema(liveDb, null)) {
                    throw new IOException("فشلت النسخة المستردة من نسخة الأمان في فحص السلامة والمخطط.");
                }
                deleteWalShmFiles(liveDb);
                clearJournalFile(journalFile);
                return new RecoveryResult(true, true, "recovered_from_safety_backup", null);
            } catch (Throwable err) {
                return new RecoveryResult(
                        true,
                        false,
                        "safety_backup_restore_failed",
                        "SAFETY_BACKUP_RESTORE_FAILED",
                        "تعذر استرداد نسخة الأمان تلقائياً: " + err.getMessage()
                );
            }
        }

        return new RecoveryResult(
                true,
                false,
                "unrecoverable",
                "UNRECOVERABLE_RESTORE",
                "توقفت عملية استعادة سابقة ولم تتوفر نسخة سليمة لاستردادها تلقائياً؛ لم يتم إنشاء قاعدة بيانات فارغة."
        );
    }

    /**
     * Safely restores `prevGuard` (and its matching WAL/SHM guards if present) over `liveDb`
     * without deleting `liveDb` before a fsynced, verified temp copy is ready in the same directory.
     *
     * Note: Two-step rename (`live -> .recovery_old`, then `temp -> live`) is NOT a single atomic
     * POSIX rename across both paths. The sole healthy copy (`prevGuard`) is never moved or deleted
     * until after the newly installed `liveDb` passes verification.
     */
    public static void restoreGuardFilesOverLive(File prevGuard, File liveDb) throws IOException {
        restoreGuardFilesOverLive(prevGuard, liveDb, DEFAULT_FILE_OPS);
    }

    public static void restoreGuardFilesOverLive(File prevGuard, File liveDb, FileOps ops) throws IOException {
        FileOps effectiveOps = ops != null ? ops : DEFAULT_FILE_OPS;
        if (prevGuard == null || !prevGuard.exists() || prevGuard.length() < 100
                || !effectiveOps.isDbQuickIntegrityOk(prevGuard)) {
            throw new IOException("ملف الحماية السابق (.prev_guard) غير موجود أو غير سليم.");
        }

        File walGuard = new File(prevGuard.getAbsolutePath() + WAL_SUFFIX);
        File shmGuard = new File(prevGuard.getAbsolutePath() + SHM_SUFFIX);

        replaceLiveFromVerifiedBackup(prevGuard, liveDb, effectiveOps);

        // Restore matching WAL/SHM guards via temp + fsync + rename (never delete guards before copy completes).
        File liveWal = new File(liveDb.getAbsolutePath() + WAL_SUFFIX);
        File liveShm = new File(liveDb.getAbsolutePath() + SHM_SUFFIX);
        if (walGuard.exists()) {
            copyViaTempAndSwap(walGuard, liveWal, effectiveOps);
        }
        if (shmGuard.exists()) {
            copyViaTempAndSwap(shmGuard, liveShm, effectiveOps);
        }
        effectiveOps.fsyncDirectory(liveDb.getParentFile());
    }

    /**
     * Copies `sourceBackup` (never moving/modifying it) into a temp file inside `liveDb`'s directory,
     * fsyncs + checksum-checks + integrity-checks the temp file, parks any existing `liveDb` at
     * `.recovery_old` (instead of deleting it first), renames temp into `liveDb`, verifies `liveDb`,
     * and only then cleans up `.recovery_old`.
     *
     * Note: Moving `liveDb` aside and renaming `temp` in is a two-step filesystem operation,
     * NOT a single atomic POSIX rename. `sourceBackup` stays untouched until the caller completes
     * final commit verification.
     */
    public static void replaceLiveFromVerifiedBackup(File sourceBackup, File liveDb, FileOps ops) throws IOException {
        FileOps effectiveOps = ops != null ? ops : DEFAULT_FILE_OPS;
        if (sourceBackup == null || !sourceBackup.exists() || sourceBackup.length() < 100) {
            throw new IOException("ملف النسخة المراد الاسترداد منها غير موجود أو فارغ.");
        }
        if (!SafBackupHelper.hasValidSqliteHeader(sourceBackup)
                || !effectiveOps.isDbQuickIntegrityOk(sourceBackup)) {
            throw new IOException("فشل التحقق من سلامة النسخة المراد الاسترداد منها قبل لمس قاعدة البيانات الحالية.");
        }

        File parent = liveDb.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }

        String sourceChecksum;
        try {
            sourceChecksum = SafBackupHelper.computeFileChecksum(sourceBackup);
        } catch (Throwable err) {
            throw new IOException("تعذر حساب بصمة النسخة الاحتياطية المصدر: " + err.getMessage(), err);
        }

        File tempFile = new File(parent, liveDb.getName() + RECOVERY_TMP_SUFFIX);
        File oldParked = new File(parent, liveDb.getName() + RECOVERY_OLD_SUFFIX);
        deleteFileQuietly(tempFile);

        boolean parkedExistingLive = false;
        try {
            // 1. Copy source -> temp in same dir + fsync
            effectiveOps.copyFileFsync(sourceBackup, tempFile);
            if (!tempFile.exists() || tempFile.length() != sourceBackup.length()) {
                throw new IOException("حجم الملف المؤقت المسترد لا يطابق المصدر.");
            }
            // 2. Verify temp checksum & SQLite header & integrity BEFORE touching liveDb
            String tempChecksum;
            try {
                tempChecksum = SafBackupHelper.computeFileChecksum(tempFile);
            } catch (Throwable err) {
                throw new IOException("تعذر إعادة قراءة الملف المؤقت المسترد للتحقق: " + err.getMessage(), err);
            }
            if (!sourceChecksum.equals(tempChecksum)
                    || !SafBackupHelper.hasValidSqliteHeader(tempFile)
                    || !effectiveOps.isDbQuickIntegrityOk(tempFile)) {
                throw new IOException("فشل التحقق من سلامة الملف المؤقت المسترد؛ لم يتم لمس قاعدة البيانات الحالية.");
            }

            // 3. Park existing liveDb (do NOT delete before verified replacement is in place!)
            deleteFileQuietly(oldParked);
            if (liveDb.exists()) {
                if (!effectiveOps.rename(liveDb, oldParked)) {
                    throw new IOException("تعذر عزل ملف قاعدة البيانات التالف مؤقتاً (قد يكون مفتوحاً).");
                }
                parkedExistingLive = true;
            }
            // Remove stale WAL/SHM only after parking old liveDb (caller restores matching guards if any)
            deleteWalShmFiles(liveDb);

            // 4. Rename verified temp -> liveDb (two-step swap, NOT single POSIX atomic rename)
            if (!effectiveOps.rename(tempFile, liveDb)) {
                throw new IOException("فشل إعادة تسمية الملف المؤقت السليم إلى مسار قاعدة البيانات الحية.");
            }
            effectiveOps.fsyncDirectory(parent);

            // 5. Verify installed liveDb before removing parked old file
            String liveChecksum;
            try {
                liveChecksum = SafBackupHelper.computeFileChecksum(liveDb);
            } catch (Throwable err) {
                throw new IOException("تعذر قراءة قاعدة البيانات المستردة بعد التثبيت: " + err.getMessage(), err);
            }
            if (!sourceChecksum.equals(liveChecksum) || !effectiveOps.isDbQuickIntegrityOk(liveDb)) {
                throw new IOException("فشل فحص سلامة قاعدة البيانات بعد تثبيت النسخة المستردة.");
            }

            deleteFileQuietly(oldParked);
            effectiveOps.fsyncDirectory(parent);
        } catch (IOException ioe) {
            deleteFileQuietly(tempFile);
            if (parkedExistingLive && oldParked.exists() && !liveDb.exists()) {
                // Attempt to restore previous parked file so path isn't left empty
                effectiveOps.rename(oldParked, liveDb);
                effectiveOps.fsyncDirectory(parent);
            }
            throw ioe;
        }
    }

    private static void copyViaTempAndSwap(File src, File dst, FileOps ops) throws IOException {
        File parent = dst.getParentFile();
        File tmp = new File(parent, dst.getName() + RECOVERY_TMP_SUFFIX);
        deleteFileQuietly(tmp);
        try {
            ops.copyFileFsync(src, tmp);
            if (dst.exists()) {
                //noinspection ResultOfMethodCallIgnored
                dst.delete();
            }
            if (!ops.rename(tmp, dst)) {
                throw new IOException("تعذر تثبيت الملف الجانبي المسترد: " + dst.getName());
            }
        } catch (IOException ioe) {
            deleteFileQuietly(tmp);
            throw ioe;
        }
    }

    public static void deleteWalShmFiles(File dbFile) {
        if (dbFile == null) return;
        deleteFileQuietly(new File(dbFile.getAbsolutePath() + WAL_SUFFIX));
        deleteFileQuietly(new File(dbFile.getAbsolutePath() + SHM_SUFFIX));
    }

    public static void moveWalShmToGuard(File liveDb, File prevGuard) throws IOException {
        File liveWal = new File(liveDb.getAbsolutePath() + WAL_SUFFIX);
        File liveShm = new File(liveDb.getAbsolutePath() + SHM_SUFFIX);
        File walGuard = new File(prevGuard.getAbsolutePath() + WAL_SUFFIX);
        File shmGuard = new File(prevGuard.getAbsolutePath() + SHM_SUFFIX);
        deleteFileQuietly(walGuard);
        deleteFileQuietly(shmGuard);
        if (liveWal.exists()) {
            if (!liveWal.renameTo(walGuard)) {
                copyFileFsync(liveWal, walGuard);
                deleteFileQuietly(liveWal);
            }
        }
        if (liveShm.exists()) {
            if (!liveShm.renameTo(shmGuard)) {
                copyFileFsync(liveShm, shmGuard);
                deleteFileQuietly(liveShm);
            }
        }
    }

    public static void copyFileFsync(File src, File dst) throws IOException {
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
            out.getFD().sync();
        }
    }

    /**
     * Best-effort directory fsync (Android API 21+ via `android.system.Os`).
     * Safe no-op on pure JVM unit tests where Android `Os` is stubbed.
     */
    public static void fsyncDirectory(File dir) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return;
        FileDescriptor fd = null;
        try {
            fd = Os.open(dir.getAbsolutePath(), OsConstants.O_RDONLY, 0);
            Os.fsync(fd);
        } catch (Throwable ignored) {
            // Best effort only (unsupported on pure JVM or certain virtual filesystems).
        } finally {
            if (fd != null) {
                try {
                    Os.close(fd);
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private static File resolveAllowedPath(String rawPath, File fallback, File[] allowedRoots) {
        if (rawPath == null || rawPath.trim().isEmpty()) {
            return fallback;
        }
        try {
            File candidate = new File(rawPath.trim()).getCanonicalFile();
            if (allowedRoots == null || allowedRoots.length == 0) {
                return candidate;
            }
            String candPath = candidate.getPath();
            for (File root : allowedRoots) {
                if (root == null) continue;
                String rootPath = root.getCanonicalFile().getPath();
                if (candPath.equals(rootPath) || candPath.startsWith(rootPath + File.separator)) {
                    return candidate;
                }
            }
            return fallback;
        } catch (Throwable ignored) {
            return fallback;
        }
    }

    private static boolean isLiveDbFileHealthy(File dbFile, FileOps ops) {
        return dbFile != null && dbFile.exists() && dbFile.length() >= 100 && ops.isDbQuickIntegrityOk(dbFile);
    }

    public static boolean isDbFileQuickIntegrityOk(File dbFile) {
        if (dbFile == null || !dbFile.exists() || dbFile.length() < 100) {
            return false;
        }
        if (!SafBackupHelper.hasValidSqliteHeader(dbFile)) {
            return false;
        }
        SQLiteDatabase db = null;
        Cursor cursor = null;
        try {
            db = SQLiteDatabase.openDatabase(
                    dbFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READONLY
            );
            cursor = db.rawQuery("PRAGMA integrity_check;", null);
            return cursor.moveToFirst() && "ok".equalsIgnoreCase(cursor.getString(0));
        } catch (Throwable ignored) {
            return false;
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Throwable ignored) {
                }
            }
            if (db != null) {
                try {
                    db.close();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private static JSONObject readJsonFile(File file) throws Exception {
        try (FileInputStream in = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[1024];
            int n;
            while ((n = in.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return new JSONObject(bos.toString(StandardCharsets.UTF_8.name()));
        }
    }

    private static void deleteFileQuietly(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private static void closeQuietly(java.io.Closeable c) {
        if (c != null) {
            try {
                c.close();
            } catch (Throwable ignored) {
            }
        }
    }
}
