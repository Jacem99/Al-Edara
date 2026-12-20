import React, { useState } from 'react';
import {
  User,
  Lock,
  Save,
  Check,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { TeacherSettings } from '../types';
import {
  updateTeacherSettings,
  syncTeacherPhoneToAllCenters,
} from '../services/dataService';
import { sound } from '../services/soundService';
import { showAppAlert } from '../services/appDialogService';
import { openWhatsAppDirectSafe } from '../services/nativeExternalLauncher';

interface TeacherProfileViewProps {
  teacher: TeacherSettings;
  onSettingsUpdated: () => void;
  onNavigate?: (tab: string, context?: any) => void;
}

export const TeacherProfileView: React.FC<TeacherProfileViewProps> = ({
  teacher,
  onSettingsUpdated,
}) => {
  const [teacherName, setTeacherName] = useState(teacher.teacher_name || '');
  const [phone, setPhone] = useState(teacher.phone || '');
  const [subjectName, setSubjectName] = useState(teacher.subject_name || '');
  const hasAdminPassword = Boolean(teacher.app_password && teacher.app_password.trim() !== '');
  const [appPassword, setAppPassword] = useState('');
  const [removeAppPassword, setRemoveAppPassword] = useState(false);
  const [invoiceFooter, setInvoiceFooter] = useState(teacher.invoice_footer || '');
  const [currencySymbol, setCurrencySymbol] = useState(teacher.currency_symbol || 'ج.م');

  const [syncToCenters, setSyncToCenters] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherName.trim()) {
      void showAppAlert('يرجى كتابة اسم المستر');
      return;
    }
    if (!phone.trim()) {
      void showAppAlert('يرجى كتابة رقم الهاتف والواتساب');
      return;
    }

    try {
      setIsSaving(true);
      const nextAppPassword = removeAppPassword
        ? ''
        : appPassword.trim() !== ''
          ? appPassword.trim()
          : undefined;

      await updateTeacherSettings({
        teacher_name: teacherName.trim(),
        phone: phone.trim(),
        subject_name: subjectName.trim(),
        ...(nextAppPassword !== undefined ? { app_password: nextAppPassword } : {}),
        invoice_footer: invoiceFooter.trim(),
        currency_symbol: currencySymbol.trim() || 'ج.م',
      });

      if (syncToCenters) {
        await syncTeacherPhoneToAllCenters(teacherName.trim(), phone.trim());
      }

      setAppPassword('');
      setRemoveAppPassword(false);
      sound.playSuccessSound();
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      onSettingsUpdated();
    } catch (err: any) {
      void showAppAlert('خطأ أثناء حفظ بيانات المستر: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right" dir="rtl">
      {/* Top Header Card */}
      <div className="bg-gradient-to-r from-teal-800 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-teal-700/80 border border-teal-500/40 flex items-center justify-center text-3xl shadow-inner">
              👨‍🏫
            </div>
            <div>
              <span className="text-teal-300 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>إدارة بيانات المعلم ورقم التواصل المعتمد</span>
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold mt-1">
                بيانات المستر والرقم المعتمد
              </h1>
              <p className="text-teal-100 text-xs sm:text-sm mt-1">
                الاسم ورقم الهاتف المستخدمين في طباعة التقارير وإرسال رسائل الواتساب للطلاب وأولياء الأمور
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (phone) {
                  void openWhatsAppDirectSafe(
                    phone,
                    `مرحباً، هذه رسالة تجريبية من نظام الإدارة (${teacherName || teacher.teacher_name}).`
                  );
                }
              }}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-md transition active:scale-95 flex items-center gap-1.5"
            >
              <Phone className="w-4 h-4" />
              <span>تجربة فتح الواتساب</span>
            </button>
          </div>
        </div>
      </div>

      {saveSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm font-bold flex items-center gap-2 animate-in fade-in">
          <Check className="w-5 h-5 text-emerald-600" />
          <span>تم حفظ وتحديث بيانات ورقم المستر بنجاح وتطبيقها على كامل النظام!</span>
        </div>
      )}

      {/* Main Profile Form */}
      <form onSubmit={handleSave} className="space-y-6">
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-5">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <User className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <span>البيانات الأساسية للمستر</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                اسم المستر / المعلم الثلاثي *
              </label>
              <input
                inputMode="text"
                autoComplete="name"
                autoCorrect="on"
                autoCapitalize="words"
                spellCheck={true}
                type="text"
                required
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                placeholder="مثال: أ. محمد أحمد خليل"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                رقم هاتف المستر والواتساب المعتمد للإرسال *
              </label>
              <input
                inputMode="tel"
                autoComplete="tel"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                type="tel"
                required
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01012345678"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono text-left focus:ring-2 focus:ring-teal-500 outline-none"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                هذا الرقم سيظهر في تقارير المتابعة وهو المعتمد لإرسال تقارير ورسائل الواتساب.
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                المادة الدراسية الأساسية *
              </label>
              <input
                inputMode="text"
                autoComplete="on"
                autoCorrect="on"
                autoCapitalize="sentences"
                spellCheck={true}
                type="text"
                required
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="مثال: الرياضيات / الفيزياء"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                رمز العملة
              </label>
              <input
                inputMode="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                type="text"
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                placeholder="ج.م"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>
          </div>

          {/* Sync to all centers option */}
          <div className="p-4 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 flex items-start gap-3">
            <input
              type="checkbox"
              id="syncToCentersCheck"
              checked={syncToCenters}
              onChange={(e) => setSyncToCenters(e.target.checked)}
              className="mt-1 w-4 h-4 text-teal-600 rounded focus:ring-teal-500 cursor-pointer"
            />
            <label htmlFor="syncToCentersCheck" className="text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <span className="font-bold block text-teal-900 dark:text-teal-300">
                تعميم اسم ورقم المستر على جميع السناتر والمراكز المسجلة تلقائياً
              </span>
              <span>
                عند التفعيل، سيتم تحديث وتوحيد رقم هاتف المستر في جميع السناتر المضافة لضمان إرسال كافة الرسائل بنفس الرقم.
              </span>
            </label>
          </div>
        </div>

        {/* Security & Invoices */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Lock className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <span>حماية التطبيق وتذييل الإيصالات</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                كلمة مرور دخول الأدمن (المستر) - اختياري
              </label>
              <input
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                type="password"
                disabled={removeAppPassword}
                value={appPassword}
                onChange={(e) => {
                  setAppPassword(e.target.value);
                  if (removeAppPassword && e.target.value) setRemoveAppPassword(false);
                }}
                placeholder={
                  hasAdminPassword
                    ? 'مفعّلة حاليًا — اتركها فارغة للإبقاء عليها'
                    : 'اتركها فارغة للدخول كأدمن بدون باسورد'
                }
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-none disabled:opacity-50"
              />
              {hasAdminPassword && (
                <label className="inline-flex items-center gap-2 text-[11px] font-bold text-red-600 dark:text-red-400 cursor-pointer mt-1.5">
                  <input
                    type="checkbox"
                    checked={removeAppPassword}
                    onChange={(e) => {
                      setRemoveAppPassword(e.target.checked);
                      if (e.target.checked) setAppPassword('');
                    }}
                    className="w-3.5 h-3.5 accent-red-600 rounded"
                  />
                  <span>إزالة كلمة مرور الأدمن الحالية</span>
                </label>
              )}
              <span className="text-[11px] text-slate-400 mt-1 block">
                في حال كتابة كلمة مرور، سيطلبها التطبيق عند اختيار الدخول بحساب الأدمن (المستر).
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                تذييل الفواتير وإيصالات السداد المطبوعة
              </label>
              <input
                inputMode="text"
                autoComplete="on"
                autoCorrect="on"
                autoCapitalize="sentences"
                spellCheck={true}
                type="text"
                value={invoiceFooter}
                onChange={(e) => setInvoiceFooter(e.target.value)}
                placeholder="مثال: شكراً لحرصكم على مستقبل أبنائكم - مستر محمد أحمد"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={isSaving}
            className="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-extrabold text-sm shadow-lg transition active:scale-95 flex items-center gap-2"
          >
            <Save className="w-5 h-5" />
            <span>{isSaving ? 'جاري الحفظ...' : 'حفظ بيانات ورقم المستر'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
