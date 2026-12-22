import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Download,
  Upload,
  Smartphone,
  AlertTriangle,
  CheckCircle,
  HardDrive,
  Check,
  Clock,
  FolderOpen,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import { TeacherSettings } from '../types';
import { rollbackToSafetyBackup } from '../db/sqlite';
import {
  getExportFolderState,
  loadPersistedDirHandle,
  pickExportDirectory,
  saveExportedFile,
} from '../services/exportFolderService';
import { isCapacitorNativeApp } from '../services/nativeStorage';
import {
  FULL_BACKUP_FILE_NAME,
  WEB_PREVIEW_BACKUP_NOTICE,
  createVerifiedFullDatabaseBackup,
  formatStorageBytes,
  getLastSuccessfulBackupRecord,
  getLatestBackupAttemptRecord,
  getStoragePreferences,
  inspectBackupFileBeforeRestore,
  inspectSafFolderBackup,
  isBackupOperationInProgress,
  listSafFolderBackups,
  lookupTrustedBackupChecksum,
  recordBackupExecutionLog,
  restoreSafFolderStagedBackup,
  restoreVerifiedFullDatabaseBackup,
  saveStoragePreferences,
  saveVerifiedBackupToChosenSafFolder,
  type BackupHistoryEntry,
  type StoragePreferences,
} from '../services/storageManagerService';
import {
  BACKUP_FREQUENCY_LABELS,
  cleanupNativeStagedRestoreFile,
  getBackupScheduleSettings,
  getNativeBackupSchedulerStatus,
  pickSafBackupFolder,
  saveBackupScheduleFrequency,
  type BackupFrequency,
  type BackupScheduleSettings,
  type SafBackupFileItem,
} from '../services/backupSchedulerService';
import { sound } from '../services/soundService';

interface BackupSettingsViewProps {
  teacher: TeacherSettings;
  onSettingsUpdated: () => void;
  onBackupFolderChanged?: (prefs: StoragePreferences) => void;
}

function formatArabicDate(raw?: string | null): string {
  if (!raw) return 'لا يوجد بعد';
  const parsed = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T'));
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleString('ar-EG');
}

function formatSchedulerStateLabel(
  isNative: boolean,
  schedule: BackupScheduleSettings,
  prefs: StoragePreferences | null,
  nativeState?: { supported: boolean; scheduled: boolean; state?: string; missedState?: string }
): string {
  if (!isNative) {
    return schedule.enabled && schedule.frequency !== 'disabled'
      ? 'غير مفعّل في معاينة الويب (يتطلب تطبيق Android APK)'
      : 'متوقف — الجدولة التلقائية تتطلب تطبيق Android APK';
  }
  if (!schedule.enabled || schedule.frequency === 'disabled') {
    return 'متوقف';
  }
  if (!prefs?.backupFolderUri || !prefs.backupFolderPermissionOk) {
    return 'موقوف مؤقتاً — يتطلب إعادة اختيار مجلد النسخ الاحتياطي';
  }
  if (nativeState?.missedState === 'RUNNING' || nativeState?.state === 'RUNNING') {
    return 'قيد التنفيذ حالياً';
  }
  if (nativeState?.missedState === 'ENQUEUED') {
    return 'بانتظار تنفيذ نسخة متأخرة (تعويض)';
  }
  if (nativeState?.scheduled && nativeState?.state === 'ENQUEUED') {
    return `مجدول في الخلفية (${BACKUP_FREQUENCY_LABELS[schedule.frequency]})`;
  }
  if (nativeState?.scheduled) {
    return `نشط (${nativeState.state || 'ENQUEUED'})`;
  }
  return 'يتطلب مزامنة الجدولة';
}

export const BackupSettingsView: React.FC<BackupSettingsViewProps> = ({
  onSettingsUpdated,
  onBackupFolderChanged,
}) => {
  const isNative = isCapacitorNativeApp();

  const [exporting, setExporting] = useState(false);
  const [changingFolder, setChangingFolder] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [storagePrefs, setStoragePrefs] = useState<StoragePreferences | null>(null);
  const [webBrowserFolderName, setWebBrowserFolderName] = useState<string | null>(() =>
    isNative ? null : getExportFolderState().folderName
  );
  const [lastSuccess, setLastSuccess] = useState<BackupHistoryEntry | null>(null);
  const [lastAttempt, setLastAttempt] = useState<BackupHistoryEntry | null>(null);
  const [nativeScheduler, setNativeScheduler] = useState<{
    supported: boolean;
    scheduled: boolean;
    state?: string;
    missedState?: string;
  }>({ supported: false, scheduled: false });

  const [schedule, setSchedule] = useState<BackupScheduleSettings>({
    enabled: false,
    frequency: 'disabled',
    lastBackupAt: null,
    nextBackupAt: null,
    lastBackupStatus: null,
    lastBackupError: null,
    backupSchemaVersion: null,
    updatedAt: null,
  });
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Android SAF folder backup discovery & staged restore state
  const [safBackups, setSafBackups] = useState<SafBackupFileItem[]>([]);
  const [loadingSafBackups, setLoadingSafBackups] = useState(false);
  const [safBackupsError, setSafBackupsError] = useState<string | null>(null);
  const [safListLoaded, setSafListLoaded] = useState(false);
  const pendingSafStagedPathRef = useRef<string | null>(null);

  // In-app notice & confirmation modal (replaces native alert/confirm)
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void> | void;
    onCancel?: () => Promise<void> | void;
  } | null>(null);

  const showNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setNotice({ text, type });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      const leftover = pendingSafStagedPathRef.current;
      if (leftover) {
        pendingSafStagedPathRef.current = null;
        void cleanupNativeStagedRestoreFile(leftover);
      }
    };
  }, []);

  const loadBackupMeta = useCallback(async () => {
    const [loadedSchedule, loadedPrefs, loadedSuccess, loadedAttempt, loadedNative, loadedWebDir] =
      await Promise.all([
        getBackupScheduleSettings().catch(() => null),
        getStoragePreferences().catch(() => null),
        getLastSuccessfulBackupRecord().catch(() => null),
        getLatestBackupAttemptRecord().catch(() => null),
        isNative ? getNativeBackupSchedulerStatus().catch(() => null) : Promise.resolve(null),
        !isNative ? loadPersistedDirHandle().catch(() => null) : Promise.resolve(null),
      ]);
    if (loadedSchedule) setSchedule(loadedSchedule);
    if (loadedPrefs) setStoragePrefs(loadedPrefs);
    setLastSuccess(loadedSuccess);
    setLastAttempt(loadedAttempt);
    if (loadedNative) setNativeScheduler(loadedNative);
    if (!isNative) setWebBrowserFolderName(loadedWebDir?.name || null);
  }, [isNative]);

  useEffect(() => {
    void loadBackupMeta();
  }, [loadBackupMeta]);

  const handleFrequencyChange = async (nextFrequency: BackupFrequency) => {
    try {
      setSavingSchedule(true);
      const result = await saveBackupScheduleFrequency(nextFrequency);
      setSchedule(result.settings);
      await loadBackupMeta();
      if (!isNative) {
        showNotice(
          nextFrequency === 'disabled'
            ? 'تم حفظ إيقاف النسخ الدوري في قاعدة البيانات.'
            : `تم حفظ التفضيل (${BACKUP_FREQUENCY_LABELS[nextFrequency]}) فقط — النسخ التلقائي في الخلفية غير مفعّل في معاينة الويب ويتطلب تثبيت تطبيق Android (APK).`
        );
      } else if (result.nativeNote && nextFrequency !== 'disabled' && !result.nativeScheduled) {
        showNotice(result.nativeNote, 'error');
      } else {
        showNotice(
          nextFrequency === 'disabled'
            ? 'تم إيقاف النسخ الاحتياطي الدوري.'
            : `تم تفعيل النسخ الاحتياطي الدوري (${BACKUP_FREQUENCY_LABELS[nextFrequency]}).`
        );
      }
    } catch (err: any) {
      showNotice(err?.message || 'تعذر حفظ إعداد النسخ الدوري.', 'error');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleChangeBackupFolder = async () => {
    try {
      setChangingFolder(true);
      setRestoreError(null);
      setRestoreMessage(null);

      if (isNative) {
        const res = await pickSafBackupFolder();
        if (!res.granted || !res.uri) {
          const msg =
            res.error ||
            (res.cancelled
              ? 'تم إلغاء تغيير مجلد النسخ الاحتياطي — بقي المجلد السابق كما هو.'
              : 'تعذر التحقق من صلاحية الكتابة والقراءة في المجلد الجديد.');
          showNotice(msg, 'error');
          return;
        }
        const nowIso = new Date().toISOString();
        const updated = await saveStoragePreferences({
          setupCompleted: true,
          storageMode: 'internal_with_backup_folder',
          backupFolderUri: res.uri,
          backupFolderLabel: res.label || 'مجلد النسخ الاحتياطي',
          backupFolderVerified: true,
          backupFolderPermissionOk: true,
          backupFolderLastCheckedAt: nowIso,
          backupFolderError: null,
          setupCompletedAt: storagePrefs?.setupCompletedAt || nowIso,
        });
        setStoragePrefs(updated);
        onBackupFolderChanged?.(updated);
        await loadBackupMeta();
        showNotice(`تم اعتماد مجلد النسخ الاحتياطي الجديد: ${updated.backupFolderLabel}`);
        return;
      }

      // Web Preview: keep browser directory handle strictly in exportFolderService IndexedDB.
      // NEVER overwrite Android SQLite `app_storage_preferences` with a browser handle label.
      const webPick = await pickExportDirectory();
      if (webPick.status === 'ok') {
        setWebBrowserFolderName(webPick.folderName);
        showNotice(
          `تم تحديد مجلد تصدير للمتصفح فقط: ${webPick.folderName} (النسخ الخارجي التلقائي يتطلب تطبيق Android APK)`
        );
      } else if (webPick.status !== 'cancelled') {
        showNotice(webPick.reason, 'error');
      }
    } catch (err: any) {
      showNotice(err?.message || 'تعذر تغيير مجلد النسخ الاحتياطي.', 'error');
    } finally {
      setChangingFolder(false);
    }
  };

  // 1. Export Single Verified Full SQLite Database (Al-Edara-Full-Backup.db)
  const handleExportSqliteDb = async () => {
    const startedAtIso = new Date().toISOString();
    let verifiedBackup: Awaited<ReturnType<typeof createVerifiedFullDatabaseBackup>> | null = null;
    try {
      setExporting(true);
      setRestoreError(null);
      setRestoreMessage(null);

      // Fail honestly before writing if Android SAF folder is missing or permission revoked
      if (isNative) {
        const currentPrefs = await getStoragePreferences();
        if (!currentPrefs.backupFolderUri || !currentPrefs.backupFolderUri.startsWith('content://')) {
          const msg = 'لم يتم اختيار مجلد دائم للنسخ الاحتياطي بعد. اضغط «تغيير مجلد النسخ الاحتياطي» أولاً.';
          await recordBackupExecutionLog({
            backupType: 'manual',
            frequency: schedule.enabled ? schedule.frequency : 'disabled',
            fileName: FULL_BACKUP_FILE_NAME,
            fileSize: 0,
            recordCount: 0,
            backupStatus: 'failed',
            verificationStatus: 'failed',
            storageDestination: 'saf_missing',
            errorMessage: msg,
            startedAt: startedAtIso,
          }).catch(() => {});
          await loadBackupMeta();
          setRestoreError(msg);
          showNotice(msg, 'error');
          return;
        }
      }

      verifiedBackup = await createVerifiedFullDatabaseBackup(FULL_BACKUP_FILE_NAME, {
        backupType: 'manual',
        frequency: schedule.enabled ? schedule.frequency : 'disabled',
        deferHistoryLog: true,
      });
      const sizeText = formatStorageBytes(verifiedBackup.sizeBytes);

      if (isNative) {
        const currentPrefs = await getStoragePreferences();
        const safResult = await saveVerifiedBackupToChosenSafFolder(
          verifiedBackup,
          currentPrefs.backupFolderUri!
        );

        if (!safResult.success) {
          const errMsg =
            safResult.error ||
            'فشل حفظ النسخة الاحتياطية داخل المجلد المختار؛ بقيت النسخة السابقة كما هي.';
          await recordBackupExecutionLog({
            backupType: 'manual',
            frequency: schedule.enabled ? schedule.frequency : 'disabled',
            fileName: verifiedBackup.fileName,
            fileSize: verifiedBackup.sizeBytes,
            recordCount: verifiedBackup.totalRecords,
            expectedRecordCount: verifiedBackup.expectedRecordCount,
            checksum: verifiedBackup.checksum,
            schemaVersion: verifiedBackup.schemaVersion,
            backupStatus: 'failed',
            verificationStatus: 'failed',
            storageDestination: safResult.permissionLost ? 'saf_permission_lost' : 'saf_folder',
            errorMessage: errMsg,
            startedAt: verifiedBackup.startedAtIso,
          }).catch(() => {});
          const refreshedPrefs = await getStoragePreferences().catch(() => null);
          if (refreshedPrefs) {
            setStoragePrefs(refreshedPrefs);
            if (safResult.permissionLost) {
              onBackupFolderChanged?.(refreshedPrefs);
            }
          }
          await loadBackupMeta();
          setRestoreError(errMsg);
          showNotice(errMsg, 'error');
          return;
        }

        const completedAtIso = new Date().toISOString();
        await recordBackupExecutionLog({
          backupType: 'manual',
          frequency: schedule.enabled ? schedule.frequency : 'disabled',
          fileName: safResult.displayName || verifiedBackup.fileName,
          fileSize: safResult.bytesWritten ?? verifiedBackup.sizeBytes,
          recordCount: verifiedBackup.totalRecords,
          expectedRecordCount: verifiedBackup.expectedRecordCount,
          checksum: safResult.checksum || verifiedBackup.checksum,
          schemaVersion: verifiedBackup.schemaVersion,
          backupStatus: 'success',
          verificationStatus: 'verified',
          storageDestination: `saf:${safResult.folderLabel || currentPrefs.backupFolderLabel || 'folder'}`,
          startedAt: verifiedBackup.startedAtIso,
          completedAt: completedAtIso,
        }).catch(() => {});
        await loadBackupMeta();
        sound.playEvent('backup');
        const msg = `تم حفظ والتحقق من النسخة الكاملة (${safResult.displayName || verifiedBackup.fileName} · ${sizeText} · ${verifiedBackup.totalRecords} سجل) داخل مجلد "${safResult.folderLabel || currentPrefs.backupFolderLabel}".`;
        setRestoreMessage(msg);
        showNotice(msg, 'success');
        return;
      }

      const blob = new Blob([verifiedBackup.bytes as any], { type: 'application/x-sqlite3' });
      const res = await saveExportedFile(blob, verifiedBackup.fileName);
      if (res.cancelled) return;

      const completedAtIso = new Date().toISOString();
      await recordBackupExecutionLog({
        backupType: 'manual',
        frequency: schedule.enabled ? schedule.frequency : 'disabled',
        fileName: verifiedBackup.fileName,
        fileSize: verifiedBackup.sizeBytes,
        recordCount: verifiedBackup.totalRecords,
        expectedRecordCount: verifiedBackup.expectedRecordCount,
        checksum: verifiedBackup.checksum,
        schemaVersion: verifiedBackup.schemaVersion,
        backupStatus: 'success',
        verificationStatus: 'verified',
        storageDestination: res.folderName ? 'browser_folder' : 'browser_download',
        startedAt: verifiedBackup.startedAtIso,
        completedAt: completedAtIso,
      }).catch(() => {});
      await loadBackupMeta();

      sound.playEvent('backup');
      const webMsg = res.folderName
        ? `تم حفظ والتحقق من النسخة الكاملة (${verifiedBackup.fileName} · ${sizeText} · ${verifiedBackup.totalRecords} سجل) داخل مجلد "${res.folderName}".`
        : `تم تجهيز وتنزيل النسخة الكاملة (${verifiedBackup.fileName} · ${sizeText} · ${verifiedBackup.totalRecords} سجل).`;
      setRestoreMessage(webMsg);
      showNotice(webMsg);
    } catch (err: any) {
      const errMsg = err?.message || 'حاول ثانية';
      await recordBackupExecutionLog({
        backupType: 'manual',
        frequency: schedule.enabled ? schedule.frequency : 'disabled',
        fileName: FULL_BACKUP_FILE_NAME,
        fileSize: verifiedBackup?.sizeBytes || 0,
        recordCount: verifiedBackup?.totalRecords || 0,
        expectedRecordCount: verifiedBackup?.expectedRecordCount ?? null,
        checksum: verifiedBackup?.checksum ?? null,
        schemaVersion: verifiedBackup?.schemaVersion ?? null,
        backupStatus: 'failed',
        verificationStatus: verifiedBackup ? 'verified' : 'failed',
        storageDestination: 'none',
        errorMessage: errMsg,
        startedAt: verifiedBackup?.startedAtIso || startedAtIso,
      }).catch(() => {});
      await loadBackupMeta();
      const errText = 'فشل إنشاء النسخة الاحتياطية الكاملة: ' + errMsg;
      setRestoreError(errText);
      showNotice(errText, 'error');
    } finally {
      setExporting(false);
    }
  };

  // Format shared restore inspection details including checksum & trust distinction
  const formatInspectionModalDetails = (
    inspection: Awaited<ReturnType<typeof inspectBackupFileBeforeRestore>>,
    sourceLabel: string
  ): string => {
    const checksumLine =
      inspection.checksumStatus === 'verified'
        ? 'فحص البصمة (Checksum): متطابق مع آخر نسخة موثوقة محفوظة.'
        : inspection.checksumStatus === 'mismatch'
        ? 'فحص البصمة (Checksum): غير متطابق!'
        : 'فحص البصمة (Checksum): غير متاح مرجعياً لهذا الملف (سيُعتمد فحص بنية SQLite والعلاقات فقط).';
    const olderLine = inspection.isOlderBackup
      ? `تنبيه إصدار أقدم: هذه النسخة من المخطط v${inspection.schemaVersion ?? 'قديم'} — بالمتابعة أنت تؤكد استبدال البيانات الحالية بها.`
      : '';
    const countsLine =
      inspection.totalRecords > 0
        ? `التفاصيل: ${inspection.studentCount} طالب، ${inspection.groupCount} مجموعة، ${inspection.centerCount} سنتر، ${inspection.attendanceCount} حضور، ${inspection.paymentCount} مدفوعات، ${inspection.examCount} امتحان، ${inspection.employeeCount} موظف، ${inspection.payrollCount} مسير راتب.`
        : '';

    return [
      `المصدر: ${sourceLabel}`,
      inspection.summaryText,
      countsLine,
      checksumLine,
      olderLine,
      ...inspection.warnings,
      inspection.trustNote,
      'تحذير: ستستبدل عملية الاستعادة البيانات الحالية بالكامل ببيانات هذه النسخة (بعد حفظ نسخة أمان موثقة للوضع الحالي).',
    ]
      .filter(Boolean)
      .join('\n\n');
  };

  // 2A. Restore directly from the selected Android SAF folder (streaming to native staging, zero Base64)
  const stageAndConfirmSafBackup = async (targetFile: SafBackupFileItem, folderUri: string) => {
    if (pendingSafStagedPathRef.current) {
      const oldPath = pendingSafStagedPathRef.current;
      pendingSafStagedPathRef.current = null;
      await cleanupNativeStagedRestoreFile(oldPath);
    }

    setRestoring(true);
    setRestoreError(null);
    setRestoreMessage(null);
    try {
      const inspection = await inspectSafFolderBackup({
        folderUri,
        documentUri: targetFile.documentUri,
        fileName: targetFile.displayName,
        sizeBytes: targetFile.sizeBytes,
      });

      const stagedPath = inspection.stagedRelativePath;
      if (!stagedPath) {
        throw new Error('تعذر تجهيز ملف النسخة الاحتياطية داخل المساحة المؤقتة الآمنة.');
      }
      pendingSafStagedPathRef.current = stagedPath;
      setRestoring(false);

      const expectedChecksum =
        inspection.checksumStatus === 'verified' ? inspection.checksum ?? null : null;

      setConfirmModal({
        title: `تأكيد استعادة من مجلد SAF (${targetFile.displayName})`,
        message: formatInspectionModalDetails(inspection, 'مجلد النسخ الاحتياطي المحدد (SAF)'),
        confirmLabel: inspection.isOlderBackup
          ? 'أؤكد استعادة هذه النسخة الأقدم الآن'
          : 'تأكيد الاستبدال والاستعادة الآن',
        danger: true,
        onCancel: async () => {
          if (pendingSafStagedPathRef.current === stagedPath) {
            pendingSafStagedPathRef.current = null;
          }
          await cleanupNativeStagedRestoreFile(stagedPath);
        },
        onConfirm: async () => {
          if (pendingSafStagedPathRef.current === stagedPath) {
            pendingSafStagedPathRef.current = null;
          }
          try {
            setRestoring(true);
            setRestoreError(null);
            setRestoreMessage(null);

            const res = await restoreSafFolderStagedBackup(stagedPath, {
              expectedChecksum,
              confirmOlderBackup: inspection.isOlderBackup,
            });
            setRestoreMessage(res.message);
            await loadBackupMeta();
            onSettingsUpdated();
            sound.playEvent('backup');
            showNotice('تمت استعادة قاعدة البيانات من مجلد SAF وفحص سلامتها وحفظها بشكل دائم.');
          } catch (err: any) {
            const msg =
              err?.message || 'فشلت الاستعادة من مجلد SAF؛ تم الحفاظ على البيانات السابقة.';
            setRestoreError(msg);
            showNotice(msg, 'error');
          } finally {
            setRestoring(false);
          }
        },
      });
    } catch (err: any) {
      setRestoring(false);
      const msg =
        err?.message || 'تعذر قراءة أو التحقق من النسخة داخل مجلد SAF؛ لم يُمسّ أي سجل حالي.';
      setRestoreError(msg);
      showNotice(msg, 'error');
      const refreshedPrefs = await getStoragePreferences().catch(() => null);
      if (refreshedPrefs) {
        setStoragePrefs(refreshedPrefs);
        if (!refreshedPrefs.backupFolderPermissionOk) {
          onBackupFolderChanged?.(refreshedPrefs);
        }
      }
    }
  };

  const handleLoadAndRestoreFromSafFolder = async () => {
    if (isBackupOperationInProgress()) {
      showNotice('توجد عملية نسخ احتياطي أو استعادة قيد التنفيذ حالياً. يرجى الانتظار.', 'error');
      return;
    }
    if (!isNative) {
      showNotice('الاستعادة المباشرة من مجلد SAF متاحة داخل تطبيق Android (APK) فقط.', 'error');
      return;
    }
    const folderUri = storagePrefs?.backupFolderUri;
    if (!folderUri || !folderUri.startsWith('content://')) {
      const msg = 'لم يتم اختيار مجلد SAF للنسخ الاحتياطي بعد. اضغط «تغيير مجلد النسخ الاحتياطي» أولاً.';
      setRestoreError(msg);
      showNotice(msg, 'error');
      return;
    }

    setLoadingSafBackups(true);
    setSafBackupsError(null);
    setRestoreError(null);
    setRestoreMessage(null);
    try {
      const listRes = await listSafFolderBackups(folderUri);
      setSafListLoaded(true);
      if (!listRes.success) {
        const msg =
          listRes.error || 'تعذر قراءة قائمة النسخ داخل مجلد النسخ الاحتياطي المحدد.';
        setSafBackups([]);
        setSafBackupsError(msg);
        setRestoreError(msg);
        showNotice(msg, 'error');
        if (listRes.permissionLost) {
          const refreshedPrefs = await getStoragePreferences().catch(() => null);
          if (refreshedPrefs) {
            setStoragePrefs(refreshedPrefs);
            onBackupFolderChanged?.(refreshedPrefs);
          }
        }
        return;
      }

      setSafBackups(listRes.files);
      if (listRes.files.length === 0) {
        const msg = 'لا توجد ملفات نسخ احتياطية صالحة (.db / .sqlite) داخل المجلد المحدد.';
        setSafBackupsError(msg);
        showNotice(msg, 'error');
        return;
      }

      // If single main file exists and is the only entry, inspect it immediately for confirmation
      const mainBackup =
        listRes.files.find((f) => f.displayName === FULL_BACKUP_FILE_NAME) || listRes.files[0];
      if (listRes.files.length === 1 && mainBackup) {
        await stageAndConfirmSafBackup(mainBackup, folderUri);
      }
    } catch (err: any) {
      const msg = err?.message || 'تعذر استعراض النسخ الاحتياطية داخل مجلد SAF.';
      setSafBackupsError(msg);
      setRestoreError(msg);
      showNotice(msg, 'error');
    } finally {
      setLoadingSafBackups(false);
    }
  };

  // 2B. Inspect & Restore Manually Picked External File (separate from SAF folder restore)
  const handleFileSelectedForRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (isBackupOperationInProgress()) {
      showNotice('توجد عملية نسخ احتياطي أو استعادة قيد التنفيذ حالياً. يرجى الانتظار.', 'error');
      return;
    }

    setRestoreError(null);
    setRestoreMessage(null);

    try {
      setRestoring(true);
      const isJson = file.name.toLowerCase().endsWith('.json');
      const content: string | Uint8Array = isJson
        ? await file.text()
        : new Uint8Array(await file.arrayBuffer());

      const trustedChecksum = isJson
        ? null
        : await lookupTrustedBackupChecksum(file.name, file.size);

      // Validate file BEFORE showing confirmation or touching active database
      const inspection = await inspectBackupFileBeforeRestore(content, undefined, {
        expectedChecksum: trustedChecksum,
      });
      setRestoring(false);

      const verifiedChecksum =
        inspection.checksumStatus === 'verified' ? inspection.checksum ?? null : null;

      setConfirmModal({
        title: `تأكيد استعادة ملف خارجي (${file.name})`,
        message: formatInspectionModalDetails(inspection, 'ملف خارجي تم اختياره يدوياً'),
        confirmLabel: inspection.isOlderBackup
          ? 'أؤكد استعادة هذه النسخة الأقدم الآن'
          : 'تأكيد الاستبدال والاستعادة الآن',
        danger: true,
        onConfirm: async () => {
          try {
            setRestoring(true);
            setRestoreError(null);
            setRestoreMessage(null);

            const res = await restoreVerifiedFullDatabaseBackup(content, undefined, {
              expectedChecksum: verifiedChecksum,
              confirmOlderBackup: inspection.isOlderBackup,
            });
            setRestoreMessage(res.message);
            await loadBackupMeta();
            onSettingsUpdated();
            sound.playEvent('backup');
            showNotice('تمت استعادة قاعدة البيانات الكاملة وفحص سلامتها وحفظها بشكل دائم.');
          } catch (err: any) {
            const msg = err?.message || 'فشلت عملية استعادة النسخة الاحتياطية؛ لم تُستبدل البيانات السابقة.';
            setRestoreError(msg);
            showNotice(msg, 'error');
          } finally {
            setRestoring(false);
          }
        },
      });
    } catch (err: any) {
      setRestoring(false);
      const msg = err?.message || 'الملف المختار غير صالح أو تالف ولم يُجرَ أي تعديل على البيانات الحالية.';
      setRestoreError(msg);
      showNotice(msg, 'error');
    }
  };

  // Rollback to safety pre-restore backup
  const handleRollback = () => {
    if (isBackupOperationInProgress()) {
      showNotice('توجد عملية نسخ احتياطي أو استعادة قيد التنفيذ حالياً. يرجى الانتظار.', 'error');
      return;
    }
    setConfirmModal({
      title: 'استرجاع نسخة الأمان السابقة',
      message: 'هل تريد التراجع واستعادة نسخة الأمان التي تم حفظها تلقائياً قبل آخر عملية استعادة؟',
      confirmLabel: 'استرجاع نسخة الأمان',
      danger: false,
      onConfirm: async () => {
        try {
          setRestoring(true);
          const ok = await rollbackToSafetyBackup();
          if (ok) {
            await loadBackupMeta();
            onSettingsUpdated();
            sound.playEvent('backup');
            showNotice('تم التراجع واستعادة نسخة الأمان بنجاح!');
          } else {
            showNotice('لا توجد نسخة أمان سابقة مسجلة.', 'error');
          }
        } catch (err: any) {
          const msg = err?.message || 'تعذر استرجاع نسخة الأمان (قد تكون تالفة أو غير مكتملة).';
          setRestoreError(msg);
          showNotice(msg, 'error');
        } finally {
          setRestoring(false);
        }
      },
    });
  };

  const folderOk = isNative
    ? Boolean(storagePrefs?.backupFolderUri && storagePrefs?.backupFolderPermissionOk)
    : false;
  const folderLabel = isNative
    ? storagePrefs?.backupFolderLabel || 'لم يتم اختيار مجلد بعد'
    : webBrowserFolderName
    ? `مجلد المتصفح فقط: ${webBrowserFolderName}`
    : 'غير متاح في معاينة الويب (يتطلب تثبيت APK)';
  const lastSuccessDate =
    lastSuccess?.completedAt || lastSuccess?.createdAt || schedule.lastBackupAt;
  const lastAttemptFailed =
    lastAttempt?.backupStatus === 'failed' ||
    (lastAttempt && lastAttempt.verificationStatus === 'failed');

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* SECTION 1: EXPORT & RESTORE ACTIONS */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Backup Status & Actions Card */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                النسخ الاحتياطي
              </h3>
            </div>
          </div>

          {/* Explicit Web Preview Limitation Notice */}
          {!isNative && (
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-700/70 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5 leading-relaxed">
              <Smartphone className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{WEB_PREVIEW_BACKUP_NOTICE}</span>
            </div>
          )}

          {/* Honest Backup Folder & Schedule Summary */}
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 shrink-0">
                <FolderOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>المجلد المختار:</span>
              </div>
              <div className="text-left min-w-0">
                <div className="font-bold text-slate-900 dark:text-white truncate">{folderLabel}</div>
                <div
                  className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                    isNative
                      ? folderOk
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {isNative ? (
                    folderOk ? (
                      <>
                        <ShieldCheck className="w-3 h-3" />
                        <span>صلاحية دائمة متاحة ومفحوصة</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-3 h-3" />
                        <span>يتطلب إعادة اختيار المجلد</span>
                      </>
                    )
                  ) : (
                    <>
                      <ShieldAlert className="w-3 h-3" />
                      <span>غير متاح في معاينة الويب (يتطلب تثبيت APK)</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
              <span className="text-slate-600 dark:text-slate-300">حالة الجدولة:</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {formatSchedulerStateLabel(isNative, schedule, storagePrefs, nativeScheduler)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
              <span className="text-slate-600 dark:text-slate-300">آخر نسخة ناجحة:</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {formatArabicDate(lastSuccessDate)}
                {lastSuccess?.fileSize ? ` (${formatStorageBytes(lastSuccess.fileSize)})` : ''}
              </span>
            </div>

            <div className="space-y-1 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">آخر محاولة:</span>
                <span
                  className={`font-bold ${
                    !lastAttempt
                      ? 'text-slate-500 dark:text-slate-400'
                      : lastAttemptFailed
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {!lastAttempt
                    ? 'لا توجد محاولات بعد'
                    : `${formatArabicDate(lastAttempt.completedAt || lastAttempt.createdAt)} · ${
                        lastAttemptFailed ? 'فشلت' : 'نجحت'
                      }`}
                </span>
              </div>
              {lastAttemptFailed && lastAttempt?.errorMessage && (
                <p className="text-[11px] text-red-600 dark:text-red-400 font-bold leading-relaxed">
                  السبب: {lastAttempt.errorMessage}
                </p>
              )}
              {isNative && !folderOk && storagePrefs?.backupFolderError && (
                <p className="text-[11px] text-red-600 dark:text-red-400 font-bold leading-relaxed">
                  {storagePrefs.backupFolderError}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            {/* Primary Action Buttons */}
            <button
              onClick={handleExportSqliteDb}
              disabled={exporting || restoring || isBackupOperationInProgress()}
              className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-md transition active:scale-98 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <HardDrive className="w-4 h-4" />
              <span>{exporting ? 'جاري التحقق والحفظ...' : 'نسخ احتياطي الآن'}</span>
            </button>

            <button
              type="button"
              onClick={handleChangeBackupFolder}
              disabled={changingFolder || exporting || restoring || isBackupOperationInProgress()}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 font-extrabold text-xs transition flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <FolderOpen className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>
                {changingFolder
                  ? 'جاري فتح المجلدات...'
                  : isNative
                  ? 'تغيير مجلد النسخ الاحتياطي'
                  : 'تحديد مجلد تصدير للمتصفح (اختياري)'}
              </span>
            </button>

            {/* Automatic Backup Frequency Selector */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="periodic-backup-frequency"
                  className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>تكرار النسخ التلقائي</span>
                </label>
                <select
                  id="periodic-backup-frequency"
                  value={schedule.enabled ? schedule.frequency : 'disabled'}
                  disabled={savingSchedule}
                  onChange={(e) => handleFrequencyChange(e.target.value as BackupFrequency)}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60"
                >
                  <option value="disabled">{BACKUP_FREQUENCY_LABELS.disabled}</option>
                  <option value="daily">{BACKUP_FREQUENCY_LABELS.daily}</option>
                  <option value="weekly">{BACKUP_FREQUENCY_LABELS.weekly}</option>
                  <option value="monthly">{BACKUP_FREQUENCY_LABELS.monthly}</option>
                  <option value="yearly">{BACKUP_FREQUENCY_LABELS.yearly}</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Restore Card */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                استعادة نسخة احتياطية
              </h3>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            سيتم فحص الملف والتأكد من سلامته قبل الاستبدال، مع حفظ نسخة أمان موثقة للبيانات الحالية قبل تنفيذ الاستعادة.
          </p>

          {/* Primary Native SAF Folder Restore (completely separate from external file picker) */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleLoadAndRestoreFromSafFolder}
              disabled={
                !isNative ||
                exporting ||
                restoring ||
                loadingSafBackups ||
                isBackupOperationInProgress()
              }
              className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-md transition active:scale-98 flex items-center justify-center gap-2 disabled:opacity-55"
            >
              <FolderOpen className="w-4 h-4" />
              <span>
                {loadingSafBackups
                  ? 'جاري قراءة المجلد...'
                  : 'استعادة من مجلد النسخ الاحتياطي المحدد (SAF)'}
              </span>
            </button>

            {!isNative && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 font-bold">
                الاستعادة المباشرة من مجلد SAF متاحة داخل تطبيق Android (APK) فقط.
              </p>
            )}

            {isNative && safBackupsError && (
              <p className="text-[11px] text-red-600 dark:text-red-400 font-bold">
                {safBackupsError}
              </p>
            )}

            {isNative && safListLoaded && safBackups.length > 0 && (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                  النسخ المتاحة داخل المجلد المحدد:
                </div>
                {safBackups.map((item) => (
                  <div
                    key={item.documentUri}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-[11px]"
                  >
                    <div className="min-w-0 text-right">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {item.displayName}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {formatStorageBytes(item.sizeBytes)} ·{' '}
                        {item.lastModifiedMs
                          ? new Date(item.lastModifiedMs).toLocaleString('ar-EG')
                          : 'تاريخ غير معروف'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={exporting || restoring || isBackupOperationInProgress()}
                      onClick={() => {
                        if (storagePrefs?.backupFolderUri) {
                          void stageAndConfirmSafBackup(item, storagePrefs.backupFolderUri);
                        }
                      }}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-60"
                    >
                      فحص واستعادة
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            {/* Hidden File Input for manual external file picker */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".db,.sqlite,.json"
              onChange={handleFileSelectedForRestore}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={exporting || restoring || loadingSafBackups || isBackupOperationInProgress()}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-sm transition active:scale-98 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Upload className="w-4 h-4" />
              <span>
                {restoring ? 'جاري التحقق والاستعادة...' : 'اختيار ملف خارجي يدويًا (.db / .sqlite / .json)'}
              </span>
            </button>
          </div>

          {restoreMessage && (
            <div className="p-3 rounded-xl bg-emerald-100 text-emerald-900 text-xs font-bold flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{restoreMessage}</span>
            </div>
          )}

          {restoreError && (
            <div className="p-3 rounded-xl bg-red-100 text-red-900 text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
              <span>{restoreError}</span>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-500">هل حدث خطأ بعد الاستعادة؟</span>
              <button
                type="button"
                disabled={exporting || restoring || isBackupOperationInProgress()}
                onClick={handleRollback}
                className="text-xs font-bold text-amber-700 dark:text-amber-400 underline disabled:opacity-50"
              >
                التراجع واسترجاع نسخة الأمان
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: TRANSFER TO ANOTHER PHONE STEP-BY-STEP */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2 text-teal-800 dark:text-teal-300">
          <Smartphone className="w-5 h-5" />
          <h3 className="text-base font-extrabold">
            دليل نقل كافة البيانات إلى هاتف محمول آخر (دون الحاجة لإنترنت)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
            <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-teal-700 text-white flex items-center justify-center text-[10px]">1</span>
              <span>على الهاتف القديم:</span>
            </h4>
            <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300 pr-2">
              <li>افتح تطبيق <strong>Al-Edara (الإدارة)</strong>.</li>
              <li>توجه إلى قسم <strong>النسخ الاحتياطي</strong>.</li>
              <li>اضغط على زر <strong>نسخ احتياطي الآن</strong>.</li>
              <li>أرسل الملف <strong>{FULL_BACKUP_FILE_NAME}</strong> من المجلد المختار للهاتف الجديد.</li>
            </ol>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
            <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-amber-600 text-white flex items-center justify-center text-[10px]">2</span>
              <span>على الهاتف الجديد:</span>
            </h4>
            <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300 pr-2">
              <li>ثبت أو افتح تطبيق <strong>Al-Edara (الإدارة)</strong>.</li>
              <li>توجه لقسم النسخ الاحتياطي واضغط <strong>استعادة نسخة احتياطية</strong>.</li>
              <li>اختر الملف الذي استلمته من الهاتف القديم.</li>
              <li>ستظهر لك جميع بيانات الطلاب، الدرجات، الحضور، والماليات فوراً وبدقة 100%.</li>
            </ol>
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-right animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                  confirmModal.danger
                    ? 'bg-red-100 dark:bg-red-950/60 text-red-600'
                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {confirmModal.title}
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {confirmModal.message}
            </p>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmModal.onConfirm;
                  setConfirmModal(null);
                  await fn();
                }}
                className={`flex-1 py-2.5 px-4 rounded-xl text-white font-bold text-xs shadow-sm transition ${
                  confirmModal.danger
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {confirmModal.confirmLabel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const cancelFn = confirmModal.onCancel;
                  setConfirmModal(null);
                  if (cancelFn) {
                    await cancelFn();
                  }
                }}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {notice && (
        <div
          className={`fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl shadow-2xl border flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-200 ${
            notice.type === 'error'
              ? 'bg-red-900 text-white border-red-700/60'
              : 'bg-emerald-900 text-white border-emerald-700/60'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-red-300 shrink-0" />
          ) : (
            <Check className="w-4 h-4 text-emerald-400 stroke-[3] shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
};
