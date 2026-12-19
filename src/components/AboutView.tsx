import React from 'react';
import { Phone, Code2, Sparkles, MessageCircle } from 'lucide-react';
import { openExternalUrlSafe, openWhatsAppDirectSafe } from '../services/nativeExternalLauncher';
import { isCapacitorNativeApp } from '../services/nativeStorage';

export const AboutView: React.FC = () => {
  return (
    <div className="space-y-6 max-w-4xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Brand Header Card */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm overflow-hidden relative">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-teal-700 to-emerald-600 text-white flex items-center justify-center shadow-md shrink-0">
              <Code2 className="w-7 h-7" />
            </div>
            <div>
              <h1
                className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight"
                dir="ltr"
              >
                MK HOUSE | Technology Solutions
              </h1>
            </div>
          </div>
        </div>

        {/* Company Overview */}
        <div className="py-6 space-y-5">
          <p className="text-sm sm:text-base leading-relaxed font-semibold text-slate-700 dark:text-slate-200">
            نحن <strong className="text-teal-700 dark:text-teal-400">MK HOUSE</strong>، مؤسسة متخصصة في تطوير وتصميم المواقع الإلكترونية، وبرمجة تطبيقات الهواتف الذكية، وتطوير الحلول البرمجية المبتكرة التي تساعد الأفراد والشركات على تحقيق أهدافهم الرقمية.
          </p>

          <div className="p-4 rounded-2xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-800/60 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <p className="text-sm sm:text-base font-extrabold text-teal-900 dark:text-teal-200">
              نحوّل أفكارك إلى حلول تقنية متكاملة.
            </p>
          </div>
        </div>

        {/* Contact Section */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="text-xs sm:text-sm font-bold text-slate-500 dark:text-slate-400">
              للتواصل والاستفسارات:
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href="tel:01272160086"
                onClick={(e) => {
                  if (isCapacitorNativeApp()) {
                    e.preventDefault();
                    void openExternalUrlSafe('tel:01272160086');
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-extrabold text-sm transition"
                dir="ltr"
              >
                <Phone className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span>📞 01272160086</span>
              </a>

              <a
                href="https://wa.me/201272160086"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (isCapacitorNativeApp()) {
                    e.preventDefault();
                    void openWhatsAppDirectSafe('201272160086', 'مرحباً، أود الاستفسار عن نظام Al-Edara.');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition active:scale-95"
              >
                <MessageCircle className="w-4 h-4" />
                <span>تواصل واتساب</span>
              </a>
            </div>
          </div>

          <div
            className="text-xs font-extrabold text-slate-400 dark:text-slate-500 sm:self-end"
            dir="ltr"
          >
            © 2025 MK HOUSE
          </div>
        </div>
      </div>
    </div>
  );
};
