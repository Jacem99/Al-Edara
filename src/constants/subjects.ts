export const SUBJECT_PRESET_OPTIONS = [
  'عربي',
  'رياضه',
  'دين',
  'دراسات',
  'علوم',
  'كمبيوتر',
  'برمجه',
  'تاريخ',
  'جغرافيا',
  'أحياء',
  'كيمياء',
  'فيزياء',
  'علم نفس',
  'إنجليزي',
  'فرنساوي',
] as const;

export const OTHER_SUBJECT_OPTION = 'اسم آخر';

const ENGLISH_SUBJECT_NORMALIZED_SET = new Set([
  'انجليزي',
  'اللغه الانجليزيه',
  'english',
]);

/**
 * Normalizes a subject name for flexible matching:
 * - trims and collapses repeated whitespace
 * - strips Arabic diacritics (tashkeel) and tatweel
 * - unifies hamza forms (أ / إ / آ / ٱ -> ا), alef maqsura (ى -> ي), and ta marbuta (ة -> ه)
 * - lowercases Latin letters
 */
export function normalizeSubjectNameForMatch(value?: string | null): string {
  if (!value) return '';
  return value
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Returns true if the subject matches one of the approved English subject variants:
 * إنجليزي، انجليزي، اللغة الإنجليزية، English (with flexible spaces and minor hamza/ta-marbuta differences).
 */
export function isEnglishSubject(subject?: string | null): boolean {
  const normalized = normalizeSubjectNameForMatch(subject);
  return ENGLISH_SUBJECT_NORMALIZED_SET.has(normalized);
}

/**
 * Word recitation ("تسميع الكلمات") is allowed ONLY when BOTH conditions hold:
 * 1) The active/selected attendance group's subject is English.
 * 2) The student is actually registered in an English group in the database.
 */
export function canShowWordRecitation(
  activeGroupSubject?: string | null,
  studentGroupSubject?: string | null
): boolean {
  return isEnglishSubject(activeGroupSubject) && isEnglishSubject(studentGroupSubject);
}

/**
 * Checks whether a subject name matches one of the 15 built-in presets (ignoring extra whitespace).
 */
export function findMatchingPresetSubject(name?: string | null): string | null {
  const trimmed = (name || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  return SUBJECT_PRESET_OPTIONS.find((preset) => preset === trimmed) ?? null;
}

/**
 * Validates that a subject name is non-empty and not the literal placeholder "اسم آخر".
 */
export function validateSubjectNameInput(name?: string | null): {
  valid: boolean;
  trimmed: string;
  error?: string;
} {
  const trimmed = (name || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) {
    return { valid: false, trimmed: '', error: 'يرجى اختيار أو إدخال اسم المادة' };
  }
  if (trimmed === OTHER_SUBJECT_OPTION) {
    return {
      valid: false,
      trimmed,
      error: 'يرجى كتابة اسم المادة المخصص بدلاً من "اسم آخر"',
    };
  }
  return { valid: true, trimmed };
}
