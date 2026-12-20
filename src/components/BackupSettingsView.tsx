import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  Download,
  Upload,
  Lock,
  RefreshCw,
  Database,
  Smartphone,
  AlertTriangle,
  CheckCircle,
  FileCode,
  HardDrive,
  KeyRound,
  RotateCcw,
  FolderOpen,
  Link2,
  Unlink,
  Check,
} from 'lucide-react';
import { TeacherSettings } from '../types';
import {
  exportSqliteBinary,
  exportCompleteBackupArchive,
  restoreCompleteBackup,
  getDatabaseIntegrityStatus,
  rollbackToSafetyBackup,
  forcePersistDatabase,
  getPermanentStorageStatus,
  linkNewDeviceFile,
  linkExistingDeviceFile,
  requestDeviceFilePermission,
  unlinkDeviceFile,
  type PermanentStorageStatus,
} from '../db/sqlite';
import { saveExportedFile } from '../services/exportFolderService';
import { sound } from '../services/soundService';
import { ExportFolderControl } from './common/ExportFolderControl';

interface BackupSettingsViewProps {
  teacher: TeacherSettings;
  onSettingsUpdated: () => void;
}

export const BackupSettingsView: React.FC<BackupSettingsViewProps> = ({
  onSettingsUpdated,
}) => {
  const [integrityStatus, setIntegrityStatus] = useState<any>(null);
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Backup Password
  const [backupPassword, setBackupPassword] = useState('');
  const [restorePasswordInput, setRestorePasswordInput] = useState('');

  const [storageStatus, setStorageStatus] = useState<PermanentStorageStatus | null>(null);
  const [linkingFile, setLinkingFile] = useState(false);

  // In-app notice & confirmation modal (replaces native alert/confirm)
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const showNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setNotice({ text, type });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  const checkIntegrity = async (withVisualSpin = false) => {
    try {
      setCheckingIntegrity(true);
      const minSpinDelay = withVisualSpin
        ? new Promise<void>((resolve) => window.setTimeout(resolve, 750))
        : Promise.resolve();
      const [res, sStatus] = await Promise.all([
        getDatabaseIntegrityStatus(),
        getPermanentStorageStatus(),
        minSpinDelay,
      ]);
      setIntegrityStatus(res);
      setStorageStatus(sStatus);
      if (withVisualSpin) {
        showNotice('تم فحص وتحديث حالة قاعدة البيانات بنجاح.');
      }
    } catch (e) {
      console.error(e);
    } finally {
      setCheckingIntegrity(false);
    }
  };

  useEffect(() => {
    checkIntegrity();
  }, []);

  const handleLinkNewDeviceFile = async () => {
    try {
      setLinkingFile(true);
      const res = await linkNewDeviceFile();
      await checkIntegrity();
      sound.playEvent('save_files');
      showNotice(
        `تم ربط وحفظ ملف قاعدة البيانات الدائم على جهازك (${res.fileName}) — سيتم حفظ كل تعديل تلقائياً بداخله.`
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showNotice(err?.message || 'تعذر ربط الملف على الجهاز', 'error');
      }
    } finally {
      setLinkingFile(false);
    }
  };

  const handleLinkExistingDeviceFile = async () => {
    try {
      setLinkingFile(true);
      const res = await linkExistingDeviceFile(true);
      await checkIntegrity();
      onSettingsUpdated();
      sound.playEvent('save_files');
      showNotice(
        res.loadedFromDisk
          ? `تم فتح واستعادة قاعدة البيانات الدائمة من الملف "${res.fileName}" وربطه للمزامنة التلقائية المستمرة.`
          : `تم ربط الملف "${res.fileName}" وحفظ البيانات الحالية فيه تلقائياً.`
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showNotice(err?.message || 'تعذر فتح الملف من الجهاز', 'error');
      }
    } finally {
      setLinkingFile(false);
    }
  };

  const handleReconnectDeviceFile = async () => {
    const granted = await requestDeviceFilePermission();
    await checkIntegrity();
    if (granted) {
      sound.playEvent('save_files');
      showNotice('تم تفعيل الكتابة التلقائية المباشرة في ملف الجهاز بنجاح.');
    }
  };

  const handleUnlinkDeviceFile = () => {
    setConfirmModal({
      title: 'فك ارتباط ملف المزامنة المباشرة',
      message: 'هل تريد فك ارتباط ملف المزامنة المباشرة على الجهاز؟ ستظل كافة بياناتك محفوظة في قاعدة البيانات الدائمة على الجهاز.',
      confirmLabel: 'فك الارتباط',
      danger: true,
      onConfirm: async () => {
        await unlinkDeviceFile();
        await checkIntegrity();
        showNotice('تم فك ارتباط الملف المباشر مع بقاء قاعدة البيانات الدائمة نشطة.');
      },
    });
  };

  const handleForceSyncAll = async () => {
    try {
      setCheckingIntegrity(true);
      const minSpinDelay = new Promise<void>((resolve) => window.setTimeout(resolve, 750));
      const [, [res, sStatus]] = await Promise.all([
        forcePersistDatabase(),
        Promise.all([getDatabaseIntegrityStatus(), getPermanentStorageStatus()]),
        minSpinDelay,
      ]);
      setIntegrityStatus(res);
      setStorageStatus(sStatus);
      sound.playEvent('backup');
      showNotice('تم حفظ ومزامنة كافة البيانات بنجاح على ملفات التخزين الدائمة.');
    } catch (err: any) {
      showNotice('خطأ أثناء المزامنة: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setCheckingIntegrity(false);
    }
  };

  // 1. Export Real SQLite Database (.db binary) inside user-selected folder
  const handleExportSqliteDb = async () => {
    try {
      setExporting(true);
      const bytes = await exportSqliteBinary();
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `Al_Edara_Backup_${dateStr}.db`;

      const blob = new Blob([bytes as any], { type: 'application/x-sqlite3' });
      const res = await saveExportedFile(blob, filename);
      if (res.cancelled) return;

      await checkIntegrity();
      sound.playEvent('backup');
      showNotice(
        res.folderName
          ? `تم تصدير قاعدة بيانات SQLite (${filename}) بحجم ${(bytes.length / 1024).toFixed(1)} كيلوبايت داخل مجلد "${res.folderName}" بنجاح.`
          : `تم تصدير قاعدة بيانات SQLite (${filename}) بحجم ${(bytes.length / 1024).toFixed(1)} كيلوبايت بنجاح.`
      );
    } catch (err: any) {
      showNotice('خطأ أثناء تصدير ملف SQLite: ' + err.message, 'error');
    } finally {
      setExporting(false);
    }
  };

  // 2. Export Encrypted / Complete JSON Backup Archive inside user-selected folder
  const handleExportJsonArchive = async () => {
    try {
      setExporting(true);
      const jsonStr = await exportCompleteBackupArchive(backupPassword || undefined);
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `Al_Edara_Archive_${dateStr}.json`;

      const blob = new Blob([jsonStr], { type: 'application/json' });
      const res = await saveExportedFile(blob, filename);
      if (res.cancelled) return;

      await checkIntegrity();
      sound.playEvent('backup');
      showNotice(
        res.folderName
          ? `تم تصدير الأرشيف الاحتياطي الشامل (${filename}) ${backupPassword ? 'مشفراً بكلمة مرور' : 'بدون تشفير'} داخل مجلد "${res.folderName}".`
          : `تم تصدير الأرشيف الاحتياطي الشامل (${filename}) ${backupPassword ? 'مشفراً بكلمة مرور' : 'بدون تشفير'}.`
      );
    } catch (err: any) {
      showNotice('خطأ في تصدير الأرشيف: ' + err.message, 'error');
    } finally {
      setExporting(false);
    }
  };

  // 3. Restore Selected Backup File
  const handleFileSelectedForRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setConfirmModal({
      title: 'تأكيد استعادة النسخة الاحتياطية',
      message: `هل أنت متأكد من استعادة النسخة الاحتياطية من الملف "${file.name}"؟ سيقوم النظام بأخذ نسخة أمان تلقائية للبيانات الحالية قبل الاستبدال.`,
      confirmLabel: 'استعادة الآن',
      danger: false,
      onConfirm: async () => {
        try {
          setRestoring(true);
          setRestoreError(null);
          setRestoreMessage(null);

          const isJson = file.name.endsWith('.json');
          if (isJson) {
            const text = await file.text();
            const res = await restoreCompleteBackup(text, restorePasswordInput || undefined);
            setRestoreMessage(res.message);
          } else {
            const arrayBuffer = await file.arrayBuffer();
            const bytes = new Uint8Array(arrayBuffer);
            const res = await restoreCompleteBackup(bytes);
            setRestoreMessage(res.message);
          }

          await checkIntegrity();
          onSettingsUpdated();
          sound.playEvent('backup');
          showNotice('تمت استعادة النسخة الاحتياطية وحفظها بشكل دائم على الجهاز.');
        } catch (err: any) {
          setRestoreError(err.message || 'فشلت عملية استعادة النسخة الاحتياطية');
        } finally {
          setRestoring(false);
        }
      },
    });
  };

  // Rollback to safety pre-restore backup
  const handleRollback = () => {
    setConfirmModal({
      title: 'استرجاع نسخة الأمان السابقة',
      message: 'هل تريد التراجع واستعادة نسخة الأمان التي تم حفظها تلقائياً قبل آخر عملية استعادة؟',
      confirmLabel: 'استرجاع نسخة الأمان',
      danger: false,
      onConfirm: async () => {
        const ok = await rollbackToSafetyBackup();
        if (ok) {
          await checkIntegrity();
          onSettingsUpdated();
          sound.playEvent('backup');
          showNotice('تم التراجع واستعادة نسخة الأمان بنجاح!');
        } else {
          showNotice('لا توجد نسخة أمان سابقة مسجلة.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-teal-700" />
            <span>النسخ الاحتياطي وإدارة قاعدة بيانات SQLite</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            نظام قاعدة البيانات المحلية الدائمة، تصدير واستيراد ملفات .db، ونقل البيانات بين الهواتف
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => checkIntegrity(true)}
            disabled={checkingIntegrity}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 text-xs font-bold transition active:scale-95 disabled:opacity-75"
          >
            <RefreshCw className={`w-4 h-4 ${checkingIntegrity ? 'animate-spin text-teal-600 dark:text-teal-400' : ''}`} />
            <span>فحص سلامة قاعدة البيانات</span>
          </button>
        </div>
      </div>

      {/* Database Integrity & Live Metrics */}
      <div className="bg-gradient-to-r from-teal-800 to-teal-900 text-white p-6 rounded-3xl shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
              <Database className="w-6 h-6 text-teal-200" />
            </div>
            <div>
              <span className="text-teal-200 text-xs font-semibold">حالة محرك قاعدة البيانات</span>
              <h2 className="text-lg font-extrabold">محرك SQLite الحقيقي (مدمج محلياً 100%)</h2>
              <p className="text-teal-100 text-xs mt-0.5">
                {integrityStatus?.statusText || 'جاري الفحص...'}
              </p>
            </div>
          </div>

          <div className="text-left">
            <span className="text-teal-200 text-xs">حجم ملف قاعدة البيانات على الهاتف:</span>
            <div className="text-xl font-mono font-bold mt-0.5">
              {integrityStatus ? `${(integrityStatus.sizeBytes / 1024).toFixed(1)} KB` : '—'}
            </div>
          </div>
        </div>

        {/* Counts Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-3 border-t border-teal-700/50 text-center text-xs">
          <div className="p-2 rounded-xl bg-white/5">
            <span className="text-teal-200 text-[10px]">الطلاب</span>
            <div className="font-extrabold text-sm">{integrityStatus?.studentCount ?? 0}</div>
          </div>
          <div className="p-2 rounded-xl bg-white/5">
            <span className="text-teal-200 text-[10px]">السناتر</span>
            <div className="font-extrabold text-sm">{integrityStatus?.centerCount ?? 0}</div>
          </div>
          <div className="p-2 rounded-xl bg-white/5">
            <span className="text-teal-200 text-[10px]">المجموعات</span>
            <div className="font-extrabold text-sm">{integrityStatus?.groupCount ?? 0}</div>
          </div>
          <div className="p-2 rounded-xl bg-white/5">
            <span className="text-teal-200 text-[10px]">سجلات الحضور</span>
            <div className="font-extrabold text-sm">{integrityStatus?.attendanceCount ?? 0}</div>
          </div>
          <div className="p-2 rounded-xl bg-white/5">
            <span className="text-teal-200 text-[10px]">الإيصالات</span>
            <div className="font-extrabold text-sm">{integrityStatus?.paymentCount ?? 0}</div>
          </div>
          <div className="p-2 rounded-xl bg-white/5">
            <span className="text-teal-200 text-[10px]">الامتحانات</span>
            <div className="font-extrabold text-sm">{integrityStatus?.examCount ?? 0}</div>
          </div>
        </div>
      </div>

      {/* SECTION 0: PERMANENT FILE STORAGE ON DEVICE */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-emerald-200 dark:border-emerald-900/60 p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <HardDrive className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                التخزين الدائم على الجهاز الشخصي (حفظ فوري غير مؤقت)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {storageStatus?.nativeAndroid?.isNative
                  ? 'جميع البيانات تُحفظ مباشرة في قاعدة بيانات SQLite الأصلية (WAL Mode) داخل ذاكرة تطبيق Android المحمية وتبقى بعد إغلاق التطبيق بالقوة أو إعادة تشغيل الهاتف.'
                  : 'جميع البيانات تُحفظ فورياً ودائماً في ملفات الجهاز الشخصي (IndexedDB + OPFS + ملف القرص المحلي) ولا تُمسح عند إغلاق المتصفح أو إعادة التشغيل'}
              </p>
              {storageStatus?.lastSavedIso && (
                <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                  آخر حفظ دائم على الجهاز:{' '}
                  {new Date(storageStatus.lastSavedIso).toLocaleString('ar-EG')}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleForceSyncAll}
            disabled={checkingIntegrity}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs transition active:scale-95 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingIntegrity ? 'animate-spin' : ''}`} />
            <span>{storageStatus?.nativeAndroid?.isNative ? 'تثبيت WAL ومزامنة الآن' : 'حفظ ومزامنة الآن'}</span>
          </button>
        </div>

        {/* Active Storage Layers Grid */}
        {storageStatus?.nativeAndroid?.isNative ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-800 dark:text-slate-200">
                  SQLite الأصلية على Android
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {storageStatus.nativeAndroid.exists ? 'WAL نشط ودائم' : 'جاهز'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {storageStatus.nativeAndroid.filePath}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-800 dark:text-slate-200">
                  الكتابة الذرية والأمان
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  محمي 100%
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                يُنشئ التطبيق نسخة أمان تلقائية قبل أي استعادة لبياناتك.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-teal-50/60 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-teal-900 dark:text-teal-200">
                  ملفات الأقسام الدائمة (15 قسم)
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  محفوظة داخلياً
                </span>
              </div>
              <p className="text-[11px] text-teal-800 dark:text-teal-300 truncate">
                al_edara_db/بيانات_الأقسام
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {/* 1. Host Disk File / Personal Device IndexedDB */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-800 dark:text-slate-200">
                  {storageStatus?.serverFile.reachable ? 'ملف القرص المحلي (.db)' : 'قاعدة البيانات الدائمة (IndexedDB)'}
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {storageStatus?.serverFile.exists
                    ? 'متصل ومحفوظ دائماً'
                    : storageStatus?.serverFile.reachable
                    ? 'جاهز للحفظ'
                    : 'محفوظ دائماً على جهازك'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {storageStatus?.serverFile.reachable
                  ? storageStatus.serverFile.filePath || 'data/al_edara_database.db'
                  : 'تخزين محلي دائم لا يُمسح عند إغلاق المتصفح'}
              </p>
            </div>

            {/* 2. Browser OPFS + Persistent Storage */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-800 dark:text-slate-200">ملفات المتصفح الدائمة (OPFS)</span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {storageStatus?.browserPersisted ? 'محمي ودائم 100%' : 'مفعّل محلياً'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                {storageStatus?.opfsAvailable ? 'نظام الملفات المحلي الخاص + IndexedDB نشط' : 'IndexedDB نشط'}
              </p>
            </div>

            {/* 3. Direct User Device File Link */}
            <div className="p-3.5 rounded-2xl bg-teal-50/60 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-teal-900 dark:text-teal-200">ملف مرتبط مباشرة بجهازك</span>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                  storageStatus?.linkedDeviceFile.linked && storageStatus.linkedDeviceFile.permission === 'granted'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : storageStatus?.linkedDeviceFile.linked
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}>
                  {storageStatus?.linkedDeviceFile.linked
                    ? (storageStatus.linkedDeviceFile.permission === 'granted' ? 'مزامنة تلقائية نشطة' : 'بحاجة لتأكيد الصلاحية')
                    : 'غير مرتبط بعد'}
                </span>
              </div>
              <p className="text-[11px] text-teal-800 dark:text-teal-300 truncate">
                {storageStatus?.linkedDeviceFile.linked
                  ? `الملف: ${storageStatus.linkedDeviceFile.fileName}`
                  : 'اختر مجلداً على جهازك لحفظ نسخة تلقائية فيه مع كل تعديل'}
              </p>
            </div>
          </div>
        )}

        {/* Device File Direct Link Controls */}
        {storageStatus?.linkedDeviceFile.supported && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleLinkNewDeviceFile}
              disabled={linkingFile}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition active:scale-95"
            >
              <Link2 className="w-4 h-4" />
              <span>إنشاء وربط ملف قاعدة بيانات دائم على جهازك (.db)</span>
            </button>

            <button
              type="button"
              onClick={handleLinkExistingDeviceFile}
              disabled={linkingFile}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 text-slate-800 text-xs font-bold transition active:scale-95"
            >
              <FolderOpen className="w-4 h-4 text-amber-600" />
              <span>ربط وفتح ملف (.db) موجود على الجهاز</span>
            </button>

            {storageStatus?.linkedDeviceFile.linked && storageStatus.linkedDeviceFile.permission !== 'granted' && (
              <button
                type="button"
                onClick={handleReconnectDeviceFile}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition active:scale-95"
              >
                <CheckCircle className="w-4 h-4" />
                <span>تفعيل صلاحية الكتابة التلقائية للملف</span>
              </button>
            )}

            {storageStatus?.linkedDeviceFile.linked && (
              <button
                type="button"
                onClick={handleUnlinkDeviceFile}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold transition"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>فك الارتباط</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* SECTION 1: EXPORT & RESTORE ACTIONS */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Export Card */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                تصدير نسخة احتياطية كاملة (Export)
              </h3>
              <p className="text-xs text-slate-500">
                حفظ قاعدة البيانات بالكامل كملف مستقل على الهاتف
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            يحتوي ملف النسخة الاحتياطية على جميع بيانات الطلاب، المجموعات، السناتر، سجلات الحضور
            الدقيقة، الدرجات، وكافة الإيصالات المالية والإعدادات.
          </p>

          <ExportFolderControl />

          <div className="space-y-2 pt-2">
            {/* Primary Action Button: Export Complete SQLite .db */}
            <button
              onClick={handleExportSqliteDb}
              disabled={exporting}
              className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-md transition active:scale-98 flex items-center justify-center gap-2"
            >
              <HardDrive className="w-4 h-4" />
              <span>{exporting ? 'جاري تجهيز وتصدير SQLite...' : 'تصدير نسخة احتياطية كاملة (.db)'}</span>
            </button>

            {/* Optional encrypted archive export */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                كلمة مرور اختيارية لتشفير ملف النسخة الاحتياطية:
              </label>
              <div className="flex gap-2">
                <input
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  type="password"
                  value={backupPassword}
                  onChange={(e) => setBackupPassword(e.target.value)}
                  placeholder="اترك فارغاً لتصدير بدون تشفير..."
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
                />
                <button
                  onClick={handleExportJsonArchive}
                  disabled={exporting}
                  className="px-3 py-1.5 rounded-xl border border-teal-700 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-xs font-bold whitespace-nowrap"
                >
                  تصدير أرشيف JSON
                </button>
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
                استعادة نسخة احتياطية (Restore)
              </h3>
              <p className="text-xs text-slate-500">
                استيراد ملف قاعدة بيانات .db أو .json لاستعادة كافة السجلات
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            يقوم النظام بفحص سلامة الملف والتحقق من عدم تلفه قبل الاستبدال، ويأخذ نسخة أمان احتياطية
            تلقائية لمنع أي فقدان مفاجئ للبيانات.
          </p>

          {/* Hidden File Input */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".db,.sqlite,.json"
            onChange={handleFileSelectedForRestore}
            className="hidden"
          />

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
              إذا كانت النسخة مشفرة، اكتب كلمة المرور:
            </label>
            <input
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              type="password"
              value={restorePasswordInput}
              onChange={(e) => setRestorePasswordInput(e.target.value)}
              placeholder="كلمة مرور فك التشفير..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs mb-2"
            />
          </div>

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={restoring}
            className="w-full py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-md transition active:scale-98 flex items-center justify-center gap-2"
          >
            <Upload className="w-4 h-4" />
            <span>{restoring ? 'جاري التحقق والاستعادة...' : 'استعادة نسخة احتياطية كاملة (اختيار ملف)'}</span>
          </button>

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
                onClick={handleRollback}
                className="text-xs font-bold text-amber-700 dark:text-amber-400 underline"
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
              <li>توجه إلى قسم <strong>النسخ الاحتياطي والإعدادات</strong>.</li>
              <li>اضغط على زر <strong>تصدير نسخة احتياطية كاملة (.db)</strong>.</li>
              <li>أرسل الملف الناتج عبر البلوتوث، وصلة USB، أو شير إت للهاتف الجديد.</li>
            </ol>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
            <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-amber-600 text-white flex items-center justify-center text-[10px]">2</span>
              <span>على الهاتف الجديد:</span>
            </h4>
            <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300 pr-2">
              <li>ثبت أو افتح تطبيق <strong>Al-Edara (الإدارة)</strong>.</li>
              <li>توجه لقسم النسخ الاحتياطي واضغط <strong>استعادة نسخة احتياطية كاملة</strong>.</li>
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
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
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
                onClick={() => setConfirmModal(null)}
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
