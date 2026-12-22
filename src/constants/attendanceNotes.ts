/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Canonical attendance behavior/note flags stored inside attendance_records.teacher_notes.
 * Shared by AttendanceView, CameraBarcodeScannerModal, WhatsAppCenterView,
 * StudentReportView, and pdfService so manual marking, bulk marking, QR/barcode scanning,
 * WhatsApp attendance messages, and exported student reports all stay strictly consistent.
 */

export type WordRecitationStatus = 'completed' | 'partial' | 'not_memorized' | 'none';
export type PreparationStatus = 'none' | 'studied' | 'unprepared';
export type HomeworkStatus = 'completed' | 'partial' | 'not_completed' | 'none';

export const TOOLS_COMPLETE_NOTE = 'أتى بأدواته كاملة';
export const TOOLS_MISSING_NOTE = 'لم يأتي بأدواته كاملة';

export const FOCUS_COMPLETE_NOTE = 'أعطى التركيز الكامل لحصته';
export const FOCUS_LOW_NOTE = 'لم يعطِ التركيز الكامل لحصته';

export const EXCELLENCE_NOTE =
  'الطالب قدم تفاعلاً ومشاركة ممتازة ونموذجية استحق عليها التقدير 🌟👏.';

export const PREP_NONE_NOTE = 'لم يكن هناك تحضير';
export const PREP_STUDIED_NOTE = 'الطالب ذاكر حصته السابقة';
export const UNPREPARED_NOTE = 'لم يذاكر الحصة السابقة';

export const HW_NONE_NOTE = 'لم يكن هناك واجب';
export const HW_COMPLETED_NOTE = 'تم إنجازه بالكامل';
export const HW_PARTIAL_NOTE = 'أداء جزئي';
export const HW_NOT_COMPLETED_NOTE = 'لم يؤدي واجبه';

export const DEFAULT_NO_RECITATION_NOTE = 'لم يكن هناك تسميع';

export interface HomeworkOption {
  id: Exclude<HomeworkStatus, 'none'>;
  label: string;
  noteText: string;
  isAlert: boolean;
  dotClass: string;
  badgeClass: string;
}

export const HOMEWORK_MENU_OPTIONS: readonly HomeworkOption[] = [
  {
    id: 'completed',
    label: HW_COMPLETED_NOTE,
    noteText: HW_COMPLETED_NOTE,
    isAlert: false,
    badgeClass:
      'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800 dark:bg-slate-800/70 dark:hover:bg-slate-800 dark:border-slate-700 dark:text-slate-100',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
  },
  {
    id: 'partial',
    label: HW_PARTIAL_NOTE,
    noteText: HW_PARTIAL_NOTE,
    isAlert: true,
    badgeClass:
      'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800 dark:bg-slate-800/70 dark:hover:bg-slate-800 dark:border-slate-700 dark:text-slate-100',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
  },
  {
    id: 'not_completed',
    label: HW_NOT_COMPLETED_NOTE,
    noteText: HW_NOT_COMPLETED_NOTE,
    isAlert: true,
    badgeClass:
      'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800 dark:bg-slate-800/70 dark:hover:bg-slate-800 dark:border-slate-700 dark:text-slate-100',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
  },
] as const;

export function getHomeworkLabel(status?: string | null): string {
  switch (status) {
    case 'completed':
      return HW_COMPLETED_NOTE;
    case 'partial':
      return HW_PARTIAL_NOTE;
    case 'not_completed':
      return HW_NOT_COMPLETED_NOTE;
    case 'none':
      return HW_NONE_NOTE;
    default:
      return HW_NONE_NOTE;
  }
}

export interface WordRecitationOption {
  id: WordRecitationStatus;
  label: string;
  noteText: string;
  isAlert: boolean;
  dotClass: string;
  badgeClass: string;
}

export const WORD_RECITATION_OPTIONS: readonly WordRecitationOption[] = [
  {
    id: 'completed',
    label: 'أتم التسميع',
    noteText: 'أتم التسميع',
    isAlert: false,
    badgeClass:
      'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-900 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 dark:border-emerald-800 dark:text-emerald-200',
    dotClass: 'bg-emerald-600',
  },
  {
    id: 'partial',
    label: 'لم يذاكر تسميعه جيداً',
    noteText: 'لم يذاكر تسميعه جيداً',
    isAlert: true,
    badgeClass:
      'bg-red-50 hover:bg-red-100 border-red-200 text-red-900 dark:bg-red-950/50 dark:hover:bg-red-900/60 dark:border-red-800 dark:text-red-200',
    dotClass: 'bg-red-600',
  },
  {
    id: 'not_memorized',
    label: 'لم يسمع كلماته',
    noteText: 'لم يسمع كلماته',
    isAlert: true,
    badgeClass:
      'bg-red-50 hover:bg-red-100 border-red-200 text-red-900 dark:bg-red-950/50 dark:hover:bg-red-900/60 dark:border-red-800 dark:text-red-200',
    dotClass: 'bg-red-700',
  },
  {
    id: 'none',
    label: 'لم يكن هناك تسميع',
    noteText: DEFAULT_NO_RECITATION_NOTE,
    isAlert: false,
    badgeClass:
      'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700 dark:bg-slate-800/70 dark:hover:bg-slate-800 dark:border-slate-700 dark:text-slate-200',
    dotClass: 'bg-slate-500',
  },
] as const;

export const WORD_RECITATION_MENU_OPTIONS: readonly WordRecitationOption[] =
  WORD_RECITATION_OPTIONS.filter((opt) => opt.id !== 'none');

const LEGACY_TOOLS_MISSING = new Set<string>([
  'الطالب لم يأتِ بأدواته كاملة',
  'لم يأتِ بأدواته كاملة',
]);

const LEGACY_TOOLS_COMPLETE = new Set<string>([
  'الطالب قد حضر بأدواته كاملة',
  'أتي بأدواته كاملة',
]);

const LEGACY_FOCUS_LOW = new Set<string>([
  'الطالب لم يعطِ التركيز الكامل في الحصة',
  'لم يعطِ التركيز الكامل في الحصة',
  'لم يعطي التركيز الكامل لحصته',
]);

const LEGACY_FOCUS_COMPLETE = new Set<string>([
  'الطالب قد أعطى تركيزه الكامل للحصة',
  'أعطي التركيز الكامل لحصته',
  'أعطى تركيزه الكامل للحصة',
]);

const LEGACY_UNPREPARED = new Set<string>([
  'الطالب قد حضر ولم يذاكر حصته السابقة',
  'ولم يذاكر حصته السابقة',
  'لم يذاكر حصته السابقة',
]);

const LEGACY_RECITATION_MAP: Record<string, WordRecitationStatus> = {
  'تسميع الكلمات: أتم التسميع': 'completed',
  'تسميع الكلمات: تسميع مقصر': 'partial',
  'تسميع الكلمات: لم يحفظ كلماته': 'not_memorized',
  'الطالب قد سمع كلماته كاملة': 'completed',
  'الطالب قد أدى أداءً جزئيًا في تسميع الكلمات': 'partial',
  'الطالب لم يسمّع': 'not_memorized',
  'لم يكن هناك تسميع للحصة': 'none',
};

const RECITATION_NOTE_BY_ID: Record<WordRecitationStatus, string> = {
  completed: WORD_RECITATION_OPTIONS[0].noteText,
  partial: WORD_RECITATION_OPTIONS[1].noteText,
  not_memorized: WORD_RECITATION_OPTIONS[2].noteText,
  none: DEFAULT_NO_RECITATION_NOTE,
};

const PREP_NOTE_BY_STATUS: Record<PreparationStatus, string> = {
  none: PREP_NONE_NOTE,
  studied: PREP_STUDIED_NOTE,
  unprepared: UNPREPARED_NOTE,
};

const KNOWN_FLAG_NOTES = new Set<string>([
  TOOLS_COMPLETE_NOTE,
  TOOLS_MISSING_NOTE,
  FOCUS_COMPLETE_NOTE,
  FOCUS_LOW_NOTE,
  EXCELLENCE_NOTE,
  PREP_NONE_NOTE,
  PREP_STUDIED_NOTE,
  UNPREPARED_NOTE,
  HW_NONE_NOTE,
  HW_COMPLETED_NOTE,
  HW_PARTIAL_NOTE,
  HW_NOT_COMPLETED_NOTE,
  DEFAULT_NO_RECITATION_NOTE,
  WORD_RECITATION_OPTIONS[0].noteText,
  WORD_RECITATION_OPTIONS[1].noteText,
  WORD_RECITATION_OPTIONS[2].noteText,
  ...LEGACY_TOOLS_MISSING,
  ...LEGACY_TOOLS_COMPLETE,
  ...LEGACY_FOCUS_LOW,
  ...LEGACY_FOCUS_COMPLETE,
  ...LEGACY_UNPREPARED,
  ...Object.keys(LEGACY_RECITATION_MAP),
]);

export interface AttendanceFlagState {
  missingTools: boolean;
  lowFocus: boolean;
  excellence: boolean;
  unprepared: boolean;
  prepStatus: PreparationStatus;
  homeworkStatus?: HomeworkStatus;
  recitation: WordRecitationStatus;
  customSegments: string[];
}

export const DEFAULT_ATTENDANCE_FLAGS: AttendanceFlagState = {
  missingTools: false,
  lowFocus: false,
  excellence: false,
  unprepared: false,
  prepStatus: 'none',
  homeworkStatus: 'none',
  recitation: 'none',
  customSegments: [],
};

function stripOptionalLabelPrefix(text: string): string {
  return text.replace(/^(الأدوات|التركيز|التحضير|الواجب|حالة الواجب|التميز|التسميع)\s*:\s*/, '').trim();
}

/**
 * Checks whether a raw teacher_notes string explicitly contains a recitation entry.
 */
export function hasRecitationNoteInText(notes?: string | null): boolean {
  if (!notes || !notes.trim()) return false;
  return notes
    .split('|')
    .map((p) => stripOptionalLabelPrefix(p.trim()))
    .some(
      (part) =>
        part === DEFAULT_NO_RECITATION_NOTE ||
        part === WORD_RECITATION_OPTIONS[0].noteText ||
        part === WORD_RECITATION_OPTIONS[1].noteText ||
        part === WORD_RECITATION_OPTIONS[2].noteText ||
        Boolean(LEGACY_RECITATION_MAP[part]) ||
        /^تسميع الكلمات\s*:/.test(part)
    ) || /(^|\|)\s*التسميع\s*:/.test(notes);
}

/**
 * Parses an attendance_records.teacher_notes string into structured toggle states
 * while preserving any custom free-text or cross-group makeup notes.
 * Fully backward-compatible with previously stored note phrasing.
 */
export function parseAttendanceFlagState(notes?: string | null): AttendanceFlagState {
  const state: AttendanceFlagState = {
    missingTools: false,
    lowFocus: false,
    excellence: false,
    unprepared: false,
    prepStatus: 'none',
    homeworkStatus: undefined,
    recitation: 'none',
    customSegments: [],
  };

  if (!notes || !notes.trim()) return state;

  const parts = notes
    .split('|')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  for (const rawPart of parts) {
    const part = stripOptionalLabelPrefix(rawPart);
    const isPrefixedTools = /^الأدوات\s*:/.test(rawPart);
    const isPrefixedFocus = /^التركيز\s*:/.test(rawPart);
    const isPrefixedPrep = /^التحضير\s*:/.test(rawPart);
    const isPrefixedHw = /^(الواجب|حالة الواجب)\s*:/.test(rawPart);
    const isPrefixedExcellence = /^التميز\s*:/.test(rawPart);
    const isPrefixedRecitation = /^التسميع\s*:/.test(rawPart);

    if (part === TOOLS_MISSING_NOTE || LEGACY_TOOLS_MISSING.has(part)) {
      state.missingTools = true;
    } else if (part === TOOLS_COMPLETE_NOTE || LEGACY_TOOLS_COMPLETE.has(part)) {
      state.missingTools = false;
    } else if (isPrefixedTools) {
      state.missingTools = part.includes('لم يأت') || part.includes('نقص');
    } else if (part === FOCUS_LOW_NOTE || LEGACY_FOCUS_LOW.has(part)) {
      state.lowFocus = true;
    } else if (part === FOCUS_COMPLETE_NOTE || LEGACY_FOCUS_COMPLETE.has(part)) {
      state.lowFocus = false;
    } else if (isPrefixedFocus) {
      state.lowFocus = part.includes('لم يعط');
    } else if (part === EXCELLENCE_NOTE || isPrefixedExcellence) {
      state.excellence = true;
    } else if (part === PREP_NONE_NOTE) {
      state.prepStatus = 'none';
      state.unprepared = false;
    } else if (part === PREP_STUDIED_NOTE) {
      state.prepStatus = 'studied';
      state.unprepared = false;
    } else if (part === UNPREPARED_NOTE || LEGACY_UNPREPARED.has(part)) {
      state.prepStatus = 'unprepared';
      state.unprepared = true;
    } else if (isPrefixedPrep) {
      if (part.includes('لم يكن هناك')) {
        state.prepStatus = 'none';
        state.unprepared = false;
      } else if (part.includes('ذاكر حصته') || part.includes('ذاكر الحصة')) {
        if (part.includes('لم يذاكر')) {
          state.prepStatus = 'unprepared';
          state.unprepared = true;
        } else {
          state.prepStatus = 'studied';
          state.unprepared = false;
        }
      } else {
        state.prepStatus = 'unprepared';
        state.unprepared = true;
      }
    } else if (isPrefixedHw || part === HW_NONE_NOTE || part === HW_COMPLETED_NOTE || part === HW_PARTIAL_NOTE || part === HW_NOT_COMPLETED_NOTE) {
      if (part.includes('لم يكن هناك')) state.homeworkStatus = 'none';
      else if (part.includes('جزئ')) state.homeworkStatus = 'partial';
      else if (part.includes('لم يؤدي') || part.includes('لم يقم') || part.includes('لم ينجز')) {
        state.homeworkStatus = 'not_completed';
      } else {
        state.homeworkStatus = 'completed';
      }
    } else if (part === DEFAULT_NO_RECITATION_NOTE) {
      state.recitation = 'none';
    } else if (part === WORD_RECITATION_OPTIONS[0].noteText) {
      state.recitation = 'completed';
    } else if (part === WORD_RECITATION_OPTIONS[1].noteText) {
      state.recitation = 'partial';
    } else if (part === WORD_RECITATION_OPTIONS[2].noteText) {
      state.recitation = 'not_memorized';
    } else if (LEGACY_RECITATION_MAP[part]) {
      state.recitation = LEGACY_RECITATION_MAP[part];
    } else if (/^تسميع الكلمات\s*:/.test(part) || isPrefixedRecitation) {
      if (part.includes('أتم') || part.includes('كامل')) state.recitation = 'completed';
      else if (part.includes('مقصر') || part.includes('جزئ') || part.includes('لم يذاكر')) {
        state.recitation = 'partial';
      } else if (part.includes('لم يكن هناك')) state.recitation = 'none';
      else state.recitation = 'not_memorized';
    } else if (!KNOWN_FLAG_NOTES.has(part)) {
      state.customSegments.push(rawPart);
    }
  }

  return state;
}

/**
 * Composes canonical teacher_notes string stored in SQLite attendance_records.teacher_notes.
 * Always writes الأدوات، التركيز، التحضير، الواجب، والتسميع with exact defaults when toggles are off.
 */
export function composeAttendanceNotes(
  state: AttendanceFlagState,
  options: {
    includeRecitation: boolean;
    homeworkStatus?: HomeworkStatus;
    alwaysIncludeRecitationDefault?: boolean;
  }
): string {
  const segments: string[] = [...state.customSegments.filter((s) => s.trim().length > 0)];

  segments.push(state.missingTools ? TOOLS_MISSING_NOTE : TOOLS_COMPLETE_NOTE);
  segments.push(state.lowFocus ? FOCUS_LOW_NOTE : FOCUS_COMPLETE_NOTE);

  const effectivePrep: PreparationStatus =
    state.prepStatus || (state.unprepared ? 'unprepared' : 'none');
  segments.push(`التحضير: ${PREP_NOTE_BY_STATUS[effectivePrep]}`);

  const effectiveHw: HomeworkStatus =
    options.homeworkStatus ?? state.homeworkStatus ?? 'none';
  segments.push(`الواجب: ${getHomeworkLabel(effectiveHw)}`);

  if (state.excellence) {
    segments.push(EXCELLENCE_NOTE);
  }

  if (options.includeRecitation || options.alwaysIncludeRecitationDefault) {
    const recText = options.includeRecitation
      ? RECITATION_NOTE_BY_ID[state.recitation] || DEFAULT_NO_RECITATION_NOTE
      : DEFAULT_NO_RECITATION_NOTE;
    segments.push(`التسميع: ${recText}`);
  }

  return segments.join(' | ');
}

export function getWordRecitationOption(status: WordRecitationStatus): WordRecitationOption {
  return (
    WORD_RECITATION_OPTIONS.find((opt) => opt.id === status) || WORD_RECITATION_OPTIONS[3]
  );
}

export interface AttendanceStructuredDetails {
  toolsLabel: string;
  toolsIsAlert: boolean;
  focusLabel: string;
  focusIsAlert: boolean;
  preparationLabel: string;
  preparationStatus: PreparationStatus;
  preparationIsAlert: boolean;
  homeworkLabel: string | null;
  excellenceLabel: string | null;
  recitationLabel: string;
  recitationStatus: WordRecitationStatus;
  hasRecitationNote: boolean;
  customNotes: string[];
}

/**
 * Breaks a record's teacher_notes into structured per-field labels for
 * WhatsApp messages, StudentReportView UI, and exported PDF reports.
 */
export function getAttendanceStructuredDetails(
  notes?: string | null,
  options?: { includeRecitationDefault?: boolean }
): AttendanceStructuredDetails {
  const parsed = parseAttendanceFlagState(notes);
  const effectivePrep: PreparationStatus =
    parsed.prepStatus || (parsed.unprepared ? 'unprepared' : 'none');
  const hasRecitationNote =
    Boolean(options?.includeRecitationDefault) || hasRecitationNoteInText(notes);

  return {
    toolsLabel: parsed.missingTools ? TOOLS_MISSING_NOTE : TOOLS_COMPLETE_NOTE,
    toolsIsAlert: parsed.missingTools,
    focusLabel: parsed.lowFocus ? FOCUS_LOW_NOTE : FOCUS_COMPLETE_NOTE,
    focusIsAlert: parsed.lowFocus,
    preparationLabel: PREP_NOTE_BY_STATUS[effectivePrep],
    preparationStatus: effectivePrep,
    preparationIsAlert: effectivePrep === 'unprepared',
    homeworkLabel:
      parsed.homeworkStatus !== undefined ? getHomeworkLabel(parsed.homeworkStatus) : null,
    excellenceLabel: parsed.excellence ? EXCELLENCE_NOTE : null,
    recitationLabel: RECITATION_NOTE_BY_ID[parsed.recitation] || DEFAULT_NO_RECITATION_NOTE,
    recitationStatus: parsed.recitation,
    hasRecitationNote,
    customNotes: parsed.customSegments,
  };
}

/**
 * Formats the multi-line structured WhatsApp bullet lines for attendance notes.
 */
export function formatAttendanceNotesLinesForWhatsApp(
  notes?: string | null,
  options?: { includeRecitation?: boolean; omitHomeworkLine?: boolean }
): string {
  const details = getAttendanceStructuredDetails(notes, {
    includeRecitationDefault: Boolean(options?.includeRecitation),
  });
  const lines: string[] = [
    `▫️ الأدوات: ${details.toolsLabel}`,
    `▫️ التركيز: ${details.focusLabel}`,
    `▫️ التحضير: ${details.preparationLabel}`,
  ];
  if (!options?.omitHomeworkLine && details.homeworkLabel) {
    lines.push(`▫️ الواجب: ${details.homeworkLabel}`);
  }
  if (details.excellenceLabel) {
    lines.push(`▫️ التميز: ${details.excellenceLabel}`);
  }
  lines.push(`▫️ التسميع: ${details.recitationLabel}`);
  if (details.customNotes.length > 0) {
    lines.push(`▫️ ملاحظات إضافية: ${details.customNotes.join(' - ')}`);
  }
  return lines.join('\n');
}

/**
 * Formats the complete structured attendance block for WhatsApp attendance messages.
 */
export function formatAttendanceDetailsForWhatsApp(params: {
  homeworkLabel: string;
  notes?: string | null;
  includeRecitation?: boolean;
}): string {
  const lines: string[] = [
    `▫️ الواجب: ${params.homeworkLabel}`,
    formatAttendanceNotesLinesForWhatsApp(params.notes, {
      includeRecitation: params.includeRecitation,
      omitHomeworkLine: true,
    }),
  ];
  return lines.join('\n');
}

export interface StudentAttendanceNotesSummary {
  presentSessions: number;
  toolsCompleteCount: number;
  missingToolsCount: number;
  focusCompleteCount: number;
  lowFocusCount: number;
  unpreparedCount: number;
  excellenceCount: number;
  hasRecitationRecords: boolean;
  recitationCompletedCount: number;
  recitationPartialCount: number;
  recitationNotMemorizedCount: number;
  lateSessionsCount: number;
  totalLateMinutes: number;
}

/**
 * Aggregates monthly attendance note flags and lateness minutes across present records for student reports.
 */
export function summarizeStudentAttendanceNotes(
  records: Array<{ status?: string; teacher_notes?: string | null; late_minutes?: number | null }>
): StudentAttendanceNotesSummary {
  const summary: StudentAttendanceNotesSummary = {
    presentSessions: 0,
    toolsCompleteCount: 0,
    missingToolsCount: 0,
    focusCompleteCount: 0,
    lowFocusCount: 0,
    unpreparedCount: 0,
    excellenceCount: 0,
    hasRecitationRecords: false,
    recitationCompletedCount: 0,
    recitationPartialCount: 0,
    recitationNotMemorizedCount: 0,
    lateSessionsCount: 0,
    totalLateMinutes: 0,
  };

  for (const rec of records || []) {
    if (rec.status !== 'present') continue;
    summary.presentSessions += 1;
    const details = getAttendanceStructuredDetails(rec.teacher_notes);
    if (details.toolsIsAlert) summary.missingToolsCount += 1;
    else summary.toolsCompleteCount += 1;

    if (details.focusIsAlert) summary.lowFocusCount += 1;
    else summary.focusCompleteCount += 1;

    if (details.preparationIsAlert) summary.unpreparedCount += 1;
    if (details.excellenceLabel) summary.excellenceCount += 1;

    if (details.hasRecitationNote) {
      summary.hasRecitationRecords = true;
      if (details.recitationStatus === 'completed') summary.recitationCompletedCount += 1;
      else if (details.recitationStatus === 'partial') summary.recitationPartialCount += 1;
      else if (details.recitationStatus === 'not_memorized') {
        summary.recitationNotMemorizedCount += 1;
      }
    }

    const lateMins =
      rec.late_minutes !== null && rec.late_minutes !== undefined
        ? Math.max(0, Math.round(Number(rec.late_minutes) || 0))
        : 0;
    if (lateMins > 0) {
      summary.lateSessionsCount += 1;
      summary.totalLateMinutes += lateMins;
    }
  }

  return summary;
}

const ARABIC_WEEKDAY_NAMES = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

function normalizeArabicDigits(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeArabicDayKey(raw: string): string {
  return (raw || '').replace(/[أإآ]/g, 'ا').trim();
}

/**
 * Parses 12-hour (e.g. "06:55 PM", "6:55 م") or 24-hour (e.g. "18:55", "09:30:00")
 * time strings into minutes since midnight. Returns null if unparseable.
 */
export function parseFlexibleTimeToMinutes(timeStr?: string | null): number | null {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const clean = normalizeArabicDigits(timeStr)
    .replace(/صباحاً|صباحا/gi, 'AM')
    .replace(/مساءً|مساء/gi, 'PM')
    .replace(/(^|[\s\d:])ص(?=$|\s|\.)/g, '$1 AM')
    .replace(/(^|[\s\d:])م(?=$|\s|\.)/g, '$1 PM')
    .trim();

  const match = clean.match(/(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*\d{1,2})?\s*(AM|PM)?/i);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3] ? match[3].toUpperCase() : null;

  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || minutes < 0 || minutes > 59) {
    return null;
  }

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'AM') {
      if (hours === 12) hours = 0;
    } else if (meridiem === 'PM') {
      if (hours !== 12) hours += 12;
    }
  } else {
    if (hours < 0 || hours > 23) return null;
  }

  return hours * 60 + minutes;
}

export function getArabicWeekdayFromIsoDate(lessonDate?: string | null): string | null {
  if (!lessonDate || !/^\d{4}-\d{2}-\d{2}$/.test(lessonDate.trim())) return null;
  const [y, m, d] = lessonDate.trim().split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return null;
  return ARABIC_WEEKDAY_NAMES[dt.getDay()] || null;
}

/**
 * Resolves the group's scheduled lesson start time for a specific YYYY-MM-DD lesson date,
 * preferring a weekday-specific entry in day_schedules before falling back to start_time.
 */
export function resolveGroupStartTimeForDate(
  group:
    | {
        start_time?: string | null;
        day_schedules?: string | Record<string, { start_time?: string; end_time?: string }> | null;
      }
    | null
    | undefined,
  lessonDate?: string | null
): string | null {
  if (!group) return null;

  const weekday = getArabicWeekdayFromIsoDate(lessonDate);
  if (weekday && group.day_schedules) {
    let parsedSchedules: Record<string, { start_time?: string; end_time?: string }> | null = null;
    if (typeof group.day_schedules === 'string') {
      try {
        const obj = JSON.parse(group.day_schedules);
        if (obj && typeof obj === 'object') parsedSchedules = obj;
      } catch {
        parsedSchedules = null;
      }
    } else if (typeof group.day_schedules === 'object') {
      parsedSchedules = group.day_schedules;
    }

    if (parsedSchedules) {
      if (parsedSchedules[weekday]?.start_time) {
        return String(parsedSchedules[weekday].start_time);
      }
      const targetNorm = normalizeArabicDayKey(weekday);
      for (const [k, val] of Object.entries(parsedSchedules)) {
        if (normalizeArabicDayKey(k) === targetNorm && val?.start_time) {
          return String(val.start_time);
        }
      }
    }
  }

  return group.start_time ? String(group.start_time) : null;
}

/**
 * Calculates student lateness directly from the group's original lesson start time
 * (no grace deduction). Returns 0 for absent students, early/on-time arrivals, or missing times.
 */
export function calculateStudentLateMinutes(
  attendanceTime: string | null | undefined,
  scheduledStartTime: string | null | undefined,
  status: 'present' | 'absent' = 'present'
): number {
  if (status !== 'present') return 0;
  const arrivalMins = parseFlexibleTimeToMinutes(attendanceTime);
  const startMins = parseFlexibleTimeToMinutes(scheduledStartTime);
  if (arrivalMins === null || startMins === null) return 0;
  return Math.max(0, arrivalMins - startMins);
}

export function formatLateMinutesLabel(
  lateMinutes: number | null | undefined,
  status: 'present' | 'absent' = 'present'
): string {
  if (status !== 'present') return '—';
  const mins =
    lateMinutes !== null && lateMinutes !== undefined && Number.isFinite(Number(lateMinutes))
      ? Math.max(0, Math.round(Number(lateMinutes)))
      : 0;
  return `${mins} دقيقة`;
}
