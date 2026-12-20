import React, { useState, useEffect } from 'react';
import {
  Users,
  CheckCircle2,
  TrendingUp,
  CreditCard,
  Search,
  UserPlus,
  CheckSquare,
  Receipt,
  Award,
  FileText,
  MessageSquare,
  Calendar,
  Clock,
  Printer,
  ChevronLeft,
  Smartphone,
  Send,
  Check,
  X,
  Trash2,
  QrCode,
} from 'lucide-react';
import { DashboardStats, Student, TeacherSettings, PaymentRecord, EducationalCenter } from '../types';
import {
  getDashboardStats,
  getStudents,
  getCenters,
  createCenter,
  updateCenter,
  deleteCenter,
  prepareWhatsAppMessage,
  logWhatsAppMessage,
  getGroupTimeForDay,
} from '../services/dataService';
import { showAppAlert, showAppConfirm } from '../services/appDialogService';
import { openWhatsAppDeepLinkSafe } from '../services/nativeExternalLauncher';
import { generateInvoiceHtml } from '../services/pdfService';
import { exportHtmlAsPdfToFolder } from '../services/exportFolderService';
import { QuickPaymentModal } from './QuickPaymentModal';
import { StudentQrModal } from './common/StudentQrModal';

import { isTabPermitted } from '../constants/permissions';
import { getTemplateOrDefault } from '../constants/messageTemplates';

interface DashboardViewProps {
  teacher: TeacherSettings;
  onNavigate: (tab: string, context?: any) => void;
  onOpenAddStudent: () => void;
  onSettingsUpdated?: () => void;
  activePermissions?: string[] | null;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  teacher,
  onNavigate,
  onOpenAddStudent,
  activePermissions = null,
}) => {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Student[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [paymentStudent, setPaymentStudent] = useState<Student | null>(null);
  const [qrStudent, setQrStudent] = useState<Student | null>(null);

  // Center Teacher Profile Modal state
  const [editingCenter, setEditingCenter] = useState<EducationalCenter | null>(null);
  const [isAddingCenter, setIsAddingCenter] = useState(false);
  const [centerFormName, setCenterFormName] = useState('');
  const [centerFormLocation, setCenterFormLocation] = useState('');
  const [centerFormTeacherName, setCenterFormTeacherName] = useState('');
  const [centerFormTeacherPhone, setCenterFormTeacherPhone] = useState('');
  const [centerFormAssistant, setCenterFormAssistant] = useState('');
  const [centerFormNotes, setCenterFormNotes] = useState('');
  const [isSavingCenter, setIsSavingCenter] = useState(false);

  // WhatsApp quick sender per center
  const [whatsappCenter, setWhatsappCenter] = useState<EducationalCenter | null>(null);
  const [whatsappPhoneInput, setWhatsappPhoneInput] = useState('');
  const [whatsappRecipientName, setWhatsappRecipientName] = useState('');
  const [whatsappMsgText, setWhatsappMsgText] = useState('');

  const loadStatsAndCenters = async () => {
    try {
      setLoading(true);
      const data = await getDashboardStats();
      setStats(data);
      const cList = await getCenters();
      setCenters(cList);
    } catch (err) {
      console.error('Failed to load dashboard statistics or centers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatsAndCenters();
  }, []);

  // Global search handler
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setIsSearching(true);
        const results = await getStudents({ search: searchQuery });
        setSearchResults(results.slice(0, 8));
      } catch (e) {
        console.error('Search error:', e);
      } finally {
        setIsSearching(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Prevent background page scrolling when modal is open
  useEffect(() => {
    if (
      editingCenter ||
      isAddingCenter ||
      whatsappCenter ||
      paymentStudent
    ) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [
    editingCenter,
    isAddingCenter,
    whatsappCenter,
    paymentStudent,
  ]);

  const handleDeleteCenter = async (center: EducationalCenter) => {
    if (!(await showAppConfirm(`هل أنت متأكد من حذف سنتر "${center.name}"؟`))) return;
    try {
      const res = await deleteCenter(center.id, false);
      if (!res.success) {
        if (res.requireForce) {
          if (
            await showAppConfirm(
              res.message || 'هل تريد تأكيد الحذف النهائي مع كافة السجلات التابعة للسنتر؟',
              { variant: 'error', confirmText: 'حذف نهائي' }
            )
          ) {
            await deleteCenter(center.id, true);
            await loadStatsAndCenters();
          }
        } else {
          void showAppAlert(res.message || 'تعذر حذف السنتر');
        }
      } else {
        await loadStatsAndCenters();
      }
    } catch (err: any) {
      void showAppAlert('خطأ أثناء حذف السنتر: ' + err.message);
    }
  };

  const handlePrintReceipt = async (payment: PaymentRecord) => {
    const html = generateInvoiceHtml(payment, teacher);
    await exportHtmlAsPdfToFolder(`إيصال_${payment.invoice_number}`, html);
  };

  const handleOpenEditCenterTeacher = (center: EducationalCenter) => {
    setEditingCenter(center);
    setIsAddingCenter(false);
    setCenterFormName(center.name);
    setCenterFormLocation(center.location || '');
    setCenterFormTeacherName(center.teacher_name || teacher.teacher_name || '');
    setCenterFormTeacherPhone(center.teacher_phone || teacher.phone || '');
    setCenterFormAssistant(center.assistant_name || '');
    setCenterFormNotes(center.notes || '');
  };

  const handleOpenAddCenter = () => {
    setEditingCenter(null);
    setIsAddingCenter(true);
    setCenterFormName('');
    setCenterFormLocation('');
    setCenterFormTeacherName(teacher.teacher_name || '');
    setCenterFormTeacherPhone(teacher.phone || '');
    setCenterFormAssistant('');
    setCenterFormNotes('');
  };

  const handleSaveCenterModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!centerFormName.trim()) {
      void showAppAlert('يرجى إدخال اسم السنتر / المركز');
      return;
    }
    try {
      setIsSavingCenter(true);
      if (editingCenter) {
        await updateCenter(editingCenter.id, {
          name: centerFormName.trim(),
          location: centerFormLocation.trim(),
          teacher_name: centerFormTeacherName.trim(),
          teacher_phone: centerFormTeacherPhone.trim(),
          assistant_name: centerFormAssistant.trim(),
          notes: centerFormNotes.trim(),
        });
      } else {
        await createCenter({
          name: centerFormName.trim(),
          location: centerFormLocation.trim(),
          teacher_name: centerFormTeacherName.trim(),
          teacher_phone: centerFormTeacherPhone.trim(),
          assistant_name: centerFormAssistant.trim(),
          notes: centerFormNotes.trim(),
        });
      }
      setEditingCenter(null);
      setIsAddingCenter(false);
      await loadStatsAndCenters();
    } catch (err: any) {
      void showAppAlert('حدث خطأ أثناء حفظ بيانات السنتر: ' + err.message);
    } finally {
      setIsSavingCenter(false);
    }
  };

  const handleOpenCenterWhatsApp = (center: EducationalCenter) => {
    setWhatsappCenter(center);
    setWhatsappPhoneInput('');
    setWhatsappRecipientName('');
    const tName = center.teacher_name || teacher.teacher_name;
    const tPhone = center.teacher_phone || teacher.phone;
    setWhatsappMsgText(
      prepareWhatsAppMessage(
        getTemplateOrDefault(teacher, 'whatsapp_center_quick_template'),
        {
          CENTER_NAME: center.name,
          TEACHER_NAME: tName,
          TEACHER_PHONE: tPhone,
        }
      )
    );
  };

  const handleSendCenterWhatsAppSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whatsappPhoneInput.trim()) {
      void showAppAlert('يرجى إدخال رقم هاتف المستلم أو ولي الأمر');
      return;
    }
    if (!whatsappMsgText.trim()) {
      void showAppAlert('يرجى كتابة نص الرسالة');
      return;
    }

    try {
      await logWhatsAppMessage({
        recipient_name: whatsappRecipientName.trim() || 'ولي أمر / طالب',
        phone_number: whatsappPhoneInput.trim(),
        message_type: 'bulk',
        message_content: whatsappMsgText,
        status: 'opened_in_whatsapp',
      });
      openWhatsAppDeepLinkSafe(whatsappPhoneInput.trim(), whatsappMsgText);
      setWhatsappCenter(null);
    } catch (err: any) {
      void showAppAlert('حدث خطأ: ' + err.message);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12">
      {/* Teacher Welcome & Global Search */}
      <div className="bg-gradient-to-r from-teal-800 to-teal-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-teal-200 text-xs font-bold uppercase tracking-wider">
              نظام الإدارة الأوفلاين 100%
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold mt-1">
              أهلاً بك، {teacher.teacher_name}
            </h1>
            <p className="text-teal-100 text-xs sm:text-sm mt-1">
              مادة: {teacher.subject_name} · جميع بياناتك محفوظة محلياً على هاتفك بأمان تام
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isTabPermitted('students', activePermissions) && (
              <button
                onClick={onOpenAddStudent}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white text-teal-900 hover:bg-teal-50 font-bold text-xs shadow-md transition active:scale-95 whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4 text-teal-700" />
                <span>إضافة طالب جديد</span>
              </button>
            )}
            {isTabPermitted('attendance', activePermissions) && (
              <button
                onClick={() => onNavigate('attendance')}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700/80 hover:bg-teal-700 text-white font-bold text-xs border border-teal-500/30 transition active:scale-95 whitespace-nowrap"
              >
                <CheckSquare className="w-4 h-4" />
                <span>تحضير الحصة الآن</span>
              </button>
            )}
          </div>
        </div>

        {/* Global Search Bar */}
        <div className="mt-6 relative">
          <div className="relative">
            <Search className="w-5 h-5 absolute right-4 top-3.5 text-slate-400 pointer-events-none" />
            <input
              inputMode="search"
              autoComplete="off"
              autoCorrect="on"
              autoCapitalize="none"
              spellCheck={true}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بالاسم، كود الطالب، رقم ولي الأمر، هاتف الطالب، أو اسم المجموعة..."
              className="w-full rounded-2xl bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-white pr-12 pl-4 py-3 text-sm font-semibold shadow-inner focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder:text-slate-400 placeholder:font-normal"
            />
          </div>

          {/* Search Dropdown Results */}
          {searchQuery.trim().length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-2 z-30 max-h-96 overflow-y-auto">
              <div className="px-3 py-1.5 text-xs font-bold text-slate-400 border-b border-slate-100 dark:border-slate-800 flex justify-between">
                <span>نتائج البحث الفوري ({searchResults.length})</span>
                {isSearching && <span>جاري البحث...</span>}
              </div>
              {searchResults.length === 0 && !isSearching ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  لم يتم العثور على أي طالب يطابق "{searchQuery}"
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {searchResults.map((st) => (
                    <div
                      key={st.id}
                      className="p-3 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition flex items-center justify-between gap-3 text-right"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-teal-800 dark:text-teal-300 text-xs px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60">
                            #{st.student_code}
                          </span>
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {st.full_name}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {st.group_name} · {st.center_name} · ولي الأمر: {st.parent_whatsapp || 'غير مسجل'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setQrStudent(st);
                            setSearchQuery('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-extrabold rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 dark:bg-purple-950/60 dark:text-purple-300"
                          title="عرض وإرسال صورة QR Code للطالب واتساب"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR</span>
                        </button>
                        {isTabPermitted('payments', activePermissions) && (
                          <button
                            onClick={() => {
                              setPaymentStudent(st);
                              setSearchQuery('');
                            }}
                            className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                          >
                            سداد
                          </button>
                        )}
                        {isTabPermitted('report', activePermissions) && (
                          <button
                            onClick={() => {
                              onNavigate('report', { studentId: st.id });
                              setSearchQuery('');
                            }}
                            className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300"
                          >
                            التقرير الشامل
                          </button>
                        )}
                        {isTabPermitted('students', activePermissions) && (
                          <button
                            onClick={() => {
                              onNavigate('students', { search: st.full_name });
                              setSearchQuery('');
                            }}
                            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        {/* Total Students */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              إجمالي الطلاب
            </span>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
              {stats?.totalStudents ?? '—'}
            </div>
            <span className="text-[11px] text-teal-600 dark:text-teal-400 font-medium">
              طالب مسجل بالسناتر
            </span>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            <Users className="w-6 h-6" />
          </div>
        </div>

        {/* Present Today */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              حضور اليوم
            </span>
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
              {stats?.presentToday ?? 0}
            </div>
            <span className="text-[11px] text-slate-400">
              غياب اليوم: {stats?.absentToday ?? 0}
            </span>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

        {/* Daily Revenue & Monthly Revenue (Visible only with payments permission) */}
        {isTabPermitted('payments', activePermissions) && (
          <>
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  إيراد اليوم
                </span>
                <div className="text-2xl sm:text-3xl font-extrabold text-teal-700 dark:text-teal-400 mt-1 tabular-nums">
                  {stats?.dailyRevenue ?? 0}
                </div>
                <span className="text-[11px] text-slate-400">
                  {teacher.currency_symbol} نقدياً اليوم
                </span>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                <CreditCard className="w-6 h-6" />
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  إيراد الشهر الحالي
                </span>
                <div className="text-2xl sm:text-3xl font-extrabold text-teal-800 dark:text-teal-300 mt-1 tabular-nums">
                  {stats?.monthlyRevenue ?? 0}
                </div>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  {teacher.currency_symbol} إجمالي الشهر
                </span>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
                <TrendingUp className="w-6 h-6" />
              </div>
            </div>
          </>
        )}
      </div>

      {/* Quick Action Shortcuts */}
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
          الإجراءات السريعة
        </h3>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 sm:gap-3">
          {[
            {
              id: 'add_student',
              permKey: 'students',
              label: 'طالب جديد',
              icon: UserPlus,
              color: 'text-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-300',
              action: onOpenAddStudent,
            },
            {
              id: 'take_attendance',
              permKey: 'attendance',
              label: 'أخذ الحضور',
              icon: CheckSquare,
              color: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300',
              action: () => onNavigate('attendance'),
            },
            {
              id: 'record_payment',
              permKey: 'payments',
              label: 'تسجيل سداد',
              icon: Receipt,
              color: 'text-blue-700 bg-blue-50 dark:bg-blue-950/50 dark:text-blue-300',
              action: () => onNavigate('payments'),
            },
            {
              id: 'add_exam',
              permKey: 'exams',
              label: 'إضافة امتحان',
              icon: Award,
              color: 'text-purple-700 bg-purple-50 dark:bg-purple-950/50 dark:text-purple-300',
              action: () => onNavigate('exams'),
            },
            {
              id: 'student_report',
              permKey: 'report',
              label: 'تقرير الطالب',
              icon: FileText,
              color: 'text-amber-700 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-300',
              action: () => onNavigate('report'),
            },
            {
              id: 'whatsapp_messages',
              permKey: 'whatsapp',
              label: 'رسائل واتساب',
              icon: MessageSquare,
              color: 'text-emerald-800 bg-emerald-100/70 dark:bg-emerald-900/40 dark:text-emerald-200',
              action: () => onNavigate('whatsapp'),
            },
          ]
            .filter((item) => isTabPermitted(item.permKey, activePermissions))
            .map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={item.action}
                  className="flex flex-col items-center justify-center p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-teal-500 hover:shadow-md transition active:scale-95 text-center min-h-[82px]"
                >
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${item.color}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-2 truncate w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
        </div>
      </div>

      {/* Main Split Grid: Today's Schedule & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Today's Schedule (2 cols on desktop) */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  جدول حصص اليوم
                </h3>
              </div>
              {isTabPermitted('schedule', activePermissions) && (
                <button
                  onClick={() => onNavigate('schedule')}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1"
                >
                  <span>الجدول الكامل</span>
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {stats?.todayLessons && stats.todayLessons.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-2">
                {stats.todayLessons.map((lesson, idx) => (
                  <div
                    key={idx}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-right"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {lesson.group.name}
                        </span>
                        <span className="text-xs text-slate-500 font-medium">
                          ({lesson.group.grade})
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-500 mt-1">
                        <span className="font-semibold text-teal-700 dark:text-teal-400">
                          {lesson.centerName}
                        </span>
                        <span>·</span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>
                            {(() => {
                              const todayArabic = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][new Date().getDay()];
                              const slot = getGroupTimeForDay(lesson.group, todayArabic);
                              return `${slot.start_time} - ${slot.end_time}`;
                            })()}
                          </span>
                        </span>
                        <span>·</span>
                        <span>{lesson.studentCount} طالب</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {lesson.attendanceTaken ? (
                        <div className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold text-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>تم التحضير</span>
                        </div>
                      ) : (
                        isTabPermitted('attendance', activePermissions) && (
                          <button
                            onClick={() => onNavigate('attendance', { groupId: lesson.group.id })}
                            className="px-3.5 py-1.5 text-xs font-bold rounded-xl bg-teal-700 hover:bg-teal-800 text-white shadow-sm transition active:scale-95"
                          >
                            تحضير الحصة
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500">
                لا توجد حصص مجدولة لهذا اليوم بحسب جدول المجموعات
              </div>
            )}
          </div>

          {/* Recent Attendance Log */}
          {isTabPermitted('attendance', activePermissions) && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-emerald-600" />
                  <span>أحدث تسجيلات الحضور</span>
                </h3>
                <button
                  onClick={() => onNavigate('attendance')}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  عرض الكل
                </button>
              </div>

              {stats?.recentAttendance && stats.recentAttendance.length > 0 ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-2">
                  {stats.recentAttendance.map((rec) => (
                    <div key={rec.id} className="py-2.5 flex items-center justify-between text-right text-xs">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span>{rec.student_name}</span>
                          <span className="text-slate-400 font-normal">#{rec.student_code}</span>
                        </div>
                        <div className="text-slate-500 text-[11px] mt-0.5">
                          {rec.group_name} · {rec.center_name}
                        </div>
                      </div>
                      <div className="text-left">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                            rec.status === 'present'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                              : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                          }`}
                        >
                          {rec.status === 'present' ? 'حاضر' : 'غائب'}
                        </span>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {rec.attendance_time || rec.lesson_date}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-slate-500">
                  لا توجد سجلات حضور مسجلة مؤخراً
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Recent Payments & Backup Status */}
        <div className="space-y-4">
          {/* Recent Payments */}
          {isTabPermitted('payments', activePermissions) && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-teal-700" />
                  <span>أحدث المدفوعات</span>
                </h3>
                <button
                  onClick={() => onNavigate('payments')}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  السجل المالي
                </button>
              </div>

              {stats?.recentPayments && stats.recentPayments.length > 0 ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-2">
                  {stats.recentPayments.map((p) => (
                    <div key={p.id} className="py-3 flex items-center justify-between text-right">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white text-xs">
                          {p.student_name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {p.invoice_number} · {p.associated_period}
                        </div>
                      </div>
                      <div className="text-left flex items-center gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-teal-700 dark:text-teal-400">
                            {p.amount} {teacher.currency_symbol}
                          </div>
                          <div className="text-[10px] text-slate-400">{p.payment_date}</div>
                        </div>
                        <button
                          onClick={() => handlePrintReceipt(p)}
                          title="طباعة إيصال السداد"
                          className="p-1.5 text-slate-400 hover:text-teal-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-slate-500">
                  لا توجد مدفوعات مسجلة مؤخراً
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quick Payment Modal */}
      {paymentStudent && (
        <QuickPaymentModal
          student={paymentStudent}
          teacher={teacher}
          onSuccess={() => {
            loadStatsAndCenters();
          }}
          onClose={() => setPaymentStudent(null)}
        />
      )}

      {/* Edit / Add Center Teacher & Phone Modal */}
      {(editingCenter || isAddingCenter) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg my-auto max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            
            {/* Modal Header (Fixed at top) */}
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {editingCenter ? `تعديل بيانات ورقم المستر (${editingCenter.name})` : 'إضافة سنتر ومستر جديد'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingCenter(null);
                  setIsAddingCenter(false);
                }}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form id="center-modal-form" onSubmit={handleSaveCenterModal} className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اسم السنتر / المركز التعليمي *
                </label>
                <input
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  type="text"
                  required
                  value={centerFormName}
                  onChange={(e) => setCenterFormName(e.target.value)}
                  placeholder="مثال: سنتر الأوائل"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  العنوان / الموقع
                </label>
                <input
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  type="text"
                  value={centerFormLocation}
                  onChange={(e) => setCenterFormLocation(e.target.value)}
                  placeholder="مثال: الدقي - شارع التحرير"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-hidden"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اسم المستر المسؤول *
                  </label>
                  <input
                    inputMode="text"
                    autoComplete="name"
                    autoCorrect="on"
                    autoCapitalize="words"
                    spellCheck={true}
                    type="text"
                    required
                    value={centerFormTeacherName}
                    onChange={(e) => setCenterFormTeacherName(e.target.value)}
                    placeholder="مثال: أ. محمد أحمد"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رقم هاتف المستر والواتساب *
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
                    value={centerFormTeacherPhone}
                    onChange={(e) => setCenterFormTeacherPhone(e.target.value)}
                    placeholder="مثال: 01012345678"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-hidden font-mono text-left"
                  />
                </div>
              </div>

              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-800 dark:text-emerald-200">
                💡 <span className="font-bold">ملاحظة مهمة:</span> هذا الرقم سيتم اعتماده لإرسال تقارير الطلاب، كشوف الغياب، ورسائل الواتساب الخاصة بطلاب هذا السنتر.
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اسم المساعد / الإداري بالسنتر (اختياري)
                </label>
                <input
                  inputMode="text"
                  autoComplete="name"
                  autoCorrect="on"
                  autoCapitalize="words"
                  spellCheck={true}
                  type="text"
                  value={centerFormAssistant}
                  onChange={(e) => setCenterFormAssistant(e.target.value)}
                  placeholder="مثال: كابتن أحمد / مس مروة"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-teal-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ملاحظات السنتر
                </label>
                <textarea
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  rows={2}
                  value={centerFormNotes}
                  onChange={(e) => setCenterFormNotes(e.target.value)}
                  placeholder="أي ملاحظات تخص السنتر أو المواعيد..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-teal-500 outline-hidden resize-none"
                />
              </div>
            </form>

            {/* Sticky Modal Footer (ALWAYS VISIBLE WITH SAVE BUTTON) */}
            <div className="shrink-0 sticky bottom-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 sm:px-5 py-3.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 shadow-sm">
              {editingCenter ? (
                <button
                  type="button"
                  onClick={() => {
                    const c = editingCenter;
                    setEditingCenter(null);
                    handleDeleteCenter(c);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition active:scale-95"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>حذف السنتر</span>
                </button>
              ) : <div />}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingCenter(null);
                    setIsAddingCenter(false);
                  }}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  form="center-modal-form"
                  disabled={isSavingCenter}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 transition active:scale-95 shadow-sm flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSavingCenter ? 'جاري الحفظ...' : 'حفظ البيانات ورقم الواتساب'}</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Quick WhatsApp Sender Modal for Center */}
      {whatsappCenter && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg my-auto max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-emerald-50 dark:bg-emerald-950/40">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                  <Send className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    إرسال واتساب معتمد ({whatsappCenter.name})
                  </h3>
                  <span className="text-[11px] text-emerald-800 dark:text-emerald-300 font-medium">
                    رقم المستر المعتمد: {whatsappCenter.teacher_phone || teacher.phone}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWhatsappCenter(null)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <form id="whatsapp-sender-form" onSubmit={handleSendCenterWhatsAppSubmit} className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اسم المستلم (طالب / ولي أمر)
                  </label>
                  <input
                    inputMode="text"
                    autoComplete="name"
                    autoCorrect="on"
                    autoCapitalize="words"
                    spellCheck={true}
                    type="text"
                    value={whatsappRecipientName}
                    onChange={(e) => setWhatsappRecipientName(e.target.value)}
                    placeholder="مثال: ولي أمر الطالب أحمد"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-emerald-500 outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رقم هاتف المستلم (واتساب) *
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
                    value={whatsappPhoneInput}
                    onChange={(e) => setWhatsappPhoneInput(e.target.value)}
                    placeholder="مثال: 01012345678"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-emerald-500 outline-hidden font-mono text-left"
                  />
                </div>
              </div>

              {/* Quick Template Switchers */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  نماذج رسائل جاهزة وسريعة:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const tName = whatsappCenter.teacher_name || teacher.teacher_name;
                      const tPhone = whatsappCenter.teacher_phone || teacher.phone;
                      setWhatsappMsgText(
                        `السلام عليكم ورحمة الله،\nتحية طيبة من مستر ${tName} - سنتر (${whatsappCenter.name}).\nنود تذكيركم بموعد الحصة القادمة في موعدها المحدد بالسنتر مع إحضار كشكول الواجب.\n\n📞 للتواصل والاستفسار مع المستر: ${tPhone}`
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
                  >
                    تذكير بموعد الحصة
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const tName = whatsappCenter.teacher_name || teacher.teacher_name;
                      const tPhone = whatsappCenter.teacher_phone || teacher.phone;
                      setWhatsappMsgText(
                        `السلام عليكم ورحمة الله،\nإفادة متابعة من مستر ${tName} - سنتر (${whatsappCenter.name}):\nنحيطكم علماً بأن الطالب تغيب عن حصة اليوم، يرجى التواصل معنا للتنسيق.\n\n📞 رقم المستر المعتمد: ${tPhone}`
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
                  >
                    إشعار غياب
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const tName = whatsappCenter.teacher_name || teacher.teacher_name;
                      const tPhone = whatsappCenter.teacher_phone || teacher.phone;
                      setWhatsappMsgText(
                        `السلام عليكم ورحمة الله،\nتقرير مستوى من مستر ${tName} - سنتر (${whatsappCenter.name}):\nيسعدنا إبلاغكم بالمستوى المتميز للطالب في الاختبارات والالتزام بالواجبات.\n\n📞 رقم التواصل المعتمد: ${tPhone}`
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
                  >
                    تقرير مستوى
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  نص الرسالة المرسلة *
                </label>
                <textarea
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  rows={4}
                  required
                  value={whatsappMsgText}
                  onChange={(e) => setWhatsappMsgText(e.target.value)}
                  placeholder="اكتب نص الرسالة هنا..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-emerald-500 outline-hidden leading-relaxed"
                />
              </div>
            </form>

            {/* Sticky Footer */}
            <div className="shrink-0 sticky bottom-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 shadow-sm">
              <button
                type="button"
                onClick={() => setWhatsappCenter(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="submit"
                form="whatsapp-sender-form"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition active:scale-95 shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                <span>فتح في واتساب الآن</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {qrStudent && (
        <StudentQrModal
          student={qrStudent}
          teacher={teacher}
          onClose={() => setQrStudent(null)}
        />
      )}
    </div>
  );
};

