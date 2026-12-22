import React, { useState } from 'react';
import { FolderOpen, ShieldCheck, AlertTriangle, RefreshCw, HardDrive, Smartphone } from 'lucide-react';
import { pickSafBackupFolder } from '../services/backupSchedulerService';
import { isCapacitorNativeApp } from '../services/nativeStorage';
import {
  WEB_PREVIEW_BACKUP_NOTICE,
  saveStoragePreferences,
  type StoragePreferences,
} from '../services/storageManagerService';

interface MandatoryBackupFolderGateProps {
  /** Whether the user previously had a folder whose permission was lost/revoked */
  permissionWasLost: boolean;
  previousFolderLabel?: string | null;
  initialError?: string | null;
  onFolderVerified: (updatedPrefs: StoragePreferences) => void;
}

/**
 * Mandatory Android Storage Access Framework (SAF) folder setup gate.
 * Shown BEFORE entering discoveredBackup restore prompt, Department gate, or Home whenever:
 *  - No persistent SAF backup folder URI is saved yet (first launch), OR
 *  - The previously granted SAF permission was revoked / folder became unwritable.
 *
 * Defense-in-depth: Never invokes `ACTION_OPEN_DOCUMENT_TREE` on Web Preview.
 *
 * Main operational SQLite database ALWAYS stays inside private app storage
 * (`databases/al_edara_mainSQLite.db`); the selected SAF folder is used strictly
 * for verified offline backup copies (`Al-Edara-Full-Backup.db`).
 */
export const MandatoryBackupFolderGate: React.FC<MandatoryBackupFolderGateProps> = ({
  permissionWasLost,
  previousFolderLabel,
  initialError,
  onFolderVerified,
}) => {
  const isNative = isCapacitorNativeApp();
  const [selecting, setSelecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError || null);

  const handleChooseFolder = async () => {
    if (!isNative) {
      setErrorMsg(WEB_PREVIEW_BACKUP_NOTICE);
      return;
    }

    try {
      setSelecting(true);
      setErrorMsg(null);

      const res = await pickSafBackupFolder();
      if (!res.granted || !res.uri || !res.uri.startsWith('content://')) {
        const msg =
          res.error ||
          (res.cancelled
            ? 'لا يمكن المتابعة قبل اختيار مجلد لحفظ النسخ الاحتياطية على جهازك.'
            : 'تعذر التحقق من صلاحية الكتابة والقراءة داخل المجلد المختار.');
        setErrorMsg(msg);
        await saveStoragePreferences({
          setupCompleted: false,
          storageMode: 'internal',
          backupFolderVerified: false,
          backupFolderPermissionOk: false,
          backupFolderLastCheckedAt: new Date().toISOString(),
          backupFolderError: msg,
        }).catch(() => {});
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
        setupCompletedAt: nowIso,
      });

      if (
        !updated.backupFolderUri ||
        !updated.backupFolderUri.startsWith('content://') ||
        !updated.backupFolderVerified ||
        !updated.backupFolderPermissionOk
      ) {
        setErrorMsg('تعذر تأكيد حفظ صلاحية المجلد داخل قاعدة البيانات. يرجى إعادة المحاولة.');
        return;
      }

      onFolderVerified(updated);
    } catch (err: any) {
      const msg =
        err?.message || 'حدث خطأ أثناء فتح منتقي المجلدات أو فحص صلاحية الكتابة.';
      setErrorMsg(msg);
    } finally {
      setSelecting(false);
    }
  };

  if (!isNative) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6"
      >
        <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-amber-500/40 p-6 sm:p-8 shadow-2xl space-y-4 text-right">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border bg-amber-500/15 border-amber-500/40 text-amber-300">
              <Smartphone className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg sm:text-xl font-extrabold text-white">
                معاينة الويب — اختيار مجلد Android غير متاح
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {WEB_PREVIEW_BACKUP_NOTICE}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-amber-200/90 leading-relaxed rounded-2xl bg-amber-950/40 border border-amber-600/40 p-3">
            النسخ الاحتياطي الخارجي التلقائي غير مفعّل داخل المتصفح. ثبّت تطبيق Android (APK) لتفعيل اختيار مجلد دائم والتحقق التلقائي من الصلاحيات.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-slate-700/80 p-6 sm:p-8 shadow-2xl space-y-5 text-right">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
              permissionWasLost
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-teal-600/20 border-teal-500/40 text-teal-300'
            }`}
          >
            <FolderOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-extrabold text-white">
              {permissionWasLost
                ? 'إعادة تحديد مجلد النسخ الاحتياطي'
                : 'تحديد مجلد النسخ الاحتياطي أولاً'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {permissionWasLost
                ? `فقد التطبيق صلاحية الوصول إلى المجلد السابق${previousFolderLabel ? ` (${previousFolderLabel})` : ''}. جميع بياناتك داخل التطبيق محفوظة وآمنة بالكامل ولم يُحذف منها أي سجل.`
                : 'لحماية بياناتك بشكل كامل بدون إنترنت، يرجى اختيار مجلد دائم على جهازك لحفظ النسخة الاحتياطية الكاملة قبل بدء استخدام التطبيق.'}
            </p>
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl bg-slate-800/60 border border-slate-700/70 p-4 text-xs leading-relaxed text-slate-300">
          <div className="flex items-start gap-2.5">
            <HardDrive className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
            <span>
              تبقى قاعدة البيانات الأساسية محفوظة بأمان داخل مساحة التطبيق الخاصة ولا تنتقل إلى المجلد المختار.
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              سيتم اختبار الكتابة والقراءة والحذف الفعلي داخل المجلد المختار قبل المتابعة، وحفظ نسخة واحدة محدثة دائماً (
              <strong className="text-white font-mono">Al-Edara-Full-Backup.db</strong>
              ).
            </span>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-red-950/70 border border-red-700/80 text-red-200 text-xs font-bold flex items-start gap-2.5 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleChooseFolder}
          disabled={selecting}
          className="w-full py-3.5 px-5 rounded-2xl bg-teal-600 hover:bg-teal-500 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg transition flex items-center justify-center gap-2.5 disabled:opacity-60"
        >
          {selecting ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>جاري التحقق من صلاحية المجلد...</span>
            </>
          ) : (
            <>
              <FolderOpen className="w-4 h-4" />
              <span>
                {errorMsg
                  ? 'إعادة المحاولة واختيار مجلد النسخ الاحتياطي'
                  : 'اختيار مجلد النسخ الاحتياطي'}
              </span>
            </>
          )}
        </button>

        <p className="text-[11px] text-center text-slate-400 leading-relaxed">
          يمكنك تغيير مجلد النسخ الاحتياطي لاحقاً في أي وقت من قسم «النسخ الاحتياطي».
        </p>
      </div>
    </div>
  );
};
