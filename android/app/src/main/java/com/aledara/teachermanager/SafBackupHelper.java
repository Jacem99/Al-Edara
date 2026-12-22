package com.aledara.teachermanager;

import android.content.ContentResolver;
import android.content.Context;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

/**
 * Shared Storage Access Framework (SAF) helper for Al-Edara.
 * Used identically by both manual backups (`BackupSchedulerPlugin`) and
 * automatic offline backups (`PeriodicBackupWorker`) so both paths enforce
 * persisted URI permission checks, real write/read-back verification, and
 * rollback-guarded single-file replacement (`Al-Edara-Full-Backup.db`).
 *
 * Uses built-in Android SDK `DocumentsContract` APIs (API 21+) with zero
 * extra Gradle dependencies.
 */
public final class SafBackupHelper {
    public static final byte[] SQLITE_HEADER = "SQLite format 3\0".getBytes(StandardCharsets.US_ASCII);
    public static final String BACKUP_MIME_TYPE = "application/octet-stream";
    private static final String PROBE_PREFIX = ".aledara_saf_probe_";
    private static final String TEMP_MARKER = ".aledara_tmp_";
    private static final String PREV_GUARD_PREFIX = "Al-Edara-Full-Backup.prev.";

    private SafBackupHelper() {
    }

    public static class ProbeResult {
        public final boolean ok;
        public final boolean hasPersistedPermission;
        public final boolean readable;
        public final boolean writable;
        public final String label;
        public final String error;

        public ProbeResult(
                boolean ok,
                boolean hasPersistedPermission,
                boolean readable,
                boolean writable,
                String label,
                String error
        ) {
            this.ok = ok;
            this.hasPersistedPermission = hasPersistedPermission;
            this.readable = readable;
            this.writable = writable;
            this.label = label;
            this.error = error;
        }
    }

    public static class VerifiedStreamResult {
        public final long length;
        public final String checksum;

        public VerifiedStreamResult(long length, String checksum) {
            this.length = length;
            this.checksum = checksum;
        }
    }

    public static class SafWriteResult {
        public final String documentUri;
        public final String displayName;
        public final String folderLabel;
        public final long bytesWritten;
        public final String checksum;

        public SafWriteResult(
                String documentUri,
                String displayName,
                String folderLabel,
                long bytesWritten,
                String checksum
        ) {
            this.documentUri = documentUri;
            this.displayName = displayName;
            this.folderLabel = folderLabel;
            this.bytesWritten = bytesWritten;
            this.checksum = checksum;
        }
    }

    public static class SafBackupFileEntry {
        public final String documentUri;
        public final String displayName;
        public final String mimeType;
        public final long sizeBytes;
        public final long lastModifiedMs;

        public SafBackupFileEntry(
                String documentUri,
                String displayName,
                String mimeType,
                long sizeBytes,
                long lastModifiedMs
        ) {
            this.documentUri = documentUri;
            this.displayName = displayName;
            this.mimeType = mimeType;
            this.sizeBytes = sizeBytes;
            this.lastModifiedMs = lastModifiedMs;
        }
    }

    /**
     * Pure helper deciding whether a SAF child filename is a selectable backup file.
     * Excludes temporary staging files, probe files, and rotating rollback guard files.
     */
    public static boolean isEligibleBackupFileName(String displayName) {
        if (displayName == null) return false;
        String trimmed = displayName.trim();
        if (trimmed.isEmpty()) return false;
        if (trimmed.startsWith(PROBE_PREFIX)) return false;
        if (trimmed.contains(TEMP_MARKER)) return false;
        if (trimmed.startsWith(PREV_GUARD_PREFIX)) return false;
        String lower = trimmed.toLowerCase();
        if (lower.endsWith(".tmp") || lower.endsWith(".prev.db")) return false;
        return lower.endsWith(".db") || lower.endsWith(".sqlite");
    }

    /**
     * Pure helper verifying a document ID belongs to the selected SAF tree document ID.
     * Supports standard ExternalStorageProvider IDs (`primary:Folder` / `primary:Folder/file.db`)
     * as well as exact matches and generic `prefix/` containment without accepting sibling prefixes
     * (e.g. `primary:Backup2/a.db` is NOT inside `primary:Backup`).
     */
    public static boolean isDocumentIdUnderTree(String treeDocId, String documentId) {
        if (treeDocId == null || documentId == null) return false;
        String tree = treeDocId.trim();
        String doc = documentId.trim();
        if (tree.isEmpty() || doc.isEmpty()) return false;
        if (doc.equals(tree)) return true;
        if (doc.contains("..")) return false;
        if (tree.endsWith(":") || tree.endsWith("/")) {
            return doc.startsWith(tree);
        }
        return doc.startsWith(tree + "/");
    }

    /**
     * Verifies a selected SAF document URI belongs to the persisted SAF tree URI
     * (matching scheme, authority, tree document ID, and document ID containment).
     */
    public static boolean isDocumentWithinTree(Uri treeUri, Uri documentUri) {
        if (treeUri == null || documentUri == null) return false;
        try {
            String treeScheme = treeUri.getScheme();
            String docScheme = documentUri.getScheme();
            if (treeScheme == null || !treeScheme.equalsIgnoreCase(docScheme)) {
                return false;
            }
            String treeAuth = treeUri.getAuthority();
            String docAuth = documentUri.getAuthority();
            if (treeAuth == null || !treeAuth.equals(docAuth)) {
                return false;
            }
            if (!DocumentsContract.isTreeUri(documentUri)) {
                return false;
            }
            String expectedTreeId = DocumentsContract.getTreeDocumentId(treeUri);
            String actualTreeId = DocumentsContract.getTreeDocumentId(documentUri);
            if (expectedTreeId == null || !expectedTreeId.equals(actualTreeId)) {
                return false;
            }
            String docId = DocumentsContract.getDocumentId(documentUri);
            return isDocumentIdUnderTree(expectedTreeId, docId);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean hasPersistedReadPermission(Context context, Uri treeUri) {
        if (context == null || treeUri == null) return false;
        try {
            String targetStr = treeUri.toString();
            List<UriPermission> perms = context.getContentResolver().getPersistedUriPermissions();
            if (perms == null) return false;
            for (UriPermission perm : perms) {
                if (perm != null && perm.getUri() != null
                        && targetStr.equals(perm.getUri().toString())
                        && perm.isReadPermission()) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
            return false;
        }
        return false;
    }

    /**
     * Lists SQLite backup files inside the user-selected SAF tree URI without loading file contents.
     */
    public static List<SafBackupFileEntry> listBackupFilesInSafTree(
            Context context,
            Uri treeUri
    ) throws Exception {
        if (context == null || treeUri == null) {
            throw new Exception("لم يتم تحديد مجلد النسخ الاحتياطي (SAF).");
        }
        if (!hasPersistedReadPermission(context, treeUri)) {
            throw new Exception("تم فقدان صلاحية القراءة لمجلد النسخ الاحتياطي. يرجى إعادة اختيار المجلد.");
        }

        ContentResolver resolver = context.getContentResolver();
        String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, treeDocId);
        List<SafBackupFileEntry> entries = new ArrayList<>();
        Cursor cursor = null;
        try {
            cursor = resolver.query(
                    childrenUri,
                    new String[] {
                            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                            DocumentsContract.Document.COLUMN_MIME_TYPE,
                            DocumentsContract.Document.COLUMN_SIZE,
                            DocumentsContract.Document.COLUMN_LAST_MODIFIED
                    },
                    null,
                    null,
                    null
            );
            if (cursor == null) {
                throw new Exception("تعذر قراءة محتويات مجلد النسخ الاحتياطي المختار.");
            }
            while (cursor.moveToNext()) {
                String docId = cursor.isNull(0) ? null : cursor.getString(0);
                String name = cursor.isNull(1) ? null : cursor.getString(1);
                String mime = cursor.isNull(2) ? BACKUP_MIME_TYPE : cursor.getString(2);
                long size = cursor.isNull(3) ? 0L : cursor.getLong(3);
                long mtime = cursor.isNull(4) ? 0L : cursor.getLong(4);
                if (docId == null || !isEligibleBackupFileName(name)) continue;
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                entries.add(new SafBackupFileEntry(docUri.toString(), name, mime, size, mtime));
            }
        } finally {
            closeQuietly(cursor);
        }

        entries.sort(new Comparator<SafBackupFileEntry>() {
            @Override
            public int compare(SafBackupFileEntry a, SafBackupFileEntry b) {
                boolean aMain = PeriodicBackupWorker.BACKUP_FILE_NAME.equals(a.displayName);
                boolean bMain = PeriodicBackupWorker.BACKUP_FILE_NAME.equals(b.displayName);
                if (aMain != bMain) return aMain ? -1 : 1;
                return Long.compare(b.lastModifiedMs, a.lastModifiedMs);
            }
        });
        return entries;
    }

    /**
     * Streams a selected SAF document directly into an app-private staging file on disk
     * (zero JavaScript RAM loading / zero Base64 bridging).
     * Verifies non-empty size, SQLite header, fsync durability, and optional checksum.
     * Deletes any partial staging file if an error or read interruption occurs.
     */
    public static VerifiedStreamResult streamSafDocumentToStagingFile(
            Context context,
            Uri treeUri,
            Uri documentUri,
            File targetStagingFile,
            String expectedChecksum
    ) throws Exception {
        if (context == null || treeUri == null || documentUri == null) {
            throw new Exception("معرّف المجلد أو ملف النسخة الاحتياطية غير صالح.");
        }
        if (!hasPersistedReadPermission(context, treeUri)) {
            throw new Exception("تم فقدان صلاحية الوصول إلى مجلد النسخ الاحتياطي (SAF). يرجى إعادة اختيار المجلد.");
        }
        if (!isDocumentWithinTree(treeUri, documentUri)) {
            throw new Exception("ملف النسخة الاحتياطية المحدد لا ينتمي إلى مجلد النسخ الاحتياطي (SAF) المختار.");
        }
        if (targetStagingFile == null) {
            throw new Exception("مسار التخزين المؤقت للاستعادة غير محدد.");
        }

        File parent = targetStagingFile.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }
        if (targetStagingFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            targetStagingFile.delete();
        }

        ContentResolver resolver = context.getContentResolver();
        int h1 = 0x811c9dc5;
        int h2 = 0x9e3779b1;
        long total = 0;
        byte[] buffer = new byte[8192];
        byte[] firstBytes = new byte[SQLITE_HEADER.length];
        int headerCollected = 0;

        try (InputStream in = resolver.openInputStream(documentUri);
             FileOutputStream out = new FileOutputStream(targetStagingFile)) {
            if (in == null) {
                throw new IOException("تعذر فتح مجرى القراءة للملف داخل مجلد النسخ الاحتياطي (قد يكون الملف حُذف أو سُحبت صلاحيته).");
            }
            int n;
            while ((n = in.read(buffer)) != -1) {
                for (int i = 0; i < n; i++) {
                    byte b = buffer[i];
                    if (headerCollected < SQLITE_HEADER.length) {
                        firstBytes[headerCollected++] = b;
                    }
                    int ub = b & 0xff;
                    h1 = (h1 ^ ub) * 0x01000193;
                    h2 = (h2 ^ ub) * 0x85ebca6b;
                }
                out.write(buffer, 0, n);
                total += n;
            }
            out.flush();
            out.getFD().sync();

            if (total == 0) {
                throw new Exception("ملف النسخة الاحتياطية المختار فارغ (0 بايت).");
            }
            if (total < 100 || headerCollected < SQLITE_HEADER.length || !Arrays.equals(firstBytes, SQLITE_HEADER)) {
                throw new Exception("الملف المختار من مجلد النسخ الاحتياطي ليس قاعدة بيانات SQLite صالحة أو مقطوع.");
            }
            String checksum = Integer.toHexString(h1) + "_" + Integer.toHexString(h2);
            if (expectedChecksum != null && !expectedChecksum.trim().isEmpty()
                    && !expectedChecksum.trim().equals(checksum)) {
                throw new Exception("بصمة الملف المقروء من مجلد النسخ الاحتياطي (Checksum) لا تطابق البصمة الموثوقة.");
            }
            return new VerifiedStreamResult(total, checksum);
        } catch (Throwable err) {
            if (targetStagingFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                targetStagingFile.delete();
            }
            throw err;
        }
    }

    private static class ChildDoc {
        final String docId;
        final String displayName;
        final String mimeType;
        final Uri uri;

        ChildDoc(String docId, String displayName, String mimeType, Uri uri) {
            this.docId = docId;
            this.displayName = displayName;
            this.mimeType = mimeType;
            this.uri = uri;
        }
    }

    public static boolean hasPersistedReadWritePermission(Context context, Uri treeUri) {
        if (context == null || treeUri == null) return false;
        try {
            String targetStr = treeUri.toString();
            List<UriPermission> perms = context.getContentResolver().getPersistedUriPermissions();
            if (perms == null) return false;
            for (UriPermission perm : perms) {
                if (perm != null && perm.getUri() != null &&
                        targetStr.equals(perm.getUri().toString()) &&
                        perm.isReadPermission() &&
                        perm.isWritePermission()) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
            return false;
        }
        return false;
    }

    public static Uri buildTreeDocumentUri(Uri treeUri) {
        String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
        return DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId);
    }

    public static String getFolderDisplayName(Context context, Uri treeUri) {
        if (context == null || treeUri == null) return "مجلد النسخ الاحتياطي";
        Cursor cursor = null;
        try {
            Uri docUri = buildTreeDocumentUri(treeUri);
            cursor = context.getContentResolver().query(
                    docUri,
                    new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME },
                    null,
                    null,
                    null
            );
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) {
                    return name.trim();
                }
            }
        } catch (Throwable ignored) {
        } finally {
            closeQuietly(cursor);
        }
        String last = treeUri.getLastPathSegment();
        if (last != null && !last.trim().isEmpty()) {
            int colonIdx = last.lastIndexOf(':');
            String cleaned = (colonIdx >= 0 && colonIdx + 1 < last.length())
                    ? last.substring(colonIdx + 1)
                    : last;
            if (!cleaned.trim().isEmpty()) {
                return cleaned.trim();
            }
        }
        return "مجلد النسخ الاحتياطي";
    }

    /**
     * Real write -> read-back -> delete probe inside the persisted SAF tree URI.
     * Never reports accessible unless all three operations succeed.
     */
    public static ProbeResult probeFolderReadWriteDelete(Context context, Uri treeUri) {
        if (treeUri == null) {
            return new ProbeResult(
                    false, false, false, false, null,
                    "لم يتم تحديد مجلد للنسخ الاحتياطي بعد."
            );
        }

        boolean hasPerm = hasPersistedReadWritePermission(context, treeUri);
        if (!hasPerm) {
            return new ProbeResult(
                    false, false, false, false, null,
                    "تم فقدان صلاحية الوصول الدائم إلى مجلد النسخ الاحتياطي. يرجى إعادة اختياره."
            );
        }

        String label = getFolderDisplayName(context, treeUri);
        ContentResolver resolver = context.getContentResolver();
        Uri parentDocUri;
        try {
            parentDocUri = buildTreeDocumentUri(treeUri);
        } catch (Throwable err) {
            return new ProbeResult(
                    false, true, false, false, label,
                    "رابط المجلد المحفوظ غير صالح أو تم حذف المجلد من الجهاز."
            );
        }

        long ts = System.currentTimeMillis();
        String probeName = PROBE_PREFIX + ts + ".tmp";
        byte[] payload = ("AL_EDARA_SAF_PROBE:" + ts).getBytes(StandardCharsets.UTF_8);
        Uri probeUri = null;
        boolean writable = false;
        boolean readable = false;

        try {
            // 1. Clean up any stale probe artifacts best-effort
            try {
                List<ChildDoc> children = listChildren(resolver, treeUri);
                for (ChildDoc child : children) {
                    if (child.displayName != null && child.displayName.startsWith(PROBE_PREFIX)) {
                        deleteDocumentQuietly(resolver, child.uri);
                    }
                }
            } catch (Throwable ignored) {
            }

            // 2. Create probe file
            probeUri = DocumentsContract.createDocument(
                    resolver,
                    parentDocUri,
                    BACKUP_MIME_TYPE,
                    probeName
            );
            if (probeUri == null) {
                return new ProbeResult(
                        false, true, false, false, label,
                        "رفض نظام Android إنشاء ملف اختبار داخل المجلد المختار. يرجى اختيار مجلد آخر."
                );
            }

            // 3. Write probe bytes
            try (OutputStream out = resolver.openOutputStream(probeUri, "wt")) {
                if (out == null) {
                    return new ProbeResult(
                            false, true, false, false, label,
                            "تعذر فتح مجرى الكتابة داخل المجلد المختار."
                    );
                }
                out.write(payload);
                out.flush();
                writable = true;
            }

            // 4. Read back and compare exact bytes
            byte[] readBack;
            try (InputStream in = resolver.openInputStream(probeUri)) {
                if (in == null) {
                    return new ProbeResult(
                            false, true, false, writable, label,
                            "تعذر إعادة قراءة ملف الاختبار من المجلد المختار."
                    );
                }
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[256];
                int n;
                while ((n = in.read(buf)) != -1) {
                    bos.write(buf, 0, n);
                }
                readBack = bos.toByteArray();
            }

            if (!Arrays.equals(payload, readBack)) {
                return new ProbeResult(
                        false, true, false, writable, label,
                        "محتوى ملف الاختبار المقروء لا يطابق المكتوب داخل المجلد المختار."
                );
            }
            readable = true;

            // 5. Delete probe file
            boolean deleted = false;
            try {
                deleted = DocumentsContract.deleteDocument(resolver, probeUri);
                probeUri = null;
            } catch (Throwable delErr) {
                return new ProbeResult(
                        false, true, readable, writable, label,
                        "نجحت الكتابة والقراءة لكن تعذر حذف ملف الاختبار داخل المجلد المختار."
                );
            }
            if (!deleted) {
                return new ProbeResult(
                        false, true, readable, writable, label,
                        "لم يتم تأكيد حذف ملف الاختبار داخل المجلد المختار."
                );
            }

            return new ProbeResult(true, true, true, true, label, null);
        } catch (Throwable err) {
            String msg = err.getMessage();
            return new ProbeResult(
                    false,
                    hasPerm,
                    readable,
                    writable,
                    label,
                    (msg != null && !msg.trim().isEmpty())
                            ? "تعذر التحقق من صلاحية المجلد المختار: " + msg
                            : "تعذر الكتابة أو القراءة داخل المجلد المختار. يرجى اختيار مجلد آخر."
            );
        } finally {
            if (probeUri != null) {
                deleteDocumentQuietly(resolver, probeUri);
            }
        }
    }

    /**
     * Safely replaces `targetFileName` (e.g. `Al-Edara-Full-Backup.db`) inside a persisted
     * SAF tree URI while preserving the previous good backup until the new copy is written
     * AND passes full read-back verification (length + SQLite magic header + FNV-64 checksum).
     *
     * Never deletes the old backup before the new backup is verified.
     * Never returns success if final verification fails.
     */
    public static SafWriteResult writeVerifiedBackupToSafTree(
            Context context,
            Uri treeUri,
            File verifiedSnapshot,
            String targetFileName,
            String expectedChecksum
    ) throws Exception {
        if (context == null || treeUri == null) {
            throw new Exception("لم يتم تحديد مجلد النسخ الاحتياطي (SAF).");
        }
        if (!hasPersistedReadWritePermission(context, treeUri)) {
            throw new Exception("تم فقدان صلاحية الوصول إلى مجلد النسخ الاحتياطي. يرجى إعادة اختيار المجلد.");
        }
        if (verifiedSnapshot == null || !verifiedSnapshot.exists() || verifiedSnapshot.length() < 100) {
            throw new Exception("ملف النسخة الاحتياطية المؤقت فارغ أو غير موجود.");
        }

        // Verify source snapshot first
        long expectedLength = verifiedSnapshot.length();
        String computedChecksum = computeFileChecksum(verifiedSnapshot);
        if (expectedChecksum != null && !expectedChecksum.isEmpty() && !expectedChecksum.equals(computedChecksum)) {
            throw new Exception("بصمة ملف النسخة الاحتياطية المؤقت لا تطابق القيمة المتوقعة.");
        }

        ContentResolver resolver = context.getContentResolver();
        String folderLabel = getFolderDisplayName(context, treeUri);
        Uri parentDocUri = buildTreeDocumentUri(treeUri);
        long ts = System.currentTimeMillis();
        String safeTargetName = (targetFileName != null && !targetFileName.trim().isEmpty())
                ? targetFileName.trim()
                : PeriodicBackupWorker.BACKUP_FILE_NAME;
        String tempDocName = safeTargetName + TEMP_MARKER + ts + ".tmp";
        String prevGuardName = PREV_GUARD_PREFIX + ts + ".db";

        // 1. Inspect existing folder entries (clean up stale temp files ONLY; do NOT touch target!)
        List<ChildDoc> existingTargets = new ArrayList<>();
        List<ChildDoc> children = listChildren(resolver, treeUri);
        for (ChildDoc child : children) {
            if (child.displayName == null) continue;
            if (child.displayName.contains(TEMP_MARKER) || child.displayName.startsWith(PROBE_PREFIX)) {
                deleteDocumentQuietly(resolver, child.uri);
                continue;
            }
            if (safeTargetName.equals(child.displayName)) {
                existingTargets.add(child);
            }
        }

        // 2. Create temp document and stream verified snapshot
        Uri tempUri = DocumentsContract.createDocument(
                resolver,
                parentDocUri,
                BACKUP_MIME_TYPE,
                tempDocName
        );
        if (tempUri == null) {
            throw new Exception("تعذر إنشاء ملف النسخة الاحتياطية المؤقت داخل المجلد المختار.");
        }

        try {
            writeFileToUri(resolver, verifiedSnapshot, tempUri);

            // 3. Full read-back verification of temp document BEFORE touching existing backup
            verifyUriMatches(resolver, tempUri, expectedLength, computedChecksum);
        } catch (Throwable err) {
            deleteDocumentQuietly(resolver, tempUri);
            throw err;
        }

        // 4. Rollback-guarded swap keeping strictly ONE rotating backup file at rest
        Uri prevGuardUri = null;
        boolean movedOldToGuard = false;
        Uri primaryOldUri = existingTargets.isEmpty() ? null : existingTargets.get(0).uri;
        Uri finalUri = null;

        try {
            if (primaryOldUri != null) {
                // Attempt Strategy A: rename existing target to transient rollback guard
                try {
                    Uri renamedOld = DocumentsContract.renameDocument(resolver, primaryOldUri, prevGuardName);
                    if (renamedOld != null) {
                        prevGuardUri = renamedOld;
                        movedOldToGuard = true;
                    }
                } catch (Throwable ignored) {
                    movedOldToGuard = false;
                }

                // Strategy B fallback if provider forbids renaming existing target:
                // Copy old target to a verified guard doc BEFORE deleting old target
                if (!movedOldToGuard) {
                    String oldChecksum = null;
                    long oldLength = 0;
                    try (InputStream oldIn = resolver.openInputStream(primaryOldUri)) {
                        if (oldIn != null) {
                            VerifiedStreamResult oldRes = verifyInputStream(oldIn, null);
                            oldChecksum = oldRes.checksum;
                            oldLength = oldRes.length;
                        }
                    } catch (Throwable ignored) {
                        // Old file may be unreadable/corrupt; don't block replacement of a corrupt target
                    }

                    if (oldChecksum != null && oldLength >= 100) {
                        prevGuardUri = DocumentsContract.createDocument(
                                resolver,
                                parentDocUri,
                                BACKUP_MIME_TYPE,
                                prevGuardName
                        );
                        if (prevGuardUri == null) {
                            throw new Exception("تعذر إنشاء نسخة حماية مؤقتة للنسخة السابقة داخل المجلد المختار.");
                        }
                        try {
                            copyUriToUri(resolver, primaryOldUri, prevGuardUri);
                            verifyUriMatches(resolver, prevGuardUri, oldLength, oldChecksum);
                        } catch (Throwable copyErr) {
                            deleteDocumentQuietly(resolver, prevGuardUri);
                            prevGuardUri = null;
                            throw new Exception("فشل حفظ نسخة الحماية المؤقتة للنسخة السابقة؛ لم تُمس النسخة القديمة.");
                        }
                    }

                    // Now safe to delete primary old target since verified guard exists (or old was unreadable)
                    if (!deleteDocumentChecked(resolver, primaryOldUri)) {
                        throw new Exception("تعذر استبدال ملف النسخة الاحتياطية القديم داخل المجلد المختار.");
                    }
                }
            }

            // Delete any extra duplicate old targets after primary is safely guarded
            for (int i = 1; i < existingTargets.size(); i++) {
                deleteDocumentQuietly(resolver, existingTargets.get(i).uri);
            }

            // Finalize temp document to targetFileName
            try {
                Uri renamedTemp = DocumentsContract.renameDocument(resolver, tempUri, safeTargetName);
                if (renamedTemp != null) {
                    finalUri = renamedTemp;
                    tempUri = null;
                }
            } catch (Throwable ignored) {
                finalUri = null;
            }

            // Fallback if SAF provider does not support renameDocument: create target doc, write & verify
            if (finalUri == null) {
                Uri createdTarget = DocumentsContract.createDocument(
                        resolver,
                        parentDocUri,
                        BACKUP_MIME_TYPE,
                        safeTargetName
                );
                if (createdTarget == null) {
                    throw new Exception("تعذر اعتماد اسم ملف النسخة الاحتياطية النهائي داخل المجلد المختار.");
                }
                finalUri = createdTarget;
                writeFileToUri(resolver, verifiedSnapshot, finalUri);
            }

            // 5. Final read-back verification of the actual final document in SAF folder
            verifyUriMatches(resolver, finalUri, expectedLength, computedChecksum);
            String finalDisplayName = queryDisplayName(resolver, finalUri, safeTargetName);

            // 6. Clean up temp doc (if Strategy B created a second finalUri) and transient rollback guard
            if (tempUri != null) {
                deleteDocumentQuietly(resolver, tempUri);
                tempUri = null;
            }
            if (prevGuardUri != null) {
                deleteDocumentQuietly(resolver, prevGuardUri);
                prevGuardUri = null;
            }

            return new SafWriteResult(
                    finalUri.toString(),
                    finalDisplayName,
                    folderLabel,
                    expectedLength,
                    computedChecksum
            );
        } catch (Throwable swapErr) {
            if (tempUri != null) {
                deleteDocumentQuietly(resolver, tempUri);
            }
            if (finalUri != null && (prevGuardUri != null || primaryOldUri != null)) {
                deleteDocumentQuietly(resolver, finalUri);
            }
            // Restore previous good backup from guard if possible
            if (prevGuardUri != null) {
                try {
                    Uri restored = DocumentsContract.renameDocument(resolver, prevGuardUri, safeTargetName);
                    if (restored == null) {
                        Uri recreated = DocumentsContract.createDocument(
                                resolver,
                                parentDocUri,
                                BACKUP_MIME_TYPE,
                                safeTargetName
                        );
                        if (recreated != null) {
                            copyUriToUri(resolver, prevGuardUri, recreated);
                            deleteDocumentQuietly(resolver, prevGuardUri);
                        }
                    }
                } catch (Throwable ignored) {
                    // Keep prevGuardUri untouched so user never loses the previous good backup
                }
            }
            throw swapErr;
        }
    }

    private static List<ChildDoc> listChildren(ContentResolver resolver, Uri treeUri) {
        List<ChildDoc> list = new ArrayList<>();
        String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, treeDocId);
        Cursor cursor = null;
        try {
            cursor = resolver.query(
                    childrenUri,
                    new String[] {
                            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                            DocumentsContract.Document.COLUMN_MIME_TYPE
                    },
                    null,
                    null,
                    null
            );
            if (cursor != null) {
                while (cursor.moveToNext()) {
                    String docId = cursor.isNull(0) ? null : cursor.getString(0);
                    String name = cursor.isNull(1) ? null : cursor.getString(1);
                    String mime = cursor.isNull(2) ? null : cursor.getString(2);
                    if (docId != null) {
                        Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                        list.add(new ChildDoc(docId, name, mime, docUri));
                    }
                }
            }
        } finally {
            closeQuietly(cursor);
        }
        return list;
    }

    private static String queryDisplayName(ContentResolver resolver, Uri docUri, String fallback) {
        Cursor cursor = null;
        try {
            cursor = resolver.query(
                    docUri,
                    new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME },
                    null,
                    null,
                    null
            );
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) {
                    return name.trim();
                }
            }
        } catch (Throwable ignored) {
        } finally {
            closeQuietly(cursor);
        }
        return fallback;
    }

    private static void writeFileToUri(ContentResolver resolver, File src, Uri dstUri) throws IOException {
        try (InputStream in = new FileInputStream(src);
             OutputStream out = resolver.openOutputStream(dstUri, "wt")) {
            if (out == null) {
                throw new IOException("تعذر فتح مجرى الكتابة لملف النسخة الاحتياطية.");
            }
            copyStream(in, out);
            out.flush();
        }
    }

    private static void copyUriToUri(ContentResolver resolver, Uri srcUri, Uri dstUri) throws IOException {
        try (InputStream in = resolver.openInputStream(srcUri);
             OutputStream out = resolver.openOutputStream(dstUri, "wt")) {
            if (in == null || out == null) {
                throw new IOException("تعذر نسخ ملف النسخة الاحتياطية السابقة للحماية.");
            }
            copyStream(in, out);
            out.flush();
        }
    }

    private static void copyStream(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[8192];
        int n;
        while ((n = in.read(buffer)) != -1) {
            out.write(buffer, 0, n);
        }
    }

    public static void verifyUriMatches(
            ContentResolver resolver,
            Uri uri,
            long expectedLength,
            String expectedChecksum
    ) throws Exception {
        try (InputStream checkIn = resolver.openInputStream(uri)) {
            if (checkIn == null) {
                throw new Exception("تعذر إعادة قراءة النسخة الاحتياطية للتحقق منها داخل المجلد المختار.");
            }
            VerifiedStreamResult sr = verifyInputStream(checkIn, expectedChecksum);
            if (sr.length != expectedLength) {
                throw new Exception("حجم النسخة الاحتياطية داخل المجلد المختار لا يطابق الحجم المتوقع.");
            }
        }
    }

    public static boolean hasValidSqliteHeader(File file) {
        if (file == null || !file.exists() || file.length() < SQLITE_HEADER.length) return false;
        byte[] header = new byte[SQLITE_HEADER.length];
        try (FileInputStream in = new FileInputStream(file)) {
            int read = in.read(header);
            return read == SQLITE_HEADER.length && Arrays.equals(header, SQLITE_HEADER);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static String computeFileChecksum(File file) throws Exception {
        try (InputStream in = new FileInputStream(file)) {
            return verifyInputStream(in, null).checksum;
        }
    }

    public static VerifiedStreamResult verifyInputStream(
            InputStream in,
            String expectedChecksum
    ) throws Exception {
        int h1 = 0x811c9dc5;
        int h2 = 0x9e3779b1;
        long total = 0;
        byte[] buffer = new byte[8192];
        byte[] firstBytes = new byte[SQLITE_HEADER.length];
        int headerCollected = 0;

        int n;
        while ((n = in.read(buffer)) != -1) {
            for (int i = 0; i < n; i++) {
                byte b = buffer[i];
                if (headerCollected < SQLITE_HEADER.length) {
                    firstBytes[headerCollected++] = b;
                }
                int ub = b & 0xff;
                h1 = (h1 ^ ub) * 0x01000193;
                h2 = (h2 ^ ub) * 0x85ebca6b;
            }
            total += n;
        }

        if (headerCollected < SQLITE_HEADER.length || !Arrays.equals(firstBytes, SQLITE_HEADER)) {
            throw new Exception("فشل التحقق من ترويسة SQLite عند إعادة القراءة.");
        }
        String checksum = Integer.toHexString(h1) + "_" + Integer.toHexString(h2);
        if (expectedChecksum != null && !expectedChecksum.equals(checksum)) {
            throw new Exception("بصمة ملف النسخة الاحتياطية لا تطابق الأصل.");
        }
        return new VerifiedStreamResult(total, checksum);
    }

    private static void deleteDocumentQuietly(ContentResolver resolver, Uri uri) {
        if (resolver == null || uri == null) return;
        try {
            DocumentsContract.deleteDocument(resolver, uri);
        } catch (Throwable ignored) {
        }
    }

    private static boolean deleteDocumentChecked(ContentResolver resolver, Uri uri) {
        if (resolver == null || uri == null) return false;
        try {
            return DocumentsContract.deleteDocument(resolver, uri);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void closeQuietly(Cursor c) {
        if (c != null) {
            try {
                c.close();
            } catch (Throwable ignored) {
            }
        }
    }
}
