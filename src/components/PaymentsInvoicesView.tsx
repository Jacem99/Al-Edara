import React, { useState, useEffect, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  CreditCard,
  Receipt,
  Search,
  Printer,
  MessageSquare,
  TrendingUp,
  Calendar,
  Building2,
  FolderKanban,
  FileText,
  FileSpreadsheet,
  Upload,
  Plus,
  Eye,
  X,
  Trash2,
  Check,
  CheckCircle,
  AlertTriangle,
  AlertCircle,
  ExternalLink,
  Clock,
  Send,
  Edit2,
  History,
  CheckCircle2,
} from 'lucide-react';
import { PaymentRecord, Student, EducationalCenter, EducationalGroup, TeacherSettings } from '../types';
import {
  getPayments,
  getStudents,
  getCenters,
  getGroups,
  updatePayment,
  deletePayment,
  prepareWhatsAppMessage,
  getStudentsWithUnpaidMonths,
  UnpaidMonthStudentRow,
  getCustomMessageTemplates,
  bulkImportPayments,
  getPaymentsDeletePreviewSummary,
  deletePaymentsBulk,
  toEnglishDigits,
  type ExcelImportPaymentRow,
  type PaymentsDeletePreviewSummary,
} from '../services/dataService';
import {
  PDF_ISSUER_FOOTER_TEXT,
  generateInvoiceHtml,
  generatePdfBlobFromHtml,
  printHtmlDocument,
  sanitizeFileNamePart,
} from '../services/pdfService';
import {
  exportHtmlAsPdfToFolder,
  prepareExportTarget,
  saveExportedFile,
} from '../services/exportFolderService';
import { ExportFolderControl } from './common/ExportFolderControl';
import { sound } from '../services/soundService';
import { getTemplateOrDefault } from '../constants/messageTemplates';
import { QuickPaymentModal } from './QuickPaymentModal';
import { WhatsAppBulkDispatcherModal, DispatchQueueItem } from './common/WhatsAppBulkDispatcherModal';
import { ModernSelect } from './common/ModernSelect';
import { openWhatsAppDeepLinkSafe } from '../services/nativeExternalLauncher';
import { NumericInput } from './common/NumericInput';
import {
  ExportMonthSelectionModal,
  ImportMonthScopeSelector,
  ImportScopePromptModal,
  UNDATED_MONTH_KEY,
  buildCalendarMonthOptions,
  formatMonthKeyArabic,
  sortMonthKeysDesc,
  type MonthOptionItem,
} from './common/MonthSelectionModal';

function escapeHtml(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeExcelDateCell(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    const dt = new Date(Math.round((Math.floor(val) - 25569) * 86400 * 1000));
    if (!isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }
  const str = toEnglishDigits(String(val)).trim();
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(str)) {
    const m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  if (/^\d{1,2}[\/-]\d{1,2}[\/-]\d{4}(?:\s|$)/.test(str)) {
    const m = str.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  if (/^\d{4}[\/]\d{1,2}[\/]\d{1,2}/.test(str)) {
    const m = str.match(/^(\d{4})[\/](\d{1,2})[\/](\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  return str;
}

const MONTHS_OPTIONS = [
  { num: '01', label: 'شهر 1 (يناير)' },
  { num: '02', label: 'شهر 2 (فبراير)' },
  { num: '03', label: 'شهر 3 (مارس)' },
  { num: '04', label: 'شهر 4 (أبريل)' },
  { num: '05', label: 'شهر 5 (مايو)' },
  { num: '06', label: 'شهر 6 (يونيو)' },
  { num: '07', label: 'شهر 7 (يوليو)' },
  { num: '08', label: 'شهر 8 (أغسطس)' },
  { num: '09', label: 'شهر 9 (سبتمبر)' },
  { num: '10', label: 'شهر 10 (أكتوبر)' },
  { num: '11', label: 'شهر 11 (نوفمبر)' },
  { num: '12', label: 'شهر 12 (ديسمبر)' },
];

const ARABIC_MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const formatArabicMonthYear = (ym: string): string => {
  return formatMonthKeyArabic(ym);
};

function getPaymentMonthKey(paymentDate?: string | null, associatedPeriod?: string | null): string {
  const cleanDate = (paymentDate || '').trim();
  if (/^\d{4}-\d{2}/.test(cleanDate)) return cleanDate.slice(0, 7);
  const period = toEnglishDigits((associatedPeriod || '').trim());
  const iso = period.match(/(\d{4})[-/](\d{1,2})/);
  if (iso) {
    const mm = Number(iso[2]);
    if (mm >= 1 && mm <= 12) return `${iso[1]}-${String(mm).padStart(2, '0')}`;
  }
  const yearMatch = period.match(/\b(20\d{2})\b/);
  const lower = period.toLowerCase();
  const monthNamesMap: { num: string; keys: string[] }[] = [
    { num: '01', keys: ['يناير', 'january', 'jan'] },
    { num: '02', keys: ['فبراير', 'february', 'feb'] },
    { num: '03', keys: ['مارس', 'march', 'mar'] },
    { num: '04', keys: ['أبريل', 'ابريل', 'april', 'apr'] },
    { num: '05', keys: ['مايو', 'may'] },
    { num: '06', keys: ['يونيو', 'يونيه', 'june', 'jun'] },
    { num: '07', keys: ['يوليو', 'يوليه', 'july', 'jul'] },
    { num: '08', keys: ['أغسطس', 'اغسطس', 'august', 'aug'] },
    { num: '09', keys: ['سبتمبر', 'september', 'sep'] },
    { num: '10', keys: ['أكتوبر', 'اكتوبر', 'october', 'oct'] },
    { num: '11', keys: ['نوفمبر', 'november', 'nov'] },
    { num: '12', keys: ['ديسمبر', 'december', 'dec'] },
  ];
  if (yearMatch) {
    for (const item of monthNamesMap) {
      if (item.keys.some((k) => lower.includes(k))) {
        return `${yearMatch[1]}-${item.num}`;
      }
    }
  }
  return UNDATED_MONTH_KEY;
}

function getTargetMonthKeyForInvoice(payment: PaymentRecord): string {
  const period = toEnglishDigits((payment.associated_period || '').trim());
  const dateStr = (payment.payment_date || '').trim();
  const fallbackYear = /^\d{4}/.test(dateStr) ? Number(dateStr.slice(0, 4)) : new Date().getFullYear();

  const iso = period.match(/(\d{4})[-/](\d{1,2})/);
  if (iso) {
    const mm = Number(iso[2]);
    if (mm >= 1 && mm <= 12) return `${iso[1]}-${String(mm).padStart(2, '0')}`;
  }

  const yearMatch = period.match(/\b(20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : fallbackYear;

  const shahrMatch = period.match(/شهر\s*0?(\d{1,2})(?!\d)/);
  if (shahrMatch) {
    const mm = Number(shahrMatch[1]);
    if (mm >= 1 && mm <= 12) return `${year}-${String(mm).padStart(2, '0')}`;
  }

  const lower = period.toLowerCase();
  const monthNamesMap: { num: string; keys: string[] }[] = [
    { num: '01', keys: ['يناير', 'january', 'jan'] },
    { num: '02', keys: ['فبراير', 'february', 'feb'] },
    { num: '03', keys: ['مارس', 'march', 'mar'] },
    { num: '04', keys: ['أبريل', 'ابريل', 'april', 'apr'] },
    { num: '05', keys: ['مايو', 'may'] },
    { num: '06', keys: ['يونيو', 'يونيه', 'june', 'jun'] },
    { num: '07', keys: ['يوليو', 'يوليه', 'july', 'jul'] },
    { num: '08', keys: ['أغسطس', 'اغسطس', 'august', 'aug'] },
    { num: '09', keys: ['سبتمبر', 'september', 'sep'] },
    { num: '10', keys: ['أكتوبر', 'اكتوبر', 'october', 'oct'] },
    { num: '11', keys: ['نوفمبر', 'november', 'nov'] },
    { num: '12', keys: ['ديسمبر', 'december', 'dec'] },
  ];
  for (const item of monthNamesMap) {
    if (item.keys.some((k) => lower.includes(k))) {
      return `${year}-${item.num}`;
    }
  }

  if (/^\d{4}-\d{2}/.test(dateStr)) return dateStr.slice(0, 7);
  return '';
}

function formatPeriodFromMonthKey(
  monthKey: string,
  type: 'lesson' | 'monthly' | 'booklet' | 'other'
): string {
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey;
  const year = Number(m[1]);
  const monthNum = Number(m[2]);
  const arName = ARABIC_MONTH_NAMES[monthNum - 1] || '';
  if (type === 'monthly') return `شهر ${monthNum} (${arName}) ${year}`;
  if (type === 'lesson') return `حصة - شهر ${monthNum} (${arName}) ${year}`;
  if (type === 'booklet') return `مذكرة - شهر ${monthNum} (${arName}) ${year}`;
  return `مستحقات - شهر ${monthNum} (${arName}) ${year}`;
}

const getFilterMonthsByYears = () => {
  const curYear = new Date().getFullYear();
  const years = [curYear - 1, curYear];
  const items: { value: string; label: string; year: number }[] = [];
  for (const year of years) {
    for (let m = 0; m < 12; m++) {
      const mm = String(m + 1).padStart(2, '0');
      items.push({
        value: `${year}-${mm}`,
        label: `${ARABIC_MONTH_NAMES[m]} ${year}`,
        year,
      });
    }
  }
  return items;
};

interface PaymentsInvoicesViewProps {
  teacher: TeacherSettings;
}

export const PaymentsInvoicesView: React.FC<PaymentsInvoicesViewProps> = ({ teacher }) => {
  const currentYearNum = new Date().getFullYear();

  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [groups, setGroups] = useState<EducationalGroup[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCenterId, setSelectedCenterId] = useState<number | ''>('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | ''>('');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>(String(currentYearNum));
  const [knownYears, setKnownYears] = useState<number[]>([
    currentYearNum - 1,
    currentYearNum,
    currentYearNum + 1,
  ]);
  const [activeTab, setActiveTab] = useState<'transactions' | 'reports'>('transactions');

  // New Payment modal
  const [isNewPaymentOpen, setIsNewPaymentOpen] = useState(false);
  const [selectedStudentForPay, setSelectedStudentForPay] = useState<Student | null>(null);

  // Invoice viewer, editor & delete confirmation modals
  const [viewingInvoice, setViewingInvoice] = useState<PaymentRecord | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<PaymentRecord | null>(null);
  const [editPaymentType, setEditPaymentType] = useState<'lesson' | 'monthly' | 'booklet' | 'other'>('monthly');
  const [editAmount, setEditAmount] = useState<number | ''>('');
  const [editPaymentDate, setEditPaymentDate] = useState('');
  const [editAssociatedPeriod, setEditAssociatedPeriod] = useState('');
  const [editSelectedMonthKey, setEditSelectedMonthKey] = useState('');
  const [editStudentPayments, setEditStudentPayments] = useState<PaymentRecord[]>([]);
  const [loadingEditStudentPayments, setLoadingEditStudentPayments] = useState(false);
  const [editNotes, setEditNotes] = useState('');
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [invoiceToDelete, setInvoiceToDelete] = useState<PaymentRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Unpaid months modal state
  const [isUnpaidModalOpen, setIsUnpaidModalOpen] = useState(false);
  const [unpaidCenterId, setUnpaidCenterId] = useState<number | ''>('');
  const [unpaidGroupId, setUnpaidGroupId] = useState<number | ''>('');
  const [unpaidMonth, setUnpaidMonth] = useState<string>('all');
  const [unpaidRows, setUnpaidRows] = useState<UnpaidMonthStudentRow[]>([]);
  const [loadingUnpaid, setLoadingUnpaid] = useState(false);
  const [unpaidVersion, setUnpaidVersion] = useState(0);
  const [isUnpaidBulkOpen, setIsUnpaidBulkOpen] = useState(false);
  const [unpaidBulkQueue, setUnpaidBulkQueue] = useState<DispatchQueueItem[]>([]);

  // Export & Excel Restore State
  const excelImportInputRef = useRef<HTMLInputElement | null>(null);
  const [exportingType, setExportingType] = useState<'pdf' | 'excel' | null>(null);
  const [exportNotice, setExportNotice] = useState<{
    text: string;
    type: 'success' | 'error';
    blockedByIframe?: boolean;
  } | null>(null);
  const [excelImportPreview, setExcelImportPreview] = useState<{
    fileName: string;
    rows: ExcelImportPaymentRow[];
  } | null>(null);
  const [importDuplicateMode, setImportDuplicateMode] = useState<
    'skip_existing_invoice' | 'update_existing_invoice' | 'always_create_new'
  >('skip_existing_invoice');
  const [importAutoCreateEntities, setImportAutoCreateEntities] = useState(true);
  const [importFallbackGroupId, setImportFallbackGroupId] = useState<number | ''>('');
  const [importTimerModal, setImportTimerModal] = useState<{
    totalRows: number;
    elapsedMs: number;
  } | null>(null);

  // Bulk / Month-Scoped Delete State
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);
  const [bulkDeleteLoadingPreview, setBulkDeleteLoadingPreview] = useState(false);
  const [bulkDeleteSummary, setBulkDeleteSummary] = useState<PaymentsDeletePreviewSummary | null>(null);
  const [bulkDeleteScope, setBulkDeleteScope] = useState<'all' | 'months'>('all');
  const [bulkDeleteSelectedMonths, setBulkDeleteSelectedMonths] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // Month-Scoped Export & Import State
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModalFormat, setExportModalFormat] = useState<'pdf' | 'excel'>('pdf');
  const [exportCandidatePayments, setExportCandidatePayments] = useState<PaymentRecord[]>([]);
  const [exportScope, setExportScope] = useState<'all' | 'months'>('all');
  const [exportSelectedMonths, setExportSelectedMonths] = useState<string[]>([]);
  const [importMonthScope, setImportMonthScope] = useState<'all' | 'months'>('all');
  const [importSelectedMonths, setImportSelectedMonths] = useState<string[]>([]);
  const [importPromptOpen, setImportPromptOpen] = useState(false);
  const [importPromptScope, setImportPromptScope] = useState<'all' | 'months'>('all');
  const [importPromptSelectedMonths, setImportPromptSelectedMonths] = useState<string[]>([]);
  const [importPromptSelectAfterLoad, setImportPromptSelectAfterLoad] = useState(false);
  const pendingImportConfigRef = useRef<{
    scope: 'all' | 'months';
    selectedMonths: string[];
    selectAfterLoad: boolean;
  }>({
    scope: 'all',
    selectedMonths: [],
    selectAfterLoad: false,
  });

  const showExportNotice = (
    text: string,
    type: 'success' | 'error' = 'success',
    blockedByIframe = false
  ) => {
    setExportNotice({ text, type, blockedByIframe });
    if (!blockedByIframe) {
      window.setTimeout(() => {
        setExportNotice((prev) => (prev?.text === text ? null : prev));
      }, 6500);
    }
  };

  const showNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setNotice({ text, type });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const loadData = async () => {
    try {
      setLoading(true);
      const cList = await getCenters();
      const gList = await getGroups();
      const sList = await getStudents();
      setCenters(cList);
      if (cList.length === 1 && Number(selectedCenterId) !== cList[0].id) {
        setSelectedCenterId(cList[0].id);
      }
      setGroups(gList);
      setStudents(sList);

      const monthFilter = selectedMonth ? `${selectedYear}-${selectedMonth}` : undefined;
      const pList = await getPayments({
        center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
        group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
        month: monthFilter,
        search: searchQuery || undefined,
      });
      setPayments(pList);

      // Collect any years present in loaded payments so year dropdown covers all historical records
      setKnownYears((prev) => {
        const yearsSet = new Set<number>([
          ...prev,
          currentYearNum - 1,
          currentYearNum,
          currentYearNum + 1,
        ]);
        pList.forEach((p) => {
          const y = Number((p.payment_date || '').slice(0, 4));
          if (y >= 2000 && y <= 2100) yearsSet.add(y);
        });
        return Array.from(yearsSet).sort((a, b) => a - b);
      });
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedCenterId, selectedGroupId, selectedMonth, selectedYear, searchQuery]);

  // Aggregate stats calculations
  const totalAmount = payments.reduce((sum, p) => sum + p.amount, 0);

  const revenueByType = payments.reduce((acc, p) => {
    acc[p.payment_type] = (acc[p.payment_type] || 0) + p.amount;
    return acc;
  }, {} as Record<string, number>);

  const revenueByCenter = payments.reduce((acc, p) => {
    const cName = p.center_name || 'سنتر';
    acc[cName] = (acc[cName] || 0) + p.amount;
    return acc;
  }, {} as Record<string, number>);

  const revenueByGroup = payments.reduce((acc, p) => {
    const gName = p.group_name || 'مجموعة';
    acc[gName] = (acc[gName] || 0) + p.amount;
    return acc;
  }, {} as Record<string, number>);

  // Prevent background scroll when modal is open
  useEffect(() => {
    if (
      viewingInvoice ||
      editingInvoice ||
      invoiceToDelete ||
      isUnpaidModalOpen ||
      excelImportPreview ||
      importTimerModal ||
      bulkDeleteModalOpen ||
      exportModalOpen ||
      importPromptOpen
    ) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [
    viewingInvoice,
    editingInvoice,
    invoiceToDelete,
    isUnpaidModalOpen,
    excelImportPreview,
    importTimerModal,
    bulkDeleteModalOpen,
    exportModalOpen,
    importPromptOpen,
  ]);

  useEffect(() => {
    if (!isUnpaidModalOpen) return;
    let cancelled = false;
    const fetchUnpaid = async () => {
      try {
        setLoadingUnpaid(true);
        const list = await getStudentsWithUnpaidMonths({
          center_id: unpaidCenterId ? Number(unpaidCenterId) : undefined,
          group_id: unpaidGroupId ? Number(unpaidGroupId) : undefined,
          month: unpaidMonth,
        });
        if (!cancelled) setUnpaidRows(list);
      } catch (err) {
        console.error('Error loading unpaid months students:', err);
      } finally {
        if (!cancelled) setLoadingUnpaid(false);
      }
    };
    fetchUnpaid();
    return () => {
      cancelled = true;
    };
  }, [isUnpaidModalOpen, unpaidCenterId, unpaidGroupId, unpaidMonth, unpaidVersion]);

  const handleOpenUnpaidModal = () => {
    setUnpaidCenterId(centers.length === 1 ? centers[0].id : '');
    setUnpaidGroupId('');
    setUnpaidMonth('all');
    setIsUnpaidModalOpen(true);
  };

  const handleSendUnpaidWhatsApp = async () => {
    if (unpaidRows.length === 0) return;

    const withPhone = unpaidRows.filter(
      (r) => r.student.parent_whatsapp && r.student.parent_whatsapp.trim() !== ''
    );
    if (withPhone.length === 0) {
      showNotice('الطلبة الظاهرون ليس لديهم أرقام واتساب مسجلة لأولياء الأمور.', 'error');
      return;
    }

    let templateText = getTemplateOrDefault(teacher, 'whatsapp_unpaid_months_template');
    try {
      const customTemplates = await getCustomMessageTemplates();
      const matchedCustom =
        customTemplates.find((t) => t.title.trim() === 'طلبة عليها فلوس متبقية') ||
        customTemplates.find(
          (t) =>
            t.title.trim().includes('طلبة عليها فلوس متبقية') ||
            t.title.trim().includes('فلوس متبقية')
        );
      if (matchedCustom && matchedCustom.content.trim() !== '') {
        templateText = matchedCustom.content;
      }
    } catch (_) {}

    const todayIso = new Date().toISOString().slice(0, 10);
    const currency = teacher.currency_symbol || 'ج.م';

    const queue: DispatchQueueItem[] = withPhone.map((row) => {
      const cnt = centers.find((c) => c.id === row.centerId);
      const tName = cnt?.teacher_name || teacher.teacher_name;
      const tPhone = cnt?.teacher_phone || teacher.phone;
      const msg = prepareWhatsAppMessage(templateText, {
        STUDENT_NAME: row.student.full_name,
        STUDENT_CODE: String(row.student.student_code),
        GROUP_NAME: row.groupName,
        CENTER_NAME: row.centerName,
        SUBJECT_NAME: row.subjectName || teacher.subject_name,
        UNPAID_MONTHS: row.unpaidMonthsText,
        UNPAID_COUNT: String(row.unpaidMonths.length),
        REMAINING_AMOUNT: String(row.remainingAmount),
        CURRENCY: currency,
        MONTH: row.unpaidMonthsText,
        DATE: todayIso,
        TEACHER_NAME: tName,
        TEACHER_PHONE: tPhone,
      });

      return {
        id: row.student.id,
        recipientName: row.student.full_name,
        studentCode: row.student.student_code,
        phone: row.student.parent_whatsapp,
        message: msg,
        status: 'pending' as const,
        groupId: row.student.group_id,
        groupName: row.groupName,
      };
    });

    setUnpaidBulkQueue(queue);
    setIsUnpaidModalOpen(false);
    setIsUnpaidBulkOpen(true);
  };

  const editMonthSlots = useMemo(() => {
    if (!editingInvoice) return [];
    const st = students.find((s) => s.id === editingInvoice.student_id);
    const parseYm = (ym: string) => {
      const m = ym.match(/^(\d{4})-(\d{2})/);
      return m ? Number(m[1]) * 12 + (Number(m[2]) - 1) : null;
    };

    const candidateIndices: number[] = [];
    const regIdx = st?.registration_date ? parseYm(st.registration_date) : null;
    if (regIdx !== null) candidateIndices.push(regIdx);
    const curKey = editSelectedMonthKey || getTargetMonthKeyForInvoice(editingInvoice);
    const curEditIdx = curKey ? parseYm(curKey) : null;
    if (curEditIdx !== null) candidateIndices.push(curEditIdx);
    editStudentPayments.forEach((p) => {
      const k = getTargetMonthKeyForInvoice(p);
      const idx = k ? parseYm(k) : null;
      if (idx !== null) candidateIndices.push(idx);
    });

    const nowIdx = currentYearNum * 12 + (new Date().getMonth());
    const minIdx = candidateIndices.length > 0 ? Math.min(...candidateIndices) : nowIdx;
    const maxExistingIdx = candidateIndices.length > 0 ? Math.max(...candidateIndices) : nowIdx;
    const endIdx = Math.max(nowIdx + 6, maxExistingIdx + 2, minIdx + 11);
    const totalCount = Math.min(36, Math.max(12, endIdx - minIdx + 1));

    const slots: {
      seq: number;
      key: string;
      year: number;
      monthNum: number;
      ar: string;
      isMonthlyPaid: boolean;
      hasAnyPayment: boolean;
      paidAmount: number;
      matchingPayments: PaymentRecord[];
    }[] = [];

    for (let i = 0; i < totalCount; i++) {
      const totalM = minIdx + i;
      const year = Math.floor(totalM / 12);
      const monthNum = (totalM % 12) + 1;
      const key = `${year}-${String(monthNum).padStart(2, '0')}`;
      const ar = ARABIC_MONTH_NAMES[monthNum - 1] || '';
      const matching = editStudentPayments.filter(
        (p) => getTargetMonthKeyForInvoice(p) === key
      );
      const isMonthlyPaid = matching.some((p) => p.payment_type === 'monthly');
      const paidAmount = matching.reduce((sum, p) => sum + Number(p.amount || 0), 0);

      slots.push({
        seq: i + 1,
        key,
        year,
        monthNum,
        ar,
        isMonthlyPaid,
        hasAnyPayment: matching.length > 0,
        paidAmount,
        matchingPayments: matching,
      });
    }
    return slots;
  }, [editingInvoice, editStudentPayments, editSelectedMonthKey, students, currentYearNum]);

  const handleOpenEditPayment = async (invoice: PaymentRecord) => {
    setEditingInvoice(invoice);
    setEditPaymentType(invoice.payment_type || 'monthly');
    setEditAmount(invoice.amount);
    setEditPaymentDate(invoice.payment_date || '');
    setEditAssociatedPeriod(invoice.associated_period || '');
    setEditSelectedMonthKey(getTargetMonthKeyForInvoice(invoice));
    setEditNotes(invoice.notes || '');
    setEditFormError(null);

    try {
      setLoadingEditStudentPayments(true);
      const studentHistory = await getPayments({ student_id: invoice.student_id });
      setEditStudentPayments(studentHistory);
    } catch {
      setEditStudentPayments([invoice]);
    } finally {
      setLoadingEditStudentPayments(false);
    }
  };

  const handleSaveEditPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInvoice) return;
    if (!editAmount || Number(editAmount) <= 0) {
      setEditFormError('يرجى إدخال مبلغ صحيح أكبر من الصفر.');
      return;
    }
    if (!editAssociatedPeriod.trim()) {
      setEditFormError('يرجى إدخال البيان أو الفترة المرتبطة بالإيصال.');
      return;
    }

    try {
      setIsSavingEdit(true);
      setEditFormError(null);
      const updated = await updatePayment(editingInvoice.id, {
        payment_type: editPaymentType,
        amount: Number(editAmount),
        payment_date: editPaymentDate || editingInvoice.payment_date,
        associated_period: editAssociatedPeriod.trim(),
        notes: editNotes.trim(),
      });
      sound.playSuccessSound();
      setEditingInvoice(null);
      if (viewingInvoice?.id === updated.id) {
        setViewingInvoice(updated);
      }
      await loadData();
      setUnpaidVersion((v) => v + 1);
      showNotice(`تم تعديل بيانات الإيصال رقم "${updated.invoice_number}" وحفظه بنجاح`);
    } catch (err: any) {
      setEditFormError('خطأ أثناء تعديل الإيصال: ' + (err?.message || 'حاول ثانية'));
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleRequestDeletePayment = (invoice: PaymentRecord) => {
    setInvoiceToDelete(invoice);
  };

  const handleConfirmDeletePayment = async () => {
    if (!invoiceToDelete) return;
    try {
      setIsDeleting(true);
      const deletedId = invoiceToDelete.id;
      const deletedNumber = invoiceToDelete.invoice_number;
      await deletePayment(deletedId);
      sound.playDeleteSound();
      if (viewingInvoice?.id === deletedId) {
        setViewingInvoice(null);
      }
      setInvoiceToDelete(null);
      await loadData();
      showNotice(`تم حذف إيصال السداد رقم "${deletedNumber}" نهائياً`);
    } catch (e: any) {
      showNotice('خطأ أثناء حذف الإيصال: ' + (e?.message || 'حاول ثانية'), 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const handlePrint = async (invoice: PaymentRecord) => {
    const title = `إيصال_${invoice.invoice_number}`;
    const html = generateInvoiceHtml(invoice, teacher);
    const res = await exportHtmlAsPdfToFolder(title, html);
    if (res.saved) {
      showNotice(
        res.folderName
          ? `تم حفظ الإيصال (${title}.pdf) داخل مجلد "${res.folderName}" بنجاح`
          : `تم تصدير الإيصال (${title}.pdf) بنجاح`
      );
    }
  };

  const handleShareWhatsApp = (invoice: PaymentRecord) => {
    const st = students.find((s) => s.id === invoice.student_id);
    const cnt = centers.find((c) => c.id === invoice.center_id);
    const grp = groups.find((g) => g.id === invoice.group_id);
    const msg = prepareWhatsAppMessage(
      getTemplateOrDefault(teacher, 'whatsapp_payment_template'),
      {
        STUDENT_NAME: invoice.student_name || st?.full_name || '',
        AMOUNT: String(invoice.amount),
        CURRENCY: teacher.currency_symbol || 'ج.م',
        PERIOD: invoice.associated_period || '',
        INVOICE_NUMBER: invoice.invoice_number || '',
        DATE: invoice.payment_date || '',
        GROUP_NAME: grp?.name || invoice.group_name || '',
        CENTER_NAME: cnt?.name || invoice.center_name || '',
        TEACHER_NAME: cnt?.teacher_name || teacher.teacher_name,
        TEACHER_PHONE: cnt?.teacher_phone || teacher.phone,
      }
    );
    if (st && st.parent_whatsapp) {
      openWhatsAppDeepLinkSafe(st.parent_whatsapp, msg);
    } else {
      showNotice('لا يوجد رقم واتساب مسجل لولي أمر هذا الطالب.', 'error');
    }
  };

  const paymentTypeLabels: Record<string, string> = {
    monthly: 'اشتراك شهري',
    lesson: 'حصة منفردة',
    booklet: 'مذكرة دراسية',
    other: 'مستحقات أخرى',
  };

  const parsePaymentTypeValue = (raw: string): 'lesson' | 'monthly' | 'booklet' | 'other' => {
    const clean = raw.trim().toLowerCase();
    if (!clean) return 'monthly';
    if (clean === 'lesson' || clean.includes('حصة') || clean.includes('حصه')) return 'lesson';
    if (clean === 'booklet' || clean.includes('مذكرة') || clean.includes('مذكره') || clean.includes('كتاب')) return 'booklet';
    if (clean === 'other' || clean.includes('أخرى') || clean.includes('اخرى') || clean.includes('مستحقات')) return 'other';
    return 'monthly';
  };

  const paymentExportMonthItems = useMemo<MonthOptionItem[]>(() => {
    const map = new Map<string, { count: number; amount: number }>();
    exportCandidatePayments.forEach((p) => {
      const k = getPaymentMonthKey(p.payment_date, p.associated_period);
      const entry = map.get(k) || { count: 0, amount: 0 };
      entry.count += 1;
      entry.amount += Number(p.amount || 0);
      map.set(k, entry);
    });
    const currency = teacher.currency_symbol || 'ج.م';
    return sortMonthKeysDesc(Array.from(map.keys())).map((k) => {
      const info = map.get(k)!;
      return {
        month: k,
        label: formatMonthKeyArabic(k),
        countLabel: `${info.count} (${info.amount.toLocaleString('en-US')} ${currency})`,
        count: info.count,
      };
    });
  }, [exportCandidatePayments, teacher.currency_symbol]);

  const paymentImportMonthItems = useMemo<MonthOptionItem[]>(() => {
    if (!excelImportPreview) return [];
    const map = new Map<string, { count: number; amount: number }>();
    excelImportPreview.rows.forEach((r) => {
      const k = getPaymentMonthKey(r.payment_date, r.associated_period);
      const entry = map.get(k) || { count: 0, amount: 0 };
      entry.count += 1;
      entry.amount += Number(r.amount || 0);
      map.set(k, entry);
    });
    const currency = teacher.currency_symbol || 'ج.م';
    return sortMonthKeysDesc(Array.from(map.keys())).map((k) => {
      const info = map.get(k)!;
      return {
        month: k,
        label: formatMonthKeyArabic(k),
        countLabel: `${info.count} (${info.amount.toLocaleString('en-US')} ${currency})`,
        count: info.count,
      };
    });
  }, [excelImportPreview, teacher.currency_symbol]);

  const filteredImportRows = useMemo(() => {
    if (!excelImportPreview) return [];
    if (importMonthScope === 'all') return excelImportPreview.rows;
    return excelImportPreview.rows.filter((r) =>
      importSelectedMonths.includes(getPaymentMonthKey(r.payment_date, r.associated_period))
    );
  }, [excelImportPreview, importMonthScope, importSelectedMonths]);

  const importPromptMonthOptions = useMemo<MonthOptionItem[]>(() => {
    const extraKeys: string[] = [];
    knownYears.forEach((yr) => {
      for (let m = 1; m <= 12; m++) {
        extraKeys.push(`${yr}-${String(m).padStart(2, '0')}`);
      }
    });
    payments.forEach((p) => {
      const k = getPaymentMonthKey(p.payment_date, p.associated_period);
      if (k !== UNDATED_MONTH_KEY) extraKeys.push(k);
    });
    return buildCalendarMonthOptions(extraKeys);
  }, [knownYears, payments]);

  const handleOpenPaymentsImportPrompt = () => {
    const activeFilterYm =
      selectedMonth && selectedYear
        ? `${selectedYear}-${selectedMonth}`
        : new Date().toISOString().slice(0, 7);
    setImportPromptScope('all');
    setImportPromptSelectAfterLoad(false);
    setImportPromptSelectedMonths([activeFilterYm]);
    setImportPromptOpen(true);
  };

  const handleProceedPaymentsImportPickFile = () => {
    pendingImportConfigRef.current = {
      scope: importPromptScope,
      selectedMonths: [...importPromptSelectedMonths],
      selectAfterLoad: importPromptSelectAfterLoad,
    };
    setImportPromptOpen(false);
    excelImportInputRef.current?.click();
  };

  const handleOpenPaymentsExportModal = async (format: 'pdf' | 'excel') => {
    try {
      const candidates = await getPayments({
        center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
        group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
        search: searchQuery || undefined,
      });
      if (candidates.length === 0) {
        showExportNotice('لا توجد معاملات مالية لتصديرها حالياً.', 'error');
        return;
      }

      const monthKeys = sortMonthKeysDesc(
        candidates.map((p) => getPaymentMonthKey(p.payment_date, p.associated_period))
      );
      const activeFilterYm =
        selectedMonth && selectedYear ? `${selectedYear}-${selectedMonth}` : '';

      setExportCandidatePayments(candidates);
      setExportModalFormat(format);
      setExportScope('all');
      setExportSelectedMonths(
        activeFilterYm && monthKeys.includes(activeFilterYm) ? [activeFilterYm] : monthKeys
      );
      setExportModalOpen(true);
    } catch (err: any) {
      showExportNotice('تعذر تحضير بيانات التصدير: ' + (err?.message || 'حاول ثانية'), 'error');
    }
  };

  const handleConfirmPaymentsExport = async () => {
    const targetPayments =
      exportScope === 'all'
        ? exportCandidatePayments
        : exportCandidatePayments.filter((p) =>
            exportSelectedMonths.includes(getPaymentMonthKey(p.payment_date, p.associated_period))
          );

    if (targetPayments.length === 0) {
      showExportNotice('لا توجد معاملات مالية في الشهور المحددة للتصدير.', 'error');
      return;
    }

    const scopeLabel =
      exportScope === 'all'
        ? 'جميع الشهور والسنوات'
        : `الشهور: ${exportSelectedMonths.map(formatMonthKeyArabic).join('، ')}`;

    setExportModalOpen(false);
    if (exportModalFormat === 'pdf') {
      await handleExportPaymentsPdf(targetPayments, scopeLabel);
    } else {
      await handleExportPaymentsExcel(targetPayments, scopeLabel);
    }
  };

  // Export Payments (PDF)
  const handleExportPaymentsPdf = async (
    targetPayments: PaymentRecord[] = payments,
    scopeLabel: string = 'جميع الشهور والسنوات'
  ) => {
    if (targetPayments.length === 0) {
      showExportNotice('لا توجد معاملات مالية لتصديرها حالياً.', 'error');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`سجل_المدفوعات_والماليات_${dateTag}.pdf`);
    const title = 'كشف السجل المالي وإيصالات السداد';
    const targetTotalAmount = targetPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    try {
      setExportingType('pdf');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const currency = teacher.currency_symbol || 'ج.م';
      const rowsHtml = targetPayments
        .map(
          (p, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td style="font-family:monospace; font-weight:700;">${escapeHtml(p.invoice_number)}</td>
            <td style="text-align:center; font-weight:800; color:#0f766e;">#${escapeHtml(p.student_code || '-')}</td>
            <td style="font-weight:700;">${escapeHtml(p.student_name || '-')}</td>
            <td>${escapeHtml(p.group_name || '-')}</td>
            <td>${escapeHtml(p.center_name || '-')}</td>
            <td>${escapeHtml(paymentTypeLabels[p.payment_type] || p.payment_type)}</td>
            <td>${escapeHtml(p.associated_period || '-')}</td>
            <td style="text-align:center; font-weight:800; color:#0f766e;">${escapeHtml(p.amount)} ${escapeHtml(currency)}</td>
            <td style="text-align:center; font-family:monospace;">${escapeHtml(p.payment_date)}</td>
          </tr>
        `
        )
        .join('');

      const filterParts = [
        selectedCenterId
          ? `السنتر: ${centers.find((c) => c.id === Number(selectedCenterId))?.name || ''}`
          : 'جميع السناتر',
        scopeLabel,
      ].join(' · ');

      const html = `
        <div class="print-card">
          <div class="header-box">
            <div>
              <h1 class="brand-title">${title}</h1>
              <div class="sub-brand">الأستاذ: ${escapeHtml(teacher.teacher_name)} - مادة ${escapeHtml(teacher.subject_name)}</div>
              <div style="font-size:11px; color:#475569; margin-top:4px;">${escapeHtml(filterParts)}</div>
            </div>
            <div style="text-align:left;">
              <div class="invoice-tag">الإجمالي: ${targetTotalAmount.toLocaleString()} ${escapeHtml(currency)} (${targetPayments.length} إيصال)</div>
              <div style="font-size:11px; color:#64748b; margin-top:4px;">تاريخ التصدير: ${dateTag}</div>
            </div>
          </div>
          <table style="font-size:10.5px;">
            <thead>
              <tr>
                <th style="width:32px; text-align:center;">م</th>
                <th>رقم الإيصال</th>
                <th style="text-align:center;">الكود</th>
                <th>اسم الطالب</th>
                <th>المجموعة</th>
                <th>السنتر</th>
                <th>نوع السداد</th>
                <th>البيان / الفترة</th>
                <th style="text-align:center;">المبلغ</th>
                <th style="text-align:center;">التاريخ</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
          <div class="watermark">${PDF_ISSUER_FOOTER_TEXT}</div>
        </div>
      `;

      let res;
      try {
        const blob = await generatePdfBlobFromHtml(title, html);
        res = await saveExportedFile(blob, filename, { target });
      } catch (pdfErr) {
        console.error('Payments PDF blob failed, falling back to print:', pdfErr);
        printHtmlDocument(title, html);
        showExportNotice('تم فتح نافذة طباعة / حفظ PDF لسجل المدفوعات.');
        return;
      }

      if (res.cancelled) return;
      if (target.status === 'download_fallback' && target.blockedByIframe) {
        showExportNotice(
          'وضع المعاينة الحالي يمنع المتصفح من فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف PDF. افتح البرنامج في نافذة مستقلة لاختيار المجلد مباشرة.',
          'success',
          true
        );
      } else if (res.folderName) {
        showExportNotice(`تم تصدير ملف PDF للمدفوعات (${targetPayments.length} إيصال) داخل مجلد "${res.folderName}" بنجاح!`);
      } else {
        showExportNotice(`تم تحميل ملف PDF لسجل المدفوعات (${targetPayments.length} إيصال) بنجاح!`);
      }
    } catch (err: any) {
      showExportNotice('تعذر تصدير ملف PDF: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  // Export Payments (Excel)
  const handleExportPaymentsExcel = async (
    targetPayments: PaymentRecord[] = payments,
    scopeLabel: string = 'جميع الشهور والسنوات'
  ) => {
    if (targetPayments.length === 0) {
      showExportNotice('لا توجد معاملات مالية لتصديرها حالياً.', 'error');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`سجل_المدفوعات_والماليات_${dateTag}.xlsx`);

    try {
      setExportingType('excel');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rows = targetPayments.map((p, idx) => ({
        'م': idx + 1,
        'رقم الإيصال': p.invoice_number,
        'كود الطالب': p.student_code || '',
        'اسم الطالب': p.student_name || '',
        'المجموعة': p.group_name || 'بدون مجموعة',
        'السنتر': p.center_name || 'بدون سنتر',
        'نوع السداد': paymentTypeLabels[p.payment_type] || p.payment_type,
        'البيان / الشهر': p.associated_period || '',
        'المبلغ': p.amount,
        'تاريخ السداد': p.payment_date || '',
        'وقت السداد': p.payment_time || '',
        'ملاحظات': p.notes || '',
      }));

      const wb = XLSX.utils.book_new();
      wb.Workbook = { Views: [{ RTL: true }] };
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!views'] = [{ rightToLeft: true }];

      const keys = Object.keys(rows[0]);
      ws['!cols'] = keys.map((k) => {
        const maxLen = Math.max(
          k.length,
          ...rows.map((r) => String((r as Record<string, any>)[k] ?? '').length)
        );
        return { wch: Math.min(Math.max(maxLen + 4, 14), 45) };
      });

      XLSX.utils.book_append_sheet(wb, ws, 'سجل المدفوعات');
      const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbOut], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const res = await saveExportedFile(blob, filename, { target });
      if (res.cancelled) return;

      if (target.status === 'download_fallback' && target.blockedByIframe) {
        showExportNotice(
          `وضع المعاينة الحالي يمنع المتصفح من فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف Excel (${scopeLabel}). افتح البرنامج في نافذة مستقلة لاختيار المجلد مباشرة.`,
          'success',
          true
        );
      } else if (res.folderName) {
        showExportNotice(`تم تصدير ملف Excel للمدفوعات (${targetPayments.length} إيصال) داخل مجلد "${res.folderName}" بنجاح!`);
      } else {
        showExportNotice(`تم تحميل ملف Excel لسجل المدفوعات (${targetPayments.length} إيصال) بنجاح!`);
      }
    } catch (err: any) {
      showExportNotice('تعذر تصدير ملف Excel: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  // Parse Uploaded Excel File across all worksheets for Payments Import / Restore
  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        showExportNotice('ملف Excel المختار فارغ ولا يحتوي على أوراق عمل.', 'error');
        return;
      }

      const pickField = (
        normRow: Record<string, any>,
        candidates: string[],
        prefixMatch?: string
      ): any => {
        for (const key of candidates) {
          const val = normRow[key];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return val;
          }
        }
        if (prefixMatch) {
          for (const [k, val] of Object.entries(normRow)) {
            if (k.startsWith(prefixMatch) && val !== undefined && val !== null && String(val).trim() !== '') {
              return val;
            }
          }
        }
        return '';
      };

      const parsedRows: ExcelImportPaymentRow[] = [];
      let totalRawRowsCount = 0;

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
        totalRawRowsCount += rawRows.length;

        const sheetMonthHint = getPaymentMonthKey('', sheetName);

        rawRows.forEach((raw, idx) => {
          const normRow: Record<string, any> = {};
          for (const [k, val] of Object.entries(raw)) {
            normRow[k.trim().replace(/\s+/g, ' ')] = val;
          }

          const studentNameRaw = String(
            pickField(normRow, ['اسم الطالب', 'الطالب', 'الاسم', 'student_name', 'full_name']) || ''
          ).trim();
          const codeRaw = String(
            pickField(normRow, ['كود الطالب', 'الكود', 'student_code', 'code']) || ''
          ).trim();
          const codeDigits = toEnglishDigits(codeRaw).replace(/[^0-9]/g, '');
          const parsedCode = codeDigits ? Number(codeDigits) : null;

          if (!studentNameRaw && (!parsedCode || parsedCode <= 0)) return;

          const amountRaw = pickField(
            normRow,
            ['المبلغ', 'المبلغ المسدد', 'القيمة', 'المدفوع', 'amount'],
            'المبلغ'
          );
          const amountCleaned = toEnglishDigits(String(amountRaw || '')).replace(/[^0-9.-]/g, '');
          const parsedAmount = amountCleaned !== '' ? Number(amountCleaned) : NaN;
          if (!Number.isFinite(parsedAmount) || parsedAmount < 0) return;

          const invoiceNum = String(
            pickField(normRow, ['رقم الإيصال', 'رقم الفاتورة', 'الفاتورة', 'invoice_number']) || ''
          ).trim();
          const groupName = String(
            pickField(normRow, ['المجموعة', 'المجموعة المسجل بها', 'group_name']) || ''
          ).trim();
          const centerName = String(
            pickField(normRow, ['السنتر', 'السنتر التعليمي', 'المركز', 'center_name']) || ''
          ).trim();
          const paymentTypeRaw = String(
            pickField(normRow, ['نوع السداد', 'النوع', 'payment_type']) || ''
          ).trim();
          const periodRaw = String(
            pickField(normRow, [
              'البيان / الشهر',
              'البيان / الفترة',
              'الفترة / البيان',
              'البيان المرتبط',
              'البيان',
              'الشهر',
              'associated_period',
            ]) || ''
          ).trim();
          const dateRaw = pickField(normRow, ['تاريخ السداد', 'التاريخ', 'payment_date']);
          const normalizedDate = normalizeExcelDateCell(dateRaw);
          const inferredPeriodMonth = getPaymentMonthKey(normalizedDate, periodRaw);
          const effectiveMonthFallback =
            inferredPeriodMonth !== UNDATED_MONTH_KEY
              ? inferredPeriodMonth
              : sheetMonthHint !== UNDATED_MONTH_KEY
              ? sheetMonthHint
              : '';
          const finalPaymentDate =
            normalizedDate && /^\d{4}-\d{2}-\d{2}/.test(normalizedDate)
              ? normalizedDate
              : effectiveMonthFallback
              ? `${effectiveMonthFallback}-01`
              : undefined;

          const timeRaw = String(
            pickField(normRow, ['وقت السداد', 'الوقت', 'payment_time']) || ''
          ).trim();
          const notesRaw = String(pickField(normRow, ['ملاحظات', 'notes']) || '').trim();

          parsedRows.push({
            rowNumber: idx + 2,
            invoice_number: invoiceNum && invoiceNum !== '-' ? invoiceNum : null,
            student_code: parsedCode && parsedCode > 0 ? parsedCode : null,
            student_name: studentNameRaw === '-' ? '' : studentNameRaw,
            group_name: groupName === 'بدون مجموعة' || groupName === '-' ? '' : groupName,
            center_name: centerName === 'بدون سنتر' || centerName === '-' ? '' : centerName,
            payment_type: parsePaymentTypeValue(paymentTypeRaw),
            associated_period: periodRaw && periodRaw !== '-' ? periodRaw : 'سداد مستورد',
            amount: parsedAmount,
            payment_date: finalPaymentDate,
            payment_time: timeRaw && timeRaw !== '-' ? timeRaw : undefined,
            notes: notesRaw && notesRaw !== '-' ? notesRaw : undefined,
          });
        });
      }

      if (totalRawRowsCount === 0) {
        showExportNotice('لم يتم العثور على صفوف بيانات داخل ملف Excel.', 'error');
        return;
      }

      if (parsedRows.length === 0) {
        showExportNotice(
          'لم يتم العثور على عمليات سداد صالحة. تأكد من وجود أعمدة "اسم الطالب" أو "كود الطالب" و"المبلغ".',
          'error'
        );
        return;
      }

      if (!importFallbackGroupId && groups.length > 0) {
        setImportFallbackGroupId(groups[0].id);
      }

      const detectedMonths = sortMonthKeysDesc(
        parsedRows.map((r) => getPaymentMonthKey(r.payment_date, r.associated_period))
      );
      const pendingCfg = pendingImportConfigRef.current;
      if (pendingCfg.scope === 'months') {
        setImportMonthScope('months');
        setImportSelectedMonths(pendingCfg.selectAfterLoad ? [] : pendingCfg.selectedMonths);
      } else {
        setImportMonthScope('all');
        setImportSelectedMonths(detectedMonths);
      }

      setExcelImportPreview({
        fileName: file.name,
        rows: parsedRows,
      });
    } catch (err: any) {
      showExportNotice('تعذر قراءة ملف Excel: ' + (err?.message || 'تأكد من سلامة الملف'), 'error');
    }
  };

  // Execute bulk payments import/restore with live elapsed timer overlay
  const handleConfirmExcelBulkImport = async () => {
    if (!excelImportPreview || filteredImportRows.length === 0) return;

    const targetRows = filteredImportRows;
    const totalRows = targetRows.length;
    setExcelImportPreview(null);

    const startTime = Date.now();
    setImportTimerModal({ totalRows, elapsedMs: 0 });

    const timerId = window.setInterval(() => {
      setImportTimerModal((prev) =>
        prev ? { ...prev, elapsedMs: Date.now() - startTime } : null
      );
    }, 100);

    try {
      await new Promise((resolve) => window.setTimeout(resolve, 120));

      const fallbackGroupObj = groups.find((g) => g.id === Number(importFallbackGroupId));
      const result = await bulkImportPayments(targetRows, {
        duplicateMode: importDuplicateMode,
        autoCreateMissingStudentsAndGroups: importAutoCreateEntities,
        fallbackCenterId: fallbackGroupObj?.center_id,
        fallbackGroupId: fallbackGroupObj?.id,
      });

      await loadData();
      setUnpaidVersion((v) => v + 1);
      sound.playEvent('payment');

      const parts: string[] = [];
      if (result.insertedCount > 0) parts.push(`تم تسجيل ${result.insertedCount} إيصال سداد`);
      if (result.updatedCount > 0) parts.push(`تحديث ${result.updatedCount} إيصال`);
      if (result.skippedCount > 0) parts.push(`تخطي ${result.skippedCount} مكرر/غير مطابق`);
      if (result.createdStudentsCount > 0) parts.push(`إضافة ${result.createdStudentsCount} طالب`);
      if (result.createdGroupsCount > 0) parts.push(`إنشاء ${result.createdGroupsCount} مجموعة`);

      const summarySuffix = parts.length > 0 ? ` (${parts.join(' · ')})` : '';
      showExportNotice(`تم استيراد واستعادة سجل المدفوعات من الملف بنجاح!${summarySuffix}`);
    } catch (err: any) {
      showExportNotice('حدث خطأ أثناء استيراد المدفوعات: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      window.clearInterval(timerId);
      setImportTimerModal(null);
    }
  };

  // Open Bulk / Month-Scoped Payments Delete Modal
  const handleOpenBulkDeleteModal = async () => {
    setBulkDeleteModalOpen(true);
    setBulkDeleteScope('all');
    setBulkDeleteSelectedMonths([]);
    setBulkDeleteLoadingPreview(true);
    try {
      const summary = await getPaymentsDeletePreviewSummary();
      setBulkDeleteSummary(summary);
      if (selectedMonth && selectedYear) {
        const currentFilterYm = `${selectedYear}-${selectedMonth}`;
        if (summary.months.some((m) => m.month === currentFilterYm)) {
          setBulkDeleteSelectedMonths([currentFilterYm]);
        }
      }
    } catch (err: any) {
      showExportNotice('تعذر تحميل إحصائيات الماليات: ' + (err?.message || ''), 'error');
    } finally {
      setBulkDeleteLoadingPreview(false);
    }
  };

  const handleToggleBulkDeleteMonth = (ym: string) => {
    setBulkDeleteSelectedMonths((prev) =>
      prev.includes(ym) ? prev.filter((item) => item !== ym) : [...prev, ym]
    );
  };

  const handleConfirmBulkDeletePayments = async () => {
    if (!bulkDeleteSummary || bulkDeleteSummary.totalCount === 0) return;
    if (bulkDeleteScope === 'months' && bulkDeleteSelectedMonths.length === 0) {
      showNotice('يرجى تحديد شهر واحد على الأقل للحذف.', 'error');
      return;
    }

    setIsBulkDeleting(true);
    try {
      const res = await deletePaymentsBulk({
        scope: bulkDeleteScope,
        months: bulkDeleteScope === 'months' ? bulkDeleteSelectedMonths : undefined,
      });
      sound.playDeleteSound();
      setBulkDeleteModalOpen(false);
      await loadData();
      setUnpaidVersion((v) => v + 1);

      if (bulkDeleteScope === 'all') {
        showExportNotice(`تم حذف جميع الماليات وإيصالات السداد نهائياً (${res.deletedCount} إيصال).`);
      } else {
        const monthsLabel = bulkDeleteSelectedMonths.map(formatArabicMonthYear).join('، ');
        showExportNotice(
          `تم حذف ماليات الشهور المحددة (${monthsLabel}) بنجاح (${res.deletedCount} إيصال).`
        );
      }
    } catch (err: any) {
      showExportNotice('تعذر حذف الماليات: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            الماليات وإيصالات السداد
          </h1>
        </div>

        <div className="flex flex-col items-stretch sm:items-end gap-2">
          {/* Top Row: Export PDF, Export Excel, Import/Restore Excel */}
          <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => handleOpenPaymentsExportModal('pdf')}
              disabled={exportingType !== null}
              title="تصدير سجل المدفوعات والإيصالات (الكل أو شهور محددة) في ملف PDF"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-200 border border-rose-200 dark:border-rose-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'pdf' ? 'جاري التصدير...' : 'تصدير PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenPaymentsExportModal('excel')}
              disabled={exportingType !== null}
              title="تصدير سجل المدفوعات والماليات (الكل أو شهور محددة) في ملف Excel"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'excel' ? 'جاري التصدير...' : 'تصدير Excel'}</span>
            </button>

            <input
              ref={excelImportInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={handleOpenPaymentsImportPrompt}
              disabled={Boolean(importTimerModal)}
              title="تحميل ملف Excel من الجهاز الشخصي (كل البيانات أو شهور معينة) لاستعادة وتسجيل المدفوعات تلقائياً"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 dark:text-teal-200 border border-teal-200 dark:border-teal-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>تحميل Excel</span>
            </button>
          </div>

          {/* Bottom Row: Tabs & Payment Actions */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
            <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl self-end sm:self-auto">
              <button
                onClick={() => setActiveTab('transactions')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                  activeTab === 'transactions'
                    ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                سجل العمليات ({payments.length})
              </button>
              <button
                onClick={() => setActiveTab('reports')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                  activeTab === 'reports'
                    ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                تحليلات الإيراد
              </button>
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  if (students.length > 0) {
                    setSelectedStudentForPay(null);
                    setIsNewPaymentOpen(true);
                  } else {
                    showNotice('يرجى تسجيل طلاب أولاً قبل إجراء سداد.', 'error');
                  }
                }}
                className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-[11px] sm:text-xs shadow-sm active:scale-95 transition whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>تسجيل سداد جديد</span>
              </button>

              <button
                type="button"
                onClick={handleOpenUnpaidModal}
                className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] sm:text-xs shadow-sm active:scale-95 transition whitespace-nowrap"
              >
                <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>طلبة عليها شهور متبقية</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleOpenBulkDeleteModal}
              title="حذف كل الماليات أو حذف ماليات شهور معينة"
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:hover:bg-rose-900/70 dark:text-rose-300 border border-rose-200 dark:border-rose-800/80 font-bold text-xs shadow-xs active:scale-95 transition whitespace-nowrap self-end sm:self-auto"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>حذف كل الماليات</span>
            </button>
          </div>
        </div>
      </div>

      {exportNotice && (
        <div
          className={`px-4 py-3 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs font-bold ${
            exportNotice.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              : exportNotice.blockedByIframe
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {exportNotice.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            ) : exportNotice.blockedByIframe ? (
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
            ) : (
              <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
            )}
            <span className="leading-relaxed">{exportNotice.text}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {exportNotice.blockedByIframe && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-[11px] transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح في نافذة مستقلة</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="p-1 rounded-lg opacity-70 hover:opacity-100"
              aria-label="إغلاق التنبيه"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* User-Selected Export Folder Bar */}
      <ExportFolderControl />

      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-gradient-to-r from-teal-800 to-teal-900 text-white p-5 rounded-3xl shadow-lg">
        <div>
          <span className="text-teal-200 text-xs font-semibold">إجمالي المعاملات المعروضة</span>
          <div className="text-2xl sm:text-3xl font-extrabold mt-1">
            {totalAmount.toLocaleString()} {teacher.currency_symbol}
          </div>
          <span className="text-[11px] text-teal-100">{payments.length} إيصال سداد</span>
        </div>

        <div>
          <span className="text-teal-200 text-xs font-semibold">الاشتراكات الشهرية</span>
          <div className="text-xl sm:text-2xl font-bold mt-1">
            {(revenueByType['monthly'] || 0).toLocaleString()} {teacher.currency_symbol}
          </div>
        </div>

        <div>
          <span className="text-teal-200 text-xs font-semibold">الحصص المنفردة</span>
          <div className="text-xl sm:text-2xl font-bold mt-1">
            {(revenueByType['lesson'] || 0).toLocaleString()} {teacher.currency_symbol}
          </div>
        </div>

        <div>
          <span className="text-teal-200 text-xs font-semibold">المذكرات والكتب</span>
          <div className="text-xl sm:text-2xl font-bold mt-1">
            {(revenueByType['booklet'] || 0).toLocaleString()} {teacher.currency_symbol}
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="sm:col-span-5 relative">
          <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
          <input
            inputMode="search"
            autoComplete="off"
            autoCorrect="on"
            autoCapitalize="none"
            spellCheck={true}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث برقم الإيصال، اسم الطالب، أو الكود..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pr-10 pl-4 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <div className="sm:col-span-3">
          <ModernSelect
            value={selectedCenterId ? String(selectedCenterId) : ''}
            onChange={(val) => setSelectedCenterId(val ? Number(val) : '')}
            title="اختر السنتر"
            options={[
              { value: '', label: 'جميع السناتر' },
              ...centers.map((c) => ({ value: String(c.id), label: c.name })),
            ]}
            triggerClassName="bg-white dark:bg-slate-800"
          />
        </div>

        <div className="sm:col-span-4 flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
            التاريخ:
          </span>
          <ModernSelect
            value={selectedMonth}
            onChange={(val) => setSelectedMonth(val)}
            title="اختر الشهر"
            layout="grid"
            className="flex-1 min-w-0"
            triggerClassName="border-0 bg-transparent dark:bg-transparent px-1 py-0.5"
            options={[
              { value: '', label: 'جميع الشهور' },
              ...MONTHS_OPTIONS.map((m) => ({
                value: m.num,
                label: m.label,
                group: 'الشهور',
              })),
            ]}
          />
          <ModernSelect
            value={selectedYear}
            onChange={(val) => setSelectedYear(val)}
            title="اختر السنة"
            className="w-20 shrink-0 border-r border-slate-200 dark:border-slate-700 pr-2"
            triggerClassName="border-0 bg-transparent dark:bg-transparent px-1 py-0.5 text-teal-700 dark:text-teal-400 tabular-nums"
            options={knownYears.map((y) => ({
              value: String(y),
              label: String(y),
            }))}
          />
        </div>
      </div>

      {/* TAB 1: TRANSACTIONS & INVOICES LIST */}
      {activeTab === 'transactions' && (
        <div className="space-y-3">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-500">
              جاري تحميل سجلات الدفع...
            </div>
          ) : payments.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-12 text-center text-xs text-slate-500">
              لا توجد معاملات مالية مسجلة بحسب الفلتر المحدد.
            </div>
          ) : (
            <div className="space-y-2.5">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm hover:border-teal-500 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-right"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 flex items-center justify-center shrink-0">
                      <Receipt className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                          {p.student_name}
                        </span>
                        <span className="text-xs text-slate-400">#{p.student_code}</span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {p.invoice_number}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                        <span>{p.group_name} ({p.center_name})</span>
                        <span>·</span>
                        <span className="font-semibold text-teal-700 dark:text-teal-400">
                          {paymentTypeLabels[p.payment_type] || p.payment_type}
                        </span>
                        <span>·</span>
                        <span>{p.associated_period}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                    <div className="text-left">
                      <div className="text-base sm:text-lg font-extrabold text-teal-700 dark:text-teal-400">
                        {p.amount} {teacher.currency_symbol}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {p.payment_date} ({p.payment_time})
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewingInvoice(p)}
                        className="p-1.5 text-slate-400 hover:text-teal-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="معاينة الفاتورة"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditPayment(p)}
                        className="p-1.5 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40"
                        title="تعديل الإيصال"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrint(p)}
                        className="p-1.5 text-slate-400 hover:text-teal-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="طباعة إيصال PDF"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleShareWhatsApp(p)}
                        className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg"
                        title="إرسال الفاتورة لولي الأمر بالواتساب"
                      >
                        <MessageSquare className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRequestDeletePayment(p)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40"
                        title="حذف إيصال السداد نهائياً"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DETAILED REVENUE REPORTS */}
      {activeTab === 'reports' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Revenue by Center */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-700" />
              <span>الإيرادات بحسب المركز التعليمي (السنتر)</span>
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {Object.entries(revenueByCenter).map(([centerName, sum]) => (
                <div key={centerName} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200">{centerName}</span>
                  <span className="font-extrabold text-teal-700 dark:text-teal-400">
                    {sum.toLocaleString()} {teacher.currency_symbol}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Revenue by Group */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-teal-700" />
              <span>الإيرادات بحسب المجموعة الدراسية</span>
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {Object.entries(revenueByGroup).map(([groupName, sum]) => (
                <div key={groupName} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200">{groupName}</span>
                  <span className="font-extrabold text-teal-700 dark:text-teal-400">
                    {sum.toLocaleString()} {teacher.currency_symbol}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal: View Digital Invoice */}
      {viewingInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-teal-700" />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  معاينة الفاتورة الإلكترونية
                </h3>
              </div>
              <button
                onClick={() => setViewingInvoice(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
              <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-700 pb-2">
                <span className="text-slate-500">رقم الفاتورة:</span>
                <span className="font-extrabold text-teal-700 dark:text-teal-400 text-sm">
                  {viewingInvoice.invoice_number}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">اسم الطالب:</span>
                <span className="font-bold text-slate-900 dark:text-white text-sm">
                  {viewingInvoice.student_name} (#{viewingInvoice.student_code})
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">المركز والمجموعة:</span>
                <span className="font-bold">{viewingInvoice.group_name} ({viewingInvoice.center_name})</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">نوع السداد:</span>
                <span className="font-bold">{paymentTypeLabels[viewingInvoice.payment_type] || viewingInvoice.payment_type}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">البيان المرتبط:</span>
                <span className="font-bold">{viewingInvoice.associated_period}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">التاريخ والوقت:</span>
                <span>{viewingInvoice.payment_date} ({viewingInvoice.payment_time})</span>
              </div>
              {viewingInvoice.notes && (
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">ملاحظات:</span>
                  <span>{viewingInvoice.notes}</span>
                </div>
              )}
              <div className="flex justify-between items-center border-t border-slate-200 dark:border-slate-700 pt-2 text-sm font-extrabold text-teal-700 dark:text-teal-400">
                <span>المبلغ المسدد بالكامل:</span>
                <span className="text-base">{viewingInvoice.amount} {teacher.currency_symbol}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  handlePrint(viewingInvoice);
                  setViewingInvoice(null);
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-2 active:scale-95 transition"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة إيصال ورقي / PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = viewingInvoice;
                  setViewingInvoice(null);
                  handleOpenEditPayment(target);
                }}
                className="py-2.5 px-3.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition"
                title="تعديل بيانات الإيصال"
              >
                <Edit2 className="w-4 h-4" />
                <span>تعديل</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleShareWhatsApp(viewingInvoice);
                  setViewingInvoice(null);
                }}
                className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"
              >
                <MessageSquare className="w-4 h-4" />
                <span>واتساب</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleRequestDeletePayment(viewingInvoice);
                }}
                className="py-2.5 px-3 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 text-red-600 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition"
                title="حذف هذا الإيصال نهائياً"
              >
                <Trash2 className="w-4 h-4" />
                <span>حذف</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Receipt */}
      {editingInvoice && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 overflow-y-auto overscroll-none">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 my-auto max-h-[90vh] flex flex-col overflow-hidden text-right animate-in fade-in zoom-in-95 duration-200">
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Edit2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    تعديل بيانات الإيصال{' '}
                    <span dir="ltr" className="inline-block font-mono">
                      ({editingInvoice.invoice_number})
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {editingInvoice.student_name} (#{editingInvoice.student_code}) · {editingInvoice.group_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingInvoice(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              id="edit-payment-form"
              onSubmit={handleSaveEditPayment}
              className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4"
            >
              {/* Student's Months Grid + Custom Month Picker */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <History className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span>الشهور المدفوعة وإمكانية اختيار شهر آخر</span>
                  </h4>
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      شهر مخصص:
                    </label>
                    <input
                      type="month"
                      value={editSelectedMonthKey}
                      onChange={(e) => {
                        const nextKey = e.target.value;
                        setEditSelectedMonthKey(nextKey);
                        if (nextKey) {
                          setEditAssociatedPeriod(
                            formatPeriodFromMonthKey(nextKey, editPaymentType)
                          );
                        }
                      }}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>

                {loadingEditStudentPayments ? (
                  <div className="py-3 text-center text-xs text-slate-500">
                    جاري تحميل الشهور المدفوعة للطالب...
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      اضغط على أي مربع شهر مدفوع لتعديله هو فقط، أو اختر شهراً آخر لتعيين الإيصال له:
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-52 overflow-y-auto p-1.5">
                      {editMonthSlots.map((slot) => {
                        const isSelected = editSelectedMonthKey === slot.key;
                        const containsCurrentInvoice = slot.matchingPayments.some(
                          (p) => p.id === editingInvoice.id
                        );
                        const isActiveCard = editSelectedMonthKey
                          ? isSelected
                          : containsCurrentInvoice;
                        return (
                          <button
                            key={slot.key}
                            type="button"
                            onClick={() => {
                              if (!containsCurrentInvoice && slot.matchingPayments.length > 0) {
                                const targetReceipt =
                                  slot.matchingPayments.find(
                                    (p) => p.payment_type === 'monthly'
                                  ) || slot.matchingPayments[0];
                                setEditingInvoice(targetReceipt);
                                setEditPaymentType(targetReceipt.payment_type || 'monthly');
                                setEditAmount(targetReceipt.amount);
                                setEditPaymentDate(targetReceipt.payment_date || '');
                                setEditAssociatedPeriod(targetReceipt.associated_period || '');
                                setEditSelectedMonthKey(slot.key);
                                setEditNotes(targetReceipt.notes || '');
                                setEditFormError(null);
                              } else {
                                setEditSelectedMonthKey(slot.key);
                                setEditAssociatedPeriod(
                                  formatPeriodFromMonthKey(slot.key, editPaymentType)
                                );
                              }
                            }}
                            className={`p-2.5 rounded-xl border text-right transition flex flex-col justify-between active:scale-[0.98] ${
                              slot.isMonthlyPaid
                                ? 'bg-emerald-50 dark:bg-emerald-950/55 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                                : slot.hasAnyPayment
                                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                                : isActiveCard
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-50'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-teal-400'
                            } ${
                              isActiveCard
                                ? '!border-2 !border-amber-500 dark:!border-amber-300 ring-[3px] ring-amber-400 dark:ring-amber-300 ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-900 shadow-[0_0_16px_rgba(251,191,36,0.4)]'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                                الشهر #{slot.seq}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {isActiveCard && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-black leading-none">
                                    محدد
                                  </span>
                                )}
                                {slot.isMonthlyPaid && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                )}
                              </div>
                            </div>
                            <div className="text-[11px] font-extrabold mt-0.5 tabular-nums">
                              شهر {slot.monthNum} ({slot.ar}) {slot.year}
                            </div>
                            <div className={`text-[10px] font-bold mt-0.5 ${isActiveCard ? 'text-amber-700 dark:text-amber-300 font-extrabold' : ''}`}>
                              {isActiveCard
                                ? slot.hasAnyPayment
                                  ? `✓ قيد التعديل (${slot.paidAmount} ${teacher.currency_symbol})`
                                  : '✓ محدد حالياً'
                                : slot.isMonthlyPaid
                                ? `✓ مدفوع (${slot.paidAmount} ${teacher.currency_symbol})`
                                : slot.hasAnyPayment
                                ? `سداد جزئي (${slot.paidAmount} ${teacher.currency_symbol})`
                                : 'لم يُدفع بعد'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  نوع السداد:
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
                        setEditPaymentType(nextType);
                        if (editSelectedMonthKey) {
                          setEditAssociatedPeriod(
                            formatPeriodFromMonthKey(editSelectedMonthKey, nextType)
                          );
                        }
                      }}
                      className={`py-2 px-3 text-xs font-medium rounded-xl border transition-all text-center ${
                        editPaymentType === item.id
                          ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-600 text-teal-800 dark:text-teal-300 font-bold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المبلغ المسدد ({teacher.currency_symbol}): *
                  </label>
                  <div className="relative">
                    <NumericInput
                      min="1"
                      step="any"
                      required
                      value={editAmount}
                      onValueChange={(val) => setEditAmount(val === '' ? '' : Number(val))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-extrabold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 tabular-nums"
                    />
                    <span className="absolute left-3.5 top-2.5 text-xs font-bold text-slate-400">
                      {teacher.currency_symbol}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    تاريخ السداد: *
                  </label>
                  <input
                    type="date"
                    required
                    value={editPaymentDate}
                    onChange={(e) => setEditPaymentDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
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
                  value={editAssociatedPeriod}
                  onChange={(e) => setEditAssociatedPeriod(e.target.value)}
                  placeholder="مثال: شهر 11 (نوفمبر) 2026"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ملاحظات الإيصال:
                </label>
                <input
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="مثال: سداد نقدي مباشر"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {editFormError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                  {editFormError}
                </div>
              )}
            </form>

            <div className="shrink-0 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 flex items-center gap-2">
              <button
                type="submit"
                form="edit-payment-form"
                disabled={isSavingEdit}
                className="flex-1 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm active:scale-95 transition flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                <span>{isSavingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
              </button>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingInvoice(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirm Payment Deletion */}
      {invoiceToDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-right animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 text-red-600">
              <div className="w-11 h-11 rounded-2xl bg-red-100 dark:bg-red-950/60 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  تأكيد حذف إيصال السداد
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  هذا الإجراء نهائي ولا يمكن التراجع عنه
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">رقم الإيصال:</span>
                <span className="font-extrabold font-mono text-slate-900 dark:text-white">
                  {invoiceToDelete.invoice_number}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">الطالب:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {invoiceToDelete.student_name}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">المبلغ:</span>
                <span className="font-extrabold text-red-600 dark:text-red-400 tabular-nums">
                  {invoiceToDelete.amount} {teacher.currency_symbol}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDeletePayment}
                className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-sm active:scale-95 transition flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isDeleting ? 'جاري الحذف...' : 'تأكيد الحذف النهائي'}</span>
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setInvoiceToDelete(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick / New Payment Modal with Student Search & Paid Months Viewer */}
      {(isNewPaymentOpen || selectedStudentForPay) && (
        <QuickPaymentModal
          student={selectedStudentForPay}
          studentsList={students}
          allowStudentSearch={true}
          teacher={teacher}
          onSuccess={() => {
            loadData();
            setUnpaidVersion((v) => v + 1);
          }}
          onClose={() => {
            setIsNewPaymentOpen(false);
            setSelectedStudentForPay(null);
          }}
        />
      )}

      {/* Modal: Students With Unpaid Remaining Months */}
      {isUnpaidModalOpen && (() => {
        const yearMonths = getFilterMonthsByYears();
        const filteredGroupsForCenter = groups.filter(
          (g) => !unpaidCenterId || g.center_id === Number(unpaidCenterId)
        );
        const withPhoneCount = unpaidRows.filter(
          (r) => r.student.parent_whatsapp && r.student.parent_whatsapp.trim() !== ''
        ).length;
        const totalRemainingSum = unpaidRows.reduce((s, r) => s + r.remainingAmount, 0);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4">
            <div className="w-full max-w-3xl max-h-[90dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden text-right">
              {/* Top Header with Send Alert Button */}
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                    طلبة عليها شهور متبقية
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    إجمالي المتبقي: {unpaidRows.length} طالب · {totalRemainingSum.toLocaleString()} {teacher.currency_symbol}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={unpaidRows.length === 0 || withPhoneCount === 0}
                    onClick={handleSendUnpaidWhatsApp}
                    className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-extrabold text-xs shadow-sm active:scale-95 transition"
                    title="إرسال تنبيه بالواتساب باستخدام قالب (طلبة عليها فلوس متبقية)"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إرسال تنبيه ({withPhoneCount})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsUnpaidModalOpen(false)}
                    aria-label="إغلاق"
                    className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Filters + Student List */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      السنتر:
                    </label>
                    <ModernSelect
                      value={unpaidCenterId ? String(unpaidCenterId) : ''}
                      onChange={(val) => {
                        const cId = val ? Number(val) : '';
                        setUnpaidCenterId(cId);
                        if (
                          cId &&
                          unpaidGroupId &&
                          !groups.some(
                            (g) => g.id === Number(unpaidGroupId) && g.center_id === cId
                          )
                        ) {
                          setUnpaidGroupId('');
                        }
                      }}
                      title="اختر السنتر"
                      options={[
                        { value: '', label: 'كل السناتر' },
                        ...centers.map((c) => ({ value: String(c.id), label: c.name })),
                      ]}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      المجموعة:
                    </label>
                    <ModernSelect
                      value={unpaidGroupId ? String(unpaidGroupId) : ''}
                      onChange={(val) => setUnpaidGroupId(val ? Number(val) : '')}
                      title="اختر المجموعة"
                      options={[
                        { value: '', label: 'كل المجموعات' },
                        ...filteredGroupsForCenter.map((g) => ({
                          value: String(g.id),
                          label: `${g.name} - ${g.grade}`,
                          sublabel: g.center_name,
                        })),
                      ]}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      الشهر:
                    </label>
                    <ModernSelect
                      value={unpaidMonth}
                      onChange={(val) => setUnpaidMonth(val)}
                      title="اختر الشهر"
                      layout="grid"
                      options={[
                        { value: 'all', label: 'كل الشهور' },
                        ...yearMonths.map((m) => ({
                          value: m.value,
                          label: m.label,
                          group: `سنة ${m.year}`,
                        })),
                      ]}
                    />
                  </div>
                </div>

                {loadingUnpaid ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    جاري فحص سجلات سداد الطلبة...
                  </div>
                ) : unpaidRows.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    لا يوجد طلاب عليهم شهور متبقية حسب التحديد الحالي.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {unpaidRows.map((row) => (
                      <div
                        key={row.student.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-extrabold text-teal-700 dark:text-teal-400 tabular-nums">
                              #{row.student.student_code}
                            </span>
                            <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                              {row.student.full_name}
                            </span>
                            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                              · {row.unpaidMonths.length} شهر متبقي
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {row.groupName} ({row.centerName})
                          </div>
                          <div className="text-[11px] font-bold text-red-600 dark:text-red-400">
                            الشهور المتبقية: {row.unpaidMonthsText}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/70 dark:border-slate-700">
                          <div className="text-left tabular-nums">
                            <div className="text-sm font-extrabold text-amber-700 dark:text-amber-300">
                              {row.remainingAmount.toLocaleString()} {teacher.currency_symbol}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              ({row.monthlyFee} {teacher.currency_symbol} / شهر)
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStudentForPay(row.student);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold active:scale-95 transition"
                          >
                            سداد
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setIsUnpaidModalOpen(false)}
                  className="px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Bulk WhatsApp Dispatcher for Unpaid Remaining Months */}
      {isUnpaidBulkOpen && unpaidBulkQueue.length > 0 && (
        <WhatsAppBulkDispatcherModal
          isOpen={isUnpaidBulkOpen}
          onClose={() => setIsUnpaidBulkOpen(false)}
          title="إرسال تنبيه واتساب: طلبة عليها فلوس متبقية"
          subtitle={`${
            unpaidCenterId
              ? centers.find((c) => c.id === Number(unpaidCenterId))?.name || 'السنتر'
              : 'كل السناتر'
          } · ${
            unpaidGroupId
              ? groups.find((g) => g.id === Number(unpaidGroupId))?.name || 'المجموعة'
              : 'كل المجموعات'
          } · ${
            unpaidMonth === 'all' ? 'كل الشهور' : unpaidMonth
          } · الإجمالي: ${unpaidBulkQueue.length} رسالة`}
          messageType="bulk"
          items={unpaidBulkQueue}
          availableGroups={groups.map((g) => ({ id: g.id, name: g.name }))}
          onItemsUpdate={(updated) => setUnpaidBulkQueue(updated)}
        />
      )}

      {/* Modal: Excel Bulk Import Preview & Confirmation for Payments */}
      {excelImportPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-4xl my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-teal-50 dark:bg-teal-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    مراجعة واستعادة المدفوعات من ملف Excel
                  </h3>
                  <span className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold block truncate max-w-xs sm:max-w-md">
                    الملف: {excelImportPreview.fileName} · إجمالي العمليات المستخرجة: {excelImportPreview.rows.length} إيصال
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExcelImportPreview(null)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    عند وجود رقم إيصال مسجل مسبقاً:
                  </label>
                  <ModernSelect
                    title="عند وجود رقم إيصال مسجل مسبقاً"
                    value={importDuplicateMode}
                    onChange={(val) => setImportDuplicateMode(val as any)}
                    triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    options={[
                      {
                        value: 'skip_existing_invoice',
                        label: 'تخطي الإيصالات المسجلة مسبقاً وإضافة الجديد فقط (موصى به)',
                      },
                      {
                        value: 'update_existing_invoice',
                        label: 'تحديث بيانات الإيصالات المسجلة مسبقاً',
                      },
                      {
                        value: 'always_create_new',
                        label: 'تسجيل كل الصفوف كإيصالات جديدة بأرقام متسلسلة',
                      },
                    ]}
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المجموعة الافتراضية (إذا خلا صف من اسم المجموعة):
                  </label>
                  <ModernSelect
                    title="المجموعة الافتراضية للاستيراد"
                    value={String(importFallbackGroupId)}
                    onChange={(val) => setImportFallbackGroupId(val ? Number(val) : '')}
                    placeholder="سيتم إنشاء مجموعة تلقائياً"
                    triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    options={
                      groups.length === 0
                        ? [{ value: '', label: 'سيتم إنشاء مجموعة تلقائياً' }]
                        : groups.map((g) => ({
                            value: String(g.id),
                            label: g.name,
                            sublabel: g.center_name || undefined,
                          }))
                    }
                  />
                </div>

                <label className="sm:col-span-2 inline-flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={importAutoCreateEntities}
                    onChange={(e) => setImportAutoCreateEntities(e.target.checked)}
                    className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 cursor-pointer"
                  />
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    إنشاء أي طالب أو مجموعة أو سنتر موجود بالملف وغير مسجل بالنظام تلقائياً (مثالي للنقل لجهاز جديد)
                  </span>
                </label>
              </div>

              <ImportMonthScopeSelector
                monthItems={paymentImportMonthItems}
                scope={importMonthScope}
                onScopeChange={setImportMonthScope}
                selectedMonths={importSelectedMonths}
                onToggleMonth={(m) =>
                  setImportSelectedMonths((prev) =>
                    prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
                  )
                }
                onSelectAllMonths={() =>
                  setImportSelectedMonths(paymentImportMonthItems.map((m) => m.month))
                }
                onClearMonths={() => setImportSelectedMonths([])}
                totalRows={excelImportPreview.rows.length}
                filteredRowsCount={filteredImportRows.length}
              />

              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-extrabold sticky top-0 z-10">
                      <tr>
                        <th className="p-2.5 text-center w-12">م</th>
                        <th className="p-2.5">رقم الإيصال</th>
                        <th className="p-2.5 text-center">الكود</th>
                        <th className="p-2.5">اسم الطالب</th>
                        <th className="p-2.5">المجموعة</th>
                        <th className="p-2.5">نوع السداد</th>
                        <th className="p-2.5">البيان / الفترة</th>
                        <th className="p-2.5 text-center">المبلغ</th>
                        <th className="p-2.5 text-center">التاريخ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredImportRows.slice(0, 150).map((row, i) => (
                        <tr key={`${row.rowNumber}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-2 text-center text-slate-400 font-mono">{i + 1}</td>
                          <td className="p-2 font-mono font-bold text-slate-700 dark:text-slate-300">
                            {row.invoice_number || 'تلقائي'}
                          </td>
                          <td className="p-2 text-center font-mono font-bold text-teal-700 dark:text-teal-400">
                            {row.student_code ? `#${row.student_code}` : 'تلقائي'}
                          </td>
                          <td className="p-2 font-bold text-slate-900 dark:text-white">
                            {row.student_name || `طالب #${row.student_code}`}
                          </td>
                          <td className="p-2 text-slate-700 dark:text-slate-300">
                            {row.group_name || <span className="text-slate-400">تلقائي</span>}
                          </td>
                          <td className="p-2 text-teal-700 dark:text-teal-400 font-semibold">
                            {paymentTypeLabels[row.payment_type] || row.payment_type}
                          </td>
                          <td className="p-2 text-slate-600 dark:text-slate-400">
                            {row.associated_period}
                          </td>
                          <td className="p-2 text-center font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {row.amount} {teacher.currency_symbol}
                          </td>
                          <td className="p-2 text-center font-mono" dir="ltr">
                            {row.payment_date || 'اليوم'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredImportRows.length === 0 && (
                  <div className="px-3 py-6 text-center text-xs font-bold text-amber-700 dark:text-amber-300">
                    لا توجد إيصالات مطابقة للشهور المحددة. اختر شهراً واحداً على الأقل أعلاه.
                  </div>
                )}
                {filteredImportRows.length > 150 && (
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 text-[11px] font-bold text-slate-500 text-center border-t border-slate-200 dark:border-slate-700">
                    يتم عرض أول 150 عملية للمعاينة — سيتم تسجيل جميع العمليات المحددة ({filteredImportRows.length} إيصال) عند الضغط على استعادة وتسجيل.
                  </div>
                )}
              </div>
            </div>

            <div className="shrink-0 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setExcelImportPreview(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmExcelBulkImport}
                disabled={filteredImportRows.length === 0}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-extrabold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 shadow-md active:scale-95 transition"
              >
                <Check className="w-4 h-4" />
                <span>استعادة وتسجيل ({filteredImportRows.length} إيصال)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Live Registration Timer Panel */}
      {importTimerModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-teal-200 dark:border-teal-800 text-center space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="w-16 h-16 rounded-2xl bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 mx-auto flex items-center justify-center">
              <Clock className="w-8 h-8 animate-spin" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                البرنامج يسجل البيانات الآن
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                جاري استعادة وتسجيل ({importTimerModal.totalRows}) إيصال سداد وحفظها بشكل دائم على جهازك...
              </p>
            </div>

            <div className="py-3 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                عداد وقت التسجيل
              </div>
              <div className="text-3xl font-black font-mono tabular-nums text-teal-700 dark:text-teal-400" dir="ltr">
                {(() => {
                  const totalSec = Math.floor(importTimerModal.elapsedMs / 1000);
                  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
                  const secs = String(totalSec % 60).padStart(2, '0');
                  const tenths = Math.floor((importTimerModal.elapsedMs % 1000) / 100);
                  return `${mins}:${secs}.${tenths}`;
                })()}
              </div>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full w-2/3 bg-teal-600 rounded-full animate-pulse" />
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {notice && (
        <div
          className={`fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[70] px-5 py-3 rounded-2xl shadow-2xl border flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-200 ${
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

      {/* Modal: Bulk / Month-Scoped Delete Payments */}
      {bulkDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-rose-200 dark:border-rose-900/70 overflow-hidden text-right animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  حذف الماليات وسجلات السداد
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !isBulkDeleting && setBulkDeleteModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {bulkDeleteLoadingPreview ? (
                <div className="py-10 text-center text-xs font-bold text-slate-500">
                  جاري تحميل إحصائيات الماليات والشهور...
                </div>
              ) : !bulkDeleteSummary || bulkDeleteSummary.totalCount === 0 ? (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200 text-center">
                  لا توجد أي ماليات أو إيصالات سداد مسجلة حالياً للحذف.
                </div>
              ) : (
                <>
                  {/* Scope Selection */}
                  <div className="space-y-2">
                    <div className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                      اختر نطاق الحذف:
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setBulkDeleteScope('all')}
                        disabled={isBulkDeleting}
                        className={`p-3.5 rounded-2xl border text-right transition ${
                          bulkDeleteScope === 'all'
                            ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                            حذف كل الماليات
                          </span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-rose-100 dark:bg-rose-900/70 text-rose-800 dark:text-rose-200 tabular-nums">
                            {bulkDeleteSummary.totalCount} إيصال
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          كل الشهور والمجموعات ({bulkDeleteSummary.totalAmount.toLocaleString('en-US')}{' '}
                          {teacher.currency_symbol})
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBulkDeleteScope('months')}
                        disabled={isBulkDeleting}
                        className={`p-3.5 rounded-2xl border text-right transition ${
                          bulkDeleteScope === 'months'
                            ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                            حذف شهور معينة
                          </span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 tabular-nums">
                            {bulkDeleteSummary.months.length} شهر
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          تحديد شهر واحد أو عدة شهور فقط للحذف
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* Month Multi-Select Grid */}
                  {bulkDeleteScope === 'months' && (
                    <div className="space-y-2.5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                          حدد الشهور المراد حذف مالياتها:
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setBulkDeleteSelectedMonths(bulkDeleteSummary.months.map((m) => m.month))
                            }
                            className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                          >
                            تحديد الكل
                          </button>
                          <span className="text-slate-300 dark:text-slate-600">|</span>
                          <button
                            type="button"
                            onClick={() => setBulkDeleteSelectedMonths([])}
                            className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:underline"
                          >
                            إلغاء التحديد
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-0.5">
                        {bulkDeleteSummary.months.map((m) => {
                          const checked = bulkDeleteSelectedMonths.includes(m.month);
                          return (
                            <button
                              key={m.month}
                              type="button"
                              onClick={() => handleToggleBulkDeleteMonth(m.month)}
                              className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-right transition ${
                                checked
                                  ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-100'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                    checked
                                      ? 'bg-rose-600 border-rose-600 text-white'
                                      : 'border-slate-300 dark:border-slate-600'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3 stroke-[3]" />}
                                </span>
                                <span className="text-xs font-extrabold truncate">
                                  {formatArabicMonthYear(m.month)}
                                </span>
                              </div>
                              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                {m.count} ({m.totalAmount.toLocaleString('en-US')} {teacher.currency_symbol})
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Summary Warning Box */}
                  {(() => {
                    const targetCount =
                      bulkDeleteScope === 'all'
                        ? bulkDeleteSummary.totalCount
                        : bulkDeleteSummary.months
                            .filter((m) => bulkDeleteSelectedMonths.includes(m.month))
                            .reduce((s, m) => s + m.count, 0);
                    const targetAmount =
                      bulkDeleteScope === 'all'
                        ? bulkDeleteSummary.totalAmount
                        : bulkDeleteSummary.months
                            .filter((m) => bulkDeleteSelectedMonths.includes(m.month))
                            .reduce((s, m) => s + m.totalAmount, 0);

                    return targetCount > 0 ? (
                      <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-xs space-y-1.5">
                        <div className="font-extrabold text-rose-800 dark:text-rose-200 tabular-nums">
                          سيتم حذف ({targetCount}) إيصال سداد بإجمالي ({targetAmount.toLocaleString('en-US')}{' '}
                          {teacher.currency_symbol})
                        </div>
                        <p className="text-rose-700 dark:text-rose-300 leading-relaxed">
                          تنبيه: هذا الإجراء نهائي ولا يمكن التراجع عنه بعد الحذف من قاعدة البيانات، ولن تتأثر بيانات الطلبة أو المجموعات نفسها. يمكنك تصدير نسخة Excel قبل الحذف إذا أردت الاحتفاظ بأرشيف.
                        </p>
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200">
                        حدد شهراً واحداً على الأقل من القائمة أعلاه للمتابعة.
                      </div>
                    );
                  })()}
                </>
              )}
            </div>

            <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900">
              {(() => {
                const targetCount = !bulkDeleteSummary
                  ? 0
                  : bulkDeleteScope === 'all'
                  ? bulkDeleteSummary.totalCount
                  : bulkDeleteSummary.months
                      .filter((m) => bulkDeleteSelectedMonths.includes(m.month))
                      .reduce((s, m) => s + m.count, 0);
                return (
                  <button
                    type="button"
                    onClick={handleConfirmBulkDeletePayments}
                    disabled={bulkDeleteLoadingPreview || targetCount === 0 || isBulkDeleting}
                    className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-extrabold text-xs shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>
                      {isBulkDeleting
                        ? 'جاري حذف الماليات...'
                        : bulkDeleteScope === 'all'
                        ? `تأكيد حذف كل الماليات (${targetCount})`
                        : `تأكيد حذف ماليات الشهور المحددة (${targetCount})`}
                    </span>
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={() => setBulkDeleteModalOpen(false)}
                disabled={isBulkDeleting}
                className="w-full py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Export Scope & Month Selection */}
      <ExportMonthSelectionModal
        isOpen={exportModalOpen}
        exportFormat={exportModalFormat}
        title="تصدير سجل الماليات والإيصالات"
        totalRecordsCount={exportCandidatePayments.length}
        totalSummaryText={`كل العمليات (${exportCandidatePayments
          .reduce((s, p) => s + Number(p.amount || 0), 0)
          .toLocaleString('en-US')} ${teacher.currency_symbol})`}
        monthItems={paymentExportMonthItems}
        scope={exportScope}
        onScopeChange={setExportScope}
        selectedMonths={exportSelectedMonths}
        onToggleMonth={(m) =>
          setExportSelectedMonths((prev) =>
            prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
          )
        }
        onSelectAllMonths={() => setExportSelectedMonths(paymentExportMonthItems.map((m) => m.month))}
        onClearMonths={() => setExportSelectedMonths([])}
        onConfirm={handleConfirmPaymentsExport}
        onClose={() => setExportModalOpen(false)}
        isExporting={exportingType !== null}
      />

      {/* Modal: Pre-Upload Import Scope Selection */}
      <ImportScopePromptModal
        isOpen={importPromptOpen}
        title="تحميل واستعادة الماليات (Excel)"
        description="حدد نطاق الاستعادة قبل اختيار الملف حتى لا يتم تجاهل أي شهور أو تداخل الإيصالات"
        availableMonths={importPromptMonthOptions}
        scope={importPromptScope}
        onScopeChange={setImportPromptScope}
        selectedMonths={importPromptSelectedMonths}
        onToggleMonth={(m) =>
          setImportPromptSelectedMonths((prev) =>
            prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
          )
        }
        onSelectAllMonths={() =>
          setImportPromptSelectedMonths(importPromptMonthOptions.map((m) => m.month))
        }
        onClearMonths={() => setImportPromptSelectedMonths([])}
        selectAfterLoad={importPromptSelectAfterLoad}
        onToggleSelectAfterLoad={setImportPromptSelectAfterLoad}
        onProceedPickFile={handleProceedPaymentsImportPickFile}
        onClose={() => setImportPromptOpen(false)}
      />
    </div>
  );
};
