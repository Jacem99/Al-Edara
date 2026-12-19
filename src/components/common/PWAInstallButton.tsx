import React, { useState } from 'react';
import {
  Download,
  Smartphone,
  X,
  CheckCircle,
  ExternalLink,
  MoreVertical,
} from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isNativeApp, isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } =
    usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isNativeApp) {
    return null;
  }

  if (isInstalled) {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 dark:bg-teal-950/60 dark:text-teal-300 rounded-lg border border-teal-200/60 dark:border-teal-800/60 whitespace-nowrap">
        <CheckCircle className="w-3.5 h-3.5" />
        <span>تطبيق مثبت</span>
      </div>
    );
  }

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) {
        setShowGuideModal(true);
      }
      return;
    }
    setShowGuideModal(true);
  };

  const standaloneUrl =
    typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 active:scale-95 rounded-lg shadow-sm transition-all whitespace-nowrap"
        title="تثبيت وتحميل التطبيق على الهاتف أو الكمبيوتر"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>تثبيت التطبيق</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          dir="rtl"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-2xl border border-slate-200 dark:border-slate-800 text-right space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  تثبيت برنامج Al-Edara (الإدارة)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isInIframe && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 space-y-3">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200 leading-relaxed">
                  أنت تفتح البرنامج الآن داخل نافذة المعاينة، ولذلك يمنع المتصفح تثبيته مباشرة من هنا. افتحه أولاً في تبويب مستقل بالضغط على الزر التالي ثم قم بالتثبيت:
                </p>
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white py-2.5 px-4 text-xs font-extrabold shadow-sm transition"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>فتح البرنامج في نافذة مستقلة للتثبيت</span>
                </a>
              </div>
            )}

            {isIOS ? (
              <div className="space-y-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                <div className="flex items-start gap-2.5">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-bold text-xs flex items-center justify-center">
                    1
                  </span>
                  <p>
                    بعد فتح البرنامج في متصفح <strong>Safari</strong>، اضغط على أيقونة{' '}
                    <strong>المشاركة (Share)</strong> أسفل الشاشة.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-bold text-xs flex items-center justify-center">
                    2
                  </span>
                  <p>
                    مرر لأسفل واضغط على{' '}
                    <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-bold text-xs flex items-center justify-center">
                    3
                  </span>
                  <p>اضغط <strong>إضافة (Add)</strong>، وسيعمل التطبيق بدون إنترنت.</p>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                <div className="flex items-start gap-2.5">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-bold text-xs flex items-center justify-center">
                    1
                  </span>
                  <p>
                    {isInIframe
                      ? 'افتح البرنامج في نافذة مستقلة من الزر بالأعلى.'
                      : 'اضغط على زر «تثبيت التطبيق» إذا ظهر، أو افتح قائمة المتصفح.'}
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-bold text-xs flex items-center justify-center">
                    2
                  </span>
                  <p className="flex flex-wrap items-center gap-1">
                    {isAndroid ? (
                      <>
                        <span>اضغط على أيقونة القائمة</span>
                        <MoreVertical className="w-4 h-4 inline text-slate-700 dark:text-slate-200" />
                        <span>أعلى المتصفح ثم اختر</span>
                        <strong>تثبيت التطبيق (Install App)</strong>
                        <span>أو</span>
                        <strong>الإضافة إلى الشاشة الرئيسية</strong>.
                      </>
                    ) : (
                      <>
                        <span>من شريط العنوان أعلى المتصفح (Chrome / Edge)، اضغط على أيقونة</span>
                        <strong>تثبيت (Install)</strong>
                        <span>أو من القائمة الجانبية ⋮ اختر</span>
                        <strong>تثبيت Al-Edara</strong>.
                      </>
                    )}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-200 transition"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
};
