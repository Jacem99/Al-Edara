import React, { useState, useEffect, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  CheckCircle,
  Search,
  Clock,
  MessageSquare,
  CreditCard,
  Trash2,
  Sparkles,
  Check,
  X,
  Edit2,
  AlertCircle,
  AlertTriangle,
  Send,
  Camera,
  CalendarDays,
  UserPlus,
  Layers,
  Briefcase,
  FileText,
  FileSpreadsheet,
  Upload,
  ExternalLink,
  BookOpen,
  BookMarked,
  Eye,
} from 'lucide-react';
import {
  EducationalCenter,
  EducationalGroup,
  Student,
  AttendanceRecord,
  TeacherSettings,
} from '../types';
import {
  getCenters,
  getGroups,
  getStudents,
  getAttendanceForGroupDate,
  getAttendanceRecordsByDate,
  getWeeklyCompensationsForGroupDate,
  getWeeklyProgressForStudents,
  WeeklyCompensationInfo,
  recordSingleAttendance,
  recordWeeklyMissingAbsences,
  deleteAttendanceRecord,
  getSessionOrdinalLabel,
  getWeekDateRange,
  prepareWhatsAppMessage,
  logWhatsAppMessage,
  formatEnglishTime,
  sanitizeToEnglishTime,
  toEnglishDigits,
  getAllAttendanceRecordsForExport,
  bulkImportAttendanceRecords,
  type ExportAttendanceRecordRow,
  type ExcelImportAttendanceRow,
} from '../services/dataService';
import { openWhatsAppDeepLinkSafe } from '../services/nativeExternalLauncher';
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
import { QuickPaymentModal } from './QuickPaymentModal';
import { CameraBarcodeScannerModal } from './common/CameraBarcodeScannerModal';
import { WhatsAppBulkDispatcherModal, DispatchQueueItem } from './common/WhatsAppBulkDispatcherModal';
import { sound } from '../services/soundService';
import {
  getTemplateOrDefault,
  normalizeAttendanceTemplate,
} from '../constants/messageTemplates';
import { canShowWordRecitation, isEnglishSubject } from '../constants/subjects';
import {
  DEFAULT_ATTENDANCE_FLAGS,
  EXCELLENCE_NOTE,
  FOCUS_COMPLETE_NOTE,
  FOCUS_LOW_NOTE,
  HOMEWORK_MENU_OPTIONS,
  PREP_NONE_NOTE,
  PREP_STUDIED_NOTE,
  TOOLS_COMPLETE_NOTE,
  TOOLS_MISSING_NOTE,
  UNPREPARED_NOTE,
  WORD_RECITATION_MENU_OPTIONS,
  composeAttendanceNotes,
  formatAttendanceDetailsForWhatsApp,
  formatAttendanceNotesLinesForWhatsApp,
  getHomeworkLabel,
  parseAttendanceFlagState,
  type HomeworkStatus,
  type WordRecitationStatus,
} from '../constants/attendanceNotes';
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

const HOMEWORK_LABELS: Record<string, string> = {
  completed: 'تم إنجازه بالكامل',
  partial: 'أداء جزئي',
  not_completed: 'لم يؤدي واجبه',
  none: 'لم يكن هناك واجب',
};

function parseAttendanceStatus(raw: string): 'present' | 'absent' {
  const clean = raw.trim().toLowerCase();
  if (!clean) return 'present';
  if (clean === 'absent' || clean.includes('غائب') || clean.includes('غياب')) return 'absent';
  return 'present';
}

function parseHomeworkStatus(
  raw: string,
  statusFallback: 'present' | 'absent'
): 'completed' | 'not_completed' | 'partial' | 'none' {
  const clean = raw.trim().toLowerCase();
  if (!clean || clean === '-' || clean === '—') {
    return statusFallback === 'absent' ? 'not_completed' : 'completed';
  }
  if (clean === 'partial' || clean.includes('جزئ')) return 'partial';
  if (clean === 'not_completed' || clean.includes('لم يقم') || clean.includes('ناقص') || clean.includes('لا')) {
    return 'not_completed';
  }
  if (clean === 'none' || clean.includes('لا يوجد') || clean.includes('بدون')) return 'none';
  return 'completed';
}

function getAttendanceMonthKey(lessonDate?: string | null): string {
  const clean = (lessonDate || '').trim();
  if (/^\d{4}-\d{2}/.test(clean)) return clean.slice(0, 7);
  return UNDATED_MONTH_KEY;
}

interface AttendanceViewProps {
  teacher: TeacherSettings;
  initialGroupId?: number;
}

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  teacher,
  initialGroupId,
}) => {
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [groups, setGroups] = useState<EducationalGroup[]>([]);
  const [allActiveStudents, setAllActiveStudents] = useState<Student[]>([]);
  const [selectedCenterId, setSelectedCenterId] = useState<number | ''>('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | ''>(initialGroupId || '');
  const [lessonDate, setLessonDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );

  const [studentsWithRecords, setStudentsWithRecords] = useState<
    { student: Student; record: AttendanceRecord | null; isMakeupFromOtherGroup: boolean }[]
  >([]);
  const [counts, setCounts] = useState({ totalPresent: 0, totalAbsent: 0, totalUnmarked: 0 });
  const [groupRequiredSessions, setGroupRequiredSessions] = useState<number>(2);
  const [loading, setLoading] = useState(false);

  // Filters & Fast code entry
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchSuggestions, setShowSearchSuggestions] = useState(false);
  const [codeScanInput, setCodeScanInput] = useState('');
  const [scanMessage, setScanMessage] = useState<string | null>(null);

  // In-app toast & confirm modal (no window.alert/confirm in iframe)
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    confirmTone?: 'danger' | 'primary';
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' | 'warning' = 'success') => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Quick edit note/homework modal or state
  const [editingItem, setEditingItem] = useState<{
    student: Student;
    record: AttendanceRecord | null;
  } | null>(null);
  const [customTime, setCustomTime] = useState('');
  const [homeworkStatus, setHomeworkStatus] = useState<'completed' | 'not_completed' | 'partial' | 'none'>('completed');
  const [teacherNotes, setTeacherNotes] = useState('');

  // Session-level toggles (تحضير / واجب / تسميع) keyed by `${activeGroupId}|${lessonDate}`
  const [sessionControlsMap, setSessionControlsMap] = useState<
    Record<string, { prep: boolean; homework: boolean; recitation: boolean }>
  >({});

  // Homework selection menu modal (تم إنجازه بالكامل / أداء جزئي / لم يؤدي واجبه)
  const [homeworkModalItem, setHomeworkModalItem] = useState<{
    student: Student;
    record: AttendanceRecord | null;
  } | null>(null);

  // Word recitation (تسميع الكلمات) selection menu modal
  const [recitationModalItem, setRecitationModalItem] = useState<{
    student: Student;
    record: AttendanceRecord | null;
  } | null>(null);

  // Quick Payment Modal
  const [paymentStudent, setPaymentStudent] = useState<Student | null>(null);

  // Bulk WhatsApp Dispatch Modal
  const [bulkDispatchModal, setBulkDispatchModal] = useState<{
    targetType: 'present' | 'absent';
    items: DispatchQueueItem[];
    allGroupsItems: DispatchQueueItem[];
  } | null>(null);

  // Camera Barcode & QR Scanner Modal
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState(false);

  // Weekly Absence Compensation & Session Slots
  const [weeklyCompensations, setWeeklyCompensations] = useState<Record<number, WeeklyCompensationInfo>>({});
  const [showIncompleteWeekList, setShowIncompleteWeekList] = useState(false);
  const [filterTab, setFilterTab] = useState<
    'all' | 'present' | 'absent' | 'incomplete_week' | 'completed_week' | 'uncompensated' | 'unmarked'
  >('all');

  // Export & Excel Bulk Import States
  const [exportingType, setExportingType] = useState<'pdf' | 'excel' | null>(null);
  const [exportNotice, setExportNotice] = useState<{
    type: 'success' | 'error';
    text: string;
    blockedByIframe?: boolean;
  } | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModalFormat, setExportModalFormat] = useState<'pdf' | 'excel'>('pdf');
  const [exportCandidateRows, setExportCandidateRows] = useState<ExportAttendanceRecordRow[]>([]);
  const [exportScope, setExportScope] = useState<'all' | 'months'>('all');
  const [exportSelectedMonths, setExportSelectedMonths] = useState<string[]>([]);

  const excelImportInputRef = useRef<HTMLInputElement | null>(null);
  const [importPromptOpen, setImportPromptOpen] = useState(false);
  const [importPromptScope, setImportPromptScope] = useState<'all' | 'months'>('all');
  const [importPromptSelectedMonths, setImportPromptSelectedMonths] = useState<string[]>([]);
  const [importPromptSelectAfterLoad, setImportPromptSelectAfterLoad] = useState(false);
  const pendingImportConfigRef = useRef<{
    scope: 'all' | 'months';
    selectedMonths: string[];
    selectAfterLoad: boolean;
  }>({ scope: 'all', selectedMonths: [], selectAfterLoad: false });
  const [excelImportPreview, setExcelImportPreview] = useState<{
    fileName: string;
    rows: ExcelImportAttendanceRow[];
  } | null>(null);
  const [importMonthScope, setImportMonthScope] = useState<'all' | 'months'>('all');
  const [importSelectedMonths, setImportSelectedMonths] = useState<string[]>([]);
  const [importDuplicateMode, setImportDuplicateMode] = useState<
    'update_existing' | 'skip_existing'
  >('update_existing');
  const [importAutoCreateEntities, setImportAutoCreateEntities] = useState(true);
  const [importFallbackGroupId, setImportFallbackGroupId] = useState<number | ''>('');
  const [importTimerModal, setImportTimerModal] = useState<{
    totalRows: number;
    elapsedMs: number;
  } | null>(null);

  const showExportNotice = (
    text: string,
    type: 'success' | 'error' = 'success',
    blockedByIframe = false
  ) => {
    setExportNotice({ text, type, blockedByIframe });
    if (!blockedByIframe) {
      window.setTimeout(() => {
        setExportNotice((prev) => (prev?.text === text ? null : prev));
      }, 5500);
    }
  };

  // Load centers & groups & all active students
  useEffect(() => {
    (async () => {
      const [cList, gList, sList] = await Promise.all([
        getCenters(),
        getGroups(),
        getStudents({ is_archived: 0 }),
      ]);
      setCenters(cList);
      setGroups(gList);
      setAllActiveStudents(sList);

      if (initialGroupId) {
        setSelectedGroupId(initialGroupId);
        const match = gList.find((g) => g.id === initialGroupId);
        if (match) setSelectedCenterId(match.center_id);
      } else {
        if (cList.length === 1) {
          setSelectedCenterId(cList[0].id);
        } else {
          setSelectedCenterId('');
        }
        if (gList.length > 0) {
          setSelectedGroupId(gList[0].id);
        }
      }
    })();
  }, [initialGroupId]);

  const activeGroupId = Number(selectedGroupId);
  const activeGroupObj = groups.find((g) => g.id === activeGroupId);
  const activeCenterId = Number(activeGroupObj?.center_id || selectedCenterId || 1);
  const weekRange = getWeekDateRange(lessonDate);
  const isGroupEnglish = isEnglishSubject(activeGroupObj?.subject);
  const sessionKey = `${activeGroupId || 0}|${lessonDate}`;
  const sessionControls = sessionControlsMap[sessionKey] || {
    prep: false,
    homework: false,
    recitation: false,
  };
  const toggleSessionControl = async (key: 'prep' | 'homework' | 'recitation') => {
    const isCurrentlyOn = sessionControlsMap[sessionKey]?.[key] ?? false;
    if (key === 'homework' && isCurrentlyOn) {
      setHomeworkModalItem(null);
    }
    setSessionControlsMap((prev) => {
      const current = prev[sessionKey] || { prep: false, homework: false, recitation: false };
      return {
        ...prev,
        [sessionKey]: {
          ...current,
          [key]: !current[key],
        },
      };
    });

    // When turning OFF تحضير or واجب, reset all present students in this session to default values
    if (isCurrentlyOn && (key === 'prep' || key === 'homework') && activeGroupId) {
      const presentItems = studentsWithRecords.filter(
        (item) => item.record && item.record.status === 'present'
      );
      if (presentItems.length > 0) {
        const updates = presentItems.map((item) => {
          const { student, record } = item;
          const currentRec = record!;
          const includeRecitation = canShowWordRecitation(
            activeGroupObj?.subject,
            student.group_subject
          );
          const currentState = parseAttendanceFlagState(currentRec.teacher_notes);
          const nextHw: HomeworkStatus =
            key === 'homework' ? 'none' : currentRec.homework_status || 'none';
          const nextState = {
            ...currentState,
            prepStatus: key === 'prep' ? ('none' as const) : currentState.prepStatus,
            unprepared: key === 'prep' ? false : currentState.unprepared,
            homeworkStatus: nextHw,
          };
          const nextNotes = composeAttendanceNotes(nextState, {
            includeRecitation,
            homeworkStatus: nextHw,
            alwaysIncludeRecitationDefault: true,
          });
          return {
            student,
            record: currentRec,
            nextHw,
            nextNotes,
          };
        });

        // Optimistically update local list immediately
        const updateByStudentId = new Map(updates.map((u) => [u.student.id, u]));
        setStudentsWithRecords((prev) =>
          prev.map((item) => {
            const u = updateByStudentId.get(item.student.id);
            if (!u || !item.record) return item;
            return {
              ...item,
              record: {
                ...item.record,
                homework_status: u.nextHw,
                teacher_notes: u.nextNotes,
              },
            };
          })
        );

        try {
          for (const u of updates) {
            await recordSingleAttendance({
              student_id: u.student.id,
              group_id: activeGroupId,
              center_id: activeCenterId,
              lesson_date: lessonDate,
              status: u.record.status,
              attendance_time: u.record.attendance_time,
              homework_status: u.nextHw,
              teacher_notes: u.nextNotes,
              session_number: u.record.session_number ?? null,
            });
          }
          await loadAttendance(true);
        } catch (err) {
          console.error('Error resetting attendance flags:', err);
          showToast('تعذر تحديث بعض سجلات الطلاب بالقيمة الافتراضية', 'error');
        }
      }
    }
  };

  // Load attendance data (supports silent refresh so cards do not flash/disappear during check-in)
  const loadAttendance = async (silent = false) => {
    if (!selectedGroupId) return;
    try {
      if (!silent) setLoading(true);
      const [res, comps, allStudents] = await Promise.all([
        getAttendanceForGroupDate(Number(selectedGroupId), lessonDate),
        getWeeklyCompensationsForGroupDate(Number(selectedGroupId), lessonDate),
        getStudents({ is_archived: 0 }),
      ]);
      setStudentsWithRecords(res.students);
      setCounts({
        totalPresent: res.totalPresent,
        totalAbsent: res.totalAbsent,
        totalUnmarked: res.totalUnmarked,
      });
      setGroupRequiredSessions(res.groupRequiredSessions);
      setWeeklyCompensations((prev) => ({ ...prev, ...comps }));
      setAllActiveStudents(allStudents);
    } catch (err) {
      console.error('Error loading attendance:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadAttendance(false);
  }, [selectedGroupId, lessonDate]);

  const normalizeSearch = (val: string) =>
    val
      .toLowerCase()
      .trim()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[\u064B-\u065F\u0670]/g, '');

  const doesStudentMatchQuery = (st: Student, rawQuery: string) => {
    const qNorm = normalizeSearch(rawQuery);
    const qDigits = toEnglishDigits(qNorm).replace(/^#/, '');
    if (!qNorm) return false;
    return (
      normalizeSearch(st.full_name).includes(qNorm) ||
      String(st.student_code).includes(qDigits) ||
      (st.parent_whatsapp && toEnglishDigits(st.parent_whatsapp).includes(qDigits)) ||
      (st.student_phone && toEnglishDigits(st.student_phone).includes(qDigits))
    );
  };

  // Fetch weekly quota info on-the-fly for any searched/suggested students from other groups
  useEffect(() => {
    const combinedQuery = searchQuery.trim() || codeScanInput.trim();
    if (!combinedQuery || allActiveStudents.length === 0 || !activeGroupId) return;

    const displayedIds = new Set(studentsWithRecords.map((item) => item.student.id));
    const missingIds = allActiveStudents
      .filter(
        (st) =>
          !displayedIds.has(st.id) &&
          !weeklyCompensations[st.id] &&
          doesStudentMatchQuery(st, combinedQuery)
      )
      .slice(0, 12)
      .map((st) => st.id);

    if (missingIds.length === 0) return;

    let cancelled = false;
    getWeeklyProgressForStudents(missingIds, lessonDate, activeGroupId).then((extraMap) => {
      if (!cancelled && Object.keys(extraMap).length > 0) {
        setWeeklyCompensations((prev) => ({ ...prev, ...extraMap }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [searchQuery, codeScanInput, allActiveStudents, studentsWithRecords, lessonDate, activeGroupId]);

  // Handle Mark Present / Absent inside the CURRENTLY SELECTED group/center (supports cross-group makeup!)
  const handleMark = async (
    student: Student,
    status: 'present' | 'absent',
    timeOverride?: string,
    hwOverride?: 'completed' | 'not_completed' | 'partial' | 'none',
    notesOverride?: string,
    sessionNumOverride?: number | null
  ) => {
    if (!activeGroupId) return;
    const isCrossGroup = student.group_id !== activeGroupId;
    const weekInfo = weeklyCompensations[student.id];

    const existingRec = studentsWithRecords.find((s) => s.student.id === student.id)?.record;
    let resolvedNotes = notesOverride;
    let resolvedSessionNumber = sessionNumOverride ?? null;

    let resolvedHomeworkStatus: HomeworkStatus =
      hwOverride ||
      (status === 'absent'
        ? 'not_completed'
        : existingRec?.status === 'present' && existingRec.homework_status
        ? existingRec.homework_status
        : sessionControls.homework
        ? 'completed'
        : 'none');

    if (status === 'present') {
      const includeRecitation = canShowWordRecitation(activeGroupObj?.subject, student.group_subject);
      const defaultPrepStatus = sessionControls.prep ? 'studied' : 'none';
      const defaultRecitationStatus: WordRecitationStatus =
        includeRecitation && sessionControls.recitation ? 'completed' : 'none';
      const buildDefaultNotes = () =>
        composeAttendanceNotes(
          {
            ...DEFAULT_ATTENDANCE_FLAGS,
            prepStatus: defaultPrepStatus,
            unprepared: false,
            homeworkStatus: resolvedHomeworkStatus,
            recitation: defaultRecitationStatus,
            customSegments: isCrossGroup
              ? [`حضور تعويض من مجموعة: ${student.group_name || 'أخرى'}`]
              : [],
          },
          {
            includeRecitation,
            homeworkStatus: resolvedHomeworkStatus,
            alwaysIncludeRecitationDefault: true,
          }
        );

      if (resolvedNotes === undefined) {
        if (existingRec?.status === 'present' && existingRec.teacher_notes?.trim()) {
          resolvedNotes = existingRec.teacher_notes;
        } else {
          resolvedNotes = buildDefaultNotes();
        }
      } else if (!resolvedNotes.trim()) {
        resolvedNotes = buildDefaultNotes();
      }
    }

    if (status === 'absent') {
      if (!resolvedSessionNumber && weekInfo && weekInfo.missingSessionNumbers.length > 0) {
        resolvedSessionNumber = weekInfo.missingSessionNumbers[0];
      }
      if (!resolvedNotes && resolvedSessionNumber) {
        resolvedNotes = `غياب ${getSessionOrdinalLabel(resolvedSessionNumber)}`;
      }
    }

    try {
      await recordSingleAttendance({
        student_id: student.id,
        group_id: activeGroupId,
        center_id: activeCenterId,
        lesson_date: lessonDate,
        status,
        attendance_time: timeOverride,
        homework_status: resolvedHomeworkStatus,
        teacher_notes: resolvedNotes,
        session_number: resolvedSessionNumber,
      });
      sound.playEvent(status === 'absent' ? 'absence' : 'attendance');
      const [freshProgress] = await Promise.all([
        getWeeklyProgressForStudents([student.id], lessonDate, activeGroupId),
        loadAttendance(true),
      ]);
      const updatedInfo = freshProgress[student.id];
      if (updatedInfo) {
        setWeeklyCompensations((prev) => ({ ...prev, [student.id]: updatedInfo }));
      }
      if (status === 'present' && updatedInfo) {
        const remMsg = updatedInfo.isWeekCompleted
          ? 'مكتمل حصص الأسبوع ✓ (متبقي: 0)'
          : `متبقي عليه: ${updatedInfo.remainingSessions} من ${updatedInfo.requiredSessions} حصص`;
        showToast(
          isCrossGroup
            ? `تم تحضير "${student.full_name}" كتعويض في (${activeGroupObj?.name || 'المجموعة الحالية'}) · ${remMsg}`
            : `تم تحضير "${student.full_name}" · حضر (${updatedInfo.attendedCount} من ${updatedInfo.requiredSessions}) · ${remMsg}`,
          'success'
        );
      }
    } catch (e: any) {
      showToast('خطأ في تسجيل الحضور: ' + e.message, 'error');
    }
  };

  // Toggle note-only attendance behavior buttons (الأدوات / التركيز / التميز / التحضير) without sending WhatsApp
  const handleToggleAttendanceFlag = async (
    item: { student: Student; record: AttendanceRecord | null },
    flag: 'missingTools' | 'lowFocus' | 'excellence' | 'unprepared'
  ) => {
    const { student, record } = item;
    const isCrossGroup = student.group_id !== activeGroupId;
    const includeRecitation = canShowWordRecitation(activeGroupObj?.subject, student.group_subject);
    const currentState = parseAttendanceFlagState(record?.teacher_notes);
    if (!record?.teacher_notes && isCrossGroup) {
      currentState.customSegments = [`حضور تعويض من مجموعة: ${student.group_name || 'أخرى'}`];
    }

    const effectiveHw: HomeworkStatus =
      record?.homework_status || (sessionControls.homework ? 'completed' : 'none');

    let nextState = { ...currentState, homeworkStatus: effectiveHw };
    let nextToastMsg = '';

    if (flag === 'unprepared') {
      const currentlyUnprepared =
        currentState.prepStatus === 'unprepared' || currentState.unprepared;
      const nextPrep = currentlyUnprepared
        ? sessionControls.prep
          ? 'studied'
          : 'none'
        : 'unprepared';
      nextState = {
        ...nextState,
        prepStatus: nextPrep,
        unprepared: nextPrep === 'unprepared',
      };
      nextToastMsg =
        nextPrep === 'unprepared'
          ? `التحضير: ${UNPREPARED_NOTE}`
          : nextPrep === 'studied'
          ? `التحضير: ${PREP_STUDIED_NOTE}`
          : `التحضير: ${PREP_NONE_NOTE}`;
    } else {
      const nextValue = !currentState[flag];
      nextState = { ...nextState, [flag]: nextValue };
      const toastMessageMap: Record<'missingTools' | 'lowFocus' | 'excellence', string> = {
        missingTools: nextValue
          ? `تم تسجيل: ${TOOLS_MISSING_NOTE}`
          : `تم تسجيل: ${TOOLS_COMPLETE_NOTE}`,
        lowFocus: nextValue
          ? `تم تسجيل: ${FOCUS_LOW_NOTE}`
          : `تم تسجيل: ${FOCUS_COMPLETE_NOTE}`,
        excellence: nextValue
          ? `تم تسجيل: ${EXCELLENCE_NOTE}`
          : `تمت إزالة ملاحظة التميز للطالب "${student.full_name}"`,
      };
      nextToastMsg = toastMessageMap[flag];
    }

    const nextNotes = composeAttendanceNotes(nextState, {
      includeRecitation,
      homeworkStatus: effectiveHw,
      alwaysIncludeRecitationDefault: true,
    });

    await handleMark(
      student,
      record?.status || 'present',
      record?.attendance_time,
      effectiveHw,
      nextNotes,
      record?.session_number ?? null
    );
    showToast(nextToastMsg, 'success');
  };

  // Record homework status from student homework picker modal (no WhatsApp sent directly)
  const handleSelectHomeworkStatus = async (
    item: { student: Student; record: AttendanceRecord | null },
    hwStatus: Exclude<HomeworkStatus, 'none'>,
    choiceLabel: string
  ) => {
    const { student, record } = item;
    const isCrossGroup = student.group_id !== activeGroupId;
    const includeRecitation = canShowWordRecitation(activeGroupObj?.subject, student.group_subject);
    const currentState = parseAttendanceFlagState(record?.teacher_notes);
    if (!record?.teacher_notes && isCrossGroup) {
      currentState.customSegments = [`حضور تعويض من مجموعة: ${student.group_name || 'أخرى'}`];
    }
    if (!record?.teacher_notes && sessionControls.prep) {
      currentState.prepStatus = 'studied';
      currentState.unprepared = false;
    }
    const mergedNotes = composeAttendanceNotes(
      { ...currentState, homeworkStatus: hwStatus },
      {
        includeRecitation,
        homeworkStatus: hwStatus,
        alwaysIncludeRecitationDefault: true,
      }
    );
    setHomeworkModalItem(null);

    await handleMark(
      student,
      record?.status || 'present',
      record?.attendance_time,
      hwStatus,
      mergedNotes,
      record?.session_number ?? null
    );
    showToast(`الواجب: ${choiceLabel} — تم الحفظ للطالب "${student.full_name}"`, 'success');
  };

  // Record word recitation status inside attendance notes (no WhatsApp sent directly)
  const handleSelectWordRecitation = async (
    item: { student: Student; record: AttendanceRecord | null },
    recitationId: WordRecitationStatus,
    choiceLabel: string
  ) => {
    const { student, record } = item;
    if (!canShowWordRecitation(activeGroupObj?.subject, student.group_subject)) {
      setRecitationModalItem(null);
      return;
    }
    const isCrossGroup = student.group_id !== activeGroupId;
    const currentState = parseAttendanceFlagState(record?.teacher_notes);
    if (!record?.teacher_notes && isCrossGroup) {
      currentState.customSegments = [`حضور تعويض من مجموعة: ${student.group_name || 'أخرى'}`];
    }
    if (!record?.teacher_notes && sessionControls.prep) {
      currentState.prepStatus = 'studied';
      currentState.unprepared = false;
    }
    const effectiveHw: HomeworkStatus =
      record?.homework_status || (sessionControls.homework ? 'completed' : 'none');
    const mergedNotes = composeAttendanceNotes(
      { ...currentState, recitation: recitationId, homeworkStatus: effectiveHw },
      {
        includeRecitation: true,
        homeworkStatus: effectiveHw,
        alwaysIncludeRecitationDefault: true,
      }
    );
    setRecitationModalItem(null);

    await handleMark(
      student,
      record?.status || 'present',
      record?.attendance_time,
      effectiveHw,
      mergedNotes,
      record?.session_number ?? null
    );
    showToast(`التسميع: ${choiceLabel} — تم الحفظ للطالب "${student.full_name}"`, 'success');
  };

  // Record specific missing weekly session absence (الحصة الأولى / الثانية / الثالثة)
  const handleRecordMissingSlotAbsence = async (student: Student, slotNumber: number) => {
    if (!activeGroupId) return;
    const slotLabel = getSessionOrdinalLabel(slotNumber);
    try {
      const res = await recordWeeklyMissingAbsences({
        studentId: student.id,
        groupId: activeGroupId,
        centerId: activeCenterId,
        referenceDate: lessonDate,
        sessionNumbers: [slotNumber],
      });
      sound.playEvent('absence');
      await loadAttendance(true);
      if (res.recordedCount > 0) {
        showToast(`تم تسجيل غياب ${slotLabel} للطالب "${student.full_name}"`, 'warning');
      } else {
        showToast(`الطالب "${student.full_name}" أكمل بالفعل أيام مجموعته الأسبوعية ولا يُسجل عليه غياب.`, 'success');
      }
    } catch (e: any) {
      showToast('تعذر تسجيل غياب الحصة: ' + e.message, 'error');
    }
  };

  // Bulk close weekly absences for all incomplete students in the group
  const handleBulkRecordIncompleteAbsences = () => {
    const incompleteItems = studentsWithRecords.filter((item) => {
      const info = weeklyCompensations[item.student.id];
      return info && !info.isWeekCompleted && info.missingSessionNumbers.length > 0;
    });

    if (incompleteItems.length === 0) {
      showToast('جميع الطلاب أكملوا عدد حصص مجموعتهم الأسبوعية أو تم تسجيل غيابهم بالفعل!', 'success');
      return;
    }

    const totalMissingSlots = incompleteItems.reduce(
      (sum, item) => sum + (weeklyCompensations[item.student.id]?.missingSessionNumbers.length || 0),
      0
    );

    setConfirmDialog({
      title: 'تسجيل غياب غير المكتملين هذا الأسبوع',
      message: `سيتم تسجيل غياب تلقائي للطلاب الذين لم يكملوا عدد حصصهم الأسبوعية (${incompleteItems.length} طالب · إجمالي ${totalMissingSlots} حصة متبقية مثل الحصة الأولى أو الثانية أو الثالثة)، مع استثناء أي طالب حضر وعوّض حصصه في مجموعات أخرى. هل تريد المتابعة؟`,
      confirmLabel: 'تسجيل غياب المتبقي',
      confirmTone: 'danger',
      onConfirm: async () => {
        setConfirmDialog(null);
        let totalRecorded = 0;
        for (const item of incompleteItems) {
          const res = await recordWeeklyMissingAbsences({
            studentId: item.student.id,
            groupId: activeGroupId,
            centerId: activeCenterId,
            referenceDate: lessonDate,
          });
          totalRecorded += res.recordedCount;
        }
        sound.playEvent('absence');
        await loadAttendance(true);
        showToast(`تم تسجيل غياب (${totalRecorded}) حصة متبقية لغير المكتملين هذا الأسبوع.`, 'warning');
      },
    });
  };

  // Remove attendance record (in currently selected group & date)
  const handleDeleteRecord = (student: Student) => {
    setConfirmDialog({
      title: 'تصفير سجل الحصة',
      message: `هل أنت متأكد من إلغاء وتصفير سجل الطالب "${student.full_name}" في حصة (${lessonDate})؟`,
      confirmLabel: 'نعم، تصفير السجل',
      confirmTone: 'danger',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          await deleteAttendanceRecord(student.id, activeGroupId, lessonDate);
          sound.playDeleteSound();
          await loadAttendance(true);
          showToast(`تم تصفير سجل الطالب "${student.full_name}" وإعادة احتساب حصصه المطلوبة.`, 'success');
        } catch (e: any) {
          showToast('خطأ في حذف السجل: ' + e.message, 'error');
        }
      },
    });
  };

  // Fast search/submission across ALL active students by code, name, or parent phone
  const handleCodeScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawQuery = codeScanInput.trim();
    if (!rawQuery) return;

    const cleanDigits = toEnglishDigits(rawQuery).replace(/^#/, '').trim();
    const codeNum = /^\d+$/.test(cleanDigits) ? parseInt(cleanDigits, 10) : NaN;

    const pool = allActiveStudents.length > 0
      ? allActiveStudents
      : studentsWithRecords.map((item) => item.student);

    let match: Student | undefined = !isNaN(codeNum)
      ? pool.find((st) => st.student_code === codeNum)
      : undefined;

    if (!match) {
      const matches = pool.filter((st) => doesStudentMatchQuery(st, rawQuery));
      if (matches.length === 1) {
        match = matches[0];
      } else if (matches.length > 1) {
        setScanMessage(`يوجد ${matches.length} طلاب مطابقين — اختر الطالب المطلوب من الاقتراحات بالأسفل`);
        setTimeout(() => setScanMessage(null), 4000);
        return;
      }
    }

    if (match) {
      const isOtherGroup = match.group_id !== activeGroupId;
      await handleMark(match, 'present');
      const progress = await getWeeklyProgressForStudents([match.id], lessonDate, activeGroupId);
      const info = progress[match.id];
      const quotaSummary = info
        ? info.isWeekCompleted
          ? ` — الحصص: ${info.attendedCount}/${info.requiredSessions} (مكتمل الأسبوع ✓)`
          : ` — الحصص: ${info.attendedCount}/${info.requiredSessions} (المتبقي المطلوب: ${info.remainingSessions})`
        : '';
      setScanMessage(
        isOtherGroup
          ? `تم تحضير الطالب: ${match.full_name} كتعويض (مجموعته: ${match.group_name || 'أخرى'})${quotaSummary}`
          : `تم تحضير الطالب: ${match.full_name} بنجاح${quotaSummary}`
      );
      setCodeScanInput('');
      setTimeout(() => setScanMessage(null), 5000);
    } else {
      sound.playEvent('barcode_error');
      setScanMessage(`الطالب "${rawQuery}" غير موجود في أي مجموعة نشطة!`);
      setTimeout(() => setScanMessage(null), 4000);
    }
  };

  // Mark all unmarked students as present or absent in bulk (skipping week-completed students when marking absent!)
  const handleBulkMark = (status: 'present' | 'absent') => {
    let unmarked = studentsWithRecords.filter((item) => !item.record);

    if (status === 'absent') {
      const eligible = unmarked.filter((item) => {
        const info = weeklyCompensations[item.student.id];
        return !info || !info.isWeekCompleted;
      });
      const skippedCompletedCount = unmarked.length - eligible.length;
      if (eligible.length === 0) {
        showToast(
          skippedCompletedCount > 0
            ? `جميع الطلاب غير المسجلين اليوم (${skippedCompletedCount}) أكملوا بالفعل عدد أيام مجموعتهم في حصص أخرى هذا الأسبوع!`
            : 'جميع الطلاب مسجلين بالفعل!',
          'success'
        );
        return;
      }

      setConfirmDialog({
        title: 'تغييب الباقين غير المكتملين',
        message:
          skippedCompletedCount > 0
            ? `سيتم تسجيل غياب (${eligible.length}) طالب لم يكملوا حصصهم الأسبوعية (مع استثناء ${skippedCompletedCount} طالب أكملوا أيامهم في مجموعات أخرى). هل تريد المتابعة؟`
            : `هل تريد تسجيل (${eligible.length}) طالب كـ [غائب] برقم الحصة الناقصة دفعة واحدة؟`,
        confirmLabel: 'تأكيد تسجيل الغياب',
        confirmTone: 'danger',
        onConfirm: async () => {
          setConfirmDialog(null);
          for (const item of eligible) {
            const info = weeklyCompensations[item.student.id];
            const nextSlotNum = info?.missingSessionNumbers?.[0] ?? null;
            await recordSingleAttendance({
              student_id: item.student.id,
              group_id: activeGroupId,
              center_id: activeCenterId,
              lesson_date: lessonDate,
              status: 'absent',
              homework_status: 'not_completed',
              session_number: nextSlotNum,
              teacher_notes: nextSlotNum ? `غياب ${getSessionOrdinalLabel(nextSlotNum)}` : undefined,
            });
          }
          sound.playEvent('absence');
          await loadAttendance(true);
          showToast(`تم تسجيل غياب (${eligible.length}) طالب بنجاح.`, 'warning');
        },
      });
      return;
    }

    if (unmarked.length === 0) {
      showToast('جميع الطلاب مسجلين بالفعل!', 'success');
      return;
    }

    setConfirmDialog({
      title: 'تحضير الباقين دفعة واحدة',
      message: `هل تريد تسجيل (${unmarked.length}) طالب كـ [حاضر] في هذه الحصة؟`,
      confirmLabel: 'تأكيد التحضير',
      confirmTone: 'primary',
      onConfirm: async () => {
        setConfirmDialog(null);
        for (const item of unmarked) {
          const includeRecitation = canShowWordRecitation(
            activeGroupObj?.subject,
            item.student.group_subject
          );
          const defaultHw: HomeworkStatus = sessionControls.homework ? 'completed' : 'none';
          await recordSingleAttendance({
            student_id: item.student.id,
            group_id: activeGroupId,
            center_id: activeCenterId,
            lesson_date: lessonDate,
            status: 'present',
            homework_status: defaultHw,
            teacher_notes: composeAttendanceNotes(
              {
                ...DEFAULT_ATTENDANCE_FLAGS,
                prepStatus: sessionControls.prep ? 'studied' : 'none',
                homeworkStatus: defaultHw,
                recitation:
                  includeRecitation && sessionControls.recitation ? 'completed' : 'none',
              },
              {
                includeRecitation,
                homeworkStatus: defaultHw,
                alwaysIncludeRecitationDefault: true,
              }
            ),
          });
        }
        sound.playEvent('attendance');
        await loadAttendance(true);
        showToast(`تم تحضير (${unmarked.length}) طالب بنجاح.`, 'success');
      },
    });
  };

  // Open WhatsApp for single student attendance or absence notification
  const handleSendWhatsAppNotification = async (item: {
    student: Student;
    record: AttendanceRecord | null;
  }) => {
    const { student, record } = item;
    const isPresent = record?.status === 'present';
    const currentGroup = activeGroupObj || groups.find((g) => g.id === student.group_id);
    const currentCenter = centers.find((c) => c.id === activeCenterId) || centers.find((c) => c.id === student.center_id);

    const template = isPresent
      ? getTemplateOrDefault(teacher, 'whatsapp_attendance_template')
      : getTemplateOrDefault(teacher, 'whatsapp_absence_template');

    const hwLabel = getHomeworkLabel(record?.homework_status);

    const teacherName = currentCenter?.teacher_name || teacher.teacher_name;
    const teacherPhone = currentCenter?.teacher_phone || teacher.phone;
    const studentSubject = currentGroup?.subject || student.group_subject || student.subject || teacher.subject_name;

    const includeRecitation = canShowWordRecitation(currentGroup?.subject, student.group_subject);
    const attendanceDetails = formatAttendanceDetailsForWhatsApp({
      homeworkLabel: hwLabel,
      notes: record?.teacher_notes,
      includeRecitation,
    });
    const sessionNote =
      record?.session_number && record.status === 'absent'
        ? `غياب ${getSessionOrdinalLabel(record.session_number)}${record.teacher_notes && !record.teacher_notes.includes('الحصة') ? ` - ${record.teacher_notes}` : ''}`
        : isPresent
        ? formatAttendanceNotesLinesForWhatsApp(record?.teacher_notes, { includeRecitation })
        : record?.teacher_notes || 'لا توجد ملاحظات إضافية';

    const msg = prepareWhatsAppMessage(template, {
      STUDENT_NAME: student.full_name,
      GROUP_NAME: currentGroup?.name || '',
      CENTER_NAME: currentCenter?.name || '',
      SUBJECT_NAME: studentSubject,
      DATE: lessonDate,
      ATTENDANCE_TIME: record?.attendance_time ? sanitizeToEnglishTime(record.attendance_time) : formatEnglishTime(new Date()),
      ATTENDANCE_DETAILS: attendanceDetails,
      HOMEWORK_STATUS: hwLabel,
      TEACHER_NOTES: sessionNote,
      TEACHER_NAME: teacherName,
      TEACHER_PHONE: teacherPhone,
    });

    openWhatsAppDeepLinkSafe(student.parent_whatsapp, msg, '_blank', {
      skipDepartmentPicker: true,
    });

    void logWhatsAppMessage({
      recipient_name: student.full_name,
      phone_number: student.parent_whatsapp,
      message_type: isPresent ? 'attendance' : 'absence',
      message_content: msg,
      status: 'opened_in_whatsapp',
    }).catch(() => {});
  };

  // SEND ALL TODAY PRESENT OR ALL TODAY ABSENT IN BULK (supports auto mode for current group + manual mode for all/selected groups)
  const handlePrepareAllAndSend = async (targetType: 'present' | 'absent') => {
    const matchingStatus = studentsWithRecords.filter(
      (item) => item.record?.status === targetType
    );
    const targetStudents = matchingStatus.filter(
      (item) => item.student.parent_whatsapp && item.student.parent_whatsapp.trim() !== ''
    );

    const template = targetType === 'present'
      ? normalizeAttendanceTemplate(teacher.whatsapp_attendance_template)
      : getTemplateOrDefault(teacher, 'whatsapp_absence_template');

    const currentGroup = activeGroupObj;
    const currentCenter = centers.find((c) => c.id === currentGroup?.center_id);

    const items: DispatchQueueItem[] = targetStudents.map((item) => {
      const { student, record } = item;
      const hwLabel = getHomeworkLabel(record?.homework_status);

      const teacherName = currentCenter?.teacher_name || teacher.teacher_name;
      const teacherPhone = currentCenter?.teacher_phone || teacher.phone;
      const studentSubject = currentGroup?.subject || student.group_subject || student.subject || teacher.subject_name;
      const includeRecitation = canShowWordRecitation(currentGroup?.subject, student.group_subject);
      const attendanceDetails = formatAttendanceDetailsForWhatsApp({
        homeworkLabel: hwLabel,
        notes: record?.teacher_notes,
        includeRecitation,
      });

      const msg = prepareWhatsAppMessage(template, {
        STUDENT_NAME: student.full_name,
        GROUP_NAME: currentGroup?.name || '',
        CENTER_NAME: currentCenter?.name || '',
        SUBJECT_NAME: studentSubject,
        DATE: lessonDate,
        ATTENDANCE_TIME: record?.attendance_time ? sanitizeToEnglishTime(record.attendance_time) : formatEnglishTime(new Date()),
        ATTENDANCE_DETAILS: attendanceDetails,
        HOMEWORK_STATUS: hwLabel,
        TEACHER_NOTES: targetType === 'present'
          ? formatAttendanceNotesLinesForWhatsApp(record?.teacher_notes, { includeRecitation })
          : record?.teacher_notes || 'لا توجد ملاحظات',
        TEACHER_NAME: teacherName,
        TEACHER_PHONE: teacherPhone,
      });

      return {
        id: student.id,
        recipientName: student.full_name,
        studentCode: student.student_code,
        phone: student.parent_whatsapp,
        message: msg,
        status: 'pending' as const,
        groupId: student.group_id,
        groupName: groups.find((g) => g.id === student.group_id)?.name || student.group_name || currentGroup?.name || '',
        todayStatusLabel: targetType === 'present' ? 'حاضر اليوم' : 'غائب اليوم',
      };
    });

    // Build ALL students across ALL groups for Manual Mode
    const allDateRecords = await getAttendanceRecordsByDate(lessonDate);
    const dateRecordMap = new Map<number, AttendanceRecord>();
    allDateRecords.forEach((r) => {
      const existing = dateRecordMap.get(r.student_id);
      if (!existing || r.group_id === activeGroupId) {
        dateRecordMap.set(r.student_id, r);
      }
    });

    const poolStudents = allActiveStudents.length > 0
      ? allActiveStudents
      : studentsWithRecords.map((item) => item.student);

    const allWithPhone = poolStudents.filter(
      (st) => st.parent_whatsapp && st.parent_whatsapp.trim() !== ''
    );

    const allGroupsItems: DispatchQueueItem[] = allWithPhone
      .map((st) => {
        const rec = recordMapByStudentId.get(st.id) || dateRecordMap.get(st.id) || null;
        const stGroup = groups.find((g) => g.id === st.group_id);
        const stCenter = centers.find((c) => c.id === (stGroup?.center_id || st.center_id));

        const hwLabel = getHomeworkLabel(rec?.homework_status);

        const teacherName = stCenter?.teacher_name || teacher.teacher_name;
        const teacherPhone = stCenter?.teacher_phone || teacher.phone;
        const studentSubject = stGroup?.subject || st.group_subject || st.subject || teacher.subject_name;
        const includeRecitation = canShowWordRecitation(stGroup?.subject, st.group_subject);
        const attendanceDetails = formatAttendanceDetailsForWhatsApp({
          homeworkLabel: hwLabel,
          notes: rec?.teacher_notes,
          includeRecitation,
        });

        const msg = prepareWhatsAppMessage(template, {
          STUDENT_NAME: st.full_name,
          GROUP_NAME: stGroup?.name || st.group_name || '',
          CENTER_NAME: stCenter?.name || st.center_name || '',
          SUBJECT_NAME: studentSubject,
          DATE: lessonDate,
          ATTENDANCE_TIME: rec?.attendance_time ? sanitizeToEnglishTime(rec.attendance_time) : formatEnglishTime(new Date()),
          ATTENDANCE_DETAILS: attendanceDetails,
          HOMEWORK_STATUS: hwLabel,
          TEACHER_NOTES: targetType === 'present'
            ? formatAttendanceNotesLinesForWhatsApp(rec?.teacher_notes, { includeRecitation })
            : rec?.teacher_notes || 'لا توجد ملاحظات',
          TEACHER_NAME: teacherName,
          TEACHER_PHONE: teacherPhone,
        });

        const todayStatusLabel =
          rec?.status === 'present'
            ? 'حاضر اليوم'
            : rec?.status === 'absent'
            ? 'غائب اليوم'
            : 'لم يُسجل بعد';

        return {
          item: {
            id: st.id,
            recipientName: st.full_name,
            studentCode: st.student_code,
            phone: st.parent_whatsapp,
            message: msg,
            status: 'pending' as const,
            groupId: st.group_id,
            groupName: stGroup?.name || st.group_name || 'بدون مجموعة',
            todayStatusLabel,
          },
          priority: rec?.status === targetType ? 0 : rec ? 1 : 2,
          code: st.student_code,
        };
      })
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.code - b.code;
      })
      .map((entry) => entry.item);

    if (items.length === 0 && allGroupsItems.length === 0) {
      showToast('لا يوجد طلاب مسجل لهم أرقام واتساب لأولياء الأمور.', 'warning');
      return;
    }

    setBulkDispatchModal({
      targetType,
      items,
      allGroupsItems,
    });
  };

  // Send compensation / incomplete weekly sessions reminder
  const handleSendCompensationReminder = async (student: Student) => {
    const currentGroup = activeGroupObj;
    const currentCenter = centers.find((c) => c.id === currentGroup?.center_id);
    const teacherName = currentCenter?.teacher_name || teacher.teacher_name;
    const teacherPhone = currentCenter?.teacher_phone || teacher.phone;
    const studentSubject = currentGroup?.subject || student.group_subject || student.subject || teacher.subject_name;
    const weekInfo = weeklyCompensations[student.id];

    const missingLabels = weekInfo && !weekInfo.isWeekCompleted
      ? weekInfo.sessionSlots
          .filter((s) => s.status !== 'present')
          .map((s) => s.label)
          .join(' و ')
      : '';

    const msg = prepareWhatsAppMessage(
      getTemplateOrDefault(teacher, 'whatsapp_compensation_template'),
      {
        STUDENT_NAME: student.full_name,
        SUBJECT_NAME: studentSubject,
        GROUP_NAME: currentGroup?.name || '',
        CENTER_NAME: currentCenter?.name || '',
        REQUIRED_SESSIONS: String(weekInfo?.requiredSessions || groupRequiredSessions),
        ATTENDED_SESSIONS: String(weekInfo?.attendedCount || 0),
        MISSING_SESSIONS: missingLabels || 'الحصة المتبقية',
        TEACHER_NAME: teacherName,
        TEACHER_PHONE: teacherPhone,
      }
    );

    openWhatsAppDeepLinkSafe(student.parent_whatsapp, msg, '_blank', {
      skipDepartmentPicker: true,
    });

    void logWhatsAppMessage({
      recipient_name: student.full_name,
      phone_number: student.parent_whatsapp,
      message_type: 'absence',
      message_content: msg,
      status: 'opened_in_whatsapp',
    }).catch(() => {});
  };

  // Weekly stats across students in this view
  const incompleteWeekStudents = studentsWithRecords.filter(
    (item) => weeklyCompensations[item.student.id] && !weeklyCompensations[item.student.id].isWeekCompleted
  );
  const incompleteWeekCount = incompleteWeekStudents.length;
  const completedWeekCount = studentsWithRecords.filter(
    (item) => weeklyCompensations[item.student.id]?.isWeekCompleted
  ).length;
  const uncompensatedCount = studentsWithRecords.filter(
    (item) => item.record?.status === 'absent' && !weeklyCompensations[item.student.id]?.isWeekCompleted
  ).length;

  // Filtered students list in current view (when searching)
  const filteredList = studentsWithRecords.filter((item) => {
    const weekInfo = weeklyCompensations[item.student.id];
    if (filterTab === 'present' && item.record?.status !== 'present') return false;
    if (filterTab === 'absent' && item.record?.status !== 'absent') return false;
    if (filterTab === 'unmarked' && item.record) return false;
    if (filterTab === 'incomplete_week' && (!weekInfo || weekInfo.isWeekCompleted)) return false;
    if (filterTab === 'completed_week' && !weekInfo?.isWeekCompleted) return false;
    if (filterTab === 'uncompensated' && (item.record?.status !== 'absent' || weekInfo?.isWeekCompleted)) return false;

    if (!searchQuery.trim()) return true;
    return doesStudentMatchQuery(item.student, searchQuery);
  });

  // Students who have already been checked in / recorded today (shown automatically even without search!)
  const recordedStudentsToday = studentsWithRecords
    .filter((item) => item.record !== null)
    .sort((a, b) => {
      if (a.record?.status === 'present' && b.record?.status !== 'present') return -1;
      if (a.record?.status !== 'present' && b.record?.status === 'present') return 1;
      return 0;
    });

  const recordMapByStudentId = new Map<number, AttendanceRecord>();
  studentsWithRecords.forEach((item) => {
    if (item.record) recordMapByStudentId.set(item.student.id, item.record);
  });

  // Export & Import Month Options
  const attendanceExportMonthItems = useMemo<MonthOptionItem[]>(() => {
    const map = new Map<string, { total: number; present: number; absent: number }>();
    exportCandidateRows.forEach((r) => {
      const k = getAttendanceMonthKey(r.lesson_date);
      const entry = map.get(k) || { total: 0, present: 0, absent: 0 };
      entry.total += 1;
      if (r.status === 'present') entry.present += 1;
      else entry.absent += 1;
      map.set(k, entry);
    });
    return sortMonthKeysDesc(Array.from(map.keys())).map((k) => {
      const info = map.get(k)!;
      return {
        month: k,
        label: formatMonthKeyArabic(k),
        countLabel: `${info.total} سجل (${info.present} حاضر · ${info.absent} غائب)`,
        count: info.total,
      };
    });
  }, [exportCandidateRows]);

  const attendanceImportMonthItems = useMemo<MonthOptionItem[]>(() => {
    if (!excelImportPreview) return [];
    const map = new Map<string, { total: number; present: number; absent: number }>();
    excelImportPreview.rows.forEach((r) => {
      const k = getAttendanceMonthKey(r.lesson_date);
      const entry = map.get(k) || { total: 0, present: 0, absent: 0 };
      entry.total += 1;
      if (r.status === 'present') entry.present += 1;
      else entry.absent += 1;
      map.set(k, entry);
    });
    return sortMonthKeysDesc(Array.from(map.keys())).map((k) => {
      const info = map.get(k)!;
      return {
        month: k,
        label: formatMonthKeyArabic(k),
        countLabel: `${info.total} سجل`,
        count: info.total,
      };
    });
  }, [excelImportPreview]);

  const filteredImportRows = useMemo(() => {
    if (!excelImportPreview) return [];
    if (importMonthScope === 'all') return excelImportPreview.rows;
    return excelImportPreview.rows.filter((r) =>
      importSelectedMonths.includes(getAttendanceMonthKey(r.lesson_date))
    );
  }, [excelImportPreview, importMonthScope, importSelectedMonths]);

  const importPromptMonthOptions = useMemo<MonthOptionItem[]>(() => {
    return buildCalendarMonthOptions([lessonDate.slice(0, 7)]);
  }, [lessonDate]);

  const handleOpenAttendanceExportModal = async (format: 'pdf' | 'excel') => {
    try {
      const candidates = await getAllAttendanceRecordsForExport();
      if (candidates.length === 0) {
        showExportNotice('لا توجد سجلات حضور أو غياب مسجلة لتصديرها حالياً.', 'error');
        return;
      }

      const monthKeys = sortMonthKeysDesc(
        candidates.map((r) => getAttendanceMonthKey(r.lesson_date))
      );
      const activeYm = lessonDate.slice(0, 7);

      setExportCandidateRows(candidates);
      setExportModalFormat(format);
      setExportScope('all');
      setExportSelectedMonths(
        activeYm && monthKeys.includes(activeYm) ? [activeYm] : monthKeys
      );
      setExportModalOpen(true);
    } catch (err: any) {
      showExportNotice('تعذر تحضير بيانات الحضور للتصدير: ' + (err?.message || 'حاول ثانية'), 'error');
    }
  };

  const handleConfirmAttendanceExport = async () => {
    const targetRows =
      exportScope === 'all'
        ? exportCandidateRows
        : exportCandidateRows.filter((r) =>
            exportSelectedMonths.includes(getAttendanceMonthKey(r.lesson_date))
          );

    if (targetRows.length === 0) {
      showExportNotice('لا توجد سجلات حضور في الشهور المحددة للتصدير.', 'error');
      return;
    }

    const scopeLabel =
      exportScope === 'all'
        ? 'جميع الشهور والسنوات'
        : `الشهور: ${exportSelectedMonths.map(formatMonthKeyArabic).join('، ')}`;

    setExportModalOpen(false);
    if (exportModalFormat === 'pdf') {
      await handleExportAttendancePdf(targetRows, scopeLabel);
    } else {
      await handleExportAttendanceExcel(targetRows, scopeLabel);
    }
  };

  // Export Attendance (PDF)
  const handleExportAttendancePdf = async (
    targetRows: ExportAttendanceRecordRow[],
    scopeLabel: string = 'جميع الشهور والسنوات'
  ) => {
    if (targetRows.length === 0) {
      showExportNotice('لا توجد سجلات حضور لتصديرها حالياً.', 'error');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`سجل_الحضور_والغياب_${dateTag}.pdf`);
    const title = 'كشف سجل الحضور والغياب الشامل للطلبة';
    const presentCount = targetRows.filter((r) => r.status === 'present').length;
    const absentCount = targetRows.filter((r) => r.status === 'absent').length;

    try {
      setExportingType('pdf');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rowsHtml = targetRows
        .map((r, idx) => {
          const statusLabel = r.status === 'present' ? 'حاضر' : 'غائب';
          const statusColor = r.status === 'present' ? '#047857' : '#dc2626';
          const hwLabel = HOMEWORK_LABELS[r.homework_status] || r.homework_status || '—';
          const sessionLabel = r.session_number ? `الحصة ${r.session_number}` : '—';
          return `
            <tr>
              <td style="text-align:center;">${idx + 1}</td>
              <td style="text-align:center; font-family:monospace;">${escapeHtml(r.lesson_date)}</td>
              <td style="text-align:center; font-family:monospace;">${escapeHtml(r.attendance_time || '—')}</td>
              <td style="text-align:center; font-weight:800; color:#0f766e;">#${escapeHtml(r.student_code)}</td>
              <td style="font-weight:700;">${escapeHtml(r.student_name)}</td>
              <td>${escapeHtml(r.group_name || '—')}</td>
              <td>${escapeHtml(r.center_name || '—')}</td>
              <td style="text-align:center; font-weight:800; color:${statusColor};">${escapeHtml(statusLabel)}</td>
              <td style="text-align:center;">${escapeHtml(hwLabel)}</td>
              <td style="text-align:center;">${escapeHtml(sessionLabel)}</td>
              <td style="font-size:10px; color:#475569;">${escapeHtml(r.teacher_notes || '—')}</td>
            </tr>
          `;
        })
        .join('');

      const html = `
        <div class="print-card">
          <div class="header-box">
            <div>
              <h1 class="brand-title">${title}</h1>
              <div class="sub-brand">الأستاذ: ${escapeHtml(teacher.teacher_name)} - مادة ${escapeHtml(teacher.subject_name)}</div>
              <div style="font-size:11px; color:#475569; margin-top:4px;">جميع المجموعات والسناتر · ${escapeHtml(scopeLabel)}</div>
            </div>
            <div style="text-align:left;">
              <div class="invoice-tag">الإجمالي: ${targetRows.length} سجل (حاضر: ${presentCount} · غائب: ${absentCount})</div>
              <div style="font-size:11px; color:#64748b; margin-top:4px;">تاريخ التصدير: ${dateTag}</div>
            </div>
          </div>
          <table style="font-size:10px;">
            <thead>
              <tr>
                <th style="width:28px; text-align:center;">م</th>
                <th style="text-align:center;">التاريخ</th>
                <th style="text-align:center;">الوقت</th>
                <th style="text-align:center;">الكود</th>
                <th>اسم الطالب</th>
                <th>المجموعة</th>
                <th>السنتر</th>
                <th style="text-align:center;">الحالة</th>
                <th style="text-align:center;">الواجب</th>
                <th style="text-align:center;">الحصة</th>
                <th>ملاحظات المعلم</th>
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
        console.error('Attendance PDF blob failed, falling back to print:', pdfErr);
        printHtmlDocument(title, html);
        showExportNotice('تم فتح نافذة طباعة / حفظ PDF لسجل الحضور والغياب.');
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
        showExportNotice(`تم تصدير ملف PDF لسجل الحضور (${targetRows.length} سجل) داخل مجلد "${res.folderName}" بنجاح!`);
      } else {
        showExportNotice(`تم تحميل ملف PDF لسجل الحضور والغياب (${targetRows.length} سجل) بنجاح!`);
      }
    } catch (err: any) {
      showExportNotice('تعذر تصدير ملف PDF: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  // Export Attendance (Excel)
  const handleExportAttendanceExcel = async (
    targetRows: ExportAttendanceRecordRow[],
    scopeLabel: string = 'جميع الشهور والسنوات'
  ) => {
    if (targetRows.length === 0) {
      showExportNotice('لا توجد سجلات حضور لتصديرها حالياً.', 'error');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`سجل_الحضور_والغياب_${dateTag}.xlsx`);

    try {
      setExportingType('excel');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rows = targetRows.map((a, idx) => ({
        'م': idx + 1,
        'التاريخ': a.lesson_date,
        'الوقت': a.attendance_time || '',
        'كود الطالب': a.student_code || '',
        'اسم الطالب': a.student_name || '',
        'السنتر': a.center_name || 'بدون سنتر',
        'المجموعة': a.group_name || 'بدون مجموعة',
        'حالة الحضور': a.status === 'present' ? 'حاضر' : 'غائب',
        'حالة الواجب': HOMEWORK_LABELS[a.homework_status] || a.homework_status || 'تم بالكامل',
        'رقم الحصة': a.session_number ? String(a.session_number) : '',
        'ملاحظات المعلم': a.teacher_notes || '',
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
        return { wch: Math.min(Math.max(maxLen + 4, 12), 45) };
      });

      XLSX.utils.book_append_sheet(wb, ws, 'سجل الحضور والغياب');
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
        showExportNotice(`تم تصدير ملف Excel لسجل الحضور (${targetRows.length} سجل) داخل مجلد "${res.folderName}" بنجاح!`);
      } else {
        showExportNotice(`تم تحميل ملف Excel لسجل الحضور والغياب (${targetRows.length} سجل) بنجاح!`);
      }
    } catch (err: any) {
      showExportNotice('تعذر تصدير ملف Excel: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  // Import Scope Prompt Handlers
  const handleOpenAttendanceImportPrompt = () => {
    const activeYm = lessonDate.slice(0, 7);
    setImportPromptScope('all');
    setImportPromptSelectAfterLoad(false);
    setImportPromptSelectedMonths([activeYm]);
    setImportPromptOpen(true);
  };

  const handleProceedAttendanceImportPickFile = () => {
    pendingImportConfigRef.current = {
      scope: importPromptScope,
      selectedMonths: [...importPromptSelectedMonths],
      selectAfterLoad: importPromptSelectAfterLoad,
    };
    setImportPromptOpen(false);
    excelImportInputRef.current?.click();
  };

  // Parse Uploaded Excel File across all worksheets for Attendance Import / Restore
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

      const parsedRows: ExcelImportAttendanceRow[] = [];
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

          const studentNameRaw = String(
            pickField(normRow, ['اسم الطالب', 'الطالب', 'الاسم', 'student_name', 'full_name']) || ''
          ).trim();
          const codeRaw = String(
            pickField(normRow, ['كود الطالب', 'الكود', 'student_code', 'code']) || ''
          ).trim();
          const codeDigits = toEnglishDigits(codeRaw).replace(/[^0-9]/g, '');
          const parsedCode = codeDigits ? Number(codeDigits) : null;

          if (!studentNameRaw && (!parsedCode || parsedCode <= 0)) return;

          const dateRaw = pickField(normRow, ['التاريخ', 'تاريخ الحصة', 'تاريخ اليوم', 'lesson_date', 'date']);
          const normalizedDate = normalizeExcelDateCell(dateRaw);
          const finalDate =
            normalizedDate && /^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)
              ? normalizedDate
              : lessonDate;

          const timeRaw = String(
            pickField(normRow, ['الوقت', 'وقت الحضور', 'attendance_time', 'time']) || ''
          ).trim();
          const statusRaw = String(
            pickField(normRow, ['حالة الحضور', 'الحالة', 'الحاله', 'status']) || ''
          ).trim();
          const parsedStatus = parseAttendanceStatus(statusRaw);

          const hwRaw = String(
            pickField(normRow, ['حالة الواجب', 'الواجب', 'homework_status', 'homework']) || ''
          ).trim();
          const parsedHw = parseHomeworkStatus(hwRaw, parsedStatus);

          const sessionRaw = toEnglishDigits(
            String(pickField(normRow, ['رقم الحصة', 'الحصة', 'session_number']) || '')
          ).replace(/[^0-9]/g, '');
          const parsedSession = sessionRaw ? Number(sessionRaw) : null;

          const groupName = String(
            pickField(normRow, ['المجموعة', 'المجموعة المسجل بها', 'group_name']) || ''
          ).trim();
          const centerName = String(
            pickField(normRow, ['السنتر', 'السنتر التعليمي', 'المركز', 'center_name']) || ''
          ).trim();
          const notesRaw = String(
            pickField(normRow, ['ملاحظات المعلم', 'ملاحظات', 'teacher_notes', 'notes']) || ''
          ).trim();

          parsedRows.push({
            rowNumber: idx + 2,
            lesson_date: finalDate,
            attendance_time: timeRaw && timeRaw !== '-' && timeRaw !== '—' ? timeRaw : undefined,
            student_code: parsedCode && parsedCode > 0 ? parsedCode : null,
            student_name: studentNameRaw === '-' ? '' : studentNameRaw,
            group_name: groupName === 'بدون مجموعة' || groupName === '-' ? '' : groupName,
            center_name: centerName === 'بدون سنتر' || centerName === '-' ? '' : centerName,
            status: parsedStatus,
            homework_status: parsedHw,
            session_number: parsedSession && parsedSession > 0 ? parsedSession : null,
            teacher_notes: notesRaw && notesRaw !== '-' && notesRaw !== '—' ? notesRaw : undefined,
          });
        });
      }

      if (totalRawRowsCount === 0) {
        showExportNotice('لم يتم العثور على صفوف بيانات داخل ملف Excel.', 'error');
        return;
      }

      if (parsedRows.length === 0) {
        showExportNotice(
          'لم يتم العثور على سجلات حضور صالحة. تأكد من وجود عمود "اسم الطالب" أو "كود الطالب" كما في ملف التصدير.',
          'error'
        );
        return;
      }

      if (!importFallbackGroupId && groups.length > 0) {
        setImportFallbackGroupId(groups[0].id);
      }

      const detectedMonths = sortMonthKeysDesc(
        parsedRows.map((r) => getAttendanceMonthKey(r.lesson_date))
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

  // Execute bulk attendance import/restore directly into SQLite with live elapsed timer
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
      await new Promise((resolve) => window.setTimeout(resolve, 60));

      const fallbackGroupObj = groups.find((g) => g.id === Number(importFallbackGroupId));
      const result = await bulkImportAttendanceRecords(targetRows, {
        duplicateMode: importDuplicateMode,
        autoCreateMissingEntities: importAutoCreateEntities,
        fallbackCenterId: fallbackGroupObj?.center_id,
        fallbackGroupId: fallbackGroupObj?.id,
      });

      const [cList, gList] = await Promise.all([getCenters(), getGroups()]);
      setCenters(cList);
      if (cList.length === 1) {
        setSelectedCenterId(cList[0].id);
      }
      setGroups(gList);
      await loadAttendance(true);
      sound.playEvent('attendance');

      const parts: string[] = [];
      if (result.insertedCount > 0) parts.push(`تسجيل ${result.insertedCount} حضور/غياب جديد`);
      if (result.updatedCount > 0) parts.push(`تحديث ${result.updatedCount} سجل`);
      if (result.createdStudentsCount > 0) parts.push(`إضافة ${result.createdStudentsCount} طالب`);
      if (result.createdGroupsCount > 0) parts.push(`إنشاء ${result.createdGroupsCount} مجموعة`);
      if (result.skippedCount > 0) parts.push(`تخطي ${result.skippedCount}`);

      const summarySuffix = parts.length > 0 ? ` (${parts.join(' · ')})` : '';
      showExportNotice(`تم استيراد واستعادة سجل الحضور والغياب من الملف وتسجيله بنجاح!${summarySuffix}`);
    } catch (err: any) {
      showExportNotice('حدث خطأ أثناء استيراد سجل الحضور: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      window.clearInterval(timerId);
      setImportTimerModal(null);
    }
  };

  // Live Autocomplete Suggestions across ALL active students (by name OR code OR phone)
  const searchSuggestions = searchQuery.trim()
    ? allActiveStudents
        .filter((st) => doesStudentMatchQuery(st, searchQuery))
        .sort((a, b) => {
          const qDigits = searchQuery.trim().replace(/^#/, '');
          const aExact = String(a.student_code) === qDigits ? 0 : 1;
          const bExact = String(b.student_code) === qDigits ? 0 : 1;
          if (aExact !== bExact) return aExact - bExact;
          const aInGroup = a.group_id === activeGroupId ? 0 : 1;
          const bInGroup = b.group_id === activeGroupId ? 0 : 1;
          return aInGroup - bInGroup;
        })
        .slice(0, 8)
    : [];

  // Live search suggestions inside the fast attendance box (code, name, or parent phone)
  const codeSuggestions = codeScanInput.trim()
    ? allActiveStudents
        .filter((st) => doesStudentMatchQuery(st, codeScanInput))
        .sort((a, b) => {
          const q = toEnglishDigits(codeScanInput.trim()).replace(/^#/, '');
          const aExact = String(a.student_code) === q ? 0 : String(a.student_code).startsWith(q) ? 1 : 2;
          const bExact = String(b.student_code) === q ? 0 : String(b.student_code).startsWith(q) ? 1 : 2;
          if (aExact !== bExact) return aExact - bExact;
          const aInGroup = a.group_id === activeGroupId ? 0 : 1;
          const bInGroup = b.group_id === activeGroupId ? 0 : 1;
          return aInGroup - bInGroup;
        })
        .slice(0, 6)
    : [];

  // Cross-group matching students when user searches by name/code/phone!
  const displayedStudentIds = new Set(studentsWithRecords.map((item) => item.student.id));
  const crossGroupSearchMatches = searchQuery.trim()
    ? allActiveStudents.filter((st) => {
        if (displayedStudentIds.has(st.id)) return false;
        return doesStudentMatchQuery(st, searchQuery);
      })
    : [];

  const renderStudentCard = (item: {
    student: Student;
    record: AttendanceRecord | null;
    isMakeupFromOtherGroup: boolean;
  }) => {
    const { student, record, isMakeupFromOtherGroup } = item;
    const isPresent = record?.status === 'present';
    const isAbsent = record?.status === 'absent';
    const hasRecord = !!record;
    const weekInfo = weeklyCompensations[student.id];
    const allowRecitation = canShowWordRecitation(activeGroupObj?.subject, student.group_subject);
    const flagState = parseAttendanceFlagState(record?.teacher_notes);
    const noteBtnBase =
      'flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-bold rounded-xl whitespace-nowrap border transition active:scale-95';
    const noteBtnDefault =
      'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-600';
    const noteBtnActive =
      'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-500 shadow-sm';
    const noteBtnAlertActive =
      'bg-red-600 hover:bg-red-700 text-white border-red-500 shadow-sm';

    return (
      <div
        key={student.id}
        className={`p-4 rounded-2xl border transition-all ${
          isPresent
            ? 'bg-white dark:bg-slate-900 border-emerald-300/80 dark:border-emerald-900 shadow-sm'
            : isAbsent
            ? 'bg-red-50/30 dark:bg-red-950/20 border-red-200 dark:border-red-900/60'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
          <div className="flex items-start gap-3 flex-1">
            <span className="shrink-0 text-xs font-extrabold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/70 border border-teal-200/60 dark:border-teal-800/60 px-2.5 py-1 rounded-xl">
              #{student.student_code}
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {student.full_name}
                </h4>

                {(isAbsent || weekInfo || isMakeupFromOtherGroup) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isAbsent && (
                      <span className="font-extrabold px-2.5 py-0.5 rounded-lg text-[11px] bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-900/70 whitespace-nowrap">
                        {record?.session_number ? `غياب ${getSessionOrdinalLabel(record.session_number)}` : 'غائب'}
                      </span>
                    )}

                    {weekInfo && (
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold border whitespace-nowrap ${
                          weekInfo.isWeekCompleted
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                        }`}
                      >
                        {weekInfo.isWeekCompleted
                          ? `مكتمل (${weekInfo.attendedCount}/${weekInfo.requiredSessions}) ✓`
                          : `المتبقي: ${weekInfo.remainingSessions} من ${weekInfo.requiredSessions} حصص`}
                      </span>
                    )}

                    {isMakeupFromOtherGroup && (
                      <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                        ضيف تعويض من: {student.group_name}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {hasRecord && !isAbsent && (
                <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px]">
                  {isPresent && record?.attendance_time && (
                    <span className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded font-mono" dir="ltr">
                      <Clock className="w-3 h-3" />
                      <span>{sanitizeToEnglishTime(record.attendance_time)}</span>
                    </span>
                  )}

                  <span
                    className={`font-semibold px-2 py-0.5 rounded ${
                      record?.homework_status === 'none'
                        ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        : record?.homework_status === 'completed'
                        ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                        : 'bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    الواجب: {getHomeworkLabel(record?.homework_status)}
                  </span>
                </div>
              )}

              {(isAbsent || (weekInfo && !weekInfo.isWeekCompleted && showIncompleteWeekList)) && (
                <div className="mt-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto">
                  {isAbsent && (
                    <button
                      type="button"
                      onClick={() => handleSendWhatsAppNotification(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10.5px] sm:text-[11px] font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs whitespace-nowrap shrink-0 transition active:scale-95"
                    >
                      <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      <span>رسالة غياب</span>
                    </button>
                  )}

                  {weekInfo && !weekInfo.isWeekCompleted && (isAbsent || showIncompleteWeekList) && (
                    <button
                      type="button"
                      onClick={() => handleSendCompensationReminder(student)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10.5px] sm:text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-xs whitespace-nowrap shrink-0 transition active:scale-95"
                    >
                      <Send className="w-3 h-3" />
                      <span>تنبيه بالتعويض واتساب</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {!isAbsent && (
            <div className="flex flex-col gap-2 md:items-end shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-nowrap">
                <button
                  onClick={() => handleMark(student, 'present')}
                  className={`flex items-center gap-1 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold rounded-xl whitespace-nowrap transition ${
                    isPresent
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[3]" />
                  <span>حاضر</span>
                </button>

                <button
                  onClick={() => handleMark(student, 'absent')}
                  className="flex items-center gap-1 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold rounded-xl whitespace-nowrap transition bg-red-50 text-red-800 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300"
                >
                  <X className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[3]" />
                  <span>غائب</span>
                </button>

                <button
                  onClick={() => setPaymentStudent(student)}
                  className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-bold rounded-xl whitespace-nowrap bg-teal-50 text-teal-800 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 transition"
                >
                  <CreditCard className="w-3.5 h-3.5 text-teal-700" />
                  <span>سداد سريع</span>
                </button>

                <button
                  onClick={() => {
                    setEditingItem(item);
                    setCustomTime(record?.attendance_time ? sanitizeToEnglishTime(record.attendance_time) : formatEnglishTime(new Date()));
                    setHomeworkStatus(record?.homework_status || 'completed');
                    setTeacherNotes(
                      record?.teacher_notes ||
                        composeAttendanceNotes(DEFAULT_ATTENDANCE_FLAGS, {
                          includeRecitation: allowRecitation,
                        })
                    );
                  }}
                  title="تعديل وقت الحضور وحالة الواجب والملاحظات"
                  className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                >
                  <Edit2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>

                {hasRecord && (
                  <button
                    onClick={() => handleDeleteRecord(student)}
                    title="حذف هذا السجل وتصفيره"
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                {hasRecord && (
                  <button
                    onClick={() => handleSendWhatsAppNotification(item)}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-bold rounded-xl whitespace-nowrap bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition active:scale-95"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>واتساب</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleToggleAttendanceFlag(item, 'missingTools')}
                  aria-pressed={flagState.missingTools}
                  title={flagState.missingTools ? TOOLS_MISSING_NOTE : TOOLS_COMPLETE_NOTE}
                  className={`${noteBtnBase} ${flagState.missingTools ? noteBtnAlertActive : noteBtnDefault}`}
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  <span>الأدوات</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleAttendanceFlag(item, 'lowFocus')}
                  aria-pressed={flagState.lowFocus}
                  title={flagState.lowFocus ? FOCUS_LOW_NOTE : FOCUS_COMPLETE_NOTE}
                  className={`${noteBtnBase} ${flagState.lowFocus ? noteBtnAlertActive : noteBtnDefault}`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>التركيز</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleAttendanceFlag(item, 'excellence')}
                  aria-pressed={flagState.excellence}
                  title={flagState.excellence ? EXCELLENCE_NOTE : 'تسجيل ملاحظة تميز للطالب'}
                  className={`${noteBtnBase} ${flagState.excellence ? noteBtnActive : noteBtnDefault}`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>التميز</span>
                </button>

                {allowRecitation && (sessionControls.recitation || flagState.recitation !== 'none') && (
                  <button
                    type="button"
                    onClick={() => setRecitationModalItem(item)}
                    aria-pressed={flagState.recitation === 'partial' || flagState.recitation === 'not_memorized'}
                    title="اختيار حالة التسميع ضمن ملاحظات الحضور"
                    className={`${noteBtnBase} ${
                      flagState.recitation === 'partial' || flagState.recitation === 'not_memorized'
                        ? noteBtnAlertActive
                        : noteBtnDefault
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>التسميع</span>
                  </button>
                )}

                {sessionControls.homework && (
                  <button
                    type="button"
                    onClick={() => setHomeworkModalItem(item)}
                    aria-pressed={
                      record?.homework_status === 'partial' ||
                      record?.homework_status === 'not_completed'
                    }
                    title={`الواجب: ${getHomeworkLabel(record?.homework_status || 'completed')}`}
                    className={`${noteBtnBase} ${
                      record?.homework_status === 'partial' ||
                      record?.homework_status === 'not_completed'
                        ? noteBtnAlertActive
                        : noteBtnDefault
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>الواجب</span>
                  </button>
                )}

                {sessionControls.prep && (
                  <button
                    type="button"
                    onClick={() => handleToggleAttendanceFlag(item, 'unprepared')}
                    aria-pressed={flagState.prepStatus === 'unprepared'}
                    title={
                      flagState.prepStatus === 'unprepared'
                        ? `التحضير: ${UNPREPARED_NOTE}`
                        : `التحضير: ${PREP_STUDIED_NOTE}`
                    }
                    className={`${noteBtnBase} ${
                      flagState.prepStatus === 'unprepared' ? noteBtnAlertActive : noteBtnDefault
                    }`}
                  >
                    <BookMarked className="w-3.5 h-3.5" />
                    <span>التحضير</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* In-app Toast Notification */}
      {toast && (
        <div
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl shadow-xl border text-xs font-extrabold flex items-center gap-2.5 max-w-md transition-all ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : toast.type === 'warning'
              ? 'bg-amber-600 text-white border-amber-700'
              : 'bg-emerald-700 text-white border-emerald-800'
          }`}
        >
          {toast.type === 'error' || toast.type === 'warning' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-0.5 rounded-lg hover:bg-black/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Title & Group Selector Strip */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              دفتر تحضير الحصص والغياب الذكي
            </h1>
          </div>

          {/* Date Picker + Export PDF / Export Excel / Import Excel */}
          <div className="flex flex-col items-stretch sm:items-end gap-2.5">
            <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => handleOpenAttendanceExportModal('pdf')}
                disabled={exportingType !== null}
                title="تصدير سجل الحضور والغياب للطلبة (الكل أو شهور محددة) في ملف PDF"
                className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-200 border border-rose-200 dark:border-rose-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>{exportingType === 'pdf' ? 'جاري التصدير...' : 'تصدير PDF'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenAttendanceExportModal('excel')}
                disabled={exportingType !== null}
                title="تصدير سجل الحضور والغياب للطلبة (الكل أو شهور محددة) في ملف Excel"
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
                onClick={handleOpenAttendanceImportPrompt}
                disabled={Boolean(importTimerModal)}
                title="تحميل ملف Excel من الجهاز الشخصي (كل البيانات أو شهور معينة) لاستعادة وتسجيل سجل الحضور والغياب تلقائياً"
                className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 dark:text-teal-200 border border-teal-200 dark:border-teal-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>تحميل Excel</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  تاريخ الحصة:
                </label>
                <input
                  type="date"
                  value={lessonDate}
                  onChange={(e) => setLessonDate(e.target.value)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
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

        {/* Center & Group Dropdowns */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              المركز التعليمي (السنتر):
            </label>
            <ModernSelect
              title="اختيار المركز التعليمي (السنتر)"
              value={selectedCenterId ? String(selectedCenterId) : ''}
              onChange={(val) => {
                const cId = val ? Number(val) : '';
                setSelectedCenterId(cId);
                const matchingGroups = cId
                  ? groups.filter((g) => g.center_id === cId)
                  : groups;
                if (matchingGroups.length > 0) {
                  setSelectedGroupId((prev) =>
                    matchingGroups.some((g) => g.id === Number(prev))
                      ? prev
                      : matchingGroups[0].id
                  );
                } else {
                  setSelectedGroupId('');
                }
              }}
              triggerClassName="bg-white dark:bg-slate-800"
              options={
                centers.length === 1
                  ? centers.map((c) => ({
                      value: String(c.id),
                      label: c.name,
                      sublabel: c.location || 'سنتر',
                    }))
                  : [
                      { value: '', label: 'جميع السناتر' },
                      ...centers.map((c) => ({
                        value: String(c.id),
                        label: c.name,
                        sublabel: c.location || 'سنتر',
                      })),
                    ]
              }
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              مجموعة الحصة المفتوحة حالياً:
            </label>
            <ModernSelect
              title="اختيار مجموعة الحصة"
              value={String(selectedGroupId)}
              onChange={(val) => setSelectedGroupId(Number(val))}
              triggerClassName="bg-white dark:bg-slate-800"
              options={groups
                .filter((g) => !selectedCenterId || g.center_id === selectedCenterId)
                .map((g) => ({
                  value: String(g.id),
                  label: `${g.name} - ${g.grade}`,
                  sublabel: !selectedCenterId
                    ? `${g.center_name || 'سنتر'} · ${g.weekly_days_count || 2} حصص أسبوعياً`
                    : `${g.weekly_days_count || 2} حصص أسبوعياً`,
                }))}
            />
          </div>
        </div>

        {/* Session Options Toggle Strip: تحضير / واجب / تسميع (English only) */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            aria-pressed={sessionControls.prep}
            onClick={() => toggleSessionControl('prep')}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold rounded-xl border transition active:scale-95 ${
              sessionControls.prep
                ? 'bg-amber-400 hover:bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-600'
            }`}
          >
            <BookMarked className="w-4 h-4 shrink-0" />
            <span>تحضير</span>
          </button>

          <button
            type="button"
            aria-pressed={sessionControls.homework}
            onClick={() => toggleSessionControl('homework')}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold rounded-xl border transition active:scale-95 ${
              sessionControls.homework
                ? 'bg-amber-400 hover:bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-600'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>واجب</span>
          </button>

          {isGroupEnglish && (
            <button
              type="button"
              aria-pressed={sessionControls.recitation}
              onClick={() => toggleSessionControl('recitation')}
              className={`flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold rounded-xl border transition active:scale-95 ${
                sessionControls.recitation
                  ? 'bg-amber-400 hover:bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-600'
              }`}
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>تسميع</span>
            </button>
          )}
        </div>

        {/* Academic Week Info Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-[11px] font-bold text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-teal-600 shrink-0" />
            <span>
              الأسبوع الدراسي الحالي: من <span dir="ltr">{weekRange.startOfWeek}</span> إلى{' '}
              <span dir="ltr">{weekRange.endOfWeek}</span> · عدد حصص المجموعة المختارة:{' '}
              <strong className="text-teal-700 dark:text-teal-400">{groupRequiredSessions} حصص</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Fast Code / Barcode Scanner Input (Cross-Group) */}
      <div className="bg-gradient-to-r from-teal-50 to-emerald-50 dark:from-teal-950/40 dark:to-emerald-950/40 rounded-2xl border border-teal-200/80 dark:border-teal-800/80 p-4 shadow-sm">
        <form onSubmit={handleCodeScanSubmit} className="flex flex-col sm:flex-row items-center gap-3">
          <div className="flex-1 w-full">
            <div className="relative">
              <input
                type="text"
                inputMode="search"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={codeScanInput}
                onChange={(e) => setCodeScanInput(e.target.value)}
                placeholder="بحث بكود الطالب او اسمه أو رقم ولي الأمر"
                className="w-full rounded-xl border border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="submit"
              className="flex-1 sm:flex-initial px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm active:scale-95 transition whitespace-nowrap"
            >
              تحضير فوري بالكود
            </button>

            <button
              type="button"
              onClick={() => setIsCameraScannerOpen(true)}
              className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm active:scale-95 transition whitespace-nowrap flex items-center justify-center gap-1.5"
            >
              <Camera className="w-4 h-4" />
              <span>مسح بالكاميرا</span>
            </button>
          </div>
        </form>

        {codeSuggestions.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-teal-800 dark:text-teal-300">
              اقتراحات الكود:
            </span>
            {codeSuggestions.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={async () => {
                  await handleMark(st, 'present');
                  setCodeScanInput('');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-700 hover:bg-emerald-600 hover:text-white text-xs font-bold text-slate-800 dark:text-slate-200 transition shadow-2xs"
              >
                <span className="font-extrabold text-teal-700 dark:text-teal-400">#{st.student_code}</span>
                <span>{st.full_name}</span>
                {st.group_id !== activeGroupId && (
                  <span className="text-[10px] opacity-80">({st.group_name})</span>
                )}
              </button>
            ))}
          </div>
        )}

        {scanMessage && (
          <div
            className={`mt-2 text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
              scanMessage.includes('غير موجود')
                ? 'bg-red-100 text-red-800'
                : 'bg-emerald-100 text-emerald-800'
            }`}
          >
            <AlertCircle className="w-4 h-4" />
            <span>{scanMessage}</span>
          </div>
        )}
      </div>

      {/* Counters & Bulk Actions Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        {/* Attendance Summary */}
        <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
          <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span>حاضر اليوم: {counts.totalPresent}</span>
          </div>
          <div className="flex items-center gap-1.5 text-red-600 dark:text-red-400">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
            <span>غائب اليوم: {counts.totalAbsent}</span>
          </div>
          <div className="flex items-center gap-1.5 text-slate-500">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
            <span>لم يُحدد: {counts.totalUnmarked}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (searchQuery.trim()) {
                setSearchQuery('');
                setShowSearchSuggestions(false);
                setShowIncompleteWeekList(true);
              } else {
                setShowIncompleteWeekList((prev) => !prev);
              }
            }}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-extrabold transition active:scale-95 ${
              showIncompleteWeekList && !searchQuery.trim()
                ? 'bg-amber-600 text-white border-amber-700 shadow-sm ring-2 ring-amber-400/50'
                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/60'
            }`}
            title="اضغط لعرض كل الطلبة الذين لديهم حصص متبقية ولم يكملوا العدد المطلوب للمجموعة"
          >
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                showIncompleteWeekList && !searchQuery.trim() ? 'bg-white' : 'bg-amber-500'
              }`}
            />
            <span>طلبة لديهم حصص متبقية من الأسبوع: {incompleteWeekCount}</span>
            <span className="text-[11px] underline opacity-90">
              {showIncompleteWeekList && !searchQuery.trim() ? '(إخفاء)' : '(عرض الطلبة)'}
            </span>
          </button>
        </div>

        {/* Bulk Mark & Weekly Closure & WhatsApp Send buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              onClick={() => handleBulkMark('present')}
              className="px-2.5 py-1 text-xs font-bold rounded-lg text-emerald-800 dark:text-emerald-300 hover:bg-white dark:hover:bg-slate-700 transition"
              title="تسجيل كل من لم يُحدد كحاضر"
            >
              تحضير الباقين
            </button>
            <button
              onClick={() => handleBulkMark('absent')}
              className="px-2.5 py-1 text-xs font-bold rounded-lg text-red-700 dark:text-red-400 hover:bg-white dark:hover:bg-slate-700 transition"
              title="تسجيل غياب غير المسجلين اليوم (مع استثناء من أكملوا أيام مجموعتهم في حصص أخرى)"
            >
              تغييب الباقين
            </button>
          </div>

          <button
            type="button"
            onClick={handleBulkRecordIncompleteAbsences}
            disabled={incompleteWeekCount === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white shadow-xs transition active:scale-95"
            title="تسجيل غياب الحصة الأولى أو الثانية أو الثالثة تلقائياً لكل طالب لم يكمل عدد حصص مجموعته هذا الأسبوع"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>تسجيل غياب غير المكتملين الأسبوع ({incompleteWeekCount})</span>
          </button>

          {/* SEND ALL TODAY BUTTONS */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => handlePrepareAllAndSend('present')}
              disabled={counts.totalPresent === 0 && !allActiveStudents.some((s) => s.parent_whatsapp?.trim())}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white shadow-xs transition active:scale-95"
            >
              <Send className="w-3.5 h-3.5" />
              <span>إرسال كل حضور اليوم ({counts.totalPresent})</span>
            </button>
            <button
              onClick={() => handlePrepareAllAndSend('absent')}
              disabled={counts.totalAbsent === 0 && !allActiveStudents.some((s) => s.parent_whatsapp?.trim())}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white shadow-xs transition active:scale-95"
            >
              <Send className="w-3.5 h-3.5" />
              <span>إرسال كل غياب اليوم ({counts.totalAbsent})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Search across current group AND other groups with Live Autocomplete Suggestions */}
      <div className="relative">
        <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
        <input
          inputMode="search"
          autoComplete="off"
          autoCorrect="on"
          autoCapitalize="none"
          spellCheck={true}
          type="text"
          value={searchQuery}
          onFocus={() => {
            if (searchQuery.trim()) setShowSearchSuggestions(true);
          }}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setShowSearchSuggestions(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setShowSearchSuggestions(false);
          }}
          placeholder="ابحث بالاسم أو الكود أو رقم الهاتف (تظهر اقتراحات فورية للتحضير)..."
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pr-10 pl-10 py-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setShowSearchSuggestions(false);
            }}
            className="absolute left-3 top-2.5 p-0.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            title="مسح البحث"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Autocomplete Dropdown Suggestions (Name / Code) */}
        {showSearchSuggestions && searchQuery.trim() && searchSuggestions.length > 0 && (
          <div className="mt-1.5 rounded-2xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
            <div className="px-3.5 py-2 bg-teal-50/80 dark:bg-teal-950/50 flex items-center justify-between text-[11px] font-extrabold text-teal-800 dark:text-teal-300">
              <span>اقتراحات الطلاب المطابقة ({searchSuggestions.length}) — اضغط تحضير أو اختر الطالب:</span>
              <button
                type="button"
                onClick={() => setShowSearchSuggestions(false)}
                className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                إغلاق
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {searchSuggestions.map((st) => {
                const existingRec = recordMapByStudentId.get(st.id);
                const weekInfo = weeklyCompensations[st.id];
                const req = weekInfo?.requiredSessions ?? (st.group_weekly_days_count || 2);
                const rem = weekInfo?.remainingSessions ?? req;
                const isOther = st.group_id !== activeGroupId;
                return (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery(String(st.student_code));
                        setShowSearchSuggestions(false);
                      }}
                      className="flex-1 min-w-0 text-right space-y-0.5"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-[11px] font-extrabold">
                          #{st.student_code}
                        </span>
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {st.full_name}
                        </span>
                        {isOther && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                            تعويض من: {st.group_name}
                          </span>
                        )}
                        {existingRec?.status === 'present' && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold">
                            حاضر اليوم ✓
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 font-bold">
                        <span>المجموعة: {st.group_name}</span>
                        <span>·</span>
                        <span className={rem === 0 ? 'text-emerald-600' : 'text-amber-600'}>
                          {rem === 0 ? `مكتمل الأسبوع (${req}/${req})` : `المتبقي: ${rem} من ${req} حصص`}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await handleMark(st, 'present');
                        setShowSearchSuggestions(false);
                        setSearchQuery('');
                      }}
                      className={`shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold transition active:scale-95 ${
                        existingRec?.status === 'present'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                      <span>{existingRec?.status === 'present' ? 'تم التحضير' : 'تحضير فوري'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* When search is empty: show Incomplete Week Students if toggled, OR recordedStudentsToday */}
      {!searchQuery.trim() ? (
        showIncompleteWeekList ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70">
              <div>
                <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900 dark:text-amber-200">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    الطلبة الذين لديهم حصص متبقية من الأسبوع ({incompleteWeekStudents.length} طالب)
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                  كل الطلبة الذين لم يكملوا العدد المطلوب للمجموعة ({groupRequiredSessions} حصص أسبوعياً) حتى الآن
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIncompleteWeekList(false)}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs font-extrabold text-amber-800 dark:text-amber-300 hover:bg-amber-100/60 transition"
              >
                رجوع لقائمة حضور اليوم
              </button>
            </div>

            {incompleteWeekStudents.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-emerald-300 dark:border-emerald-800 p-8 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <p className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                  جميع طلبة هذه المجموعة أكملوا العدد المطلوب للأسبوع ({groupRequiredSessions} حصص) ✓
                </p>
                <p className="text-xs text-slate-500">
                  لا يوجد أي طالب متبقٍّ عليه حصص في هذه المجموعة خلال الأسبوع الحالي.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {incompleteWeekStudents.map(renderStudentCard)}
              </div>
            )}
          </div>
        ) : recordedStudentsToday.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
            <Search className="w-8 h-8 text-teal-600/70 mx-auto" />
            <p className="text-sm font-extrabold text-slate-800 dark:text-slate-200">
              لم يتم تحضير أي طالب في هذه الحصة بعد
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              اكتب اسم الطالب أو كوده في خانة البحث لتظهر لك الاقتراحات فوراً، أو امسح الباركود، وسيظهر كل طالب يتم تحضيره تلقائياً هنا مع تحديث حصصه المتبقية.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>الطلاب الذين تم تحضيرهم / تسجيلهم اليوم ({recordedStudentsToday.length})</span>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                الطلاب غير المسجلين مخفيون — استخدم البحث لإظهار أي طالب وتحضيره
              </span>
            </div>

            <div className="space-y-3">
              {recordedStudentsToday.map(renderStudentCard)}
            </div>
          </div>
        )
      ) : (
        <div className="space-y-4">
          {/* Attendance & Weekly Progress Filter Tabs (when searching) */}
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100 dark:bg-slate-800/80 rounded-2xl">
            <button
              type="button"
              onClick={() => setFilterTab('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                filterTab === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              الكل ({studentsWithRecords.length})
            </button>

            <button
              type="button"
              onClick={() => setFilterTab('present')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                filterTab === 'present'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
              }`}
            >
              الحاضرين ({counts.totalPresent})
            </button>

            <button
              type="button"
              onClick={() => setFilterTab('absent')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                filterTab === 'absent'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50'
              }`}
            >
              الغائبين ({counts.totalAbsent})
            </button>

            <button
              type="button"
              onClick={() => setFilterTab('incomplete_week')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold transition ${
                filterTab === 'incomplete_week'
                  ? 'bg-amber-600 text-white shadow-xs ring-2 ring-amber-400'
                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 hover:bg-amber-200'
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>غير مكتملين الأسبوع ({incompleteWeekCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setFilterTab('completed_week')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                filterTab === 'completed_week'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>أكملوا حصص الأسبوع ({completedWeekCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setFilterTab('uncompensated')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                filterTab === 'uncompensated'
                  ? 'bg-red-700 text-white shadow-xs'
                  : 'text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50'
              }`}
            >
              <span>غائب ولم يعوض ({uncompensatedCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setFilterTab('unmarked')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                filterTab === 'unmarked'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              لم يُسجل اليوم ({counts.totalUnmarked})
            </button>
          </div>

          {/* Cross-Group Pickup Results (students from other groups matching search) */}
          {crossGroupSearchMatches.length > 0 && (
            <div className="bg-teal-50/70 dark:bg-teal-950/30 rounded-2xl border border-teal-200 dark:border-teal-800 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-extrabold text-teal-900 dark:text-teal-200">
                <span className="flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-teal-600" />
                  <span>طلاب من مجموعات أخرى — يمكنك تحضيرهم الآن في هذه الحصة للتعويض ({crossGroupSearchMatches.length})</span>
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {crossGroupSearchMatches.slice(0, 8).map((st) => {
                  const weekInfo = weeklyCompensations[st.id];
                  const req = weekInfo?.requiredSessions ?? (st.group_weekly_days_count || 2);
                  const attended = weekInfo?.attendedCount ?? 0;
                  const rem = weekInfo?.remainingSessions ?? req;
                  return (
                    <div
                      key={st.id}
                      className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 p-3 rounded-xl border border-teal-200/70 dark:border-teal-800/70"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-lg bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300">
                            #{st.student_code}
                          </span>
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            {st.full_name}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 break-words leading-snug">
                          مجموعته الأساسية: {st.group_name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            المطلوب: {req} · حضر: {attended}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md ${
                              rem === 0
                                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {rem === 0 ? 'مكتمل الأسبوع ✓' : `المتبقي المطلوب: ${rem}`}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleMark(st, 'present')}
                        className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition active:scale-95"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                        <span>تحضير هنا (تعويض)</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Matching Students List in Selected Group / Visiting Today */}
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              جاري تحميل نتائج البحث...
            </div>
          ) : filteredList.length === 0 && crossGroupSearchMatches.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
              لا توجد نتائج مطابقة لبحثك "{searchQuery}".
            </div>
          ) : filteredList.length === 0 ? null : (
            <div className="space-y-3">
              {filteredList.map(renderStudentCard)}
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              {confirmDialog.title}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {confirmDialog.message}
            </p>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => confirmDialog.onConfirm()}
                className={`flex-1 py-2.5 px-4 rounded-xl text-white font-bold text-xs shadow-sm transition ${
                  confirmDialog.confirmTone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Attendance Details (Time, Homework, Notes) */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                تعديل تفاصيل الحضور للطالب
              </h3>
              <button
                onClick={() => setEditingItem(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 font-bold">
              الطالب: {editingItem.student.full_name} (#{editingItem.student.student_code})
            </p>

            {/* Time */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                تعديل وقت الحضور الدقيق (HH:mm:ss):
              </label>
              <input
                inputMode="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                type="text"
                value={customTime}
                onChange={(e) => setCustomTime(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
              />
            </div>

            {/* Homework Status */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                حالة أداء الواجب المنزلي:
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'completed', label: 'تم بالكامل' },
                  { id: 'partial', label: 'أداء جزئي' },
                  { id: 'not_completed', label: 'لم يقم به' },
                ].map((hw) => (
                  <button
                    key={hw.id}
                    type="button"
                    onClick={() => setHomeworkStatus(hw.id as any)}
                    className={`py-2 text-xs font-semibold rounded-xl border transition ${
                      homeworkStatus === hw.id
                        ? 'bg-teal-50 border-teal-600 text-teal-800 font-bold dark:bg-teal-950/60 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {hw.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Teacher observations */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                ملاحظات المدرس خلال الحصة:
              </label>
              <textarea
                inputMode="text"
                autoComplete="on"
                autoCorrect="on"
                autoCapitalize="sentences"
                spellCheck={true}
                rows={2}
                value={teacherNotes}
                onChange={(e) => setTeacherNotes(e.target.value)}
                placeholder="مثال: قلة تركيز، عدم إحضار الكشكول، تفوق ومشاركة نموذجية..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={async () => {
                  await handleMark(
                    editingItem.student,
                    'present',
                    customTime,
                    homeworkStatus,
                    teacherNotes
                  );
                  setEditingItem(null);
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-teal-700 text-white font-bold text-xs hover:bg-teal-800 shadow-sm transition"
              >
                حفظ التعديلات
              </button>
              <button
                onClick={() => setEditingItem(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 text-slate-600 text-xs font-medium"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Homework (الواجب) Selection Menu — 3 choices */}
      {homeworkModalItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setHomeworkModalItem(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-right"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    الواجب
                  </h3>
                  <p className="text-[11px] font-bold text-slate-500">
                    {homeworkModalItem.student.full_name} (#{homeworkModalItem.student.student_code})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHomeworkModalItem(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {HOMEWORK_MENU_OPTIONS.map((opt) => {
                const currentHw =
                  homeworkModalItem.record?.homework_status &&
                  homeworkModalItem.record.homework_status !== 'none'
                    ? homeworkModalItem.record.homework_status
                    : 'completed';
                const isSelected = currentHw === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      handleSelectHomeworkStatus(homeworkModalItem, opt.id, opt.label)
                    }
                    className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-extrabold transition active:scale-[0.98] ${opt.badgeClass} ${
                      isSelected ? 'ring-2 ring-slate-400/50 dark:ring-slate-500/60' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.dotClass}`} />
                      <span>{opt.label}</span>
                    </span>
                    {isSelected && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Word Recitation (التسميع) Selection Menu — 3 choices */}
      {recitationModalItem &&
        canShowWordRecitation(activeGroupObj?.subject, recitationModalItem.student.group_subject) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setRecitationModalItem(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-right"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    التسميع
                  </h3>
                  <p className="text-[11px] font-bold text-slate-500">
                    {recitationModalItem.student.full_name} (#{recitationModalItem.student.student_code})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRecitationModalItem(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {WORD_RECITATION_MENU_OPTIONS.map((opt) => {
                const currentRecitation = parseAttendanceFlagState(
                  recitationModalItem.record?.teacher_notes
                ).recitation;
                const effectiveCurrent =
                  currentRecitation === 'none' ? 'completed' : currentRecitation;
                const isSelected = effectiveCurrent === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      handleSelectWordRecitation(recitationModalItem, opt.id, opt.label)
                    }
                    className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-extrabold transition active:scale-[0.98] ${opt.badgeClass} ${
                      isSelected ? 'ring-2 ring-indigo-500/40' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.dotClass}`} />
                      <span>{opt.label}</span>
                    </span>
                    {isSelected && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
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
            loadAttendance(true);
          }}
          onClose={() => setPaymentStudent(null)}
        />
      )}

      {/* Bulk WhatsApp Dispatch Modal */}
      {bulkDispatchModal && (
        <WhatsAppBulkDispatcherModal
          isOpen={!!bulkDispatchModal}
          onClose={() => setBulkDispatchModal(null)}
          title={
            bulkDispatchModal.targetType === 'present'
              ? 'إرسال إشعارات الحضور لكل الطلاب اليوم'
              : 'إرسال إشعارات الغياب لكل الطلاب اليوم'
          }
          subtitle={
            bulkDispatchModal.items.length > 0
              ? `المجموعة الحالية: ${bulkDispatchModal.items.length} طالب · كل المجموعات: ${bulkDispatchModal.allGroupsItems.length} طالب · تاريخ الحصة: ${lessonDate}`
              : `كل المجموعات: ${bulkDispatchModal.allGroupsItems.length} طالب · تاريخ الحصة: ${lessonDate}`
          }
          messageType={bulkDispatchModal.targetType === 'present' ? 'attendance' : 'absence'}
          items={bulkDispatchModal.items}
          allGroupsItems={bulkDispatchModal.allGroupsItems}
          availableGroups={groups.map((g) => ({ id: g.id, name: g.name }))}
        />
      )}

      {/* Camera Barcode & QR Scanner Modal */}
      {isCameraScannerOpen && (
        <CameraBarcodeScannerModal
          isOpen={isCameraScannerOpen}
          onClose={() => setIsCameraScannerOpen(false)}
          groupId={activeGroupId}
          groupName={activeGroupObj?.name || 'المجموعة الحالية'}
          groupSubject={activeGroupObj?.subject}
          centerId={activeCenterId}
          centerName={centers.find((c) => c.id === activeCenterId)?.name}
          lessonDate={lessonDate}
          studentsInGroup={studentsWithRecords.map((item) => item.student)}
          allActiveStudents={allActiveStudents}
          onAttendanceUpdated={() => loadAttendance(true)}
        />
      )}

      {/* Modal: Export Scope Selection (All Months vs Specific Months) */}
      <ExportMonthSelectionModal
        isOpen={exportModalOpen}
        title={
          exportModalFormat === 'pdf'
            ? 'تصدير سجل الحضور والغياب (PDF)'
            : 'تصدير سجل الحضور والغياب (Excel)'
        }
        exportFormat={exportModalFormat}
        totalRecordsCount={exportCandidateRows.length}
        totalSummaryText="تصدير كافة سجلات الحضور والغياب المسجلة بالبرنامج"
        monthItems={attendanceExportMonthItems}
        scope={exportScope}
        onScopeChange={setExportScope}
        selectedMonths={exportSelectedMonths}
        onToggleMonth={(m) =>
          setExportSelectedMonths((prev) =>
            prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
          )
        }
        onSelectAllMonths={() =>
          setExportSelectedMonths(attendanceExportMonthItems.map((m) => m.month))
        }
        onClearMonths={() => setExportSelectedMonths([])}
        onConfirm={handleConfirmAttendanceExport}
        onClose={() => setExportModalOpen(false)}
        isExporting={exportingType !== null}
      />

      {/* Modal: Pre-Import Scope Prompt */}
      <ImportScopePromptModal
        isOpen={importPromptOpen}
        title="تحميل واستيراد سجل الحضور والغياب (Excel)"
        description="اختر هل تريد استعادة كل البيانات أم شهور معينة من ملف Excel"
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
        onProceedPickFile={handleProceedAttendanceImportPickFile}
        onClose={() => setImportPromptOpen(false)}
      />

      {/* Modal: Excel Bulk Import Preview & Direct Save */}
      {excelImportPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-4xl my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-teal-50 dark:bg-teal-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    مراجعة واستعادة سجل الحضور والغياب من ملف Excel
                  </h3>
                  <span className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold block truncate max-w-xs sm:max-w-md">
                    الملف: {excelImportPreview.fileName} · إجمالي السجلات المستخرجة: {excelImportPreview.rows.length} سجل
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
                    عند وجود سجل حضور لنفس الطالب في نفس اليوم والمجموعة:
                  </label>
                  <ModernSelect
                    title="عند وجود سجل حضور مسبق"
                    value={importDuplicateMode}
                    onChange={(val) => setImportDuplicateMode(val as any)}
                    triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    options={[
                      {
                        value: 'update_existing',
                        label: 'تحديث السجل بالبيانات المستوردة وتسجيل الجديد (موصى به)',
                      },
                      {
                        value: 'skip_existing',
                        label: 'تخطي السجلات المسجلة مسبقاً وإضافة الجديد فقط',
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
                    إنشاء أي طالب أو مجموعة أو سنتر موجود بالملف وغير مسجل بالنظام تلقائياً (لاستعادة كل البيانات كاملة)
                  </span>
                </label>
              </div>

              <ImportMonthScopeSelector
                monthItems={attendanceImportMonthItems}
                scope={importMonthScope}
                onScopeChange={setImportMonthScope}
                selectedMonths={importSelectedMonths}
                onToggleMonth={(m) =>
                  setImportSelectedMonths((prev) =>
                    prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
                  )
                }
                onSelectAllMonths={() =>
                  setImportSelectedMonths(attendanceImportMonthItems.map((m) => m.month))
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
                        <th className="p-2.5 text-center">التاريخ</th>
                        <th className="p-2.5 text-center">الوقت</th>
                        <th className="p-2.5 text-center">الكود</th>
                        <th className="p-2.5">اسم الطالب</th>
                        <th className="p-2.5">المجموعة</th>
                        <th className="p-2.5 text-center">الحالة</th>
                        <th className="p-2.5 text-center">الواجب</th>
                        <th className="p-2.5">ملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredImportRows.slice(0, 150).map((row, i) => (
                        <tr key={`${row.rowNumber}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-2 text-center text-slate-400 font-mono">{i + 1}</td>
                          <td className="p-2 text-center font-mono" dir="ltr">
                            {row.lesson_date}
                          </td>
                          <td className="p-2 text-center font-mono text-slate-500" dir="ltr">
                            {row.attendance_time || 'تلقائي'}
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
                          <td className="p-2 text-center font-extrabold">
                            <span
                              className={
                                row.status === 'present'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {row.status === 'present' ? 'حاضر' : 'غائب'}
                            </span>
                          </td>
                          <td className="p-2 text-center text-slate-600 dark:text-slate-300">
                            {HOMEWORK_LABELS[row.homework_status] || row.homework_status}
                          </td>
                          <td className="p-2 text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                            {row.teacher_notes || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredImportRows.length === 0 && (
                  <div className="px-3 py-6 text-center text-xs font-bold text-amber-700 dark:text-amber-300">
                    لا توجد سجلات حضور مطابقة للشهور المحددة. اختر شهراً واحداً على الأقل أعلاه.
                  </div>
                )}
                {filteredImportRows.length > 150 && (
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 text-[11px] font-bold text-slate-500 text-center border-t border-slate-200 dark:border-slate-700">
                    يتم عرض أول 150 سجل للمعاينة — سيتم تسجيل جميع السجلات المحددة ({filteredImportRows.length} سجل) عند الضغط على استعادة وتسجيل.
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
                <span>استعادة وتسجيل ({filteredImportRows.length} سجل)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Live Registration Timer Panel */}
      {importTimerModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-teal-200 dark:border-teal-800 text-center space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="w-16 h-16 rounded-2xl bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 mx-auto flex items-center justify-center">
              <Clock className="w-8 h-8 animate-spin" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                البرنامج يسجل البيانات الآن
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                جاري استعادة وتسجيل ({importTimerModal.totalRows}) سجل حضور وغياب وحفظها بشكل دائم على جهازك...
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
