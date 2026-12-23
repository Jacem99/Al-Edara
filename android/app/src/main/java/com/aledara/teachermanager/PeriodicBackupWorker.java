package com.aledara.teachermanager;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteDatabaseLockedException;
import android.net.Uri;
import androidx.annotation.NonNull;
import androidx.work.Data;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.ParsePosition;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Native Android WorkManager worker for automatic offline full SQLite backup.
 * Executes without WebView/JS, surviving app close and device reboot.
 *
 * Writes strictly ONE rotating backup file (`Al-Edara-Full-Backup.db`) into the
 * user-selected Android Storage Access Framework (SAF) folder persisted in
 * `app_storage_preferences.backup_folder_uri`. Never claims success if the SAF
 * write/read-back verification fails, and never deletes the previous good backup
 * before the new backup passes full verification.
 *
 * CONCURRENCY NOTE:
 * `WORKER_LOCK` (`ReentrantLock`) guards overlapping Worker executions inside
 * the SAME JVM process ONLY — it is NOT shared with `@capacitor-community/sqlite`'s
 * JS/native thread pool. Cross-layer safety relies on SQLite WAL mode,
 * `PRAGMA busy_timeout = 5000`, transactions, read-only snapshot verification,
 * row-count comparison against source counts, and `Result.retry()` on
 * `SQLiteDatabaseLockedException` or transient write races.
 */
public class PeriodicBackupWorker extends Worker {
    public static final String UNIQUE_WORK_NAME = "aledara_periodic_backup_work";
    public static final String UNIQUE_MISSED_WORK_NAME = "aledara_missed_backup_once";
    public static final String KEY_TRIGGER_SOURCE = "trigger_source";
    public static final String TRIGGER_PERIODIC = "periodic";
    public static final String TRIGGER_MISSED_CATCHUP = "missed_catchup";

    public static final String DB_FILE_NAME = "al_edara_mainSQLite.db";
    public static final String BACKUP_FILE_NAME = "Al-Edara-Full-Backup.db";

    private static final ReentrantLock WORKER_LOCK = new ReentrantLock();
    private static final int MAX_LOCK_OR_RACE_RETRIES = 3;

    private static final String[] REQUIRED_CORE_TABLES = new String[] {
            "teachers_settings",
            "students",
            "backup_history"
    };

    private static final String[] ALL_BACKUP_TABLES = new String[] {
            "teachers_settings",
            "staff_team",
            "subjects",
            "educational_centers",
            "educational_groups",
            "whatsapp_group_links",
            "students",
            "attendance_records",
            "payments",
            "exams",
            "exam_grades",
            "custom_message_templates",
            "whatsapp_logs",
            "backup_history",
            "departments",
            "staff_employees",
            "department_memberships",
            "employee_salary_history",
            "employee_attendance_records",
            "employee_attendance_audit_logs",
            "employee_payroll_records",
            "employee_payroll_adjustments",
            "hr_holidays",
            "hr_leave_records",
            "hr_audit_logs"
    };

    public PeriodicBackupWorker(@NonNull Context context, @NonNull WorkerParameters workerParams) {
        super(context, workerParams);
    }

    @NonNull
    @Override
    public Result doWork() {
        if (!WORKER_LOCK.tryLock()) {
            return Result.success();
        }

        Context context = getApplicationContext();
        BackupRestoreLock.LockHandle sharedLock = null;
        try {
            // Acquire exclusive lock FIRST before inspecting or recovering restore_journal.json
            // so this worker NEVER touches journal/candidate/prev_guard/safety files while an active
            // restore owns the lock.
            sharedLock = BackupRestoreLock.tryAcquireForRecovery(context, BackupRestoreLock.OWNER_BACKUP);
            if (sharedLock == null) {
                // An active restore or another backup holds the lock — retry cleanly later without touching files
                WORKER_LOCK.unlock();
                return Result.retry();
            }

            // Now holding the exclusive lock, safely check and recover any interrupted restore journal
            BackupRestoreLock.RecoveryResult recovery =
                    BackupRestoreLock.recoverInterruptedRestoreIfNeeded(context);
            if (recovery.recoveryNeeded && !recovery.recovered) {
                android.util.Log.e(
                        "PeriodicBackupWorker",
                        "Aborting backup because interrupted restore recovery failed: "
                                + recovery.actionTaken + " — " + recovery.error
                );
                Data failData = new Data.Builder()
                        .putString("errorCode", recovery.errorCode != null ? recovery.errorCode : "RECOVERY_FAILED")
                        .putString("error", recovery.error != null ? recovery.error : "فشل استرداد عملية استعادة سابقة.")
                        .build();
                BackupRestoreLock.release(sharedLock);
                sharedLock = null;
                WORKER_LOCK.unlock();
                return Result.failure(failData);
            }

            // Double-check journal is no longer pending before touching live DB
            if (BackupRestoreLock.isRestoreJournalPending(context)) {
                BackupRestoreLock.release(sharedLock);
                sharedLock = null;
                WORKER_LOCK.unlock();
                return Result.retry();
            }
        } catch (Throwable lockErr) {
            if (sharedLock != null) {
                BackupRestoreLock.release(sharedLock);
            }
            WORKER_LOCK.unlock();
            return Result.retry();
        }

        File dbFile = context.getDatabasePath(DB_FILE_NAME);
        if (dbFile == null || !dbFile.exists() || dbFile.length() == 0) {
            android.util.Log.e(
                    "PeriodicBackupWorker",
                    "Live database file is missing or empty; refusing to create a blank database or report success."
            );
            Data missingData = new Data.Builder()
                    .putString("errorCode", "LIVE_DB_MISSING_OR_EMPTY")
                    .putString("error", "ملف قاعدة البيانات الحية مفقود أو فارغ (0 بايت)؛ لم يتم إنشاء قاعدة بديلة.")
                    .build();
            BackupRestoreLock.release(sharedLock);
            WORKER_LOCK.unlock();
            return Result.failure(missingData);
        }

        File tempSnapshot = new File(context.getCacheDir(), "_aledara_auto_backup_stage.db");
        String triggerSource = getInputData().getString(KEY_TRIGGER_SOURCE);
        boolean isMissedCatchup = TRIGGER_MISSED_CATCHUP.equals(triggerSource);
        String startedAtIso = formatUtcIso(new Date());
        String frequency = "disabled";
        int schemaVersion = 8;
        long totalRecords = 0;
        long expectedRecordCount = 0;
        long fileSize = 0;
        String checksum = null;
        String storageDestination = "saf_unavailable";

        try {
            ScheduleRow schedule = readScheduleSettings(dbFile);
            if (schedule == null || !schedule.enabled || "disabled".equals(schedule.frequency)) {
                return Result.success();
            }
            frequency = schedule.frequency;

            // If triggered as a missed-backup catch-up, ensure it is actually overdue
            // so duplicate catch-up backups are never created unnecessarily.
            if (isMissedCatchup && !isScheduleOverdue(schedule)) {
                return Result.success();
            }

            // 1. Read persisted SAF folder URI from SQLite (NO hardcoded path fallback!)
            SafPrefsRow safPrefs = readSafPreferences(dbFile);
            if (safPrefs == null || safPrefs.uri == null || safPrefs.uri.trim().isEmpty()) {
                String msg = "لم يتم اختيار مجلد النسخ الاحتياطي (SAF) بعد. افتح التطبيق لاختيار مجلد دائم.";
                updateSafPermissionState(dbFile, false, msg);
                logOutcomeToDatabase(
                        dbFile,
                        frequency,
                        fileSize,
                        0,
                        0,
                        null,
                        schemaVersion,
                        "failed",
                        "failed",
                        "saf_missing",
                        msg,
                        isMissedCatchup ? "فشل تعويض النسخ التلقائي (لا يوجد مجلد)" : "فشل النسخ التلقائي (لا يوجد مجلد)",
                        startedAtIso,
                        formatUtcIso(new Date())
                );
                return Result.failure();
            }

            Uri treeUri = Uri.parse(safPrefs.uri.trim());
            if (!SafBackupHelper.hasPersistedReadWritePermission(context, treeUri)) {
                String msg = "تم فقدان صلاحية الوصول إلى مجلد النسخ الاحتياطي. يرجى فتح التطبيق وإعادة اختياره.";
                updateSafPermissionState(dbFile, false, msg);
                logOutcomeToDatabase(
                        dbFile,
                        frequency,
                        fileSize,
                        0,
                        0,
                        null,
                        schemaVersion,
                        "failed",
                        "failed",
                        "saf_permission_lost",
                        msg,
                        "فشل النسخ التلقائي (فُقدت الصلاحية)",
                        startedAtIso,
                        formatUtcIso(new Date())
                );
                return Result.failure();
            }

            String folderLabel = SafBackupHelper.getFolderDisplayName(context, treeUri);
            storageDestination = "saf:" + folderLabel;

            // 2. Export consistent snapshot and capture source table row counts
            if (tempSnapshot.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tempSnapshot.delete();
            }
            Map<String, Long> sourceCounts = exportSnapshotAndReadCounts(dbFile, tempSnapshot);
            expectedRecordCount = sumCounts(sourceCounts);

            // 3. Verify SQLite header, standalone open, integrity_check, foreign_key_check,
            //    schema version, core tables, and compare row counts against source snapshot
            SnapshotVerification verification = verifySnapshotFile(tempSnapshot, sourceCounts);
            schemaVersion = verification.schemaVersion;
            totalRecords = verification.totalRecords;
            fileSize = tempSnapshot.length();
            checksum = SafBackupHelper.computeFileChecksum(tempSnapshot);

            // 4. Write single rotating backup safely into user-selected SAF folder
            SafBackupHelper.SafWriteResult safOutcome = SafBackupHelper.writeVerifiedBackupToSafTree(
                    context,
                    treeUri,
                    tempSnapshot,
                    BACKUP_FILE_NAME,
                    checksum
            );

            // 5. Update SAF verification state & record honest success strictly AFTER final file verification
            updateSafPermissionState(dbFile, true, null);

            String completedAtIso = formatUtcIso(new Date());
            String statusLabel = isMissedCatchup
                    ? "مكتمل تلقائياً بنجاح (تعويض نسخة متأخرة)"
                    : "مكتمل تلقائياً بنجاح";

            logOutcomeToDatabase(
                    dbFile,
                    frequency,
                    safOutcome.bytesWritten,
                    totalRecords,
                    expectedRecordCount,
                    safOutcome.checksum,
                    schemaVersion,
                    "success",
                    "verified",
                    "saf:" + safOutcome.folderLabel,
                    null,
                    statusLabel,
                    startedAtIso,
                    completedAtIso
            );

            return Result.success();
        } catch (SQLiteDatabaseLockedException lockedErr) {
            return getRunAttemptCount() < MAX_LOCK_OR_RACE_RETRIES
                    ? Result.retry()
                    : Result.failure();
        } catch (RowCountRaceException raceErr) {
            if (getRunAttemptCount() < MAX_LOCK_OR_RACE_RETRIES) {
                return Result.retry();
            }
            String msg = raceErr.getMessage() != null
                    ? raceErr.getMessage()
                    : "تعذر مطابقة أعداد السجلات أثناء النسخ التلقائي.";
            safeLogFailure(dbFile, frequency, fileSize, totalRecords, expectedRecordCount, checksum,
                    schemaVersion, storageDestination, msg, startedAtIso);
            return Result.failure();
        } catch (Throwable err) {
            String msg = err.getMessage() != null ? err.getMessage() : "فشل النسخ الاحتياطي التلقائي.";
            safeLogFailure(dbFile, frequency, fileSize, totalRecords, expectedRecordCount, checksum,
                    schemaVersion, storageDestination, msg, startedAtIso);
            return Result.failure();
        } finally {
            if (tempSnapshot.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tempSnapshot.delete();
            }
            BackupRestoreLock.release(sharedLock);
            WORKER_LOCK.unlock();
        }
    }

    private void safeLogFailure(
            File dbFile,
            String frequency,
            long fileSize,
            long totalRecords,
            long expectedRecordCount,
            String checksum,
            int schemaVersion,
            String storageDestination,
            String msg,
            String startedAtIso
    ) {
        try {
            logOutcomeToDatabase(
                    dbFile,
                    frequency,
                    fileSize,
                    totalRecords,
                    expectedRecordCount,
                    checksum,
                    schemaVersion,
                    "failed",
                    "failed",
                    storageDestination,
                    msg,
                    "فشل النسخ الاحتياطي التلقائي",
                    startedAtIso,
                    formatUtcIso(new Date())
            );
        } catch (Throwable ignored) {
            // Avoid masking original failure
        }
    }

    private static class RowCountRaceException extends Exception {
        RowCountRaceException(String message) {
            super(message);
        }
    }

    private static class ScheduleRow {
        final boolean enabled;
        final String frequency;
        final String nextBackupAt;
        final String lastBackupAt;

        ScheduleRow(boolean enabled, String frequency, String nextBackupAt, String lastBackupAt) {
            this.enabled = enabled;
            this.frequency = frequency;
            this.nextBackupAt = nextBackupAt;
            this.lastBackupAt = lastBackupAt;
        }
    }

    private static class SafPrefsRow {
        final String uri;
        final String label;

        SafPrefsRow(String uri, String label) {
            this.uri = uri;
            this.label = label;
        }
    }

    private static class SnapshotVerification {
        final int schemaVersion;
        final long totalRecords;

        SnapshotVerification(int schemaVersion, long totalRecords) {
            this.schemaVersion = schemaVersion;
            this.totalRecords = totalRecords;
        }
    }

    private boolean isScheduleOverdue(ScheduleRow schedule) {
        long nowMs = System.currentTimeMillis();
        if (schedule.nextBackupAt != null && !schedule.nextBackupAt.trim().isEmpty()) {
            Date nextDate = parseIsoDate(schedule.nextBackupAt.trim());
            if (nextDate != null) {
                return nextDate.getTime() <= nowMs;
            }
        }
        if (schedule.lastBackupAt == null || schedule.lastBackupAt.trim().isEmpty()) {
            return true;
        }
        Date lastDate = parseIsoDate(schedule.lastBackupAt.trim());
        if (lastDate == null) return true;
        String expectedNextIso = calculateNextIso(schedule.frequency, lastDate);
        Date expectedNext = expectedNextIso != null ? parseIsoDate(expectedNextIso) : null;
        return expectedNext == null || expectedNext.getTime() <= nowMs;
    }

    private Date parseIsoDate(String raw) {
        String[] patterns = new String[] {
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                "yyyy-MM-dd'T'HH:mm:ss'Z'",
                "yyyy-MM-dd HH:mm:ss"
        };
        for (String pattern : patterns) {
            SimpleDateFormat sdf = new SimpleDateFormat(pattern, Locale.US);
            if (pattern.endsWith("'Z'")) {
                sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
            }
            ParsePosition pos = new ParsePosition(0);
            Date parsed = sdf.parse(raw, pos);
            if (parsed != null) return parsed;
        }
        return null;
    }

    private ScheduleRow readScheduleSettings(File dbFile) {
        SQLiteDatabase db = null;
        Cursor cursor = null;
        try {
            db = SQLiteDatabase.openDatabase(
                    dbFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING
            );
            applyBusyTimeout(db);
            if (!tableExists(db, "backup_schedule_settings")) {
                return null;
            }
            cursor = db.rawQuery(
                    "SELECT enabled, frequency, next_backup_at, last_backup_at FROM backup_schedule_settings WHERE id = 1",
                    null
            );
            if (!cursor.moveToFirst()) {
                return null;
            }
            boolean enabled = cursor.getInt(0) == 1;
            String freq = cursor.isNull(1) ? "disabled" : cursor.getString(1);
            String nextAt = cursor.isNull(2) ? null : cursor.getString(2);
            String lastAt = cursor.isNull(3) ? null : cursor.getString(3);
            return new ScheduleRow(enabled, freq.trim().toLowerCase(Locale.US), nextAt, lastAt);
        } finally {
            closeQuietly(cursor);
            closeQuietly(db);
        }
    }

    private SafPrefsRow readSafPreferences(File dbFile) {
        SQLiteDatabase db = null;
        Cursor cursor = null;
        try {
            db = SQLiteDatabase.openDatabase(
                    dbFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING
            );
            applyBusyTimeout(db);
            if (!tableExists(db, "app_storage_preferences")) {
                return null;
            }
            cursor = db.rawQuery(
                    "SELECT backup_folder_uri, backup_folder_label FROM app_storage_preferences WHERE id = 1",
                    null
            );
            if (!cursor.moveToFirst()) {
                return null;
            }
            String uri = cursor.isNull(0) ? null : cursor.getString(0);
            String label = cursor.isNull(1) ? null : cursor.getString(1);
            return new SafPrefsRow(uri, label);
        } finally {
            closeQuietly(cursor);
            closeQuietly(db);
        }
    }

    private void updateSafPermissionState(File dbFile, boolean permissionOk, String errorMessage) {
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(
                    dbFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING
            );
            applyBusyTimeout(db);
            if (!tableExists(db, "app_storage_preferences")) {
                return;
            }
            Set<String> cols = getTableColumns(db, "app_storage_preferences");
            if (!cols.contains("backup_folder_permission_ok")) {
                return;
            }
            ContentValues vals = new ContentValues();
            vals.put("backup_folder_permission_ok", permissionOk ? 1 : 0);
            if (permissionOk) {
                vals.put("backup_folder_verified", 1);
                vals.put("backup_folder_error", (String) null);
            } else if (cols.contains("backup_folder_error")) {
                vals.put("backup_folder_error", errorMessage);
            }
            if (cols.contains("backup_folder_last_checked_at")) {
                vals.put("backup_folder_last_checked_at", formatUtcIso(new Date()));
            }
            vals.put("updated_at", formatLocalSqlDateTime(new Date()));
            db.update("app_storage_preferences", vals, "id = 1", null);
        } catch (Throwable ignored) {
        } finally {
            closeQuietly(db);
        }
    }

    private Map<String, Long> exportSnapshotAndReadCounts(File liveDbFile, File tempSnapshot) throws Exception {
        SQLiteDatabase liveDb = null;
        try {
            liveDb = SQLiteDatabase.openDatabase(
                    liveDbFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING
            );
            applyBusyTimeout(liveDb);

            // Flush WAL pages into main DB before snapshot
            int busy = runWalCheckpointWithRetry(liveDb, "TRUNCATE", 3);

            // Capture baseline row counts from live DB before snapshot export
            Map<String, Long> sourceCounts = readTableCounts(liveDb);

            // Prefer VACUUM INTO on SQLite >= 3.27 (Android 11+ / modern SQLite)
            boolean vacuumSucceeded = false;
            try {
                String escaped = tempSnapshot.getAbsolutePath().replace("'", "''");
                liveDb.execSQL("VACUUM INTO '" + escaped + "'");
                if (tempSnapshot.exists() && tempSnapshot.length() >= 100) {
                    vacuumSucceeded = true;
                }
            } catch (Throwable ignored) {
                vacuumSucceeded = false;
            }

            if (!vacuumSucceeded) {
                // Safe fallback for older Android 7–10 system SQLite builds without VACUUM INTO:
                // REQUIRE busy == 0 after WAL checkpoint before copying the main DB file alone.
                int fallbackBusy = busy == 0 ? 0 : runWalCheckpointWithRetry(liveDb, "TRUNCATE", 3);
                if (fallbackBusy != 0) {
                    throw new Exception("تعذر تفريغ ملف WAL بالكامل (busy=" + fallbackBusy + ") قبل النسخ الاحتياطي؛ أُجِّلت العملية حمايةً للمعاملات المؤكدة.");
                }
                sourceCounts = readTableCounts(liveDb);
                BackupRestoreLock.copyFileFsync(liveDbFile, tempSnapshot);
            }

            return sourceCounts;
        } finally {
            closeQuietly(liveDb);
        }
    }

    private Map<String, Long> readTableCounts(SQLiteDatabase db) {
        Map<String, Long> counts = new HashMap<>();
        Set<String> existingTables = listUserTables(db);
        for (String tbl : ALL_BACKUP_TABLES) {
            if (!existingTables.contains(tbl)) continue;
            Cursor cursor = null;
            try {
                cursor = db.rawQuery("SELECT COUNT(*) FROM \"" + tbl + "\"", null);
                if (cursor.moveToFirst() && !cursor.isNull(0)) {
                    counts.put(tbl, cursor.getLong(0));
                } else {
                    counts.put(tbl, 0L);
                }
            } finally {
                closeQuietly(cursor);
            }
        }
        return counts;
    }

    private long sumCounts(Map<String, Long> counts) {
        long sum = 0;
        for (Long val : counts.values()) {
            if (val != null && val > 0) sum += val;
        }
        return sum;
    }

    private int runWalCheckpointWithRetry(SQLiteDatabase db, String mode, int maxAttempts) {
        int busy = 1;
        for (int attempt = 1; attempt <= Math.max(1, maxAttempts); attempt++) {
            busy = runWalCheckpoint(db, mode);
            if (busy == 0) return 0;
            if (attempt < maxAttempts) {
                try {
                    Thread.sleep(200L * attempt);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
        return busy;
    }

    private int runWalCheckpoint(SQLiteDatabase db, String mode) {
        Cursor c = null;
        try {
            c = db.rawQuery("PRAGMA wal_checkpoint(" + mode + ")", null);
            if (c.moveToFirst()) {
                return c.getInt(0);
            }
            return -1;
        } catch (Throwable ignored) {
            return -1;
        } finally {
            closeQuietly(c);
        }
    }

    private SnapshotVerification verifySnapshotFile(
            File snapshotFile,
            Map<String, Long> sourceCounts
    ) throws Exception {
        if (!snapshotFile.exists() || snapshotFile.length() < 100) {
            throw new Exception("ملف اللقطة المؤقت فارغ أو غير مكتمل.");
        }
        if (!SafBackupHelper.hasValidSqliteHeader(snapshotFile)) {
            throw new Exception("ترويسة SQLite غير صالحة في ملف النسخة الاحتياطية.");
        }

        SQLiteDatabase checkDb = null;
        Cursor cursor = null;
        try {
            checkDb = SQLiteDatabase.openDatabase(
                    snapshotFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READONLY
            );

            cursor = checkDb.rawQuery("PRAGMA integrity_check", null);
            if (!cursor.moveToFirst() || !"ok".equalsIgnoreCase(cursor.getString(0))) {
                String res = cursor.getCount() > 0 ? cursor.getString(0) : "unknown";
                throw new Exception("فشل فحص سلامة النسخة الاحتياطية (" + res + ").");
            }
            cursor.close();
            cursor = null;

            cursor = checkDb.rawQuery("PRAGMA foreign_key_check", null);
            if (cursor.moveToFirst()) {
                throw new Exception("تم اكتشاف تعارض في العلاقات المرجعية داخل ملف النسخة الاحتياطية.");
            }
            cursor.close();
            cursor = null;

            Set<String> tableSet = listUserTables(checkDb);
            for (String required : REQUIRED_CORE_TABLES) {
                if (!tableSet.contains(required)) {
                    throw new Exception("ملف النسخة الاحتياطية يفتقد الجدول الأساسي: " + required);
                }
            }

            int schemaVersion = 0;
            if (tableSet.contains("schema_migrations")) {
                cursor = checkDb.rawQuery("SELECT MAX(version) FROM schema_migrations", null);
                if (cursor.moveToFirst() && !cursor.isNull(0)) {
                    schemaVersion = cursor.getInt(0);
                }
                cursor.close();
                cursor = null;
            }

            Map<String, Long> snapshotCounts = readTableCounts(checkDb);

            // Compare snapshot table counts strictly against source DB counts
            for (Map.Entry<String, Long> entry : sourceCounts.entrySet()) {
                String table = entry.getKey();
                long expected = entry.getValue() != null ? entry.getValue() : 0L;
                if (!snapshotCounts.containsKey(table)) {
                    throw new Exception("ملف النسخة الاحتياطية يفتقد الجدول: " + table);
                }
                long actual = snapshotCounts.get(table) != null ? snapshotCounts.get(table) : 0L;
                if (actual < expected) {
                    throw new RowCountRaceException(
                            "عدد سجلات الجدول (" + table + ") في النسخة أقل من المصدر (" + actual + " < " + expected + ")."
                    );
                }
            }

            long totalRecords = sumCounts(snapshotCounts);
            return new SnapshotVerification(schemaVersion, totalRecords);
        } finally {
            closeQuietly(cursor);
            closeQuietly(checkDb);
        }
    }

    private void logOutcomeToDatabase(
            File dbFile,
            String frequency,
            long fileSize,
            long recordCount,
            long expectedRecordCount,
            String checksum,
            int schemaVersion,
            String backupStatus,
            String verificationStatus,
            String storageDestination,
            String errorMessage,
            String statusLabel,
            String startedAtIso,
            String completedAtIso
    ) {
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(
                    dbFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING
            );
            applyBusyTimeout(db);

            String nowIso = completedAtIso != null ? completedAtIso : formatUtcIso(new Date());
            String nextIso = "success".equals(backupStatus)
                    ? calculateNextIso(frequency, new Date())
                    : null;

            Set<String> historyCols = getTableColumns(db, "backup_history");

            db.beginTransaction();
            try {
                ContentValues hist = new ContentValues();
                hist.put("backup_name", BACKUP_FILE_NAME);
                hist.put("file_size", Math.max(0, fileSize));
                hist.put("record_count", Math.max(0, recordCount));
                hist.put("created_at", formatLocalSqlDateTime(new Date()));
                hist.put("status", statusLabel);
                hist.put("backup_type", "automatic");
                hist.put("frequency", frequency);
                hist.put("file_name", BACKUP_FILE_NAME);
                if (checksum != null) hist.put("checksum", checksum);
                hist.put("schema_version", schemaVersion);
                hist.put("backup_status", backupStatus);
                hist.put("verification_status", verificationStatus);
                if (errorMessage != null) hist.put("error_message", errorMessage);
                hist.put("storage_destination", storageDestination);
                if (historyCols.contains("started_at")) {
                    hist.put("started_at", startedAtIso);
                }
                if (historyCols.contains("completed_at")) {
                    hist.put("completed_at", nowIso);
                }
                if (historyCols.contains("expected_record_count")) {
                    hist.put("expected_record_count", Math.max(0, expectedRecordCount));
                }
                db.insert("backup_history", null, hist);

                ContentValues sched = new ContentValues();
                if ("success".equals(backupStatus)) {
                    sched.put("last_backup_at", nowIso);
                    sched.put("last_backup_error", (String) null);
                    sched.put("backup_schema_version", schemaVersion);
                    if (nextIso != null) {
                        sched.put("next_backup_at", nextIso);
                    }
                } else {
                    sched.put("last_backup_error", errorMessage != null ? errorMessage : "فشل النسخ الاحتياطي");
                }
                sched.put("last_backup_status", backupStatus);
                sched.put("updated_at", formatLocalSqlDateTime(new Date()));
                db.update("backup_schedule_settings", sched, "id = 1", null);

                if ("success".equals(backupStatus)) {
                    ContentValues prefs = new ContentValues();
                    prefs.put("last_backup_at", nowIso);
                    prefs.put("last_backup_size", Math.max(0, fileSize));
                    prefs.put("last_backup_name", BACKUP_FILE_NAME);
                    prefs.put("updated_at", formatLocalSqlDateTime(new Date()));
                    db.update("app_storage_preferences", prefs, "id = 1", null);
                }

                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        } finally {
            closeQuietly(db);
        }
    }

    private boolean tableExists(SQLiteDatabase db, String tableName) {
        Cursor c = null;
        try {
            c = db.rawQuery(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                    new String[] { tableName }
            );
            return c.moveToFirst();
        } finally {
            closeQuietly(c);
        }
    }

    private Set<String> listUserTables(SQLiteDatabase db) {
        Set<String> tableSet = new HashSet<>();
        Cursor cursor = null;
        try {
            cursor = db.rawQuery(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
                    null
            );
            while (cursor.moveToNext()) {
                String name = cursor.getString(0);
                if (name != null) tableSet.add(name);
            }
        } finally {
            closeQuietly(cursor);
        }
        return tableSet;
    }

    private Set<String> getTableColumns(SQLiteDatabase db, String tableName) {
        Set<String> cols = new HashSet<>();
        Cursor cursor = null;
        try {
            cursor = db.rawQuery("PRAGMA table_info(\"" + tableName + "\")", null);
            while (cursor.moveToNext()) {
                String col = cursor.getString(1);
                if (col != null) cols.add(col);
            }
        } catch (Throwable ignored) {
        } finally {
            closeQuietly(cursor);
        }
        return cols;
    }

    private void applyBusyTimeout(SQLiteDatabase db) {
        Cursor c = null;
        try {
            c = db.rawQuery("PRAGMA busy_timeout = 5000", null);
            c.moveToFirst();
        } catch (Throwable ignored) {
        } finally {
            closeQuietly(c);
        }
    }

    // Legacy non-fsync copyFile removed; fallback uses BackupRestoreLock.copyFileFsync.

    private String formatUtcIso(Date date) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(date);
    }

    private String formatLocalSqlDateTime(Date date) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US);
        return sdf.format(date);
    }

    private String calculateNextIso(String frequency, Date from) {
        Calendar cal = Calendar.getInstance();
        cal.setTime(from);
        if ("daily".equals(frequency)) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
        } else if ("weekly".equals(frequency)) {
            cal.add(Calendar.DAY_OF_YEAR, 7);
        } else if ("monthly".equals(frequency)) {
            cal.add(Calendar.MONTH, 1);
        } else if ("yearly".equals(frequency)) {
            cal.add(Calendar.YEAR, 1);
        } else {
            return null;
        }
        return formatUtcIso(cal.getTime());
    }

    private void closeQuietly(Cursor c) {
        if (c != null) {
            try {
                c.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private void closeQuietly(SQLiteDatabase db) {
        if (db != null) {
            try {
                db.close();
            } catch (Throwable ignored) {
            }
        }
    }
}
