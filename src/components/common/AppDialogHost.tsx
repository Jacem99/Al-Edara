import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import {
  ActiveDialogState,
  AppDialogVariant,
  ToastItem,
  dismissCurrentDialog,
  dismissToast,
  subscribeAppDialog,
  subscribeAppToasts,
} from '../../services/appDialogService';

function getVariantClasses(variant: AppDialogVariant) {
  switch (variant) {
    case 'error':
      return {
        iconBg: 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400',
        confirmBtn: 'bg-rose-600 hover:bg-rose-700 text-white',
        toastBg: 'bg-rose-950/95 border-rose-700 text-rose-100',
        Icon: AlertCircle,
      };
    case 'warning':
      return {
        iconBg: 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400',
        confirmBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
        toastBg: 'bg-amber-950/95 border-amber-700 text-amber-100',
        Icon: AlertTriangle,
      };
    case 'success':
      return {
        iconBg: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400',
        confirmBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
        toastBg: 'bg-emerald-950/95 border-emerald-700 text-emerald-100',
        Icon: CheckCircle2,
      };
    default:
      return {
        iconBg: 'bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400',
        confirmBtn: 'bg-teal-700 hover:bg-teal-800 text-white',
        toastBg: 'bg-slate-900/95 border-slate-700 text-white',
        Icon: Info,
      };
  }
}

export const AppDialogHost: React.FC = () => {
  const [dialog, setDialog] = useState<ActiveDialogState | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const unsubDialog = subscribeAppDialog(setDialog);
    const unsubToasts = subscribeAppToasts(setToasts);
    return () => {
      unsubDialog();
      unsubToasts();
    };
  }, []);

  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissCurrentDialog(false);
      } else if (e.key === 'Enter' && dialog.kind === 'alert') {
        dismissCurrentDialog(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog]);

  return (
    <>
      {toasts.length > 0 && (
        <div
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[120] flex flex-col gap-2 w-[92vw] max-w-md pointer-events-none"
          dir="rtl"
        >
          {toasts.map((toast) => {
            const { toastBg, Icon } = getVariantClasses(toast.variant);
            return (
              <div
                key={toast.id}
                className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-2xl border shadow-xl text-xs font-bold ${toastBg}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 leading-relaxed">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="p-0.5 rounded-lg opacity-70 hover:opacity-100"
                  aria-label="إغلاق"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {dialog && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          dir="rtl"
          role="dialog"
          aria-modal="true"
        >
          {(() => {
            const { iconBg, confirmBtn, Icon } = getVariantClasses(dialog.variant);
            return (
              <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 space-y-4 text-right">
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${iconBg}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {dialog.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line break-words">
                      {dialog.message}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {dialog.kind === 'confirm' && (
                    <button
                      type="button"
                      onClick={() => dismissCurrentDialog(false)}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      {dialog.cancelText}
                    </button>
                  )}
                  <button
                    type="button"
                    autoFocus
                    onClick={() => dismissCurrentDialog(true)}
                    className={`px-5 py-2.5 rounded-xl font-extrabold text-xs shadow-sm transition active:scale-95 ${confirmBtn}`}
                  >
                    {dialog.confirmText}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </>
  );
};
