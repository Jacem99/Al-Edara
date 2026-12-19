import React, { useEffect, useState } from 'react';
import {
  FolderOpen,
  FolderCheck,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import {
  ExportFolderState,
  getExportFolderState,
  loadPersistedDirHandle,
  pickExportDirectory,
  subscribeExportFolder,
} from '../../services/exportFolderService';
import { isCapacitorNativeApp } from '../../services/nativeStorage';

interface ExportFolderControlProps {
  className?: string;
}

/**
 * Displays the currently selected device export folder and triggers the
 * native OS folder picker directly when clicked.
 */
export const ExportFolderControl: React.FC<ExportFolderControlProps> = ({
  className = '',
}) => {
  const [state, setState] = useState<ExportFolderState>(() => getExportFolderState());
  const [selecting, setSelecting] = useState(false);

  useEffect(() => {
    loadPersistedDirHandle();
    return subscribeExportFolder(setState);
  }, []);

  const handleSelectFolder = async () => {
    try {
      setSelecting(true);
      await pickExportDirectory();
    } finally {
      setSelecting(false);
    }
  };

  const pickerFeedback = state.pickerFeedback;
  const hasFolder = state.hasNativeHandle && Boolean(state.folderName);
  const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '';

  if (isCapacitorNativeApp()) {
    return (
      <div
        className={`flex items-center gap-2.5 px-4 py-3 rounded-2xl border bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800/70 text-xs ${className}`}
      >
        <FolderCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
        <span className="text-teal-900 dark:text-teal-200 leading-relaxed">
          على Android يتم حفظ جميع الملفات المصدرة تلقائياً داخل{' '}
          <strong>المستندات / Al-Edara (الإدارة)</strong> مع إتاحة قائمة المشاركة المباشرة للنظام.
        </span>
      </div>
    );
  }

  return (
    <div className={`space-y-2 ${className}`}>
      <div
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl border transition ${
          hasFolder
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70'
            : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70'
        }`}
      >
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          {hasFolder ? (
            <FolderCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
          ) : (
            <FolderOpen className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          )}
          <div className="text-xs min-w-0 leading-relaxed flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-slate-700 dark:text-slate-300">
              مجلد التصدير المحدد:
            </span>
            {hasFolder ? (
              <strong className="text-emerald-800 dark:text-emerald-300 break-all">
                {state.folderName}
              </strong>
            ) : (
              <span className="font-bold text-amber-800 dark:text-amber-300">
                لم يتم اختيار مجلد من الجهاز بعد
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleSelectFolder}
          disabled={selecting}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-teal-500 text-teal-800 dark:text-teal-300 font-extrabold text-xs shadow-xs transition active:scale-95 shrink-0 disabled:opacity-50"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>{hasFolder ? 'تغيير مجلد الحفظ' : 'تحديد مجلد الحفظ'}</span>
        </button>
      </div>

      {pickerFeedback && (
        <div className="px-4 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{pickerFeedback.message}</span>
          </div>
          {pickerFeedback.blockedByIframe && standaloneUrl && (
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-[11px] transition shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>فتح في نافذة مستقلة</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
};
