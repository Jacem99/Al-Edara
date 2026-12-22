import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Award,
  Calendar,
  Search,
  Printer,
  Check,
  CheckCircle,
  X,
  AlertCircle,
  Users,
  FileText,
  FileSpreadsheet,
  Upload,
  Trash2,
  Edit3,
  ShieldCheck,
  Send,
  MessageSquare,
  AlertTriangle,
  ChevronDown,
  Clock,
  ExternalLink,
  Share2,
  FileUp,
} from 'lucide-react';
import { Exam, ExamGrade, EducationalCenter, EducationalGroup, Student, TeacherSettings } from '../types';
import {
  getExams,
  createExam,
  updateExam,
  getExamGrades,
  saveExamGrade,
  deleteExam,
  getCenters,
  getGroups,
  getFullScoreExamStudents,
  getHighScoreExamStudents,
  getAllExamGradesForExport,
  bulkImportExamGrades,
  getExamGradesDeletePreviewSummary,
  deleteExamGradesBulk,
  toEnglishDigits,
  FullScoreStudentRow,
  prepareWhatsAppMessage,
  type ExcelImportExamGradeRow,
  type ExportExamGradeRow,
  type ExamGradesDeletePreviewSummary,
} from '../services/dataService';
import {
  PDF_ISSUER_FOOTER_TEXT,
  generateExamSheetHtml,
  printHtmlDocument,
  generatePdfBlobFromHtml,
  sanitizeFileNamePart,
} from '../services/pdfService';
import { prepareExportTarget, saveExportedFile } from '../services/exportFolderService';
import { ExportFolderControl } from './common/ExportFolderControl';
import { sound } from '../services/soundService';
import { showAppAlert, showAppConfirm } from '../services/appDialogService';
import { getTemplateOrDefault } from '../constants/messageTemplates';
import { WhatsAppBulkDispatcherModal, DispatchQueueItem } from './common/WhatsAppBulkDispatcherModal';
import { NumericInput } from './common/NumericInput';
import { ModernSelect } from './common/ModernSelect';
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
import {
  WhatsAppGroupFileModal,
  type WhatsAppGroupFileSourceType,
} from './common/WhatsAppGroupFileModal';

interface ExamsGradesViewProps {
  teacher: TeacherSettings;
}

const TEACHER_NOTE_PRESETS = [
  'مذاكرة ممتازة',
  'راجع اكتر',
  'حل تدريبات أكتر',
  'اتبع قواعد البراجراف',
  'مهمل في المذاكرة',
  'مكنش مستعد',
] as const;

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

const ARABIC_MONTH_ALIASES: { num: string; keys: string[] }[] = [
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

function parseExcelMonthValue(raw: unknown, fallbackMonth: string): string {
  if (raw === null || raw === undefined || raw === '') return fallbackMonth;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    const dt = new Date(Math.round((Math.floor(raw) - 25569) * 86400 * 1000));
    if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 7);
  }
  const s = toEnglishDigits(String(raw)).trim();
  const iso = s.match(/(\d{4})[-/](\d{1,2})/);
  if (iso) {
    const mm = Number(iso[2]);
    if (mm >= 1 && mm <= 12) return `${iso[1]}-${String(mm).padStart(2, '0')}`;
  }
  const rev = s.match(/^(\d{1,2})[-/](\d{4})$/);
  if (rev) {
    const mm = Number(rev[1]);
    if (mm >= 1 && mm <= 12) return `${rev[2]}-${String(mm).padStart(2, '0')}`;
  }

  const year4Match = s.match(/\b(20\d{2})\b/);
  const year2Match = !year4Match ? s.match(/(?:^|[\s\-\/])(\d{2})$/) : null;
  const targetYear = year4Match
    ? year4Match[1]
    : year2Match
    ? `20${year2Match[1]}`
    : fallbackMonth.slice(0, 4);

  const lower = s.toLowerCase();
  for (const item of ARABIC_MONTH_ALIASES) {
    if (item.keys.some((k) => lower.includes(k))) {
      return `${targetYear}-${item.num}`;
    }
  }
  const bareMonthMatch = s.match(/^0?([1-9]|1[0-2])$/);
  if (bareMonthMatch) {
    return `${targetYear}-${bareMonthMatch[1].padStart(2, '0')}`;
  }
  const shahrMatch = s.match(/شهر\s*0?(\d{1,2})/);
  if (shahrMatch) {
    const mm = Number(shahrMatch[1]);
    if (mm >= 1 && mm <= 12) return `${targetYear}-${String(mm).padStart(2, '0')}`;
  }
  return fallbackMonth;
}

function parseExcelWeekNumber(raw: unknown): number {
  const s = toEnglishDigits(String(raw ?? '')).trim();
  if (!s) return 1;
  const digitMatch = s.match(/(\d+)/);
  if (digitMatch) {
    const n = Number(digitMatch[1]);
    if (n >= 1 && n <= 5) return n;
  }
  if (s.includes('الأول') || s.includes('الاول')) return 1;
  if (s.includes('الثاني')) return 2;
  if (s.includes('الثالث')) return 3;
  if (s.includes('الرابع')) return 4;
  if (s.includes('الخامس')) return 5;
  return 1;
}

const formatAcademicMonthLabel = (ym: string): string => {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const monthIdx = parseInt(parts[1], 10) - 1;
  const monthName = ARABIC_MONTH_NAMES[monthIdx];
  return monthName ? `${monthName} ${parts[0]}` : ym;
};

// Academic months helper: strictly months of (currentYear - 1) and (currentYear)
const getAcademicMonths = () => {
  const currentYear = new Date().getFullYear();
  const years = [currentYear - 1, currentYear];
  const months: { value: string; label: string; year: number }[] = [];

  for (const year of years) {
    for (let m = 0; m < 12; m++) {
      const mm = String(m + 1).padStart(2, '0');
      months.push({
        value: `${year}-${mm}`,
        label: `${ARABIC_MONTH_NAMES[m]} ${year}`,
        year,
      });
    }
  }
  return months;
};

export const ExamsGradesView: React.FC<ExamsGradesViewProps> = ({ teacher }) => {
  const [exams, setExams] = useState<Exam[]>([]);
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [groups, setGroups] = useState<EducationalGroup[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>(
    new Date().toISOString().slice(0, 7) // "YYYY-MM"
  );
  const [selectedCenterId, setSelectedCenterId] = useState<number | ''>('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | ''>('');
  const [selectedExamId, setSelectedExamId] = useState<number | ''>('');
  const [loading, setLoading] = useState(false);

  // Active exam grading sheet
  const [activeExam, setActiveExam] = useState<Exam | null>(null);
  const [gradingList, setGradingList] = useState<{ student: Student; grade: ExamGrade | null }[]>([]);
  const [scoresInput, setScoresInput] = useState<Record<number, { score: string; isAbsent: boolean; notes: string }>>({});
  const [notePickerStudent, setNotePickerStudent] = useState<Student | null>(null);
  const [customNoteDraft, setCustomNoteDraft] = useState('');
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [examFilterTab, setExamFilterTab] = useState<'all' | 'completed' | 'uncompleted'>('all');

  // Bulk WhatsApp Dispatcher for uncompleted exam
  const [isBulkNoticeOpen, setIsBulkNoticeOpen] = useState(false);
  const [bulkNoticeQueue, setBulkNoticeQueue] = useState<DispatchQueueItem[]>([]);

  // Bulk WhatsApp Dispatcher for completed student grades
  const [isBulkGradesOpen, setIsBulkGradesOpen] = useState(false);
  const [bulkGradesQueue, setBulkGradesQueue] = useState<DispatchQueueItem[]>([]);

  // Create / Edit exam modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingExamId, setEditingExamId] = useState<number | null>(null);
  const [isSavingExam, setIsSavingExam] = useState(false);
  const [formCenterId, setFormCenterId] = useState<number | ''>('');
  const [formGroupId, setFormGroupId] = useState<number | ''>('');
  const [formName, setFormName] = useState('');
  const [formMonth, setFormMonth] = useState(new Date().toISOString().slice(0, 7));
  const [formWeek, setFormWeek] = useState<number>(1);
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formMaxScore, setFormMaxScore] = useState<number | ''>(50);
  const [formIsNoExam, setFormIsNoExam] = useState<boolean>(false);

  // Full score students modal state
  const [isFullScoreModalOpen, setIsFullScoreModalOpen] = useState(false);
  const [fullScoreGroupId, setFullScoreGroupId] = useState<number | ''>('');
  const [fullScoreMonth, setFullScoreMonth] = useState<string>('all');
  const [fullScoreRows, setFullScoreRows] = useState<FullScoreStudentRow[]>([]);
  const [loadingFullScores, setLoadingFullScores] = useState(false);

  // High-score congratulations modal state
  const [isCongratsModalOpen, setIsCongratsModalOpen] = useState(false);
  const [congratsCenterId, setCongratsCenterId] = useState<number | ''>('');
  const [congratsGroupId, setCongratsGroupId] = useState<number | ''>('');
  const [congratsMonth, setCongratsMonth] = useState<string>('all');
  const [congratsWeek, setCongratsWeek] = useState<string>('all');
  const [congratsScoreInput, setCongratsScoreInput] = useState<string>('');
  const [congratsMatchMode, setCongratsMatchMode] = useState<'gte' | 'eq'>('gte');
  const [congratsRows, setCongratsRows] = useState<FullScoreStudentRow[]>([]);
  const [loadingCongrats, setLoadingCongrats] = useState(false);
  const [gradesVersion, setGradesVersion] = useState(0);
  const [isCongratsBulkOpen, setIsCongratsBulkOpen] = useState(false);
  const [congratsBulkQueue, setCongratsBulkQueue] = useState<DispatchQueueItem[]>([]);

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
    rows: ExcelImportExamGradeRow[];
  } | null>(null);
  const [importDuplicateMode, setImportDuplicateMode] = useState<
    'update_existing' | 'skip_existing'
  >('update_existing');
  const [importAutoCreateEntities, setImportAutoCreateEntities] = useState(true);
  const [importFallbackGroupId, setImportFallbackGroupId] = useState<number | ''>('');
  const [importTimerModal, setImportTimerModal] = useState<{
    totalRows: number;
    elapsedMs: number;
  } | null>(null);

  // Bulk / Month-Scoped Delete State
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);
  const [bulkDeleteLoadingPreview, setBulkDeleteLoadingPreview] = useState(false);
  const [bulkDeleteSummary, setBulkDeleteSummary] = useState<ExamGradesDeletePreviewSummary | null>(null);
  const [bulkDeleteScope, setBulkDeleteScope] = useState<'all' | 'months'>('all');
  const [bulkDeleteSelectedMonths, setBulkDeleteSelectedMonths] = useState<string[]>([]);
  const [bulkDeleteIncludeExams, setBulkDeleteIncludeExams] = useState<boolean>(true);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // Month-Scoped Export & Import State
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModalFormat, setExportModalFormat] = useState<'pdf' | 'excel'>('pdf');
  const [exportCandidateRows, setExportCandidateRows] = useState<ExportExamGradeRow[]>([]);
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

  // WhatsApp Group File Share State
  const deviceGroupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [preparingCodesGroupShare, setPreparingCodesGroupShare] = useState(false);
  const [printingSheetMode, setPrintingSheetMode] = useState<'names' | 'codes' | null>(null);
  const [sheetExportNotice, setSheetExportNotice] = useState<{
    text: string;
    type: 'success' | 'error';
    blockedByIframe?: boolean;
    file?: File | null;
  } | null>(null);
  const [groupShareModal, setGroupShareModal] = useState<{
    isOpen: boolean;
    file: File | null;
    sourceType: WhatsAppGroupFileSourceType;
    defaultCaption: string;
  }>({
    isOpen: false,
    file: null,
    sourceType: 'codes_only_pdf',
    defaultCaption: '',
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

  const loadData = async (preferredExamId?: number | '') => {
    try {
      setLoading(true);
      const [cList, gList, eList] = await Promise.all([
        getCenters(),
        getGroups(),
        getExams({
          month: selectedMonth || undefined,
          center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
          group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
        }),
      ]);
      setCenters(cList);
      if (cList.length === 1) {
        setSelectedCenterId((prev) => (prev === cList[0].id ? prev : cList[0].id));
        setFormCenterId((prev) => (prev === cList[0].id ? prev : cList[0].id));
        setCongratsCenterId((prev) => (prev === cList[0].id ? prev : cList[0].id));
      }
      setGroups(gList);
      setExams(eList);

      const targetId = preferredExamId !== undefined ? preferredExamId : selectedExamId;
      const validExam = targetId ? eList.find((ex) => ex.id === Number(targetId)) : undefined;

      if (validExam) {
        setSelectedExamId(validExam.id);
        await loadExamDetails(validExam.id);
      } else if (eList.length > 0) {
        setSelectedExamId(eList[0].id);
        await loadExamDetails(eList[0].id);
      } else {
        setSelectedExamId('');
        setActiveExam(null);
        setGradingList([]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedMonth, selectedCenterId, selectedGroupId]);

  useEffect(() => {
    if (!isFullScoreModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullScoreModalOpen]);

  useEffect(() => {
    if (!isFullScoreModalOpen) return;
    let cancelled = false;
    const fetchFullScoreRows = async () => {
      try {
        setLoadingFullScores(true);
        const rows = await getFullScoreExamStudents({
          month: fullScoreMonth,
          group_id: fullScoreGroupId ? Number(fullScoreGroupId) : undefined,
        });
        if (!cancelled) {
          setFullScoreRows(rows);
        }
      } catch (err) {
        console.error('Error loading full score students:', err);
      } finally {
        if (!cancelled) setLoadingFullScores(false);
      }
    };
    fetchFullScoreRows();
    return () => {
      cancelled = true;
    };
  }, [isFullScoreModalOpen, fullScoreMonth, fullScoreGroupId]);

  const handleOpenFullScoreModal = () => {
    setFullScoreGroupId('');
    setFullScoreMonth('all');
    setIsFullScoreModalOpen(true);
  };

  useEffect(() => {
    if (!isCongratsModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isCongratsModalOpen]);

  useEffect(() => {
    if (!notePickerStudent && !excelImportPreview && !importTimerModal && !bulkDeleteModalOpen && !exportModalOpen && !importPromptOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [notePickerStudent, excelImportPreview, importTimerModal, bulkDeleteModalOpen, exportModalOpen, importPromptOpen]);

  const handleOpenNotePicker = (student: Student) => {
    const currentNote = scoresInput[student.id]?.notes || '';
    const isPreset = TEACHER_NOTE_PRESETS.includes(currentNote as any);
    setCustomNoteDraft(currentNote && !isPreset ? currentNote : '');
    setNotePickerStudent(student);
  };

  const handleApplyStudentNote = (studentId: number, noteValue: string) => {
    setScoresInput((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || { score: '', isAbsent: true, notes: '' }),
        notes: noteValue,
      },
    }));
    setNotePickerStudent(null);
  };

  const handleOpenCongratsModal = () => {
    setCongratsCenterId(centers.length === 1 ? centers[0].id : '');
    setCongratsGroupId('');
    setCongratsMonth('all');
    setCongratsWeek('all');
    setCongratsScoreInput('');
    setCongratsMatchMode('gte');
    setCongratsRows([]);
    setIsCongratsModalOpen(true);
  };

  useEffect(() => {
    if (!isCongratsModalOpen) return;
    const trimmed = congratsScoreInput.trim();
    if (trimmed === '') {
      setCongratsRows([]);
      return;
    }
    const numericScore = parseFloat(trimmed);
    if (isNaN(numericScore) || numericScore < 0) {
      setCongratsRows([]);
      return;
    }

    let cancelled = false;
    const fetchHighScores = async () => {
      try {
        setLoadingCongrats(true);
        const rows = await getHighScoreExamStudents({
          center_id: congratsCenterId ? Number(congratsCenterId) : undefined,
          group_id: congratsGroupId ? Number(congratsGroupId) : undefined,
          month: congratsMonth,
          week_number: congratsWeek !== 'all' ? Number(congratsWeek) : undefined,
          score: numericScore,
          mode: congratsMatchMode,
        });
        if (!cancelled) {
          setCongratsRows(rows);
        }
      } catch (err) {
        console.error('Error loading high score students:', err);
      } finally {
        if (!cancelled) setLoadingCongrats(false);
      }
    };
    fetchHighScores();
    return () => {
      cancelled = true;
    };
  }, [
    isCongratsModalOpen,
    congratsScoreInput,
    congratsMatchMode,
    congratsCenterId,
    congratsGroupId,
    congratsMonth,
    congratsWeek,
    gradesVersion,
  ]);

  const handleOpenCongratsWhatsApp = () => {
    if (congratsRows.length === 0) return;

    const withPhone = congratsRows.filter(
      (row) => row.parent_whatsapp && row.parent_whatsapp.trim() !== ''
    );
    if (withPhone.length === 0) {
      void showAppAlert('الطلبة الظاهرون ليس لديهم أرقام واتساب مسجلة لأولياء الأمور.');
      return;
    }

    const templateText = getTemplateOrDefault(teacher, 'whatsapp_high_score_template');
    const queue: DispatchQueueItem[] = withPhone.map((row) => {
      const currentGroup = groups.find((g) => g.id === row.group_id);
      const currentCenter = centers.find((c) => c.id === row.center_id);
      const teacherName = currentCenter?.teacher_name || teacher.teacher_name;
      const teacherPhone = currentCenter?.teacher_phone || teacher.phone;
      const studentSubject = currentGroup?.subject || teacher.subject_name;
      const monthLabel = formatAcademicMonthLabel(row.month);
      const pct = row.max_score > 0 ? Math.round((row.score / row.max_score) * 100) : 100;

      const msg = prepareWhatsAppMessage(templateText, {
        STUDENT_NAME: row.student_name,
        EXAM_NAME: row.exam_name,
        WEEK_NUMBER: String(row.week_number),
        MONTH: monthLabel,
        SUBJECT_NAME: studentSubject,
        GROUP_NAME: row.group_name || currentGroup?.name || '',
        SCORE: String(row.score),
        MAX_SCORE: String(row.max_score),
        PERCENTAGE: String(pct),
        TEACHER_NAME: teacherName,
        TEACHER_PHONE: teacherPhone,
      });

      return {
        id: `${row.exam_id}-${row.student_id}`,
        recipientName: row.student_name,
        studentCode: row.student_code,
        phone: row.parent_whatsapp,
        message: msg,
        status: 'pending',
        groupId: row.group_id,
        groupName: row.group_name || '',
      };
    });

    setCongratsBulkQueue(queue);
    setIsCongratsModalOpen(false);
    setIsCongratsBulkOpen(true);
  };

  const loadExamDetails = async (examId: number) => {
    try {
      const data = await getExamGrades(examId);
      setActiveExam(data.exam);
      setGradingList(data.grades);

      // Populate form state for inputs
      // اذا كان الطالب لم يؤدي امتحانه فهو غائب تلقائياً، واذا ادى امتحانه فهو حاضر
      const initialMap: Record<number, { score: string; isAbsent: boolean; notes: string }> = {};
      data.grades.forEach((item) => {
        const hasValidScore = item.grade?.score !== null && item.grade?.score !== undefined && item.grade.is_absent !== 1;
        initialMap[item.student.id] = {
          score: hasValidScore ? String(item.grade!.score) : '',
          isAbsent: !hasValidScore,
          notes: item.grade?.notes || '',
        };
      });
      setScoresInput(initialMap);
      setNotePickerStudent(null);
    } catch (e) {
      console.error('Error loading exam grades:', e);
    }
  };

  const handleSelectExam = (eId: number) => {
    setSelectedExamId(eId);
    loadExamDetails(eId);
  };

  // Save single student grade
  // اذا سجل الطالب درجة فهو حاضر تلقائياً، واذا مسحت الدرجة فهو غائب تلقائياً
  const handleScoreChange = (studentId: number, val: string) => {
    const hasScore = val.trim() !== '';
    setScoresInput((prev) => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        score: val,
        isAbsent: !hasScore,
      },
    }));
  };

  const handleToggleAbsent = (studentId: number) => {
    setScoresInput((prev) => {
      const cur = prev[studentId] || { score: '', isAbsent: true, notes: '' };
      const nextAbsent = !(cur.isAbsent || cur.score.trim() === '');
      return {
        ...prev,
        [studentId]: {
          ...cur,
          isAbsent: nextAbsent,
          score: nextAbsent ? '' : (cur.score.trim() !== '' ? cur.score : '0'),
        },
      };
    });
  };

  // Save all grades
  const handleSaveAllGrades = async () => {
    if (!activeExam) return;
    if (!activeExam.center_id || !activeExam.group_id) {
      void showAppAlert('لا يمكن تسجيل أو حفظ الدرجات إلا بعد تحديد المركز والمجموعة الدراسية التابع لها الامتحان.');
      return;
    }
    const matchingGroup = groups.find(
      (g) => g.id === Number(activeExam.group_id) && g.center_id === Number(activeExam.center_id)
    );
    if (!matchingGroup) {
      void showAppAlert('تأكد من أن المركز والمجموعة الدراسية للامتحان مسجلان ومطابقان قبل حفظ الدرجات.');
      return;
    }

    for (const item of gradingList) {
      const stId = item.student.id;
      const input = scoresInput[stId];
      if (!input) continue;

      let numScore: number | null = null;
      if (input.score.trim() !== '') {
        numScore = parseFloat(input.score);
        if (isNaN(numScore)) numScore = null;
        else if (numScore > activeExam.max_score) {
          void showAppAlert(`لا يمكن إدخال درجة (${numScore}) أعلى من النهاية العظمى (${activeExam.max_score}) للطالب ${item.student.full_name}`);
          return;
        }
      }

      await saveExamGrade({
        exam_id: activeExam.id,
        student_id: stId,
        score: input.isAbsent ? 0 : numScore,
        is_absent: input.isAbsent,
        notes: input.notes,
      });
    }

    sound.playEvent('exam_grade');
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
    setGradesVersion((v) => v + 1);
    loadExamDetails(activeExam.id);
  };

  // Helper to generate the exact required uncompleted exam message
  const getUncompletedExamMessage = (student: Student, exam: Exam) => {
    const currentGroup = groups.find((g) => g.id === exam.group_id);
    const currentCenter = centers.find((c) => c.id === exam.center_id);
    const teacherName = currentCenter?.teacher_name || teacher.teacher_name;
    const teacherPhone = currentCenter?.teacher_phone || teacher.phone;
    const studentSubject = currentGroup?.subject || student.group_subject || student.subject || teacher.subject_name;
    const monthLabel = academicMonths.find((m) => m.value === exam.month)?.label || exam.month;

    return prepareWhatsAppMessage(
      getTemplateOrDefault(teacher, 'whatsapp_exam_uncompleted_template'),
      {
        STUDENT_NAME: student.full_name,
        EXAM_NAME: exam.exam_name,
        WEEK_NUMBER: String(exam.week_number),
        MONTH: monthLabel,
        SUBJECT_NAME: studentSubject,
        GROUP_NAME: exam.group_name || currentGroup?.name || '',
        TEACHER_NAME: teacherName,
        TEACHER_PHONE: teacherPhone,
      }
    );
  };

  // Start bulk dispatch of exam grades to all completed students via WhatsApp
  const handleStartBulkCompletedGrades = () => {
    if (!activeExam) return;
    const completed = gradingList.filter((item) => {
      const input = scoresInput[item.student.id];
      const numScore = input?.score ? parseFloat(input.score) : NaN;
      return !input?.isAbsent && input?.score && input.score.trim() !== '' && !isNaN(numScore);
    });

    if (completed.length === 0) {
      void showAppAlert('لا يوجد طلاب أدوا الامتحان لإرسال درجاتهم عبر الواتساب.');
      return;
    }

    const withPhone = completed.filter(
      (item) => item.student.parent_whatsapp && item.student.parent_whatsapp.trim() !== ''
    );
    if (withPhone.length === 0) {
      void showAppAlert('الطلاب الذين أدوا الامتحان ليس لديهم أرقام واتساب مسجلة لأولياء الأمور.');
      return;
    }

    const currentGroup = groups.find((g) => g.id === activeExam.group_id);
    const currentCenter = centers.find((c) => c.id === activeExam.center_id);
    const teacherName = currentCenter?.teacher_name || teacher.teacher_name;
    const teacherPhone = currentCenter?.teacher_phone || teacher.phone;
    const monthLabel = formatAcademicMonthLabel(activeExam.month);
    const gradeTemplate = getTemplateOrDefault(teacher, 'whatsapp_exam_grade_template');

    const queue: DispatchQueueItem[] = withPhone.map((item) => {
      const st = item.student;
      const score = parseFloat(scoresInput[st.id].score);
      const pct = activeExam.max_score > 0 ? Math.round((score / activeExam.max_score) * 100) : 0;
      const studentSubject =
        currentGroup?.subject || st.group_subject || st.subject || teacher.subject_name;

      const msg = prepareWhatsAppMessage(gradeTemplate, {
        STUDENT_NAME: st.full_name,
        EXAM_NAME: activeExam.exam_name,
        WEEK_NUMBER: String(activeExam.week_number),
        MONTH: monthLabel,
        SUBJECT_NAME: studentSubject,
        GROUP_NAME: activeExam.group_name || currentGroup?.name || '',
        SCORE: String(score),
        MAX_SCORE: String(activeExam.max_score),
        PERCENTAGE: String(pct),
        TEACHER_NAME: teacherName,
        TEACHER_PHONE: teacherPhone,
      });

      return {
        id: st.id,
        recipientName: st.full_name,
        studentCode: st.student_code,
        phone: st.parent_whatsapp,
        message: msg,
        status: 'pending',
        groupId: st.group_id || activeExam.group_id,
        groupName: st.group_name || activeExam.group_name || '',
      };
    });

    setBulkGradesQueue(queue);
    setIsBulkGradesOpen(true);
  };

  // Start bulk dispatch to all uncompleted students
  const handleStartBulkUncompletedNotice = () => {
    if (!activeExam) return;
    const uncompleted = gradingList.filter((item) => {
      const input = scoresInput[item.student.id];
      return input?.isAbsent || !input?.score || input.score.trim() === '';
    });

    if (uncompleted.length === 0) {
      void showAppAlert('جميع الطلاب أدوا الامتحان بالفعل! لا يوجد طلاب متغيبين أو لم يكملوا الامتحان.');
      return;
    }

    const withPhone = uncompleted.filter(
      (item) => item.student.parent_whatsapp && item.student.parent_whatsapp.trim() !== ''
    );
    if (withPhone.length === 0) {
      void showAppAlert('الطلاب الذين لم يؤدوا الامتحان ليس لديهم أرقام واتساب مسجلة لأولياء الأمور.');
      return;
    }

    const queue: DispatchQueueItem[] = withPhone.map((item) => {
      const msg = getUncompletedExamMessage(item.student, activeExam);
      return {
        id: item.student.id,
        recipientName: item.student.full_name,
        studentCode: item.student.student_code,
        phone: item.student.parent_whatsapp,
        message: msg,
        status: 'pending',
        groupId: item.student.group_id || activeExam.group_id,
        groupName: item.student.group_name || activeExam.group_name || '',
      };
    });

    setBulkNoticeQueue(queue);
    setIsBulkNoticeOpen(true);
  };

  // Helper to open create exam modal with prefilled valid center and group
  const handleOpenCreateExam = (weekNum?: number, defaultNoExam: boolean = false) => {
    let defaultCenterId: number | '' = '';
    let defaultGroupId: number | '' = '';

    if (selectedGroupId) {
      const matchedGroup = groups.find((g) => g.id === Number(selectedGroupId));
      if (matchedGroup) {
        defaultGroupId = matchedGroup.id;
        defaultCenterId = matchedGroup.center_id;
      }
    }

    if (!defaultCenterId && selectedCenterId) {
      defaultCenterId = Number(selectedCenterId);
    } else if (!defaultCenterId && centers.length === 1) {
      defaultCenterId = centers[0].id;
    }

    if (defaultCenterId && !defaultGroupId) {
      const matching = groups.filter((g) => g.center_id === defaultCenterId);
      if (matching.length === 1) {
        defaultGroupId = matching[0].id;
      }
    }

    const w = weekNum || 1;
    setEditingExamId(null);
    setFormCenterId(defaultCenterId);
    setFormGroupId(defaultGroupId);
    setFormMonth(selectedMonth || new Date().toISOString().slice(0, 7));
    setFormWeek(w);
    setFormName(`امتحان الأسبوع (${w})`);
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormMaxScore(50);
    setFormIsNoExam(defaultNoExam);
    setIsCreateOpen(true);
  };

  // Helper to open edit exam modal prefilled with existing exam data
  const handleOpenEditExam = (ex: Exam, forceNoExam?: boolean) => {
    const nextIsNoExam = forceNoExam !== undefined ? forceNoExam : ex.is_no_exam === 1;
    setEditingExamId(ex.id);
    setFormCenterId(ex.center_id);
    setFormGroupId(ex.group_id);
    setFormMonth(ex.month);
    setFormWeek(ex.week_number);
    setFormName(
      !nextIsNoExam && ex.is_no_exam === 1
        ? `امتحان الأسبوع (${ex.week_number})`
        : ex.exam_name
    );
    setFormDate(ex.exam_date);
    setFormMaxScore(ex.max_score > 0 ? ex.max_score : 50);
    setFormIsNoExam(nextIsNoExam);
    setIsCreateOpen(true);
  };

  // Create or Update exam submit handler
  const handleCreateExamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formCenterId) {
      void showAppAlert('لا يمكن تسجيل الامتحان بدون اختيار السنتر أو المركز التعليمي');
      return;
    }
    if (!formGroupId) {
      void showAppAlert('لا يمكن تسجيل الامتحان بدون اختيار المجموعة الدراسية');
      return;
    }
    const validGroupForCenter = groups.find(
      (g) => g.id === Number(formGroupId) && g.center_id === Number(formCenterId)
    );
    if (!validGroupForCenter) {
      void showAppAlert('المجموعة المختارة غير تابعة لهذا المركز، يرجى اختيار المركز والمجموعة الصحيحة');
      return;
    }
    if (!formIsNoExam && (!formMaxScore || Number(formMaxScore) < 1)) {
      void showAppAlert('يرجى إدخال النهاية العظمى للدرجة');
      return;
    }
    const examNameClean = formIsNoExam
      ? 'لا يوجد امتحان هذا الأسبوع'
      : (formName.trim() || `امتحان الأسبوع (${formWeek})`);

    try {
      setIsSavingExam(true);
      const payload = {
        center_id: Number(formCenterId),
        group_id: Number(formGroupId),
        exam_name: examNameClean,
        month: formMonth,
        week_number: Number(formWeek),
        exam_date: formDate,
        max_score: formIsNoExam ? 0 : Number(formMaxScore || 50),
        is_no_exam: formIsNoExam,
      };

      let targetExamId: number;
      if (editingExamId !== null) {
        await updateExam(editingExamId, payload);
        targetExamId = editingExamId;
        sound.playEvent('exam_grade');
      } else {
        targetExamId = await createExam(payload);
        sound.playEvent('exam_grade');
      }

      setIsCreateOpen(false);
      setEditingExamId(null);
      setSelectedMonth(formMonth);
      if (selectedCenterId && Number(selectedCenterId) !== Number(formCenterId)) {
        setSelectedCenterId(Number(formCenterId));
      }
      if (selectedGroupId && Number(selectedGroupId) !== Number(formGroupId)) {
        setSelectedGroupId(Number(formGroupId));
      }
      setSelectedExamId(targetExamId);
      await loadData(targetExamId);
    } catch (err: any) {
      void showAppAlert('خطأ أثناء حفظ بيانات الامتحان: ' + err.message);
    } finally {
      setIsSavingExam(false);
    }
  };

  // Delete specific or active Exam
  const handleDeleteExam = async (examToDelete?: Exam) => {
    const target = examToDelete || activeExam;
    if (!target) return;
    if (!(await showAppConfirm(`هل أنت متأكد من حذف امتحان "${target.exam_name}" وجميع درجات الطلاب المرتبطة به؟`, { variant: 'error', confirmText: 'حذف' }))) return;
    await deleteExam(target.id);
    sound.playDeleteSound();
    if (editingExamId === target.id) {
      setIsCreateOpen(false);
      setEditingExamId(null);
    }
    if (activeExam?.id === target.id) {
      setSelectedExamId('');
    }
    setGradesVersion((v) => v + 1);
    loadData('');
  };

  // Export Exam Sheet PDF -> opens device file/folder picker first to choose save destination
  const handlePrintExamSheet = async (codesOnly: boolean = false) => {
    if (!activeExam || printingSheetMode) return;
    const mode: 'names' | 'codes' = codesOnly ? 'codes' : 'names';
    const baseTitle = codesOnly
      ? `كشف_درجات_بالكود_${activeExam.exam_name}`
      : `كشف_درجات_${activeExam.exam_name}`;
    const filename = `${sanitizeFileNamePart(baseTitle)}.pdf`;

    setSheetExportNotice(null);
    setPrintingSheetMode(mode);

    try {
      const target = await prepareExportTarget({
        forcePrompt: true,
        preferFileSavePicker: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const html = generateExamSheetHtml(activeExam, gradingList, teacher, codesOnly);
      let blob: Blob;
      let res;
      try {
        blob = await generatePdfBlobFromHtml(baseTitle, html);
        res = await saveExportedFile(blob, filename, { target });
      } catch (err) {
        console.error('Exam PDF export failed, falling back to print:', err);
        printHtmlDocument(baseTitle, html);
        const fallbackMsg = 'تم فتح نافذة طباعة / حفظ الكشف بصيغة PDF.';
        setSheetExportNotice({ text: fallbackMsg, type: 'success' });
        showExportNotice(fallbackMsg);
        return;
      }

      if (res.cancelled) return;

      const pdfFile = new File([blob], res.fileName || filename, {
        type: 'application/pdf',
      });

      if (target.status === 'download_fallback' && target.blockedByIframe) {
        const msg =
          'وضع المعاينة الحالي يمنع المتصفح من فتح ملفات الجهاز مباشرة، لذا تم تنزيل الكشف في التنزيلات. افتح البرنامج في نافذة مستقلة لاختيار مكان الحفظ على جهازك مباشرة.';
        setSheetExportNotice({
          text: msg,
          type: 'success',
          blockedByIframe: true,
          file: pdfFile,
        });
        showExportNotice(msg, 'success', true);
      } else if (res.mode === 'file_handle') {
        const msg = `تم حفظ الكشف (${res.fileName || filename}) في المكان الذي حددته على جهازك بنجاح.`;
        setSheetExportNotice({ text: msg, type: 'success' });
        showExportNotice(msg);
      } else if (res.folderName) {
        const msg = `تم حفظ الكشف (${filename}) داخل مجلد «${res.folderName}» على جهازك بنجاح.`;
        setSheetExportNotice({ text: msg, type: 'success' });
        showExportNotice(msg);
      } else {
        const msg = `تم تنزيل الكشف (${filename}) في مجلد التنزيلات (Downloads) على جهازك.`;
        setSheetExportNotice({
          text: msg,
          type: 'success',
          file: pdfFile,
        });
        showExportNotice(msg);
      }
    } catch (err: any) {
      const msg = 'تعذر تصدير الكشف: ' + (err?.message || 'حاول ثانية');
      setSheetExportNotice({ text: msg, type: 'error' });
      showExportNotice(msg, 'error');
    } finally {
      setPrintingSheetMode(null);
    }
  };

  const handleSendCodesOnlyToWhatsAppGroup = async () => {
    if (!activeExam || preparingCodesGroupShare) return;
    setPreparingCodesGroupShare(true);
    try {
      const baseTitle = `كشف_درجات_بالكود_${activeExam.exam_name}`;
      const filename = `${sanitizeFileNamePart(baseTitle)}.pdf`;
      const html = generateExamSheetHtml(activeExam, gradingList, teacher, true);
      const blob = await generatePdfBlobFromHtml(baseTitle, html);
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });

      const currentGroup = groups.find((g) => g.id === activeExam.group_id);
      const currentCenter = centers.find((c) => c.id === activeExam.center_id);
      const templateText = getTemplateOrDefault(teacher, 'whatsapp_exam_codes_file_template');
      const caption = prepareWhatsAppMessage(templateText, {
        EXAM_NAME: activeExam.exam_name,
        GROUP_NAME: activeExam.group_name || currentGroup?.name || '',
        CENTER_NAME: activeExam.center_name || currentCenter?.name || '',
        EXAM_DATE: activeExam.exam_date,
        MAX_SCORE: String(activeExam.max_score),
        WEEK_NUMBER: String(activeExam.week_number),
        MONTH: formatAcademicMonthLabel(activeExam.month),
        SUBJECT_NAME: currentGroup?.subject || teacher.subject_name,
        TEACHER_NAME: currentCenter?.teacher_name || teacher.teacher_name,
        TEACHER_PHONE: currentCenter?.teacher_phone || teacher.phone,
      });

      setGroupShareModal({
        isOpen: true,
        file: pdfFile,
        sourceType: 'codes_only_pdf',
        defaultCaption: caption,
      });
    } catch (err: any) {
      console.error('Failed to prepare codes-only PDF for WhatsApp group:', err);
      showExportNotice(
        'تعذر تجهيز ملف الدرجات بالكود للمشاركة: ' + (err?.message || 'حاول ثانية'),
        'error'
      );
    } finally {
      setPreparingCodesGroupShare(false);
    }
  };

  const handleDeviceFileForGroupSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked || !activeExam) return;

    const caption = [
      `📎 مرفق خاص بامتحان: ${activeExam.exam_name}`,
      `👥 المجموعة: ${activeExam.group_name}`,
      `📄 الملف: ${picked.name}`,
      `👨‍🏫 ${teacher.teacher_name} (${teacher.subject_name})`,
    ].join('\n');

    setGroupShareModal({
      isOpen: true,
      file: picked,
      sourceType: 'device_file',
      defaultCaption: caption,
    });
  };

  // Compute weekly status for the active group and selected month
  const academicMonths = useMemo(() => getAcademicMonths(), []);

  // Pre-sort exams by week (supporting multiple exams per week across groups)
  const weeklyExamsMap = useMemo(() => {
    const map: Record<number, Exam[]> = {};
    exams.forEach((ex) => {
      if (
        (!selectedCenterId || ex.center_id === Number(selectedCenterId)) &&
        (!selectedGroupId || ex.group_id === Number(selectedGroupId))
      ) {
        if (!map[ex.week_number]) map[ex.week_number] = [];
        map[ex.week_number].push(ex);
      }
    });
    return map;
  }, [exams, selectedCenterId, selectedGroupId]);

  const fullScoreSummary = useMemo(() => {
    const uniqueStudents = new Set<number>();
    const byMonth = new Map<string, { studentIds: Set<number>; examsCount: number }>();

    fullScoreRows.forEach((r) => {
      uniqueStudents.add(r.student_id);
      let entry = byMonth.get(r.month);
      if (!entry) {
        entry = { studentIds: new Set<number>(), examsCount: 0 };
        byMonth.set(r.month, entry);
      }
      entry.studentIds.add(r.student_id);
      entry.examsCount += 1;
    });

    const monthlyCounts = Array.from(byMonth.entries()).map(([month, info]) => ({
      month,
      label: formatAcademicMonthLabel(month),
      studentCount: info.studentIds.size,
      examsCount: info.examsCount,
    }));

    return {
      uniqueStudentCount: uniqueStudents.size,
      totalRecordsCount: fullScoreRows.length,
      monthlyCounts,
    };
  }, [fullScoreRows, academicMonths]);

  const gradesExportMonthItems = useMemo<MonthOptionItem[]>(() => {
    const map = new Map<string, { gradesCount: number; examIds: Set<number> }>();
    exportCandidateRows.forEach((r) => {
      const k = /^\d{4}-\d{2}/.test((r.month || '').trim()) ? r.month.trim().slice(0, 7) : UNDATED_MONTH_KEY;
      let entry = map.get(k);
      if (!entry) {
        entry = { gradesCount: 0, examIds: new Set<number>() };
        map.set(k, entry);
      }
      entry.gradesCount += 1;
      entry.examIds.add(r.exam_id);
    });
    return sortMonthKeysDesc(Array.from(map.keys())).map((k) => {
      const info = map.get(k)!;
      return {
        month: k,
        label: formatMonthKeyArabic(k),
        countLabel: `${info.gradesCount} درجة (${info.examIds.size} امتحان)`,
        count: info.gradesCount,
      };
    });
  }, [exportCandidateRows]);

  const gradesImportMonthItems = useMemo<MonthOptionItem[]>(() => {
    if (!excelImportPreview) return [];
    const counts = new Map<string, number>();
    excelImportPreview.rows.forEach((r) => {
      const k = /^\d{4}-\d{2}/.test((r.month || '').trim()) ? r.month.trim().slice(0, 7) : UNDATED_MONTH_KEY;
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    return sortMonthKeysDesc(Array.from(counts.keys())).map((k) => {
      const count = counts.get(k) || 0;
      return {
        month: k,
        label: formatMonthKeyArabic(k),
        countLabel: `${count} سجل`,
        count,
      };
    });
  }, [excelImportPreview]);

  const filteredImportRows = useMemo(() => {
    if (!excelImportPreview) return [];
    if (importMonthScope === 'all') return excelImportPreview.rows;
    return excelImportPreview.rows.filter((r) => {
      const k = /^\d{4}-\d{2}/.test((r.month || '').trim()) ? r.month.trim().slice(0, 7) : UNDATED_MONTH_KEY;
      return importSelectedMonths.includes(k);
    });
  }, [excelImportPreview, importMonthScope, importSelectedMonths]);

  const importPromptMonthOptions = useMemo<MonthOptionItem[]>(() => {
    return buildCalendarMonthOptions(academicMonths.map((m) => m.value));
  }, [academicMonths]);

  const handleOpenGradesImportPrompt = () => {
    const defaultYm = selectedMonth || new Date().toISOString().slice(0, 7);
    setImportPromptScope('all');
    setImportPromptSelectAfterLoad(false);
    setImportPromptSelectedMonths([defaultYm]);
    setImportPromptOpen(true);
  };

  const handleProceedGradesImportPickFile = () => {
    pendingImportConfigRef.current = {
      scope: importPromptScope,
      selectedMonths: [...importPromptSelectedMonths],
      selectAfterLoad: importPromptSelectAfterLoad,
    };
    setImportPromptOpen(false);
    excelImportInputRef.current?.click();
  };

  const handleOpenGradesExportModal = async (format: 'pdf' | 'excel') => {
    try {
      const allRows = await getAllExamGradesForExport({
        center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
        group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
      });
      if (allRows.length === 0) {
        showExportNotice('لا توجد درجات امتحانات مسجلة لتصديرها حالياً.', 'error');
        return;
      }

      const monthKeys = sortMonthKeysDesc(
        allRows.map((r) =>
          /^\d{4}-\d{2}/.test((r.month || '').trim()) ? r.month.trim().slice(0, 7) : UNDATED_MONTH_KEY
        )
      );

      setExportCandidateRows(allRows);
      setExportModalFormat(format);
      setExportScope('all');
      setExportSelectedMonths(
        selectedMonth && monthKeys.includes(selectedMonth) ? [selectedMonth] : monthKeys
      );
      setExportModalOpen(true);
    } catch (err: any) {
      showExportNotice('تعذر تحضير بيانات الدرجات: ' + (err?.message || 'حاول ثانية'), 'error');
    }
  };

  const handleConfirmGradesExport = async () => {
    const targetRows =
      exportScope === 'all'
        ? exportCandidateRows
        : exportCandidateRows.filter((r) => {
            const k = /^\d{4}-\d{2}/.test((r.month || '').trim())
              ? r.month.trim().slice(0, 7)
              : UNDATED_MONTH_KEY;
            return exportSelectedMonths.includes(k);
          });

    if (targetRows.length === 0) {
      showExportNotice('لا توجد درجات امتحانات في الشهور المحددة للتصدير.', 'error');
      return;
    }

    const scopeLabel =
      exportScope === 'all'
        ? 'جميع الشهور المسجلة'
        : `الشهور: ${exportSelectedMonths.map(formatMonthKeyArabic).join('، ')}`;

    setExportModalOpen(false);
    if (exportModalFormat === 'pdf') {
      await handleExportGradesPdf(targetRows, scopeLabel);
    } else {
      await handleExportGradesExcel(targetRows, scopeLabel);
    }
  };

  // Export Exam Grades (PDF)
  const handleExportGradesPdf = async (
    providedRows?: ExportExamGradeRow[],
    scopeLabel: string = 'جميع الشهور المسجلة'
  ) => {
    try {
      setExportingType('pdf');
      const allRows =
        providedRows ||
        (await getAllExamGradesForExport({
          center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
          group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
        }));

      if (allRows.length === 0) {
        showExportNotice('لا توجد درجات امتحانات مسجلة لتصديرها حالياً.', 'error');
        return;
      }

      const dateTag = new Date().toISOString().slice(0, 10);
      const filename = sanitizeFileNamePart(`درجات_الامتحانات_والمجموعات_${dateTag}.pdf`);
      const title = 'كشف درجات الامتحانات الشامل للمجموعات';

      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rowsHtml = allRows
        .map((r, idx) => {
          const hasScore = r.score !== null && r.score !== undefined && r.is_absent !== 1;
          const statusLabel = r.is_no_exam
            ? 'لا يوجد امتحان'
            : hasScore
            ? 'حاضر'
            : 'غائب';
          const scoreLabel = r.is_no_exam
            ? '—'
            : hasScore
            ? `${r.score} / ${r.max_score}`
            : `0 / ${r.max_score}`;
          return `
            <tr>
              <td style="text-align:center;">${idx + 1}</td>
              <td style="text-align:center; font-family:monospace;">${escapeHtml(r.month)}</td>
              <td style="text-align:center;">الأسبوع ${r.week_number}</td>
              <td style="font-weight:700;">${escapeHtml(r.exam_name)}</td>
              <td>${escapeHtml(r.group_name)}</td>
              <td style="text-align:center; font-weight:800; color:#0f766e;">#${escapeHtml(r.student_code)}</td>
              <td style="font-weight:700;">${escapeHtml(r.student_name)}</td>
              <td style="text-align:center; font-weight:800;">${escapeHtml(scoreLabel)}</td>
              <td style="text-align:center;">${escapeHtml(statusLabel)}</td>
              <td style="font-size:10px; color:#475569;">${escapeHtml(r.notes || '—')}</td>
            </tr>
          `;
        })
        .join('');

      const centerLabel = selectedCenterId
        ? `السنتر: ${centers.find((c) => c.id === Number(selectedCenterId))?.name || ''}`
        : 'جميع السناتر';
      const filterLabel = selectedGroupId
        ? `${centerLabel} · المجموعة: ${groups.find((g) => g.id === Number(selectedGroupId))?.name || ''} · ${scopeLabel}`
        : `${centerLabel} · جميع المجموعات · ${scopeLabel}`;

      const html = `
        <div class="print-card">
          <div class="header-box">
            <div>
              <h1 class="brand-title">${title}</h1>
              <div class="sub-brand">الأستاذ: ${escapeHtml(teacher.teacher_name)} - مادة ${escapeHtml(teacher.subject_name)}</div>
              <div style="font-size:11px; color:#475569; margin-top:4px;">${escapeHtml(filterLabel)}</div>
            </div>
            <div style="text-align:left;">
              <div class="invoice-tag">إجمالي السجلات: ${allRows.length}</div>
              <div style="font-size:11px; color:#64748b; margin-top:4px;">تاريخ التصدير: ${dateTag}</div>
            </div>
          </div>
          <table style="font-size:10.5px;">
            <thead>
              <tr>
                <th style="width:30px; text-align:center;">م</th>
                <th style="text-align:center;">الشهر</th>
                <th style="text-align:center;">الأسبوع</th>
                <th>الامتحان</th>
                <th>المجموعة</th>
                <th style="text-align:center;">الكود</th>
                <th>اسم الطالب</th>
                <th style="text-align:center;">الدرجة</th>
                <th style="text-align:center;">الحالة</th>
                <th>ملاحظات</th>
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
        console.error('Grades PDF blob failed, falling back to print:', pdfErr);
        printHtmlDocument(title, html);
        showExportNotice('تم فتح نافذة طباعة / حفظ PDF لدرجات الامتحانات.');
        return;
      }

      if (res.cancelled) return;
      if (target.status === 'download_fallback' && target.blockedByIframe) {
        showExportNotice(
          `وضع المعاينة الحالي يمنع المتصفح من فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف PDF (${scopeLabel}). افتح البرنامج في نافذة مستقلة لاختيار المجلد مباشرة.`,
          'success',
          true
        );
      } else if (res.folderName) {
        showExportNotice(`تم تصدير ملف PDF لدرجات المجموعات (${allRows.length} سجل) داخل مجلد "${res.folderName}" بنجاح!`);
      } else {
        showExportNotice(`تم تحميل ملف PDF لدرجات الامتحانات (${allRows.length} سجل) بنجاح!`);
      }
    } catch (err: any) {
      showExportNotice('تعذر تصدير ملف PDF: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  // Export Exam Grades (Excel)
  const handleExportGradesExcel = async (
    providedRows?: ExportExamGradeRow[],
    scopeLabel: string = 'جميع الشهور المسجلة'
  ) => {
    try {
      setExportingType('excel');
      const allRows =
        providedRows ||
        (await getAllExamGradesForExport({
          center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
          group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
        }));

      if (allRows.length === 0) {
        showExportNotice('لا توجد درجات امتحانات مسجلة لتصديرها حالياً.', 'error');
        return;
      }

      const dateTag = new Date().toISOString().slice(0, 10);
      const filename = sanitizeFileNamePart(`درجات_الامتحانات_والمجموعات_${dateTag}.xlsx`);

      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rows = allRows.map((g, idx) => {
        const hasScore = g.score !== null && g.score !== undefined && g.is_absent !== 1;
        const pct =
          hasScore && g.max_score > 0
            ? `${Math.round((Number(g.score) / g.max_score) * 100)}%`
            : '—';
        return {
          'م': idx + 1,
          'الشهر': g.month,
          'الأسبوع': g.week_number,
          'اسم الامتحان': g.exam_name,
          'تاريخ الامتحان': g.exam_date,
          'المجموعة': g.group_name,
          'السنتر': g.center_name,
          'كود الطالب': g.student_code,
          'اسم الطالب': g.student_name,
          'الحالة': g.is_no_exam ? 'لا يوجد امتحان' : hasScore ? 'حاضر' : 'غائب',
          'الدرجة': hasScore ? g.score : 'غائب',
          'النهاية العظمى': g.max_score,
          'النسبة المئوية': pct,
          'ملاحظات': g.notes || '',
        };
      });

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
        return { wch: Math.min(Math.max(maxLen + 4, 12), 45) };
      });

      XLSX.utils.book_append_sheet(wb, ws, 'درجات المجموعات');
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
        showExportNotice(`تم تصدير ملف Excel لدرجات المجموعات (${allRows.length} سجل) داخل مجلد "${res.folderName}" بنجاح!`);
      } else {
        showExportNotice(`تم تحميل ملف Excel لدرجات الامتحانات (${allRows.length} سجل) بنجاح!`);
      }
    } catch (err: any) {
      showExportNotice('تعذر تصدير ملف Excel: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  // Parse Uploaded Excel File across all worksheets for Grades Import / Restore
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

      const pickField = (normRow: Record<string, any>, candidates: string[]): any => {
        for (const key of candidates) {
          const val = normRow[key];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return val;
          }
        }
        return '';
      };

      const defaultFallbackMonth = selectedMonth || new Date().toISOString().slice(0, 7);
      const parsedRows: ExcelImportExamGradeRow[] = [];
      let totalRawRowsCount = 0;

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
        totalRawRowsCount += rawRows.length;

        const sheetFallbackMonth = parseExcelMonthValue(sheetName, defaultFallbackMonth);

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

          const examDate = normalizeExcelDateCell(
            pickField(normRow, ['تاريخ الامتحان', 'التاريخ', 'exam_date'])
          );
          const dateFallbackMonth =
            examDate && /^\d{4}-\d{2}/.test(examDate) ? examDate.slice(0, 7) : sheetFallbackMonth;
          const monthRaw = pickField(normRow, ['الشهر', 'month']);
          const monthVal = parseExcelMonthValue(monthRaw, dateFallbackMonth);
          const weekNum = parseExcelWeekNumber(pickField(normRow, ['الأسبوع', 'الاسبوع', 'week_number', 'week']));
          const examName = String(
            pickField(normRow, ['اسم الامتحان', 'الامتحان', 'عنوان الامتحان', 'exam_name']) || ''
          ).trim() || `امتحان الأسبوع (${weekNum})`;

          const maxRaw = toEnglishDigits(
            String(
              pickField(normRow, [
                'النهاية العظمى',
                'النهايه العظمى',
                'الدرجة النهائية',
                'الدرجه النهائيه',
                'الدرجة العظمى',
                'max_score',
              ]) || ''
            )
          ).replace(/[^0-9.]/g, '');
          const maxScore = maxRaw ? Number(maxRaw) : 50;

          const statusRaw = String(pickField(normRow, ['الحالة', 'الحاله', 'status']) || '').trim();
          const scoreRaw = String(
            pickField(normRow, ['الدرجة', 'الدرجه', 'الدرجة المحققة', 'درجة الطالب', 'score']) ?? ''
          ).trim();
          const scoreEnglish = toEnglishDigits(scoreRaw);

          const isNoExam = statusRaw.includes('لا يوجد امتحان');
          const explicitlyAbsent =
            statusRaw.includes('غائب') ||
            statusRaw.includes('لم يؤد') ||
            scoreEnglish.includes('غائب') ||
            scoreEnglish === '' ||
            scoreEnglish === '-' ||
            scoreEnglish === '—';

          const firstNumericMatch = scoreEnglish.match(/(\d+(?:\.\d+)?)/);
          const parsedScore =
            !explicitlyAbsent && firstNumericMatch ? Number(firstNumericMatch[1]) : null;
          const isAbsent = isNoExam || parsedScore === null || !Number.isFinite(parsedScore);

          const groupName = String(
            pickField(normRow, ['المجموعة', 'المجموعة المسجل بها', 'group_name']) || ''
          ).trim();
          const centerName = String(
            pickField(normRow, ['السنتر', 'السنتر التعليمي', 'المركز', 'center_name']) || ''
          ).trim();
          const notesRaw = String(pickField(normRow, ['ملاحظات', 'notes']) || '').trim();

          parsedRows.push({
            rowNumber: idx + 2,
            month: monthVal,
            week_number: weekNum,
            exam_name: examName,
            exam_date: examDate || undefined,
            max_score: Number.isFinite(maxScore) && maxScore > 0 ? maxScore : 50,
            is_no_exam: isNoExam,
            group_name: groupName === 'بدون مجموعة' || groupName === '-' ? '' : groupName,
            center_name: centerName === 'بدون سنتر' || centerName === '-' ? '' : centerName,
            student_code: parsedCode && parsedCode > 0 ? parsedCode : null,
            student_name: studentNameRaw === '-' ? '' : studentNameRaw,
            score: isAbsent ? null : parsedScore,
            is_absent: isAbsent,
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
          'لم يتم العثور على صفوف درجات صالحة. تأكد من وجود عمود "اسم الطالب" أو "كود الطالب" كما في ملف التصدير.',
          'error'
        );
        return;
      }

      if (!importFallbackGroupId && groups.length > 0) {
        setImportFallbackGroupId(groups[0].id);
      }

      const detectedMonths = sortMonthKeysDesc(
        parsedRows.map((r) =>
          /^\d{4}-\d{2}/.test((r.month || '').trim()) ? r.month.trim().slice(0, 7) : UNDATED_MONTH_KEY
        )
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

  // Execute bulk exam grades import/restore with live elapsed timer overlay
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
      await new Promise((resolve) => window.setTimeout(resolve, 25));

      const fallbackGroupObj = groups.find((g) => g.id === Number(importFallbackGroupId));
      const result = await bulkImportExamGrades(targetRows, {
        duplicateMode: importDuplicateMode,
        autoCreateMissingEntities: importAutoCreateEntities,
        fallbackCenterId: fallbackGroupObj?.center_id,
        fallbackGroupId: fallbackGroupObj?.id,
      });

      await loadData();
      setGradesVersion((v) => v + 1);
      sound.playEvent('exam_grade');

      const parts: string[] = [];
      if (result.insertedGradesCount > 0) parts.push(`رصد ${result.insertedGradesCount} درجة جديدة`);
      if (result.updatedGradesCount > 0) parts.push(`تحديث ${result.updatedGradesCount} درجة`);
      if (result.createdExamsCount > 0) parts.push(`إنشاء ${result.createdExamsCount} امتحان`);
      if (result.createdStudentsCount > 0) parts.push(`إضافة ${result.createdStudentsCount} طالب`);
      if (result.createdGroupsCount > 0) parts.push(`إنشاء ${result.createdGroupsCount} مجموعة`);
      if (result.skippedCount > 0) parts.push(`تخطي ${result.skippedCount}`);

      const summarySuffix = parts.length > 0 ? ` (${parts.join(' · ')})` : '';
      showExportNotice(`تم استيراد واستعادة درجات الامتحانات من الملف بنجاح!${summarySuffix}`);
    } catch (err: any) {
      showExportNotice('حدث خطأ أثناء استيراد الدرجات: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      window.clearInterval(timerId);
      setImportTimerModal(null);
    }
  };

  // Open Bulk / Month-Scoped Grades Delete Modal
  const handleOpenBulkDeleteModal = async () => {
    setBulkDeleteModalOpen(true);
    setBulkDeleteScope('all');
    setBulkDeleteSelectedMonths([]);
    setBulkDeleteIncludeExams(true);
    setBulkDeleteLoadingPreview(true);
    try {
      const summary = await getExamGradesDeletePreviewSummary();
      setBulkDeleteSummary(summary);
      if (selectedMonth && summary.months.some((m) => m.month === selectedMonth)) {
        setBulkDeleteSelectedMonths([selectedMonth]);
      }
    } catch (err: any) {
      showExportNotice('تعذر تحميل إحصائيات الدرجات: ' + (err?.message || ''), 'error');
    } finally {
      setBulkDeleteLoadingPreview(false);
    }
  };

  const handleToggleBulkDeleteMonth = (ym: string) => {
    setBulkDeleteSelectedMonths((prev) =>
      prev.includes(ym) ? prev.filter((item) => item !== ym) : [...prev, ym]
    );
  };

  const handleConfirmBulkDeleteGrades = async () => {
    if (!bulkDeleteSummary) return;
    if (bulkDeleteSummary.totalExamsCount === 0 && bulkDeleteSummary.totalGradesCount === 0) return;
    if (bulkDeleteScope === 'months' && bulkDeleteSelectedMonths.length === 0) {
      showExportNotice('يرجى تحديد شهر واحد على الأقل للحذف.', 'error');
      return;
    }

    setIsBulkDeleting(true);
    try {
      const res = await deleteExamGradesBulk({
        scope: bulkDeleteScope,
        months: bulkDeleteScope === 'months' ? bulkDeleteSelectedMonths : undefined,
        alsoDeleteExams: bulkDeleteIncludeExams,
      });
      sound.playDeleteSound();
      setBulkDeleteModalOpen(false);
      setSelectedExamId('');
      setActiveExam(null);
      setGradingList([]);
      await loadData('');
      setGradesVersion((v) => v + 1);

      const actionLabel = bulkDeleteIncludeExams ? 'والامتحانات المرتبطة ' : '';
      if (bulkDeleteScope === 'all') {
        showExportNotice(
          `تم حذف جميع الدرجات ${actionLabel}لكل المجموعات نهائياً (${res.deletedGradesCount} درجة${
            res.deletedExamsCount > 0 ? ` · ${res.deletedExamsCount} امتحان` : ''
          }).`
        );
      } else {
        const monthsLabel = bulkDeleteSelectedMonths.map(formatAcademicMonthLabel).join('، ');
        showExportNotice(
          `تم حذف درجات الشهور المحددة (${monthsLabel}) ${actionLabel}بنجاح (${res.deletedGradesCount} درجة${
            res.deletedExamsCount > 0 ? ` · ${res.deletedExamsCount} امتحان` : ''
          }).`
        );
      }
    } catch (err: any) {
      showExportNotice('تعذر حذف الدرجات: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            الامتحانات ورصد الدرجات الأسبوعية
          </h1>
        </div>

        <div className="flex flex-col items-stretch sm:items-end gap-2">
          {/* Top Row: Export PDF, Export Excel, Import/Restore Excel */}
          <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => handleOpenGradesExportModal('pdf')}
              disabled={exportingType !== null}
              title="تصدير درجات المجموعات والامتحانات (الكل أو شهور محددة) في ملف PDF"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-200 border border-rose-200 dark:border-rose-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'pdf' ? 'جاري التصدير...' : 'تصدير PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenGradesExportModal('excel')}
              disabled={exportingType !== null}
              title="تصدير درجات المجموعات والامتحانات (الكل أو شهور محددة) في ملف Excel"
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
              onClick={handleOpenGradesImportPrompt}
              disabled={Boolean(importTimerModal)}
              title="تحميل ملف Excel من الجهاز الشخصي (كل البيانات أو شهور معينة) لاستعادة وتسجيل درجات كل المجموعات تلقائياً"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 dark:text-teal-200 border border-teal-200 dark:border-teal-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>تحميل Excel</span>
            </button>
          </div>

          {/* Bottom Row: Grade Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenFullScoreModal}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-sm active:scale-95 transition"
            >
              <Award className="w-4 h-4" />
              <span>الدرجة النهائية</span>
            </button>

            <button
              type="button"
              onClick={handleOpenCongratsModal}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm active:scale-95 transition"
            >
              <Send className="w-4 h-4" />
              <span>تهنئة المتفوقين</span>
            </button>

            <button
              type="button"
              onClick={handleOpenBulkDeleteModal}
              title="حذف جميع الدرجات لكل المجموعات أو حذف درجات شهور معينة"
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:hover:bg-rose-900/70 dark:text-rose-300 border border-rose-200 dark:border-rose-800/80 font-bold text-xs shadow-xs active:scale-95 transition whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>حذف درجات كل المجموعات</span>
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

      {/* Month & Group Filter Strip */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              المركز التعليمي (السنتر):
            </label>
            <ModernSelect
              value={selectedCenterId ? String(selectedCenterId) : ''}
              onChange={(val) => {
                const nextCenterId = val ? Number(val) : '';
                setSelectedCenterId(nextCenterId);
                if (nextCenterId && selectedGroupId) {
                  const gObj = groups.find((g) => g.id === Number(selectedGroupId));
                  if (gObj && gObj.center_id !== nextCenterId) {
                    setSelectedGroupId('');
                  }
                }
              }}
              title="اختر السنتر"
              placeholder={centers.length === 0 ? 'لا توجد سناتر مسجلة' : 'جميع السناتر'}
              triggerClassName="bg-white dark:bg-slate-800"
              options={
                centers.length === 1
                  ? centers.map((c) => ({ value: String(c.id), label: c.name }))
                  : [
                      { value: '', label: 'جميع السناتر' },
                      ...centers.map((c) => ({ value: String(c.id), label: c.name })),
                    ]
              }
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              اختر الشهر من القائمة:
            </label>
            <ModernSelect
              value={selectedMonth}
              onChange={(val) => setSelectedMonth(val)}
              title="اختر الشهر"
              layout="grid"
              triggerClassName="bg-white dark:bg-slate-800"
              options={[
                { value: '', label: 'جميع الشهور (كل الأرشيف)' },
                ...academicMonths.map((m) => ({
                  value: m.value,
                  label: m.label,
                  group: `سنة ${m.year}`,
                })),
                ...(selectedMonth && !academicMonths.some((m) => m.value === selectedMonth)
                  ? [
                      {
                        value: selectedMonth,
                        label: formatAcademicMonthLabel(selectedMonth),
                      },
                    ]
                  : []),
              ]}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              تصفية بالمجموعة:
            </label>
            <ModernSelect
              value={selectedGroupId ? String(selectedGroupId) : ''}
              onChange={(val) => setSelectedGroupId(val ? Number(val) : '')}
              title="اختر المجموعة"
              triggerClassName="bg-white dark:bg-slate-800"
              options={[
                { value: '', label: 'جميع المجموعات' },
                ...groups
                  .filter((g) => !selectedCenterId || g.center_id === Number(selectedCenterId))
                  .map((g) => ({
                    value: String(g.id),
                    label: `${g.name} - ${g.grade}`,
                    sublabel: g.center_name,
                  })),
              ]}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              امتحانات الشهر المسجلة:
            </label>
            <ModernSelect
              value={selectedExamId ? String(selectedExamId) : ''}
              onChange={(val) => val && handleSelectExam(Number(val))}
              title="اختر الامتحان"
              placeholder="لا توجد امتحانات مسجلة لهذا الشهر"
              triggerClassName="border-teal-300 dark:border-teal-700 bg-teal-50/50 dark:bg-slate-800 text-teal-900 dark:text-teal-200"
              options={
                exams.length === 0
                  ? []
                  : exams.map((ex) => ({
                      value: String(ex.id),
                      label: `${ex.exam_name} (الأسبوع ${ex.week_number})`,
                      sublabel: ex.group_name,
                    }))
              }
            />
          </div>
        </div>

        {/* Weekly Exams Selector & Quick Edit Menu Bar */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="text-[11px] font-bold text-slate-500 mb-2 flex items-center justify-between gap-2">
            <span>الامتحانات المسجلة أسبوعياً لشهر ({selectedMonth ? (academicMonths.find(m => m.value === selectedMonth)?.label || selectedMonth) : 'جميع الشهور'}):</span>
            <span className="text-teal-700 dark:text-teal-400">اضغط على أي أسبوع لفتح التعديل مباشرة</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[1, 2, 3, 4, 5].map((w) => {
              const weekExams = weeklyExamsMap[w] || [];
              const ex = weekExams.find((item) => item.id === activeExam?.id) || weekExams[0];
              const isSelected = activeExam?.id === ex?.id && !!ex;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    if (ex) {
                      handleOpenEditExam(ex);
                    } else {
                      handleOpenCreateExam(w);
                    }
                  }}
                  className={`p-2.5 rounded-xl text-right transition border active:scale-[0.98] ${
                    isSelected
                      ? 'bg-teal-700 text-white border-teal-800 shadow-md ring-2 ring-teal-400/40'
                      : ex
                      ? 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      : 'bg-white dark:bg-slate-900 border-dashed border-slate-300 dark:border-slate-700 text-slate-400 hover:border-teal-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-black">الأسبوع {w}</span>
                    {weekExams.length > 1 ? (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                        isSelected ? 'bg-teal-800 text-teal-100' : 'bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-300'
                      }`}>
                        {weekExams.length} امتحانات
                      </span>
                    ) : ex ? (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                        isSelected ? 'bg-teal-800 text-teal-100' : 'bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-300'
                      }`}>
                        {ex.is_no_exam ? 'راحة' : `${ex.max_score} د`}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11px] truncate mt-1 font-medium">
                    {ex ? ex.exam_name : '+ اضغط للإنشاء'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {exams.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-12 text-center text-xs text-slate-500">
          لا توجد امتحانات مسجلة لشهر ({selectedMonth ? (academicMonths.find(m => m.value === selectedMonth)?.label || selectedMonth) : 'جميع الشهور'}). اضغط على أحد الأسابيع أعلاه (+ اضغط للإنشاء) للبدء.
        </div>
      ) : activeExam ? (
        <div className="space-y-4">
          {/* Active Exam Banner */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 text-xs font-extrabold rounded-lg bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                  الأسبوع {activeExam.week_number}
                </span>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {activeExam.exam_name}
                </h2>
                {activeExam.is_no_exam === 1 && (
                  <span className="px-2 py-0.5 text-xs font-bold bg-amber-50 text-amber-800 rounded">
                    أسبوع راحة (بدون امتحان)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                المجموعة: <strong className="text-slate-800 dark:text-slate-200">{activeExam.group_name}</strong> · السنتر: {activeExam.center_name} · النهاية العظمى: {activeExam.max_score} درجة · تاريخ الامتحان: {activeExam.exam_date}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Regular PDF with names */}
              <button
                type="button"
                onClick={() => handlePrintExamSheet(false)}
                disabled={printingSheetMode !== null}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 dark:bg-slate-800 dark:text-slate-200 transition active:scale-95"
                title="فتح ملفات الجهاز لاختيار مكان الحفظ وتصدير كشف كامل بالاسم والدرجات"
              >
                <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                <span>
                  {printingSheetMode === 'names' ? 'جاري التجهيز والحفظ...' : 'كشف بالأسماء'}
                </span>
              </button>

              {/* Codes only export button */}
              <button
                type="button"
                onClick={() => handlePrintExamSheet(true)}
                disabled={printingSheetMode !== null}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold rounded-xl bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition active:scale-95"
                title="فتح ملفات الجهاز لاختيار مكان الحفظ وتصدير كشف الدرجات بالكود فقط"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {printingSheetMode === 'codes'
                    ? 'جاري التجهيز والحفظ...'
                    : 'تصدير بالكود فقط (لوحة الشرف)'}
                </span>
              </button>

              {/* Send codes-only exported file to WhatsApp group */}
              <button
                type="button"
                onClick={handleSendCodesOnlyToWhatsAppGroup}
                disabled={preparingCodesGroupShare}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white shadow-sm transition active:scale-95"
                title="تجهيز الملف المصدّر بالكود وإرساله مباشرة لجروب الواتساب"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>
                  {preparingCodesGroupShare
                    ? 'جاري تجهيز الملف...'
                    : 'إرسال الملف بالكود لجروب واتساب'}
                </span>
              </button>

              {/* Pick a file from personal device and send to WhatsApp group */}
              <input
                ref={deviceGroupFileInputRef}
                type="file"
                accept=".pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.doc,.docx,.txt,*/*"
                className="hidden"
                onChange={handleDeviceFileForGroupSelected}
              />
              <button
                type="button"
                onClick={() => deviceGroupFileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-200 dark:border-sky-800 transition active:scale-95"
                title="تحديد ملف من جهازك الشخصي وإرساله إلى جروب واتساب"
              >
                <FileUp className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>إرسال ملف من الجهاز لجروب واتساب</span>
              </button>

              <button
                type="button"
                onClick={handleSaveAllGrades}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-teal-700 hover:bg-teal-800 text-white shadow-sm transition active:scale-95"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                <span>حفظ جميع الدرجات</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenEditExam(activeExam)}
                className="p-2 text-slate-500 hover:text-teal-700 rounded-xl hover:bg-teal-50 dark:hover:bg-teal-950/40 transition"
                title="تعديل بيانات الامتحان"
              >
                <Edit3 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => handleDeleteExam()}
                className="p-2 text-slate-400 hover:text-red-600 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                title="حذف الامتحان"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {sheetExportNotice && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                sheetExportNotice.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {sheetExportNotice.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                ) : (
                  <CheckCircle className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                )}
                <span className="leading-relaxed">{sheetExportNotice.text}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {sheetExportNotice.file &&
                  typeof navigator !== 'undefined' &&
                  typeof navigator.share === 'function' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const f = sheetExportNotice.file;
                        if (!f) return;
                        try {
                          if (
                            typeof navigator.canShare !== 'function' ||
                            navigator.canShare({ files: [f] })
                          ) {
                            await navigator.share({ files: [f], title: f.name });
                          }
                        } catch {
                          // user cancelled share
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] transition"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>حفظ / مشاركة في ملفات الجهاز</span>
                    </button>
                  )}

                {sheetExportNotice.blockedByIframe && typeof window !== 'undefined' && (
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
                  onClick={() => setSheetExportNotice(null)}
                  className="p-1 rounded-lg opacity-70 hover:opacity-100"
                  aria-label="إغلاق التنبيه"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {saveSuccess && (
            <div className="p-3 text-xs font-bold text-emerald-800 bg-emerald-100 rounded-xl flex items-center gap-2">
              <Check className="w-4 h-4" />
              <span>تم حفظ جميع درجات الطلاب بنجاح في قاعدة البيانات المحلية.</span>
            </div>
          )}

          {/* Uncompleted Exam Students Alert Banner */}
          {activeExam.is_no_exam !== 1 && (() => {
            const uncompleted = gradingList.filter((item) => {
              const input = scoresInput[item.student.id];
              return input?.isAbsent || !input?.score || input.score.trim() === '';
            });

            if (uncompleted.length === 0) return null;

            const monthLabel = academicMonths.find((m) => m.value === activeExam.month)?.label || activeExam.month;

            return (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-right">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-extrabold text-amber-900 dark:text-amber-200">
                      تنبيه: يوجد ({uncompleted.length}) طالب لم يؤدوا / لم يكملوا امتحان (الأسبوع {activeExam.week_number}) لشهر ({monthLabel}) بمجموعة ({activeExam.group_name})!
                    </h4>
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                      يمكنك إرسال إشعار فوري لأولياء أمورهم عبر الواتساب لإرسال الطالب لإكمال امتحان الأسبوع المحدد.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleStartBulkUncompletedNotice}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-md transition active:scale-95 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>إرسال تنبيه بالواتساب للجميع ({uncompleted.length})</span>
                </button>
              </div>
            );
          })()}

          {/* Grading Sheet Table */}
          {activeExam.is_no_exam === 1 ? (
            <div className="bg-amber-50 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-800/60 p-8 text-center text-xs text-amber-900 dark:text-amber-200">
              تم تحديد هذا الأسبوع كـ "لا يوجد امتحان هذا الأسبوع". سيظهر في تقارير الطلاب الشهرية بدون احتساب درجة صفر.
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
              <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs font-bold text-slate-500">
                <div className="flex flex-wrap items-center gap-2">
                  <span>تصفية:</span>
                  <button
                    type="button"
                    onClick={() => setExamFilterTab('all')}
                    className={`px-3 py-1 rounded-xl font-bold transition ${
                      examFilterTab === 'all'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    الكل ({gradingList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setExamFilterTab('completed')}
                    className={`px-3 py-1 rounded-xl font-bold transition ${
                      examFilterTab === 'completed'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    }`}
                  >
                    أدوا الامتحان ({gradingList.filter((it) => {
                      const inp = scoresInput[it.student.id];
                      return !inp?.isAbsent && inp?.score && inp.score.trim() !== '';
                    }).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setExamFilterTab('uncompleted')}
                    className={`px-3 py-1 rounded-xl font-bold transition ${
                      examFilterTab === 'uncompleted'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                    }`}
                  >
                    ⚠️ غائب / لم يمتحن ({gradingList.filter((it) => {
                      const inp = scoresInput[it.student.id];
                      return inp?.isAbsent || !inp?.score || inp.score.trim() === '';
                    }).length})
                  </button>
                  <button
                    type="button"
                    onClick={handleStartBulkCompletedGrades}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition active:scale-95"
                    title="إرسال درجات الامتحان للطلاب الذين أدوا الامتحان عبر الواتساب"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>إرسال الدرجة ({gradingList.filter((it) => {
                      const inp = scoresInput[it.student.id];
                      return !inp?.isAbsent && inp?.score && inp.score.trim() !== '';
                    }).length})</span>
                  </button>
                </div>

                {/* Instant student search input to find and grade students quickly */}
                <div className="flex items-center gap-3">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 absolute right-3 top-2.5 text-slate-400 pointer-events-none" />
                    <input
                      inputMode="search"
                      autoComplete="off"
                      autoCorrect="on"
                      autoCapitalize="none"
                      spellCheck={true}
                      type="text"
                      value={studentSearchQuery}
                      onChange={(e) => setStudentSearchQuery(e.target.value)}
                      placeholder="ابحث بالاسم أو كود الطالب..."
                      className="w-full pr-9 pl-8 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white placeholder:font-normal focus:ring-2 focus:ring-teal-500 outline-hidden"
                    />
                    {studentSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setStudentSearchQuery('')}
                        className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <span className="hidden sm:inline text-slate-400">النهاية العظمى: {activeExam.max_score} د</span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="p-3 w-12 text-center">الكود</th>
                      <th className="p-3">اسم الطالب</th>
                      <th className="p-3 w-36 text-center">الدرجة (من {activeExam.max_score})</th>
                      <th className="p-3 w-24 text-center">النسبة</th>
                      <th className="p-3 w-24 text-center">الغياب</th>
                      <th className="p-3 min-w-[180px]">ملاحظات المدرس</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {gradingList
                      .filter((item) => {
                        const input = scoresInput[item.student.id] || { score: '', isAbsent: true, notes: '' };
                        const isDone = !input.isAbsent && input.score.trim() !== '';
                        if (examFilterTab === 'completed' && !isDone) return false;
                        if (examFilterTab === 'uncompleted' && isDone) return false;
                        if (!studentSearchQuery.trim()) return true;
                        const q = studentSearchQuery.toLowerCase().trim();
                        return (
                          item.student.full_name.toLowerCase().includes(q) ||
                          String(item.student.student_code).includes(q) ||
                          (item.student.parent_whatsapp && item.student.parent_whatsapp.includes(q)) ||
                          (item.student.student_phone && item.student.student_phone.includes(q))
                        );
                      })
                      .map((item) => {
                        const st = item.student;
                        const input = scoresInput[st.id] || { score: '', isAbsent: true, notes: '' };
                        const numScore = parseFloat(input.score);
                        const hasValidScore = !isNaN(numScore) && !input.isAbsent;
                        const pct = hasValidScore ? Math.round((numScore / activeExam.max_score) * 100) : 0;
                        const isUncompleted = input.isAbsent || !input.score || input.score.trim() === '';

                        return (
                          <tr key={st.id} className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/50 ${
                            isUncompleted ? 'bg-amber-50/20 dark:bg-amber-950/10' : ''
                          }`}>
                            <td className="p-3 text-center font-extrabold text-teal-800 dark:text-teal-300">
                              #{st.student_code}
                            </td>
                            <td className="p-3 font-bold text-slate-900 dark:text-white">
                              <div>{st.full_name}</div>
                              <div className="text-[11px] text-slate-400 font-normal">{st.parent_whatsapp}</div>
                            </td>
                            <td className="p-3 text-center">
                              <NumericInput
                                step="0.5"
                                min="0"
                                max={activeExam.max_score}
                                disabled={input.isAbsent}
                                value={input.score}
                                onValueChange={(val) => handleScoreChange(st.id, val)}
                                placeholder={`0 - ${activeExam.max_score}`}
                                className="w-24 text-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs font-extrabold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 disabled:opacity-40"
                              />
                            </td>
                            <td className="p-3 text-center">
                              {input.isAbsent ? (
                                <span className="text-red-600 font-bold text-[11px]">غائب</span>
                              ) : hasValidScore ? (
                                <span
                                  className={`font-bold ${
                                    pct >= 85
                                      ? 'text-emerald-600'
                                      : pct >= 65
                                      ? 'text-amber-600'
                                      : 'text-red-600'
                                  }`}
                                >
                                  {pct}%
                                </span>
                              ) : (
                                <span className="text-amber-600 font-semibold text-[11px]">لم يمتحن</span>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleToggleAbsent(st.id)}
                                className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition ${
                                  input.isAbsent
                                    ? 'bg-red-600 text-white'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {input.isAbsent ? 'غائب' : 'حاضر'}
                              </button>
                            </td>
                            <td className="p-3">
                              <button
                                type="button"
                                onClick={() => handleOpenNotePicker(st)}
                                className={`w-full min-w-[165px] rounded-xl border px-3 py-1.5 text-xs flex items-center justify-between gap-2 transition text-right ${
                                  input.notes
                                    ? 'border-teal-500/70 dark:border-teal-500/60 bg-teal-50/40 dark:bg-teal-950/30 font-bold text-slate-900 dark:text-white'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium text-slate-400 hover:border-teal-400 dark:hover:border-teal-600'
                                }`}
                              >
                                <span className="truncate">{input.notes || 'اختر ملاحظة'}</span>
                                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Modal: Create or Edit Weekly Exam */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 my-8 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {editingExamId !== null ? 'تعديل بيانات الامتحان الأسبوعي' : 'إنشاء وتحديد موعد امتحان أسبوعي'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsCreateOpen(false);
                  setEditingExamId(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateExamSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  المركز التعليمي (السنتر) *
                </label>
                <ModernSelect
                  value={formCenterId ? String(formCenterId) : ''}
                  onChange={(val) => {
                    const cId = val ? Number(val) : '';
                    setFormCenterId(cId);
                    if (cId) {
                      const match = groups.filter((g) => g.center_id === cId);
                      setFormGroupId(match.length > 0 ? match[0].id : '');
                    } else {
                      setFormGroupId('');
                    }
                  }}
                  title="اختر السنتر"
                  placeholder="-- اختر السنتر --"
                  triggerClassName="bg-white dark:bg-slate-800"
                  options={
                    centers.length === 1
                      ? centers.map((c) => ({ value: String(c.id), label: c.name }))
                      : [
                          { value: '', label: '-- اختر السنتر --' },
                          ...centers.map((c) => ({ value: String(c.id), label: c.name })),
                        ]
                  }
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  المجموعة الدراسية *
                </label>
                <ModernSelect
                  value={formGroupId ? String(formGroupId) : ''}
                  onChange={(val) => setFormGroupId(val ? Number(val) : '')}
                  title="اختر المجموعة الدراسية"
                  placeholder="-- اختر المجموعة --"
                  triggerClassName="bg-white dark:bg-slate-800"
                  options={[
                    { value: '', label: '-- اختر المجموعة --' },
                    ...groups
                      .filter((g) => !formCenterId || g.center_id === formCenterId)
                      .map((g) => ({
                        value: String(g.id),
                        label: `${g.name} - ${g.grade}`,
                        sublabel: g.center_name,
                      })),
                  ]}
                />
              </div>

              {/* No Exam checkbox */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    لا يوجد امتحان هذا الأسبوع
                  </span>
                  <p className="text-[11px] text-slate-500">
                    تحديد هذا الأسبوع كأسبوع شرح بدون اختبار
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={formIsNoExam}
                  onChange={(e) => setFormIsNoExam(e.target.checked)}
                  className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500"
                />
              </div>

              {!formIsNoExam && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      اسم الامتحان:
                    </label>
                    <input
                      inputMode="text"
                      autoComplete="on"
                      autoCorrect="on"
                      autoCapitalize="sentences"
                      spellCheck={true}
                      type="text"
                      required
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      placeholder="مثال: امتحان التفاضل الأسبوعي (1)"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      النهاية العظمى للدرجة:
                    </label>
                    <NumericInput
                      min="1"
                      required
                      value={formMaxScore}
                      onValueChange={(val) => setFormMaxScore(val === '' ? '' : Number(val))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold"
                    />
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اختر الشهر من القائمة:
                  </label>
                  <ModernSelect
                    value={formMonth}
                    onChange={(val) => setFormMonth(val)}
                    title="اختر الشهر"
                    layout="grid"
                    triggerClassName="bg-white dark:bg-slate-800"
                    options={[
                      ...academicMonths.map((m) => ({
                        value: m.value,
                        label: m.label,
                        group: `سنة ${m.year}`,
                      })),
                      ...(!academicMonths.some((m) => m.value === formMonth)
                        ? [{ value: formMonth, label: formatAcademicMonthLabel(formMonth) }]
                        : []),
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رقم الأسبوع:
                  </label>
                  <ModernSelect
                    value={String(formWeek)}
                    onChange={(val) => setFormWeek(Number(val))}
                    title="اختر الأسبوع"
                    triggerClassName="bg-white dark:bg-slate-800"
                    options={[1, 2, 3, 4, 5].map((w) => ({
                      value: String(w),
                      label: `الأسبوع ${w}`,
                    }))}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  تاريخ الامتحان:
                </label>
                <input
                  type="date"
                  required
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold"
                />
              </div>

              <div className="flex items-center gap-2 pt-3">
                <button
                  type="submit"
                  disabled={isSavingExam}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm transition active:scale-95 disabled:opacity-50"
                >
                  {isSavingExam
                    ? 'جاري الحفظ...'
                    : editingExamId !== null
                    ? 'حفظ التعديلات'
                    : 'حفظ وتأكيد الامتحان'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateOpen(false);
                    setEditingExamId(null);
                  }}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-medium"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Dispatcher Modal for Uncompleted Exams with selected timer */}
      {isBulkNoticeOpen && activeExam && (
        <WhatsAppBulkDispatcherModal
          isOpen={isBulkNoticeOpen}
          onClose={() => setIsBulkNoticeOpen(false)}
          title={`إرسال تنبيه عدم أداء (امتحان الأسبوع ${activeExam.week_number}) لشهر (${academicMonths.find(m => m.value === activeExam.month)?.label || activeExam.month})`}
          subtitle={`المجموعة: ${activeExam.group_name} · الإجمالي: ${bulkNoticeQueue.length} طالب`}
          messageType="bulk"
          items={bulkNoticeQueue}
          availableGroups={groups.map((g) => ({ id: g.id, name: g.name }))}
          onItemsUpdate={(updated) => setBulkNoticeQueue(updated)}
        />
      )}

      {/* Bulk Dispatcher Modal for Completed Exam Grades */}
      {isBulkGradesOpen && activeExam && (
        <WhatsAppBulkDispatcherModal
          isOpen={isBulkGradesOpen}
          onClose={() => setIsBulkGradesOpen(false)}
          title={`إرسال درجات (${activeExam.exam_name}) - الأسبوع ${activeExam.week_number}`}
          subtitle={`المجموعة: ${activeExam.group_name} · الشهر: ${formatAcademicMonthLabel(
            activeExam.month
          )} · الإجمالي: ${bulkGradesQueue.length} طالب`}
          messageType="bulk"
          items={bulkGradesQueue}
          availableGroups={groups.map((g) => ({ id: g.id, name: g.name }))}
          onItemsUpdate={(updated) => setBulkGradesQueue(updated)}
        />
      )}

      {/* Modal: Send High-Score Congratulations (Center, Group, Month, Week Filters + Score) */}
      {isCongratsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden text-right">
            {/* Modal Header */}
            <div className="shrink-0 flex items-center justify-between gap-3 p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/30">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
                  <Send className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                    إرسال تهنئة للطلبة الحاصلين على درجة عالية
                  </h3>
                  <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                    حدد السنتر والمجموعة والشهر والأسبوع واكتب الدرجة لإظهار الطلبة وإرسال التهنئة
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsCongratsModalOpen(false)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Unified Scrollable Body (Filters + Score Input + Matching Students) */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
              {/* Filters + Score Input */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
                {/* 4 Student Selection Filter Lists */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    السنتر:
                  </label>
                  <ModernSelect
                    value={congratsCenterId ? String(congratsCenterId) : ''}
                    onChange={(valStr) => {
                      const val = valStr ? Number(valStr) : '';
                      setCongratsCenterId(val);
                      if (val && congratsGroupId) {
                        const grp = groups.find((g) => g.id === Number(congratsGroupId));
                        if (grp && grp.center_id !== val) {
                          setCongratsGroupId('');
                        }
                      }
                    }}
                    title="اختر السنتر"
                    triggerClassName="bg-white dark:bg-slate-900"
                    options={[
                      { value: '', label: 'كل السناتر' },
                      ...centers.map((c) => ({ value: String(c.id), label: c.name })),
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المجموعة:
                  </label>
                  <ModernSelect
                    value={congratsGroupId ? String(congratsGroupId) : ''}
                    onChange={(valStr) =>
                      setCongratsGroupId(valStr ? Number(valStr) : '')
                    }
                    title="اختر المجموعة"
                    triggerClassName="bg-white dark:bg-slate-900"
                    options={[
                      { value: '', label: 'كل المجموعات' },
                      ...groups
                        .filter((g) => !congratsCenterId || g.center_id === Number(congratsCenterId))
                        .map((g) => ({
                          value: String(g.id),
                          label: `${g.name} - ${g.grade}`,
                          sublabel: g.center_name,
                        })),
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    الشهر:
                  </label>
                  <ModernSelect
                    value={congratsMonth}
                    onChange={(val) => setCongratsMonth(val)}
                    title="اختر الشهر"
                    layout="grid"
                    triggerClassName="bg-white dark:bg-slate-900"
                    options={[
                      { value: 'all', label: 'كل الشهور' },
                      ...academicMonths.map((m) => ({
                        value: m.value,
                        label: m.label,
                        group: `سنة ${m.year}`,
                      })),
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    الأسبوع:
                  </label>
                  <ModernSelect
                    value={congratsWeek}
                    onChange={(val) => setCongratsWeek(val)}
                    title="اختر الأسبوع"
                    triggerClassName="bg-white dark:bg-slate-900"
                    options={[
                      { value: 'all', label: 'كل الأسابيع' },
                      ...[1, 2, 3, 4, 5].map((w) => ({
                        value: String(w),
                        label: `الأسبوع ${w}`,
                      })),
                    ]}
                  />
                </div>
              </div>

              {/* Score Input Row */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1">
                <label className="text-xs font-extrabold text-slate-900 dark:text-white shrink-0">
                  إرسال تهنئة للطلبة الحاصلين على:
                </label>
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[150px] max-w-[220px]">
                    <NumericInput
                      min="0"
                      step="0.5"
                      value={congratsScoreInput}
                      onValueChange={(val) => setCongratsScoreInput(val)}
                      placeholder="اكتب الدرجة (مثال 45)..."
                      className="w-full rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-extrabold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    {congratsScoreInput && (
                      <button
                        type="button"
                        onClick={() => setCongratsScoreInput('')}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        title="مسح الدرجة"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <ModernSelect
                    value={congratsMatchMode}
                    onChange={(val) => setCongratsMatchMode(val as 'gte' | 'eq')}
                    title="نوع مطابقة الدرجة"
                    className="min-w-[115px]"
                    triggerClassName="bg-white dark:bg-slate-900"
                    options={[
                      { value: 'gte', label: 'فأكثر (≥)' },
                      { value: 'eq', label: 'بالضبط (=)' },
                    ]}
                  />
                </div>
              </div>
              </div>

              {/* Matching Students */}
              <div className="space-y-3">
              {congratsScoreInput.trim() === '' ? (
                <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 text-xs font-bold text-slate-500 dark:text-slate-400">
                  اكتب الدرجة المطلوبة بالأعلى لإظهار الطلبة الحاصلين عليها وإرسال التهنئة.
                </div>
              ) : loadingCongrats ? (
                <div className="py-10 text-center text-xs font-bold text-slate-500">
                  جاري البحث عن الطلبة...
                </div>
              ) : congratsRows.length === 0 ? (
                <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 text-xs font-bold text-slate-500 dark:text-slate-400">
                  لا يوجد طلبة حاصلون على ({congratsScoreInput}{' '}
                  {congratsMatchMode === 'gte' ? 'فأكثر' : 'بالضبط'}) وفقاً للتحديد الحالي.
                </div>
              ) : (
                <>
                  {/* WhatsApp Send Button ABOVE the list */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                      الطلبة الحاصلون على الدرجة ({congratsRows.length}):
                    </span>
                    <button
                      type="button"
                      onClick={handleOpenCongratsWhatsApp}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-md active:scale-95 transition"
                    >
                      <Send className="w-4 h-4 shrink-0" />
                      <span>إرسال التهنئة واتس ({congratsRows.length})</span>
                    </button>
                  </div>

                  {/* Matching Students List */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                    {congratsRows.map((row) => {
                      const pct =
                        row.max_score > 0 ? Math.round((row.score / row.max_score) * 100) : 100;
                      const hasPhone = Boolean(
                        row.parent_whatsapp && row.parent_whatsapp.trim() !== ''
                      );
                      return (
                        <div
                          key={`${row.exam_id}-${row.student_id}`}
                          className="p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/15 transition text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-extrabold text-teal-800 dark:text-teal-300">
                                #{row.student_code}
                              </span>
                              <span className="font-extrabold text-slate-900 dark:text-white">
                                {row.student_name}
                              </span>
                              <span className="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-extrabold text-[11px]">
                                {row.score} / {row.max_score} ({pct}%)
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {row.center_name} · {row.group_name} · {row.exam_name} (الأسبوع{' '}
                              {row.week_number}) · {formatAcademicMonthLabel(row.month)}
                            </div>
                          </div>

                          <div className="shrink-0 text-left">
                            {hasPhone ? (
                              <span
                                className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300"
                                dir="ltr"
                              >
                                {row.parent_whatsapp}
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-red-600 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 rounded">
                                بدون واتساب
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="shrink-0 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setIsCongratsModalOpen(false)}
                className="px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Dispatcher Modal for High-Score Congratulations (Manual & Auto) */}
      {isCongratsBulkOpen && congratsBulkQueue.length > 0 && (
        <WhatsAppBulkDispatcherModal
          isOpen={isCongratsBulkOpen}
          onClose={() => setIsCongratsBulkOpen(false)}
          title={`إرسال تهنئة للطلبة الحاصلين على (${congratsScoreInput}${
            congratsMatchMode === 'gte' ? ' فأكثر' : ''
          })`}
          subtitle={`${
            congratsCenterId
              ? centers.find((c) => c.id === Number(congratsCenterId))?.name || 'السنتر'
              : 'كل السناتر'
          } · ${
            congratsGroupId
              ? groups.find((g) => g.id === Number(congratsGroupId))?.name || 'المجموعة'
              : 'كل المجموعات'
          } · ${
            congratsMonth === 'all' ? 'كل الشهور' : formatAcademicMonthLabel(congratsMonth)
          } · ${
            congratsWeek === 'all' ? 'كل الأسابيع' : `الأسبوع ${congratsWeek}`
          } · الإجمالي: ${congratsBulkQueue.length} رسالة`}
          messageType="bulk"
          items={congratsBulkQueue}
          availableGroups={groups.map((g) => ({ id: g.id, name: g.name }))}
          onItemsUpdate={(updated) => setCongratsBulkQueue(updated)}
        />
      )}

      {/* Modal: Students Who Achieved Full Score */}
      {isFullScoreModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden text-right">
            {/* Modal Header */}
            <div className="shrink-0 flex items-center justify-between gap-3 p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/30">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
                  <Award className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                    الطلبة الحاصلة على الدرجة النهائية
                  </h3>
                  <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    قائمة الطلبة المقفلة للدرجة النهائية في الامتحانات المسجلة
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsFullScoreModalOpen(false)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filters Bar */}
            <div className="shrink-0 p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  تحديد المجموعة:
                </label>
                <ModernSelect
                  value={fullScoreGroupId ? String(fullScoreGroupId) : ''}
                  onChange={(val) => setFullScoreGroupId(val ? Number(val) : '')}
                  title="اختر المجموعة"
                  triggerClassName="bg-white dark:bg-slate-900"
                  options={[
                    { value: '', label: 'كل المجاميع' },
                    ...groups.map((g) => ({
                      value: String(g.id),
                      label: `${g.name} - ${g.grade}`,
                      sublabel: g.center_name,
                    })),
                  ]}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اختر الشهر:
                </label>
                <ModernSelect
                  value={fullScoreMonth}
                  onChange={(val) => setFullScoreMonth(val)}
                  title="اختر الشهر"
                  layout="grid"
                  triggerClassName="bg-white dark:bg-slate-900"
                  options={[
                    { value: 'all', label: 'كل الشهور' },
                    ...academicMonths.map((m) => ({
                      value: m.value,
                      label: m.label,
                      group: `سنة ${m.year}`,
                    })),
                  ]}
                />
              </div>
            </div>

            {/* Results Table */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4">
              {loadingFullScores ? (
                <div className="py-12 text-center text-xs font-bold text-slate-500">
                  جاري تحميل بيانات الطلبة الحاصلة على الدرجة النهائية...
                </div>
              ) : fullScoreRows.length === 0 ? (
                <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 text-xs font-bold text-slate-500 dark:text-slate-400">
                  لا يوجد طلبة حاصلون على الدرجة النهائية وفقاً للاختيار الحالي.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full min-w-[560px] text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-extrabold border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="p-3 w-16 text-center">الكود</th>
                        <th className="p-3">اسم الطالب</th>
                        <th className="p-3">المجموعة</th>
                        <th className="p-3">الامتحان</th>
                        <th className="p-3 w-24 text-center">الدرجة</th>
                        <th className="p-3 w-36 text-center">الشهر</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {fullScoreRows.map((row) => {
                        const monthLabel = formatAcademicMonthLabel(row.month);
                        return (
                          <tr
                            key={`${row.exam_id}-${row.student_id}`}
                            className="hover:bg-amber-50/40 dark:hover:bg-amber-950/15 transition"
                          >
                            <td className="p-3 text-center font-mono font-extrabold text-teal-800 dark:text-teal-300">
                              #{row.student_code}
                            </td>
                            <td className="p-3 font-bold text-slate-900 dark:text-white">
                              {row.student_name}
                            </td>
                            <td className="p-3 text-slate-600 dark:text-slate-300 font-semibold">
                              {row.group_name}
                            </td>
                            <td className="p-3 text-slate-700 dark:text-slate-200">
                              <span className="font-bold">{row.exam_name}</span>
                              <span className="text-[11px] text-slate-500 mr-1">
                                (الأسبوع {row.week_number})
                              </span>
                            </td>
                            <td className="p-3 text-center">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-extrabold">
                                {row.score} / {row.max_score}
                              </span>
                            </td>
                            <td className="p-3 text-center font-bold text-slate-700 dark:text-slate-200">
                              {monthLabel}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-amber-50/90 dark:bg-amber-950/40 border-t-2 border-amber-300 dark:border-amber-800">
                      <tr>
                        <td
                          colSpan={5}
                          className="p-3 text-left sm:text-right font-extrabold text-amber-900 dark:text-amber-200"
                        >
                          {fullScoreMonth === 'all'
                            ? 'عدد الطلبة الحاصلة على الدرجة النهائية:'
                            : `عدد الطلبة الحاصلة على الدرجة النهائية لشهر (${formatAcademicMonthLabel(
                                fullScoreMonth
                              )}):`}
                        </td>
                        <td className="p-3 text-center align-top">
                          <div className="inline-flex flex-col items-center gap-1">
                            <span className="px-3 py-1 rounded-xl bg-amber-500 text-white font-extrabold text-xs shadow-xs">
                              {fullScoreSummary.uniqueStudentCount} طالب
                            </span>
                            {fullScoreSummary.totalRecordsCount >
                              fullScoreSummary.uniqueStudentCount && (
                              <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                ({fullScoreSummary.totalRecordsCount} درجة نهائية)
                              </span>
                            )}
                            {fullScoreMonth === 'all' &&
                              fullScoreSummary.monthlyCounts.length > 0 && (
                                <div className="mt-1 space-y-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                  {fullScoreSummary.monthlyCounts.map((mc) => (
                                    <div key={mc.month} className="whitespace-nowrap">
                                      {mc.label}: <span className="text-amber-800 dark:text-amber-300">{mc.studentCount} طالب</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                          </div>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="shrink-0 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setIsFullScoreModalOpen(false)}
                className="px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modern Teacher Note Picker Modal / Bottom Sheet */}
      {notePickerStudent && (() => {
        const activeNote = scoresInput[notePickerStudent.id]?.notes || '';
        return (
          <div
            onClick={() => setNotePickerStudent(null)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[85dvh] flex flex-col overflow-hidden text-right"
            >
              {/* Mobile sheet handle */}
              <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
              </div>

              {/* Header */}
              <div className="shrink-0 px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    ملاحظة المدرس
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {notePickerStudent.full_name}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setNotePickerStudent(null)}
                  aria-label="إغلاق"
                  className="shrink-0 w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Options & Custom Input */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-2.5">
                <div className="space-y-2">
                  {TEACHER_NOTE_PRESETS.map((preset) => {
                    const isSelected = activeNote === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleApplyStudentNote(notePickerStudent.id, preset)}
                        className={`w-full min-h-[44px] px-4 py-2.5 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 transition active:scale-[0.99] ${
                          isSelected
                            ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 text-teal-800 dark:text-teal-200 shadow-xs'
                            : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-200 hover:border-teal-400 dark:hover:border-teal-600'
                        }`}
                      >
                        <span>{preset}</span>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center border transition ${
                            isSelected
                              ? 'bg-teal-600 border-teal-600 text-white'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeNote && (
                  <button
                    type="button"
                    onClick={() => handleApplyStudentNote(notePickerStudent.id, '')}
                    className="w-full min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition"
                  >
                    مسح الملاحظة الحالية
                  </button>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleApplyStudentNote(notePickerStudent.id, customNoteDraft.trim());
                  }}
                  className="pt-3 mt-2 border-t border-slate-100 dark:border-slate-800 space-y-2"
                >
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    أو اكتب ملاحظة أخرى:
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      inputMode="text"
                      autoComplete="on"
                      autoCorrect="on"
                      autoCapitalize="sentences"
                      spellCheck={true}
                      type="text"
                      value={customNoteDraft}
                      onChange={(e) => setCustomNoteDraft(e.target.value)}
                      placeholder="اكتب ملاحظة مخصصة للطالب..."
                      className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-hidden"
                    />
                    <button
                      type="submit"
                      className="shrink-0 min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold transition active:scale-95"
                    >
                      حفظ
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: Excel Bulk Import Preview & Confirmation for Grades */}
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
                    مراجعة واستعادة درجات الامتحانات من ملف Excel
                  </h3>
                  <span className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold block truncate max-w-xs sm:max-w-md">
                    الملف: {excelImportPreview.fileName} · إجمالي السجلات المستخرجة: {excelImportPreview.rows.length} درجة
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
                    عند وجود درجة مسجلة مسبقاً للطالب في نفس الامتحان:
                  </label>
                  <ModernSelect
                    title="عند وجود درجة مسجلة مسبقاً"
                    value={importDuplicateMode}
                    onChange={(val) => setImportDuplicateMode(val as any)}
                    triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    options={[
                      {
                        value: 'update_existing',
                        label: 'تحديث الدرجات المسجلة مسبقاً وإضافة الجديد (موصى به)',
                      },
                      {
                        value: 'skip_existing',
                        label: 'تخطي الدرجات المسجلة مسبقاً وإضافة غير المسجل فقط',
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
                    إنشاء أي امتحان أو طالب أو مجموعة أو سنتر موجود بالملف وغير مسجل بالنظام تلقائياً (لاستعادة كل المجموعات)
                  </span>
                </label>
              </div>

              <ImportMonthScopeSelector
                monthItems={gradesImportMonthItems}
                scope={importMonthScope}
                onScopeChange={setImportMonthScope}
                selectedMonths={importSelectedMonths}
                onToggleMonth={(m) =>
                  setImportSelectedMonths((prev) =>
                    prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
                  )
                }
                onSelectAllMonths={() =>
                  setImportSelectedMonths(gradesImportMonthItems.map((m) => m.month))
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
                        <th className="p-2.5 text-center">الشهر</th>
                        <th className="p-2.5 text-center">الأسبوع</th>
                        <th className="p-2.5">الامتحان</th>
                        <th className="p-2.5">المجموعة</th>
                        <th className="p-2.5 text-center">الكود</th>
                        <th className="p-2.5">اسم الطالب</th>
                        <th className="p-2.5 text-center">الدرجة</th>
                        <th className="p-2.5 text-center">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredImportRows.slice(0, 150).map((row, i) => (
                        <tr key={`${row.rowNumber}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-2 text-center text-slate-400 font-mono">{i + 1}</td>
                          <td className="p-2 text-center font-mono text-slate-600 dark:text-slate-400">
                            {row.month}
                          </td>
                          <td className="p-2 text-center font-bold">الأسبوع {row.week_number}</td>
                          <td className="p-2 font-bold text-slate-800 dark:text-slate-200">
                            {row.exam_name}
                          </td>
                          <td className="p-2 text-slate-700 dark:text-slate-300">
                            {row.group_name || <span className="text-slate-400">تلقائي</span>}
                          </td>
                          <td className="p-2 text-center font-mono font-bold text-teal-700 dark:text-teal-400">
                            {row.student_code ? `#${row.student_code}` : 'تلقائي'}
                          </td>
                          <td className="p-2 font-bold text-slate-900 dark:text-white">
                            {row.student_name || `طالب #${row.student_code}`}
                          </td>
                          <td className="p-2 text-center font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {row.is_absent || row.score === null
                              ? '—'
                              : `${row.score} / ${row.max_score}`}
                          </td>
                          <td className="p-2 text-center font-bold">
                            {row.is_no_exam ? (
                              <span className="text-slate-500">لا يوجد امتحان</span>
                            ) : row.is_absent ? (
                              <span className="text-red-600">غائب</span>
                            ) : (
                              <span className="text-emerald-700 dark:text-emerald-400">حاضر</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredImportRows.length === 0 && (
                  <div className="px-3 py-6 text-center text-xs font-bold text-amber-700 dark:text-amber-300">
                    لا توجد درجات مطابقة للشهور المحددة. اختر شهراً واحداً على الأقل أعلاه.
                  </div>
                )}
                {filteredImportRows.length > 150 && (
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 text-[11px] font-bold text-slate-500 text-center border-t border-slate-200 dark:border-slate-700">
                    يتم عرض أول 150 سجل للمعاينة — سيتم تسجيل جميع الدرجات المحددة ({filteredImportRows.length} سجل) عند الضغط على استعادة ورصد.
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
                <span>استعادة ورصد ({filteredImportRows.length} سجل)</span>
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
                جاري استعادة ورصد ({importTimerModal.totalRows}) درجة امتحان في مجموعاتها وحفظها بشكل دائم...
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

      {/* Modal: Bulk / Month-Scoped Delete Exam Grades */}
      {bulkDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-rose-200 dark:border-rose-900/70 overflow-hidden text-right animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  حذف الدرجات لجميع المجموعات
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
                  جاري تحميل إحصائيات الدرجات والامتحانات...
                </div>
              ) : !bulkDeleteSummary ||
                (bulkDeleteSummary.totalExamsCount === 0 && bulkDeleteSummary.totalGradesCount === 0) ? (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200 text-center">
                  لا توجد أي امتحانات أو درجات مسجلة حالياً للحذف.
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
                            حذف جميع الدرجات
                          </span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-rose-100 dark:bg-rose-900/70 text-rose-800 dark:text-rose-200 tabular-nums">
                            {bulkDeleteSummary.totalGradesCount} درجة
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          لكل المجموعات والشهور ({bulkDeleteSummary.totalExamsCount} امتحان)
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
                          حذف درجات شهر أو عدة شهور لكل المجموعات
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* Month Multi-Select Grid */}
                  {bulkDeleteScope === 'months' && (
                    <div className="space-y-2.5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                          حدد الشهور المراد حذف درجاتها:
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
                                  {formatAcademicMonthLabel(m.month)}
                                </span>
                              </div>
                              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                {m.gradesCount} درجة ({m.examsCount} امتحان)
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Option: Delete Exam Definitions Too or Grades Only */}
                  <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkDeleteIncludeExams}
                      onChange={(e) => setBulkDeleteIncludeExams(e.target.checked)}
                      disabled={isBulkDeleting}
                      className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <div className="space-y-0.5">
                      <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                        حذف الامتحانات نفسها مع الدرجات أيضاً
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        عند إلغاء التحديد، يتم مسح درجات الطلاب فقط مع بقاء أسماء الامتحانات في النظام لإعادة الرصد لاحقاً.
                      </p>
                    </div>
                  </label>

                  {/* Summary Warning Box */}
                  {(() => {
                    const targetGrades =
                      bulkDeleteScope === 'all'
                        ? bulkDeleteSummary.totalGradesCount
                        : bulkDeleteSummary.months
                            .filter((m) => bulkDeleteSelectedMonths.includes(m.month))
                            .reduce((s, m) => s + m.gradesCount, 0);
                    const targetExams =
                      bulkDeleteScope === 'all'
                        ? bulkDeleteSummary.totalExamsCount
                        : bulkDeleteSummary.months
                            .filter((m) => bulkDeleteSelectedMonths.includes(m.month))
                            .reduce((s, m) => s + m.examsCount, 0);
                    const hasSelection =
                      bulkDeleteScope === 'all'
                        ? targetGrades > 0 || (bulkDeleteIncludeExams && targetExams > 0)
                        : bulkDeleteSelectedMonths.length > 0 &&
                          (targetGrades > 0 || (bulkDeleteIncludeExams && targetExams > 0));

                    return hasSelection ? (
                      <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-xs space-y-1.5">
                        <div className="font-extrabold text-rose-800 dark:text-rose-200 tabular-nums">
                          سيتم حذف ({targetGrades}) درجة طالب
                          {bulkDeleteIncludeExams && targetExams > 0
                            ? ` مع (${targetExams}) امتحان أسبوعي`
                            : ' (مع بقاء أسماء الامتحانات)'}
                        </div>
                        <p className="text-rose-700 dark:text-rose-300 leading-relaxed">
                          تنبيه: هذا الإجراء نهائي ولا يمكن التراجع عنه بعد الحذف من قاعدة البيانات، ولن تتأثر بيانات الطلبة أو المجموعات نفسها. يمكنك تصدير نسخة Excel قبل الحذف إذا أردت الاحتفاظ بأرشيف.
                        </p>
                      </div>
                    ) : bulkDeleteScope === 'months' && bulkDeleteSelectedMonths.length === 0 ? (
                      <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200">
                        حدد شهراً واحداً على الأقل من القائمة أعلاه للمتابعة.
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200">
                        لا توجد درجات طلاب مسجلة في النطاق المحدد. فعّل خيار «حذف الامتحانات نفسها» لحذف الامتحانات الفارغة.
                      </div>
                    );
                  })()}
                </>
              )}
            </div>

            <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900">
              {(() => {
                const targetGrades = !bulkDeleteSummary
                  ? 0
                  : bulkDeleteScope === 'all'
                  ? bulkDeleteSummary.totalGradesCount
                  : bulkDeleteSummary.months
                      .filter((m) => bulkDeleteSelectedMonths.includes(m.month))
                      .reduce((s, m) => s + m.gradesCount, 0);
                const targetExams = !bulkDeleteSummary
                  ? 0
                  : bulkDeleteScope === 'all'
                  ? bulkDeleteSummary.totalExamsCount
                  : bulkDeleteSummary.months
                      .filter((m) => bulkDeleteSelectedMonths.includes(m.month))
                      .reduce((s, m) => s + m.examsCount, 0);
                const canDelete =
                  !bulkDeleteLoadingPreview &&
                  !isBulkDeleting &&
                  (bulkDeleteScope === 'all'
                    ? targetGrades > 0 || (bulkDeleteIncludeExams && targetExams > 0)
                    : bulkDeleteSelectedMonths.length > 0 &&
                      (targetGrades > 0 || (bulkDeleteIncludeExams && targetExams > 0)));

                return (
                  <button
                    type="button"
                    onClick={handleConfirmBulkDeleteGrades}
                    disabled={!canDelete}
                    className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-extrabold text-xs shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>
                      {isBulkDeleting
                        ? 'جاري حذف الدرجات...'
                        : bulkDeleteScope === 'all'
                        ? `تأكيد حذف جميع الدرجات (${targetGrades})`
                        : `تأكيد حذف درجات الشهور المحددة (${targetGrades})`}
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
        title="تصدير درجات الامتحانات"
        totalRecordsCount={exportCandidateRows.length}
        totalSummaryText={`كل الدرجات المسجلة (${exportCandidateRows.length} سجل)`}
        monthItems={gradesExportMonthItems}
        scope={exportScope}
        onScopeChange={setExportScope}
        selectedMonths={exportSelectedMonths}
        onToggleMonth={(m) =>
          setExportSelectedMonths((prev) =>
            prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
          )
        }
        onSelectAllMonths={() => setExportSelectedMonths(gradesExportMonthItems.map((m) => m.month))}
        onClearMonths={() => setExportSelectedMonths([])}
        onConfirm={handleConfirmGradesExport}
        onClose={() => setExportModalOpen(false)}
        isExporting={exportingType !== null}
      />

      {/* Modal: Pre-Upload Import Scope Selection */}
      <ImportScopePromptModal
        isOpen={importPromptOpen}
        title="تحميل واستعادة درجات الامتحانات (Excel)"
        description="حدد نطاق الاستعادة قبل اختيار الملف حتى لا يتم تجاهل أي شهور أو تداخل الدرجات"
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
        onProceedPickFile={handleProceedGradesImportPickFile}
        onClose={() => setImportPromptOpen(false)}
      />

      {/* Modal: Send Codes-Only File or Device File to WhatsApp */}
      <WhatsAppGroupFileModal
        isOpen={groupShareModal.isOpen}
        file={groupShareModal.file}
        sourceType={groupShareModal.sourceType}
        educationalGroupName={activeExam?.group_name}
        examName={activeExam?.exam_name}
        defaultCaption={groupShareModal.defaultCaption}
        onChangeFile={(newFile) =>
          setGroupShareModal((prev) => ({
            ...prev,
            file: newFile,
          }))
        }
        onClose={() =>
          setGroupShareModal((prev) => ({
            ...prev,
            isOpen: false,
          }))
        }
      />
    </div>
  );
};
