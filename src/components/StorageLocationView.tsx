import React, { useEffect, useState } from 'react';
import {
  FolderCheck,
  FolderPlus,
  Database,
  ShieldCheck,
  RefreshCw,
  CheckCircle,
  AlertTriangle,
  Unlink,
  Check,
  Users,
  UserCheck,
  CreditCard,
  Award,
  MessageSquare,
  Volume2,
  FileSpreadsheet,
  Building2,
  Download,
  Layers,
  FileText,
  Calendar,
  BookOpen,
  User,
  Shield,
  Settings,
} from 'lucide-react';
import {
  APP_EXPORT_SUBFOLDER,
  APP_FOLDER_DB_FILENAME,
  APP_FOLDER_NAME,
  APP_SECTIONS_SUBFOLDER,
  LinkAppFolderResult,
  SectionStorageFileInfo,
  StorageAuditSummary,
  commitCurrentDbToAppFolder,
  exportSqliteBinary,
  forcePersistDatabase,
  getAppExportSubfolderHandleIfGranted,
  getStorageAuditSummary,
  linkAppStorageFolder,
  requestAppFolderPermission,
  restoreDbFromLinkedAppFolder,
  unlinkAppStorageFolder,
} from '../db/sqlite';
import {
  clearSelectedExportDirectory,
  getExportFolderState,
  isRunningInIframe,
  saveExportedFile,
  setExportDirectoryHandle,
  subscribeExportFolder,
  type ExportFolderState,
} from '../services/exportFolderService';
import { sound } from '../services/soundService';

interface StorageLocationViewProps {
  onSettingsUpdated: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const StorageLocationView: React.FC<StorageLocationViewProps> = ({
  onSettingsUpdated,
}) => {
  const [audit, setAudit] = useState<StorageAuditSummary | null>(null);
  const [exportState, setExportState] = useState<ExportFolderState>(() =>
    getExportFolderState()
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(
    null
  );
  const [pendingExistingFolder, setPendingExistingFolder] =
    useState<LinkAppFolderResult | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const showNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setNotice({ text, type });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const refreshAudit = async (withVisualToast = false) => {
    try {
      setLoading(true);
      const minDelay = withVisualToast
        ? new Promise<void>((resolve) => window.setTimeout(resolve, 550))
        : Promise.resolve();
      const [summary] = await Promise.all([getStorageAuditSummary(), minDelay]);
      setAudit(summary);
      if (withVisualToast) {
        sound.playEvent('settings_save');
        showNotice(
          summary.sessionStorageItemsCount === 0 && summary.allDataPermanent
            ? 'تم الفحص: جميع بيانات البرنامج محفوظة بشكل دائم 100% ولا يوجد أي تخزين مؤقت.'
            : 'تم تحديث فحص أماكن التخزين الدائمة.'
        );
      }
    } catch (err: any) {
      showNotice(err?.message || 'تعذر فحص حالة التخزين', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshAudit(false);
    const unsub = subscribeExportFolder(setExportState);
    const handleSyncRefresh = () => {
      void refreshAudit(false);
    };
    window.addEventListener('al-edara-db-synced', handleSyncRefresh);
    return () => {
      unsub();
      window.removeEventListener('al-edara-db-synced', handleSyncRefresh);
    };
  }, []);

  const handleLinkAppFolder = async () => {
    try {
      setBusy(true);
      const res = await linkAppStorageFolder();
      if (res.exportSubfolderHandle) {
        await setExportDirectoryHandle(res.exportSubfolderHandle);
      }
      await refreshAudit(false);

      if (res.existingDbFound) {
        setPendingExistingFolder(res);
      } else {
        sound.playEvent('save_files');
        showNotice(
          `تم فتح/إنشاء مجلد "${res.folderName}" على جهازك وبدأت المزامنة التلقائية عبر الملف ${res.dbFileName}.`
        );
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showNotice(err?.message || 'تعذر فتح مجلد البرنامج على الجهاز', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFromExistingFolder = async () => {
    if (!pendingExistingFolder) return;
    try {
      setBusy(true);
      const res = await restoreDbFromLinkedAppFolder();
      setPendingExistingFolder(null);
      await refreshAudit(false);
      onSettingsUpdated();
      sound.playEvent('backup');
      showNotice(res.message);
    } catch (err: any) {
      showNotice(err?.message || 'تعذر استعادة البيانات من المجلد', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOverwriteFolderWithCurrent = async () => {
    if (!pendingExistingFolder) return;
    try {
      setBusy(true);
      await commitCurrentDbToAppFolder();
      setPendingExistingFolder(null);
      await refreshAudit(false);
      sound.playEvent('save_files');
      showNotice(
        `تم حفظ بياناتك الحالية داخل مجلد "${pendingExistingFolder.folderName}" (مع حفظ نسخة احتياطية من الملف السابق).`
      );
    } catch (err: any) {
      showNotice(err?.message || 'تعذر الكتابة داخل المجلد', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReconnectFolderPermission = async () => {
    try {
      setBusy(true);
      const granted = await requestAppFolderPermission();
      if (granted) {
        const subHandle = await getAppExportSubfolderHandleIfGranted();
        if (subHandle) {
          await setExportDirectoryHandle(subHandle);
        }
      }
      await refreshAudit(false);
      if (granted) {
        sound.playEvent('save_files');
        showNotice('تم تفعيل الصلاحية — كل عمليات التسجيل تُحفظ الآن تلقائياً داخل مجلد البرنامج.');
      } else {
        showNotice('لم يتم تفعيل الصلاحية بعد. اضغط على الزر ومنح السماح بالكتابة.', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleForceSyncNow = async () => {
    try {
      setBusy(true);
      await forcePersistDatabase();
      await refreshAudit(false);
      sound.playEvent('backup');
      showNotice('تم حفظ ومزامنة كافة البيانات فوراً عبر جميع مسارات التخزين الدائمة.');
    } catch (err: any) {
      showNotice(err?.message || 'تعذر المزامنة الآن', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmUnlink = async () => {
    try {
      setBusy(true);
      await unlinkAppStorageFolder();
      if (exportState.folderName === APP_EXPORT_SUBFOLDER) {
        await clearSelectedExportDirectory();
      }
      setConfirmUnlink(false);
      await refreshAudit(false);
      showNotice('تم فك ربط مجلد البرنامج مع استمرار الحفظ الدائم في ملفات المتصفح والقرص.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDbCopy = async () => {
    try {
      setBusy(true);
      const bytes = await exportSqliteBinary();
      const blob = new Blob([bytes as any], { type: 'application/x-sqlite3' });
      const res = await saveExportedFile(blob, APP_FOLDER_DB_FILENAME);
      if (res.cancelled) return;
      sound.playEvent('save_files');
      showNotice(`تم حفظ نسخة من ملف قاعدة البيانات (${APP_FOLDER_DB_FILENAME}) على جهازك بنجاح.`);
    } catch (err: any) {
      showNotice(err?.message || 'تعذر حفظ نسخة الملف', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSectionFile = async (section: SectionStorageFileInfo) => {
    try {
      setBusy(true);
      const blob = new Blob([section.contentJson], { type: 'application/json;charset=utf-8' });
      const res = await saveExportedFile(blob, section.fileName);
      if (res.cancelled) return;
      sound.playEvent('save_files');
      showNotice(`تم حفظ ملف قسم "${section.sectionTitle}" (${section.fileName}) على جهازك بنجاح.`);
    } catch (err: any) {
      showNotice(err?.message || 'تعذر حفظ ملف القسم', 'error');
    } finally {
      setBusy(false);
    }
  };

  const folderStatus = audit?.storageStatus.linkedAppFolder;
  const nativeAndroid = audit?.storageStatus.nativeAndroid;
  const isNativeApk = Boolean(nativeAndroid?.isNative);
  const folderReady = Boolean(folderStatus?.linked && folderStatus?.permission === 'granted');
  const inIframe = !isNativeApk && isRunningInIframe();

  const SECTION_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
    dashboard: Layers,
    students: Users,
    attendance: UserCheck,
    payments: CreditCard,
    exams: Award,
    report: FileText,
    centers: Building2,
    schedule: Calendar,
    subjects: BookOpen,
    whatsapp: MessageSquare,
    'teacher-profile': User,
    'staff-team': Shield,
    sounds: Volume2,
    'files-backup': FileSpreadsheet,
    'system-storage': Settings,
  };

  const sectionFilesList = audit?.sectionFiles || [];
  const totalSectionFilesCount = sectionFilesList.length;

  return (
    <div
      className="space-y-6 max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right"
      dir="rtl"
    >
      {/* Page Header */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            <FolderCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              مكان التخزين الدائم على الجهاز الشخصي
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              معرفة مسارات حفظ كل عملية بالبرنامج وربط مجلد باسم البرنامج لإتمام كافة التسجيلات بداخله
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading || busy}
          onClick={() => refreshAudit(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs transition active:scale-95 disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw
            className={`w-4 h-4 ${loading ? 'animate-spin text-teal-600 dark:text-teal-400' : ''}`}
          />
          <span>فحص وتحديث حالة التخزين</span>
        </button>
      </div>

      {/* Permanent Storage Audit Summary */}
      <div className="bg-gradient-to-l from-teal-800 to-emerald-900 text-white rounded-3xl p-5 sm:p-6 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6 text-emerald-200" />
            </div>
            <div>
              <span className="text-[11px] font-bold text-emerald-200">
                نتيجة فحص نظام التخزين في البرنامج
              </span>
              <h2 className="text-base sm:text-lg font-extrabold">
                {audit?.allDataPermanent
                  ? 'جميع عمليات التخزين دائمة 100% على جهازك الشخصي (لا يوجد تخزين مؤقت)'
                  : 'جاري فحص حالة قواعد البيانات المحلية...'}
              </h2>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-black/20 border border-white/15 text-xs font-extrabold whitespace-nowrap">
            <CheckCircle className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>
              التخزين المؤقت (Session): {audit?.sessionStorageItemsCount ?? 0} سجلات مؤقتة
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-white/15 text-xs">
          <div className="p-3 rounded-2xl bg-white/10">
            <span className="text-emerald-200 text-[11px] block">حجم قاعدة البيانات</span>
            <strong className="text-sm font-mono mt-0.5 block">
              {formatBytes(audit?.integrity.sizeBytes)}
            </strong>
          </div>
          <div className="p-3 rounded-2xl bg-white/10">
            <span className="text-emerald-200 text-[11px] block">إجمالي الطلاب / السجلات</span>
            <strong className="text-sm mt-0.5 block">
              {audit?.integrity.studentCount ?? 0} طالب ·{' '}
              {(audit?.integrity.attendanceCount ?? 0) +
                (audit?.integrity.paymentCount ?? 0) +
                (audit?.integrity.examCount ?? 0)}{' '}
              عملية
            </strong>
          </div>
          <div className="p-3 rounded-2xl bg-white/10">
            <span className="text-emerald-200 text-[11px] block">
              {isNativeApk ? 'ذاكرة تطبيق Android الدائمة' : 'حماية المتصفح الدائمة'}
            </span>
            <strong className="text-sm mt-0.5 block">
              {isNativeApk
                ? nativeAndroid?.exists
                  ? 'محفوظة داخليًا ومستقلة عن Chrome'
                  : 'تخزين Android الداخلي نشط'
                : audit?.storageStatus.browserPersisted
                ? 'محمي ودائم'
                : 'IndexedDB + OPFS نشط'}
            </strong>
          </div>
          <div className="p-3 rounded-2xl bg-white/10">
            <span className="text-emerald-200 text-[11px] block">آخر حفظ تلقائي</span>
            <strong className="text-xs mt-0.5 block truncate">
              {audit?.storageStatus.lastSavedIso
                ? new Date(audit.storageStatus.lastSavedIso).toLocaleString('ar-EG')
                : 'مُحدّث الآن'}
            </strong>
          </div>
        </div>
      </div>

      {/* Primary Card: Program-Named Folder on Personal Device */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-teal-600/30 dark:border-teal-700/50 p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <FolderPlus className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                  مجلد البرنامج على جهازك الشخصي ({APP_FOLDER_NAME})
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold ${
                    folderReady
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : folderStatus?.linked
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {folderReady
                    ? 'متصل — كل التسجيلات تتم خلال هذا المجلد'
                    : folderStatus?.linked
                    ? 'بحاجة لتأكيد الصلاحية'
                    : 'غير محدد بعد'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                عند فتح أو تحديد مكان على جهازك، يتم إنشاء/فتح مجلد باسم{' '}
                <strong className="text-teal-700 dark:text-teal-300">{APP_FOLDER_NAME}</strong>،
                ويتم حفظ ملف قاعدة البيانات الرئيسي{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px]">
                  {APP_FOLDER_DB_FILENAME}
                </code>{' '}
                ومجلد{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                  {APP_EXPORT_SUBFOLDER}
                </code>{' '}
                بداخله، بحيث تمر جميع عمليات التسجيل والتعديل والتصدير مباشرة خلال هذا المجلد.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleForceSyncNow}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition active:scale-95 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            <span>حفظ ومزامنة فورية الآن</span>
          </button>
        </div>

        {/* Folder Tree Preview Box */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-extrabold text-slate-900 dark:text-white">
              <FolderCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>هيكل المجلد الفعلي على جهازك:</span>
            </div>
            {folderStatus?.lastModifiedIso && (
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                آخر كتابة داخل المجلد:{' '}
                {new Date(folderStatus.lastModifiedIso).toLocaleString('ar-EG')} (
                {formatBytes(folderStatus.fileSizeBytes)})
              </span>
            )}
          </div>

          <div className="font-mono text-[11px] sm:text-xs bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 rounded-xl p-3 space-y-1.5 text-slate-700 dark:text-slate-200">
            <div className="flex items-center gap-2 font-bold text-teal-800 dark:text-teal-300">
              <span>📁</span>
              <span>{folderStatus?.folderName || APP_FOLDER_NAME}</span>
            </div>
            <div className="pr-5 flex items-center justify-between gap-2">
              <span>├── 🗄️ {APP_FOLDER_DB_FILENAME} (قاعدة البيانات الموحدة الشاملة)</span>
              <span className="text-[10px] font-sans font-bold text-slate-500">
                {folderReady ? 'مزامنة تلقائية نشطة' : 'جاهز عند الربط'}
              </span>
            </div>
            <div className="pr-5 flex items-center justify-between gap-2">
              <span>
                ├── 📂 {APP_SECTIONS_SUBFOLDER} ({totalSectionFilesCount || 15} ملف تخزين منفصل لكل قسم)
              </span>
              <span className="text-[10px] font-sans font-bold text-slate-500">
                {folderReady
                  ? 'كل الأقسام محدثة داخل المجلد'
                  : 'محفوظ بالقرص والمتصفح'}
              </span>
            </div>
            <div className="pr-5 flex items-center justify-between gap-2">
              <span>└── 📂 {APP_EXPORT_SUBFOLDER} (كشوف PDF و Excel والنسخ)</span>
              <span className="text-[10px] font-sans font-bold text-slate-500">
                {exportState.hasNativeHandle ? `نشط (${exportState.folderName})` : 'يتفعل مع المجلد'}
              </span>
            </div>
          </div>
        </div>

        {/* Folder Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {folderStatus?.supported ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleLinkAppFolder}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold shadow-sm transition active:scale-95 disabled:opacity-60"
            >
              <FolderPlus className="w-4 h-4" />
              <span>
                {folderStatus?.linked
                  ? 'تغيير / إعادة فتح مجلد البرنامج (Al-Edara)'
                  : 'فتح / إنشاء مجلد باسم البرنامج (Al-Edara)'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadDbCopy}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold shadow-sm transition active:scale-95"
            >
              <Download className="w-4 h-4" />
              <span>حفظ ملف قاعدة البيانات ({APP_FOLDER_DB_FILENAME}) على الجهاز</span>
            </button>
          )}

          {folderStatus?.linked && folderStatus.permission !== 'granted' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleReconnectFolderPermission}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold shadow-sm transition active:scale-95"
            >
              <CheckCircle className="w-4 h-4" />
              <span>تفعيل الكتابة التلقائية داخل المجلد</span>
            </button>
          )}

          {folderStatus?.supported && (
            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadDbCopy}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition active:scale-95"
            >
              <Download className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>تنزيل نسخة (.db) للملف</span>
            </button>
          )}

          {folderStatus?.linked && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmUnlink(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold transition"
            >
              <Unlink className="w-4 h-4" />
              <span>فك ربط المجلد</span>
            </button>
          )}
        </div>

        {isNativeApk ? (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              تعمل الآن على تطبيق Android المستقل؛ تُحفظ قاعدة البيانات ونسختها الاحتياطية وملفات الأقسام الـ 15 مباشرة في الذاكرة الداخلية الدائمة للتطبيق (مستقلة عن Chrome وتبقى بعد إغلاق التطبيق أو إعادة تشغيل الهاتف أو تحديث الإصدار).
            </p>
          </div>
        ) : (
          (inIframe || !folderStatus?.supported) && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {inIframe
                  ? 'ملاحظة: إذا منع وضع المعاينة الداخلي نافذة اختيار مجلد الجهاز، افتح البرنامج في تبويب متصفح مستقل لاختيار مجلد (Al-Edara) على جهازك مباشرة؛ وفي كل الأحوال تظل بياناتك محفوظة دائماً في المخزن المحمي والقرص.'
                  : 'ملاحظة: هذا المتصفح يحفظ جميع بياناتك تلقائياً ودائماً في قاعدة البيانات المحلية (IndexedDB + OPFS + القرص)، ويمكنك استخدام زر تنزيل الملف أعلاه لحفظ نسخة في مجلد التنزيلات في أي وقت.'}
              </p>
            </div>
          )
        )}
      </div>

      {/* All Permanent Storage Layers Overview */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2.5">
          <Layers className="w-5 h-5 text-teal-700 dark:text-teal-400" />
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            جميع أماكن التخزين الدائمة النشطة على الجهاز
          </h2>
        </div>

        {isNativeApk ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
            {/* Android Native Layer 1: Native SQLite WAL Engine */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  1. قاعدة بيانات SQLite الأصلية (Android APK - WAL Mode)
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {nativeAndroid?.exists
                    ? `نشطة ومؤمّنة (${formatBytes(audit?.integrity.sizeBytes || nativeAndroid.sizeBytes)})`
                    : 'نشطة على الجهاز'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                {nativeAndroid?.filePath || 'databases/al_edara_mainSQLite.db (WAL Mode)'}
              </p>
            </div>

            {/* Android Native Layer 2: Pre-Restore Safety + 15 Section JSON Files */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  2. ملفات الأقسام الـ 15 ونسخة الأمان الداخلية
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  محفوظة دائماً داخل الجهاز
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {audit?.hostSectionsDirPath || `al_edara_db/${APP_SECTIONS_SUBFOLDER}`}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
            {/* Layer 1: Linked App Folder */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  1. مجلد البرنامج على جهازك ({APP_FOLDER_NAME})
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    folderReady
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : folderStatus?.linked
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  {folderReady ? 'نشط ومتصل' : folderStatus?.linked ? 'بانتظار الصلاحية' : 'اختياري بالربط'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                {folderStatus?.folderName
                  ? `${folderStatus.folderName} / ${APP_FOLDER_DB_FILENAME}`
                  : `${APP_FOLDER_NAME} / ${APP_FOLDER_DB_FILENAME}`}
              </p>
            </div>

            {/* Layer 2: Host Local Disk File */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  2. ملف القرص المحلي المباشر (.db)
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {audit?.storageStatus.serverFile.exists
                    ? `محفوظ (${formatBytes(audit.storageStatus.serverFile.sizeBytes)})`
                    : 'الحفظ يتم محلياً على جهازك'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {audit?.storageStatus.serverFile.exists
                  ? audit.storageStatus.serverFile.filePath || 'data/al_edara_database.db'
                  : 'لا يتم الاعتماد على خادم مؤقت — جميع البيانات محفوظة دائماً في جهازك الشخصي.'}
              </p>
            </div>

            {/* Layer 3: Browser OPFS */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  3. نظام ملفات المتصفح المحمي (OPFS)
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {audit?.opfsBytes ? `محفوظ (${formatBytes(audit.opfsBytes)})` : 'جاهز ومفعّل'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                ملف دائم خاص بالبرنامج (al_edara_main.db) لا يُحذف عند إغلاق الصفحة.
              </p>
            </div>

            {/* Layer 4: IndexedDB */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  4. قاعدة بيانات المتصفح الدائمة (IndexedDB)
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {audit?.indexedDbActive ? `دائم (${formatBytes(audit.indexedDbBytes)})` : 'نشط'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                تُحفظ فيه كافة السجلات + نسخة أمان تلقائية قبل أي استعادة.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Complete 15-Section Dedicated Storage Files Map */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                ملفات التخزين الدائمة لكل قسم في البرنامج ({totalSectionFilesCount || 15} قسم)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                كل قسم في البرنامج يمتلك ملف تخزين دائم مستقل باسمه داخل مجلد{' '}
                <strong>{APP_SECTIONS_SUBFOLDER}</strong> بجانب قاعدة البيانات الرئيسية
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold">
            <CheckCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{totalSectionFilesCount || 15} / 15 قسم يمتلك ملف تخزين دائم</span>
          </span>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {sectionFilesList.map((sec) => {
            const Icon = SECTION_ICON_MAP[sec.id] || Database;
            return (
              <div
                key={sec.id}
                className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {sec.sectionTitle}
                      </h3>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        {sec.recordCount} سجل · {formatBytes(sec.sizeBytes)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {sec.sectionDescription}
                    </p>
                    <p className="text-[11px] font-mono text-teal-800 dark:text-teal-300 mt-1 truncate">
                      {APP_FOLDER_NAME} / {APP_SECTIONS_SUBFOLDER} / {sec.fileName}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                      sec.syncedToAppFolder
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {isNativeApk
                      ? sec.syncedToAppFolder
                        ? 'ذاكرة Android ✓'
                        : 'الذاكرة الداخلية'
                      : sec.syncedToAppFolder
                      ? 'مجلد الجهاز ✓'
                      : 'مجلد الجهاز (بالربط)'}
                  </span>

                  {!isNativeApk && audit?.hostSectionsDirPath && (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                        sec.syncedToHostDisk
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {sec.syncedToHostDisk ? 'القرص المحلي ✓' : 'القرص'}
                    </span>
                  )}

                  {!isNativeApk && (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                        sec.syncedToOpfs
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {sec.syncedToOpfs ? 'المتصفح المحمي ✓' : 'OPFS'}
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDownloadSectionFile(sec)}
                    title={`حفظ ملف ${sec.fileName} على جهازك`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/70 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-bold transition active:scale-95"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>حفظ الملف</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal: Existing DB Found in Selected Folder */}
      {pendingExistingFolder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-right animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  تم العثور على قاعدة بيانات محفوظة مسبقاً
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  داخل مجلد "{pendingExistingFolder.folderName}"
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              يحتوي هذا المجلد بالفعل على ملف{' '}
              <strong>{pendingExistingFolder.dbFileName}</strong> بحجم{' '}
              <strong>{formatBytes(pendingExistingFolder.existingSizeBytes)}</strong>. اختر ما
              تريد فعله بأمان:
            </p>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleRestoreFromExistingFolder}
                className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm transition"
              >
                استعادة البيانات المحفوظة داخل المجلد وعرضها الآن
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleOverwriteFolderWithCurrent}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition"
              >
                حفظ بيانات البرنامج الحالية داخل المجلد (مع أخذ نسخة .bak.db للقديم)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingExistingFolder(null)}
                className="w-full py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirm Unlink Folder */}
      {confirmUnlink && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-right animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                تأكيد فك ربط مجلد البرنامج
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              هل تريد فك ارتباط مجلد "{folderStatus?.folderName || APP_FOLDER_NAME}"؟ لن يتم مسح أي
              ملفات من جهازك، وستستمر كافة عمليات الحفظ الدائمة في قاعدة البيانات المحلية.
            </p>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmUnlink}
                className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-sm transition"
              >
                نعم، فك الارتباط
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmUnlink(false)}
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
