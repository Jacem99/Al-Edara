/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Central Storage Management, Integrity Verification & Full Single-File
 * Backup/Restore service for Al-Edara.
 * Reuses the existing SQLite engine (NativeSqliteAdapter on Android, sql.js on Web)
 * without creating any parallel storage layer.
 */

import {
  dbQuery,
  dbQueryOne,
  dbTransaction,
  exportSqliteBinary,
  forcePersistDatabase,
  getDatabase,
  getDatabaseIntegrityStatus,
  getSqlEngine,
  restoreCompleteBackup,
  restoreFromStagedSafFile,
  verifyNativeBackupBytes,
} from '../db/sqlite';
import { CURRENT_SCHEMA_VERSION } from '../db/migrations';
import {
  ALL_BACKUP_TABLES,
  type RestoreBackupOptions,
  type RestoreBackupResult,
} from '../db/schemaConstants';
import { isLegacyPreV3BinarySchema, isLegacyPreV3JsonTables } from '../db/backupHelpers';
import {
  BACKUP_TRUST_DISTINCTION_NOTE,
  isValidSqliteMagicHeader,
  validateOpenDatabaseSchema,
  verifyBackupChecksum,
  type BackupChecksumStatus,
} from '../db/backupSchemaValidator';
import {
  deleteNativeDataFile,
  discoverExternalBackupsNatively,
  ensureNativeSharedBackupFolder,
  getNativeStorageStatusInfo,
  isCapacitorNativeApp,
  NATIVE_SHARED_FOLDER_NAME,
  saveBackupToSharedFolderNatively,
  stageBinaryForSafPlugin,
  type SharedFolderInitResult,
} from './nativeStorage';

import {
  acquireNativeBackupLock,
  calculateNextBackupAt,
  checkSafBackupFolderAccess,
  cleanupNativeStagedRestoreFile,
  listNativeSafBackups,
  releaseNativeBackupLock,
  stageAndInspectNativeSafBackup,
  writeStagedBackupToSafFolder,
  type BackupFrequency,
  type SafAccessCheckResult,
  type SafListBackupsResult,
  type SafWriteStagedResult,
} from './backupSchedulerService';

export const FULL_BACKUP_FILE_NAME = 'Al-Edara-Full-Backup.db';
export const REQUIRED_STORAGE_TABLES = [
  ...ALL_BACKUP_TABLES,
  'schema_migrations',
  'app_storage_preferences',
  'backup_schedule_settings',
] as const;

export type StorageMode = 'internal' | 'internal_with_backup_folder';
export type RuntimePlatformMode = 'android_native' | 'web_preview';
export type SafGateState =
  | 'pending'
  | 'required'
  | 'verified'
  | 'web_preview_unavailable';
export type BackupRunType = 'manual' | 'automatic' | 'scheduled';
export type BackupStorageDestination =
  | 'external_documents'
  | 'internal_fallback'
  | 'browser_folder'
  | 'browser_download'
  | 'saf_folder'
  | 'saf_missing'
  | 'saf_permission_lost'
  | 'none'
  | (string & {});

export interface StoragePreferences {
  setupCompleted: boolean;
  storageMode: StorageMode;
  backupFolderLabel: string | null;
  backupFolderUri: string | null;
  lastBackupAt: string | null;
  lastBackupSize: number | null;
  lastBackupName: string | null;
  setupCompletedAt: string | null;
  backupFolderVerified: boolean;
  backupFolderPermissionOk: boolean;
  backupFolderLastCheckedAt: string | null;
  backupFolderError: string | null;
  updatedAt: string | null;
}

export interface BackupHistoryEntry {
  id: number;
  backupName: string;
  fileSize: number;
  recordCount: number;
  createdAt: string;
  status: string;
  backupType?: BackupRunType;
  frequency?: string | null;
  fileName?: string | null;
  checksum?: string | null;
  schemaVersion?: number | null;
  backupStatus?: string | null;
  verificationStatus?: string | null;
  errorMessage?: string | null;
  storageDestination?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  expectedRecordCount?: number | null;
}

export interface BackupExecutionLogInput {
  backupType: BackupRunType;
  frequency?: BackupFrequency | null;
  fileName: string;
  fileSize: number;
  recordCount: number;
  expectedRecordCount?: number | null;
  checksum?: string | null;
  schemaVersion?: number | null;
  backupStatus: 'success' | 'failed' | 'skipped';
  verificationStatus: 'verified' | 'failed' | 'pending';
  storageDestination: BackupStorageDestination;
  errorMessage?: string | null;
  statusLabel?: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

let activeBackupInFlight = false;
let activeRestoreInFlight = false;

export function isRestoreOperationInProgress(): boolean {
  return activeRestoreInFlight;
}

export function isBackupOperationInProgress(): boolean {
  return activeBackupInFlight || activeRestoreInFlight;
}

async function runWithBackupLock<T>(task: () => Promise<T>): Promise<T> {
  if (activeBackupInFlight || activeRestoreInFlight) {
    throw new Error(
      activeRestoreInFlight
        ? 'توجد عملية استعادة نسخة احتياطية قيد التنفيذ حالياً؛ يرجى الانتظار حتى تكتمل.'
        : 'توجد عملية نسخ احتياطي أخرى قيد التنفيذ حالياً؛ يرجى الانتظار لحظات حتى تكتمل.'
    );
  }
  activeBackupInFlight = true;
  let nativeOwnerToken: string | null = null;
  try {
    if (isCapacitorNativeApp()) {
      const lockRes = await acquireNativeBackupLock();
      if (!lockRes.acquired || !lockRes.ownerToken) {
        throw new Error(
          lockRes.error ||
            'توجد عملية نسخ احتياطي تلقائي أو استعادة قيد التنفيذ حالياً على Android؛ يرجى الانتظار لحظات.'
        );
      }
      nativeOwnerToken = lockRes.ownerToken;
    }
    return await task();
  } finally {
    if (nativeOwnerToken) {
      try {
        const relRes = await releaseNativeBackupLock(nativeOwnerToken);
        if (!relRes.released) {
          console.error('Failed to release native backup lock:', relRes.error);
        }
      } catch (relErr) {
        console.error('Exception releasing native backup lock:', relErr);
      }
    }
    activeBackupInFlight = false;
  }
}

async function runWithRestoreLock<T>(task: () => Promise<T>): Promise<T> {
  if (activeBackupInFlight || activeRestoreInFlight) {
    throw new Error(
      activeBackupInFlight
        ? 'توجد عملية نسخ احتياطي قيد التنفيذ حالياً؛ يرجى الانتظار حتى تكتمل قبل الاستعادة.'
        : 'توجد عملية استعادة أخرى قيد التنفيذ حالياً؛ يرجى الانتظار لحظات.'
    );
  }
  activeRestoreInFlight = true;
  try {
    return await task();
  } finally {
    activeRestoreInFlight = false;
  }
}

export interface CentralStorageHealthReport {
  ok: boolean;
  statusText: string;
  adapterType: 'native_android_sqlite' | 'web_sqljs';
  adapterLabel: string;
  storageLocationLabel: string;
  integrityOk: boolean;
  foreignKeysEnabled: boolean;
  foreignKeyViolations: number;
  journalMode: string;
  schemaVersion: number;
  expectedSchemaVersion: number;
  missingTables: string[];
  sizeBytes: number | null;
  totalRecords: number;
  counts: Record<string, number>;
  lastBackup: BackupHistoryEntry | null;
  existingUserDataDetected: boolean;
  checkedAtIso: string;
}

export interface VerifiedFullBackupResult {
  bytes: Uint8Array;
  fileName: string;
  sizeBytes: number;
  totalRecords: number;
  expectedRecordCount: number;
  verifiedTablesCount: number;
  schemaVersion: number;
  startedAtIso: string;
  createdAtIso: string;
  checksum: string;
  integrityVerified: boolean;
}

export interface BackupFileInspectionResult {
  valid: boolean;
  format: 'sqlite' | 'json';
  schemaVersion: number | null;
  isLegacyPreV3: boolean;
  isOlderBackup?: boolean;
  requiresPassword: boolean;
  totalRecords: number;
  tableCounts: Record<string, number>;
  studentCount: number;
  centerCount: number;
  groupCount: number;
  attendanceCount: number;
  paymentCount: number;
  examCount: number;
  departmentCount: number;
  employeeCount: number;
  payrollCount: number;
  leaveCount: number;
  checksum?: string | null;
  checksumStatus?: BackupChecksumStatus;
  trustNote?: string;
  stagedRelativePath?: string;
  warnings: string[];
  summaryText: string;
}

function isValidSqliteHeader(bytes: Uint8Array | null | undefined): bytes is Uint8Array {
  if (!bytes || bytes.length < 16) return false;
  return String.fromCharCode(...bytes.subarray(0, 15)) === 'SQLite format 3';
}

function computeChecksum(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ b, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

export function formatStorageBytes(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return 'غير متاح';
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * Reads device-local storage setup preferences directly from SQLite.
 */
export async function getStoragePreferences(): Promise<StoragePreferences> {
  await getDatabase();
  const row = await dbQueryOne<Record<string, any>>(
    'SELECT * FROM app_storage_preferences WHERE id = 1'
  );
  if (!row) {
    return {
      setupCompleted: false,
      storageMode: 'internal',
      backupFolderLabel: null,
      backupFolderUri: null,
      lastBackupAt: null,
      lastBackupSize: null,
      lastBackupName: null,
      setupCompletedAt: null,
      backupFolderVerified: false,
      backupFolderPermissionOk: false,
      backupFolderLastCheckedAt: null,
      backupFolderError: null,
      updatedAt: null,
    };
  }
  return {
    setupCompleted: Number(row.setup_completed ?? 0) === 1,
    storageMode:
      row.storage_mode === 'internal_with_backup_folder'
        ? 'internal_with_backup_folder'
        : 'internal',
    backupFolderLabel: row.backup_folder_label ? String(row.backup_folder_label) : null,
    backupFolderUri: row.backup_folder_uri ? String(row.backup_folder_uri) : null,
    lastBackupAt: row.last_backup_at ? String(row.last_backup_at) : null,
    lastBackupSize:
      row.last_backup_size !== null && row.last_backup_size !== undefined
        ? Number(row.last_backup_size)
        : null,
    lastBackupName: row.last_backup_name ? String(row.last_backup_name) : null,
    setupCompletedAt: row.setup_completed_at ? String(row.setup_completed_at) : null,
    backupFolderVerified: Number(row.backup_folder_verified ?? 0) === 1,
    backupFolderPermissionOk: Number(row.backup_folder_permission_ok ?? 0) === 1,
    backupFolderLastCheckedAt: row.backup_folder_last_checked_at
      ? String(row.backup_folder_last_checked_at)
      : null,
    backupFolderError: row.backup_folder_error ? String(row.backup_folder_error) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

/**
 * Persists storage preferences immediately into SQLite and confirms write.
 */
export async function saveStoragePreferences(
  patch: Partial<{
    setupCompleted: boolean;
    storageMode: StorageMode;
    backupFolderLabel: string | null;
    backupFolderUri: string | null;
    lastBackupAt: string | null;
    lastBackupSize: number | null;
    lastBackupName: string | null;
    setupCompletedAt: string | null;
    backupFolderVerified: boolean;
    backupFolderPermissionOk: boolean;
    backupFolderLastCheckedAt: string | null;
    backupFolderError: string | null;
  }>
): Promise<StoragePreferences> {
  await getDatabase();
  await dbTransaction(async (tx) => {
    const existing = await tx.queryOne<Record<string, any>>(
      'SELECT * FROM app_storage_preferences WHERE id = 1'
    );
    const setupCompleted =
      patch.setupCompleted !== undefined
        ? patch.setupCompleted
          ? 1
          : 0
        : Number(existing?.setup_completed ?? 0);
    const storageMode =
      patch.storageMode ??
      (existing?.storage_mode === 'internal_with_backup_folder'
        ? 'internal_with_backup_folder'
        : 'internal');
    const backupFolderLabel =
      patch.backupFolderLabel !== undefined
        ? patch.backupFolderLabel
        : existing?.backup_folder_label ?? null;
    const backupFolderUri =
      patch.backupFolderUri !== undefined
        ? patch.backupFolderUri
        : existing?.backup_folder_uri ?? null;
    const lastBackupAt =
      patch.lastBackupAt !== undefined ? patch.lastBackupAt : existing?.last_backup_at ?? null;
    const lastBackupSize =
      patch.lastBackupSize !== undefined
        ? patch.lastBackupSize
        : existing?.last_backup_size ?? null;
    const lastBackupName =
      patch.lastBackupName !== undefined
        ? patch.lastBackupName
        : existing?.last_backup_name ?? null;
    const setupCompletedAt =
      patch.setupCompletedAt !== undefined
        ? patch.setupCompletedAt
        : existing?.setup_completed_at ??
          (setupCompleted === 1 ? new Date().toISOString() : null);
    const backupFolderVerified =
      patch.backupFolderVerified !== undefined
        ? patch.backupFolderVerified
          ? 1
          : 0
        : Number(existing?.backup_folder_verified ?? 0);
    const backupFolderPermissionOk =
      patch.backupFolderPermissionOk !== undefined
        ? patch.backupFolderPermissionOk
          ? 1
          : 0
        : Number(existing?.backup_folder_permission_ok ?? 0);
    const backupFolderLastCheckedAt =
      patch.backupFolderLastCheckedAt !== undefined
        ? patch.backupFolderLastCheckedAt
        : existing?.backup_folder_last_checked_at ?? null;
    const backupFolderError =
      patch.backupFolderError !== undefined
        ? patch.backupFolderError
        : existing?.backup_folder_error ?? null;

    await tx.run(
      `INSERT OR REPLACE INTO app_storage_preferences (
        id, setup_completed, storage_mode, backup_folder_label, backup_folder_uri,
        last_backup_at, last_backup_size, last_backup_name, setup_completed_at,
        backup_folder_verified, backup_folder_permission_ok,
        backup_folder_last_checked_at, backup_folder_error, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
      [
        setupCompleted,
        storageMode,
        backupFolderLabel,
        backupFolderUri,
        lastBackupAt,
        lastBackupSize,
        lastBackupName,
        setupCompletedAt,
        backupFolderVerified,
        backupFolderPermissionOk,
        backupFolderLastCheckedAt,
        backupFolderError,
      ]
    );
  });

  return getStoragePreferences();
}

/**
 * Verifies database readiness before allowing first-run setup to finish and enter the app.
 */
export async function completeInitialStorageSetup(options: {
  storageMode: StorageMode;
  backupFolderLabel?: string | null;
  backupFolderUri?: string | null;
}): Promise<{ preferences: StoragePreferences; health: CentralStorageHealthReport }> {
  const healthBefore = await runCentralStorageHealthCheck();
  if (!healthBefore.ok) {
    throw new Error(
      healthBefore.statusText ||
        'تعذر تأكيد سلامة قاعدة البيانات قبل إكمال الإعداد الأولي.'
    );
  }

  const nowIso = new Date().toISOString();
  const preferences = await saveStoragePreferences({
    setupCompleted: true,
    storageMode: options.storageMode,
    backupFolderLabel: options.backupFolderLabel ?? null,
    backupFolderUri: options.backupFolderUri ?? null,
    setupCompletedAt: nowIso,
  });

  if (!preferences.setupCompleted) {
    throw new Error('لم يتم تأكيد حفظ إعدادات التخزين داخل قاعدة البيانات.');
  }

  await forcePersistDatabase().catch(() => {});
  return { preferences, health: healthBefore };
}

export interface DiscoveredRestoreCandidate {
  fileName: string;
  folderLabel: string;
  sizeBytes: number;
  mtime: number;
  bytes: Uint8Array;
  inspection: BackupFileInspectionResult;
}

export const WEB_PREVIEW_BACKUP_NOTICE =
  'أنت تعمل حالياً داخل معاينة الويب (sql.js). اختيار مجلد النسخ الاحتياطي عبر Android SAF والنسخ التلقائي الدوري في الخلفية يتطلبان تثبيت تطبيق Android (APK). يمكنك حالياً تجربة التطبيق وتنزيل نسخة يدوية (.db) عبر المتصفح فقط.';

export interface StartupBackupGateEvaluation {
  platformMode: RuntimePlatformMode;
  safGateState: SafGateState;
  requiresSafFolderSelection: boolean;
  permissionWasLost: boolean;
  reason: string | null;
}

export function resolveRuntimePlatformMode(
  isNative: boolean = isCapacitorNativeApp()
): RuntimePlatformMode {
  return isNative ? 'android_native' : 'web_preview';
}

/**
 * Single source of truth for startup backup folder gate decisions across
 * Android Native APK and AI Studio Web Preview (and directly unit-testable).
 */
export function evaluateStartupBackupGate(input: {
  isNative: boolean;
  backupFolderUri: string | null;
  probeAccessible?: boolean;
  probeError?: string | null;
}): StartupBackupGateEvaluation {
  const platformMode = resolveRuntimePlatformMode(input.isNative);

  if (platformMode === 'web_preview') {
    return {
      platformMode,
      safGateState: 'web_preview_unavailable',
      requiresSafFolderSelection: false,
      permissionWasLost: false,
      reason: WEB_PREVIEW_BACKUP_NOTICE,
    };
  }

  const hasContentUri = Boolean(
    input.backupFolderUri && input.backupFolderUri.startsWith('content://')
  );

  if (!hasContentUri) {
    return {
      platformMode,
      safGateState: 'required',
      requiresSafFolderSelection: true,
      permissionWasLost: false,
      reason: 'لم يتم اختيار مجلد دائم للنسخ الاحتياطي بعد.',
    };
  }

  if (input.probeAccessible === true) {
    return {
      platformMode,
      safGateState: 'verified',
      requiresSafFolderSelection: false,
      permissionWasLost: false,
      reason: null,
    };
  }

  return {
    platformMode,
    safGateState: 'required',
    requiresSafFolderSelection: true,
    permissionWasLost: true,
    reason:
      input.probeError || 'تم فقدان صلاحية الوصول إلى مجلد النسخ الاحتياطي.',
  };
}

export interface AutomaticStorageInitResult {
  platformMode: RuntimePlatformMode;
  safGateState: SafGateState;
  permissionWasLost: boolean;
  webPreviewNotice: string | null;
  preferences: StoragePreferences;
  health: CentralStorageHealthReport;
  externalFolder: SharedFolderInitResult | null;
  safAccess: SafAccessCheckResult | null;
  requiresSafFolderSelection: boolean;
  discoveredBackup: DiscoveredRestoreCandidate | null;
  discoveryNote: string | null;
}

/**
 * Storage initialization executed on app startup:
 * 1. Opens and verifies the internal private SQLite database FIRST (fail-closed if unreadable).
 * 2. Explicitly resolves runtime platform (`android_native` vs `web_preview`).
 * 3. On Android Native, verifies the saved SAF `content://` URI (real write/read/delete probe).
 *    If missing or revoked, returns `safGateState = 'required'` so MandatoryBackupFolderGate
 *    blocks Home/DepartmentGate/discoveredBackup without modifying or deleting the main database.
 * 4. On Web Preview (sql.js), NEVER invokes ACTION_OPEN_DOCUMENT_TREE and NEVER overwrites
 *    Android `app_storage_preferences` columns inside SQLite.
 * 5. On fresh Android installs with no existing user data, performs a read-only scan for any
 *    valid prior backup inside "Documents/الإدارة" (or legacy Al-Edara folder).
 */
export async function initializeAutomaticStorage(): Promise<AutomaticStorageInitResult> {
  await getDatabase();
  const health = await runCentralStorageHealthCheck();
  if (!health.ok) {
    throw new Error(
      health.statusText || 'تعذر التحقق من سلامة قاعدة البيانات المحلية أثناء التهيئة التلقائية.'
    );
  }

  const existingPrefs = await getStoragePreferences();
  const platformMode = resolveRuntimePlatformMode(isCapacitorNativeApp());
  let externalFolder: SharedFolderInitResult | null = null;
  let safAccess: SafAccessCheckResult | null = null;
  let preferences: StoragePreferences = existingPrefs;
  let gateEval: StartupBackupGateEvaluation;
  let webPreviewNotice: string | null = null;

  if (platformMode === 'android_native') {
    const savedSafUri = existingPrefs.backupFolderUri;
    const isContentTreeUri = Boolean(savedSafUri && savedSafUri.startsWith('content://'));

    if (isContentTreeUri && savedSafUri) {
      safAccess = await checkSafBackupFolderAccess(savedSafUri).catch(
        (err: any): SafAccessCheckResult => ({
          supported: true,
          accessible: false,
          writable: false,
          readable: false,
          hasPersistedPermission: false,
          uri: savedSafUri,
          label: existingPrefs.backupFolderLabel || null,
          error:
            err?.message || 'تعذر التحقق من صلاحية الوصول إلى مجلد النسخ الاحتياطي.',
        })
      );
      gateEval = evaluateStartupBackupGate({
        isNative: true,
        backupFolderUri: savedSafUri,
        probeAccessible: safAccess.accessible,
        probeError: safAccess.error,
      });

      const nowIso = new Date().toISOString();
      preferences = await saveStoragePreferences({
        setupCompleted: !gateEval.requiresSafFolderSelection,
        storageMode: gateEval.requiresSafFolderSelection
          ? 'internal'
          : 'internal_with_backup_folder',
        backupFolderLabel: safAccess.label || existingPrefs.backupFolderLabel,
        backupFolderUri: savedSafUri,
        backupFolderVerified: !gateEval.requiresSafFolderSelection,
        backupFolderPermissionOk: !gateEval.requiresSafFolderSelection,
        backupFolderLastCheckedAt: nowIso,
        backupFolderError: gateEval.requiresSafFolderSelection ? gateEval.reason : null,
        setupCompletedAt: !gateEval.requiresSafFolderSelection
          ? existingPrefs.setupCompletedAt || nowIso
          : existingPrefs.setupCompletedAt,
      });
    } else {
      gateEval = evaluateStartupBackupGate({
        isNative: true,
        backupFolderUri: null,
        probeAccessible: false,
      });
      preferences = await saveStoragePreferences({
        setupCompleted: false,
        storageMode: 'internal',
        backupFolderVerified: false,
        backupFolderPermissionOk: false,
        backupFolderLastCheckedAt: new Date().toISOString(),
        backupFolderError: gateEval.reason,
      });
    }
  } else {
    // Web Preview (sql.js): do NOT call SAF and do NOT overwrite Android SQLite preferences.
    gateEval = evaluateStartupBackupGate({
      isNative: false,
      backupFolderUri: existingPrefs.backupFolderUri,
    });
    webPreviewNotice = WEB_PREVIEW_BACKUP_NOTICE;
    preferences = existingPrefs;
  }

  // Only scan for reinstall backups on Android when current DB has no real user records yet
  let discoveredBackup: DiscoveredRestoreCandidate | null = null;
  let discoveryNote: string | null = null;
  if (platformMode === 'android_native' && !health.existingUserDataDetected) {
    const scan = await discoverExternalBackupsNatively().catch(() => ({
      accessible: false,
      candidates: [],
      note: 'تعذر فحص مجلد النسخ الاحتياطية تلقائياً في هذه اللحظة.',
    }));
    discoveryNote = scan.note;

    for (const candidate of scan.candidates) {
      try {
        const inspection = await inspectBackupFileBeforeRestore(candidate.bytes);
        if (inspection.valid && inspection.totalRecords > 0) {
          discoveredBackup = {
            fileName: candidate.fileName,
            folderLabel: candidate.folderLabel,
            sizeBytes: candidate.sizeBytes,
            mtime: candidate.mtime,
            bytes: candidate.bytes,
            inspection,
          };
          break;
        }
      } catch {
        // Skip corrupt, foreign, or future-schema files without deleting them
      }
    }
  }

  return {
    platformMode: gateEval.platformMode,
    safGateState: gateEval.safGateState,
    permissionWasLost: gateEval.permissionWasLost,
    webPreviewNotice,
    preferences,
    health,
    externalFolder,
    safAccess,
    requiresSafFolderSelection: gateEval.requiresSafFolderSelection,
    discoveredBackup,
    discoveryNote,
  };
}

/**
 * Checks whether the native shared external "Documents/الإدارة" folder is currently writable.
 */
export async function refreshSharedBackupFolderStatus(): Promise<SharedFolderInitResult> {
  if (!isCapacitorNativeApp()) {
    return {
      available: false,
      isExternal: false,
      folderName: NATIVE_SHARED_FOLDER_NAME,
      pathLabel: 'مجلد التنزيلات / المجلد المختار في المتصفح',
      uri: null,
      reason: null,
    };
  }
  const result = await ensureNativeSharedBackupFolder();
  await saveStoragePreferences({
    storageMode: result.available ? 'internal_with_backup_folder' : 'internal',
    backupFolderLabel: result.available
      ? result.pathLabel
      : 'غير متاح حالياً (التخزين الداخلي فقط)',
    backupFolderUri: result.uri,
  }).catch(() => {});
  return result;
}

function mapBackupHistoryRow(row: Record<string, any>): BackupHistoryEntry {
  const rawType = String(row.backup_type || 'manual').toLowerCase();
  const backupType: BackupRunType =
    rawType === 'automatic' || rawType === 'scheduled' ? 'automatic' : 'manual';
  return {
    id: Number(row.id),
    backupName: String(row.backup_name || ''),
    fileSize: Number(row.file_size || 0),
    recordCount: Number(row.record_count || 0),
    createdAt: String(row.created_at || ''),
    status: String(row.status || ''),
    backupType,
    frequency: row.frequency ? String(row.frequency) : null,
    fileName: row.file_name ? String(row.file_name) : null,
    checksum: row.checksum ? String(row.checksum) : null,
    schemaVersion:
      row.schema_version !== null && row.schema_version !== undefined
        ? Number(row.schema_version)
        : null,
    backupStatus: row.backup_status ? String(row.backup_status) : null,
    verificationStatus: row.verification_status ? String(row.verification_status) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    storageDestination: row.storage_destination ? String(row.storage_destination) : null,
    startedAt: row.started_at ? String(row.started_at) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    expectedRecordCount:
      row.expected_record_count !== null && row.expected_record_count !== undefined
        ? Number(row.expected_record_count)
        : null,
  };
}

/**
 * Reads the latest successful backup entry from backup_history.
 */
export async function getLastSuccessfulBackupRecord(): Promise<BackupHistoryEntry | null> {
  await getDatabase();
  const row = await dbQueryOne<Record<string, any>>(
    `SELECT id, backup_name, file_size, record_count, created_at, status,
            backup_type, frequency, file_name, checksum, schema_version,
            backup_status, verification_status, error_message, storage_destination,
            started_at, completed_at, expected_record_count
     FROM backup_history
     WHERE backup_status = 'success'
        OR status LIKE '%مكتمل%'
        OR status LIKE '%نجاح%'
     ORDER BY id DESC
     LIMIT 1`
  );
  return row ? mapBackupHistoryRow(row) : null;
}

/**
 * Reads the most recent backup attempt entry (success, failed, or skipped).
 */
export async function getLatestBackupAttemptRecord(): Promise<BackupHistoryEntry | null> {
  await getDatabase();
  const row = await dbQueryOne<Record<string, any>>(
    `SELECT id, backup_name, file_size, record_count, created_at, status,
            backup_type, frequency, file_name, checksum, schema_version,
            backup_status, verification_status, error_message, storage_destination,
            started_at, completed_at, expected_record_count
     FROM backup_history
     ORDER BY id DESC
     LIMIT 1`
  );
  return row ? mapBackupHistoryRow(row) : null;
}

/**
 * Permanently logs a manual or automatic backup attempt (success or failure)
 * into SQLite `backup_history` and updates `app_storage_preferences` and
 * `backup_schedule_settings` honestly based on the actual outcome.
 * Never updates `last_backup_at` on failure.
 */
export async function recordBackupExecutionLog(input: BackupExecutionLogInput): Promise<void> {
  await getDatabase();
  const nowIso = input.completedAt || new Date().toISOString();
  const startedAtIso = input.startedAt || nowIso;
  const normalizedType =
    input.backupType === 'scheduled' ? 'automatic' : input.backupType;
  const defaultStatusLabel =
    input.backupStatus === 'success'
      ? input.storageDestination === 'internal_fallback'
        ? 'تم داخل التطبيق فقط (تعذر المجلد الخارجي)'
        : normalizedType === 'automatic'
        ? 'مكتمل تلقائياً بنجاح'
        : 'مكتمل بنجاح (نسخة كاملة .db)'
      : input.backupStatus === 'skipped'
      ? 'تم التخطي'
      : 'فشل النسخ الاحتياطي';

  const statusText = input.statusLabel || defaultStatusLabel;

  await dbTransaction(async (tx) => {
    await tx.run(
      `INSERT INTO backup_history (
        backup_name, file_size, record_count, created_at, status,
        backup_type, frequency, file_name, checksum, schema_version,
        backup_status, verification_status, error_message, storage_destination,
        started_at, completed_at, expected_record_count
      ) VALUES (?, ?, ?, datetime('now', 'localtime'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.fileName,
        Math.max(0, Number(input.fileSize || 0)),
        Math.max(0, Number(input.recordCount || 0)),
        statusText,
        normalizedType,
        input.frequency ?? null,
        input.fileName,
        input.checksum ?? null,
        input.schemaVersion ?? CURRENT_SCHEMA_VERSION,
        input.backupStatus,
        input.verificationStatus,
        input.errorMessage ?? null,
        input.storageDestination,
        startedAtIso,
        nowIso,
        input.expectedRecordCount !== undefined && input.expectedRecordCount !== null
          ? Math.max(0, Number(input.expectedRecordCount))
          : null,
      ]
    );

    if (input.backupStatus === 'success') {
      const existingPrefs = await tx.queryOne<Record<string, any>>(
        'SELECT * FROM app_storage_preferences WHERE id = 1'
      );
      await tx.run(
        `INSERT OR REPLACE INTO app_storage_preferences (
          id, setup_completed, storage_mode, backup_folder_label, backup_folder_uri,
          last_backup_at, last_backup_size, last_backup_name, setup_completed_at,
          backup_folder_verified, backup_folder_permission_ok,
          backup_folder_last_checked_at, backup_folder_error, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
        [
          Number(existingPrefs?.setup_completed ?? 0),
          String(existingPrefs?.storage_mode || 'internal'),
          existingPrefs?.backup_folder_label ?? null,
          existingPrefs?.backup_folder_uri ?? null,
          nowIso,
          Math.max(0, Number(input.fileSize || 0)),
          input.fileName,
          existingPrefs?.setup_completed_at ?? null,
          Number(existingPrefs?.backup_folder_verified ?? 0),
          Number(existingPrefs?.backup_folder_permission_ok ?? 0),
          existingPrefs?.backup_folder_last_checked_at ?? null,
          existingPrefs?.backup_folder_error ?? null,
        ]
      );
    }

    const existingSched = await tx.queryOne<Record<string, any>>(
      'SELECT * FROM backup_schedule_settings WHERE id = 1'
    );
    const freqRaw = String(existingSched?.frequency ?? input.frequency ?? 'disabled');
    const freq: BackupFrequency =
      freqRaw === 'daily' || freqRaw === 'weekly' || freqRaw === 'monthly' || freqRaw === 'yearly'
        ? freqRaw
        : 'disabled';
    const enabled = Number(existingSched?.enabled ?? 0) === 1 && freq !== 'disabled';
    const nextAt =
      input.backupStatus === 'success' && enabled
        ? calculateNextBackupAt(freq, new Date(nowIso))
        : existingSched?.next_backup_at ?? null;

    await tx.run(
      `INSERT OR REPLACE INTO backup_schedule_settings (
        id, enabled, frequency, last_backup_at, next_backup_at,
        last_backup_status, last_backup_error, backup_schema_version, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
      [
        enabled ? 1 : 0,
        enabled ? freq : 'disabled',
        input.backupStatus === 'success' ? nowIso : existingSched?.last_backup_at ?? null,
        nextAt,
        input.backupStatus,
        input.backupStatus === 'success' ? null : input.errorMessage ?? 'فشلت عملية النسخ الاحتياطي',
        input.backupStatus === 'success'
          ? input.schemaVersion ?? CURRENT_SCHEMA_VERSION
          : existingSched?.backup_schema_version ?? null,
      ]
    );
  });
}

/**
 * Counts rows across all 25 core + HR/Payroll tables directly from SQLite.
 */
export async function readAllTableRecordCounts(): Promise<{
  counts: Record<string, number>;
  totalRecords: number;
}> {
  await getDatabase();
  const existingRows = await dbQuery<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  const existingSet = new Set(existingRows.map((r) => String(r.name)));

  const counts: Record<string, number> = {};
  let totalRecords = 0;

  for (const table of ALL_BACKUP_TABLES) {
    if (!existingSet.has(table)) {
      counts[table] = 0;
      continue;
    }
    const row = await dbQueryOne<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "${table}"`);
    const cnt = Number(row?.cnt ?? 0) || 0;
    counts[table] = cnt;
    totalRecords += cnt;
  }

  return { counts, totalRecords };
}

/**
 * Performs a real, comprehensive health & integrity check on the active SQLite database.
 */
export async function runCentralStorageHealthCheck(): Promise<CentralStorageHealthReport> {
  const isNative = isCapacitorNativeApp();
  const [integrity, { counts, totalRecords }, lastBackup, nativeInfo] = await Promise.all([
    getDatabaseIntegrityStatus(),
    readAllTableRecordCounts(),
    getLastSuccessfulBackupRecord().catch(() => null),
    isNative ? getNativeStorageStatusInfo().catch(() => null) : Promise.resolve(null),
  ]);

  const existingUserDataDetected =
    (counts.students ?? 0) > 0 ||
    (counts.educational_groups ?? 0) > 0 ||
    (counts.educational_centers ?? 0) > 0 ||
    (counts.staff_employees ?? 0) > 0 ||
    (counts.attendance_records ?? 0) > 0 ||
    (counts.payments ?? 0) > 0 ||
    (counts.exams ?? 0) > 0;

  const sizeBytes =
    integrity.sizeBytes > 0
      ? integrity.sizeBytes
      : nativeInfo?.sizeBytes && nativeInfo.sizeBytes > 0
      ? nativeInfo.sizeBytes
      : null;

  return {
    ok: integrity.ok,
    statusText: integrity.statusText,
    adapterType: isNative ? 'native_android_sqlite' : 'web_sqljs',
    adapterLabel: isNative
      ? 'Native SQLite (Capacitor Android — مساحة التطبيق الخاصة)'
      : 'SQLite محلي (sql.js مع IndexedDB و OPFS)',
    storageLocationLabel: isNative
      ? nativeInfo?.filePath || 'databases/al_edara_mainSQLite.db (WAL)'
      : 'مساحة التطبيق المحلية في المتصفح (IndexedDB + OPFS)',
    integrityOk: integrity.ok && integrity.foreignKeyViolations === 0 && integrity.missingTables.length === 0,
    foreignKeysEnabled: integrity.foreignKeysEnabled,
    foreignKeyViolations: integrity.foreignKeyViolations,
    journalMode: integrity.journalMode,
    schemaVersion: integrity.schemaVersion,
    expectedSchemaVersion: integrity.expectedSchemaVersion,
    missingTables: integrity.missingTables,
    sizeBytes,
    totalRecords,
    counts,
    lastBackup,
    existingUserDataDetected,
    checkedAtIso: new Date().toISOString(),
  };
}

/**
 * Creates a single, complete, verified SQLite backup file (`Al-Edara-Full-Backup.db`)
 * containing ALL core tables, HR/Payroll tables, audit logs, settings, and migrations.
 * Flushes pending writes and checkpoints WAL before snapshot export, then verifies
 * header, integrity, tables, and records before logging to backup_history.
 */
export async function createVerifiedFullDatabaseBackup(
  customFileName: string = FULL_BACKUP_FILE_NAME,
  options?: {
    backupType?: BackupRunType;
    frequency?: BackupFrequency | null;
    deferHistoryLog?: boolean;
  }
): Promise<VerifiedFullBackupResult> {
  const backupType = options?.backupType ?? 'manual';
  const frequency = options?.frequency ?? null;
  const deferHistoryLog = Boolean(options?.deferHistoryLog);

  return runWithBackupLock(async () => {
    const startedAtIso = new Date().toISOString();
    await getDatabase();
    // Ensure WAL is checkpointed and any in-flight writes are flushed before snapshot
    await forcePersistDatabase();

    // Capture baseline source row counts before exporting snapshot
    const sourceSnapshot = await readAllTableRecordCounts();
    const expectedRecordCount = sourceSnapshot.totalRecords;

    const bytes = await exportSqliteBinary();
    const rawBytesLength = bytes?.length || 0;
    if (!isValidSqliteHeader(bytes)) {
      const errMsg = 'فشل إنشاء النسخة الاحتياطية: الملف الناتج ليس قاعدة بيانات SQLite صالحة.';
      if (!deferHistoryLog) {
        await recordBackupExecutionLog({
          backupType,
          frequency,
          fileName: customFileName,
          fileSize: rawBytesLength,
          recordCount: 0,
          expectedRecordCount,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          backupStatus: 'failed',
          verificationStatus: 'failed',
          storageDestination: 'none',
          errorMessage: errMsg,
          startedAt: startedAtIso,
        }).catch(() => {});
      }
      throw new Error(errMsg);
    }

    let verifiedTablesCount = 0;
    let totalRecords = 0;
    let schemaVersion = CURRENT_SCHEMA_VERSION;
    let integrityVerified = false;

    try {
      if (!isCapacitorNativeApp()) {
        // Deep independent read-back verification in a fresh isolated sql.js instance
        const SQL = await getSqlEngine();
        const checkDb = new SQL.Database(bytes);
        try {
          const integ = checkDb.exec('PRAGMA integrity_check;');
          const integVal = integ.length > 0 ? String(integ[0].values[0][0] ?? '') : '';
          if (integVal.toLowerCase() !== 'ok') {
            throw new Error(`فشل فحص سلامة ملف النسخة الاحتياطية (${integVal || 'خطأ'}).`);
          }
          const fk = checkDb.exec('PRAGMA foreign_key_check;');
          if (fk.length > 0 && fk[0].values.length > 0) {
            throw new Error('تم رصد تعارض في العلاقات بين الجداول داخل ملف النسخة الاحتياطية.');
          }
          const tablesRes = checkDb.exec(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
          );
          const tableSet = new Set(
            tablesRes.length > 0 ? tablesRes[0].values.map((v) => String(v[0])) : []
          );
          for (const reqTbl of ALL_BACKUP_TABLES) {
            if (!tableSet.has(reqTbl)) {
              throw new Error(`ملف النسخة الاحتياطية يفتقد الجدول "${reqTbl}".`);
            }
          }
          verifiedTablesCount = ALL_BACKUP_TABLES.length;
          for (const tbl of ALL_BACKUP_TABLES) {
            const cntRes = checkDb.exec(`SELECT COUNT(*) FROM "${tbl}";`);
            const actualCount = cntRes.length > 0 ? Number(cntRes[0].values[0][0]) || 0 : 0;
            const sourceCount = sourceSnapshot.counts[tbl] ?? 0;
            if (actualCount < sourceCount) {
              throw new Error(
                `عدم تطابق عدد سجلات الجدول "${tbl}" في النسخة الاحتياطية (${actualCount} < ${sourceCount}).`
              );
            }
            totalRecords += actualCount;
          }
          if (tableSet.has('schema_migrations')) {
            const sv = checkDb.exec('SELECT MAX(version) FROM schema_migrations;');
            schemaVersion =
              sv.length > 0
                ? Number(sv[0].values[0][0] ?? CURRENT_SCHEMA_VERSION)
                : CURRENT_SCHEMA_VERSION;
          }
          integrityVerified = true;
        } finally {
          checkDb.close();
        }
      } else {
        // Native Android: verify the actual exported .db snapshot file in isolated staging
        // (header + integrity_check + foreign_key_check + schema_migrations + all 25 tables + row counts)
        const stagedCheck = await verifyNativeBackupBytes(bytes, ALL_BACKUP_TABLES);
        const missingFromExport = ALL_BACKUP_TABLES.filter(
          (t) => stagedCheck.tableCounts[t] === undefined
        );
        if (missingFromExport.length > 0) {
          throw new Error(`ملف النسخة الاحتياطية يفتقد جداول مطلوبة: ${missingFromExport.join(', ')}`);
        }
        for (const tbl of ALL_BACKUP_TABLES) {
          const actualCount = stagedCheck.tableCounts[tbl] ?? 0;
          const sourceCount = sourceSnapshot.counts[tbl] ?? 0;
          if (actualCount < sourceCount) {
            throw new Error(
              `عدم تطابق عدد سجلات الجدول "${tbl}" في النسخة الاحتياطية (${actualCount} < ${sourceCount}).`
            );
          }
        }
        verifiedTablesCount = stagedCheck.verifiedTablesCount;
        totalRecords = stagedCheck.totalRecords;
        schemaVersion = stagedCheck.schemaVersion || CURRENT_SCHEMA_VERSION;
        integrityVerified = true;
      }
    } catch (verifyErr: any) {
      if (!deferHistoryLog) {
        await recordBackupExecutionLog({
          backupType,
          frequency,
          fileName: customFileName,
          fileSize: bytes.length,
          recordCount: 0,
          expectedRecordCount,
          checksum: computeChecksum(bytes),
          schemaVersion,
          backupStatus: 'failed',
          verificationStatus: 'failed',
          storageDestination: 'none',
          errorMessage: verifyErr?.message || 'فشل التحقق من سلامة النسخة الاحتياطية.',
          startedAt: startedAtIso,
        }).catch(() => {});
      }
      throw verifyErr;
    }

    const createdAtIso = new Date().toISOString();
    const checksum = computeChecksum(bytes);

    if (!deferHistoryLog) {
      await recordBackupExecutionLog({
        backupType,
        frequency,
        fileName: customFileName,
        fileSize: bytes.length,
        recordCount: totalRecords,
        expectedRecordCount,
        checksum,
        schemaVersion,
        backupStatus: 'success',
        verificationStatus: 'verified',
        storageDestination: isCapacitorNativeApp() ? 'saf_folder' : 'browser_download',
        startedAt: startedAtIso,
        completedAt: createdAtIso,
      });
    }

    return {
      bytes,
      fileName: customFileName,
      sizeBytes: bytes.length,
      totalRecords,
      expectedRecordCount,
      verifiedTablesCount,
      schemaVersion,
      startedAtIso,
      createdAtIso,
      checksum,
      integrityVerified,
    };
  });
}

/**
 * Looks up a trusted saved checksum from `backup_history` strictly matching
 * filename and byte size of the latest verified successful backup entry.
 */
export async function lookupTrustedBackupChecksum(
  fileName: string,
  fileSize?: number | null
): Promise<string | null> {
  try {
    await getDatabase();
    if (fileSize && fileSize > 0) {
      const exactRow = await dbQueryOne<{ checksum?: string | null }>(
        `SELECT checksum FROM backup_history
         WHERE file_name = ? AND file_size = ? AND backup_status = 'success'
           AND verification_status = 'verified' AND checksum IS NOT NULL AND length(trim(checksum)) > 0
         ORDER BY id DESC LIMIT 1`,
        [fileName, fileSize]
      );
      if (exactRow?.checksum) return String(exactRow.checksum);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Inspects and validates a candidate backup file WITHOUT touching the live database.
 * Rejects corrupt, non-SQLite, foreign, missing-table (e.g. missing `payments`),
 * missing-column, FK-violating, checksum-mismatched, or unsupported future-schema files.
 */
export async function inspectBackupFileBeforeRestore(
  fileContent: Uint8Array | string,
  providedPassword?: string,
  options?: { expectedChecksum?: string | null }
): Promise<BackupFileInspectionResult> {
  const warnings: string[] = [];

  if (typeof fileContent === 'string') {
    let payload: any;
    try {
      payload = JSON.parse(fileContent);
    } catch {
      throw new Error('ملف JSON المختار تالف أو غير صالح.');
    }
    if (!payload?.app || !String(payload.app).includes('Al-Edara')) {
      throw new Error('هذا الملف ليس نسخة احتياطية خاصة بتطبيق Al-Edara (الإدارة).');
    }
    if (payload.hasPassword) {
      const expectedHash = btoa((providedPassword || '') + '_al_edara_salt');
      if (payload.passwordHash !== expectedHash) {
        throw new Error('كلمة مرور فك تشفير النسخة الاحتياطية غير صحيحة.');
      }
    }
    const schemaVersion =
      typeof payload.schemaVersion === 'number' && Number.isFinite(payload.schemaVersion)
        ? payload.schemaVersion
        : null;
    if (schemaVersion !== null && schemaVersion > CURRENT_SCHEMA_VERSION) {
      throw new Error(
        `هذا الملف من إصدار أحدث للتطبيق (الإصدار ${schemaVersion}). يرجى تحديث التطبيق أولاً.`
      );
    }

    // If JSON contains embedded sqliteBase64, validate it strictly too
    if (payload.sqliteBase64) {
      const binaryStr = atob(payload.sqliteBase64);
      const embeddedBytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        embeddedBytes[i] = binaryStr.charCodeAt(i);
      }
      const embeddedCheck = await inspectBackupFileBeforeRestore(embeddedBytes, providedPassword, options);
      return {
        ...embeddedCheck,
        format: 'json',
        requiresPassword: Boolean(payload.hasPassword),
      };
    }

    const tablesObj = payload.tables && typeof payload.tables === 'object' ? payload.tables : {};
    const tableCounts: Record<string, number> = {};
    let totalRecords = 0;
    for (const tbl of ALL_BACKUP_TABLES) {
      const cnt = Array.isArray(tablesObj[tbl]) ? tablesObj[tbl].length : 0;
      tableCounts[tbl] = cnt;
      totalRecords += cnt;
    }
    const isLegacyPreV3 = isLegacyPreV3JsonTables(tablesObj, schemaVersion);
    if (isLegacyPreV3) {
      warnings.push(
        'هذه نسخة قديمة لا تحتوي على جداول الموظفين والرواتب — سيتم الحفاظ على بيانات الموظفين الحالية تلقائياً.'
      );
    }
    const isOlderBackup = schemaVersion !== null && schemaVersion < CURRENT_SCHEMA_VERSION;
    if (isOlderBackup) {
      warnings.push(
        `تحذير: هذه نسخة أقدم (v${schemaVersion}) وقد تستبدل بيانات أحدث مسجّلة حالياً في التطبيق.`
      );
    }
    return {
      valid: true,
      format: 'json',
      schemaVersion,
      isLegacyPreV3,
      isOlderBackup,
      requiresPassword: Boolean(payload.hasPassword),
      totalRecords: totalRecords || Number(payload.recordCount || 0),
      tableCounts,
      studentCount: tableCounts.students ?? 0,
      centerCount: tableCounts.educational_centers ?? 0,
      groupCount: tableCounts.educational_groups ?? 0,
      attendanceCount: tableCounts.attendance_records ?? 0,
      paymentCount: tableCounts.payments ?? 0,
      examCount: tableCounts.exams ?? 0,
      departmentCount: tableCounts.departments ?? 0,
      employeeCount: tableCounts.staff_employees ?? 0,
      payrollCount: tableCounts.employee_payroll_records ?? 0,
      leaveCount: tableCounts.hr_leave_records ?? 0,
      checksumStatus: 'unavailable',
      trustNote: BACKUP_TRUST_DISTINCTION_NOTE,
      warnings,
      summaryText: `نسخة أرشيف JSON صالحة (المخطط v${schemaVersion ?? 'قديم'}) تحتوي على ${totalRecords} سجل.`,
    };
  }

  // Binary SQLite validation
  if (!isValidSqliteMagicHeader(fileContent)) {
    throw new Error('الملف المحدد ليس ملف قاعدة بيانات SQLite صالح (ترويسة SQLite format 3 غير موجودة).');
  }
  const checksumCheck = verifyBackupChecksum(fileContent, options?.expectedChecksum);

  if (isCapacitorNativeApp()) {
    const staged = await verifyNativeBackupBytes(
      fileContent,
      ALL_BACKUP_TABLES,
      options?.expectedChecksum
    );
    warnings.push(...staged.warnings);
    const isOlderBackup = staged.schemaVersion > 0 && staged.schemaVersion < CURRENT_SCHEMA_VERSION;
    if (staged.isLegacyPreV3) {
      warnings.push(
        'هذه نسخة قديمة من قبل إضافة جداول الموظفين والرواتب — سيتم ترحيلها تلقائياً والحفاظ على بيانات الموظفين الحالية.'
      );
    }
    return {
      valid: true,
      format: 'sqlite',
      schemaVersion: staged.schemaVersion || null,
      isLegacyPreV3: staged.isLegacyPreV3,
      isOlderBackup,
      requiresPassword: false,
      totalRecords: staged.totalRecords,
      tableCounts: staged.tableCounts,
      studentCount: staged.tableCounts.students ?? 0,
      centerCount: staged.tableCounts.educational_centers ?? 0,
      groupCount: staged.tableCounts.educational_groups ?? 0,
      attendanceCount: staged.tableCounts.attendance_records ?? 0,
      paymentCount: staged.tableCounts.payments ?? 0,
      examCount: staged.tableCounts.exams ?? 0,
      departmentCount: staged.tableCounts.departments ?? 0,
      employeeCount: staged.tableCounts.staff_employees ?? 0,
      payrollCount: staged.tableCounts.employee_payroll_records ?? 0,
      leaveCount: staged.tableCounts.hr_leave_records ?? 0,
      checksum: staged.checksum,
      checksumStatus: staged.checksumStatus,
      trustNote: BACKUP_TRUST_DISTINCTION_NOTE,
      warnings,
      summaryText: `نسخة SQLite صالحة ومفحوصة في بيئة معزولة (المخطط v${staged.schemaVersion || 'قديم'}) تحتوي على ${staged.totalRecords} سجل عبر جميع الأقسام.`,
    };
  }

  const SQL = await getSqlEngine();
  const inspectDb = new SQL.Database(fileContent);
  try {
    const integ = inspectDb.exec('PRAGMA integrity_check;');
    const integVal = integ.length > 0 ? String(integ[0].values[0][0] ?? '') : '';
    if (integVal.toLowerCase() !== 'ok') {
      throw new Error(`الملف المختار تالف وفشل فحص سلامة SQLite (${integVal || 'غير معروف'}).`);
    }

    const fkRes = inspectDb.exec('PRAGMA foreign_key_check;');
    if (fkRes.length > 0 && fkRes[0].values.length > 0) {
      const badTbl = String(fkRes[0].values[0][0] ?? 'unknown');
      throw new Error(
        `تم اكتشاف تعارض في العلاقات المرجعية (foreign_key_check) داخل الجدول "${badTbl}"؛ تم رفض النسخة.`
      );
    }

    const executor = {
      query: async <T = Record<string, any>>(sql: string): Promise<T[]> => {
        const res = inspectDb.exec(sql);
        if (!res.length) return [];
        const cols = res[0].columns;
        return res[0].values.map((vals) => {
          const row: Record<string, any> = {};
          cols.forEach((c, i) => {
            row[c] = vals[i];
          });
          return row as T;
        });
      },
    };
    const schemaReport = await validateOpenDatabaseSchema(executor, 'فحص ملف النسخة الاحتياطية');
    warnings.push(...schemaReport.warnings);
    if (checksumCheck.warning) {
      warnings.push(checksumCheck.warning);
    }

    const tableCounts: Record<string, number> = {};
    let totalRecords = 0;
    for (const tbl of ALL_BACKUP_TABLES) {
      if (!schemaReport.tableSet.has(tbl)) {
        tableCounts[tbl] = 0;
        continue;
      }
      const cr = inspectDb.exec(`SELECT COUNT(*) FROM "${tbl}";`);
      const cnt = cr.length > 0 ? Number(cr[0].values[0][0]) || 0 : 0;
      tableCounts[tbl] = cnt;
      totalRecords += cnt;
    }

    const isOlderBackup =
      schemaReport.schemaVersion > 0 && schemaReport.schemaVersion < CURRENT_SCHEMA_VERSION;
    if (schemaReport.isLegacyPreV3) {
      warnings.push(
        'هذه نسخة قديمة من قبل إضافة جداول الموظفين والرواتب — سيتم ترحيلها تلقائياً والحفاظ على بيانات الموظفين الحالية.'
      );
    }

    return {
      valid: true,
      format: 'sqlite',
      schemaVersion: schemaReport.schemaVersion || null,
      isLegacyPreV3: schemaReport.isLegacyPreV3,
      isOlderBackup,
      requiresPassword: false,
      totalRecords,
      tableCounts,
      studentCount: tableCounts.students ?? 0,
      centerCount: tableCounts.educational_centers ?? 0,
      groupCount: tableCounts.educational_groups ?? 0,
      attendanceCount: tableCounts.attendance_records ?? 0,
      paymentCount: tableCounts.payments ?? 0,
      examCount: tableCounts.exams ?? 0,
      departmentCount: tableCounts.departments ?? 0,
      employeeCount: tableCounts.staff_employees ?? 0,
      payrollCount: tableCounts.employee_payroll_records ?? 0,
      leaveCount: tableCounts.hr_leave_records ?? 0,
      checksum: checksumCheck.checksum,
      checksumStatus: checksumCheck.checksumStatus,
      trustNote: BACKUP_TRUST_DISTINCTION_NOTE,
      warnings,
      summaryText: `نسخة SQLite صالحة ومطابقة لنظام Al-Edara (المخطط v${schemaReport.schemaVersion || 'قديم'}) تحتوي على ${totalRecords} سجل عبر جميع الأقسام.`,
    };
  } finally {
    inspectDb.close();
  }
}

/**
 * Lists backup files in the user-selected Android SAF folder without reading file contents.
 */
export async function listSafFolderBackups(folderUri?: string | null): Promise<SafListBackupsResult> {
  if (!isCapacitorNativeApp()) {
    return {
      success: false,
      files: [],
      error: 'استعراض النسخ داخل مجلد SAF متاح داخل تطبيق Android فقط.',
    };
  }
  const result = await listNativeSafBackups(folderUri);
  if (!result.success && result.permissionLost) {
    await saveStoragePreferences({
      backupFolderPermissionOk: false,
      backupFolderLastCheckedAt: new Date().toISOString(),
      backupFolderError:
        result.error || 'تم فقدان صلاحية القراءة من مجلد النسخ الاحتياطي (SAF).',
    }).catch(() => {});
  }
  return result;
}

/**
 * Streams a selected SAF backup file directly into app-private staging and validates it
 * with `BackupSchemaValidator` — zero JS RAM loading and zero Base64 bridging.
 */
export async function inspectSafFolderBackup(params: {
  folderUri: string;
  documentUri: string;
  fileName: string;
  sizeBytes?: number | null;
  expectedChecksum?: string | null;
}): Promise<BackupFileInspectionResult> {
  if (!isCapacitorNativeApp()) {
    throw new Error('استعادة النسخة من مجلد SAF متاحة داخل تطبيق Android فقط.');
  }

  const trustedChecksum =
    params.expectedChecksum !== undefined
      ? params.expectedChecksum
      : await lookupTrustedBackupChecksum(params.fileName, params.sizeBytes);

  const stageRes = await stageAndInspectNativeSafBackup({
    uri: params.folderUri,
    documentUri: params.documentUri,
    expectedChecksum: trustedChecksum,
  });

  if (!stageRes.valid || !stageRes.stagedRelativePath) {
    if (stageRes.permissionLost) {
      await saveStoragePreferences({
        backupFolderPermissionOk: false,
        backupFolderLastCheckedAt: new Date().toISOString(),
        backupFolderError:
          stageRes.error || 'تم فقدان صلاحية الوصول إلى مجلد النسخ الاحتياطي (SAF).',
      }).catch(() => {});
    }
    throw new Error(stageRes.error || 'فشل قراءة أو فحص النسخة الاحتياطية من مجلد SAF.');
  }

  const counts = stageRes.tableCounts ?? {};
  const warnings = [...(stageRes.warnings ?? [])];
  const schemaVer = stageRes.schemaVersion ?? null;
  const isOlderBackup = schemaVer !== null && schemaVer > 0 && schemaVer < CURRENT_SCHEMA_VERSION;
  if (isOlderBackup) {
    warnings.push(
      `تحذير: هذه نسخة من إصدار أقدم (v${schemaVer}) وقد تستبدل بيانات أحدث مسجّلة حالياً.`
    );
  }
  if (stageRes.isLegacyPreV3) {
    warnings.push(
      'هذه نسخة قديمة من قبل إضافة جداول الموظفين والرواتب — سيتم ترحيلها تلقائياً والحفاظ على بيانات الموظفين الحالية.'
    );
  }

  return {
    valid: true,
    format: 'sqlite',
    schemaVersion: schemaVer,
    isLegacyPreV3: Boolean(stageRes.isLegacyPreV3),
    isOlderBackup,
    requiresPassword: false,
    totalRecords: stageRes.totalRecords ?? 0,
    tableCounts: counts,
    studentCount: counts.students ?? 0,
    centerCount: counts.educational_centers ?? 0,
    groupCount: counts.educational_groups ?? 0,
    attendanceCount: counts.attendance_records ?? 0,
    paymentCount: counts.payments ?? 0,
    examCount: counts.exams ?? 0,
    departmentCount: counts.departments ?? 0,
    employeeCount: counts.staff_employees ?? 0,
    payrollCount: counts.employee_payroll_records ?? 0,
    leaveCount: counts.hr_leave_records ?? 0,
    checksum: stageRes.checksum ?? null,
    checksumStatus: stageRes.checksumStatus ?? 'unavailable',
    trustNote: BACKUP_TRUST_DISTINCTION_NOTE,
    stagedRelativePath: stageRes.stagedRelativePath,
    warnings,
    summaryText: `نسخة SQLite من مجلد النسخ الاحتياطي (المخطط v${schemaVer ?? 'قديم'}) تحتوي على ${stageRes.totalRecords ?? 0} سجل مفحوصة ومطابقة داخل Staging.`,
  };
}

/**
 * Executes a zero-Base64 restore from a SAF backup already staged on disk.
 * Guarded by the shared restore/backup mutex and always cleans up the staging file.
 */
export async function restoreSafFolderStagedBackup(
  stagedRelativePath: string,
  options?: RestoreBackupOptions
): Promise<RestoreBackupResult> {
  return runWithRestoreLock(async () => {
    try {
      return await restoreFromStagedSafFile(stagedRelativePath, options);
    } finally {
      await cleanupNativeStagedRestoreFile(stagedRelativePath);
    }
  });
}

/**
 * Executes a verified full database restore and ensures UI refresh.
 * Guarded by the shared restore/backup mutex.
 */
export async function restoreVerifiedFullDatabaseBackup(
  fileContent: Uint8Array | string,
  providedPassword?: string,
  options?: RestoreBackupOptions
): Promise<RestoreBackupResult> {
  return runWithRestoreLock(() => restoreCompleteBackup(fileContent, providedPassword, options));
}

/**
 * Legacy helper saving a backup file to shared "Documents/الإدارة" (not the SAF tree).
 */
export async function saveVerifiedNativeBackupSafely(
  backup: VerifiedFullBackupResult,
  shareAfterSave: boolean = true
) {
  return saveBackupToSharedFolderNatively(backup.bytes, backup.fileName, { shareAfterSave });
}

/**
 * Stages a verified SQLite backup inside app-private filesDir and writes it strictly
 * into the user-selected Android SAF folder using the exact same `SafBackupHelper`
 * pipeline as `PeriodicBackupWorker` (no silent internal-fallback fake success).
 */
export async function saveVerifiedBackupToChosenSafFolder(
  backup: VerifiedFullBackupResult,
  folderUri: string
): Promise<SafWriteStagedResult> {
  if (!isCapacitorNativeApp()) {
    return {
      success: false,
      error: 'الكتابة عبر Android SAF متاحة داخل تطبيق Android فقط.',
    };
  }
  return runWithBackupLock(async () => {
    const staged = await stageBinaryForSafPlugin(backup.bytes, '_saf_backup_stage.db');
    try {
      const result = await writeStagedBackupToSafFolder({
        uri: folderUri,
        stagedRelativePath: staged.relativePath,
        fileName: backup.fileName,
        expectedChecksum: backup.checksum,
      });
      if (result.success) {
        await saveStoragePreferences({
          backupFolderVerified: true,
          backupFolderPermissionOk: true,
          backupFolderLastCheckedAt: new Date().toISOString(),
          backupFolderError: null,
          backupFolderLabel: result.folderLabel || undefined,
        }).catch(() => {});
      } else if (result.permissionLost) {
        await saveStoragePreferences({
          backupFolderPermissionOk: false,
          backupFolderLastCheckedAt: new Date().toISOString(),
          backupFolderError:
            result.error || 'تم فقدان صلاحية الوصول إلى مجلد النسخ الاحتياطي.',
        }).catch(() => {});
      }
      return result;
    } finally {
      await deleteNativeDataFile(staged.relativePath).catch(() => {});
    }
  });
}
