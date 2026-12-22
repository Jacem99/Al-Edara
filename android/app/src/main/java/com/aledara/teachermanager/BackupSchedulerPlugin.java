package com.aledara.teachermanager;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Capacitor plugin bridging SQLite-persisted backup folder (SAF) & schedule preferences
 * to Android Storage Access Framework and Android WorkManager.
 *
 * Uses `ACTION_OPEN_DOCUMENT_TREE` with `takePersistableUriPermission` and real
 * write/read/delete probing before reporting folder access as valid.
 * Delegates both manual staged writes and automatic periodic backups to `SafBackupHelper`.
 */
@CapacitorPlugin(name = "BackupScheduler")
public class BackupSchedulerPlugin extends Plugin {
    private static final String PREFS_NAME = "aledara_backup_scheduler";
    private static final String KEY_FREQUENCY = "frequency";
    private static final String KEY_ENABLED = "enabled";
    private static final String DEFAULT_RESTORE_STAGE_REL = "al_edara_db/_saf_restore_stage.db";
    private static final String DEFAULT_NATIVE_STAGE_REL = "al_edara_db/_native_restore_stage.db";
    private static final String DEFAULT_BACKUP_STAGE_REL = "al_edara_db/_saf_backup_stage.db";
    private static final ExecutorService IO_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Object LOCK_STATE_GUARD = new Object();
    private static volatile BackupRestoreLock.LockHandle activeLockHandle = null;
    private static volatile String activeLockToken = null;
    private static volatile String activeLockOwner = null;

    private long intervalDaysForFrequency(String frequency) {
        switch (frequency) {
            case "daily":
                return 1L;
            case "weekly":
                return 7L;
            case "monthly":
                return 30L;
            case "yearly":
                return 365L;
            default:
                return 0L;
        }
    }

    private String normalizeFrequency(String raw) {
        if (raw == null) return "disabled";
        String f = raw.trim().toLowerCase(Locale.US);
        if ("daily".equals(f) || "weekly".equals(f) || "monthly".equals(f) || "yearly".equals(f)) {
            return f;
        }
        return "disabled";
    }

    @PluginMethod
    public void pickBackupFolder(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            );
            startActivityForResult(call, intent, "handleFolderPicked");
        } catch (Throwable err) {
            JSObject result = new JSObject();
            result.put("granted", false);
            result.put("cancelled", false);
            result.put("error", err.getMessage() != null
                    ? err.getMessage()
                    : "تعذر فتح منتقي المجلدات في نظام Android.");
            call.resolve(result);
        }
    }

    @ActivityCallback
    private void handleFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject res = new JSObject();
            res.put("granted", false);
            res.put("cancelled", true);
            res.put("error", "لم يتم اختيار مجلد لحفظ النسخ الاحتياطية.");
            call.resolve(res);
            return;
        }

        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            JSObject res = new JSObject();
            res.put("granted", false);
            res.put("cancelled", true);
            res.put("error", "لم يُعد نظام Android رابطاً صالحاً للمجلد المختار.");
            call.resolve(res);
            return;
        }

        final Context context = getContext().getApplicationContext();
        final int flags = result.getData().getFlags()
                & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        final int persistFlags = (flags != 0)
                ? flags
                : (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);

        try {
            context.getContentResolver().takePersistableUriPermission(treeUri, persistFlags);
        } catch (Throwable permErr) {
            JSObject res = new JSObject();
            res.put("granted", false);
            res.put("cancelled", false);
            res.put("uri", treeUri.toString());
            res.put("error", "تعذر تثبيت صلاحية الوصول الدائم للمجلد المختار. يرجى اختيار مجلد آخر.");
            call.resolve(res);
            return;
        }

        IO_EXECUTOR.execute(() -> {
            SafBackupHelper.ProbeResult probe = SafBackupHelper.probeFolderReadWriteDelete(context, treeUri);
            JSObject res = new JSObject();
            res.put("granted", probe.ok);
            res.put("cancelled", false);
            res.put("uri", treeUri.toString());
            res.put("label", probe.label);
            res.put("readable", probe.readable);
            res.put("writable", probe.writable);
            if (probe.error != null) {
                res.put("error", probe.error);
            }
            call.resolve(res);
        });
    }

    @PluginMethod
    public void checkBackupFolderAccess(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String requestedUri = call.getString("uri", null);

        IO_EXECUTOR.execute(() -> {
            String uriStr = (requestedUri != null && !requestedUri.trim().isEmpty())
                    ? requestedUri.trim()
                    : readSavedSafUriFromSqlite(context);

            JSObject res = new JSObject();
            if (uriStr == null || uriStr.trim().isEmpty()) {
                res.put("accessible", false);
                res.put("writable", false);
                res.put("readable", false);
                res.put("hasPersistedPermission", false);
                res.put("error", "لم يتم اختيار مجلد لحفظ النسخ الاحتياطية بعد.");
                call.resolve(res);
                return;
            }

            Uri treeUri;
            try {
                treeUri = Uri.parse(uriStr);
            } catch (Throwable parseErr) {
                res.put("accessible", false);
                res.put("writable", false);
                res.put("readable", false);
                res.put("hasPersistedPermission", false);
                res.put("uri", uriStr);
                res.put("error", "رابط مجلد النسخ الاحتياطي غير صالح.");
                call.resolve(res);
                return;
            }

            SafBackupHelper.ProbeResult probe = SafBackupHelper.probeFolderReadWriteDelete(context, treeUri);
            res.put("accessible", probe.ok);
            res.put("writable", probe.writable);
            res.put("readable", probe.readable);
            res.put("hasPersistedPermission", probe.hasPersistedPermission);
            res.put("uri", uriStr);
            if (probe.label != null) {
                res.put("label", probe.label);
            }
            if (probe.error != null) {
                res.put("error", probe.error);
            }
            call.resolve(res);
        });
    }

    /**
     * Writes a verified SQLite snapshot staged inside app-private filesDir to the user-selected
     * SAF folder using the exact same `SafBackupHelper` pipeline as `PeriodicBackupWorker`.
     * Never writes large binaries through the JS bridge as base64.
     */
    @PluginMethod
    public void writeStagedBackupToSafFolder(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String uriStr = call.getString("uri", null);
        final String stagedRelativePath = call.getString("stagedRelativePath", null);
        final String fileName = call.getString("fileName", PeriodicBackupWorker.BACKUP_FILE_NAME);
        final String expectedChecksum = call.getString("expectedChecksum", null);

        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            if (uriStr == null || uriStr.trim().isEmpty()) {
                res.put("success", false);
                res.put("permissionLost", true);
                res.put("error", "لم يتم اختيار مجلد لحفظ النسخ الاحتياطية.");
                call.resolve(res);
                return;
            }
            if (stagedRelativePath == null || stagedRelativePath.trim().isEmpty()) {
                res.put("success", false);
                res.put("error", "لم يتم تمرير مسار اللقطة المؤقتة.");
                call.resolve(res);
                return;
            }

            File stagedFile = null;
            try {
                File filesRoot = context.getFilesDir().getCanonicalFile();
                File candidate = new File(filesRoot, stagedRelativePath.trim()).getCanonicalFile();
                if (!candidate.getPath().startsWith(filesRoot.getPath() + File.separator)) {
                    res.put("success", false);
                    res.put("error", "مسار اللقطة المؤقتة خارج مساحة التطبيق الآمنة.");
                    call.resolve(res);
                    return;
                }
                stagedFile = candidate;

                Uri treeUri = Uri.parse(uriStr.trim());
                SafBackupHelper.SafWriteResult writeRes = SafBackupHelper.writeVerifiedBackupToSafTree(
                        context,
                        treeUri,
                        stagedFile,
                        fileName,
                        expectedChecksum
                );

                res.put("success", true);
                res.put("documentUri", writeRes.documentUri);
                res.put("displayName", writeRes.displayName);
                res.put("folderLabel", writeRes.folderLabel);
                res.put("bytesWritten", writeRes.bytesWritten);
                res.put("checksum", writeRes.checksum);
                call.resolve(res);
            } catch (Throwable err) {
                Uri checkUri = null;
                try {
                    checkUri = Uri.parse(uriStr.trim());
                } catch (Throwable ignored) {
                }
                boolean permOk = checkUri != null
                        && SafBackupHelper.hasPersistedReadWritePermission(context, checkUri);
                res.put("success", false);
                res.put("permissionLost", !permOk);
                res.put("error", err.getMessage() != null
                        ? err.getMessage()
                        : "فشل حفظ النسخة الاحتياطية داخل المجلد المختار.");
                call.resolve(res);
            } finally {
                if (stagedFile != null && stagedFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    stagedFile.delete();
                }
            }
        });
    }

    @PluginMethod
    public void enqueueMissedBackupNow(PluginCall call) {
        Context context = getContext().getApplicationContext();
        Data inputData = new Data.Builder()
                .putString(PeriodicBackupWorker.KEY_TRIGGER_SOURCE, PeriodicBackupWorker.TRIGGER_MISSED_CATCHUP)
                .build();

        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(PeriodicBackupWorker.class)
                .setInputData(inputData)
                .addTag(PeriodicBackupWorker.UNIQUE_MISSED_WORK_NAME)
                .build();

        WorkManager.getInstance(context).enqueueUniqueWork(
                PeriodicBackupWorker.UNIQUE_MISSED_WORK_NAME,
                ExistingWorkPolicy.KEEP,
                request
        );

        JSObject result = new JSObject();
        result.put("enqueued", true);
        result.put("workName", PeriodicBackupWorker.UNIQUE_MISSED_WORK_NAME);
        call.resolve(result);
    }

    @PluginMethod
    public void syncSchedule(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        String frequency = normalizeFrequency(call.getString("frequency", "disabled"));
        boolean replaceExisting = call.getBoolean("replaceExisting", true);

        Context context = getContext().getApplicationContext();
        WorkManager workManager = WorkManager.getInstance(context);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        JSObject result = new JSObject();
        if (!enabled || "disabled".equals(frequency)) {
            workManager.cancelUniqueWork(PeriodicBackupWorker.UNIQUE_WORK_NAME);
            prefs.edit()
                    .putBoolean(KEY_ENABLED, false)
                    .putString(KEY_FREQUENCY, "disabled")
                    .apply();
            result.put("scheduled", false);
            result.put("frequency", "disabled");
            result.put("workName", PeriodicBackupWorker.UNIQUE_WORK_NAME);
            call.resolve(result);
            return;
        }

        long intervalDays = intervalDaysForFrequency(frequency);
        if (intervalDays <= 0L) {
            result.put("scheduled", false);
            result.put("frequency", "disabled");
            result.put("reason", "تكرار النسخ الاحتياطي غير مدعوم.");
            call.resolve(result);
            return;
        }

        String previousFreq = prefs.getString(KEY_FREQUENCY, "disabled");
        boolean freqChanged = !frequency.equals(previousFreq);

        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
                PeriodicBackupWorker.class,
                intervalDays,
                TimeUnit.DAYS
        )
                .setInitialDelay(intervalDays, TimeUnit.DAYS)
                .addTag(PeriodicBackupWorker.UNIQUE_WORK_NAME)
                .build();

        ExistingPeriodicWorkPolicy policy = (replaceExisting || freqChanged)
                ? ExistingPeriodicWorkPolicy.UPDATE
                : ExistingPeriodicWorkPolicy.KEEP;

        workManager.enqueueUniquePeriodicWork(
                PeriodicBackupWorker.UNIQUE_WORK_NAME,
                policy,
                request
        );

        prefs.edit()
                .putBoolean(KEY_ENABLED, true)
                .putString(KEY_FREQUENCY, frequency)
                .apply();

        result.put("scheduled", true);
        result.put("frequency", frequency);
        result.put("workName", PeriodicBackupWorker.UNIQUE_WORK_NAME);
        result.put("state", "ENQUEUED");
        call.resolve(result);
    }

    @PluginMethod
    public void cancelSchedule(PluginCall call) {
        Context context = getContext().getApplicationContext();
        WorkManager.getInstance(context).cancelUniqueWork(PeriodicBackupWorker.UNIQUE_WORK_NAME);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putBoolean(KEY_ENABLED, false)
                .putString(KEY_FREQUENCY, "disabled")
                .apply();
        JSObject result = new JSObject();
        result.put("cancelled", true);
        call.resolve(result);
    }

    @PluginMethod
    public void getScheduleStatus(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        IO_EXECUTOR.execute(() -> {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String frequency = prefs.getString(KEY_FREQUENCY, "disabled");
            JSObject result = new JSObject();
            result.put("frequency", frequency);

            try {
                WorkManager wm = WorkManager.getInstance(context);
                List<WorkInfo> periodicInfos = wm
                        .getWorkInfosForUniqueWork(PeriodicBackupWorker.UNIQUE_WORK_NAME)
                        .get();
                boolean active = false;
                String state = "NONE";
                if (periodicInfos != null) {
                    for (WorkInfo info : periodicInfos) {
                        WorkInfo.State s = info.getState();
                        if (s == WorkInfo.State.ENQUEUED || s == WorkInfo.State.RUNNING || s == WorkInfo.State.BLOCKED) {
                            active = true;
                            state = s.name();
                            break;
                        }
                        state = s.name();
                    }
                }

                List<WorkInfo> missedInfos = wm
                        .getWorkInfosForUniqueWork(PeriodicBackupWorker.UNIQUE_MISSED_WORK_NAME)
                        .get();
                String missedState = "NONE";
                if (missedInfos != null) {
                    for (WorkInfo info : missedInfos) {
                        WorkInfo.State s = info.getState();
                        if (s == WorkInfo.State.ENQUEUED || s == WorkInfo.State.RUNNING) {
                            missedState = s.name();
                            break;
                        }
                        missedState = s.name();
                    }
                }

                result.put("scheduled", active);
                result.put("state", state);
                result.put("missedState", missedState);
            } catch (Throwable err) {
                result.put("scheduled", false);
                result.put("state", "UNKNOWN");
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void listSafBackups(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String requestedUri = call.getString("uri", null);

        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            String uriStr = (requestedUri != null && !requestedUri.trim().isEmpty())
                    ? requestedUri.trim()
                    : readSavedSafUriFromSqlite(context);
            if (uriStr == null || uriStr.trim().isEmpty()) {
                res.put("success", false);
                res.put("permissionLost", true);
                res.put("files", new JSArray());
                res.put("error", "لم يتم اختيار مجلد لحفظ النسخ الاحتياطية بعد.");
                call.resolve(res);
                return;
            }
            Uri treeUri;
            try {
                treeUri = Uri.parse(uriStr.trim());
            } catch (Throwable parseErr) {
                res.put("success", false);
                res.put("permissionLost", true);
                res.put("files", new JSArray());
                res.put("error", "رابط مجلد النسخ الاحتياطي غير صالح.");
                call.resolve(res);
                return;
            }
            try {
                List<SafBackupHelper.SafBackupFileEntry> entries =
                        SafBackupHelper.listBackupFilesInSafTree(context, treeUri);
                JSArray filesArr = new JSArray();
                for (SafBackupHelper.SafBackupFileEntry e : entries) {
                    JSObject item = new JSObject();
                    item.put("documentUri", e.documentUri);
                    item.put("displayName", e.displayName);
                    item.put("mimeType", e.mimeType);
                    item.put("sizeBytes", e.sizeBytes);
                    item.put("lastModifiedMs", e.lastModifiedMs);
                    filesArr.put(item);
                }
                res.put("success", true);
                res.put("folderLabel", SafBackupHelper.getFolderDisplayName(context, treeUri));
                res.put("files", filesArr);
                call.resolve(res);
            } catch (Throwable err) {
                boolean permOk = SafBackupHelper.hasPersistedReadPermission(context, treeUri);
                res.put("success", false);
                res.put("permissionLost", !permOk);
                res.put("files", new JSArray());
                res.put("error", err.getMessage() != null
                        ? err.getMessage()
                        : "تعذر قراءة قائمة النسخ الاحتياطية من المجلد المختار.");
                call.resolve(res);
            }
        });
    }

    /**
     * Streams a selected SAF document directly into app-private staging and runs strict
     * read-only validation (`BackupSchemaValidator`) WITHOUT passing file bytes to JS or Base64.
     */
    @PluginMethod
    public void stageAndInspectSafBackup(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String uriStr = call.getString("uri", null);
        final String documentUriStr = call.getString("documentUri", null);
        final String expectedChecksum = call.getString("expectedChecksum", null);

        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            if (uriStr == null || uriStr.trim().isEmpty()
                    || documentUriStr == null || documentUriStr.trim().isEmpty()) {
                res.put("valid", false);
                res.put("error", "لم يتم تمرير رابط المجلد أو ملف النسخة الاحتياطية.");
                call.resolve(res);
                return;
            }
            File stagingFile = null;
            try {
                stagingFile = resolveSafeFilesChild(context, DEFAULT_RESTORE_STAGE_REL);
                Uri treeUri = Uri.parse(uriStr.trim());
                Uri docUri = Uri.parse(documentUriStr.trim());
                if (!SafBackupHelper.isDocumentWithinTree(treeUri, docUri)) {
                    res.put("valid", false);
                    res.put("permissionLost", false);
                    res.put("error", "ملف النسخة الاحتياطية المحدد لا ينتمي إلى مجلد النسخ الاحتياطي (SAF) المختار.");
                    call.resolve(res);
                    return;
                }

                SafBackupHelper.streamSafDocumentToStagingFile(
                        context,
                        treeUri,
                        docUri,
                        stagingFile,
                        expectedChecksum
                );
                BackupSchemaValidator.ValidationResult validation =
                        BackupSchemaValidator.validateBackupFile(stagingFile, expectedChecksum);

                JSObject countsObj = new JSObject();
                for (Map.Entry<String, Long> e : validation.tableCounts.entrySet()) {
                    countsObj.put(e.getKey(), e.getValue());
                }
                JSArray warningsArr = new JSArray();
                for (String w : validation.warnings) {
                    warningsArr.put(w);
                }

                res.put("valid", true);
                res.put("stagedRelativePath", DEFAULT_RESTORE_STAGE_REL);
                res.put("schemaVersion", validation.schemaVersion);
                res.put("isLegacyPreV3", validation.isLegacyPreV3);
                res.put("fileSize", validation.fileSize);
                res.put("checksum", validation.checksum);
                res.put("checksumStatus", validation.checksumStatus);
                res.put("totalRecords", validation.totalRecords);
                res.put("tableCounts", countsObj);
                res.put("warnings", warningsArr);
                call.resolve(res);
            } catch (Throwable err) {
                if (stagingFile != null && stagingFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    stagingFile.delete();
                }
                Uri checkUri = null;
                try {
                    checkUri = Uri.parse(uriStr.trim());
                } catch (Throwable ignored) {
                }
                boolean permOk = checkUri != null
                        && SafBackupHelper.hasPersistedReadPermission(context, checkUri);
                res.put("valid", false);
                res.put("permissionLost", !permOk);
                res.put("error", err.getMessage() != null
                        ? err.getMessage()
                        : "فشل قراءة أو فحص ملف النسخة الاحتياطية من مجلد SAF.");
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void cleanupStagedRestoreFile(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String relPath = call.getString("stagedRelativePath", DEFAULT_RESTORE_STAGE_REL);
        IO_EXECUTOR.execute(() -> {
            try {
                File f = resolveSafeFilesChild(context, relPath);
                if (f.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            } catch (Throwable ignored) {
            }
            JSObject res = new JSObject();
            res.put("cleaned", true);
            call.resolve(res);
        });
    }

    /**
     * Cleans orphan staging artifacts ONLY when no active restore/backup lock is held
     * and no restore_journal.json is pending.
     */
    @PluginMethod
    public void cleanupOrphanStagingFiles(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            synchronized (LOCK_STATE_GUARD) {
                if (activeLockHandle != null || BackupRestoreLock.isRestoreJournalPending(context)) {
                    res.put("cleaned", false);
                    res.put("removedCount", 0);
                    res.put("skippedReason", "active_operation_or_pending_journal");
                    call.resolve(res);
                    return;
                }
            }

            int removed = 0;
            try {
                File dbDir = new File(context.getFilesDir(), BackupRestoreLock.LOCK_DIR_NAME);
                if (dbDir.exists() && dbDir.isDirectory()) {
                    File[] children = dbDir.listFiles();
                    if (children != null) {
                        for (File child : children) {
                            String name = child.getName();
                            boolean isOrphanStage = name.equals("_saf_restore_stage.db")
                                    || name.equals("_native_restore_stage.db")
                                    || name.equals("_saf_backup_stage.db")
                                    || (name.startsWith("_restore_tables_") && name.endsWith(".db"))
                                    || (name.startsWith("_prerestore_safety_") && name.endsWith(".db"));
                            if (isOrphanStage && child.isFile() && child.delete()) {
                                removed++;
                            }
                        }
                    }
                }
                res.put("cleaned", true);
                res.put("removedCount", removed);
            } catch (Throwable err) {
                res.put("cleaned", false);
                res.put("removedCount", removed);
                res.put("error", err.getMessage());
            }
            call.resolve(res);
        });
    }

    @PluginMethod
    public void acquireRestoreLock(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        acquireExclusiveLockInternal(call, context, BackupRestoreLock.OWNER_RESTORE);
    }

    @PluginMethod
    public void acquireBackupLock(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        acquireExclusiveLockInternal(call, context, BackupRestoreLock.OWNER_BACKUP);
    }

    private void acquireExclusiveLockInternal(PluginCall call, Context context, String owner) {
        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            synchronized (LOCK_STATE_GUARD) {
                if (activeLockHandle != null) {
                    res.put("acquired", false);
                    res.put("errorCode", "LOCK_ALREADY_HELD");
                    res.put("error", "توجد عملية نسخ احتياطي أو استعادة قيد التنفيذ حالياً؛ يرجى الانتظار والمحاولة مجدداً.");
                    call.resolve(res);
                    return;
                }
                BackupRestoreLock.LockHandle handle =
                        BackupRestoreLock.tryAcquire(context, owner);
                if (handle == null) {
                    res.put("acquired", false);
                    res.put("errorCode", "LOCK_UNAVAILABLE");
                    res.put("error", BackupRestoreLock.isRestoreJournalPending(context)
                            ? "توجد حالة استعادة سابقة غير محسومة تمنع بدء عملية جديدة حتى يتم التحقق منها."
                            : "توجد عملية نسخ احتياطي تلقائي أو استعادة قيد التنفيذ حالياً؛ يرجى الانتظار لحظات والمحاولة مجدداً.");
                    call.resolve(res);
                    return;
                }
                activeLockHandle = handle;
                activeLockToken = handle.getToken();
                activeLockOwner = owner;
                res.put("acquired", true);
                res.put("ownerToken", handle.getToken());
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void releaseRestoreLock(PluginCall call) {
        releaseExclusiveLockInternal(call, BackupRestoreLock.OWNER_RESTORE);
    }

    @PluginMethod
    public void releaseBackupLock(PluginCall call) {
        releaseExclusiveLockInternal(call, BackupRestoreLock.OWNER_BACKUP);
    }

    private void releaseExclusiveLockInternal(PluginCall call, String expectedOwner) {
        final String ownerToken = call.getString("ownerToken", null);
        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            synchronized (LOCK_STATE_GUARD) {
                if (activeLockHandle == null) {
                    res.put("released", true);
                    call.resolve(res);
                    return;
                }
                if (ownerToken == null || ownerToken.trim().isEmpty()
                        || !expectedOwner.equals(activeLockOwner)
                        || !activeLockHandle.matchesToken(ownerToken)) {
                    res.put("released", false);
                    res.put("errorCode", "LOCK_TOKEN_MISMATCH");
                    res.put("error", "رفض تحرير القفل لأن معرّف المالك (ownerToken) غير مطابق للعملية النشطة.");
                    call.resolve(res);
                    return;
                }
                BackupRestoreLock.release(activeLockHandle);
                activeLockHandle = null;
                activeLockToken = null;
                activeLockOwner = null;
                res.put("released", true);
                call.resolve(res);
            }
        });
    }

    private boolean isCallerLockOwnerLocked(String ownerToken) {
        return activeLockHandle != null
                && BackupRestoreLock.OWNER_RESTORE.equals(activeLockOwner)
                && ownerToken != null
                && !ownerToken.trim().isEmpty()
                && activeLockHandle.matchesToken(ownerToken);
    }

    private void releaseActiveLockLocked() {
        if (activeLockHandle != null) {
            BackupRestoreLock.release(activeLockHandle);
            activeLockHandle = null;
            activeLockToken = null;
            activeLockOwner = null;
        }
    }

    /**
     * Performs a safe, journaled, non-deleting replacement of `al_edara_mainSQLite.db`
     * from a verified staging file already stored on disk inside app-private filesDir.
     *
     * Note on Android filesystem semantics:
     * Moving `liveDb -> .prev_guard` and `candidateTmp -> liveDb` is a TWO-STEP rename,
     * NOT a single atomic POSIX rename across both paths. Safety is guaranteed by keeping
     * `.prev_guard`, `safetyFile`, and `restore_journal.json` intact until full post-swap
     * verification & commit succeed.
     */
    @PluginMethod
    public void executeAtomicNativeRestore(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String relPath = call.getString("stagedRelativePath", DEFAULT_RESTORE_STAGE_REL);
        final String expectedChecksum = call.getString("expectedChecksum", null);
        final String ownerToken = call.getString("ownerToken", null);
        executeAtomicSwapFromFile(call, context, relPath, expectedChecksum, ownerToken, false);
    }

    /**
     * Restores directly from the persistent pre-restore safety backup file on disk
     * (`al_edara_pre_restore.bak.db`) without loading the database into JS RAM or Base64.
     */
    @PluginMethod
    public void restoreFromPreRestoreSafetyFile(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String ownerToken = call.getString("ownerToken", null);
        executeAtomicSwapFromFile(
                call,
                context,
                BackupRestoreLock.LOCK_DIR_NAME + "/" + BackupRestoreLock.PRE_RESTORE_SAFETY_FILE,
                null,
                ownerToken,
                true
        );
    }

    private void executeAtomicSwapFromFile(
            PluginCall call,
            Context context,
            String relPath,
            String expectedChecksum,
            String ownerToken,
            boolean isSafetyRollback
    ) {
        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            boolean lockOwnedHere = false;
            String acquiredToken = null;
            File candidateTmp = null;
            boolean liveWriteStarted = false;
            File liveDb = context.getDatabasePath(PeriodicBackupWorker.DB_FILE_NAME);
            File prevGuard = new File(liveDb.getAbsolutePath() + BackupRestoreLock.PREV_GUARD_SUFFIX);
            File safetyFile = BackupRestoreLock.getPreRestoreSafetyFile(context);

            try {
                synchronized (LOCK_STATE_GUARD) {
                    if (activeLockHandle != null) {
                        if (!isCallerLockOwnerLocked(ownerToken)) {
                            res.put("success", false);
                            res.put("errorCode", "LOCK_TOKEN_MISMATCH");
                            res.put("error", "عملية استعادة أو نسخ احتياطي أخرى تملك القفل حالياً؛ تم رفض الاستبدال.");
                            call.resolve(res);
                            return;
                        }
                        acquiredToken = ownerToken;
                    } else {
                        BackupRestoreLock.LockHandle handle =
                                BackupRestoreLock.tryAcquire(context, BackupRestoreLock.OWNER_RESTORE);
                        if (handle == null) {
                            res.put("success", false);
                            res.put("errorCode", "LOCK_UNAVAILABLE");
                            res.put("error", "توجد عملية نسخ احتياطي أخرى قيد التنفيذ حالياً؛ لم يتم لمس قاعدة البيانات.");
                            call.resolve(res);
                            return;
                        }
                        activeLockHandle = handle;
                        activeLockToken = handle.getToken();
                        activeLockOwner = BackupRestoreLock.OWNER_RESTORE;
                        acquiredToken = handle.getToken();
                        lockOwnedHere = true;
                    }
                }

                // Never overwrite/delete an existing prevGuard or journal from an unresolved prior restore!
                if (BackupRestoreLock.isRestoreJournalPending(context) || prevGuard.exists()) {
                    throw new Exception("تم العثور على سجل استعادة غير مكتمل أو ملف حماية سابق (.prev_guard)؛ يجب إتمام الاسترداد عند بدء التشغيل قبل أي استبدال جديد.");
                }

                File stagedFile = resolveSafeFilesChild(context, relPath);
                if (!stagedFile.exists() || stagedFile.length() < 100) {
                    throw new Exception(isSafetyRollback
                            ? "نسخة الأمان السابقة غير موجودة أو فارغة."
                            : "ملف الاستعادة المؤقت غير موجود أو فارغ.");
                }
                BackupSchemaValidator.ValidationResult val =
                        BackupSchemaValidator.validateBackupFile(stagedFile, expectedChecksum);

                candidateTmp = new File(liveDb.getAbsolutePath() + BackupRestoreLock.CANDIDATE_TMP_SUFFIX);

                // 1. Journal PREPARING
                BackupRestoreLock.writeJournal(
                        context,
                        BackupRestoreLock.PHASE_PREPARING,
                        liveDb.getAbsolutePath(),
                        prevGuard.getAbsolutePath(),
                        candidateTmp.getAbsolutePath(),
                        safetyFile.getAbsolutePath(),
                        val.checksum
                );

                // 2. Save and read-back verify persistent pre-restore safety backup (skip overwriting safety file with itself during rollback)
                if (!isSafetyRollback
                        && liveDb.exists()
                        && liveDb.length() >= 100
                        && SafBackupHelper.hasValidSqliteHeader(liveDb)) {
                    File safetyTmp = new File(safetyFile.getParentFile(), safetyFile.getName() + ".tmp");
                    try {
                        BackupRestoreLock.copyFileFsync(liveDb, safetyTmp);
                        String safetyChecksum = SafBackupHelper.computeFileChecksum(safetyTmp);
                        String liveChecksum = SafBackupHelper.computeFileChecksum(liveDb);
                        if (!liveChecksum.equals(safetyChecksum)
                                || !BackupRestoreLock.isDbFileQuickIntegrityOk(safetyTmp)) {
                            throw new Exception("فشل التحقق من نسخة الأمان التلقائية قبل الاستبدال؛ تم إيقاف الاستعادة حمايةً للبيانات.");
                        }
                        if (!safetyTmp.renameTo(safetyFile)) {
                            throw new Exception("تعذر حفظ نسخة الأمان التلقائية بأمان؛ تم إيقاف الاستعادة حمايةً للبيانات.");
                        }
                        BackupRestoreLock.fsyncDirectory(safetyFile.getParentFile());
                    } finally {
                        if (safetyTmp.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            safetyTmp.delete();
                        }
                    }
                }

                BackupRestoreLock.writeJournal(
                        context,
                        BackupRestoreLock.PHASE_SAFETY_VERIFIED,
                        liveDb.getAbsolutePath(),
                        prevGuard.getAbsolutePath(),
                        candidateTmp.getAbsolutePath(),
                        safetyFile.getAbsolutePath(),
                        val.checksum
                );

                // 3. Copy candidate into same directory as live DB, fsync, and verify BEFORE touching live DB
                if (candidateTmp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    candidateTmp.delete();
                }
                BackupRestoreLock.copyFileFsync(stagedFile, candidateTmp);
                String candChecksum = SafBackupHelper.computeFileChecksum(candidateTmp);
                if (!val.checksum.equals(candChecksum)
                        || !BackupRestoreLock.isDbFileQuickIntegrityOk(candidateTmp)) {
                    throw new Exception("فشل التحقق من سلامة الملف البديل المجهز للاستبدال.");
                }

                // 4. Begin two-step swap: move live DB (+ WAL/SHM) to prev_guard (never delete!)
                BackupRestoreLock.writeJournal(
                        context,
                        BackupRestoreLock.PHASE_SWAPPING,
                        liveDb.getAbsolutePath(),
                        prevGuard.getAbsolutePath(),
                        candidateTmp.getAbsolutePath(),
                        safetyFile.getAbsolutePath(),
                        val.checksum
                );

                BackupRestoreLock.deleteWalShmFiles(prevGuard);

                if (liveDb.exists()) {
                    liveWriteStarted = true;
                    BackupRestoreLock.moveWalShmToGuard(liveDb, prevGuard);
                    if (!liveDb.renameTo(prevGuard)) {
                        File prevTmp = new File(prevGuard.getParentFile(), prevGuard.getName() + ".tmp");
                        try {
                            BackupRestoreLock.copyFileFsync(liveDb, prevTmp);
                            if (!BackupRestoreLock.isDbFileQuickIntegrityOk(prevTmp)
                                    || !prevTmp.renameTo(prevGuard)) {
                                throw new Exception("تعذر حفظ النسخة السابقة في ملف الحماية المؤقت؛ لم يتم الاستبدال.");
                            }
                            BackupRestoreLock.fsyncDirectory(prevGuard.getParentFile());
                        } finally {
                            if (prevTmp.exists()) {
                                //noinspection ResultOfMethodCallIgnored
                                prevTmp.delete();
                            }
                        }
                        if (!liveDb.delete()) {
                            throw new Exception("تعذر نقل ملف قاعدة البيانات الحالية (قد يكون ما زال مفتوحاً).");
                        }
                    }
                    BackupRestoreLock.fsyncDirectory(liveDb.getParentFile());
                }

                // 5. Mark live write started BEFORE rename OR fallback copyFileFsync so a partial
                //    copy followed by an exception ALWAYS triggers recovery and NEVER clears the journal.
                liveWriteStarted = true;
                if (!candidateTmp.renameTo(liveDb)) {
                    BackupRestoreLock.copyFileFsync(candidateTmp, liveDb);
                    //noinspection ResultOfMethodCallIgnored
                    candidateTmp.delete();
                }
                BackupRestoreLock.fsyncDirectory(liveDb.getParentFile());

                // Ensure no stale WAL/SHM files remain attached to the newly installed single-file DB
                BackupRestoreLock.deleteWalShmFiles(liveDb);

                // 6. Verify installed live DB strictly (checksum + integrity_check + schema + required tables + FK)
                BackupSchemaValidator.ValidationResult installedVal =
                        BackupSchemaValidator.validateBackupFile(liveDb, val.checksum);
                if (!val.checksum.equals(installedVal.checksum)
                        || !BackupRestoreLock.isDbFileQuickIntegrityOk(liveDb)) {
                    throw new Exception("فشل التحقق الكامل من ملف قاعدة البيانات بعد الاستبدال مباشرة.");
                }

                BackupRestoreLock.writeJournal(
                        context,
                        BackupRestoreLock.PHASE_VERIFYING,
                        liveDb.getAbsolutePath(),
                        prevGuard.getAbsolutePath(),
                        candidateTmp.getAbsolutePath(),
                        safetyFile.getAbsolutePath(),
                        val.checksum
                );

                res.put("success", true);
                res.put("ownerToken", acquiredToken);
                res.put("schemaVersion", installedVal.schemaVersion);
                res.put("isLegacyPreV3", installedVal.isLegacyPreV3);
                res.put("checksum", installedVal.checksum);
                res.put("checksumStatus", installedVal.checksumStatus);
                res.put("totalRecords", installedVal.totalRecords);
                call.resolve(res);
            } catch (Throwable err) {
                if (candidateTmp != null && candidateTmp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    candidateTmp.delete();
                }

                boolean recoveryFailed = false;
                String recoveryError = null;

                if (liveWriteStarted) {
                    // NEVER assume liveDb is intact just because liveDb.exists() is true!
                    // Always attempt recovery from prevGuard and keep journal/guards unless verified healthy.
                    if (prevGuard.exists() && BackupRestoreLock.isDbFileQuickIntegrityOk(prevGuard)) {
                        try {
                            BackupRestoreLock.restoreGuardFilesOverLive(prevGuard, liveDb);
                            if (!BackupRestoreLock.isDbFileQuickIntegrityOk(liveDb)) {
                                throw new Exception("النسخة المستردة من ملف الحماية لم تجتز فحص السلامة.");
                            }
                            BackupSchemaValidator.validateBackupFile(liveDb, null);
                            if (prevGuard.exists()) {
                                //noinspection ResultOfMethodCallIgnored
                                prevGuard.delete();
                            }
                            BackupRestoreLock.deleteWalShmFiles(prevGuard);
                            BackupRestoreLock.clearJournal(context);
                        } catch (Throwable recErr) {
                            recoveryFailed = true;
                            recoveryError = recErr.getMessage();
                            // Keep prevGuard + safetyFile + restore_journal.json intact for startup recovery!
                        }
                    } else if (!BackupRestoreLock.isDbFileQuickIntegrityOk(liveDb)) {
                        recoveryFailed = true;
                        recoveryError = "قاعدة البيانات الحية غير سليمة ولا يتوفر ملف حماية (.prev_guard) صالح للاسترداد التلقائي.";
                        // Keep restore_journal.json intact!
                    } else {
                        // prevGuard wasn't created yet (e.g., moveWalShm failed before liveDb moved) AND liveDb is intact
                        try {
                            BackupSchemaValidator.validateBackupFile(liveDb, null);
                            BackupRestoreLock.clearJournal(context);
                        } catch (Throwable checkErr) {
                            recoveryFailed = true;
                            recoveryError = checkErr.getMessage();
                        }
                    }
                } else {
                    // We never started modifying liveDb: only clear journal if liveDb itself is still absent (fresh) or healthy
                    if (!liveDb.exists() || BackupRestoreLock.isDbFileQuickIntegrityOk(liveDb)) {
                        if (!BackupRestoreLock.isRestoreJournalPending(context) || !prevGuard.exists()) {
                            BackupRestoreLock.clearJournal(context);
                        }
                    } else {
                        recoveryFailed = true;
                        recoveryError = "قاعدة البيانات الحية لم تجتز فحص السلامة؛ تم الاحتفاظ بسجل الاستعادة.";
                    }
                }

                if (lockOwnedHere) {
                    synchronized (LOCK_STATE_GUARD) {
                        if (activeLockHandle != null && activeLockHandle.matchesToken(acquiredToken)) {
                            releaseActiveLockLocked();
                        }
                    }
                }

                res.put("success", false);
                res.put("recoveryFailed", recoveryFailed);
                if (recoveryError != null) {
                    res.put("recoveryError", recoveryError);
                }
                res.put("error", err.getMessage() != null
                        ? err.getMessage()
                        : "فشلت عملية الاستبدال الذري؛ تم الاحتفاظ بسجل الاسترداد وملفات الحماية.");
                call.resolve(res);
            }
        });
    }

    /**
     * Commits an active restore ONLY after JS reopens SQLite, runs migrations, verifies
     * integrity/FK/counts, and reapplies local storage & schedule settings.
     */
    @PluginMethod
    public void commitAtomicNativeRestore(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String ownerToken = call.getString("ownerToken", null);
        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            synchronized (LOCK_STATE_GUARD) {
                if (activeLockHandle != null && !isCallerLockOwnerLocked(ownerToken)) {
                    res.put("committed", false);
                    res.put("errorCode", "LOCK_TOKEN_MISMATCH");
                    res.put("error", "رفض تثبيت الاستعادة لأن معرّف المالك (ownerToken) غير مطابق.");
                    call.resolve(res);
                    return;
                }
            }

            File liveDb = context.getDatabasePath(PeriodicBackupWorker.DB_FILE_NAME);
            File prevGuard = new File(liveDb.getAbsolutePath() + BackupRestoreLock.PREV_GUARD_SUFFIX);
            try {
                if (!BackupRestoreLock.isDbFileQuickIntegrityOk(liveDb)) {
                    throw new Exception("رفض تثبيت الاستعادة: قاعدة البيانات الحية لم تجتز فحص السلامة النهائي.");
                }
                BackupSchemaValidator.validateBackupFile(liveDb, null);
                if (prevGuard.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    prevGuard.delete();
                }
                BackupRestoreLock.deleteWalShmFiles(prevGuard);
                BackupRestoreLock.clearJournal(context);
                BackupRestoreLock.fsyncDirectory(liveDb.getParentFile());
                res.put("committed", true);
            } catch (Throwable err) {
                res.put("committed", false);
                res.put("error", err.getMessage());
            } finally {
                synchronized (LOCK_STATE_GUARD) {
                    if (activeLockHandle != null && isCallerLockOwnerLocked(ownerToken)) {
                        releaseActiveLockLocked();
                    }
                }
            }
            call.resolve(res);
        });
    }

    /**
     * Rolls back to `.prev_guard` (+ its WAL/SHM) if post-swap reopen, migration,
     * verification, or preference re-application fails.
     * NEVER clears journal or deletes `.prev_guard` unless restored `liveDb` passes verification.
     */
    @PluginMethod
    public void rollbackAtomicNativeRestore(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        final String ownerToken = call.getString("ownerToken", null);
        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            synchronized (LOCK_STATE_GUARD) {
                if (activeLockHandle != null && !isCallerLockOwnerLocked(ownerToken)) {
                    res.put("rolledBack", false);
                    res.put("errorCode", "LOCK_TOKEN_MISMATCH");
                    res.put("error", "رفض التراجع لأن معرّف المالك (ownerToken) غير مطابق.");
                    call.resolve(res);
                    return;
                }
            }

            File liveDb = context.getDatabasePath(PeriodicBackupWorker.DB_FILE_NAME);
            File prevGuard = new File(liveDb.getAbsolutePath() + BackupRestoreLock.PREV_GUARD_SUFFIX);
            try {
                if (prevGuard.exists() && BackupRestoreLock.isDbFileQuickIntegrityOk(prevGuard)) {
                    BackupRestoreLock.restoreGuardFilesOverLive(prevGuard, liveDb);
                    if (!BackupRestoreLock.isDbFileQuickIntegrityOk(liveDb)) {
                        throw new Exception("فشل التحقق من سلامة النسخة السابقة بعد التراجع.");
                    }
                    BackupSchemaValidator.validateBackupFile(liveDb, null);
                    //noinspection ResultOfMethodCallIgnored
                    prevGuard.delete();
                    BackupRestoreLock.deleteWalShmFiles(prevGuard);
                    BackupRestoreLock.clearJournal(context);
                    BackupRestoreLock.fsyncDirectory(liveDb.getParentFile());
                    res.put("rolledBack", true);
                } else {
                    res.put("rolledBack", false);
                    res.put("errorCode", "PREV_GUARD_UNAVAILABLE");
                    res.put("error", "ملف الحماية المؤقت (.prev_guard) غير متوفر أو تالف؛ تم الاحتفاظ بسجل الاستعادة.");
                }
            } catch (Throwable err) {
                res.put("rolledBack", false);
                res.put("errorCode", "ROLLBACK_FAILED");
                res.put("error", err.getMessage());
            } finally {
                synchronized (LOCK_STATE_GUARD) {
                    if (activeLockHandle != null && isCallerLockOwnerLocked(ownerToken)) {
                        releaseActiveLockLocked();
                    }
                }
            }
            call.resolve(res);
        });
    }

    @PluginMethod
    public void recoverInterruptedRestore(PluginCall call) {
        final Context context = getContext().getApplicationContext();
        IO_EXECUTOR.execute(() -> {
            JSObject res = new JSObject();
            BackupRestoreLock.LockHandle handle;
            synchronized (LOCK_STATE_GUARD) {
                if (activeLockHandle != null) {
                    res.put("recoveryNeeded", false);
                    res.put("recovered", true);
                    res.put("actionTaken", "active_operation_in_progress");
                    call.resolve(res);
                    return;
                }
                handle = BackupRestoreLock.tryAcquireForRecovery(context, BackupRestoreLock.OWNER_RESTORE);
            }

            if (handle == null) {
                res.put("recoveryNeeded", true);
                res.put("recovered", false);
                res.put("actionTaken", "lock_busy_during_recovery");
                res.put("errorCode", "RECOVERY_LOCK_BUSY");
                res.put("error", "توجد عملية خلفية تعمل على قاعدة البيانات حالياً؛ تعذر التحقق من سجل الاسترداد.");
                call.resolve(res);
                return;
            }

            try {
                BackupRestoreLock.RecoveryResult rr =
                        BackupRestoreLock.recoverInterruptedRestoreIfNeeded(context);
                res.put("recoveryNeeded", rr.recoveryNeeded);
                res.put("recovered", rr.recovered);
                res.put("actionTaken", rr.actionTaken);
                if (rr.errorCode != null) {
                    res.put("errorCode", rr.errorCode);
                }
                if (rr.error != null) {
                    res.put("error", rr.error);
                }
                call.resolve(res);
            } finally {
                BackupRestoreLock.release(handle);
            }
        });
    }

    private File resolveSafeFilesChild(Context context, String relativePath) throws Exception {
        if (relativePath == null || relativePath.trim().isEmpty()) {
            throw new Exception("المسار المؤقت فارغ.");
        }
        File filesRoot = context.getFilesDir().getCanonicalFile();
        File candidate = new File(filesRoot, relativePath.trim()).getCanonicalFile();
        if (!candidate.getPath().startsWith(filesRoot.getPath() + File.separator)) {
            throw new Exception("المسار المؤقت خارج مساحة التطبيق الآمنة.");
        }
        return candidate;
    }

    private String readSavedSafUriFromSqlite(Context context) {
        File dbFile = context.getDatabasePath(PeriodicBackupWorker.DB_FILE_NAME);
        if (dbFile == null || !dbFile.exists() || dbFile.length() == 0) {
            return null;
        }
        SQLiteDatabase db = null;
        Cursor cursor = null;
        try {
            db = SQLiteDatabase.openDatabase(
                    dbFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING
            );
            cursor = db.rawQuery(
                    "SELECT backup_folder_uri FROM app_storage_preferences WHERE id = 1",
                    null
            );
            if (cursor.moveToFirst() && !cursor.isNull(0)) {
                return cursor.getString(0);
            }
            return null;
        } catch (Throwable ignored) {
            return null;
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
}
