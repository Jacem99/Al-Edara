import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  completeInitialStorageSetup,
  formatStorageBytes,
  inspectBackupFileBeforeRestore,
  restoreVerifiedFullDatabaseBackup,
  runCentralStorageHealthCheck,
  type BackupFileInspectionResult,
  type CentralStorageHealthReport,
  type StorageMode,
} from '../services/storageManagerService';
import {
  isNativeDirectoryPickerSupported,
  pickExportDirectory,
} from '../services/exportFolderService';
import { isCapacitorNativeApp } from '../services/nativeStorage';
import { sound } from '../services/soundService';

interface StorageSetupScreenProps {
  onSetupCompleted: () => Promise<void> | void;
}

export const StorageSetupScreen: React.FC<StorageSetupScreenProps> = ({
  onSetupCompleted,
}) => {
  const isNative = isCapacitorNativeApp();
  const canPickWebDir = isNativeDirectoryPickerSupported();

  const [selectedMode, setSelectedMode] = useState<StorageMode>('internal');
  const [backupFolderLabel, setBackupFolderLabel] = useState<string | null>(null);
  const [health, setHealth] = useState<CentralStorageHealthReport | null>(null);
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Optional restore on fresh install
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<{
    fileName: string;
    content: Uint8Array | string;
    inspection: BackupFileInspectionResult;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadHealth = async () => {
    try {
      setChecking(true);
      setErrorMsg(null);
      const report = await runCentralStorageHealthCheck();
      setHealth(report);
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر التحقق من جاهزية قاعدة بيانات SQLite.');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void loadHealth();
  }, []);

  const handleChooseBackupFolder = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setSelectedMode('internal_with_backup_folder');

    if (isNative) {
      // Honest native Android behavior: primary DB stays private, backups export to Documents/Al-Edara (الإدارة) + system Share/Save picker
      setBackupFolderLabel('Documents / Al-Edara (الإدارة) / التقارير_والملفات');
      setInfoMsg(
        'تم تفعيل حفظ النسخ الاحتياطية في مجلد المستندات الخاص بالتطبيق مع إتاحة مشاركتها أو حفظها عبر مدير ملفات الهاتف عند كل نسخة احتياطية.'
      );
      return;
    }

    if (!canPickWebDir) {
      setBackupFolderLabel('مجلد التنزيلات على الجهاز');
      setInfoMsg(
        'هذا المتصفح لا يدعم اختيار مجلد مباشر؛ سيتم حفظ النسخ الاحتياطية عبر تنزيل ملف واحد كامل (Al-Edara-Full-Backup.db) إلى جهازك.'
      );
      return;
    }

    try {
      const picked = await pickExportDirectory();
      if (picked.status === 'ok') {
        setBackupFolderLabel(picked.folderName);
        setInfoMsg(`تم اختيار مجلد "${picked.folderName}" لحفظ النسخ الاحتياطية الكاملة.`);
      } else if (picked.status === 'blocked_iframe') {
        setBackupFolderLabel('مجلد التنزيلات على الجهاز');
        setInfoMsg(picked.reason);
      } else if (picked.status === 'unsupported') {
        setBackupFolderLabel('مجلد التنزيلات على الجهاز');
        setInfoMsg(picked.reason);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر اختيار مجلد النسخ الاحتياطية.');
    }
  };

  const handleCompleteSetup = async () => {
    try {
      setSaving(true);
      setErrorMsg(null);
      await completeInitialStorageSetup({
        storageMode: selectedMode,
        backupFolderLabel:
          selectedMode === 'internal_with_backup_folder'
            ? backupFolderLabel ||
              (isNative
                ? 'Documents / Al-Edara (الإدارة) / التقارير_والملفات'
                : 'مجلد التنزيلات على الجهاز')
            : null,
      });
      sound.playEvent('settings_save');
      await onSetupCompleted();
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر إكمال إعداد التخزين. يرجى إعادة المحاولة.');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      setErrorMsg(null);
      setInfoMsg(null);
      setRestoring(true);
      const isJson = file.name.toLowerCase().endsWith('.json');
      const content = isJson ? await file.text() : new Uint8Array(await file.arrayBuffer());
      const inspection = await inspectBackupFileBeforeRestore(content);
      setPendingRestoreFile({
        fileName: file.name,
        content,
        inspection,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'ملف النسخة الاحتياطية غير صالح.');
    } finally {
      setRestoring(false);
    }
  };

  const handleConfirmRestoreAndEnter = async () => {
    if (!pendingRestoreFile) return;
    try {
      setRestoring(true);
      setErrorMsg(null);
      await restoreVerifiedFullDatabaseBackup(pendingRestoreFile.content);
      setPendingRestoreFile(null);
      await completeInitialStorageSetup({
        storageMode: selectedMode,
        backupFolderLabel:
          selectedMode === 'internal_with_backup_folder' ? backupFolderLabel : null,
      });
      sound.playEvent('backup');
      await onSetupCompleted();
    } catch (err: any) {
      setErrorMsg(err?.message || 'فشل استعادة قاعدة البيانات من الملف المختار.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
    >
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl p-5 sm:p-7 space-y-5 my-4">
        {/* Header */}
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-teal-600/20 border border-teal-500/40 text-teal-400 flex items-center justify-center shrink-0">
            <Database className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-teal-400">
              إعداد التخزين الأولي — Al-Edara (الإدارة)
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white mt-0.5">
              تحديد مكان التخزين وحماية البيانات
            </h1>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              تُحفظ جميع بيانات التطبيق بشكل دائم وفوري في قاعدة بيانات SQLite محلية بدون إنترنت. اختر طريقة التخزين المناسبة قبل الدخول إلى النظام.
            </p>
          </div>
        </div>

        {/* Existing DB Detected Guard Banner */}
        {health?.existingUserDataDetected && (
          <div className="p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-700/60 text-emerald-200 text-xs flex items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong className="block text-emerald-100">
                تم اكتشاف قاعدة بيانات حالية محفوظة ({health.totalRecords} سجل)
              </strong>
              سيتم الحفاظ على جميع بياناتك الحالية ({health.counts.students ?? 0} طالب،{' '}
              {health.counts.educational_groups ?? 0} مجموعة،{' '}
              {health.counts.educational_centers ?? 0} سنتر) ولن يتم إنشاء قاعدة بيانات فارغة أو استبدالها.
            </div>
          </div>
        )}

        {/* Option 1: App Internal Private Storage (Recommended) */}
        <button
          type="button"
          onClick={() => {
            setSelectedMode('internal');
            setErrorMsg(null);
          }}
          className={`w-full text-right p-4 rounded-2xl border-2 transition space-y-2 ${
            selectedMode === 'internal'
              ? 'border-teal-500 bg-teal-950/35'
              : 'border-slate-800 bg-slate-800/40 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-5 h-5 text-teal-400 shrink-0" />
              <span className="text-sm sm:text-base font-extrabold text-white">
                1. التخزين الداخلي للتطبيق
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-lg bg-teal-500/20 text-teal-300 text-[10px] font-extrabold shrink-0">
              موصى به
            </span>
          </div>
          <ul className="text-xs text-slate-300 space-y-1 pr-6 list-disc leading-relaxed">
            <li>حفظ قاعدة البيانات داخل مساحة التطبيق الخاصة والآمنة على الهاتف.</li>
            <li>
              {isNative
                ? 'استخدام Native SQLite على Android بوضع WAL وقيود المفاتيح الأجنبية.'
                : 'استخدام SQLite المحلي الدائم (IndexedDB + OPFS).'}
            </li>
            <li>عدم إتاحة الوصول المباشر لملف قاعدة البيانات من التطبيقات الأخرى.</li>
            <li>حفظ فوري ودائم لكل عملية تلقائياً دون تدخل المستخدم.</li>
          </ul>
        </button>

        {/* Option 2: Dedicated External Backup Folder */}
        <div
          className={`w-full text-right p-4 rounded-2xl border-2 transition space-y-3 ${
            selectedMode === 'internal_with_backup_folder'
              ? 'border-amber-500 bg-amber-950/20'
              : 'border-slate-800 bg-slate-800/40'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setSelectedMode('internal_with_backup_folder');
              setErrorMsg(null);
            }}
            className="w-full text-right flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2.5">
              <FolderOpen className="w-5 h-5 text-amber-400 shrink-0" />
              <span className="text-sm sm:text-base font-extrabold text-white">
                2. التخزين الداخلي + مجلد للنسخ الاحتياطية
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-lg bg-slate-700 text-slate-200 text-[10px] font-bold shrink-0">
              حماية إضافية
            </span>
          </button>
          <p className="text-xs text-slate-300 leading-relaxed pr-1">
            تبقى قاعدة البيانات الأساسية داخل مساحة التطبيق الخاصة لحمايتها من التلف أو المسح العرضي، ويُستخدم هذا المجلد لحفظ النسخة الاحتياطية الكاملة (<strong>Al-Edara-Full-Backup.db</strong>) واسترجاعها عند الحاجة.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleChooseBackupFolder}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition"
            >
              <FolderOpen className="w-4 h-4" />
              <span>
                {backupFolderLabel ? 'تغيير مجلد النسخ الاحتياطية' : 'تحديد مجلد النسخ الاحتياطية'}
              </span>
            </button>
            {backupFolderLabel && (
              <span className="text-[11px] font-bold text-amber-300 truncate max-w-full">
                المسار المحدد: {backupFolderLabel}
              </span>
            )}
          </div>
        </div>

        {/* Live Database Readiness Status */}
        <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700/80 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {checking ? (
              <RefreshCw className="w-4 h-4 text-teal-400 animate-spin shrink-0" />
            ) : health?.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span className={health?.ok ? 'text-emerald-300 font-bold' : 'text-slate-300 font-bold'}>
              {checking
                ? 'جاري فحص جاهزية قاعدة بيانات SQLite...'
                : health?.ok
                ? `قاعدة البيانات جاهزة وسليمة (المخطط v${health.schemaVersion} · ${formatStorageBytes(health.sizeBytes)})`
                : 'تعذر تأكيد جاهزية قاعدة البيانات'}
            </span>
          </div>
          {!checking && !health?.ok && (
            <button
              type="button"
              onClick={loadHealth}
              className="text-xs font-bold text-teal-400 underline"
            >
              إعادة الفحص
            </button>
          )}
        </div>

        {/* Update vs Uninstall Clarification */}
        <div className="p-3 rounded-2xl bg-slate-950/60 border border-slate-800 text-[11px] text-slate-400 flex items-start gap-2 leading-relaxed">
          <Smartphone className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <p>
            <strong className="text-slate-200">معلومة مهمة:</strong> تحديث التطبيق فوق النسخة القديمة بنفس التوقيع يحافظ عادةً على بياناتك الداخلية، أما <strong className="text-amber-300">حذف التطبيق وإعادة تثبيته</strong> فيؤدي لمسح البيانات الداخلية؛ لذا يُنصح دائماً بأخذ نسخة احتياطية كاملة خارج التطبيق.
          </p>
        </div>

        {infoMsg && (
          <div className="p-3 rounded-xl bg-teal-950/60 border border-teal-700/60 text-teal-200 text-xs font-bold">
            {infoMsg}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-950/70 border border-red-700/70 text-red-200 text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={checking || saving || restoring || !health?.ok}
            onClick={handleCompleteSetup}
            className="flex-1 py-3 px-5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-extrabold text-sm shadow-lg transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{saving ? 'جاري التحقق والحفظ...' : 'تأكيد الإعداد والدخول إلى التطبيق'}</span>
          </button>

          <input
            ref={restoreInputRef}
            type="file"
            accept=".db,.sqlite,.json"
            onChange={handleSelectRestoreFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={saving || restoring}
            onClick={() => restoreInputRef.current?.click()}
            className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-bold text-xs transition flex items-center justify-center gap-1.5"
          >
            <Upload className="w-4 h-4" />
            <span>استعادة نسخة سابقة</span>
          </button>
        </div>
      </div>

      {/* Restore Confirmation Modal on First Launch */}
      {pendingRestoreFile && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div
            dir="rtl"
            className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-700 p-6 shadow-2xl space-y-4 text-right"
          >
            <div className="flex items-center gap-2.5 text-amber-300">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-extrabold text-white">
                تأكيد استعادة قاعدة البيانات
              </h2>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              الملف المختار: <strong className="text-white">{pendingRestoreFile.fileName}</strong>
              <br />
              {pendingRestoreFile.inspection.summaryText}
            </p>
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-700/60 text-amber-200 text-xs leading-relaxed">
              تنبيه: ستُستبدل البيانات الحالية ببيانات هذه النسخة الاحتياطية بعد إنشاء نسخة أمان تلقائية للوضع الحالي.
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={restoring}
                onClick={handleConfirmRestoreAndEnter}
                className="flex-1 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs transition disabled:opacity-60"
              >
                {restoring ? 'جاري الاستعادة...' : 'تأكيد الاستعادة والدخول'}
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => setPendingRestoreFile(null)}
                className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
