import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Users,
  UserPlus,
  User,
  Search,
  Filter,
  Edit2,
  Trash2,
  Archive,
  ArrowRightLeft,
  History,
  Phone,
  MessageSquare,
  FileText,
  FileSpreadsheet,
  CreditCard,
  CheckCircle,
  Check,
  X,
  AlertTriangle,
  AlertCircle,
  ExternalLink,
  LayoutGrid,
  List,
  RotateCcw,
  QrCode,
  Upload,
  Clock,
} from 'lucide-react';
import { Student, EducationalCenter, EducationalGroup, TeacherSettings } from '../types';
import {
  getStudents,
  getCenters,
  getGroups,
  getNextStudentCode,
  createStudent,
  updateStudent,
  transferStudentGroup,
  toggleArchiveStudent,
  deleteStudentPermanent,
  getGroupStudentsCount,
  deleteStudentsByGroup,
  prepareWhatsAppMessage,
  bulkImportStudents,
  toEnglishDigits,
  type ExcelImportStudentRow,
} from '../services/dataService';
import { showAppAlert, showAppConfirm } from '../services/appDialogService';
import { openWhatsAppDeepLinkSafe } from '../services/nativeExternalLauncher';
import { sound } from '../services/soundService';
import { getTemplateOrDefault } from '../constants/messageTemplates';
import { QuickPaymentModal } from './QuickPaymentModal';
import { StudentQrModal } from './common/StudentQrModal';
import { NumericInput } from './common/NumericInput';
import { ModernSelect } from './common/ModernSelect';
import {
  PDF_ISSUER_FOOTER_TEXT,
  generatePdfBlobFromHtml,
  printHtmlDocument,
  sanitizeFileNamePart,
} from '../services/pdfService';
import {
  prepareExportTarget,
  saveExportedFile,
} from '../services/exportFolderService';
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

function getStudentMonthKey(regDate?: string | null): string {
  const clean = (regDate || '').trim();
  return /^\d{4}-\d{2}/.test(clean) ? clean.slice(0, 7) : UNDATED_MONTH_KEY;
}

interface StudentsViewProps {
  teacher: TeacherSettings;
  onNavigateToReport: (studentId: number) => void;
  initialSearch?: string;
  isAddModalOpenInitially?: boolean;
  onCloseInitialAdd?: () => void;
}

export const StudentsView: React.FC<StudentsViewProps> = ({
  teacher,
  onNavigateToReport,
  initialSearch,
  isAddModalOpenInitially,
  onCloseInitialAdd,
}) => {
  const [students, setStudents] = useState<Student[]>([]);
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [groups, setGroups] = useState<EducationalGroup[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState(initialSearch || '');
  const [selectedCenterId, setSelectedCenterId] = useState<number | ''>('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | ''>('');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');

  // Modals
  const [isAddOpen, setIsAddOpen] = useState(isAddModalOpenInitially || false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [transferringStudent, setTransferringStudent] = useState<Student | null>(null);
  const [transferGroupId, setTransferGroupId] = useState<number | ''>('');
  const [deletingStudent, setDeletingStudent] = useState<Student | null>(null);
  const [historyStudent, setHistoryStudent] = useState<Student | null>(null);
  const [paymentStudent, setPaymentStudent] = useState<Student | null>(null);
  const [qrStudent, setQrStudent] = useState<Student | null>(null);

  // Excel Bulk Import State
  const excelImportInputRef = React.useRef<HTMLInputElement>(null);
  const [excelImportPreview, setExcelImportPreview] = useState<{
    fileName: string;
    rows: ExcelImportStudentRow[];
  } | null>(null);
  const [importDuplicateMode, setImportDuplicateMode] = useState<
    'skip_same_assign_new' | 'update_existing' | 'skip_existing'
  >('skip_same_assign_new');
  const [importAutoCreateGroups, setImportAutoCreateGroups] = useState(true);
  const [importFallbackGroupId, setImportFallbackGroupId] = useState<number | ''>('');
  const [importTimerModal, setImportTimerModal] = useState<{
    totalRows: number;
    elapsedMs: number;
  } | null>(null);

  // Bulk delete students by group modal state
  const [bulkDeleteGroupModalOpen, setBulkDeleteGroupModalOpen] = useState(false);
  const [bulkDeleteTargetGroupId, setBulkDeleteTargetGroupId] = useState<number | ''>('');
  const [bulkDeleteTargetCount, setBulkDeleteTargetCount] = useState<number>(0);
  const [bulkDeletingGroup, setBulkDeletingGroup] = useState(false);

  // Export state & inline notices
  const [exportingType, setExportingType] = useState<'pdf' | 'excel' | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModalFormat, setExportModalFormat] = useState<'pdf' | 'excel'>('pdf');
  const [exportScope, setExportScope] = useState<'all' | 'months'>('all');
  const [exportSelectedMonths, setExportSelectedMonths] = useState<string[]>([]);
  const [importMonthScope, setImportMonthScope] = useState<'all' | 'months'>('all');
  const [importSelectedMonths, setImportSelectedMonths] = useState<string[]>([]);
  const [importPromptOpen, setImportPromptOpen] = useState(false);
  const [importPromptScope, setImportPromptScope] = useState<'all' | 'months'>('all');
  const [importPromptSelectedMonths, setImportPromptSelectedMonths] = useState<string[]>([]);
  const [importPromptSelectAfterLoad, setImportPromptSelectAfterLoad] = useState(false);
  const pendingImportConfigRef = React.useRef<{
    scope: 'all' | 'months';
    selectedMonths: string[];
    selectAfterLoad: boolean;
  }>({
    scope: 'all',
    selectedMonths: [],
    selectAfterLoad: false,
  });
  const [exportNotice, setExportNotice] = useState<{
    text: string;
    type: 'success' | 'error';
    blockedByIframe?: boolean;
  } | null>(null);

  const showExportNotice = (
    text: string,
    type: 'success' | 'error' = 'success',
    blockedByIframe?: boolean
  ) => {
    setExportNotice({ text, type, blockedByIframe });
    if (!blockedByIframe) {
      window.setTimeout(() => {
        setExportNotice((prev) => (prev?.text === text ? null : prev));
      }, 4500);
    }
  };

  // Form State
  const [formCode, setFormCode] = useState<number | ''>('');
  const [formName, setFormName] = useState('');
  const [formCenterId, setFormCenterId] = useState<number | ''>('');
  const [formGroupId, setFormGroupId] = useState<number | ''>('');
  const [formStage, setFormStage] = useState('الثانوية');
  const [formGrade, setFormGrade] = useState('الصف الأول الثانوي');
  const [formParentPhone, setFormParentPhone] = useState('');
  const [formStudentPhone, setFormStudentPhone] = useState('');
  const [formHasSibling, setFormHasSibling] = useState<boolean>(false);
  const [formDiscountType, setFormDiscountType] = useState<'none' | 'sibling' | 'special' | 'percentage' | 'fixed'>('none');
  const [formDiscountValue, setFormDiscountValue] = useState<number | ''>(0);
  const [formNotes, setFormNotes] = useState('');
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const STAGE_OPTIONS = ['الثانوية', 'الإعدادية', 'الابتدائية'];
  const GRADES_BY_STAGE: Record<string, string[]> = {
    'الثانوية': ['الصف الأول الثانوي', 'الصف الثاني الثانوي', 'الصف الثالث الثانوي'],
    'الإعدادية': ['الصف الأول الإعدادي', 'الصف الثاني الإعدادي', 'الصف الثالث الإعدادي'],
    'الابتدائية': ['الصف الرابع الابتدائي', 'الصف الخامس الابتدائي', 'الصف السادس الابتدائي'],
  };

  const loadData = async () => {
    try {
      setLoading(true);
      const cList = await getCenters();
      const gList = await getGroups();
      setCenters(cList);
      if (cList.length === 1 && Number(selectedCenterId) !== cList[0].id) {
        setSelectedCenterId(cList[0].id);
      }
      setGroups(gList);

      const sList = await getStudents({
        center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
        group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
        is_archived: 0,
        search: searchQuery,
      });
      setStudents(sList);
    } catch (e) {
      console.error('Error loading students:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedCenterId, selectedGroupId, searchQuery]);

  // Lock body scroll when modal is open
  useEffect(() => {
    if (
      isAddOpen ||
      editingStudent ||
      transferringStudent ||
      deletingStudent ||
      bulkDeleteGroupModalOpen ||
      paymentStudent ||
      qrStudent ||
      excelImportPreview ||
      importTimerModal ||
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
    isAddOpen,
    editingStudent,
    transferringStudent,
    deletingStudent,
    bulkDeleteGroupModalOpen,
    paymentStudent,
    qrStudent,
    excelImportPreview,
    importTimerModal,
    exportModalOpen,
    importPromptOpen,
  ]);

  // Open modal if triggered initially from parent
  useEffect(() => {
    if (isAddModalOpenInitially) {
      handleOpenAdd();
    }
  }, [isAddModalOpenInitially]);

  // Open Add modal with auto-next student code and currently selected center/group defaults
  const handleOpenAdd = async () => {
    setFormError(null);
    setFormName('');
    setFormParentPhone('');
    setFormStudentPhone('');
    setFormHasSibling(false);
    setFormDiscountType('none');
    setFormDiscountValue(0);
    setFormNotes('');
    setFormDate(new Date().toISOString().slice(0, 10));

    const [nextCode, cList, gList] = await Promise.all([
      getNextStudentCode(),
      centers.length > 0 ? Promise.resolve(centers) : getCenters(),
      groups.length > 0 ? Promise.resolve(groups) : getGroups(),
    ]);
    setFormCode(nextCode);
    if (centers.length === 0 && cList.length > 0) setCenters(cList);
    if (groups.length === 0 && gList.length > 0) setGroups(gList);

    const activeGroup = selectedGroupId
      ? gList.find((g) => g.id === Number(selectedGroupId))
      : undefined;
    const activeCenter = selectedCenterId
      ? cList.find((c) => c.id === Number(selectedCenterId))
      : undefined;

    if (activeGroup) {
      setFormCenterId(activeGroup.center_id);
      setFormGroupId(activeGroup.id);
      setFormStage(activeGroup.stage);
      setFormGrade(activeGroup.grade);
    } else if (activeCenter) {
      setFormCenterId(activeCenter.id);
      const matchingGroups = gList.filter((g) => g.center_id === activeCenter.id);
      if (matchingGroups.length > 0) {
        setFormGroupId(matchingGroups[0].id);
        setFormStage(matchingGroups[0].stage);
        setFormGrade(matchingGroups[0].grade);
      } else {
        setFormGroupId('');
      }
    } else if (cList.length > 0) {
      setFormCenterId(cList[0].id);
      const matchingGroups = gList.filter((g) => g.center_id === cList[0].id);
      if (matchingGroups.length > 0) {
        setFormGroupId(matchingGroups[0].id);
        setFormStage(matchingGroups[0].stage);
        setFormGrade(matchingGroups[0].grade);
      } else {
        setFormGroupId('');
      }
    }
    setIsAddOpen(true);
  };

  // Open Edit modal
  const handleOpenEdit = (student: Student) => {
    setFormError(null);
    setEditingStudent(student);
    setFormCode(student.student_code);
    setFormName(student.full_name);
    setFormCenterId(student.center_id);
    setFormGroupId(student.group_id);
    setFormStage(student.stage);
    setFormGrade(student.grade);
    setFormParentPhone(student.parent_whatsapp || '');
    setFormStudentPhone(student.student_phone || '');
    setFormHasSibling(student.has_sibling === 1);
    setFormDiscountType(student.discount_type || 'none');
    setFormDiscountValue(student.discount_value || 0);
    setFormNotes(student.notes || '');
    setFormDate(student.registration_date);
  };

  // Submit Add or Edit
  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!formName.trim() || !formGroupId || !formCenterId) {
      setFormError('يرجى إدخال اسم الطالب واختيار السنتر والمجموعة');
      return;
    }

    try {
      setFormSubmitting(true);
      if (editingStudent) {
        await updateStudent(editingStudent.id, {
          student_code: formCode ? Number(formCode) : undefined,
          full_name: formName,
          center_id: Number(formCenterId),
          group_id: Number(formGroupId),
          stage: formStage,
          grade: formGrade,
          parent_whatsapp: formParentPhone,
          student_phone: formStudentPhone,
          registration_date: formDate,
          has_sibling: formHasSibling ? 1 : 0,
          discount_type: formDiscountType,
          discount_value: Number(formDiscountValue || 0),
          notes: formNotes,
        });
        sound.playEvent('student_add_edit');
        setEditingStudent(null);
      } else {
        await createStudent({
          student_code: formCode ? Number(formCode) : undefined,
          full_name: formName,
          center_id: Number(formCenterId),
          group_id: Number(formGroupId),
          stage: formStage,
          grade: formGrade,
          parent_whatsapp: formParentPhone,
          student_phone: formStudentPhone,
          registration_date: formDate,
          has_sibling: formHasSibling ? 1 : 0,
          discount_type: formDiscountType,
          discount_value: Number(formDiscountValue || 0),
          notes: formNotes,
        });
        sound.playEvent('student_add_edit');
        setIsAddOpen(false);
        if (onCloseInitialAdd) onCloseInitialAdd();
      }
      loadData();
    } catch (err: any) {
      setFormError(err.message || 'خطأ في حفظ بيانات الطالب');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Execute Transfer
  const handleExecuteTransfer = async (newCenterId: number, newGroupId: number) => {
    if (!transferringStudent) return;
    try {
      await transferStudentGroup(transferringStudent.id, newGroupId, newCenterId);
      sound.playEvent('student_add_edit');
      setTransferringStudent(null);
      loadData();
    } catch (err: any) {
      void showAppAlert('خطأ أثناء النقل: ' + err.message);
    }
  };

  // Archive / Unarchive
  const handleToggleArchive = async (student: Student) => {
    const toArchive = student.is_archived === 0;
    const msg = toArchive
      ? `هل تريد نقل الطالب "${student.full_name}" للأرشيف؟ (ستظل سجلاته المالية والدراسية محفوظة بالكامل)`
      : `هل تريد إلغاء أرشفة واستعادة الطالب "${student.full_name}" للنشاط؟`;
    if (!(await showAppConfirm(msg))) return;

    await toggleArchiveStudent(student.id, toArchive);
    sound.playEvent('student_archive');
    loadData();
  };

  // Permanent Delete
  const handleConfirmPermanentDelete = async () => {
    if (!deletingStudent) return;
    try {
      await deleteStudentPermanent(deletingStudent.id);
      sound.playDeleteSound();
      setDeletingStudent(null);
      loadData();
    } catch (err: any) {
      void showAppAlert('خطأ في الحذف: ' + err.message);
    }
  };

  const studentExportMonthItems = useMemo<MonthOptionItem[]>(() => {
    const counts = new Map<string, number>();
    students.forEach((st) => {
      const k = getStudentMonthKey(st.registration_date);
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    return sortMonthKeysDesc(Array.from(counts.keys())).map((k) => {
      const count = counts.get(k) || 0;
      return {
        month: k,
        label: formatMonthKeyArabic(k),
        countLabel: `${count} طالب`,
        count,
      };
    });
  }, [students]);

  const studentImportMonthItems = useMemo<MonthOptionItem[]>(() => {
    if (!excelImportPreview) return [];
    const counts = new Map<string, number>();
    excelImportPreview.rows.forEach((r) => {
      const k = getStudentMonthKey(r.registration_date);
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    return sortMonthKeysDesc(Array.from(counts.keys())).map((k) => {
      const count = counts.get(k) || 0;
      return {
        month: k,
        label: formatMonthKeyArabic(k),
        countLabel: `${count} طالب`,
        count,
      };
    });
  }, [excelImportPreview]);

  const filteredImportRows = useMemo(() => {
    if (!excelImportPreview) return [];
    if (importMonthScope === 'all') return excelImportPreview.rows;
    return excelImportPreview.rows.filter((r) =>
      importSelectedMonths.includes(getStudentMonthKey(r.registration_date))
    );
  }, [excelImportPreview, importMonthScope, importSelectedMonths]);

  const importPromptMonthOptions = useMemo<MonthOptionItem[]>(() => {
    return buildCalendarMonthOptions(
      studentExportMonthItems.map((m) => m.month).filter((m) => m !== UNDATED_MONTH_KEY)
    );
  }, [studentExportMonthItems]);

  const handleOpenStudentsImportPrompt = () => {
    const currentYm = new Date().toISOString().slice(0, 7);
    setImportPromptScope('all');
    setImportPromptSelectAfterLoad(false);
    setImportPromptSelectedMonths([currentYm]);
    setImportPromptOpen(true);
  };

  const handleProceedStudentsImportPickFile = () => {
    pendingImportConfigRef.current = {
      scope: importPromptScope,
      selectedMonths: [...importPromptSelectedMonths],
      selectAfterLoad: importPromptSelectAfterLoad,
    };
    setImportPromptOpen(false);
    excelImportInputRef.current?.click();
  };

  const handleOpenStudentsExportModal = (format: 'pdf' | 'excel') => {
    if (students.length === 0) {
      showExportNotice('لا توجد بيانات طلاب لتصديرها حالياً.', 'error');
      return;
    }
    setExportModalFormat(format);
    setExportScope('all');
    setExportSelectedMonths(studentExportMonthItems.map((m) => m.month));
    setExportModalOpen(true);
  };

  const handleToggleExportMonth = (m: string) => {
    setExportSelectedMonths((prev) =>
      prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
    );
  };

  const handleConfirmStudentsExport = async () => {
    const targetStudents =
      exportScope === 'all'
        ? students
        : students.filter((st) => exportSelectedMonths.includes(getStudentMonthKey(st.registration_date)));

    if (targetStudents.length === 0) {
      showExportNotice('لا توجد بيانات طلاب في الشهور المحددة للتصدير.', 'error');
      return;
    }

    const scopeLabel =
      exportScope === 'all'
        ? 'جميع الشهور'
        : `الشهور: ${exportSelectedMonths.map(formatMonthKeyArabic).join('، ')}`;

    setExportModalOpen(false);
    if (exportModalFormat === 'pdf') {
      await handleExportStudentsPdf(targetStudents, scopeLabel);
    } else {
      await handleExportStudentsExcel(targetStudents, scopeLabel);
    }
  };

  // Export Students (PDF) -> always opens device folder picker directly first
  const handleExportStudentsPdf = async (
    targetStudents: Student[] = students,
    scopeLabel: string = 'جميع الشهور'
  ) => {
    if (targetStudents.length === 0) {
      showExportNotice('لا توجد بيانات طلاب لتصديرها حالياً.', 'error');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`بيانات_الطلاب_${dateTag}.pdf`);
    const title = 'كشف بيانات الطلاب الشامل';

    try {
      setExportingType('pdf');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rowsHtml = targetStudents
        .map(
          (st, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td style="text-align:center; font-weight:800; color:#0f766e;">#${escapeHtml(st.student_code)}</td>
            <td style="font-weight:700;">${escapeHtml(st.full_name)}</td>
            <td dir="ltr" style="text-align:center; font-family:monospace;">${escapeHtml(st.parent_whatsapp || 'غير مسجل')}</td>
            <td dir="ltr" style="text-align:center; font-family:monospace;">${escapeHtml(st.student_phone || 'غير مسجل')}</td>
            <td dir="ltr" style="text-align:center; font-family:monospace;">${escapeHtml(st.registration_date || '-')}</td>
            <td>${escapeHtml(st.group_name || 'بدون مجموعة')}</td>
            <td>${escapeHtml(st.center_name || 'بدون سنتر')}</td>
            <td style="text-align:center; font-weight:700;">${st.has_sibling === 1 || st.discount_type === 'sibling' ? 'لديه' : 'ليس لديه'}</td>
          </tr>
        `
        )
        .join('');

      const filterParts = [
        selectedCenterId
          ? `السنتر: ${centers.find((c) => c.id === Number(selectedCenterId))?.name || ''}`
          : 'جميع السناتر',
        selectedGroupId
          ? `المجموعة: ${groups.find((g) => g.id === Number(selectedGroupId))?.name || ''}`
          : 'جميع المجموعات',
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
              <div class="invoice-tag">إجمالي الطلاب: ${targetStudents.length}</div>
              <div style="font-size:11px; color:#64748b; margin-top:4px;">تاريخ التصدير: ${dateTag}</div>
            </div>
          </div>
          <table style="font-size:11px;">
            <thead>
              <tr>
                <th style="width:36px; text-align:center;">م</th>
                <th style="width:65px; text-align:center;">الكود</th>
                <th>اسم الطالب</th>
                <th style="text-align:center;">تليفون ولي الأمر</th>
                <th style="text-align:center;">الرقم الشخصي للطالب</th>
                <th style="text-align:center;">تاريخ التسجيل</th>
                <th>المجموعة المسجل بها</th>
                <th>السنتر المسجل به</th>
                <th style="text-align:center;">الأخوة</th>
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
        console.error('Students PDF blob failed, falling back to print:', pdfErr);
        printHtmlDocument(title, html);
        showExportNotice('تم فتح نافذة طباعة / حفظ PDF لبيانات الطلاب.');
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
        showExportNotice(`تم تصدير ملف PDF لبيانات الطلاب (${targetStudents.length}) داخل مجلد "${res.folderName}" بنجاح!`);
      } else {
        showExportNotice(`تم تحميل ملف PDF لبيانات الطلاب (${targetStudents.length}) بنجاح!`);
      }
    } catch (err: any) {
      showExportNotice('تعذر تصدير ملف PDF: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  // Export Students (Excel) -> always opens device folder picker directly first
  const handleExportStudentsExcel = async (
    targetStudents: Student[] = students,
    scopeLabel: string = 'جميع الشهور'
  ) => {
    if (targetStudents.length === 0) {
      showExportNotice('لا توجد بيانات طلاب لتصديرها حالياً.', 'error');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`بيانات_الطلاب_${dateTag}.xlsx`);

    try {
      setExportingType('excel');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rows = targetStudents.map((st, idx) => ({
        'م': idx + 1,
        'كود الطالب': st.student_code,
        'اسم الطالب': st.full_name,
        'تليفون ولي الأمر': st.parent_whatsapp || 'غير مسجل',
        'الرقم الشخصي للطالب': st.student_phone || 'غير مسجل',
        'المجموعة المسجل بها': st.group_name || 'بدون مجموعة',
        'السنتر المسجل به': st.center_name || 'بدون سنتر',
        'الأخوة': st.has_sibling === 1 || st.discount_type === 'sibling' ? 'لديه' : 'ليس لديه',
        'تاريخ التسجيل': st.registration_date || '',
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

      XLSX.utils.book_append_sheet(wb, ws, 'بيانات الطلاب');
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
        showExportNotice(`تم تصدير ملف Excel لبيانات الطلاب (${targetStudents.length}) داخل مجلد "${res.folderName}" بنجاح!`);
      } else {
        showExportNotice(`تم تحميل ملف Excel لبيانات الطلاب (${targetStudents.length}) بنجاح!`);
      }
    } catch (err: any) {
      showExportNotice('تعذر تصدير ملف Excel: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  // Parse uploaded Excel file across all worksheets and prepare bulk registration preview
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

      const cleanCellText = (v: unknown): string => {
        if (v === null || v === undefined) return '';
        return String(v).trim();
      };

      const cleanPhoneCell = (v: unknown): string => {
        const raw = toEnglishDigits(cleanCellText(v)).replace(/\.0+$/, '');
        if (!raw || raw === '-' || raw === '—' || raw === 'غير مسجل') return '';
        const digitsOnly = raw.replace(/[^0-9+]/g, '');
        if (/^1[0125]\d{8}$/.test(digitsOnly)) {
          return '0' + digitsOnly;
        }
        return digitsOnly || raw;
      };

      const pickField = (normRow: Record<string, any>, candidates: string[]): string => {
        for (const key of candidates) {
          const val = normRow[key];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
          }
        }
        return '';
      };

      const parsedRows: ExcelImportStudentRow[] = [];
      let totalRawRowsCount = 0;

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
        totalRawRowsCount += rawRows.length;

        rawRows.forEach((raw, idx) => {
          const normRow: Record<string, any> = {};
          for (const [k, val] of Object.entries(raw)) {
            normRow[k.trim().replace(/\s+/g, ' ')] = val;
          }

          const fullName = pickField(normRow, [
            'اسم الطالب',
            'اسم الطالب الرباعي',
            'الاسم',
            'اسم الطالب بالكامل',
            'student_name',
            'full_name',
          ]);
          if (!fullName) return;

          const codeRaw = pickField(normRow, ['كود الطالب', 'الكود', 'student_code', 'code']);
          const codeDigits = toEnglishDigits(codeRaw).replace(/[^0-9]/g, '');
          const parsedCode = codeDigits ? Number(codeDigits) : null;

          const parentWhatsapp = cleanPhoneCell(
            pickField(normRow, [
              'تليفون ولي الأمر',
              'تليفون ولي الامر',
              'واتساب ولي الأمر',
              'واتساب ولي الامر',
              'رقم ولي الأمر',
              'رقم ولي الامر',
              'parent_whatsapp',
            ])
          );

          const studentPhone = cleanPhoneCell(
            pickField(normRow, [
              'الرقم الشخصي للطالب',
              'هاتف الطالب',
              'رقم الطالب',
              'student_phone',
            ])
          );

          const groupName = pickField(normRow, [
            'المجموعة المسجل بها',
            'المجموعه المسجل بها',
            'المجموعة',
            'المجموعه',
            'group_name',
          ]);

          const centerName = pickField(normRow, [
            'السنتر المسجل به',
            'السنتر التعليمي',
            'السنتر',
            'center_name',
          ]);

          const siblingRaw = pickField(normRow, ['الأخوة', 'الاخوة', 'له أخوة', 'has_sibling']);
          const hasSibling =
            siblingRaw === 'لديه' ||
            siblingRaw === 'لديه أخوة' ||
            siblingRaw === 'لديه اخوة' ||
            siblingRaw === 'نعم' ||
            siblingRaw === '1' ||
            siblingRaw.toLowerCase() === 'true' ||
            siblingRaw.toLowerCase() === 'yes';

          const stageVal = pickField(normRow, ['المرحلة', 'المرحلة التعليمية', 'stage']);
          const gradeVal = pickField(normRow, ['الصف الدراسي', 'الصف', 'grade']);
          const regDateRaw = normRow['تاريخ التسجيل'] ?? normRow['registration_date'] ?? '';
          const normalizedRegDate = normalizeExcelDateCell(regDateRaw);
          const notesRaw = pickField(normRow, ['ملاحظات', 'notes']);

          parsedRows.push({
            rowNumber: idx + 2,
            student_code: parsedCode && parsedCode > 0 ? parsedCode : null,
            full_name: fullName,
            parent_whatsapp: parentWhatsapp,
            student_phone: studentPhone,
            group_name: groupName === 'بدون مجموعة' || groupName === '-' ? '' : groupName,
            center_name: centerName === 'بدون سنتر' || centerName === '-' ? '' : centerName,
            stage: stageVal || undefined,
            grade: gradeVal || undefined,
            has_sibling: hasSibling,
            registration_date: normalizedRegDate && normalizedRegDate !== '-' ? normalizedRegDate : undefined,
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
          'لم يتم العثور على أسماء طلاب صالحة. تأكد من وجود عمود "اسم الطالب" كما في ملف التصدير.',
          'error'
        );
        return;
      }

      if (!importFallbackGroupId && groups.length > 0) {
        setImportFallbackGroupId(groups[0].id);
      }

      const detectedMonths = sortMonthKeysDesc(
        parsedRows.map((r) => getStudentMonthKey(r.registration_date))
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

  // Execute bulk student registration with live elapsed timer overlay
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
      // Allow timer UI to render visibly before heavy synchronous SQLite batch + persistence
      await new Promise((resolve) => window.setTimeout(resolve, 120));

      const fallbackGroupObj = groups.find((g) => g.id === Number(importFallbackGroupId));
      const result = await bulkImportStudents(targetRows, {
        duplicateMode: importDuplicateMode,
        autoCreateMissingGroups: importAutoCreateGroups,
        fallbackCenterId: fallbackGroupObj?.center_id,
        fallbackGroupId: fallbackGroupObj?.id,
      });

      await loadData();
      sound.playEvent('student_add_edit');

      const parts: string[] = [];
      if (result.insertedCount > 0) parts.push(`تم تسجيل ${result.insertedCount} طالب جديد`);
      if (result.updatedCount > 0) parts.push(`تحديث ${result.updatedCount} طالب`);
      if (result.skippedCount > 0) parts.push(`تخطي ${result.skippedCount} طالب مسجل مسبقاً`);
      if (result.createdGroupsCount > 0) parts.push(`إنشاء ${result.createdGroupsCount} مجموعة جديدة`);

      const summarySuffix = parts.length > 0 ? ` (${parts.join(' · ')})` : '';
      showExportNotice(`تم تسجيل كل الطلبة من الملف بنجاح!${summarySuffix}`);
    } catch (err: any) {
      showExportNotice('حدث خطأ أثناء تسجيل الطلبة من الملف: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      window.clearInterval(timerId);
      setImportTimerModal(null);
    }
  };

  // Open bulk delete modal for all students in a selected group
  const handleOpenBulkDeleteGroup = async () => {
    const availableGroups = selectedCenterId
      ? groups.filter((g) => g.center_id === Number(selectedCenterId))
      : groups;

    if (availableGroups.length === 0) {
      showExportNotice('لا توجد مجموعات مسجلة حالياً لحذف طلابها.', 'error');
      return;
    }

    const defaultGroupId =
      selectedGroupId && availableGroups.some((g) => g.id === Number(selectedGroupId))
        ? Number(selectedGroupId)
        : availableGroups[0].id;

    setBulkDeleteTargetGroupId(defaultGroupId);
    const count = await getGroupStudentsCount(defaultGroupId);
    setBulkDeleteTargetCount(count);
    setBulkDeleteGroupModalOpen(true);
  };

  const handleChangeBulkDeleteTargetGroup = async (nextIdStr: string) => {
    const nextId = nextIdStr ? Number(nextIdStr) : '';
    setBulkDeleteTargetGroupId(nextId);
    if (nextId) {
      const count = await getGroupStudentsCount(nextId);
      setBulkDeleteTargetCount(count);
    } else {
      setBulkDeleteTargetCount(0);
    }
  };

  const handleConfirmBulkDeleteGroup = async () => {
    if (!bulkDeleteTargetGroupId || bulkDeletingGroup) return;
    setBulkDeletingGroup(true);
    try {
      const result = await deleteStudentsByGroup(Number(bulkDeleteTargetGroupId));
      sound.playDeleteSound();
      setBulkDeleteGroupModalOpen(false);
      await loadData();
      if (result.deletedCount > 0) {
        showExportNotice(
          `تم حذف جميع طلاب مجموعة "${result.groupName}" (${result.deletedCount} طالب) وسجلاتهم بنجاح.`
        );
      } else {
        showExportNotice(`مجموعة "${result.groupName}" لا تحتوي على طلاب مسجلين حالياً.`, 'error');
      }
    } catch (err: any) {
      showExportNotice(
        'حدث خطأ أثناء حذف طلاب المجموعة: ' + (err?.message || 'حاول ثانية'),
        'error'
      );
    } finally {
      setBulkDeletingGroup(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            شؤون الطلاب والدليل الكامل
          </h1>
        </div>

        <div className="flex flex-col items-stretch sm:items-end gap-2">
          {/* Top Row: Export & Excel Import */}
          <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => handleOpenStudentsExportModal('pdf')}
              disabled={exportingType !== null}
              title="تصدير بيانات الطلاب (الكل أو شهور محددة) في ملف PDF"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-200 border border-rose-200 dark:border-rose-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'pdf' ? 'جاري التصدير...' : 'تصدير PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenStudentsExportModal('excel')}
              disabled={exportingType !== null}
              title="تصدير بيانات الطلاب (الكل أو شهور محددة) في ملف Excel"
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
              onClick={handleOpenStudentsImportPrompt}
              disabled={Boolean(importTimerModal)}
              title="تحميل ملف Excel من الجهاز الشخصي (كل البيانات أو شهور معينة) لتسجيل كل الطلبة في مجموعاتهم تلقائياً"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 dark:text-teal-200 border border-teal-200 dark:border-teal-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>تحميل Excel</span>
            </button>
          </div>

          {/* Bottom Row: Bulk Delete Group Students & Register New Student */}
          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenBulkDeleteGroup}
              disabled={groups.length === 0}
              title="حذف جميع الطلبة المسجلين في المجموعة المحددة دفعة واحدة"
              className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:hover:bg-rose-900/70 dark:text-rose-300 border border-rose-200 dark:border-rose-800/80 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>حذف طلاب المجموعة</span>
            </button>

            <button
              onClick={handleOpenAdd}
              className="flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-[11px] sm:text-xs shadow-sm active:scale-95 transition whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>تسجيل طالب جديد</span>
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

      {/* Filter and Search Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="sm:col-span-2 relative">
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
            placeholder="بحث بالاسم، الكود، رقم هاتف الطالب أو ولي الأمر..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pr-10 pl-4 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <div>
          <ModernSelect
            title="تصفية حسب السنتر"
            value={String(selectedCenterId)}
            onChange={(val) => {
              setSelectedCenterId(val ? Number(val) : '');
              setSelectedGroupId('');
            }}
            triggerClassName="bg-white dark:bg-slate-800"
            options={[
              { value: '', label: 'جميع السناتر' },
              ...centers.map((c) => ({
                value: String(c.id),
                label: c.name,
              })),
            ]}
          />
        </div>

        <div>
          <ModernSelect
            title="تصفية حسب المجموعة"
            value={String(selectedGroupId)}
            onChange={(val) => setSelectedGroupId(val ? Number(val) : '')}
            triggerClassName="bg-white dark:bg-slate-800"
            options={[
              { value: '', label: 'جميع المجموعات' },
              ...groups
                .filter((g) => !selectedCenterId || g.center_id === selectedCenterId)
                .map((g) => ({
                  value: String(g.id),
                  label: `${g.name} (${g.grade})`,
                })),
            ]}
          />
        </div>
      </div>

      {/* Toolbar: Count, Reset Filter, and View Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-xs">
        <div className="flex items-center gap-2">
          <span className="font-extrabold text-slate-700 dark:text-slate-300">
            عدد الطلاب المعروضين:
          </span>
          <span className="px-2.5 py-0.5 rounded-lg bg-teal-50 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 font-black border border-teal-200 dark:border-teal-800">
            {students.length} طالب
          </span>
          {(searchQuery || (centers.length !== 1 && selectedCenterId) || selectedGroupId) && (
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedCenterId(centers.length === 1 ? centers[0].id : '');
                setSelectedGroupId('');
              }}
              className="flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline mr-2"
            >
              <RotateCcw className="w-3 h-3" />
              <span>إعادة ضبط الفلاتر وإظهار الجميع</span>
            </button>
          )}
        </div>

        {/* View Switcher (Table vs Cards) */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs transition ${
              viewMode === 'table'
                ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>عرض الجدول (القائمة)</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs transition ${
              viewMode === 'cards'
                ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>عرض البطاقات</span>
          </button>
        </div>
      </div>

      {/* Students List Display Area */}
      {loading ? (
        <div className="py-16 text-center text-xs text-slate-500 font-bold flex items-center justify-center gap-2">
          <span className="w-2 h-2 rounded-full bg-teal-500 animate-ping" />
          <span>جاري تحميل قائمة الطلاب من قاعدة البيانات المحلية...</span>
        </div>
      ) : students.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
          <Users className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
          <h3 className="text-base font-bold text-slate-700 dark:text-slate-200">
            لم يتم العثور على أي طلاب في هذا البحث أو الفلتر
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            تأكد من اختيار السنتر والمجموعة الصحيحة أو اضغط على الزر أدناه لإلغاء جميع الفلاتر
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedCenterId(centers.length === 1 ? centers[0].id : '');
                setSelectedGroupId('');
              }}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition"
            >
              إلغاء الفلاتر وعرض الكل
            </button>
            <button
              onClick={handleOpenAdd}
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold transition shadow-sm"
            >
              تسجيل طالب جديد
            </button>
          </div>
        </div>
      ) : viewMode === 'table' ? (
        /* TABLE VIEW (عرض القائمة الكاملة) */
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-extrabold border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="p-3 w-16 text-center">الكود</th>
                  <th className="p-3">اسم الطالب الرباعي</th>
                  <th className="p-3">المجموعة والصف</th>
                  <th className="p-3">السنتر التعليمي</th>
                  <th className="p-3">المادة</th>
                  <th className="p-3">ولي الأمر (واتساب)</th>
                  <th className="p-3 text-center">الخصم والأخوة</th>
                  <th className="p-3 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {students.map((st) => (
                  <tr
                    key={st.id}
                    className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition ${
                      st.is_archived ? 'opacity-60 bg-slate-50/50' : ''
                    }`}
                  >
                    <td className="p-3 text-center">
                      <span className="font-mono font-extrabold text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded-md border border-teal-200/60 dark:border-teal-800/60">
                        #{st.student_code}
                      </span>
                    </td>
                    <td className="p-3 font-extrabold text-slate-900 dark:text-white">
                      <div className="flex items-center gap-1.5">
                        <span>{st.full_name}</span>
                        {st.is_archived === 1 && (
                          <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded font-bold">
                            مؤرشف
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-slate-700 dark:text-slate-300">
                      <div>{st.group_name}</div>
                      <div className="text-[11px] text-slate-400">{st.grade}</div>
                    </td>
                    <td className="p-3 text-slate-600 dark:text-slate-300 font-medium">
                      {st.center_name}
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[11px]">
                        {st.group_subject || 'العامة'}
                      </span>
                    </td>
                    <td className="p-3 font-mono font-semibold" dir="ltr">
                      {st.parent_whatsapp ? (
                        <div className="flex items-center gap-1 justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              const msg = prepareWhatsAppMessage(
                                getTemplateOrDefault(teacher, 'whatsapp_student_chat_template'),
                                {
                                  STUDENT_NAME: st.full_name,
                                  STUDENT_CODE: String(st.student_code),
                                  GROUP_NAME: st.group_name || '',
                                  CENTER_NAME: st.center_name || '',
                                  SUBJECT_NAME: st.group_subject || st.subject || teacher.subject_name,
                                  TEACHER_NAME: teacher.teacher_name,
                                  TEACHER_PHONE: teacher.phone,
                                }
                              );
                              openWhatsAppDeepLinkSafe(st.parent_whatsapp, msg);
                            }}
                            className="p-1 text-emerald-600 hover:bg-emerald-50 rounded"
                            title="محادثة واتساب"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          <span>{st.parent_whatsapp}</span>
                        </div>
                      ) : (
                        <span className="text-slate-400 font-sans text-[11px]" dir="rtl">غير مسجل</span>
                      )}
                    </td>
                    <td className="p-3 text-center whitespace-nowrap">
                      {st.has_sibling === 1 || (st.discount_type && st.discount_type !== 'none') ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          <span>
                            {st.discount_type === 'sibling' ||
                            (st.has_sibling === 1 && (!st.discount_type || st.discount_type === 'none'))
                              ? 'أخوة'
                              : 'خصم خاص'}
                          </span>
                          <span className="font-mono" dir="ltr">({st.discount_value ?? 0})</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[11px] whitespace-nowrap">بدون خصم</span>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPaymentStudent(st)}
                          className="px-2 py-1 text-[11px] font-bold rounded-lg bg-teal-50 text-teal-800 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300"
                          title="سداد فوري"
                        >
                          سداد
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateToReport(st.id)}
                          className="px-2 py-1 text-[11px] font-bold rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300"
                          title="التقرير الشامل"
                        >
                          التقرير
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrStudent(st)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-extrabold rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200/70 dark:border-purple-800/60"
                          title="عرض وإرسال صورة QR Code للطالب واتساب"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR</span>
                        </button>
                        <button
                          onClick={() => handleOpenEdit(st)}
                          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                          title="تعديل"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            setTransferringStudent(st);
                            const firstOther = groups.find((g) => g.id !== st.group_id);
                            setTransferGroupId(firstOther ? firstOther.id : '');
                          }}
                          className="p-1 text-slate-400 hover:text-teal-700 rounded"
                          title="نقل"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleToggleArchive(st)}
                          className="p-1 text-slate-400 hover:text-amber-600 rounded"
                          title={st.is_archived ? 'استعادة' : 'أرشفة'}
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeletingStudent(st)}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                          title="حذف نهائي"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* CARDS VIEW (عرض البطاقات) */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {students.map((st) => (
            <div
              key={st.id}
              className={`p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                st.is_archived
                  ? 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-80'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-teal-500 shadow-sm'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800/60 px-2 py-0.5 rounded-lg">
                      #{st.student_code}
                    </span>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {st.full_name}
                    </h3>
                  </div>

                  {st.is_archived === 1 && (
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded">
                      مؤرشف
                    </span>
                  )}
                </div>

                <div className="mt-2 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <div>
                    <strong className="text-slate-800 dark:text-slate-200">المجموعة:</strong>{' '}
                    {st.group_name} ({st.grade})
                  </div>
                  <div>
                    <strong className="text-slate-800 dark:text-slate-200">السنتر:</strong>{' '}
                    {st.center_name}
                  </div>
                  {st.group_subject && (
                    <div>
                      <strong className="text-slate-800 dark:text-slate-200">المادة:</strong>{' '}
                      <span className="text-indigo-600 dark:text-indigo-400 font-bold">{st.group_subject}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                    <span>واتساب: {st.parent_whatsapp || 'غير مسجل'}</span>
                    <span>تسجيل: {st.registration_date}</span>
                  </div>
                  {st.notes && (
                    <div className="text-[11px] text-slate-500 italic bg-slate-50 dark:bg-slate-800/50 p-1.5 rounded-lg mt-1">
                      {st.notes}
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1">
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setPaymentStudent(st)}
                    className="px-2 py-1 text-xs font-bold rounded-lg bg-teal-50 text-teal-800 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300"
                    title="سداد"
                  >
                    سداد
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateToReport(st.id)}
                    className="px-2 py-1 text-xs font-bold rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300"
                    title="التقرير الشامل للطالب"
                  >
                    التقرير
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrStudent(st)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-extrabold rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200/70 dark:border-purple-800/60"
                    title="عرض وإرسال صورة QR Code للطالب واتساب"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR</span>
                  </button>
                  {st.parent_whatsapp && (
                    <button
                      onClick={() => {
                        const msg = prepareWhatsAppMessage(
                          getTemplateOrDefault(teacher, 'whatsapp_student_chat_template'),
                          {
                            STUDENT_NAME: st.full_name,
                            STUDENT_CODE: String(st.student_code),
                            GROUP_NAME: st.group_name || '',
                            CENTER_NAME: st.center_name || '',
                            SUBJECT_NAME: st.group_subject || st.subject || teacher.subject_name,
                            TEACHER_NAME: teacher.teacher_name,
                            TEACHER_PHONE: teacher.phone,
                          }
                        );
                        openWhatsAppDeepLinkSafe(st.parent_whatsapp, msg);
                      }}
                      className="p-1 text-emerald-600 hover:bg-emerald-50 rounded-lg"
                      title="محادثة واتساب مباشرة"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleOpenEdit(st)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
                    title="تعديل بيانات الطالب"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      setTransferringStudent(st);
                      const firstOther = groups.find((g) => g.id !== st.group_id);
                      setTransferGroupId(firstOther ? firstOther.id : '');
                    }}
                    className="p-1.5 text-slate-400 hover:text-teal-700 rounded-lg"
                    title="نقل لمجموعة أو سنتر آخر"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleToggleArchive(st)}
                    className="p-1.5 text-slate-400 hover:text-amber-600 rounded-lg"
                    title={st.is_archived ? 'استعادة من الأرشيف' : 'أرشفة الطالب'}
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setDeletingStudent(st)}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                    title="حذف نهائي مع تحذير"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal: Add or Edit Student */}
      {(isAddOpen || editingStudent) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            
            {/* Modal Header (Fixed at top) */}
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-teal-50 dark:bg-teal-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {editingStudent ? 'تعديل بيانات الطالب' : 'تسجيل طالب جديد بالنظام'}
                  </h3>
                  <span className="text-[11px] text-teal-800 dark:text-teal-300 font-medium">
                    تسجيل بيانات الطالب والاسم وتخصيص الكود والمجموعة والخصومات
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {editingStudent && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = editingStudent;
                      setEditingStudent(null);
                      setQrStudent(target);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-extrabold shadow-xs transition"
                    title="فتح QR Code الطالب وإرساله واتساب"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsAddOpen(false);
                    setEditingStudent(null);
                    if (onCloseInitialAdd) onCloseInitialAdd();
                  }}
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Form Body */}
            <form id="student-registration-form" onSubmit={handleSaveStudent} className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              
              {formError && (
                <div className="p-3 text-xs font-bold text-red-800 bg-red-100 dark:bg-red-950/80 dark:text-red-200 rounded-xl border border-red-200">
                  {formError}
                </div>
              )}

              {/* 1. STUDENT FULL NAME FIELD - VERY PROMINENT & CLEAR */}
              <div className="bg-teal-50/70 dark:bg-teal-950/40 p-4 rounded-2xl border-2 border-teal-500/60 shadow-xs">
                <label className="block text-xs font-extrabold text-teal-950 dark:text-teal-200 mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-sm">
                    <User className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span>اسم الطالب بالكامل (ثلاثي أو رباعي) *</span>
                  </span>
                  <span className="text-[10px] text-teal-800 dark:text-teal-300 font-extrabold bg-teal-200/80 dark:bg-teal-900/80 px-2 py-0.5 rounded-md">
                    خانة أساسية إلزامية
                  </span>
                </label>
                <input
                  inputMode="text"
                  autoComplete="name"
                  autoCorrect="on"
                  autoCapitalize="words"
                  spellCheck={true}
                  type="text"
                  required
                  autoFocus
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="اكتب اسم الطالب بالكامل هنا... (مثال: يوسف أحمد محمود عبد الحميد)"
                  className="w-full rounded-xl border-2 border-teal-600/70 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-extrabold text-slate-900 dark:text-white shadow-xs focus:ring-2 focus:ring-teal-500 focus:border-teal-600 outline-none placeholder:text-slate-400 placeholder:font-normal"
                />
              </div>

              {/* 2. Code & Registration Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    كود الطالب (تلقائي / فريد): *
                  </label>
                  <NumericInput
                    required
                    value={formCode}
                    onValueChange={(val) => setFormCode(val === '' ? '' : Number(val))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-black text-teal-800 dark:text-teal-300 font-mono"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    يُنشأ تلقائياً ويمكنك تغييره لكود مخصص
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    تاريخ التسجيل:
                  </label>
                  <input
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* 3. Center & Group */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المركز التعليمي (السنتر): *
                  </label>
                  <ModernSelect
                    title="المركز التعليمي (السنتر)"
                    value={String(formCenterId)}
                    onChange={(val) => {
                      const cId = Number(val);
                      setFormCenterId(cId);
                      const matchingGroups = groups.filter((g) => g.center_id === cId);
                      if (matchingGroups.length > 0) {
                        setFormGroupId(matchingGroups[0].id);
                        setFormStage(matchingGroups[0].stage);
                        setFormGrade(matchingGroups[0].grade);
                      } else {
                        setFormGroupId('');
                      }
                    }}
                    triggerClassName="border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    options={centers.map((c) => ({
                      value: String(c.id),
                      label: c.name,
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المجموعة الدراسية: *
                  </label>
                  <ModernSelect
                    title="المجموعة الدراسية"
                    value={String(formGroupId)}
                    onChange={(val) => {
                      if (!val) {
                        setFormGroupId('');
                        return;
                      }
                      const gId = Number(val);
                      setFormGroupId(gId);
                      const found = groups.find((g) => g.id === gId);
                      if (found) {
                        setFormStage(found.stage);
                        setFormGrade(found.grade);
                      }
                    }}
                    placeholder="لا توجد مجموعات مسجلة لهذا السنتر"
                    triggerClassName="border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    options={
                      groups.filter((g) => !formCenterId || g.center_id === formCenterId).length === 0
                        ? [{ value: '', label: 'لا توجد مجموعات مسجلة لهذا السنتر' }]
                        : groups
                            .filter((g) => !formCenterId || g.center_id === formCenterId)
                            .map((g) => ({
                              value: String(g.id),
                              label: `${g.name} - ${g.grade}`,
                              sublabel: g.subject || undefined,
                            }))
                    }
                  />
                </div>
              </div>

              {/* 4. Stage & Grade Select Lists */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المرحلة التعليمية: *
                  </label>
                  <ModernSelect
                    title="المرحلة التعليمية"
                    value={formStage}
                    onChange={(newStg) => {
                      setFormStage(newStg);
                      const avail = GRADES_BY_STAGE[newStg] || [];
                      if (avail.length > 0) {
                        setFormGrade(avail[0]);
                      }
                    }}
                    triggerClassName="border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    options={STAGE_OPTIONS.map((stg) => ({
                      value: stg,
                      label: stg,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    الصف الدراسي: *
                  </label>
                  <ModernSelect
                    title="الصف الدراسي"
                    value={formGrade}
                    onChange={(val) => setFormGrade(val)}
                    triggerClassName="border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    options={(GRADES_BY_STAGE[formStage] || []).map((grd) => ({
                      value: grd,
                      label: grd,
                    }))}
                  />
                </div>
              </div>

              {/* 5. Sibling and Discount Section */}
              <div className="p-3.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                    الخصومات ومراعاة الأخوة بالسنتر
                  </span>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formHasSibling}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFormHasSibling(checked);
                        if (checked && formDiscountType === 'none') {
                          setFormDiscountType('sibling');
                          setFormDiscountValue(20);
                        } else if (!checked && formDiscountType === 'sibling') {
                          setFormDiscountType('none');
                          setFormDiscountValue(0);
                        }
                      }}
                      className="w-4 h-4 text-amber-600 rounded focus:ring-amber-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      الطالب له أخوة بالسنتر؟
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-amber-200/60 dark:border-amber-800/40">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      نوع الخصم:
                    </label>
                    <ModernSelect
                      title="نوع الخصم"
                      value={formDiscountType}
                      onChange={(val) => {
                        const dt = val as any;
                        setFormDiscountType(dt);
                        if (dt === 'none') {
                          setFormDiscountValue(0);
                        } else if (!formDiscountValue) {
                          setFormDiscountValue(20);
                        }
                      }}
                      triggerClassName="border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      options={[
                        { value: 'none', label: 'بدون خصم (السعر القياسي)' },
                        { value: 'sibling', label: 'خصم أخوة' },
                        { value: 'special', label: 'خصم تفوق / حالة خاصة' },
                        { value: 'percentage', label: 'خصم نسبة مئوية (%)' },
                        { value: 'fixed', label: `خصم مبلغ ثابت (${teacher.currency_symbol})` },
                      ]}
                    />
                  </div>

                  {formDiscountType !== 'none' && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {formDiscountType === 'percentage' ? 'نسبة الخصم (%)' : `قيمة الخصم (${teacher.currency_symbol})`}
                      </label>
                      <NumericInput
                        min="0"
                        value={formDiscountValue}
                        onValueChange={(val) => setFormDiscountValue(val === '' ? '' : Number(val))}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* Calculation preview */}
                {formDiscountType !== 'none' && (
                  <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-2 rounded-xl flex items-center justify-between">
                    <span>قيمة الاشتراك الشهري التقديرية بعد الخصم:</span>
                    <span className="font-extrabold text-xs">
                      {(() => {
                        const selectedGroup = groups.find((g) => g.id === Number(formGroupId));
                        const basePrice = selectedGroup ? selectedGroup.monthly_price : 0;
                        const discVal = Number(formDiscountValue || 0);
                        if (formDiscountType === 'percentage') {
                          return Math.max(0, Math.round(basePrice * (1 - discVal / 100)));
                        }
                        return Math.max(0, basePrice - discVal);
                      })()} {teacher.currency_symbol}
                    </span>
                  </div>
                )}
              </div>

              {/* 6. Phone numbers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    واتساب ولي الأمر (اختياري):
                  </label>
                  <input
                    inputMode="tel"
                    autoComplete="tel"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    type="tel"
                    value={formParentPhone}
                    onChange={(e) => setFormParentPhone(e.target.value)}
                    placeholder="مثال: 01012345678"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    هاتف الطالب الشخصي (اختياري):
                  </label>
                  <input
                    inputMode="tel"
                    autoComplete="tel"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    type="tel"
                    value={formStudentPhone}
                    onChange={(e) => setFormStudentPhone(e.target.value)}
                    placeholder="مثال: 01198765432"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* 7. Notes */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  ملاحظات إضافية عن الطالب:
                </label>
                <textarea
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="أي معلومات هامة أو متابعات خاصة بالطالب..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white resize-none"
                />
              </div>
            </form>

            {/* Sticky Modal Footer (Fixed at bottom) */}
            <div className="shrink-0 sticky bottom-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setIsAddOpen(false);
                  setEditingStudent(null);
                  if (onCloseInitialAdd) onCloseInitialAdd();
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="submit"
                form="student-registration-form"
                disabled={formSubmitting}
                className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 transition active:scale-95 shadow-sm"
              >
                <Check className="w-4 h-4" />
                <span>
                  {formSubmitting
                    ? 'جاري الحفظ في SQLite...'
                    : editingStudent
                    ? 'حفظ التعديلات'
                    : 'تسجيل الطالب الآن'}
                </span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Modal: Transfer Student Group / Center */}
      {transferringStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                نقل الطالب لمجموعة أخرى
              </h3>
              <button
                onClick={() => setTransferringStudent(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              أنت على وشك نقل الطالب:{' '}
              <strong className="text-slate-900 dark:text-white">
                {transferringStudent.full_name} (#{transferringStudent.student_code})
              </strong>
              . ستظل جميع سجلات الحضور والدرجات والمدفوعات السابقة محفوظة.
            </p>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                اختر المجموعة الجديدة:
              </label>
              <ModernSelect
                title="اختر المجموعة الجديدة"
                value={String(transferGroupId)}
                onChange={(val) => setTransferGroupId(val ? Number(val) : '')}
                placeholder="اختر المجموعة الجديدة..."
                triggerClassName="bg-white dark:bg-slate-800 py-2.5"
                options={groups.map((g) => ({
                  value: String(g.id),
                  label: `${g.name} - ${g.grade}${g.id === transferringStudent.group_id ? ' (المجموعة الحالية)' : ''}`,
                  sublabel: g.center_name || undefined,
                  disabled: g.id === transferringStudent.group_id,
                }))}
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                disabled={!transferGroupId || Number(transferGroupId) === transferringStudent.group_id}
                onClick={() => {
                  const newGId = Number(transferGroupId);
                  const newG = groups.find((g) => g.id === newGId);
                  if (newG) {
                    handleExecuteTransfer(newG.center_id, newG.id);
                  }
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition"
              >
                تأكيد النقل الآن
              </button>
              <button
                onClick={() => setTransferringStudent(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 text-slate-600 text-xs font-medium"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Permanent Delete Warning with Archive Alternative */}
      {deletingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                تحذير حذف سجلات الطالب نهائياً
              </h3>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              أنت بصدد حذف الطالب{' '}
              <strong className="text-slate-900 dark:text-white">
                "{deletingStudent.full_name}" (#{deletingStudent.student_code})
              </strong>
              .
              <br />
              <span className="text-red-700 dark:text-red-400 font-bold">
                تنبيه: الحذف النهائي سيؤدي إلى مسح جميع سجلات الحضور والدرجات وإيصالات الدفع
                الخاصة به من قاعدة بيانات الهاتف!
              </span>
            </p>

            <div className="bg-amber-50 dark:bg-amber-950/40 p-3 rounded-xl border border-amber-200 text-xs text-amber-900 dark:text-amber-200">
              <strong>نصيحة موصى بها:</strong> يمكنك <strong>أرشفة الطالب</strong> بدلاً من الحذف،
              مما يتيح إخفائه من الكشوف النشطة مع الاحتفاظ بسجلاته المالية والدراسية كاملة.
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <button
                onClick={() => {
                  toggleArchiveStudent(deletingStudent.id, true);
                  setDeletingStudent(null);
                  loadData();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-sm transition"
              >
                أرشفة الطالب بأمان (موصى به)
              </button>

              <button
                onClick={handleConfirmPermanentDelete}
                className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-sm transition"
              >
                تأكيد الحذف النهائي الشامل
              </button>

              <button
                onClick={() => setDeletingStudent(null)}
                className="w-full py-2 px-4 rounded-xl border border-slate-200 text-slate-600 text-xs font-medium"
              >
                إلغاء التراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Bulk Delete All Students in Selected Group */}
      {bulkDeleteGroupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-rose-200 dark:border-rose-900/70 space-y-4 text-right animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-rose-600">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  حذف جميع طلاب المجموعة دفعة واحدة
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !bulkDeletingGroup && setBulkDeleteGroupModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                اختر المجموعة المراد حذف طلابها:
              </label>
              <ModernSelect
                title="اختر المجموعة المراد حذف طلابها"
                value={String(bulkDeleteTargetGroupId)}
                onChange={(val) => handleChangeBulkDeleteTargetGroup(val)}
                disabled={bulkDeletingGroup}
                triggerClassName="border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5"
                options={groups.map((g) => ({
                  value: String(g.id),
                  label: `${g.name} - ${g.grade}`,
                  sublabel: g.center_name || undefined,
                }))}
              />
            </div>

            {bulkDeleteTargetCount > 0 ? (
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-xs space-y-1.5">
                <div className="font-extrabold text-rose-800 dark:text-rose-200">
                  عدد الطلبة المسجلين في هذه المجموعة: ({bulkDeleteTargetCount}) طالب
                </div>
                <p className="text-rose-700 dark:text-rose-300 leading-relaxed">
                  سيتم حذف جميع الطلبة المسجلين في المجموعة المحددة نهائياً مع مسح سجلات الحضور والدرجات وإيصالات الدفع الخاصة بهم، مع بقاء المجموعة نفسها في النظام.
                </p>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200">
                لا يوجد طلبة مسجلون حالياً في هذه المجموعة.
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={handleConfirmBulkDeleteGroup}
                disabled={!bulkDeleteTargetGroupId || bulkDeleteTargetCount === 0 || bulkDeletingGroup}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-extrabold text-xs shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>
                  {bulkDeletingGroup
                    ? 'جاري حذف طلاب المجموعة...'
                    : `تأكيد حذف جميع طلاب المجموعة (${bulkDeleteTargetCount})`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setBulkDeleteGroupModalOpen(false)}
                disabled={bulkDeletingGroup}
                className="w-full py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Payment Modal */}
      {paymentStudent && (
        <QuickPaymentModal
          student={paymentStudent}
          teacher={teacher}
          onSuccess={() => {
            loadData();
          }}
          onClose={() => setPaymentStudent(null)}
        />
      )}

      {/* Student QR Code Modal */}
      {qrStudent && (
        <StudentQrModal
          student={qrStudent}
          teacher={teacher}
          onClose={() => setQrStudent(null)}
        />
      )}

      {/* Modal: Excel Bulk Import Preview & Confirmation */}
      {excelImportPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-3xl my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            {/* Modal Header */}
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-teal-50 dark:bg-teal-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    مراجعة وتسجيل طلاب ملف Excel
                  </h3>
                  <span className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold block truncate max-w-xs sm:max-w-md">
                    الملف: {excelImportPreview.fileName} · إجمالي المستخرج: {excelImportPreview.rows.length} طالب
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

            {/* Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              {/* Settings */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    عند وجود كود طالب مسجل مسبقاً:
                  </label>
                  <ModernSelect
                    title="عند وجود كود طالب مسجل مسبقاً"
                    value={importDuplicateMode}
                    onChange={(val) => setImportDuplicateMode(val as any)}
                    triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    options={[
                      {
                        value: 'skip_same_assign_new',
                        label: 'تخطي الطالب المطابق، وإعطاء كود جديد عند التعارض (موصى به)',
                      },
                      {
                        value: 'update_existing',
                        label: 'تحديث بيانات الطالب المسجل مسبقاً',
                      },
                      {
                        value: 'skip_existing',
                        label: 'تخطي أي كود مسجل مسبقاً',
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
                    checked={importAutoCreateGroups}
                    onChange={(e) => setImportAutoCreateGroups(e.target.checked)}
                    className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 cursor-pointer"
                  />
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    إنشاء أي مجموعة أو سنتر موجود بالملف وغير مسجل بالنظام تلقائياً (ليتم تسجيل كل طالب في مجموعته بالملف)
                  </span>
                </label>
              </div>

              {/* Month Selection for Partial/Full Restore */}
              <ImportMonthScopeSelector
                monthItems={studentImportMonthItems}
                scope={importMonthScope}
                onScopeChange={setImportMonthScope}
                selectedMonths={importSelectedMonths}
                onToggleMonth={(m) =>
                  setImportSelectedMonths((prev) =>
                    prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
                  )
                }
                onSelectAllMonths={() =>
                  setImportSelectedMonths(studentImportMonthItems.map((m) => m.month))
                }
                onClearMonths={() => setImportSelectedMonths([])}
                totalRows={excelImportPreview.rows.length}
                filteredRowsCount={filteredImportRows.length}
              />

              {/* Preview Table */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-extrabold sticky top-0 z-10">
                      <tr>
                        <th className="p-2.5 text-center w-12">م</th>
                        <th className="p-2.5 text-center">الكود</th>
                        <th className="p-2.5">اسم الطالب</th>
                        <th className="p-2.5">المجموعة المسجل بها</th>
                        <th className="p-2.5">السنتر</th>
                        <th className="p-2.5">تليفون ولي الأمر</th>
                        <th className="p-2.5">الرقم الشخصي</th>
                        <th className="p-2.5 text-center">تاريخ التسجيل</th>
                        <th className="p-2.5 text-center">الأخوة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredImportRows.slice(0, 150).map((row, i) => (
                        <tr key={`${row.rowNumber}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-2 text-center text-slate-400 font-mono">{i + 1}</td>
                          <td className="p-2 text-center font-mono font-bold text-teal-700 dark:text-teal-400">
                            {row.student_code ? `#${row.student_code}` : 'تلقائي'}
                          </td>
                          <td className="p-2 font-bold text-slate-900 dark:text-white">{row.full_name}</td>
                          <td className="p-2 text-slate-700 dark:text-slate-300">
                            {row.group_name || <span className="text-slate-400">المجموعة الافتراضية</span>}
                          </td>
                          <td className="p-2 text-slate-600 dark:text-slate-400">
                            {row.center_name || '—'}
                          </td>
                          <td className="p-2 font-mono" dir="ltr">
                            {row.parent_whatsapp || '—'}
                          </td>
                          <td className="p-2 font-mono" dir="ltr">
                            {row.student_phone || '—'}
                          </td>
                          <td className="p-2 text-center font-mono" dir="ltr">
                            {row.registration_date || 'اليوم'}
                          </td>
                          <td className="p-2 text-center font-bold">
                            {row.has_sibling ? 'لديه' : 'ليس لديه'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredImportRows.length === 0 && (
                  <div className="px-3 py-6 text-center text-xs font-bold text-amber-700 dark:text-amber-300">
                    لا توجد سجلات طلاب مطابقة للشهور المحددة. اختر شهراً واحداً على الأقل أعلاه.
                  </div>
                )}
                {filteredImportRows.length > 150 && (
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 text-[11px] font-bold text-slate-500 text-center border-t border-slate-200 dark:border-slate-700">
                    يتم عرض أول 150 طالب للمعاينة — سيتم تسجيل جميع الطلاب المحددين ({filteredImportRows.length} طالب) عند الضغط على تسجيل.
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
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
                <span>تسجيل ({filteredImportRows.length} طالب)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Export Scope & Month Selection */}
      <ExportMonthSelectionModal
        isOpen={exportModalOpen}
        exportFormat={exportModalFormat}
        title="تصدير بيانات الطلاب"
        totalRecordsCount={students.length}
        totalSummaryText={`كل الطلاب المسجلين (${students.length} طالب)`}
        monthItems={studentExportMonthItems}
        scope={exportScope}
        onScopeChange={setExportScope}
        selectedMonths={exportSelectedMonths}
        onToggleMonth={handleToggleExportMonth}
        onSelectAllMonths={() => setExportSelectedMonths(studentExportMonthItems.map((m) => m.month))}
        onClearMonths={() => setExportSelectedMonths([])}
        onConfirm={handleConfirmStudentsExport}
        onClose={() => setExportModalOpen(false)}
        isExporting={exportingType !== null}
      />

      {/* Modal: Pre-Upload Import Scope Selection */}
      <ImportScopePromptModal
        isOpen={importPromptOpen}
        title="تحميل واستعادة بيانات الطلاب (Excel)"
        description="حدد نطاق الاستعادة قبل اختيار الملف حتى لا يتم تجاهل أي شهور أو تداخل البيانات"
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
        onProceedPickFile={handleProceedStudentsImportPickFile}
        onClose={() => setImportPromptOpen(false)}
      />

      {/* Modal: Live Registration Timer Panel (auto-closes upon completion) */}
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
                جاري سحب وتسجيل ({importTimerModal.totalRows}) طالب في مجموعاتهم وحفظها بشكل دائم...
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
    </div>
  );
};
