/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Periodic automatic backup scheduler & Android SAF bridge for Al-Edara.
 * Source of truth for schedule settings is SQLite (`backup_schedule_settings`).
 * On Android native runtime, background execution is delegated strictly to
 * Android WorkManager via the native `BackupScheduler` Capacitor plugin
 * (no setInterval / setTimeout, survives app close and device reboot).
 */

import { registerPlugin } from '@capacitor/core';
import { dbQueryOne, dbTransaction, getDatabase } from '../db/sqlite';
import { isCapacitorNativeApp } from './nativeStorage';

export type BackupFrequency = 'disabled' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export const BACKUP_FREQUENCY_LABELS: Record<BackupFrequency, string> = {
  disabled: 'إيقاف النسخ الدوري',
  daily: 'يومي',
  weekly: 'أسبوعي',
  monthly: 'شهري',
  yearly: 'سنوي',
};

export interface BackupScheduleSettings {
  enabled: boolean;
  frequency: BackupFrequency;
  lastBackupAt: string | null;
  nextBackupAt: string | null;
  lastBackupStatus: 'success' | 'failed' | 'skipped' | null;
  lastBackupError: string | null;
  backupSchemaVersion: number | null;
  updatedAt: string | null;
}

export interface SafPickFolderResult {
  granted: boolean;
  cancelled: boolean;
  uri?: string | null;
  label?: string | null;
  readable?: boolean;
  writable?: boolean;
  error?: string | null;
}

export interface SafAccessCheckResult {
  supported: boolean;
  accessible: boolean;
  writable: boolean;
  readable: boolean;
  hasPersistedPermission: boolean;
  uri?: string | null;
  label?: string | null;
  error?: string | null;
}

export interface SafWriteStagedResult {
  success: boolean;
  permissionLost?: boolean;
  documentUri?: string;
  displayName?: string;
  folderLabel?: string;
  bytesWritten?: number;
  checksum?: string;
  error?: string | null;
}

export interface SafBackupFileItem {
  documentUri: string;
  displayName: string;
  mimeType: string;
  sizeBytes: number;
  lastModifiedMs: number;
}

export interface SafListBackupsResult {
  success: boolean;
  permissionLost?: boolean;
  folderLabel?: string;
  files: SafBackupFileItem[];
  error?: string | null;
}

export interface SafStageInspectResult {
  valid: boolean;
  permissionLost?: boolean;
  stagedRelativePath?: string;
  schemaVersion?: number;
  isLegacyPreV3?: boolean;
  fileSize?: number;
  checksum?: string;
  checksumStatus?: 'verified' | 'unavailable' | 'mismatch';
  totalRecords?: number;
  tableCounts?: Record<string, number>;
  warnings?: string[];
  error?: string | null;
}

export interface NativeAtomicRestoreResult {
  success: boolean;
  ownerToken?: string;
  schemaVersion?: number;
  isLegacyPreV3?: boolean;
  checksum?: string;
  checksumStatus?: 'verified' | 'unavailable' | 'mismatch';
  totalRecords?: number;
  recoveryFailed?: boolean;
  recoveryError?: string | null;
  errorCode?: string | null;
  error?: string | null;
}

export interface NativeRecoveryResult {
  recoveryNeeded: boolean;
  recovered: boolean;
  actionTaken: string;
  errorCode?: string | null;
  error?: string | null;
}

export interface NativeLockAcquireResult {
  acquired: boolean;
  ownerToken?: string;
  errorCode?: string | null;
  error?: string | null;
}

export interface NativeLockReleaseResult {
  released: boolean;
  errorCode?: string | null;
  error?: string | null;
}

interface BackupSchedulerNativePlugin {
  pickBackupFolder(): Promise<SafPickFolderResult>;
  checkBackupFolderAccess(options?: { uri?: string | null }): Promise<{
    accessible: boolean;
    writable: boolean;
    readable: boolean;
    hasPersistedPermission: boolean;
    uri?: string | null;
    label?: string | null;
    error?: string | null;
  }>;
  writeStagedBackupToSafFolder(options: {
    uri: string;
    stagedRelativePath: string;
    fileName: string;
    expectedChecksum?: string | null;
  }): Promise<SafWriteStagedResult>;
  listSafBackups(options?: { uri?: string | null }): Promise<SafListBackupsResult>;
  stageAndInspectSafBackup(options: {
    uri: string;
    documentUri: string;
    expectedChecksum?: string | null;
  }): Promise<SafStageInspectResult>;
  cleanupStagedRestoreFile(options?: { stagedRelativePath?: string }): Promise<{ cleaned: boolean }>;
  cleanupOrphanStagingFiles(): Promise<{
    cleaned: boolean;
    removedCount: number;
    skippedReason?: string;
    error?: string;
  }>;
  acquireRestoreLock(): Promise<NativeLockAcquireResult>;
  releaseRestoreLock(options?: { ownerToken?: string | null }): Promise<NativeLockReleaseResult>;
  acquireBackupLock(): Promise<NativeLockAcquireResult>;
  releaseBackupLock(options?: { ownerToken?: string | null }): Promise<NativeLockReleaseResult>;
  executeAtomicNativeRestore(options: {
    stagedRelativePath: string;
    expectedChecksum?: string | null;
    ownerToken?: string | null;
  }): Promise<NativeAtomicRestoreResult>;
  restoreFromPreRestoreSafetyFile(options?: {
    ownerToken?: string | null;
  }): Promise<NativeAtomicRestoreResult>;
  commitAtomicNativeRestore(options?: {
    ownerToken?: string | null;
  }): Promise<{ committed: boolean; errorCode?: string | null; error?: string | null }>;
  rollbackAtomicNativeRestore(options?: {
    ownerToken?: string | null;
  }): Promise<{ rolledBack: boolean; errorCode?: string | null; error?: string | null }>;
  recoverInterruptedRestore(): Promise<NativeRecoveryResult>;
  enqueueMissedBackupNow(): Promise<{ enqueued: boolean; workName?: string }>;
  syncSchedule(options: {
    enabled: boolean;
    frequency: BackupFrequency;
    replaceExisting?: boolean;
  }): Promise<{
    scheduled: boolean;
    frequency: BackupFrequency;
    workName?: string;
    state?: string;
    reason?: string;
  }>;
  cancelSchedule(): Promise<{ cancelled: boolean }>;
  getScheduleStatus(): Promise<{
    scheduled: boolean;
    state?: string;
    missedState?: string;
    frequency?: string;
  }>;
}

const BackupSchedulerNative = registerPlugin<BackupSchedulerNativePlugin>('BackupScheduler');

function normalizeFrequency(value: unknown): BackupFrequency {
  const s = String(value ?? 'disabled').toLowerCase();
  if (s === 'daily' || s === 'weekly' || s === 'monthly' || s === 'yearly') {
    return s;
  }
  return 'disabled';
}

function normalizeStatus(value: unknown): 'success' | 'failed' | 'skipped' | null {
  const s = String(value ?? '').toLowerCase();
  if (s === 'success' || s === 'failed' || s === 'skipped') {
    return s;
  }
  return null;
}

/**
 * Computes the next scheduled ISO timestamp for a given frequency.
 * Returns null when frequency is 'disabled'.
 */
export function calculateNextBackupAt(
  frequency: BackupFrequency,
  fromDate: Date = new Date()
): string | null {
  if (frequency === 'disabled') return null;
  const next = new Date(fromDate.getTime());
  if (frequency === 'daily') {
    next.setDate(next.getDate() + 1);
  } else if (frequency === 'weekly') {
    next.setDate(next.getDate() + 7);
  } else if (frequency === 'monthly') {
    const targetDay = next.getDate();
    next.setDate(1);
    next.setMonth(next.getMonth() + 1);
    const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(targetDay, maxDay));
  } else if (frequency === 'yearly') {
    const targetMonth = next.getMonth();
    const targetDay = next.getDate();
    next.setDate(1);
    next.setFullYear(next.getFullYear() + 1);
    next.setMonth(targetMonth);
    const maxDay = new Date(next.getFullYear(), targetMonth + 1, 0).getDate();
    next.setDate(Math.min(targetDay, maxDay));
  }
  return next.toISOString();
}

/**
 * Pure check determining whether an enabled periodic backup schedule is overdue.
 * Never marks anything as succeeded — callers only use this to enqueue a single
 * catch-up backup attempt.
 */
export function isBackupOverdue(
  settings: BackupScheduleSettings,
  now: Date = new Date()
): boolean {
  if (!settings.enabled || settings.frequency === 'disabled') return false;
  const nowMs = now.getTime();
  if (settings.nextBackupAt) {
    const nextMs = Date.parse(settings.nextBackupAt);
    if (Number.isFinite(nextMs)) {
      return nextMs <= nowMs;
    }
  }
  if (!settings.lastBackupAt) {
    return true;
  }
  const lastMs = Date.parse(settings.lastBackupAt);
  if (!Number.isFinite(lastMs)) {
    return true;
  }
  const expectedNextIso = calculateNextBackupAt(settings.frequency, new Date(lastMs));
  if (!expectedNextIso) return false;
  return Date.parse(expectedNextIso) <= nowMs;
}

/**
 * Launches Android SAF `ACTION_OPEN_DOCUMENT_TREE`, requests permanent read/write
 * permission, and runs a real write/read-back/delete probe before returning `granted: true`.
 */
export async function pickSafBackupFolder(): Promise<SafPickFolderResult> {
  if (!isCapacitorNativeApp()) {
    return {
      granted: false,
      cancelled: true,
      error: 'اختيار مجلد Android (SAF) متاح داخل تطبيق Android فقط.',
    };
  }
  try {
    return await BackupSchedulerNative.pickBackupFolder();
  } catch (err: any) {
    return {
      granted: false,
      cancelled: false,
      error: err?.message || 'تعذر فتح منتقي المجلدات في نظام Android.',
    };
  }
}

/**
 * Verifies persisted SAF read/write permission AND executes a real write/read/delete probe.
 */
export async function checkSafBackupFolderAccess(
  uri?: string | null
): Promise<SafAccessCheckResult> {
  if (!isCapacitorNativeApp()) {
    return {
      supported: false,
      accessible: false,
      writable: false,
      readable: false,
      hasPersistedPermission: false,
      uri: uri ?? null,
      label: null,
      error: null,
    };
  }
  try {
    const res = await BackupSchedulerNative.checkBackupFolderAccess({ uri: uri ?? null });
    return {
      supported: true,
      accessible: Boolean(res?.accessible),
      writable: Boolean(res?.writable),
      readable: Boolean(res?.readable),
      hasPersistedPermission: Boolean(res?.hasPersistedPermission),
      uri: res?.uri ?? uri ?? null,
      label: res?.label ?? null,
      error: res?.error ?? null,
    };
  } catch (err: any) {
    return {
      supported: true,
      accessible: false,
      writable: false,
      readable: false,
      hasPersistedPermission: false,
      uri: uri ?? null,
      label: null,
      error: err?.message || 'تعذر التحقق من صلاحية مجلد النسخ الاحتياطي.',
    };
  }
}

/**
 * Streams a verified staged snapshot file into the user-selected SAF folder via
 * the exact same `SafBackupHelper` pipeline used by `PeriodicBackupWorker`.
 */
export async function writeStagedBackupToSafFolder(options: {
  uri: string;
  stagedRelativePath: string;
  fileName: string;
  expectedChecksum?: string | null;
}): Promise<SafWriteStagedResult> {
  if (!isCapacitorNativeApp()) {
    return {
      success: false,
      error: 'الكتابة عبر Android SAF متاحة داخل تطبيق Android فقط.',
    };
  }
  return BackupSchedulerNative.writeStagedBackupToSafFolder(options);
}

export async function listNativeSafBackups(uri?: string | null): Promise<SafListBackupsResult> {
  if (!isCapacitorNativeApp()) {
    return {
      success: false,
      files: [],
      error: 'استعراض نسخ مجلد Android (SAF) متاح داخل تطبيق Android فقط.',
    };
  }
  return BackupSchedulerNative.listSafBackups({ uri: uri ?? null });
}

export async function stageAndInspectNativeSafBackup(options: {
  uri: string;
  documentUri: string;
  expectedChecksum?: string | null;
}): Promise<SafStageInspectResult> {
  if (!isCapacitorNativeApp()) {
    return {
      valid: false,
      error: 'قراءة النسخ الاحتياطية عبر Android SAF متاحة داخل تطبيق Android فقط.',
    };
  }
  return BackupSchedulerNative.stageAndInspectSafBackup(options);
}

export async function cleanupNativeStagedRestoreFile(stagedRelativePath?: string): Promise<void> {
  if (!isCapacitorNativeApp()) return;
  await BackupSchedulerNative.cleanupStagedRestoreFile({ stagedRelativePath }).catch(() => {});
}

export async function cleanupNativeOrphanStagingFiles(): Promise<{
  cleaned: boolean;
  removedCount: number;
  skippedReason?: string;
  error?: string;
}> {
  if (!isCapacitorNativeApp()) {
    return { cleaned: true, removedCount: 0 };
  }
  try {
    return await BackupSchedulerNative.cleanupOrphanStagingFiles();
  } catch (err: any) {
    return { cleaned: false, removedCount: 0, error: err?.message ?? 'تعذر تنظيف ملفات Staging المؤقتة.' };
  }
}

export async function acquireNativeRestoreLock(): Promise<NativeLockAcquireResult> {
  if (!isCapacitorNativeApp()) return { acquired: true, ownerToken: 'web_noop' };
  return BackupSchedulerNative.acquireRestoreLock();
}

export async function releaseNativeRestoreLock(ownerToken?: string | null): Promise<NativeLockReleaseResult> {
  if (!isCapacitorNativeApp()) return { released: true };
  return BackupSchedulerNative.releaseRestoreLock({ ownerToken: ownerToken ?? null });
}

export async function acquireNativeBackupLock(): Promise<NativeLockAcquireResult> {
  if (!isCapacitorNativeApp()) return { acquired: true, ownerToken: 'web_noop' };
  return BackupSchedulerNative.acquireBackupLock();
}

export async function releaseNativeBackupLock(ownerToken?: string | null): Promise<NativeLockReleaseResult> {
  if (!isCapacitorNativeApp()) return { released: true };
  return BackupSchedulerNative.releaseBackupLock({ ownerToken: ownerToken ?? null });
}

export async function executeNativeAtomicRestoreSwap(options: {
  stagedRelativePath: string;
  expectedChecksum?: string | null;
  ownerToken?: string | null;
}): Promise<NativeAtomicRestoreResult> {
  if (!isCapacitorNativeApp()) {
    return {
      success: false,
      error: 'الاستبدال الذري الأصلي متاح داخل تطبيق Android فقط.',
    };
  }
  return BackupSchedulerNative.executeAtomicNativeRestore(options);
}

export async function restoreFromNativePreRestoreSafetyFile(options?: {
  ownerToken?: string | null;
}): Promise<NativeAtomicRestoreResult> {
  if (!isCapacitorNativeApp()) {
    return {
      success: false,
      error: 'استعادة نسخة الأمان المحلية مباشرة متاحة داخل تطبيق Android فقط.',
    };
  }
  return BackupSchedulerNative.restoreFromPreRestoreSafetyFile({
    ownerToken: options?.ownerToken ?? null,
  });
}

export async function commitNativeAtomicRestore(
  ownerToken?: string | null
): Promise<{ committed: boolean; errorCode?: string | null; error?: string | null }> {
  if (!isCapacitorNativeApp()) return { committed: true };
  return BackupSchedulerNative.commitAtomicNativeRestore({ ownerToken: ownerToken ?? null });
}

export async function rollbackNativeAtomicRestore(
  ownerToken?: string | null
): Promise<{ rolledBack: boolean; errorCode?: string | null; error?: string | null }> {
  if (!isCapacitorNativeApp()) return { rolledBack: false };
  return BackupSchedulerNative.rollbackAtomicNativeRestore({ ownerToken: ownerToken ?? null });
}

export async function recoverInterruptedNativeRestore(): Promise<NativeRecoveryResult> {
  if (!isCapacitorNativeApp()) {
    return { recoveryNeeded: false, recovered: true, actionTaken: 'web_noop' };
  }
  try {
    return await BackupSchedulerNative.recoverInterruptedRestore();
  } catch (err: any) {
    // Fail closed on Android Native: NEVER pretend recovery succeeded if the check itself errored.
    return {
      recoveryNeeded: true,
      recovered: false,
      actionTaken: 'recovery_plugin_error',
      errorCode: 'RECOVERY_PLUGIN_ERROR',
      error:
        err?.message ||
        'تعذر التحقق من سجل استرداد الاستعادة السابقة على نظام Android؛ تم إيقاف فتح قاعدة البيانات حمايةً للبيانات.',
    };
  }
}

/**
 * Reads periodic backup settings directly from SQLite (`backup_schedule_settings`).
 * Defaults safely to disabled if no row exists yet.
 */
export async function getBackupScheduleSettings(): Promise<BackupScheduleSettings> {
  await getDatabase();
  const row = await dbQueryOne<Record<string, any>>(
    'SELECT * FROM backup_schedule_settings WHERE id = 1'
  );
  if (!row) {
    return {
      enabled: false,
      frequency: 'disabled',
      lastBackupAt: null,
      nextBackupAt: null,
      lastBackupStatus: null,
      lastBackupError: null,
      backupSchemaVersion: null,
      updatedAt: null,
    };
  }
  const frequency = normalizeFrequency(row.frequency);
  const enabled = Number(row.enabled ?? 0) === 1 && frequency !== 'disabled';
  return {
    enabled,
    frequency: enabled ? frequency : 'disabled',
    lastBackupAt: row.last_backup_at ? String(row.last_backup_at) : null,
    nextBackupAt: row.next_backup_at ? String(row.next_backup_at) : null,
    lastBackupStatus: normalizeStatus(row.last_backup_status),
    lastBackupError: row.last_backup_error ? String(row.last_backup_error) : null,
    backupSchemaVersion:
      row.backup_schema_version !== null && row.backup_schema_version !== undefined
        ? Number(row.backup_schema_version)
        : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

/**
 * Saves periodic backup frequency to SQLite and immediately synchronizes or cancels
 * Android WorkManager background scheduling.
 */
export async function saveBackupScheduleFrequency(
  frequencyInput: BackupFrequency
): Promise<{
  settings: BackupScheduleSettings;
  nativeScheduled: boolean;
  nativeNote: string | null;
}> {
  await getDatabase();
  const frequency = normalizeFrequency(frequencyInput);
  const enabled = frequency !== 'disabled';
  const nextBackupAt = calculateNextBackupAt(frequency);

  await dbTransaction(async (tx) => {
    const existing = await tx.queryOne<Record<string, any>>(
      'SELECT * FROM backup_schedule_settings WHERE id = 1'
    );
    await tx.run(
      `INSERT OR REPLACE INTO backup_schedule_settings (
        id, enabled, frequency, last_backup_at, next_backup_at,
        last_backup_status, last_backup_error, backup_schema_version, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
      [
        enabled ? 1 : 0,
        frequency,
        existing?.last_backup_at ?? null,
        nextBackupAt,
        existing?.last_backup_status ?? null,
        existing?.last_backup_error ?? null,
        existing?.backup_schema_version ?? null,
      ]
    );
  });

  let nativeScheduled = false;
  let nativeNote: string | null = null;

  if (isCapacitorNativeApp()) {
    try {
      if (!enabled) {
        await BackupSchedulerNative.cancelSchedule();
        nativeScheduled = false;
      } else {
        const res = await BackupSchedulerNative.syncSchedule({
          enabled: true,
          frequency,
          replaceExisting: true,
        });
        nativeScheduled = Boolean(res?.scheduled);
        if (!nativeScheduled) {
          nativeNote = res?.reason || 'تعذر تفعيل الجدولة التلقائية على نظام Android.';
        }
      }
    } catch (err: any) {
      nativeScheduled = false;
      nativeNote = err?.message || 'تعذر مزامنة جدول النسخ التلقائي مع نظام Android.';
    }
  } else if (enabled) {
    nativeNote = 'النسخ الدوري التلقائي في الخلفية يعمل داخل تطبيق Android.';
  }

  const settings = await getBackupScheduleSettings();
  return { settings, nativeScheduled, nativeNote };
}

/**
 * Ensures Android WorkManager matches the schedule stored in SQLite on app startup.
 * Uses replaceExisting=false (KEEP) so an already-registered periodic job keeps its timing.
 */
export async function syncNativeBackupScheduleOnStartup(): Promise<void> {
  if (!isCapacitorNativeApp()) return;
  try {
    const settings = await getBackupScheduleSettings();
    if (!settings.enabled || settings.frequency === 'disabled') {
      await BackupSchedulerNative.cancelSchedule().catch(() => {});
      return;
    }
    await BackupSchedulerNative.syncSchedule({
      enabled: true,
      frequency: settings.frequency,
      replaceExisting: false,
    });
  } catch (err) {
    console.warn('Could not sync native periodic backup schedule on startup:', err);
  }
}

/**
 * Checks on Android app open / resume whether an enabled periodic backup is overdue.
 * If overdue, enqueues a single unique `OneTimeWorkRequest` (`ExistingWorkPolicy.KEEP`)
 * so missed backups catch up safely without creating duplicates or faking success.
 */
export async function checkAndTriggerMissedBackupIfDue(): Promise<{
  checked: boolean;
  overdue: boolean;
  enqueued: boolean;
}> {
  if (!isCapacitorNativeApp()) {
    return { checked: false, overdue: false, enqueued: false };
  }
  try {
    const settings = await getBackupScheduleSettings();
    if (!isBackupOverdue(settings)) {
      return { checked: true, overdue: false, enqueued: false };
    }
    const res = await BackupSchedulerNative.enqueueMissedBackupNow();
    return {
      checked: true,
      overdue: true,
      enqueued: Boolean(res?.enqueued),
    };
  } catch (err) {
    console.warn('Missed backup catch-up check failed:', err);
    return { checked: true, overdue: false, enqueued: false };
  }
}

/**
 * Checks the current Android WorkManager schedule status (read-only).
 */
export async function getNativeBackupSchedulerStatus(): Promise<{
  supported: boolean;
  scheduled: boolean;
  state?: string;
  missedState?: string;
  frequency?: string;
}> {
  if (!isCapacitorNativeApp()) {
    return { supported: false, scheduled: false };
  }
  try {
    const res = await BackupSchedulerNative.getScheduleStatus();
    return {
      supported: true,
      scheduled: Boolean(res?.scheduled),
      state: res?.state,
      missedState: res?.missedState,
      frequency: res?.frequency,
    };
  } catch {
    return { supported: false, scheduled: false };
  }
}
