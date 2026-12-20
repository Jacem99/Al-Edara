import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Check,
  CreditCard,
  Receipt,
  Printer,
  Search,
  UserCheck,
  Calendar,
  History,
  CheckCircle2,
  ArrowRightLeft,
  MessageSquare,
} from 'lucide-react';
import {
  Student,
  PaymentRecord,
  TeacherSettings,
  EducationalGroup,
  EducationalCenter,
} from '../types';
import {
  createPayment,
  getPayments,
  getStudents,
  getGroups,
  getCenters,
  prepareWhatsAppMessage,
  toEnglishDigits,
} from '../services/dataService';
import { generateInvoiceHtml } from '../services/pdfService';
import { exportHtmlAsPdfToFolder } from '../services/exportFolderService';
import { openWhatsAppDeepLinkSafe } from '../services/nativeExternalLauncher';
import { getTemplateOrDefault } from '../constants/messageTemplates';
import { sound } from '../services/soundService';
import { NumericInput } from './common/NumericInput';

interface QuickPaymentModalProps {
  student?: Student | null;
  studentsList?: Student[];
  allowStudentSearch?: boolean;
  teacher: TeacherSettings;
  defaultPeriod?: string;
  onSuccess: (payment: PaymentRecord) => void;
  onClose: () => void;
}

const MONTHS_LIST = [
  { num: 1, ar: 'يناير', aliases: ['يناير', '01', '1'] },
  { num: 2, ar: 'فبراير', aliases: ['فبراير', '02', '2'] },
  { num: 3, ar: 'مارس', aliases: ['مارس', '03', '3'] },
  { num: 4, ar: 'أبريل', aliases: ['أبريل', 'ابريل', '04', '4'] },
  { num: 5, ar: 'مايو', aliases: ['مايو', '05', '5'] },
  { num: 6, ar: 'يونيو', aliases: ['يونيو', '06', '6'] },
  { num: 7, ar: 'يوليو', aliases: ['يوليو', '07', '7'] },
  { num: 8, ar: 'أغسطس', aliases: ['أغسطس', 'اغسطس', '08', '8'] },
  { num: 9, ar: 'سبتمبر', aliases: ['سبتمبر', '09', '9'] },
  { num: 10, ar: 'أكتوبر', aliases: ['أكتوبر', 'اكتوبر', '10'] },
  { num: 11, ar: 'نوفمبر', aliases: ['نوفمبر', '11'] },
  { num: 12, ar: 'ديسمبر', aliases: ['ديسمبر', '12'] },
];

const PAYMENT_TYPE_LABELS: Record<string, string> = {
  monthly: 'اشتراك شهري',
  lesson: 'حصة منفردة',
  booklet: 'مذكرة دراسية',
  other: 'مستحقات أخرى',
};

function getPaymentMatchesMonth(
  payment: PaymentRecord,
  monthNum: number,
  year: number
): boolean {
  const period = (payment.associated_period || '').trim();
  const dateStr = (payment.payment_date || '').trim();
  const mObj = MONTHS_LIST.find((m) => m.num === monthNum);
  if (!mObj) return false;

  const yearMatch = period.match(/\b(20\d{2})\b/);
  const paymentYear = yearMatch
    ? Number(yearMatch[1])
    : dateStr.length >= 4
    ? Number(dateStr.slice(0, 4))
    : year;

  if (paymentYear !== year) return false;

  const exactMonthNumRegex = new RegExp(`شهر\\s*0?${monthNum}(?!\\d)`);
  if (exactMonthNumRegex.test(period)) return true;

  const isoPrefix = `${year}-${String(monthNum).padStart(2, '0')}`;
  if (period.includes(isoPrefix)) return true;

  for (const alias of mObj.aliases) {
    if (alias.length > 2 && period.includes(alias)) return true;
  }

  return false;
}

function parseRegistrationYearMonth(regDate?: string | null): { year: number; month: number } {
  const now = new Date();
  const fallback = { year: now.getFullYear(), month: now.getMonth() + 1 };
  if (!regDate || !regDate.trim()) return fallback;
  const match = regDate.trim().match(/^(\d{4})-(\d{1,2})/);
  if (!match) return fallback;
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (y < 2000 || m < 1 || m > 12) return fallback;
  return { year: y, month: m };
}

export const QuickPaymentModal: React.FC<QuickPaymentModalProps> = ({
  student: initialStudent = null,
  studentsList,
  allowStudentSearch = false,
  teacher,
  defaultPeriod,
  onSuccess,
  onClose,
}) => {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const currentYear = now.getFullYear();
  const currentMonthNum = now.getMonth() + 1;

  // Student search & selection state
  const [allStudents, setAllStudents] = useState<Student[]>(studentsList || []);
  const [allGroups, setAllGroups] = useState<EducationalGroup[]>([]);
  const [allCenters, setAllCenters] = useState<EducationalCenter[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(initialStudent);
  const [studentSearch, setStudentSearch] = useState('');

  // Selected student's financial history
  const [studentPayments, setStudentPayments] = useState<PaymentRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Payment form state
  const [paymentType, setPaymentType] = useState<'lesson' | 'monthly' | 'booklet' | 'other'>('monthly');
  const [registrationDate, setRegistrationDate] = useState<string>(todayIso);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(
    `${currentYear}-${String(currentMonthNum).padStart(2, '0')}`
  );

  const [amount, setAmount] = useState<number | ''>(500);
  const [associatedPeriod, setAssociatedPeriod] = useState<string>(
    defaultPeriod ||
      `شهر ${currentMonthNum} (${MONTHS_LIST[currentMonthNum - 1].ar}) ${currentYear}`
  );
  const [notes, setNotes] = useState<string>('سداد نقدي مباشر');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [receiptWhatsAppNotice, setReceiptWhatsAppNotice] = useState<string | null>(null);
  const [createdInvoice, setCreatedInvoice] = useState<PaymentRecord | null>(null);
  const [showFullHistory, setShowFullHistory] = useState(true);

  // Load students, groups & centers if needed
  useEffect(() => {
    (async () => {
      try {
        const [gList, cList, sList] = await Promise.all([
          getGroups(),
          getCenters(),
          studentsList && studentsList.length > 0
            ? Promise.resolve(studentsList)
            : getStudents(),
        ]);
        setAllGroups(gList);
        setAllCenters(cList);
        if (!studentsList || studentsList.length === 0) {
          setAllStudents(sList);
        }
      } catch (err) {
        console.error('Failed loading students/groups for payment modal:', err);
      }
    })();
  }, [studentsList]);

  // Prevent background page scrolling while modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  // Build ordered months starting directly from the student's registration month
  const regStart = useMemo(
    () => parseRegistrationYearMonth(selectedStudent?.registration_date),
    [selectedStudent?.registration_date]
  );

  const orderedMonthSlots = useMemo(() => {
    const elapsedMonths =
      (currentYear - regStart.year) * 12 + (currentMonthNum - regStart.month);
    const totalSlots = Math.max(12, Math.min(24, elapsedMonths + 6));

    const slots: {
      seq: number;
      monthNum: number;
      year: number;
      ar: string;
      key: string;
    }[] = [];

    for (let i = 0; i < totalSlots; i++) {
      const zeroBasedMonth = regStart.month - 1 + i;
      const year = regStart.year + Math.floor(zeroBasedMonth / 12);
      const monthNum = (zeroBasedMonth % 12) + 1;
      const mObj = MONTHS_LIST[monthNum - 1];
      slots.push({
        seq: i + 1,
        monthNum,
        year,
        ar: mObj.ar,
        key: `${year}-${String(monthNum).padStart(2, '0')}`,
      });
    }
    return slots;
  }, [regStart, currentYear, currentMonthNum]);

  const monthStatusList = useMemo(() => {
    return orderedMonthSlots.map((slot) => {
      const matchingMonthly = studentPayments.filter(
        (p) =>
          p.payment_type === 'monthly' &&
          getPaymentMatchesMonth(p, slot.monthNum, slot.year)
      );
      const anyPayments = studentPayments.filter((p) =>
        getPaymentMatchesMonth(p, slot.monthNum, slot.year)
      );
      return {
        ...slot,
        isMonthlyPaid: matchingMonthly.length > 0,
        hasAnyPayment: anyPayments.length > 0,
        paidAmount: anyPayments.reduce((sum, p) => sum + p.amount, 0),
      };
    });
  }, [orderedMonthSlots, studentPayments]);

  const updatePeriodFromSlot = (
    slot: { monthNum: number; year: number; ar: string },
    type: 'lesson' | 'monthly' | 'booklet' | 'other'
  ) => {
    if (type === 'monthly') {
      setAssociatedPeriod(`شهر ${slot.monthNum} (${slot.ar}) ${slot.year}`);
    } else if (type === 'lesson') {
      setAssociatedPeriod(`حصة - شهر ${slot.monthNum} (${slot.ar}) ${slot.year}`);
    } else if (type === 'booklet') {
      setAssociatedPeriod(`مذكرة - شهر ${slot.monthNum} (${slot.ar}) ${slot.year}`);
    } else {
      setAssociatedPeriod(`مستحقات - شهر ${slot.monthNum} (${slot.ar}) ${slot.year}`);
    }
  };

  // Load student payments when selectedStudent changes and pre-select first unpaid month from their registration month
  useEffect(() => {
    if (!selectedStudent) {
      setStudentPayments([]);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        setLoadingHistory(true);
        const list = await getPayments({ student_id: selectedStudent.id });
        if (cancelled) return;
        setStudentPayments(list);

        if (!defaultPeriod) {
          const parsedReg = parseRegistrationYearMonth(selectedStudent.registration_date);
          const elapsed =
            (currentYear - parsedReg.year) * 12 + (currentMonthNum - parsedReg.month);
          const count = Math.max(12, Math.min(24, elapsed + 6));
          let chosenSlot: { monthNum: number; year: number; ar: string; key: string } | null = null;

          for (let i = 0; i < count; i++) {
            const zb = parsedReg.month - 1 + i;
            const y = parsedReg.year + Math.floor(zb / 12);
            const m = (zb % 12) + 1;
            const paid = list.some(
              (p) => p.payment_type === 'monthly' && getPaymentMatchesMonth(p, m, y)
            );
            if (!paid) {
              chosenSlot = {
                monthNum: m,
                year: y,
                ar: MONTHS_LIST[m - 1].ar,
                key: `${y}-${String(m).padStart(2, '0')}`,
              };
              break;
            }
          }

          if (!chosenSlot) {
            chosenSlot = {
              monthNum: parsedReg.month,
              year: parsedReg.year,
              ar: MONTHS_LIST[parsedReg.month - 1].ar,
              key: `${parsedReg.year}-${String(parsedReg.month).padStart(2, '0')}`,
            };
          }

          setSelectedMonthKey(chosenSlot.key);
          updatePeriodFromSlot(chosenSlot, paymentType);
        }
      } catch (err) {
        console.error('Failed loading student payments:', err);
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    })();

    if (selectedStudent.discount_type && selectedStudent.discount_type !== 'none') {
      setNotes(
        `سداد مع خصم (${
          selectedStudent.discount_type === 'sibling'
            ? 'أخوة'
            : selectedStudent.discount_type
        })`
      );
    } else {
      setNotes('سداد نقدي مباشر');
    }

    return () => {
      cancelled = true;
    };
  }, [selectedStudent]);

  // Compute recommended amount based on student's group & paymentType
  useEffect(() => {
    if (!selectedStudent) return;
    const grp = allGroups.find((g) => g.id === selectedStudent.group_id);
    let base =
      paymentType === 'lesson'
        ? grp?.price_per_lesson || 60
        : paymentType === 'monthly'
        ? grp?.monthly_price || 500
        : paymentType === 'booklet'
        ? 100
        : 100;

    if (
      (paymentType === 'monthly' || paymentType === 'lesson') &&
      selectedStudent.discount_type &&
      selectedStudent.discount_type !== 'none'
    ) {
      if (selectedStudent.discount_type === 'percentage') {
        base = Math.max(
          0,
          Math.round(base * (1 - (selectedStudent.discount_value || 0) / 100))
        );
      } else {
        base = Math.max(0, base - (selectedStudent.discount_value || 0));
      }
    }
    setAmount(base);
  }, [selectedStudent, allGroups, paymentType]);

  // Search filter for students by code OR name
  const filteredStudents = useMemo(() => {
    const raw = studentSearch.trim();
    if (!raw) return allStudents.slice(0, 12);
    const normDigits = toEnglishDigits(raw);
    const lower = raw.toLowerCase();

    return allStudents
      .filter((s) => {
        const codeStr = String(s.student_code);
        return (
          s.full_name.toLowerCase().includes(lower) ||
          codeStr.includes(normDigits) ||
          `#${codeStr}` === normDigits ||
          (s.group_name || '').toLowerCase().includes(lower)
        );
      })
      .slice(0, 20);
  }, [allStudents, studentSearch]);

  const totalStudentPaid = useMemo(
    () => studentPayments.reduce((sum, p) => sum + p.amount, 0),
    [studentPayments]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    if (!amount || Number(amount) <= 0) return;

    try {
      setIsSubmitting(true);
      setFormError(null);
      const payment = await createPayment({
        student_id: selectedStudent.id,
        group_id: selectedStudent.group_id,
        center_id: selectedStudent.center_id,
        payment_type: paymentType,
        amount: Number(amount),
        payment_date: registrationDate || todayIso,
        associated_period: associatedPeriod,
        notes: notes,
      });

      sound.playEvent('payment');
      setCreatedInvoice(payment);
      onSuccess(payment);
    } catch (err: any) {
      setFormError('خطأ أثناء حفظ السداد: ' + (err.message || 'حاول ثانية'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrintReceipt = async () => {
    if (!createdInvoice) return;
    const html = generateInvoiceHtml(createdInvoice, teacher);
    await exportHtmlAsPdfToFolder(`إيصال_${createdInvoice.invoice_number}`, html);
  };

  const handleSendReceiptWhatsApp = () => {
    if (!createdInvoice) return;
    const st =
      selectedStudent ||
      allStudents.find((s) => s.id === createdInvoice.student_id) ||
      null;
    const parentPhone = (st?.parent_whatsapp || '').trim();
    if (!parentPhone) {
      setReceiptWhatsAppNotice('لا يوجد رقم واتساب مسجل لولي أمر هذا الطالب.');
      return;
    }

    setReceiptWhatsAppNotice(null);
    const grp = allGroups.find((g) => g.id === createdInvoice.group_id);
    const cnt = allCenters.find((c) => c.id === createdInvoice.center_id);
    const msg = prepareWhatsAppMessage(
      getTemplateOrDefault(teacher, 'whatsapp_payment_template'),
      {
        STUDENT_NAME: createdInvoice.student_name || st?.full_name || '',
        AMOUNT: String(createdInvoice.amount),
        CURRENCY: teacher.currency_symbol || 'ج.م',
        PERIOD: createdInvoice.associated_period || '',
        INVOICE_NUMBER: createdInvoice.invoice_number || '',
        DATE: createdInvoice.payment_date || '',
        GROUP_NAME: grp?.name || createdInvoice.group_name || st?.group_name || '',
        CENTER_NAME: cnt?.name || createdInvoice.center_name || st?.center_name || '',
        TEACHER_NAME: cnt?.teacher_name || teacher.teacher_name,
        TEACHER_PHONE: cnt?.teacher_phone || teacher.phone,
      }
    );
    openWhatsAppDeepLinkSafe(parentPhone, msg);
  };

  const regMonthLabel = `${MONTHS_LIST[regStart.month - 1].ar} ${regStart.year} (شهر ${regStart.month})`;

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/65 p-3 sm:p-4 overflow-y-auto overscroll-none">
      <div className="w-full max-w-2xl rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200 text-right">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 dark:text-white text-sm sm:text-base">
                {selectedStudent
                  ? 'تسجيل سداد جديد للطالب'
                  : 'تسجيل سداد جديد — البحث عن الطالب'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedStudent
                  ? `${selectedStudent.full_name} (#${selectedStudent.student_code}) · ${selectedStudent.group_name || ''}`
                  : 'ابحث عن الطالب بالكود أو بالاسم لعرض محصلاته وترتيب شهور الدفع من شهر التسجيل'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
          {createdInvoice ? (
            /* Success Receipt view */
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
                <Check className="w-7 h-7 stroke-[3]" />
              </div>
              <div>
                <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                  تم تسجيل السداد وتوثيق الفاتورة بنجاح
                </h4>
                <p className="text-xs text-slate-500 mt-1">
                  رقم الإيصال:{' '}
                  <strong className="text-teal-700 dark:text-teal-400 font-mono">
                    {createdInvoice.invoice_number}
                  </strong>{' '}
                  · التاريخ: {createdInvoice.payment_date}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  البيان: <strong>{createdInvoice.associated_period}</strong>
                </p>
                <p className="text-2xl font-extrabold text-teal-700 dark:text-teal-400 mt-2 tabular-nums">
                  {createdInvoice.amount} {teacher.currency_symbol}
                </p>
              </div>

              {receiptWhatsAppNotice && (
                <div className="mx-auto max-w-md p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200">
                  {receiptWhatsAppNotice}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleSendReceiptWhatsApp}
                  className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 active:scale-95 transition shadow-sm"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>إرسال الإيصال واتس</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintReceipt}
                  className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-xl bg-teal-700 text-white hover:bg-teal-800 active:scale-95 transition shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة الإيصال (PDF)</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                >
                  إغلاق
                </button>
              </div>
            </div>
          ) : !selectedStudent ? (
            /* STEP 1: Mandatory Student Search by Code or Name */
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-extrabold text-slate-800 dark:text-slate-200 mb-1.5">
                  البحث عن الطالب بالكود أو بالاسم: *
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400 pointer-events-none" />
                  <input
                    inputMode="search"
                    autoComplete="off"
                    autoCorrect="on"
                    autoCapitalize="none"
                    spellCheck={true}
                    type="text"
                    autoFocus
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="اكتب كود الطالب (مثل 101) أو اسم الطالب..."
                    className="w-full rounded-xl border border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-800 pr-10 pl-4 py-2.5 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                  <span>
                    {studentSearch.trim()
                      ? `نتائج البحث (${filteredStudents.length})`
                      : `اختر الطالب من القائمة (${allStudents.length} طالب مسجل)`}
                  </span>
                  <span>اضغط على الطالب لعرض شهوره ومحصلاته</span>
                </div>

                {filteredStudents.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                    لم يتم العثور على طالب يطابق "{studentSearch}"
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-80 overflow-y-auto">
                    {filteredStudents.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setSelectedStudent(st)}
                        className="w-full p-3.5 bg-white dark:bg-slate-900 hover:bg-teal-50/70 dark:hover:bg-teal-950/30 transition flex items-center justify-between gap-3 text-right"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 font-extrabold text-xs font-mono tabular-nums">
                              #{st.student_code}
                            </span>
                            <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              {st.full_name}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {st.group_name} · {st.center_name} · تاريخ التسجيل: {st.registration_date}
                          </div>
                        </div>

                        <span className="px-3 py-1.5 rounded-xl bg-teal-700 text-white text-[11px] font-bold shrink-0">
                          اختيار ←
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* STEP 2: Selected Student Financial Overview + Ordered Months From Registration Month */
            <form id="new-payment-form" onSubmit={handleSubmit} className="space-y-4">
              {/* Selected Student Banner */}
              <div className="p-3.5 rounded-2xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {selectedStudent.full_name}
                      </span>
                      <span className="text-xs font-mono font-bold text-teal-800 dark:text-teal-300">
                        #{selectedStudent.student_code}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {selectedStudent.group_name} ({selectedStudent.center_name}) · مسجل منذ:{' '}
                      <strong className="font-mono text-teal-800 dark:text-teal-300">
                        {regMonthLabel}
                      </strong>
                    </div>
                  </div>
                </div>

                {allowStudentSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStudent(null);
                      setStudentSearch('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-300 text-xs font-bold hover:bg-teal-100/60 transition shrink-0"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>تغيير الطالب</span>
                  </button>
                )}
              </div>

              {/* Ordered Paid Months (Starting from Student's Registration Month) & Financial Collections */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <History className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      <span>ترتيب شهور الدفع للطالب (ابتداءً من شهر التسجيل: {regMonthLabel})</span>
                    </h4>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-extrabold">
                    <span className="text-slate-500">إجمالي المحصلات:</span>
                    <span className="px-2.5 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 tabular-nums">
                      {totalStudentPaid.toLocaleString()} {teacher.currency_symbol} ({studentPayments.length} إيصال)
                    </span>
                  </div>
                </div>

                {/* Ordered Months Grid starting from registration month */}
                {loadingHistory ? (
                  <div className="py-4 text-center text-xs text-slate-500">
                    جاري مراجعة سجل المدفوعات...
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-h-56 overflow-y-auto p-1.5">
                      {monthStatusList.map((m) => {
                        const isCurrentlyPicked = selectedMonthKey === m.key;
                        return (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() => {
                              setSelectedMonthKey(m.key);
                              updatePeriodFromSlot(m, paymentType);
                            }}
                            title="اضغط لاختيار هذا الشهر للدفع"
                            className={`p-2.5 rounded-xl border text-right transition flex flex-col justify-between active:scale-[0.98] ${
                              m.isMonthlyPaid
                                ? 'bg-emerald-50 dark:bg-emerald-950/55 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                                : m.hasAnyPayment
                                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                                : isCurrentlyPicked
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-50'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-teal-400'
                            } ${
                              isCurrentlyPicked
                                ? '!border-2 !border-amber-500 dark:!border-amber-300 ring-[3px] ring-amber-400 dark:ring-amber-300 ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-900 shadow-[0_0_16px_rgba(251,191,36,0.4)]'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                                الشهر #{m.seq}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {isCurrentlyPicked && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-black leading-none">
                                    محدد
                                  </span>
                                )}
                                {m.isMonthlyPaid && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                )}
                              </div>
                            </div>
                            <div className="text-xs font-extrabold mt-0.5 tabular-nums">
                              شهر {m.monthNum} ({m.ar}) {m.year}
                            </div>
                            <div className={`text-[10px] font-bold mt-1 ${isCurrentlyPicked ? 'text-amber-700 dark:text-amber-300 font-extrabold' : ''}`}>
                              {m.isMonthlyPaid
                                ? `✓ مدفوع (${m.paidAmount} ${teacher.currency_symbol})`
                                : m.hasAnyPayment
                                ? `سداد جزئي (${m.paidAmount} ${teacher.currency_symbol})`
                                : isCurrentlyPicked
                                ? '✓ محدد للدفع'
                                : 'لم يُدفع بعد'}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* All Financial Collections History for this Student */}
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => setShowFullHistory((v) => !v)}
                        className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1"
                      >
                        <span>
                          {showFullHistory
                            ? `إخفاء سجل كل المحصلات المالية (${studentPayments.length})`
                            : `عرض كل المحصلات المالية السابقة (${studentPayments.length})`}
                        </span>
                      </button>

                      {showFullHistory && (
                        <div className="mt-2 max-h-36 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-700/70 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                          {studentPayments.length === 0 ? (
                            <div className="p-3 text-center text-[11px] text-slate-400">
                              لا توجد أي محصلات مالية مسجلة لهذا الطالب حتى الآن.
                            </div>
                          ) : (
                            studentPayments.map((p) => (
                              <div
                                key={p.id}
                                className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 dark:text-white truncate">
                                    {p.associated_period}{' '}
                                    <span className="text-slate-400 font-normal">
                                      ({PAYMENT_TYPE_LABELS[p.payment_type] || p.payment_type})
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-mono">
                                    {p.invoice_number} · تاريخ السداد: {p.payment_date}
                                  </div>
                                </div>
                                <div className="font-extrabold text-emerald-700 dark:text-emerald-400 shrink-0 tabular-nums">
                                  {p.amount} {teacher.currency_symbol}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Payment Type Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  نوع السداد
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'monthly', label: 'اشتراك شهري' },
                    { id: 'lesson', label: 'حصة منفردة' },
                    { id: 'booklet', label: 'مذكرة دراسية' },
                    { id: 'other', label: 'مستحقات أخرى' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        const nextType = item.id as 'lesson' | 'monthly' | 'booklet' | 'other';
                        setPaymentType(nextType);
                        const activeSlot =
                          orderedMonthSlots.find((s) => s.key === selectedMonthKey) ||
                          orderedMonthSlots[0];
                        if (activeSlot) {
                          updatePeriodFromSlot(activeSlot, nextType);
                        }
                      }}
                      className={`py-2 px-3 text-xs font-medium rounded-xl border transition-all text-center ${
                        paymentType === item.id
                          ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-600 text-teal-800 dark:text-teal-300 font-bold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Student Discount Banner if applicable */}
              {selectedStudent.discount_type && selectedStudent.discount_type !== 'none' && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between">
                  <span>
                    الطالب لديه خصم (
                    {selectedStudent.discount_type === 'sibling'
                      ? 'أخوة'
                      : selectedStudent.discount_type === 'special'
                      ? 'تفوق / رعاية'
                      : 'مخصص'}
                    ):
                  </span>
                  <span className="font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                    {selectedStudent.discount_type === 'percentage'
                      ? `${selectedStudent.discount_value}%`
                      : `${selectedStudent.discount_value} ${teacher.currency_symbol}`}
                  </span>
                </div>
              )}

              {/* Automatic Registration Date */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-teal-700" />
                  <span>تاريخ التسجيل (تلقائي): *</span>
                </label>
                <input
                  type="date"
                  required
                  value={registrationDate}
                  onChange={(e) => setRegistrationDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {/* Amount & Associated Period */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المبلغ المطلوب سداده ({teacher.currency_symbol}): *
                  </label>
                  <div className="relative">
                    <NumericInput
                      min="1"
                      step="any"
                      required
                      value={amount}
                      onValueChange={(val) => setAmount(val === '' ? '' : Number(val))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-extrabold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 tabular-nums"
                    />
                    <span className="absolute left-3.5 top-2.5 text-xs font-bold text-slate-400">
                      {teacher.currency_symbol}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    البيان / الفترة المرتبطة: *
                  </label>
                  <input
                    inputMode="text"
                    autoComplete="on"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    type="text"
                    required
                    value={associatedPeriod}
                    onChange={(e) => setAssociatedPeriod(e.target.value)}
                    placeholder="مثال: شهر 9 (سبتمبر) 2026"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ملاحظات إضافية
                </label>
                <input
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              {/* Inline Error */}
              {formError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}
            </form>
          )}
        </div>

        {/* Footer Actions when Student is Selected and not yet submitted */}
        {!createdInvoice && selectedStudent && (
          <div className="shrink-0 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 flex items-center gap-2">
            <button
              type="submit"
              form="new-payment-form"
              disabled={isSubmitting}
              className="flex-1 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm active:scale-95 transition flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Receipt className="w-4 h-4" />
              <span>{isSubmitting ? 'جاري الحفظ...' : 'حفظ وإنشاء إيصال السداد'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition"
            >
              إلغاء
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
