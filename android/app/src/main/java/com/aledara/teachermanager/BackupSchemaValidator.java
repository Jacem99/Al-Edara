package com.aledara.teachermanager;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Strict, read-only SQLite backup validator matching `src/db/backupSchemaValidator.ts`.
 * Enforces:
 * - SQLite format 3 header
 * - File size sanity
 * - Optional FNV-64 checksum verification (distinguishing corruption vs checksum vs authenticity)
 * - `PRAGMA integrity_check`
 * - `PRAGMA foreign_key_check`
 * - Supported `schema_migrations` version (`<= CURRENT_SCHEMA_VERSION`)
 * - All required tables for the declared schema version (never allows missing `payments` etc.)
 * - Required key columns on core/operational/HR tables
 * - Key indexes presence on v3+/v4+ schemas
 */
public final class BackupSchemaValidator {
    public static final int CURRENT_SCHEMA_VERSION = 8;

    public static final List<String> CORE_REQUIRED_TABLES = Collections.unmodifiableList(Arrays.asList(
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
            "backup_history"
    ));

    public static final List<String> HR_V3_REQUIRED_TABLES = Collections.unmodifiableList(Arrays.asList(
            "departments",
            "staff_employees",
            "department_memberships",
            "employee_salary_history",
            "employee_attendance_records",
            "employee_attendance_audit_logs",
            "employee_payroll_records",
            "employee_payroll_adjustments"
    ));

    public static final List<String> HR_V4_REQUIRED_TABLES = Collections.unmodifiableList(Arrays.asList(
            "hr_holidays",
            "hr_leave_records",
            "hr_audit_logs"
    ));

    public static final List<String> ALL_BACKUP_TABLES;
    private static final Map<String, List<String>> REQUIRED_COLUMNS;

    static {
        List<String> all = new ArrayList<>(CORE_REQUIRED_TABLES);
        all.addAll(HR_V3_REQUIRED_TABLES);
        all.addAll(HR_V4_REQUIRED_TABLES);
        ALL_BACKUP_TABLES = Collections.unmodifiableList(all);

        Map<String, List<String>> cols = new LinkedHashMap<>();
        cols.put("teachers_settings", Arrays.asList("id", "teacher_name", "subject_name", "phone"));
        cols.put("educational_centers", Arrays.asList("id", "name"));
        cols.put("educational_groups", Arrays.asList("id", "center_id", "name", "stage", "grade", "subject"));
        cols.put("students", Arrays.asList("id", "student_code", "full_name", "group_id", "center_id"));
        cols.put("attendance_records", Arrays.asList("id", "student_id", "group_id", "center_id", "lesson_date", "status"));
        cols.put("payments", Arrays.asList("id", "invoice_number", "student_id", "group_id", "center_id", "payment_type", "amount", "payment_date"));
        cols.put("exams", Arrays.asList("id", "center_id", "group_id", "exam_name", "max_score"));
        cols.put("exam_grades", Arrays.asList("id", "exam_id", "student_id", "score", "is_absent"));
        cols.put("backup_history", Arrays.asList("id", "backup_name", "file_size", "record_count", "created_at", "status"));
        cols.put("departments", Arrays.asList("id", "name"));
        cols.put("staff_employees", Arrays.asList("id", "full_name"));
        cols.put("department_memberships", Arrays.asList("id", "employee_id", "department_id", "joined_at"));
        cols.put("employee_payroll_records", Arrays.asList("id", "employee_id", "department_id", "payroll_month", "base_salary", "net_salary", "payroll_status"));
        cols.put("hr_holidays", Arrays.asList("id", "title", "start_date", "end_date", "scope"));
        cols.put("hr_leave_records", Arrays.asList("id", "employee_id", "department_id", "start_date", "end_date", "status"));
        cols.put("hr_audit_logs", Arrays.asList("id", "entity_type", "action_type", "new_values_json", "actor_user_id"));
        cols.put("app_storage_preferences", Arrays.asList("id", "setup_completed", "storage_mode", "backup_folder_uri"));
        cols.put("backup_schedule_settings", Arrays.asList("id", "enabled", "frequency"));
        REQUIRED_COLUMNS = Collections.unmodifiableMap(cols);
    }

    private BackupSchemaValidator() {
    }

    public static class ValidationResult {
        public final int schemaVersion;
        public final boolean isLegacyPreV3;
        public final long fileSize;
        public final String checksum;
        public final String checksumStatus; // "verified" | "unavailable" | "mismatch"
        public final long totalRecords;
        public final Map<String, Long> tableCounts;
        public final List<String> warnings;

        public ValidationResult(
                int schemaVersion,
                boolean isLegacyPreV3,
                long fileSize,
                String checksum,
                String checksumStatus,
                long totalRecords,
                Map<String, Long> tableCounts,
                List<String> warnings
        ) {
            this.schemaVersion = schemaVersion;
            this.isLegacyPreV3 = isLegacyPreV3;
            this.fileSize = fileSize;
            this.checksum = checksum;
            this.checksumStatus = checksumStatus;
            this.totalRecords = totalRecords;
            this.tableCounts = tableCounts;
            this.warnings = warnings;
        }
    }

    /**
     * Pure helper returning required tables for a given schema version.
     */
    public static List<String> getRequiredTablesForVersion(int schemaVersion) {
        List<String> required = new ArrayList<>(CORE_REQUIRED_TABLES);
        if (schemaVersion >= 3) {
            required.addAll(HR_V3_REQUIRED_TABLES);
        }
        if (schemaVersion >= 4) {
            required.addAll(HR_V4_REQUIRED_TABLES);
        }
        if (schemaVersion >= 6) {
            required.add("app_storage_preferences");
        }
        if (schemaVersion >= 7) {
            required.add("backup_schedule_settings");
        }
        return required;
    }

    public static ValidationResult validateBackupFile(
            File backupFile,
            String expectedChecksum
    ) throws Exception {
        if (backupFile == null || !backupFile.exists() || backupFile.length() == 0) {
            throw new Exception("ملف النسخة الاحتياطية فارغ أو غير موجود.");
        }
        if (backupFile.length() < 100) {
            throw new Exception("ملف النسخة الاحتياطية مقطوع أو صغير جداً وغير صالح.");
        }
        if (!SafBackupHelper.hasValidSqliteHeader(backupFile)) {
            throw new Exception("الملف المحدد ليس ملف قاعدة بيانات SQLite صالح (ترويسة SQLite format 3 غير صحيحة).");
        }

        String actualChecksum = SafBackupHelper.computeFileChecksum(backupFile);
        String checksumStatus;
        List<String> warnings = new ArrayList<>();
        if (expectedChecksum != null && !expectedChecksum.trim().isEmpty()) {
            String cleanExpected = expectedChecksum.trim();
            if (!cleanExpected.equals(actualChecksum)) {
                throw new Exception(
                        "بصمة الملف (Checksum) لا تطابق البصمة الموثوقة المحفوظة للنسخة الاحتياطية؛ تم رفض الاستعادة حمايةً للبيانات."
                );
            }
            checksumStatus = "verified";
        } else {
            checksumStatus = "unavailable";
            warnings.add(
                    "تنبيه: لم تتوفر بصمة (Checksum) مرجعية لهذا الملف للمقارنة؛ تم التحقق من سلامة بنية SQLite والعلاقات فقط (ولا يثبت ذلك أصالة الملف أو خلوّه من تعديل خارجي)."
            );
        }

        SQLiteDatabase db = null;
        Cursor cursor = null;
        try {
            db = SQLiteDatabase.openDatabase(
                    backupFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READONLY
            );

            // 1. Structural integrity check
            cursor = db.rawQuery("PRAGMA integrity_check;", null);
            if (!cursor.moveToFirst() || !"ok".equalsIgnoreCase(cursor.getString(0))) {
                String res = cursor.getCount() > 0 ? cursor.getString(0) : "unknown";
                throw new Exception("فشل فحص سلامة بنية SQLite (" + res + ") — الملف تالف.");
            }
            cursor.close();
            cursor = null;

            // 2. Discover tables
            Set<String> tableSet = new HashSet<>();
            cursor = db.rawQuery(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';",
                    null
            );
            while (cursor.moveToNext()) {
                String name = cursor.getString(0);
                if (name != null) tableSet.add(name);
            }
            cursor.close();
            cursor = null;

            // 3. Determine schema version
            Set<Integer> appliedVersions = new HashSet<>();
            int schemaVersion = 0;
            if (tableSet.contains("schema_migrations")) {
                cursor = db.rawQuery("SELECT version FROM schema_migrations;", null);
                while (cursor.moveToNext()) {
                    int v = cursor.getInt(0);
                    if (v > 0) appliedVersions.add(v);
                    if (v > schemaVersion) schemaVersion = v;
                }
                cursor.close();
                cursor = null;
            }

            if (schemaVersion > CURRENT_SCHEMA_VERSION) {
                throw new Exception(
                        "هذا الملف من إصدار مخطط أحدث غير مدعوم (v" + schemaVersion + ")؛ يرجى تحديث التطبيق قبل الاستعادة."
                );
            }

            // 4. Enforce ALL required tables for this schema version
            List<String> requiredTables = getRequiredTablesForVersion(schemaVersion);
            List<String> missingTables = new ArrayList<>();
            for (String req : requiredTables) {
                if (!tableSet.contains(req)) {
                    missingTables.add(req);
                }
            }
            if (!missingTables.isEmpty()) {
                throw new Exception(
                        "النسخة الاحتياطية غير مكتملة وتفتقد جداول مطلوبة (" + joinStrings(missingTables, ", ") + ")؛ تم رفض الاستعادة."
                );
            }

            // 5. Verify required columns on required tables
            for (String table : requiredTables) {
                List<String> requiredCols = REQUIRED_COLUMNS.get(table);
                if (requiredCols == null || requiredCols.isEmpty()) continue;
                Set<String> actualCols = readTableColumns(db, table);
                List<String> missingCols = new ArrayList<>();
                for (String col : requiredCols) {
                    if (!actualCols.contains(col)) {
                        missingCols.add(col);
                    }
                }
                if (!missingCols.isEmpty()) {
                    throw new Exception(
                            "الجدول \"" + table + "\" داخل النسخة الاحتياطية يفتقد أعمدة مطلوبة: " + joinStrings(missingCols, ", ")
                    );
                }
            }

            // 6. Verify key indexes exist on v4+ backups
            if (schemaVersion >= 4) {
                Set<String> indexes = readIndexes(db);
                List<String> keyIndexes = Arrays.asList(
                        "idx_hr_holidays_dates",
                        "idx_hr_leave_emp_dates",
                        "idx_hr_audit_entity"
                );
                for (String idx : keyIndexes) {
                    if (!indexes.contains(idx)) {
                        warnings.add("تحذير مخطط: الفهرس \"" + idx + "\" غير موجود وسيُعاد إنشاؤه عند الترحيل.");
                    }
                }
            }

            // 7. Foreign key check
            cursor = db.rawQuery("PRAGMA foreign_key_check;", null);
            if (cursor.moveToFirst()) {
                String badTable = cursor.isNull(0) ? "unknown" : cursor.getString(0);
                throw new Exception(
                        "تم اكتشاف تعارض في العلاقات المرجعية (foreign_key_check) داخل الجدول \"" + badTable + "\"."
                );
            }
            cursor.close();
            cursor = null;

            // 8. Row counts for all present backup tables
            Map<String, Long> tableCounts = new LinkedHashMap<>();
            long totalRecords = 0;
            for (String tbl : ALL_BACKUP_TABLES) {
                if (!tableSet.contains(tbl)) {
                    tableCounts.put(tbl, 0L);
                    continue;
                }
                cursor = db.rawQuery("SELECT COUNT(*) FROM \"" + tbl + "\";", null);
                long cnt = (cursor.moveToFirst() && !cursor.isNull(0)) ? cursor.getLong(0) : 0L;
                cursor.close();
                cursor = null;
                tableCounts.put(tbl, cnt);
                totalRecords += cnt;
            }

            boolean isLegacyPreV3 = !appliedVersions.contains(3) || !appliedVersions.contains(4);
            if (!isLegacyPreV3) {
                for (String hrTbl : HR_V3_REQUIRED_TABLES) {
                    if (!tableSet.contains(hrTbl)) {
                        isLegacyPreV3 = true;
                        break;
                    }
                }
            }

            if (schemaVersion > 0 && schemaVersion < CURRENT_SCHEMA_VERSION) {
                warnings.add(
                        "سيتم ترقية مخطط النسخة الاحتياطية تلقائياً من الإصدار v" + schemaVersion + " إلى الإصدار v" + CURRENT_SCHEMA_VERSION + " مع الاحتفاظ بنسخة أمان كاملة."
                );
            }

            return new ValidationResult(
                    schemaVersion,
                    isLegacyPreV3,
                    backupFile.length(),
                    actualChecksum,
                    checksumStatus,
                    totalRecords,
                    tableCounts,
                    warnings
            );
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

    private static Set<String> readTableColumns(SQLiteDatabase db, String table) {
        Set<String> cols = new HashSet<>();
        Cursor c = null;
        try {
            c = db.rawQuery("PRAGMA table_info(\"" + table + "\");", null);
            while (c.moveToNext()) {
                String name = c.getString(1);
                if (name != null) cols.add(name);
            }
        } finally {
            if (c != null) {
                try {
                    c.close();
                } catch (Throwable ignored) {
                }
            }
        }
        return cols;
    }

    private static Set<String> readIndexes(SQLiteDatabase db) {
        Set<String> idx = new HashSet<>();
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT name FROM sqlite_master WHERE type='index';", null);
            while (c.moveToNext()) {
                String name = c.getString(0);
                if (name != null) idx.add(name);
            }
        } finally {
            if (c != null) {
                try {
                    c.close();
                } catch (Throwable ignored) {
                }
            }
        }
        return idx;
    }

    /**
     * minSdk 24 & pure-JVM safe string joiner (avoids java.lang.String.join which requires API 26+).
     */
    public static String joinStrings(List<String> items, String delimiter) {
        if (items == null || items.isEmpty()) return "";
        String sep = delimiter != null ? delimiter : "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) sb.append(sep);
            String val = items.get(i);
            sb.append(val != null ? val : "");
        }
        return sb.toString();
    }
}
