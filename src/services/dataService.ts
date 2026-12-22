/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Al-Edara Data Services
 * All operations execute locally in SQLite
 */

import {
  dbQuery,
  dbQueryOne,
  dbRun,
  dbTransaction,
} from '../db/databaseClient';
import { hashPassword } from './passwordService';
import {
  TeacherSettings,
  SubjectItem,
  EducationalCenter,
  EducationalGroup,
  DayScheduleTime,
  Student,
  AttendanceRecord,
  PaymentRecord,
  Exam,
  ExamGrade,
  WhatsAppLog,
  WhatsAppGroupLink,
  CustomMessageTemplate,
  DashboardStats,
  StaffMember,
} from '../types';
import {
  SenderDepartmentInfo,
  applySenderDepartmentSignature,
  formatDepartmentLabel,
  getEffectiveSenderDepartment,
  getWhatsAppPickerHandler,
} from './senderDepartmentService';
import {
  DEFAULT_MESSAGE_TEMPLATES,
  normalizeAttendanceTemplate,
} from '../constants/messageTemplates';
import {
  DEFAULT_ATTENDANCE_FLAGS,
  calculateStudentLateMinutes,
  composeAttendanceNotes,
  resolveGroupStartTimeForDate,
} from '../constants/attendanceNotes';
import { canShowWordRecitation } from '../constants/subjects';
import { sound } from './soundService';

export function formatLocalDate(dt: Date = new Date()): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTodayIso(): string {
  return formatLocalDate(new Date());
}

function normalizeArabicTextForDayMatch(str: string): string {
  return (str || '').replace(/[أإآ]/g, 'ا').trim();
}

/* =========================================================================
   1. TEACHER & SYSTEM SETTINGS
   ========================================================================= */

export async function getTeacherSettings(): Promise<TeacherSettings> {
  const row = await dbQueryOne<TeacherSettings>('SELECT * FROM teachers_settings WHERE id = 1');
  if (!row) {
    throw new Error('Settings not found');
  }
  return {
    ...DEFAULT_MESSAGE_TEMPLATES,
    ...row,
    whatsapp_attendance_template: normalizeAttendanceTemplate(row.whatsapp_attendance_template),
    whatsapp_absence_template:
      row.whatsapp_absence_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_absence_template,
    whatsapp_general_template:
      row.whatsapp_general_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_general_template,
    whatsapp_report_template:
      row.whatsapp_report_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_report_template,
    whatsapp_excellence_template:
      row.whatsapp_excellence_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_excellence_template,
    whatsapp_missing_tools_template:
      row.whatsapp_missing_tools_template ||
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_missing_tools_template,
    whatsapp_complaint_template:
      row.whatsapp_complaint_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_complaint_template,
    whatsapp_group_template:
      row.whatsapp_group_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_group_template,
    whatsapp_compensation_template:
      row.whatsapp_compensation_template ||
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_compensation_template,
    whatsapp_exam_uncompleted_template:
      row.whatsapp_exam_uncompleted_template ||
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_uncompleted_template,
    whatsapp_exam_grade_template:
      row.whatsapp_exam_grade_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_grade_template,
    whatsapp_high_score_template:
      row.whatsapp_high_score_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_high_score_template,
    whatsapp_exam_codes_file_template:
      row.whatsapp_exam_codes_file_template ||
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_codes_file_template,
    whatsapp_payment_template:
      row.whatsapp_payment_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_payment_template,
    whatsapp_unpaid_months_template:
      row.whatsapp_unpaid_months_template ||
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_unpaid_months_template,
    whatsapp_qr_template:
      row.whatsapp_qr_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_qr_template,
    whatsapp_student_chat_template:
      row.whatsapp_student_chat_template ||
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_student_chat_template,
    whatsapp_center_quick_template:
      row.whatsapp_center_quick_template ||
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_center_quick_template,
    whatsapp_center_direct_template:
      row.whatsapp_center_direct_template ||
      DEFAULT_MESSAGE_TEMPLATES.whatsapp_center_direct_template,
    whatsapp_staff_chat_template:
      row.whatsapp_staff_chat_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_staff_chat_template,
  };
}

export async function updateTeacherSettings(settings: Partial<TeacherSettings>): Promise<void> {
  const current = await getTeacherSettings();
  let nextAppPassword: string | null;
  if (settings.app_password === undefined) {
    nextAppPassword = current.app_password || null;
  } else if (settings.app_password === null || settings.app_password.trim() === '') {
    nextAppPassword = null;
  } else {
    nextAppPassword = await hashPassword(settings.app_password);
  }
  const merged = {
    ...current,
    ...settings,
    app_password: nextAppPassword ?? undefined,
    updated_at: new Date().toISOString(),
  };

  await dbRun(
    `UPDATE teachers_settings SET
      teacher_name = ?,
      subject_name = ?,
      phone = ?,
      app_password = ?,
      invoice_footer = ?,
      whatsapp_attendance_template = ?,
      whatsapp_absence_template = ?,
      whatsapp_general_template = ?,
      whatsapp_report_template = ?,
      whatsapp_excellence_template = ?,
      whatsapp_missing_tools_template = ?,
      whatsapp_complaint_template = ?,
      whatsapp_group_template = ?,
      whatsapp_compensation_template = ?,
      whatsapp_exam_uncompleted_template = ?,
      whatsapp_exam_grade_template = ?,
      whatsapp_high_score_template = ?,
      whatsapp_exam_codes_file_template = ?,
      whatsapp_payment_template = ?,
      whatsapp_unpaid_months_template = ?,
      whatsapp_qr_template = ?,
      whatsapp_student_chat_template = ?,
      whatsapp_center_quick_template = ?,
      whatsapp_center_direct_template = ?,
      whatsapp_staff_chat_template = ?,
      sound_preferences = ?,
      currency_symbol = ?,
      updated_at = datetime('now', 'localtime')
    WHERE id = 1`,
    [
      merged.teacher_name,
      merged.subject_name,
      merged.phone,
      nextAppPassword,
      merged.invoice_footer,
      merged.whatsapp_attendance_template,
      merged.whatsapp_absence_template,
      merged.whatsapp_general_template,
      merged.whatsapp_report_template,
      merged.whatsapp_excellence_template || null,
      merged.whatsapp_missing_tools_template || null,
      merged.whatsapp_complaint_template || null,
      merged.whatsapp_group_template || null,
      merged.whatsapp_compensation_template || null,
      merged.whatsapp_exam_uncompleted_template || null,
      merged.whatsapp_exam_grade_template || null,
      merged.whatsapp_high_score_template || null,
      merged.whatsapp_exam_codes_file_template || null,
      merged.whatsapp_payment_template || null,
      merged.whatsapp_unpaid_months_template || null,
      merged.whatsapp_qr_template || null,
      merged.whatsapp_student_chat_template || null,
      merged.whatsapp_center_quick_template || null,
      merged.whatsapp_center_direct_template || null,
      merged.whatsapp_staff_chat_template || null,
      merged.sound_preferences || null,
      merged.currency_symbol || 'ج.م',
    ]
  );
}

export async function syncTeacherPhoneToAllCenters(teacherName: string, phone: string): Promise<void> {
  await dbRun(
    `UPDATE educational_centers SET teacher_name = ?, teacher_phone = ?`,
    [teacherName.trim(), phone.trim()]
  );
}

/* =========================================================================
   1.1 STAFF TEAM & ASSISTANTS (فريق العمل والمساعدين)
   ========================================================================= */

let cachedStaffMembers: StaffMember[] = [];

export function getCachedStaffMembers(): StaffMember[] {
  return cachedStaffMembers;
}

export async function getStaffMembers(): Promise<StaffMember[]> {
  const rows = await dbQuery<any>(
    'SELECT * FROM staff_team WHERE is_active = 1 ORDER BY department ASC, member_name ASC'
  );
  const mapped = rows.map((r) => {
    let perms: string[] = [];
    try {
      perms = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : (r.permissions || []);
    } catch {
      perms = [];
    }
    return {
      ...r,
      permissions: Array.isArray(perms) ? perms : [],
    };
  });
  cachedStaffMembers = mapped;
  return mapped;
}

export async function createStaffMember(data: {
  department: string;
  member_name: string;
  phone: string;
  password?: string;
  permissions: string[];
  notes?: string;
  is_active?: number;
}): Promise<number> {
  const permsJson = JSON.stringify(data.permissions || []);
  const hashedPassword = data.password?.trim() ? await hashPassword(data.password) : null;
  const res = await dbRun(
    `INSERT INTO staff_team (department, member_name, phone, password, permissions, notes, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
    [
      data.department.trim(),
      data.member_name.trim(),
      data.phone.trim(),
      hashedPassword,
      permsJson,
      data.notes?.trim() || null,
      data.is_active ?? 1,
    ]
  );
  await getStaffMembers();
  return res.lastInsertRowId;
}

export async function updateStaffMember(
  id: number,
  data: {
    department: string;
    member_name: string;
    phone: string;
    password?: string;
    permissions: string[];
    notes?: string;
    is_active?: number;
  }
): Promise<void> {
  const permsJson = JSON.stringify(data.permissions || []);
  let nextPassword: string | null;
  if (data.password === undefined) {
    const existing = await dbQueryOne<{ password: string | null }>(
      'SELECT password FROM staff_team WHERE id = ?',
      [id]
    );
    nextPassword = existing?.password ?? null;
  } else if (data.password.trim() === '') {
    nextPassword = null;
  } else {
    nextPassword = await hashPassword(data.password);
  }
  await dbRun(
    `UPDATE staff_team SET department = ?, member_name = ?, phone = ?, password = ?, permissions = ?, notes = ? WHERE id = ?`,
    [
      data.department.trim(),
      data.member_name.trim(),
      data.phone.trim(),
      nextPassword,
      permsJson,
      data.notes?.trim() || null,
      id,
    ]
  );
  await getStaffMembers();
}

export async function deleteStaffMember(id: number): Promise<void> {
  await dbRun('DELETE FROM staff_team WHERE id = ?', [id]);
  await getStaffMembers();
}

/* =========================================================================
   2. EDUCATIONAL CENTERS
   ========================================================================= */

export async function getCenters(): Promise<EducationalCenter[]> {
  const rows = await dbQuery<EducationalCenter>(`
    SELECT c.*, 
      (SELECT COUNT(*) FROM students s WHERE s.center_id = c.id AND s.is_archived = 0) AS student_count,
      (SELECT COUNT(*) FROM educational_groups g WHERE g.center_id = c.id AND g.is_active = 1) AS group_count
    FROM educational_centers c
    ORDER BY c.name ASC
  `);
  return rows;
}

export async function createCenter(data: {
  name: string;
  location: string;
  teacher_name?: string;
  teacher_phone?: string;
  assistant_name?: string;
  notes?: string;
}): Promise<number> {
  const res = await dbRun(
    `INSERT INTO educational_centers (name, location, teacher_name, teacher_phone, assistant_name, notes, created_at, is_active)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), 1)`,
    [
      data.name.trim(),
      data.location.trim(),
      data.teacher_name?.trim() || null,
      data.teacher_phone?.trim() || null,
      data.assistant_name?.trim() || null,
      data.notes?.trim() || null,
    ]
  );
  return res.lastInsertRowId;
}

export async function updateCenter(
  id: number,
  data: {
    name?: string;
    location?: string;
    teacher_name?: string;
    teacher_phone?: string;
    assistant_name?: string;
    notes?: string;
    is_active?: number;
  }
): Promise<void> {
  const fields: string[] = [];
  const params: any[] = [];

  if (data.name !== undefined) {
    fields.push('name = ?');
    params.push(data.name.trim());
  }
  if (data.location !== undefined) {
    fields.push('location = ?');
    params.push(data.location.trim());
  }
  if (data.teacher_name !== undefined) {
    fields.push('teacher_name = ?');
    params.push(data.teacher_name.trim() || null);
  }
  if (data.teacher_phone !== undefined) {
    fields.push('teacher_phone = ?');
    params.push(data.teacher_phone.trim() || null);
  }
  if (data.assistant_name !== undefined) {
    fields.push('assistant_name = ?');
    params.push(data.assistant_name.trim() || null);
  }
  if (data.notes !== undefined) {
    fields.push('notes = ?');
    params.push(data.notes.trim() || null);
  }
  if (data.is_active !== undefined) {
    fields.push('is_active = ?');
    params.push(data.is_active);
  }

  if (fields.length === 0) return;

  params.push(id);
  await dbRun(`UPDATE educational_centers SET ${fields.join(', ')} WHERE id = ?`, params);
}

export async function updateCenterTeacherInfo(
  centerId: number,
  teacher_name: string,
  teacher_phone: string,
  assistant_name?: string
): Promise<void> {
  await dbRun(
    `UPDATE educational_centers 
     SET teacher_name = ?, teacher_phone = ?, assistant_name = ?
     WHERE id = ?`,
    [teacher_name.trim(), teacher_phone.trim(), assistant_name?.trim() || null, centerId]
  );
}

export async function deleteCenter(id: number, force: boolean = false): Promise<{ success: boolean; message?: string; requireForce?: boolean }> {
  const studentCount = await dbQueryOne<{ count: number }>(
    'SELECT count(*) as count FROM students WHERE center_id = ?',
    [id]
  );
  const groupCount = await dbQueryOne<{ count: number }>(
    'SELECT count(*) as count FROM educational_groups WHERE center_id = ?',
    [id]
  );

  const hasItems = (studentCount && studentCount.count > 0) || (groupCount && groupCount.count > 0);

  if (hasItems && !force) {
    return {
      success: false,
      requireForce: true,
      message: `هذا السنتر يحتوي على (${groupCount?.count || 0}) مجموعات و (${studentCount?.count || 0}) طلاب. هل أنت متأكد من حذف السنتر وجميع المجموعات والطلاب والسجلات التابعة له نهائياً؟`,
    };
  }

  await dbTransaction(async (tx) => {
    await tx.run(
      'DELETE FROM whatsapp_group_links WHERE educational_group_id IN (SELECT id FROM educational_groups WHERE center_id = ?)',
      [id]
    );
    await tx.run(
      'DELETE FROM payments WHERE center_id = ? OR student_id IN (SELECT id FROM students WHERE center_id = ?)',
      [id, id]
    );
    await tx.run(
      'DELETE FROM attendance_records WHERE center_id = ? OR student_id IN (SELECT id FROM students WHERE center_id = ?)',
      [id, id]
    );
    await tx.run(
      'DELETE FROM exam_grades WHERE student_id IN (SELECT id FROM students WHERE center_id = ?) OR exam_id IN (SELECT id FROM exams WHERE center_id = ?)',
      [id, id]
    );
    await tx.run('DELETE FROM exams WHERE center_id = ?', [id]);
    await tx.run('DELETE FROM students WHERE center_id = ?', [id]);
    await tx.run('DELETE FROM educational_groups WHERE center_id = ?', [id]);
    await tx.run('DELETE FROM educational_centers WHERE id = ?', [id]);
  });

  return { success: true };
}

/* =========================================================================
   2.B. SUBJECTS MANAGEMENT (تسجيل المواد وربطها بالمجموعات)
   ========================================================================= */

export async function getSubjects(): Promise<SubjectItem[]> {
  return dbQuery<SubjectItem>('SELECT * FROM subjects ORDER BY name ASC');
}

export async function createSubject(data: { name: string; stage?: string; notes?: string }): Promise<number> {
  const cleanName = data.name.trim();
  if (!cleanName) throw new Error('يرجى كتابة اسم المادة');
  const res = await dbRun(
    'INSERT INTO subjects (name, stage, notes, created_at) VALUES (?, ?, ?, datetime("now", "localtime"))',
    [cleanName, data.stage?.trim() || null, data.notes?.trim() || null]
  );
  return res.lastInsertRowId;
}

export async function updateSubject(id: number, data: { name: string; stage?: string; notes?: string }): Promise<void> {
  const cleanName = data.name.trim();
  if (!cleanName) throw new Error('يرجى كتابة اسم المادة');
  const existing = await dbQueryOne<SubjectItem>('SELECT * FROM subjects WHERE id = ?', [id]);
  if (!existing) throw new Error('المادة غير موجودة');

  await dbTransaction(async (tx) => {
    await tx.run(
      'UPDATE subjects SET name = ?, stage = ?, notes = ? WHERE id = ?',
      [cleanName, data.stage?.trim() || null, data.notes?.trim() || null, id]
    );
    if (existing.name !== cleanName) {
      await tx.run('UPDATE educational_groups SET subject = ? WHERE subject = ?', [
        cleanName,
        existing.name,
      ]);
    }
  });
}

export async function deleteSubject(id: number, force: boolean = false): Promise<{ success: boolean; message?: string; requireForce?: boolean }> {
  const subject = await dbQueryOne<SubjectItem>('SELECT * FROM subjects WHERE id = ?', [id]);
  if (!subject) return { success: false, message: 'المادة غير موجودة' };

  const groupsWithSubject = await dbQueryOne<{ count: number }>(
    'SELECT count(*) as count FROM educational_groups WHERE subject = ?',
    [subject.name]
  );

  if (groupsWithSubject && groupsWithSubject.count > 0 && !force) {
    return {
      success: false,
      requireForce: true,
      message: `توجد (${groupsWithSubject.count}) مجموعات مرتبطة بمادة "${subject.name}". هل أنت متأكد من حذف المادة؟`,
    };
  }

  await dbRun('DELETE FROM subjects WHERE id = ?', [id]);
  return { success: true };
}

/* =========================================================================
   3. EDUCATIONAL GROUPS
   ========================================================================= */

export function getGroupTimeForDay(
  group: Pick<EducationalGroup, 'day_schedules' | 'start_time' | 'end_time'>,
  dayName: string
): DayScheduleTime {
  const fallback: DayScheduleTime = {
    start_time: group.start_time || '16:00',
    end_time: group.end_time || '18:00',
  };
  const map = group.day_schedules;
  if (!map || typeof map !== 'object') return fallback;

  if (map[dayName] && map[dayName].start_time && map[dayName].end_time) {
    return map[dayName];
  }

  const targetNorm = normalizeArabicTextForDayMatch(dayName);
  for (const [key, val] of Object.entries(map)) {
    if (normalizeArabicTextForDayMatch(key) === targetNorm && val?.start_time && val?.end_time) {
      return val;
    }
  }

  return fallback;
}

function buildNormalizedDaySchedules(
  days: string[],
  rawMap: Record<string, DayScheduleTime> | undefined,
  fallbackStart: string,
  fallbackEnd: string
): Record<string, DayScheduleTime> {
  const result: Record<string, DayScheduleTime> = {};
  for (const day of days) {
    const entry = rawMap?.[day];
    result[day] = {
      start_time: entry?.start_time || fallbackStart || '16:00',
      end_time: entry?.end_time || fallbackEnd || '18:00',
    };
  }
  return result;
}

export function normalizeWhatsAppGroupUrl(rawUrl?: string | null): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (
    trimmed.startsWith('chat.whatsapp.com') ||
    trimmed.startsWith('wa.me') ||
    trimmed.startsWith('api.whatsapp.com')
  ) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export async function getGroups(centerId?: number): Promise<EducationalGroup[]> {
  let sql = `
    SELECT g.*, c.name AS center_name,
      COALESCE(
        NULLIF(TRIM(g.whatsapp_group_link), ''),
        (SELECT w.group_link FROM whatsapp_group_links w WHERE w.educational_group_id = g.id ORDER BY w.id DESC LIMIT 1)
      ) AS whatsapp_group_link,
      (SELECT COUNT(*) FROM students s WHERE s.group_id = g.id AND s.is_archived = 0) AS student_count
    FROM educational_groups g
    JOIN educational_centers c ON g.center_id = c.id
  `;
  const params: any[] = [];
  if (centerId) {
    sql += ' WHERE g.center_id = ?';
    params.push(centerId);
  }
  sql += ' ORDER BY g.grade ASC, g.name ASC';

  const rows = await dbQuery<any>(sql, params);
  return rows.map((r) => {
    let days: string[] = [];
    try {
      days = typeof r.lesson_days === 'string' ? JSON.parse(r.lesson_days) : r.lesson_days;
    } catch {
      days = [r.lesson_days];
    }
    let parsedSchedules: Record<string, DayScheduleTime> | undefined;
    if (r.day_schedules) {
      try {
        parsedSchedules =
          typeof r.day_schedules === 'string' ? JSON.parse(r.day_schedules) : r.day_schedules;
      } catch {
        parsedSchedules = undefined;
      }
    }
    const day_schedules = buildNormalizedDaySchedules(
      Array.isArray(days) ? days : [],
      parsedSchedules,
      r.start_time,
      r.end_time
    );
    return {
      ...r,
      lesson_days: Array.isArray(days) ? days : [],
      day_schedules,
      weekly_days_count: r.weekly_days_count ? Number(r.weekly_days_count) : Math.max(1, days.length || 1),
      hours_count: r.hours_count ? Number(r.hours_count) : 2,
      whatsapp_group_link: r.whatsapp_group_link || null,
    };
  });
}

export async function createGroup(group: {
  center_id: number;
  name: string;
  stage: string;
  grade: string;
  subject: string;
  lesson_days: string[];
  day_schedules?: Record<string, DayScheduleTime>;
  weekly_days_count?: number;
  hours_count?: number;
  start_time: string;
  end_time: string;
  price_per_lesson: number;
  monthly_price: number;
  whatsapp_group_link?: string | null;
  notes?: string;
}): Promise<number> {
  const days = group.lesson_days || [];
  const daysJson = JSON.stringify(days);
  const normalizedSchedules = buildNormalizedDaySchedules(
    days,
    group.day_schedules,
    group.start_time,
    group.end_time
  );
  const primarySchedule = days.length > 0 ? normalizedSchedules[days[0]] : undefined;
  const primaryStart = primarySchedule?.start_time || group.start_time || '16:00';
  const primaryEnd = primarySchedule?.end_time || group.end_time || '18:00';
  const schedulesJson = JSON.stringify(normalizedSchedules);
  const normalizedWaLink = normalizeWhatsAppGroupUrl(group.whatsapp_group_link) || null;

  let newGroupId = 0;
  await dbTransaction(async (tx) => {
    const insertRes = await tx.run(
      `INSERT INTO educational_groups (
        center_id, name, stage, grade, subject,
        lesson_days, day_schedules, weekly_days_count, hours_count,
        start_time, end_time, price_per_lesson,
        monthly_price, whatsapp_group_link, notes, created_at, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), 1)`,
      [
        group.center_id,
        group.name.trim(),
        group.stage.trim(),
        group.grade.trim(),
        group.subject.trim(),
        daysJson,
        schedulesJson,
        group.weekly_days_count || Math.max(1, days.length || 1),
        group.hours_count || 1,
        primaryStart,
        primaryEnd,
        group.price_per_lesson || 0,
        group.monthly_price || 0,
        normalizedWaLink,
        group.notes?.trim() || null,
      ]
    );
    newGroupId = insertRes.lastInsertRowId;

    if (normalizedWaLink && newGroupId > 0) {
      await tx.run(
        `INSERT INTO whatsapp_group_links (group_name, group_link, educational_group_id, notes, created_at)
         VALUES (?, ?, ?, ?, datetime('now', 'localtime'))`,
        [
          `جروب ${group.name.trim()}`,
          normalizedWaLink,
          newGroupId,
          'مسجل تلقائياً من قسم المجموعات',
        ]
      );
    }
  });
  return newGroupId;
}

export async function updateGroup(
  id: number,
  group: Partial<EducationalGroup>
): Promise<void> {
  const current = await dbQueryOne<any>('SELECT * FROM educational_groups WHERE id = ?', [id]);
  if (!current) throw new Error('Group not found');

  let currentDays: string[] = [];
  try {
    currentDays = typeof current.lesson_days === 'string' ? JSON.parse(current.lesson_days) : (current.lesson_days || []);
  } catch {
    currentDays = [];
  }
  const nextDays = group.lesson_days ?? currentDays;
  const daysJson = JSON.stringify(nextDays);

  let nextSchedulesJson = current.day_schedules || null;
  let nextStart = group.start_time ?? null;
  let nextEnd = group.end_time ?? null;

  if (group.day_schedules) {
    const normalizedSchedules = buildNormalizedDaySchedules(
      nextDays,
      group.day_schedules,
      group.start_time || current.start_time,
      group.end_time || current.end_time
    );
    nextSchedulesJson = JSON.stringify(normalizedSchedules);
    const primary = nextDays.length > 0 ? normalizedSchedules[nextDays[0]] : undefined;
    if (primary) {
      nextStart = primary.start_time;
      nextEnd = primary.end_time;
    }
  }

  const nextCenterId = group.center_id ?? current.center_id;
  const hasExplicitWaLink = group.whatsapp_group_link !== undefined;
  const nextWaLink = hasExplicitWaLink
    ? normalizeWhatsAppGroupUrl(group.whatsapp_group_link) || null
    : current.whatsapp_group_link || null;
  const effectiveGroupName = (group.name?.trim() || current.name || '').trim();

  await dbTransaction(async (tx) => {
    await tx.run(
      `UPDATE educational_groups SET
        center_id = coalesce(?, center_id),
        name = coalesce(?, name),
        stage = coalesce(?, stage),
        grade = coalesce(?, grade),
        subject = coalesce(?, subject),
        lesson_days = ?,
        day_schedules = coalesce(?, day_schedules),
        weekly_days_count = coalesce(?, weekly_days_count),
        hours_count = coalesce(?, hours_count),
        start_time = coalesce(?, start_time),
        end_time = coalesce(?, end_time),
        price_per_lesson = coalesce(?, price_per_lesson),
        monthly_price = coalesce(?, monthly_price),
        whatsapp_group_link = ?,
        notes = coalesce(?, notes),
        is_active = coalesce(?, is_active)
      WHERE id = ?`,
      [
        group.center_id ?? null,
        group.name?.trim() || null,
        group.stage?.trim() || null,
        group.grade?.trim() || null,
        group.subject?.trim() || null,
        daysJson,
        nextSchedulesJson,
        group.weekly_days_count ?? null,
        group.hours_count ?? null,
        nextStart,
        nextEnd,
        group.price_per_lesson ?? null,
        group.monthly_price ?? null,
        nextWaLink,
        group.notes?.trim() ?? null,
        group.is_active ?? null,
        id,
      ]
    );

    if (hasExplicitWaLink) {
      const existingLinkRow = await tx.queryOne<{ id: number }>(
        'SELECT id FROM whatsapp_group_links WHERE educational_group_id = ? ORDER BY id DESC LIMIT 1',
        [id]
      );
      const existingLinkId = existingLinkRow?.id;

      if (nextWaLink) {
        if (existingLinkId) {
          await tx.run(
            'UPDATE whatsapp_group_links SET group_name = ?, group_link = ? WHERE id = ?',
            [`جروب ${effectiveGroupName}`, nextWaLink, existingLinkId]
          );
        } else {
          await tx.run(
            `INSERT INTO whatsapp_group_links (group_name, group_link, educational_group_id, notes, created_at)
             VALUES (?, ?, ?, ?, datetime('now', 'localtime'))`,
            [
              `جروب ${effectiveGroupName}`,
              nextWaLink,
              id,
              'مسجل تلقائياً من قسم المجموعات',
            ]
          );
        }
      } else if (existingLinkId) {
        await tx.run('DELETE FROM whatsapp_group_links WHERE educational_group_id = ?', [id]);
      }
    } else if (group.name !== undefined && effectiveGroupName) {
      await tx.run(
        'UPDATE whatsapp_group_links SET group_name = ? WHERE educational_group_id = ?',
        [`جروب ${effectiveGroupName}`, id]
      );
    }

    if (nextCenterId !== current.center_id) {
      await tx.run('UPDATE students SET center_id = ? WHERE group_id = ?', [nextCenterId, id]);
      await tx.run('UPDATE attendance_records SET center_id = ? WHERE group_id = ?', [
        nextCenterId,
        id,
      ]);
      await tx.run('UPDATE payments SET center_id = ? WHERE group_id = ?', [nextCenterId, id]);
      await tx.run('UPDATE exams SET center_id = ? WHERE group_id = ?', [nextCenterId, id]);
    }
  });
}

export async function deleteGroup(id: number, force: boolean = false): Promise<{ success: boolean; message?: string; requireForce?: boolean }> {
  const studentCount = await dbQueryOne<{ count: number }>(
    'SELECT count(*) as count FROM students WHERE group_id = ?',
    [id]
  );
  if (studentCount && studentCount.count > 0 && !force) {
    return {
      success: false,
      requireForce: true,
      message: `المجموعة تحتوي على (${studentCount.count}) طالب مقيدين. هل أنت متأكد من حذف المجموعة وكافة الطلاب وسجلات الحضور والامتحانات التابعة لها نهائياً؟`,
    };
  }

  await dbTransaction(async (tx) => {
    await tx.run('DELETE FROM whatsapp_group_links WHERE educational_group_id = ?', [id]);
    await tx.run(
      'DELETE FROM payments WHERE group_id = ? OR student_id IN (SELECT id FROM students WHERE group_id = ?)',
      [id, id]
    );
    await tx.run(
      'DELETE FROM attendance_records WHERE group_id = ? OR student_id IN (SELECT id FROM students WHERE group_id = ?)',
      [id, id]
    );
    await tx.run(
      'DELETE FROM exam_grades WHERE student_id IN (SELECT id FROM students WHERE group_id = ?) OR exam_id IN (SELECT id FROM exams WHERE group_id = ?)',
      [id, id]
    );
    await tx.run('DELETE FROM exams WHERE group_id = ?', [id]);
    await tx.run('DELETE FROM students WHERE group_id = ?', [id]);
    await tx.run('DELETE FROM educational_groups WHERE id = ?', [id]);
  });

  return { success: true };
}

/* =========================================================================
   4. STUDENTS MANAGEMENT
   ========================================================================= */

export async function getNextStudentCode(): Promise<number> {
  const maxRow = await dbQueryOne<{ max_code: number }>(
    'SELECT MAX(student_code) as max_code FROM students'
  );
  if (!maxRow || !maxRow.max_code) {
    return 1;
  }
  return maxRow.max_code + 1;
}

export async function getStudents(filter?: {
  center_id?: number;
  group_id?: number;
  search?: string;
  is_archived?: number;
}): Promise<Student[]> {
  let sql = `
    SELECT s.*, 
           COALESCE(g.name, 'بدون مجموعة') AS group_name, 
           COALESCE(c.name, 'بدون سنتر') AS center_name,
           COALESCE(g.subject, 'المادة العامة') AS group_subject,
           COALESCE(g.weekly_days_count, 2) AS group_weekly_days_count
    FROM students s
    LEFT JOIN educational_groups g ON s.group_id = g.id
    LEFT JOIN educational_centers c ON s.center_id = c.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (filter?.is_archived !== undefined) {
    sql += ' AND COALESCE(s.is_archived, 0) = ?';
    params.push(filter.is_archived);
  } else {
    // default show active
    sql += ' AND COALESCE(s.is_archived, 0) = 0';
  }

  if (filter?.center_id) {
    sql += ' AND s.center_id = ?';
    params.push(filter.center_id);
  }

  if (filter?.group_id) {
    sql += ' AND s.group_id = ?';
    params.push(filter.group_id);
  }

  if (filter?.search && filter.search.trim()) {
    const s = `%${filter.search.trim()}%`;
    sql += ` AND (
      s.full_name LIKE ? OR
      CAST(s.student_code AS TEXT) LIKE ? OR
      s.parent_whatsapp LIKE ? OR
      s.student_phone LIKE ? OR
      COALESCE(g.name, '') LIKE ? OR
      COALESCE(c.name, '') LIKE ?
    )`;
    params.push(s, s, s, s, s, s);
  }

  sql += ' ORDER BY s.student_code ASC';
  return dbQuery<Student>(sql, params);
}

export async function getStudentById(id: number): Promise<Student | null> {
  return dbQueryOne<Student>(
    `SELECT s.*, 
            COALESCE(g.name, 'بدون مجموعة') AS group_name, 
            COALESCE(c.name, 'بدون سنتر') AS center_name,
            COALESCE(g.subject, 'المادة العامة') AS group_subject,
            COALESCE(g.weekly_days_count, 2) AS group_weekly_days_count
     FROM students s
     LEFT JOIN educational_groups g ON s.group_id = g.id
     LEFT JOIN educational_centers c ON s.center_id = c.id
     WHERE s.id = ?`,
    [id]
  );
}

export async function createStudent(student: {
  student_code?: number;
  full_name: string;
  group_id: number;
  center_id: number;
  stage: string;
  grade: string;
  parent_whatsapp?: string;
  student_phone?: string;
  registration_date?: string;
  has_sibling?: number;
  discount_type?: 'none' | 'sibling' | 'special' | 'percentage' | 'fixed';
  discount_value?: number;
  notes?: string;
}): Promise<{ studentId: number; code: number }> {
  let code = student.student_code;
  if (!code || isNaN(code)) {
    code = await getNextStudentCode();
  }

  // Validate duplicate code
  const existing = await dbQueryOne<Student>('SELECT id FROM students WHERE student_code = ?', [code]);
  if (existing) {
    throw new Error(`كود الطالب (${code}) مستخدم بالفعل لطالب آخر.`);
  }

  const regDate = student.registration_date || getLocalTodayIso();

  const targetGroup = await dbQueryOne<{ center_id: number }>(
    'SELECT center_id FROM educational_groups WHERE id = ?',
    [student.group_id]
  );
  const canonicalCenterId = targetGroup?.center_id ?? student.center_id;

  const res = await dbRun(
    `INSERT INTO students (
      student_code, full_name, group_id, center_id, stage, grade,
      parent_whatsapp, student_phone, registration_date, has_sibling,
      discount_type, discount_value, notes, is_archived, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now', 'localtime'))`,
    [
      code,
      student.full_name.trim(),
      student.group_id,
      canonicalCenterId,
      student.stage.trim(),
      student.grade.trim(),
      (student.parent_whatsapp || '').trim(),
      student.student_phone?.trim() || null,
      regDate,
      student.has_sibling ? 1 : 0,
      student.discount_type || 'none',
      student.discount_value || 0,
      student.notes?.trim() || null,
    ]
  );

  return { studentId: res.lastInsertRowId, code };
}

export async function updateStudent(id: number, data: Partial<Student>): Promise<void> {
  if (data.student_code !== undefined) {
    const existing = await dbQueryOne<Student>(
      'SELECT id FROM students WHERE student_code = ? AND id != ?',
      [data.student_code, id]
    );
    if (existing) {
      throw new Error(`كود الطالب (${data.student_code}) مستخدم لطالب آخر.`);
    }
  }

  let resolvedCenterId = data.center_id ?? null;
  if (data.group_id !== undefined) {
    const targetGroup = await dbQueryOne<{ center_id: number }>(
      'SELECT center_id FROM educational_groups WHERE id = ?',
      [data.group_id]
    );
    if (targetGroup) {
      resolvedCenterId = targetGroup.center_id;
    }
  }

  await dbRun(
    `UPDATE students SET
      student_code = coalesce(?, student_code),
      full_name = coalesce(?, full_name),
      group_id = coalesce(?, group_id),
      center_id = coalesce(?, center_id),
      stage = coalesce(?, stage),
      grade = coalesce(?, grade),
      parent_whatsapp = coalesce(?, parent_whatsapp),
      student_phone = coalesce(?, student_phone),
      registration_date = coalesce(?, registration_date),
      has_sibling = coalesce(?, has_sibling),
      discount_type = coalesce(?, discount_type),
      discount_value = coalesce(?, discount_value),
      notes = coalesce(?, notes),
      is_archived = coalesce(?, is_archived)
    WHERE id = ?`,
    [
      data.student_code ?? null,
      data.full_name?.trim() ?? null,
      data.group_id ?? null,
      resolvedCenterId,
      data.stage?.trim() ?? null,
      data.grade?.trim() ?? null,
      data.parent_whatsapp?.trim() ?? null,
      data.student_phone?.trim() ?? null,
      data.registration_date ?? null,
      data.has_sibling ?? null,
      data.discount_type ?? null,
      data.discount_value ?? null,
      data.notes?.trim() ?? null,
      data.is_archived ?? null,
      id,
    ]
  );
}

export async function transferStudentGroup(
  studentId: number,
  newGroupId: number,
  newCenterId: number
): Promise<void> {
  const targetGroup = await dbQueryOne<{ center_id: number; stage: string; grade: string }>(
    'SELECT center_id, stage, grade FROM educational_groups WHERE id = ?',
    [newGroupId]
  );
  const canonicalCenterId = targetGroup?.center_id ?? newCenterId;

  await dbTransaction(async (tx) => {
    await tx.run(
      `UPDATE students
       SET group_id = ?,
           center_id = ?,
           stage = coalesce(?, stage),
           grade = coalesce(?, grade)
       WHERE id = ?`,
      [newGroupId, canonicalCenterId, targetGroup?.stage ?? null, targetGroup?.grade ?? null, studentId]
    );
  });
}

export async function toggleArchiveStudent(id: number, archive: boolean): Promise<void> {
  await dbRun('UPDATE students SET is_archived = ? WHERE id = ?', [archive ? 1 : 0, id]);
}

export async function deleteStudentPermanent(id: number): Promise<void> {
  // Cascades or atomic removal with history
  await dbTransaction(async (tx) => {
    await tx.run('DELETE FROM attendance_records WHERE student_id = ?', [id]);
    await tx.run('DELETE FROM exam_grades WHERE student_id = ?', [id]);
    await tx.run('DELETE FROM payments WHERE student_id = ?', [id]);
    await tx.run('DELETE FROM students WHERE id = ?', [id]);
  });
}

export async function getGroupStudentsCount(groupId: number): Promise<number> {
  const row = await dbQueryOne<{ count: number }>(
    'SELECT COUNT(*) AS count FROM students WHERE group_id = ?',
    [groupId]
  );
  return row?.count ?? 0;
}

export async function deleteStudentsByGroup(
  groupId: number
): Promise<{ deletedCount: number; groupName: string }> {
  const groupRow = await dbQueryOne<{ name: string }>(
    'SELECT name FROM educational_groups WHERE id = ?',
    [groupId]
  );
  if (!groupRow) {
    throw new Error('المجموعة المحددة غير موجودة.');
  }

  const countRow = await dbQueryOne<{ count: number }>(
    'SELECT COUNT(*) AS count FROM students WHERE group_id = ?',
    [groupId]
  );
  const deletedCount = countRow?.count ?? 0;

  if (deletedCount > 0) {
    await dbTransaction(async (tx) => {
      await tx.run(
        'DELETE FROM attendance_records WHERE student_id IN (SELECT id FROM students WHERE group_id = ?)',
        [groupId]
      );
      await tx.run(
        'DELETE FROM exam_grades WHERE student_id IN (SELECT id FROM students WHERE group_id = ?)',
        [groupId]
      );
      await tx.run(
        'DELETE FROM payments WHERE student_id IN (SELECT id FROM students WHERE group_id = ?)',
        [groupId]
      );
      await tx.run('DELETE FROM students WHERE group_id = ?', [groupId]);
    });
  }

  return {
    deletedCount,
    groupName: groupRow.name,
  };
}

export interface ExcelImportStudentRow {
  rowNumber: number;
  student_code?: number | null;
  full_name: string;
  parent_whatsapp?: string;
  student_phone?: string;
  group_name?: string;
  center_name?: string;
  stage?: string;
  grade?: string;
  has_sibling: boolean;
  registration_date?: string;
  notes?: string;
}

export interface BulkImportStudentsOptions {
  duplicateMode: 'skip_same_assign_new' | 'update_existing' | 'skip_existing';
  autoCreateMissingGroups: boolean;
  fallbackCenterId?: number;
  fallbackGroupId?: number;
}

export interface BulkImportStudentsResult {
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  createdCentersCount: number;
  createdGroupsCount: number;
  reassignedCodesCount: number;
}

function normalizeArabicLookupKey(str?: string): string {
  return (str || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

export async function bulkImportStudents(
  rows: ExcelImportStudentRow[],
  options: BulkImportStudentsOptions
): Promise<BulkImportStudentsResult> {
  const todayIso = getLocalTodayIso();

  return dbTransaction(async (tx) => {
    // 1. Load existing centers
    const centersRows = await tx.query<{ id: number; name: string }>(
      'SELECT id, name FROM educational_centers'
    );
    const centerMap = new Map<string, number>();
    let firstCenterId: number | null = options.fallbackCenterId ?? null;
    for (const r of centersRows) {
      const cId = Number(r.id);
      const cName = String(r.name || '');
      if (!firstCenterId) firstCenterId = cId;
      centerMap.set(normalizeArabicLookupKey(cName), cId);
    }

    // 2. Load existing groups
    const groupsRows = await tx.query<{
      id: number;
      center_id: number;
      name: string;
      stage: string;
      grade: string;
      subject: string;
    }>('SELECT id, center_id, name, stage, grade, subject FROM educational_groups');
    const groupByCenterAndName = new Map<
      string,
      { id: number; center_id: number; stage: string; grade: string }
    >();
    const groupByNameOnly = new Map<
      string,
      { id: number; center_id: number; stage: string; grade: string }
    >();
    let fallbackGroup: { id: number; center_id: number; stage: string; grade: string } | null = null;

    for (const r of groupsRows) {
      const gObj = {
        id: Number(r.id),
        center_id: Number(r.center_id),
        stage: String(r.stage || 'الثانوية'),
        grade: String(r.grade || 'الصف الأول الثانوي'),
      };
      const gNameNorm = normalizeArabicLookupKey(String(r.name || ''));
      groupByCenterAndName.set(`${gObj.center_id}|${gNameNorm}`, gObj);
      if (!groupByNameOnly.has(gNameNorm)) {
        groupByNameOnly.set(gNameNorm, gObj);
      }
      if (options.fallbackGroupId && gObj.id === options.fallbackGroupId) {
        fallbackGroup = gObj;
      }
      if (!fallbackGroup) {
        fallbackGroup = gObj;
      }
    }

    // Default subject fallback for auto-created groups
    const teacherSubjRow = await tx.queryOne<{ subject_name: string }>(
      'SELECT subject_name FROM teachers_settings WHERE id = 1'
    );
    const defaultSubject = String(teacherSubjRow?.subject_name || 'المادة العامة');

    // 3. Load existing student codes & names
    const studentsRows = await tx.query<{ id: number; student_code: number; full_name: string }>(
      'SELECT id, student_code, full_name FROM students'
    );
    const codeToStudent = new Map<number, { id: number; full_name: string }>();
    const usedCodes = new Set<number>();
    let maxCode = 0;

    for (const r of studentsRows) {
      const stId = Number(r.id);
      const stCode = Number(r.student_code);
      const stName = String(r.full_name || '');
      if (!isNaN(stCode) && stCode > 0) {
        codeToStudent.set(stCode, { id: stId, full_name: stName });
        usedCodes.add(stCode);
        if (stCode > maxCode) maxCode = stCode;
      }
    }

    let nextAutoCode = Math.max(1, maxCode + 1);
    const allocateNextCode = () => {
      while (usedCodes.has(nextAutoCode)) {
        nextAutoCode++;
      }
      const assigned = nextAutoCode;
      usedCodes.add(assigned);
      nextAutoCode++;
      return assigned;
    };

    let createdCentersCount = 0;
    let createdGroupsCount = 0;

    const ensureCenterByName = async (centerNameRaw: string): Promise<number> => {
      const cleaned = centerNameRaw.trim();
      const norm = normalizeArabicLookupKey(cleaned);
      if (norm && norm !== normalizeArabicLookupKey('بدون سنتر')) {
        const existing = centerMap.get(norm);
        if (existing) return existing;

        if (options.autoCreateMissingGroups) {
          const ins = await tx.run(
            `INSERT INTO educational_centers (name, location, created_at, is_active)
             VALUES (?, ?, datetime('now', 'localtime'), 1)`,
            [cleaned, 'تم إنشاؤه تلقائياً عند استيراد Excel']
          );
          const newId = ins.lastInsertRowId;
          centerMap.set(norm, newId);
          if (!firstCenterId) firstCenterId = newId;
          createdCentersCount++;
          return newId;
        }
      }

      if (firstCenterId) return firstCenterId;
      const ins = await tx.run(
        `INSERT INTO educational_centers (name, location, created_at, is_active)
         VALUES ('السنتر الرئيسي', 'تم إنشاؤه تلقائياً', datetime('now', 'localtime'), 1)`
      );
      firstCenterId = ins.lastInsertRowId;
      centerMap.set(normalizeArabicLookupKey('السنتر الرئيسي'), firstCenterId);
      createdCentersCount++;
      return firstCenterId;
    };

    const resolveGroupForRow = async (
      row: ExcelImportStudentRow
    ): Promise<{ id: number; center_id: number; stage: string; grade: string }> => {
      const cleanGroup = (row.group_name || '').trim();
      const cleanCenter = (row.center_name || '').trim();
      const normGroup = normalizeArabicLookupKey(cleanGroup);
      const normCenter = normalizeArabicLookupKey(cleanCenter);
      const isValidGroupName =
        Boolean(normGroup) && normGroup !== normalizeArabicLookupKey('بدون مجموعة');

      if (isValidGroupName) {
        if (normCenter && centerMap.has(normCenter)) {
          const cId = centerMap.get(normCenter)!;
          const exact = groupByCenterAndName.get(`${cId}|${normGroup}`);
          if (exact) return exact;
        }
        const byName = groupByNameOnly.get(normGroup);
        if (byName) return byName;

        if (options.autoCreateMissingGroups) {
          const targetCenterId = await ensureCenterByName(cleanCenter);
          const stageVal = (row.stage || '').trim() || 'الثانوية';
          const gradeVal = (row.grade || '').trim() || 'الصف الأول الثانوي';
          const ins = await tx.run(
            `INSERT INTO educational_groups (
              center_id, name, stage, grade, subject,
              lesson_days, weekly_days_count, hours_count,
              start_time, end_time, price_per_lesson, monthly_price, notes, created_at, is_active
            ) VALUES (?, ?, ?, ?, ?, '["السبت","الثلاثاء"]', 2, 2, '16:00', '18:00', 0, 0, 'مجموعة مستوردة من ملف Excel', datetime('now', 'localtime'), 1)`,
            [targetCenterId, cleanGroup, stageVal, gradeVal, defaultSubject]
          );
          const newGroupId = ins.lastInsertRowId;
          const newGroupObj = {
            id: newGroupId,
            center_id: targetCenterId,
            stage: stageVal,
            grade: gradeVal,
          };
          groupByCenterAndName.set(`${targetCenterId}|${normGroup}`, newGroupObj);
          if (!groupByNameOnly.has(normGroup)) {
            groupByNameOnly.set(normGroup, newGroupObj);
          }
          if (!fallbackGroup) fallbackGroup = newGroupObj;
          createdGroupsCount++;
          return newGroupObj;
        }
      }

      if (fallbackGroup) return fallbackGroup;

      const defaultCenterId = await ensureCenterByName(cleanCenter);
      const ins = await tx.run(
        `INSERT INTO educational_groups (
          center_id, name, stage, grade, subject,
          lesson_days, weekly_days_count, hours_count,
          start_time, end_time, price_per_lesson, monthly_price, notes, created_at, is_active
        ) VALUES (?, 'المجموعة العامة', 'الثانوية', 'الصف الأول الثانوي', ?, '["السبت","الثلاثاء"]', 2, 2, '16:00', '18:00', 0, 0, 'مجموعة افتراضية', datetime('now', 'localtime'), 1)`,
        [defaultCenterId, defaultSubject]
      );
      fallbackGroup = {
        id: ins.lastInsertRowId,
        center_id: defaultCenterId,
        stage: 'الثانوية',
        grade: 'الصف الأول الثانوي',
      };
      groupByCenterAndName.set(
        `${defaultCenterId}|${normalizeArabicLookupKey('المجموعة العامة')}`,
        fallbackGroup
      );
      groupByNameOnly.set(normalizeArabicLookupKey('المجموعة العامة'), fallbackGroup);
      createdGroupsCount++;
      return fallbackGroup;
    };

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let reassignedCodesCount = 0;

    for (const row of rows) {
      const cleanName = (row.full_name || '').trim();
      if (!cleanName) {
        skippedCount++;
        continue;
      }

      const targetGroup = await resolveGroupForRow(row);
      const stageVal = (row.stage || '').trim() || targetGroup.stage;
      const gradeVal = (row.grade || '').trim() || targetGroup.grade;
      const hasSiblingInt = row.has_sibling ? 1 : 0;
      const discountType = row.has_sibling ? 'sibling' : 'none';
      const discountValue = row.has_sibling ? 20 : 0;
      const regDate = (row.registration_date || '').trim() || todayIso;

      const requestedCode =
        row.student_code && Number.isFinite(row.student_code) && row.student_code > 0
          ? Math.floor(Number(row.student_code))
          : null;

      if (requestedCode && codeToStudent.has(requestedCode)) {
        const existingSt = codeToStudent.get(requestedCode)!;

        if (options.duplicateMode === 'skip_existing') {
          skippedCount++;
          continue;
        }

        if (options.duplicateMode === 'update_existing' && existingSt.id > 0) {
          const explicitRegDate =
            row.registration_date && /^\d{4}-\d{2}-\d{2}$/.test(row.registration_date.trim())
              ? row.registration_date.trim()
              : null;
          await tx.run(
            `UPDATE students SET
              full_name = ?,
              group_id = ?,
              center_id = ?,
              stage = ?,
              grade = ?,
              parent_whatsapp = ?,
              student_phone = ?,
              registration_date = coalesce(?, registration_date),
              has_sibling = ?,
              discount_type = CASE WHEN ? = 1 THEN 'sibling' ELSE 'none' END,
              discount_value = CASE WHEN ? = 1 THEN CASE WHEN discount_value > 0 THEN discount_value ELSE 20 END ELSE 0 END,
              notes = coalesce(?, notes),
              is_archived = 0
            WHERE id = ?`,
            [
              cleanName,
              targetGroup.id,
              targetGroup.center_id,
              stageVal,
              gradeVal,
              row.parent_whatsapp || '',
              row.student_phone || null,
              explicitRegDate,
              hasSiblingInt,
              hasSiblingInt,
              hasSiblingInt,
              row.notes?.trim() || null,
              existingSt.id,
            ]
          );
          updatedCount++;
          continue;
        }

        if (options.duplicateMode === 'skip_same_assign_new') {
          if (
            normalizeArabicLookupKey(existingSt.full_name) ===
            normalizeArabicLookupKey(cleanName)
          ) {
            skippedCount++;
            continue;
          }
        }
      }

      let finalCode: number;
      if (requestedCode && !usedCodes.has(requestedCode)) {
        finalCode = requestedCode;
        usedCodes.add(finalCode);
        if (finalCode >= nextAutoCode) nextAutoCode = finalCode + 1;
      } else {
        if (requestedCode) reassignedCodesCount++;
        finalCode = allocateNextCode();
      }

      await tx.run(
        `INSERT INTO students (
          student_code, full_name, group_id, center_id, stage, grade,
          parent_whatsapp, student_phone, registration_date, has_sibling,
          discount_type, discount_value, notes, is_archived, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now', 'localtime'))`,
        [
          finalCode,
          cleanName,
          targetGroup.id,
          targetGroup.center_id,
          stageVal,
          gradeVal,
          row.parent_whatsapp || '',
          row.student_phone || null,
          regDate,
          hasSiblingInt,
          discountType,
          discountValue,
          row.notes?.trim() || null,
        ]
      );

      codeToStudent.set(finalCode, { id: -1, full_name: cleanName });
      insertedCount++;
    }

    return {
      totalRows: rows.length,
      insertedCount,
      updatedCount,
      skippedCount,
      createdCentersCount,
      createdGroupsCount,
      reassignedCodesCount,
    };
  });
}

export interface ExcelImportGroupRow {
  rowNumber: number;
  name: string;
  center_name?: string;
  stage?: string;
  grade?: string;
  subject?: string;
  lesson_days: string[];
  day_schedules?: Record<string, DayScheduleTime>;
  weekly_days_count?: number;
  hours_count?: number;
  start_time: string;
  end_time: string;
  price_per_lesson: number;
  monthly_price: number;
  whatsapp_group_link?: string;
  notes?: string;
}

export interface BulkImportGroupsOptions {
  duplicateMode: 'skip_existing' | 'update_existing';
  autoCreateMissingCenters: boolean;
  fallbackCenterId?: number;
}

export interface BulkImportGroupsResult {
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  createdCentersCount: number;
}

/**
 * Bulk imports/restores educational groups from Excel rows inside a single SQLite transaction.
 * Matches existing groups by (center_id, normalized name) so updates preserve linked students/records.
 */
export async function bulkImportGroups(
  rows: ExcelImportGroupRow[],
  options: BulkImportGroupsOptions
): Promise<BulkImportGroupsResult> {
  return dbTransaction(async (tx) => {
    const centersRows = await tx.query<{ id: number; name: string }>(
      'SELECT id, name FROM educational_centers'
    );
    const centerMap = new Map<string, number>();
    let firstCenterId: number | null = options.fallbackCenterId ?? null;
    for (const r of centersRows) {
      const cId = Number(r.id);
      const cName = String(r.name || '');
      if (!firstCenterId) firstCenterId = cId;
      centerMap.set(normalizeArabicLookupKey(cName), cId);
    }

    const teacherSubjRow = await tx.queryOne<{ subject_name: string | null }>(
      'SELECT subject_name FROM teachers_settings WHERE id = 1'
    );
    const defaultSubject = String(teacherSubjRow?.subject_name || 'المادة العامة');

    const existingGroupsRows = await tx.query<{ id: number; center_id: number; name: string }>(
      'SELECT id, center_id, name FROM educational_groups'
    );
    const existingGroupByCenterAndName = new Map<string, number>();
    for (const g of existingGroupsRows) {
      const key = `${Number(g.center_id)}|${normalizeArabicLookupKey(String(g.name || ''))}`;
      existingGroupByCenterAndName.set(key, Number(g.id));
    }

    let createdCentersCount = 0;
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    const NO_CENTER_NORM = normalizeArabicLookupKey('بدون سنتر');
    const MAIN_CENTER_NORM = normalizeArabicLookupKey('السنتر الرئيسي');

    const ensureCenterForGroup = async (centerNameRaw?: string): Promise<number> => {
      const cleaned = (centerNameRaw || '').trim();
      const norm = normalizeArabicLookupKey(cleaned);
      if (norm && norm !== '-' && norm !== NO_CENTER_NORM) {
        const existing = centerMap.get(norm);
        if (existing) return existing;

        if (options.autoCreateMissingCenters) {
          const ins = await tx.run(
            `INSERT INTO educational_centers (name, location, created_at, is_active)
             VALUES (?, ?, datetime('now', 'localtime'), 1)`,
            [cleaned, 'تم إنشاؤه تلقائياً عند استرداد المجموعات']
          );
          const newId = Number(ins.lastInsertRowId || 0);
          centerMap.set(norm, newId);
          if (!firstCenterId) firstCenterId = newId;
          createdCentersCount++;
          return newId;
        }
      }

      if (firstCenterId) return firstCenterId;
      const ins = await tx.run(
        `INSERT INTO educational_centers (name, location, created_at, is_active)
         VALUES ('السنتر الرئيسي', 'تم إنشاؤه تلقائياً', datetime('now', 'localtime'), 1)`
      );
      firstCenterId = Number(ins.lastInsertRowId || 0);
      centerMap.set(MAIN_CENTER_NORM, firstCenterId);
      createdCentersCount++;
      return firstCenterId;
    };

    for (const row of rows) {
      const cleanName = (row.name || '').trim();
      if (!cleanName) {
        skippedCount++;
        continue;
      }

      const centerId = await ensureCenterForGroup(row.center_name);
      const normGroupKey = `${centerId}|${normalizeArabicLookupKey(cleanName)}`;
      const existingGroupId = existingGroupByCenterAndName.get(normGroupKey);

      const cleanDays =
        Array.isArray(row.lesson_days) && row.lesson_days.length > 0
          ? Array.from(new Set(row.lesson_days.map((d) => String(d).trim()).filter(Boolean)))
          : ['السبت', 'الثلاثاء'];
      const fallbackStart = (row.start_time || '').trim() || '16:00';
      const fallbackEnd = (row.end_time || '').trim() || '18:00';
      const normalizedSchedules = buildNormalizedDaySchedules(
        cleanDays,
        row.day_schedules,
        fallbackStart,
        fallbackEnd
      );
      const primarySchedule = normalizedSchedules[cleanDays[0]];
      const primaryStart = primarySchedule?.start_time || fallbackStart;
      const primaryEnd = primarySchedule?.end_time || fallbackEnd;
      const weeklyDaysCount = Math.max(
        1,
        Math.min(7, Number(row.weekly_days_count) || cleanDays.length || 2)
      );
      const hoursCount = Math.max(1, Math.min(12, Number(row.hours_count) || 2));
      const pricePerLesson = Math.max(0, Number(row.price_per_lesson) || 0);
      const monthlyPrice = Math.max(0, Number(row.monthly_price) || 0);
      const stageVal = (row.stage || '').trim() || 'الثانوية';
      const gradeVal = (row.grade || '').trim() || 'الصف الأول الثانوي';
      const subjectVal = (row.subject || '').trim() || defaultSubject;
      const waLink = normalizeWhatsAppGroupUrl(row.whatsapp_group_link) || null;
      const notesVal = row.notes?.trim() || null;

      if (existingGroupId && existingGroupId > 0) {
        if (options.duplicateMode === 'skip_existing') {
          skippedCount++;
          continue;
        }
        await tx.run(
          `UPDATE educational_groups
           SET stage = ?,
               grade = ?,
               subject = ?,
               lesson_days = ?,
               day_schedules = ?,
               weekly_days_count = ?,
               hours_count = ?,
               start_time = ?,
               end_time = ?,
               price_per_lesson = ?,
               monthly_price = ?,
               whatsapp_group_link = COALESCE(?, whatsapp_group_link),
               notes = COALESCE(?, notes)
           WHERE id = ?`,
          [
            stageVal,
            gradeVal,
            subjectVal,
            JSON.stringify(cleanDays),
            JSON.stringify(normalizedSchedules),
            weeklyDaysCount,
            hoursCount,
            primaryStart,
            primaryEnd,
            pricePerLesson,
            monthlyPrice,
            waLink,
            notesVal,
            existingGroupId,
          ]
        );
        updatedCount++;
      } else {
        const ins = await tx.run(
          `INSERT INTO educational_groups (
            center_id, name, stage, grade, subject,
            lesson_days, day_schedules, weekly_days_count, hours_count,
            start_time, end_time, price_per_lesson, monthly_price,
            whatsapp_group_link, notes, created_at, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), 1)`,
          [
            centerId,
            cleanName,
            stageVal,
            gradeVal,
            subjectVal,
            JSON.stringify(cleanDays),
            JSON.stringify(normalizedSchedules),
            weeklyDaysCount,
            hoursCount,
            primaryStart,
            primaryEnd,
            pricePerLesson,
            monthlyPrice,
            waLink,
            notesVal,
          ]
        );
        const newGroupId = Number(ins.lastInsertRowId || 0);
        existingGroupByCenterAndName.set(normGroupKey, newGroupId);
        if (waLink && newGroupId > 0) {
          await tx.run(
            `INSERT INTO whatsapp_group_links (group_name, group_link, educational_group_id, notes, created_at)
             VALUES (?, ?, ?, ?, datetime('now', 'localtime'))`,
            [`جروب ${cleanName}`, waLink, newGroupId, 'مسجل تلقائياً عند استرداد المجموعات']
          );
        }
        insertedCount++;
      }
    }

    return {
      totalRows: rows.length,
      insertedCount,
      updatedCount,
      skippedCount,
      createdCentersCount,
    };
  });
}

export interface ExcelImportCenterRow {
  rowNumber: number;
  name: string;
  location?: string;
  teacher_name?: string;
  teacher_phone?: string;
  assistant_name?: string;
  notes?: string;
}

export interface BulkImportCentersResult {
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
}

/**
 * Bulk imports/restores educational centers from Excel rows inside a single SQLite transaction.
 * Matches existing centers by normalized name so updates preserve all linked groups and students.
 */
export async function bulkImportCenters(
  rows: ExcelImportCenterRow[],
  options: { duplicateMode: 'skip_existing' | 'update_existing' }
): Promise<BulkImportCentersResult> {
  return dbTransaction(async (tx) => {
    const existingRows = await tx.query<{ id: number; name: string }>(
      'SELECT id, name FROM educational_centers'
    );
    const centerIdByName = new Map<string, number>();
    for (const r of existingRows) {
      centerIdByName.set(normalizeArabicLookupKey(String(r.name || '')), Number(r.id));
    }

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const row of rows) {
      const cleanName = (row.name || '').trim();
      if (!cleanName) {
        skippedCount++;
        continue;
      }
      const normKey = normalizeArabicLookupKey(cleanName);
      const existingId = centerIdByName.get(normKey);

      const locationVal = row.location?.trim() || null;
      const teacherNameVal = row.teacher_name?.trim() || null;
      const teacherPhoneVal = row.teacher_phone?.trim() || null;
      const assistantNameVal = row.assistant_name?.trim() || null;
      const notesVal = row.notes?.trim() || null;

      if (existingId && existingId > 0) {
        if (options.duplicateMode === 'skip_existing') {
          skippedCount++;
          continue;
        }
        await tx.run(
          `UPDATE educational_centers
           SET location = COALESCE(?, location),
               teacher_name = COALESCE(?, teacher_name),
               teacher_phone = COALESCE(?, teacher_phone),
               assistant_name = COALESCE(?, assistant_name),
               notes = COALESCE(?, notes)
           WHERE id = ?`,
          [locationVal, teacherNameVal, teacherPhoneVal, assistantNameVal, notesVal, existingId]
        );
        updatedCount++;
      } else {
        const ins = await tx.run(
          `INSERT INTO educational_centers (
            name, location, teacher_name, teacher_phone, assistant_name, notes, created_at, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), 1)`,
          [
            cleanName,
            locationVal || '',
            teacherNameVal,
            teacherPhoneVal,
            assistantNameVal,
            notesVal,
          ]
        );
        centerIdByName.set(normKey, Number(ins.lastInsertRowId || 0));
        insertedCount++;
      }
    }

    return {
      totalRows: rows.length,
      insertedCount,
      updatedCount,
      skippedCount,
    };
  });
}

export interface ExcelImportSubjectRow {
  rowNumber: number;
  name: string;
  stage?: string;
  notes?: string;
}

export interface BulkImportSubjectsResult {
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
}

/**
 * Bulk imports/restores subjects from Excel rows inside a single SQLite transaction.
 * Matches existing subjects by normalized name to satisfy the UNIQUE constraint safely.
 */
export async function bulkImportSubjects(
  rows: ExcelImportSubjectRow[],
  options: { duplicateMode: 'skip_existing' | 'update_existing' }
): Promise<BulkImportSubjectsResult> {
  return dbTransaction(async (tx) => {
    const existingRows = await tx.query<{ id: number; name: string }>(
      'SELECT id, name FROM subjects'
    );
    const subjectIdByName = new Map<string, number>();
    for (const r of existingRows) {
      subjectIdByName.set(normalizeArabicLookupKey(String(r.name || '')), Number(r.id));
    }

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const row of rows) {
      const cleanName = (row.name || '').trim();
      if (!cleanName) {
        skippedCount++;
        continue;
      }
      const normKey = normalizeArabicLookupKey(cleanName);
      const existingId = subjectIdByName.get(normKey);

      const stageVal = row.stage?.trim() || null;
      const notesVal = row.notes?.trim() || null;

      if (existingId && existingId > 0) {
        if (options.duplicateMode === 'skip_existing') {
          skippedCount++;
          continue;
        }
        await tx.run(
          `UPDATE subjects
           SET stage = COALESCE(?, stage),
               notes = COALESCE(?, notes)
           WHERE id = ?`,
          [stageVal, notesVal, existingId]
        );
        updatedCount++;
      } else {
        const ins = await tx.run(
          `INSERT INTO subjects (name, stage, notes, created_at)
           VALUES (?, ?, ?, datetime('now', 'localtime'))`,
          [cleanName, stageVal || 'عامة', notesVal]
        );
        subjectIdByName.set(normKey, Number(ins.lastInsertRowId || 0));
        insertedCount++;
      }
    }

    return {
      totalRows: rows.length,
      insertedCount,
      updatedCount,
      skippedCount,
    };
  });
}

/* =========================================================================
   5. ATTENDANCE & ABSENCE
   ========================================================================= */

export function getSessionOrdinalLabel(num: number): string {
  const ordinals: Record<number, string> = {
    1: 'الحصة الأولى',
    2: 'الحصة الثانية',
    3: 'الحصة الثالثة',
    4: 'الحصة الرابعة',
    5: 'الحصة الخامسة',
    6: 'الحصة السادسة',
    7: 'الحصة السابعة',
  };
  return ordinals[num] || `الحصة ${num}`;
}

export async function getAttendanceForGroupDate(
  groupId: number,
  dateStr: string // YYYY-MM-DD
): Promise<{
  students: {
    student: Student;
    record: AttendanceRecord | null;
    isMakeupFromOtherGroup: boolean;
  }[];
  totalPresent: number;
  totalAbsent: number;
  totalUnmarked: number;
  groupRequiredSessions: number;
}> {
  const groupRow = await dbQueryOne<{ weekly_days_count: number | null }>(
    'SELECT weekly_days_count FROM educational_groups WHERE id = ?',
    [groupId]
  );
  const groupRequiredSessions = Math.max(1, groupRow?.weekly_days_count || 2);

  // Get all active students whose primary group is groupId
  const primaryStudents = await dbQuery<Student>(
    `SELECT s.*, 
            COALESCE(g.name, 'بدون مجموعة') as group_name, 
            COALESCE(c.name, 'بدون سنتر') as center_name,
            COALESCE(g.subject, 'المادة العامة') as group_subject,
            COALESCE(g.weekly_days_count, 2) as group_weekly_days_count
     FROM students s
     LEFT JOIN educational_groups g ON s.group_id = g.id
     LEFT JOIN educational_centers c ON s.center_id = c.id
     WHERE s.group_id = ? AND COALESCE(s.is_archived, 0) = 0
     ORDER BY s.student_code ASC`,
    [groupId]
  );

  // Also fetch attendance records in THIS group on this date (includes both primary & visiting/makeup students)
  const records = await dbQuery<AttendanceRecord>(
    `SELECT ar.*, COALESCE(g.name, '') as group_name
     FROM attendance_records ar
     LEFT JOIN educational_groups g ON ar.group_id = g.id
     WHERE ar.group_id = ? AND ar.lesson_date = ?`,
    [groupId, dateStr]
  );

  const recordMap = new Map<number, AttendanceRecord>();
  records.forEach((r) => recordMap.set(r.student_id, r));

  const primaryIds = new Set(primaryStudents.map((s) => s.id));
  const visitingIds = Array.from(recordMap.keys()).filter((id) => !primaryIds.has(id));

  let visitingStudents: Student[] = [];
  if (visitingIds.length > 0) {
    const placeholders = visitingIds.map(() => '?').join(',');
    visitingStudents = await dbQuery<Student>(
      `SELECT s.*, 
              COALESCE(g.name, 'بدون مجموعة') as group_name, 
              COALESCE(c.name, 'بدون سنتر') as center_name,
              COALESCE(g.subject, 'المادة العامة') as group_subject,
              COALESCE(g.weekly_days_count, 2) as group_weekly_days_count
       FROM students s
       LEFT JOIN educational_groups g ON s.group_id = g.id
       LEFT JOIN educational_centers c ON s.center_id = c.id
       WHERE s.id IN (${placeholders})
       ORDER BY s.student_code ASC`,
      visitingIds
    );
  }

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalUnmarked = 0;

  const combined = [
    ...visitingStudents.map((st) => ({ st, isMakeup: true })),
    ...primaryStudents.map((st) => ({ st, isMakeup: false })),
  ];

  const result = combined.map(({ st, isMakeup }) => {
    const rec = recordMap.get(st.id) || null;
    if (rec) {
      if (rec.status === 'present') totalPresent++;
      else if (rec.status === 'absent') totalAbsent++;
    } else {
      totalUnmarked++;
    }
    return {
      student: st,
      record: rec,
      isMakeupFromOtherGroup: isMakeup,
    };
  });

  return {
    students: result,
    totalPresent,
    totalAbsent,
    totalUnmarked,
    groupRequiredSessions,
  };
}

/**
 * Fetches all attendance records for a given lesson date across ALL groups
 */
export async function getAttendanceRecordsByDate(
  lessonDate: string
): Promise<AttendanceRecord[]> {
  return dbQuery<AttendanceRecord>(
    `SELECT ar.*, COALESCE(g.name, '') as group_name
     FROM attendance_records ar
     LEFT JOIN educational_groups g ON ar.group_id = g.id
     WHERE ar.lesson_date = ?`,
    [lessonDate]
  );
}

export interface WeeklySessionSlot {
  slotNumber: number;
  label: string;
  status: 'present' | 'absent' | 'pending';
  recordDate?: string;
  groupId?: number;
  groupName?: string;
  isOtherGroup?: boolean;
}

export interface WeeklyCompensationInfo {
  studentId: number;
  requiredSessions: number;
  attendedCount: number;
  absentCount: number;
  remainingSessions: number;
  isWeekCompleted: boolean;
  isCompensated: boolean;
  compensatedDate?: string;
  compensatedGroupName?: string;
  sessionSlots: WeeklySessionSlot[];
  missingSessionNumbers: number[];
}

/**
 * Returns the Saturday-to-Friday academic week boundaries for any given date
 */
export function getWeekDateRange(dateStr: string): { startOfWeek: string; endOfWeek: string } {
  const d = new Date(dateStr + 'T12:00:00');
  const day = d.getDay(); // 0 is Sunday, 6 is Saturday
  const diffToSaturday = day === 6 ? 0 : -(day + 1);
  const sat = new Date(d);
  sat.setDate(d.getDate() + diffToSaturday);

  const fri = new Date(sat);
  fri.setDate(sat.getDate() + 6);

  return {
    startOfWeek: formatLocalDate(sat),
    endOfWeek: formatLocalDate(fri),
  };
}

/**
 * Computes weekly required sessions (from each student's PRIMARY group) and attended sessions across ALL groups
 * during the academic week (Saturday-Friday) for ANY list of student IDs.
 */
export async function getWeeklyProgressForStudents(
  studentIds: number[],
  lessonDate: string,
  currentGroupId?: number
): Promise<Record<number, WeeklyCompensationInfo>> {
  if (studentIds.length === 0) return {};

  const { startOfWeek, endOfWeek } = getWeekDateRange(lessonDate);
  const uniqueIds = Array.from(new Set(studentIds));
  const idPlaceholders = uniqueIds.map(() => '?').join(',');

  const targetStudents = await dbQuery<{
    id: number;
    primary_group_id: number;
    required_sessions: number;
  }>(
    `SELECT s.id,
            s.group_id AS primary_group_id,
            COALESCE(g.weekly_days_count, 2) AS required_sessions
     FROM students s
     LEFT JOIN educational_groups g ON s.group_id = g.id
     WHERE s.id IN (${idPlaceholders})`,
    uniqueIds
  );

  if (targetStudents.length === 0) return {};

  const weekRecords = await dbQuery<{
    id: number;
    student_id: number;
    group_id: number;
    lesson_date: string;
    status: 'present' | 'absent';
    session_number: number | null;
    group_name: string;
  }>(
    `SELECT ar.id, ar.student_id, ar.group_id, ar.lesson_date, ar.status, ar.session_number,
            COALESCE(g.name, 'مجموعة أخرى') AS group_name
     FROM attendance_records ar
     LEFT JOIN educational_groups g ON ar.group_id = g.id
     WHERE ar.student_id IN (${idPlaceholders})
       AND ar.lesson_date >= ?
       AND ar.lesson_date <= ?
     ORDER BY ar.lesson_date ASC, ar.id ASC`,
    [...uniqueIds, startOfWeek, endOfWeek]
  );

  const recordsByStudent = new Map<number, typeof weekRecords>();
  weekRecords.forEach((r) => {
    const arr = recordsByStudent.get(r.student_id) || [];
    arr.push(r);
    recordsByStudent.set(r.student_id, arr);
  });

  const map: Record<number, WeeklyCompensationInfo> = {};

  for (const st of targetStudents) {
    const req = Math.max(1, st.required_sessions || 2);
    const recs = recordsByStudent.get(st.id) || [];
    const presentRecs = recs.filter((r) => r.status === 'present');
    const absentRecs = recs.filter((r) => r.status === 'absent');

    const attendedCount = presentRecs.length;
    const isWeekCompleted = attendedCount >= req;
    const remainingSessions = Math.max(0, req - attendedCount);

    const slots: WeeklySessionSlot[] = Array.from({ length: req }, (_, i) => ({
      slotNumber: i + 1,
      label: getSessionOrdinalLabel(i + 1),
      status: 'pending',
    }));

    if (isWeekCompleted) {
      for (let i = 0; i < req; i++) {
        const pr = presentRecs[i];
        slots[i] = {
          slotNumber: i + 1,
          label: getSessionOrdinalLabel(i + 1),
          status: 'present',
          recordDate: pr.lesson_date,
          groupId: pr.group_id,
          groupName: pr.group_name,
          isOtherGroup: pr.group_id !== st.primary_group_id,
        };
      }
    } else {
      const maxAbsSlots = req - attendedCount;
      let placedAbsCount = 0;
      const usedPresentIndices = new Set<number>();
      const usedAbsentIndices = new Set<number>();

      absentRecs.forEach((ar, idx) => {
        if (
          placedAbsCount < maxAbsSlots &&
          ar.session_number &&
          ar.session_number >= 1 &&
          ar.session_number <= req &&
          slots[ar.session_number - 1].status === 'pending'
        ) {
          slots[ar.session_number - 1] = {
            slotNumber: ar.session_number,
            label: getSessionOrdinalLabel(ar.session_number),
            status: 'absent',
            recordDate: ar.lesson_date,
            groupId: ar.group_id,
            groupName: ar.group_name,
            isOtherGroup: ar.group_id !== st.primary_group_id,
          };
          usedAbsentIndices.add(idx);
          placedAbsCount++;
        }
      });

      presentRecs.forEach((pr, idx) => {
        if (
          pr.session_number &&
          pr.session_number >= 1 &&
          pr.session_number <= req &&
          slots[pr.session_number - 1].status === 'pending'
        ) {
          slots[pr.session_number - 1] = {
            slotNumber: pr.session_number,
            label: getSessionOrdinalLabel(pr.session_number),
            status: 'present',
            recordDate: pr.lesson_date,
            groupId: pr.group_id,
            groupName: pr.group_name,
            isOtherGroup: pr.group_id !== st.primary_group_id,
          };
          usedPresentIndices.add(idx);
        }
      });

      presentRecs.forEach((pr, idx) => {
        if (usedPresentIndices.has(idx)) return;
        const emptySlot = slots.find((s) => s.status === 'pending');
        if (emptySlot) {
          emptySlot.status = 'present';
          emptySlot.recordDate = pr.lesson_date;
          emptySlot.groupId = pr.group_id;
          emptySlot.groupName = pr.group_name;
          emptySlot.isOtherGroup = pr.group_id !== st.primary_group_id;
          usedPresentIndices.add(idx);
        }
      });

      absentRecs.forEach((ar, idx) => {
        if (usedAbsentIndices.has(idx) || placedAbsCount >= maxAbsSlots) return;
        const emptySlot = slots.find((s) => s.status === 'pending');
        if (emptySlot) {
          emptySlot.status = 'absent';
          emptySlot.recordDate = ar.lesson_date;
          emptySlot.groupId = ar.group_id;
          emptySlot.groupName = ar.group_name;
          emptySlot.isOtherGroup = ar.group_id !== st.primary_group_id;
          usedAbsentIndices.add(idx);
          placedAbsCount++;
        }
      });
    }

    const otherPresent = presentRecs.find(
      (r) => (currentGroupId !== undefined && r.group_id !== currentGroupId) || r.lesson_date !== lessonDate
    );

    const missingSessionNumbers = isWeekCompleted
      ? []
      : slots.filter((s) => s.status === 'pending').map((s) => s.slotNumber);

    map[st.id] = {
      studentId: st.id,
      requiredSessions: req,
      attendedCount,
      absentCount: absentRecs.length,
      remainingSessions,
      isWeekCompleted,
      isCompensated: isWeekCompleted || !!otherPresent,
      compensatedDate: otherPresent?.lesson_date || presentRecs[0]?.lesson_date,
      compensatedGroupName: otherPresent?.group_name || presentRecs[0]?.group_name,
      sessionSlots: slots,
      missingSessionNumbers,
    };
  }

  return map;
}

/**
 * Computes weekly required sessions (from each student's PRIMARY group) and attended sessions across ALL groups
 * during the academic week (Saturday-Friday). Also tracks session slots (الحصة الأولى/الثانية/الثالثة).
 */
export async function getWeeklyCompensationsForGroupDate(
  groupId: number,
  lessonDate: string
): Promise<Record<number, WeeklyCompensationInfo>> {
  const targetStudents = await dbQuery<{ id: number }>(
    `SELECT s.id
     FROM students s
     WHERE (s.group_id = ? AND COALESCE(s.is_archived, 0) = 0)
        OR s.id IN (SELECT student_id FROM attendance_records WHERE group_id = ? AND lesson_date = ?)`,
    [groupId, groupId, lessonDate]
  );

  if (targetStudents.length === 0) return {};
  return getWeeklyProgressForStudents(
    targetStudents.map((s) => s.id),
    lessonDate,
    groupId
  );
}

export async function recordSingleAttendance(data: {
  student_id: number;
  group_id: number;
  center_id: number;
  lesson_date: string;
  status: 'present' | 'absent';
  attendance_time?: string;
  homework_status?: 'completed' | 'not_completed' | 'partial' | 'none';
  teacher_notes?: string;
  session_number?: number | null;
}): Promise<void> {
  const time =
    data.status === 'present'
      ? data.attendance_time
        ? sanitizeToEnglishTime(data.attendance_time)
        : formatEnglishTime(new Date())
      : null;

  const targetGroup = await dbQueryOne<{
    center_id: number;
    subject?: string | null;
    start_time?: string | null;
    day_schedules?: string | null;
  }>(
    'SELECT center_id, subject, start_time, day_schedules FROM educational_groups WHERE id = ?',
    [data.group_id]
  );
  const canonicalCenterId = targetGroup?.center_id ?? data.center_id;
  const scheduledStartTime = resolveGroupStartTimeForDate(targetGroup, data.lesson_date);
  const lateMinutes = calculateStudentLateMinutes(time, scheduledStartTime, data.status);

  let finalTeacherNotes: string | null = data.teacher_notes?.trim() || null;
  if (data.status === 'present' && !finalTeacherNotes) {
    const existing = await dbQueryOne<{ status: string; teacher_notes: string | null }>(
      'SELECT status, teacher_notes FROM attendance_records WHERE student_id = ? AND lesson_date = ? AND group_id = ?',
      [data.student_id, data.lesson_date, data.group_id]
    );
    if (existing?.status === 'present' && existing.teacher_notes?.trim()) {
      finalTeacherNotes = existing.teacher_notes.trim();
    } else {
      const studentRow = await dbQueryOne<{ group_subject?: string | null }>(
        'SELECT g.subject AS group_subject FROM students s LEFT JOIN educational_groups g ON s.group_id = g.id WHERE s.id = ?',
        [data.student_id]
      );
      const includeRecitation = canShowWordRecitation(
        targetGroup?.subject,
        studentRow?.group_subject
      );
      finalTeacherNotes = composeAttendanceNotes(DEFAULT_ATTENDANCE_FLAGS, { includeRecitation });
    }
  }

  await dbRun(
    `INSERT INTO attendance_records (
      student_id, group_id, center_id, lesson_date, status,
      attendance_time, homework_status, teacher_notes, session_number, late_minutes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))
    ON CONFLICT(student_id, lesson_date, group_id) DO UPDATE SET
      center_id = excluded.center_id,
      status = excluded.status,
      attendance_time = excluded.attendance_time,
      homework_status = excluded.homework_status,
      teacher_notes = excluded.teacher_notes,
      session_number = COALESCE(excluded.session_number, attendance_records.session_number),
      late_minutes = excluded.late_minutes,
      updated_at = datetime('now', 'localtime')`,
    [
      data.student_id,
      data.group_id,
      canonicalCenterId,
      data.lesson_date,
      data.status,
      time,
      data.homework_status || 'completed',
      finalTeacherNotes,
      data.session_number ?? null,
      lateMinutes,
    ]
  );
}

export async function getExistingAttendanceRecord(
  studentId: number,
  groupId: number,
  lessonDate: string
): Promise<AttendanceRecord | null> {
  return (
    (await dbQueryOne<AttendanceRecord>(
      'SELECT * FROM attendance_records WHERE student_id = ? AND group_id = ? AND lesson_date = ?',
      [studentId, groupId, lessonDate]
    )) || null
  );
}

/**
 * Records official 'absent' entries for missing weekly sessions (الحصة الأولى / الثانية / الثالثة)
 * only for students who have NOT completed their primary group's weekly required days across all groups.
 */
export async function recordWeeklyMissingAbsences(params: {
  studentId: number;
  groupId: number;
  centerId: number;
  referenceDate: string;
  sessionNumbers?: number[];
}): Promise<{ recordedCount: number; recordedLabels: string[] }> {
  const { startOfWeek, endOfWeek } = getWeekDateRange(params.referenceDate);
  const compMap = await getWeeklyCompensationsForGroupDate(params.groupId, params.referenceDate);
  let info = compMap[params.studentId];

  // Fallback if student isn't in primary group yet
  if (!info) {
    const st = await getStudentById(params.studentId);
    const req = Math.max(1, st?.group_weekly_days_count || 2);
    const weekRows = await dbQuery<{
      id: number;
      group_id: number;
      lesson_date: string;
      status: 'present' | 'absent';
      session_number: number | null;
    }>(
      `SELECT id, group_id, lesson_date, status, session_number
       FROM attendance_records
       WHERE student_id = ? AND lesson_date >= ? AND lesson_date <= ?`,
      [params.studentId, startOfWeek, endOfWeek]
    );
    const presentCount = weekRows.filter((r) => r.status === 'present').length;
    if (presentCount >= req) {
      return { recordedCount: 0, recordedLabels: [] };
    }
    const existingAbsNums = new Set(
      weekRows.filter((r) => r.status === 'absent' && r.session_number).map((r) => r.session_number!)
    );
    const missing: number[] = [];
    for (let i = 1; i <= req; i++) {
      if (!existingAbsNums.has(i) && missing.length < req - presentCount) {
        missing.push(i);
      }
    }
    info = {
      studentId: params.studentId,
      requiredSessions: req,
      attendedCount: presentCount,
      absentCount: existingAbsNums.size,
      remainingSessions: req - presentCount,
      isWeekCompleted: false,
      isCompensated: false,
      sessionSlots: [],
      missingSessionNumbers: missing,
    };
  }

  if (info.isWeekCompleted) {
    return { recordedCount: 0, recordedLabels: [] };
  }

  const targetSessionNums =
    params.sessionNumbers && params.sessionNumbers.length > 0
      ? params.sessionNumbers
      : info.missingSessionNumbers;

  if (targetSessionNums.length === 0) {
    return { recordedCount: 0, recordedLabels: [] };
  }

  // Existing dates in this group during the week so we never overwrite a 'present' or collide on UNIQUE(student_id, lesson_date, group_id)
  const existingGroupRows = await dbQuery<{ lesson_date: string; status: string }>(
    `SELECT lesson_date, status FROM attendance_records
     WHERE student_id = ? AND group_id = ? AND lesson_date >= ? AND lesson_date <= ?`,
    [params.studentId, params.groupId, startOfWeek, endOfWeek]
  );
  const usedDates = new Set(existingGroupRows.map((r) => r.lesson_date));

  const groupRow = await dbQueryOne<{ lesson_days: string | null }>(
    'SELECT lesson_days FROM educational_groups WHERE id = ?',
    [params.groupId]
  );
  const lessonDaysStr = normalizeArabicTextForDayMatch(groupRow?.lesson_days || '');
  const arabicDayNames = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  const weekDates: string[] = [];
  const startDt = new Date(startOfWeek + 'T12:00:00');
  for (let i = 0; i < 7; i++) {
    const dt = new Date(startDt);
    dt.setDate(startDt.getDate() + i);
    weekDates.push(formatLocalDate(dt));
  }

  const preferredDates: string[] = [];
  if (!usedDates.has(params.referenceDate)) preferredDates.push(params.referenceDate);
  weekDates.forEach((d) => {
    if (usedDates.has(d) || preferredDates.includes(d)) return;
    const dayName = normalizeArabicTextForDayMatch(arabicDayNames[new Date(d + 'T12:00:00').getDay()]);
    if (lessonDaysStr.includes(dayName)) preferredDates.push(d);
  });
  weekDates.forEach((d) => {
    if (!usedDates.has(d) && !preferredDates.includes(d)) preferredDates.push(d);
  });

  const recordedLabels: string[] = [];
  const itemsToInsert: { date: string; sNum: number; label: string }[] = [];
  for (const sNum of targetSessionNums) {
    const chosenDate = preferredDates.shift();
    if (!chosenDate) break;
    const label = getSessionOrdinalLabel(sNum);
    itemsToInsert.push({ date: chosenDate, sNum, label });
    recordedLabels.push(label);
  }

  if (itemsToInsert.length > 0) {
    await dbTransaction(async (tx) => {
      for (const item of itemsToInsert) {
        await tx.run(
          `INSERT INTO attendance_records (
            student_id, group_id, center_id, lesson_date, status,
            attendance_time, homework_status, teacher_notes, session_number, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'absent', NULL, 'not_completed', ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))
          ON CONFLICT(student_id, lesson_date, group_id) DO UPDATE SET
            center_id = excluded.center_id,
            status = excluded.status,
            attendance_time = NULL,
            homework_status = excluded.homework_status,
            teacher_notes = excluded.teacher_notes,
            session_number = COALESCE(excluded.session_number, attendance_records.session_number),
            updated_at = datetime('now', 'localtime')`,
          [
            params.studentId,
            params.groupId,
            params.centerId,
            item.date,
            `غياب ${item.label}`,
            item.sNum,
          ]
        );
      }
    });
  }

  return { recordedCount: recordedLabels.length, recordedLabels };
}

export async function deleteAttendanceRecord(
  studentId: number,
  groupId: number,
  lessonDate: string
): Promise<void> {
  await dbRun(
    'DELETE FROM attendance_records WHERE student_id = ? AND group_id = ? AND lesson_date = ?',
    [studentId, groupId, lessonDate]
  );
}

export async function getAllAttendanceForExport(filter?: {
  center_id?: number;
  group_id?: number;
  month?: string;
}): Promise<AttendanceRecord[]> {
  let sql = `
    SELECT a.*, s.full_name AS student_name, s.student_code, g.name AS group_name, c.name AS center_name
    FROM attendance_records a
    JOIN students s ON a.student_id = s.id
    JOIN educational_groups g ON a.group_id = g.id
    JOIN educational_centers c ON a.center_id = c.id
    WHERE 1=1
  `;
  const params: any[] = [];
  if (filter?.center_id) {
    sql += ' AND a.center_id = ?';
    params.push(filter.center_id);
  }
  if (filter?.group_id) {
    sql += ' AND a.group_id = ?';
    params.push(filter.group_id);
  }
  if (filter?.month) {
    sql += ' AND a.lesson_date LIKE ?';
    params.push(`${filter.month}%`);
  }
  sql += ' ORDER BY a.lesson_date DESC, s.student_code ASC';
  return dbQuery<AttendanceRecord>(sql, params);
}

/* =========================================================================
   6. PAYMENTS & INVOICES
   ========================================================================= */

export async function getNextInvoiceNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const maxRow = await dbQueryOne<{ max_seq: number | null }>(
    `SELECT MAX(CAST(SUBSTR(invoice_number, 10) AS INTEGER)) AS max_seq
     FROM payments
     WHERE invoice_number LIKE ?`,
    [`INV-${year}-%`]
  );

  const nextSeq = (Number(maxRow?.max_seq) || 0) + 1;
  const padded = String(nextSeq).padStart(4, '0');
  return `INV-${year}-${padded}`;
}

export async function createPayment(payment: {
  student_id: number;
  group_id: number;
  center_id: number;
  payment_type: 'lesson' | 'monthly' | 'booklet' | 'other';
  amount: number;
  payment_date?: string;
  associated_period: string;
  notes?: string;
}): Promise<PaymentRecord> {
  const dateStr = payment.payment_date || getLocalTodayIso();
  const timeStr = formatEnglishTime(new Date());
  const year = new Date().getFullYear();

  const targetGroup = await dbQueryOne<{ center_id: number }>(
    'SELECT center_id FROM educational_groups WHERE id = ?',
    [payment.group_id]
  );
  const canonicalCenterId = targetGroup?.center_id ?? payment.center_id;

  const insertedId = await dbTransaction(async (tx) => {
    const seqRow = await tx.queryOne<{ max_seq: number | null }>(
      `SELECT MAX(CAST(SUBSTR(invoice_number, 10) AS INTEGER)) AS max_seq
       FROM payments
       WHERE invoice_number LIKE ?`,
      [`INV-${year}-%`]
    );
    const currentMax = Number(seqRow?.max_seq || 0);
    const invoiceNumber = `INV-${year}-${String(currentMax + 1).padStart(4, '0')}`;

    const insertRes = await tx.run(
      `INSERT INTO payments (
        invoice_number, student_id, group_id, center_id, payment_type,
        amount, payment_date, payment_time, associated_period, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
      [
        invoiceNumber,
        payment.student_id,
        payment.group_id,
        canonicalCenterId,
        payment.payment_type,
        payment.amount,
        dateStr,
        timeStr,
        payment.associated_period.trim(),
        payment.notes?.trim() || null,
      ]
    );
    return Number(insertRes.lastInsertRowId || 0);
  });

  const fullRecord = await dbQueryOne<PaymentRecord>(
    `SELECT p.*, s.full_name AS student_name, s.student_code, g.name AS group_name, c.name AS center_name
     FROM payments p
     JOIN students s ON p.student_id = s.id
     JOIN educational_groups g ON p.group_id = g.id
     JOIN educational_centers c ON p.center_id = c.id
     WHERE p.id = ?`,
    [insertedId]
  );

  return fullRecord!;
}

export async function getPayments(filter?: {
  student_id?: number;
  group_id?: number;
  center_id?: number;
  startDate?: string;
  endDate?: string;
  month?: string;
  search?: string;
}): Promise<PaymentRecord[]> {
  let sql = `
    SELECT p.*, s.full_name AS student_name, s.student_code, g.name AS group_name, c.name AS center_name
    FROM payments p
    JOIN students s ON p.student_id = s.id
    JOIN educational_groups g ON p.group_id = g.id
    JOIN educational_centers c ON p.center_id = c.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (filter?.student_id) {
    sql += ' AND p.student_id = ?';
    params.push(filter.student_id);
  }
  if (filter?.group_id) {
    sql += ' AND p.group_id = ?';
    params.push(filter.group_id);
  }
  if (filter?.center_id) {
    sql += ' AND p.center_id = ?';
    params.push(filter.center_id);
  }
  if (filter?.month) {
    sql += ' AND p.payment_date LIKE ?';
    params.push(`${filter.month}%`);
  }
  if (filter?.startDate) {
    sql += ' AND p.payment_date >= ?';
    params.push(filter.startDate);
  }
  if (filter?.endDate) {
    sql += ' AND p.payment_date <= ?';
    params.push(filter.endDate);
  }
  if (filter?.search && filter.search.trim()) {
    const s = `%${filter.search.trim()}%`;
    sql += ` AND (s.full_name LIKE ? OR p.invoice_number LIKE ? OR CAST(s.student_code AS TEXT) LIKE ?)`;
    params.push(s, s, s);
  }

  sql += ' ORDER BY p.id DESC';
  return dbQuery<PaymentRecord>(sql, params);
}

export async function getPaymentById(id: number): Promise<PaymentRecord | null> {
  return dbQueryOne<PaymentRecord>(
    `SELECT p.*, s.full_name AS student_name, s.student_code, g.name AS group_name, c.name AS center_name
     FROM payments p
     JOIN students s ON p.student_id = s.id
     JOIN educational_groups g ON p.group_id = g.id
     JOIN educational_centers c ON p.center_id = c.id
     WHERE p.id = ?`,
    [id]
  );
}

export async function updatePayment(
  id: number,
  payment: {
    payment_type: 'lesson' | 'monthly' | 'booklet' | 'other';
    amount: number;
    payment_date: string;
    associated_period: string;
    notes?: string;
  }
): Promise<PaymentRecord> {
  await dbRun(
    `UPDATE payments SET
      payment_type = ?,
      amount = ?,
      payment_date = ?,
      associated_period = ?,
      notes = ?
     WHERE id = ?`,
    [
      payment.payment_type,
      payment.amount,
      payment.payment_date,
      payment.associated_period.trim(),
      payment.notes?.trim() || null,
      id,
    ]
  );

  const updated = await getPaymentById(id);
  if (!updated) throw new Error('تعذر العثور على الإيصال بعد التحديث');
  return updated;
}

export async function deletePayment(id: number): Promise<void> {
  await dbRun('DELETE FROM payments WHERE id = ?', [id]);
}

export interface UnpaidMonthSlot {
  key: string;
  monthNum: number;
  year: number;
  label: string;
}

export interface UnpaidMonthStudentRow {
  student: Student;
  centerId: number;
  centerName: string;
  groupName: string;
  subjectName: string;
  monthlyFee: number;
  unpaidMonths: UnpaidMonthSlot[];
  unpaidMonthsText: string;
  remainingAmount: number;
}

const UNPAID_MONTH_DEFS = [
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

function paymentMatchesMonthYear(
  payment: PaymentRecord,
  monthNum: number,
  year: number
): boolean {
  const period = (payment.associated_period || '').trim();
  const dateStr = (payment.payment_date || '').trim();
  const mObj = UNPAID_MONTH_DEFS.find((m) => m.num === monthNum);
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

function parseStudentRegYM(regDate?: string | null): { year: number; month: number } {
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

export async function getStudentsWithUnpaidMonths(filter?: {
  center_id?: number;
  group_id?: number;
  month?: string; // 'all' or 'YYYY-MM'
}): Promise<UnpaidMonthStudentRow[]> {
  const [students, groups, centers, monthlyPayments] = await Promise.all([
    getStudents({ is_archived: 0 }),
    getGroups(),
    getCenters(),
    dbQuery<PaymentRecord>(`SELECT * FROM payments WHERE payment_type = 'monthly'`),
  ]);

  const groupMap = new Map<number, EducationalGroup>();
  groups.forEach((g) => groupMap.set(g.id, g));

  const centerMap = new Map<number, EducationalCenter>();
  centers.forEach((c) => centerMap.set(c.id, c));

  const paymentsByStudent = new Map<number, PaymentRecord[]>();
  monthlyPayments.forEach((p) => {
    const arr = paymentsByStudent.get(p.student_id) || [];
    arr.push(p);
    paymentsByStudent.set(p.student_id, arr);
  });

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  const curTotalMonths = curYear * 12 + curMonth;

  const targetMonthParam = filter?.month && filter.month !== 'all' ? filter.month.trim() : null;
  let targetYear = 0;
  let targetMonthNum = 0;
  if (targetMonthParam) {
    const parts = targetMonthParam.split('-');
    if (parts.length === 2) {
      targetYear = parseInt(parts[0], 10);
      targetMonthNum = parseInt(parts[1], 10);
    }
  }

  const results: UnpaidMonthStudentRow[] = [];

  for (const st of students) {
    const grp = groupMap.get(st.group_id);
    const effectiveCenterId = st.center_id || grp?.center_id || 0;

    if (filter?.center_id && effectiveCenterId !== Number(filter.center_id)) continue;
    if (filter?.group_id && st.group_id !== Number(filter.group_id)) continue;

    let monthlyFee = grp?.monthly_price ?? 500;
    if (st.discount_type && st.discount_type !== 'none') {
      if (st.discount_type === 'percentage') {
        monthlyFee = Math.max(0, Math.round(monthlyFee * (1 - (st.discount_value || 0) / 100)));
      } else {
        monthlyFee = Math.max(0, monthlyFee - (st.discount_value || 0));
      }
    }
    if (monthlyFee <= 0) continue;

    const reg = parseStudentRegYM(st.registration_date);
    const regTotalMonths = reg.year * 12 + reg.month;
    const stPayments = paymentsByStudent.get(st.id) || [];

    const unpaidMonths: UnpaidMonthSlot[] = [];

    if (targetYear > 0 && targetMonthNum >= 1 && targetMonthNum <= 12) {
      const targetTotalMonths = targetYear * 12 + targetMonthNum;
      if (regTotalMonths <= targetTotalMonths) {
        const isPaid = stPayments.some((p) =>
          paymentMatchesMonthYear(p, targetMonthNum, targetYear)
        );
        if (!isPaid) {
          const mDef = UNPAID_MONTH_DEFS[targetMonthNum - 1];
          unpaidMonths.push({
            key: `${targetYear}-${String(targetMonthNum).padStart(2, '0')}`,
            monthNum: targetMonthNum,
            year: targetYear,
            label: `${mDef.ar} ${targetYear}`,
          });
        }
      }
    } else {
      if (regTotalMonths <= curTotalMonths) {
        const totalElapsed = curTotalMonths - regTotalMonths + 1;
        const startOffset = Math.max(0, totalElapsed - 24);
        for (let i = startOffset; i < totalElapsed; i++) {
          const zb = reg.month - 1 + i;
          const y = reg.year + Math.floor(zb / 12);
          const m = (zb % 12) + 1;
          const isPaid = stPayments.some((p) => paymentMatchesMonthYear(p, m, y));
          if (!isPaid) {
            const mDef = UNPAID_MONTH_DEFS[m - 1];
            unpaidMonths.push({
              key: `${y}-${String(m).padStart(2, '0')}`,
              monthNum: m,
              year: y,
              label: `${mDef.ar} ${y}`,
            });
          }
        }
      }
    }

    if (unpaidMonths.length === 0) continue;

    const cnt = centerMap.get(effectiveCenterId);
    results.push({
      student: st,
      centerId: effectiveCenterId,
      centerName: cnt?.name || st.center_name || 'السنتر',
      groupName: grp?.name || st.group_name || 'المجموعة',
      subjectName: grp?.subject || st.group_subject || st.subject || '',
      monthlyFee,
      unpaidMonths,
      unpaidMonthsText: unpaidMonths.map((u) => u.label).join('، '),
      remainingAmount: unpaidMonths.length * monthlyFee,
    });
  }

  results.sort((a, b) => {
    if (b.unpaidMonths.length !== a.unpaidMonths.length) {
      return b.unpaidMonths.length - a.unpaidMonths.length;
    }
    return a.student.student_code - b.student.student_code;
  });

  return results;
}

export interface ExcelImportPaymentRow {
  rowNumber: number;
  invoice_number?: string | null;
  student_code?: number | null;
  student_name?: string | null;
  center_name?: string | null;
  group_name?: string | null;
  payment_type: 'lesson' | 'monthly' | 'booklet' | 'other';
  associated_period: string;
  amount: number;
  payment_date?: string | null;
  payment_time?: string | null;
  notes?: string | null;
}

export interface BulkImportPaymentsOptions {
  duplicateMode: 'skip_existing_invoice' | 'update_existing_invoice' | 'always_create_new';
  autoCreateMissingStudentsAndGroups: boolean;
  fallbackCenterId?: number;
  fallbackGroupId?: number;
}

export interface BulkImportPaymentsResult {
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  createdStudentsCount: number;
  createdCentersCount: number;
  createdGroupsCount: number;
}

export async function bulkImportPayments(
  rows: ExcelImportPaymentRow[],
  options: BulkImportPaymentsOptions
): Promise<BulkImportPaymentsResult> {
  const todayIso = getLocalTodayIso();
  const defaultTime = formatEnglishTime(new Date());

  return dbTransaction(async (tx) => {
    const centerRows = await tx.query<{ id: number; name: string }>('SELECT id, name FROM educational_centers');
    const centerMap = new Map<string, number>();
    let firstCenterId: number | null = options.fallbackCenterId ?? null;
    for (const r of centerRows) {
      const cId = Number(r.id);
      const cName = String(r.name || '');
      if (!firstCenterId) firstCenterId = cId;
      centerMap.set(normalizeArabicLookupKey(cName), cId);
    }

    const groupRows = await tx.query<{ id: number; center_id: number; name: string; stage: string; grade: string }>(
      'SELECT id, center_id, name, stage, grade FROM educational_groups'
    );
    const groupByCenterAndName = new Map<string, { id: number; center_id: number; stage: string; grade: string }>();
    const groupByNameOnly = new Map<string, { id: number; center_id: number; stage: string; grade: string }>();
    const groupById = new Map<number, { id: number; center_id: number; stage: string; grade: string }>();
    let fallbackGroup: { id: number; center_id: number; stage: string; grade: string } | null = null;

    for (const r of groupRows) {
      const gObj = {
        id: Number(r.id),
        center_id: Number(r.center_id),
        stage: String(r.stage || 'الثانوية'),
        grade: String(r.grade || 'الصف الأول الثانوي'),
      };
      const gNameNorm = normalizeArabicLookupKey(String(r.name || ''));
      groupById.set(gObj.id, gObj);
      groupByCenterAndName.set(`${gObj.center_id}|${gNameNorm}`, gObj);
      if (!groupByNameOnly.has(gNameNorm)) {
        groupByNameOnly.set(gNameNorm, gObj);
      }
      if (options.fallbackGroupId && gObj.id === options.fallbackGroupId) {
        fallbackGroup = gObj;
      }
      if (!fallbackGroup) {
        fallbackGroup = gObj;
      }
    }

    const teacherSubjRow = await tx.queryOne<{ subject_name: string | null }>(
      'SELECT subject_name FROM teachers_settings WHERE id = 1'
    );
    const defaultSubject = String(teacherSubjRow?.subject_name || 'المادة العامة');

    const studentRows = await tx.query<{
      id: number;
      student_code: number;
      full_name: string;
      group_id: number;
      center_id: number;
      is_archived: number;
    }>('SELECT id, student_code, full_name, group_id, center_id, COALESCE(is_archived, 0) AS is_archived FROM students');
    type CachedStudent = {
      id: number;
      student_code: number;
      full_name: string;
      group_id: number;
      center_id: number;
      is_archived: number;
    };
    const codeToStudent = new Map<number, CachedStudent>();
    const nameToStudents = new Map<string, CachedStudent[]>();
    const usedCodes = new Set<number>();
    let maxCode = 0;

    for (const r of studentRows) {
      const st: CachedStudent = {
        id: Number(r.id),
        student_code: Number(r.student_code),
        full_name: String(r.full_name || ''),
        group_id: Number(r.group_id),
        center_id: Number(r.center_id),
        is_archived: Number(r.is_archived || 0),
      };
      if (st.student_code > 0) {
        codeToStudent.set(st.student_code, st);
        usedCodes.add(st.student_code);
        if (st.student_code > maxCode) maxCode = st.student_code;
      }
      const normName = normalizeArabicLookupKey(st.full_name);
      if (normName) {
        const arr = nameToStudents.get(normName) || [];
        arr.push(st);
        nameToStudents.set(normName, arr);
      }
    }

    let nextAutoCode = Math.max(1, maxCode + 1);
    const allocateNextCode = () => {
      while (usedCodes.has(nextAutoCode)) nextAutoCode++;
      const assigned = nextAutoCode;
      usedCodes.add(assigned);
      nextAutoCode++;
      return assigned;
    };

    const paymentRows = await tx.query<{ id: number; invoice_number: string; student_id: number; payment_date: string }>(
      'SELECT id, invoice_number, student_id, payment_date FROM payments'
    );
    const invoiceToInfo = new Map<string, { id: number; student_id: number; payment_date: string }>();
    const maxSeqByYear = new Map<string, number>();
    for (const r of paymentRows) {
      const pId = Number(r.id);
      const inv = String(r.invoice_number || '').trim();
      const stId = Number(r.student_id || 0);
      const pDate = String(r.payment_date || '').trim();
      if (inv) {
        invoiceToInfo.set(inv.toUpperCase(), { id: pId, student_id: stId, payment_date: pDate });
        const m = inv.match(/^INV-(\d{4})-(\d+)$/i);
        if (m) {
          const yr = m[1];
          const seq = Number(m[2]);
          if (seq > (maxSeqByYear.get(yr) || 0)) {
            maxSeqByYear.set(yr, seq);
          }
        }
      }
    }

    const allocateNextInvoiceNumber = (dateStr: string): string => {
      const yearMatch = (dateStr || '').match(/^(\d{4})/);
      const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
      let seq = (maxSeqByYear.get(year) || 0) + 1;
      let candidate = `INV-${year}-${String(seq).padStart(4, '0')}`;
      while (invoiceToInfo.has(candidate.toUpperCase())) {
        seq++;
        candidate = `INV-${year}-${String(seq).padStart(4, '0')}`;
      }
      maxSeqByYear.set(year, seq);
      return candidate;
    };

    let createdCentersCount = 0;
    let createdGroupsCount = 0;
    let createdStudentsCount = 0;

    const ensureCenterByName = async (centerNameRaw: string): Promise<number> => {
      const cleaned = centerNameRaw.trim();
      const norm = normalizeArabicLookupKey(cleaned);
      if (norm && norm !== normalizeArabicLookupKey('بدون سنتر')) {
        const existing = centerMap.get(norm);
        if (existing) return existing;

        if (options.autoCreateMissingStudentsAndGroups) {
          const insertCenterRes = await tx.run(
            `INSERT INTO educational_centers (name, location, created_at, is_active)
             VALUES (?, ?, datetime('now', 'localtime'), 1)`,
            [cleaned, 'تم إنشاؤه تلقائياً عند استيراد مدفوعات Excel']
          );
          const newId = Number(insertCenterRes.lastInsertRowId || 0);
          centerMap.set(norm, newId);
          if (!firstCenterId) firstCenterId = newId;
          createdCentersCount++;
          return newId;
        }
      }
      if (firstCenterId) return firstCenterId;
      const fallbackCenterRes = await tx.run(
        `INSERT INTO educational_centers (name, location, created_at, is_active)
         VALUES ('السنتر الرئيسي', 'تم إنشاؤه تلقائياً', datetime('now', 'localtime'), 1)`
      );
      firstCenterId = Number(fallbackCenterRes.lastInsertRowId || 0);
      centerMap.set(normalizeArabicLookupKey('السنتر الرئيسي'), firstCenterId);
      createdCentersCount++;
      return firstCenterId;
    };

    const resolveGroupByNames = async (
      groupNameRaw?: string | null,
      centerNameRaw?: string | null
    ): Promise<{ id: number; center_id: number; stage: string; grade: string } | null> => {
      const cleanGroup = (groupNameRaw || '').trim();
      const cleanCenter = (centerNameRaw || '').trim();
      const normGroup = normalizeArabicLookupKey(cleanGroup);
      const normCenter = normalizeArabicLookupKey(cleanCenter);
      const isValidGroup =
        Boolean(normGroup) && normGroup !== normalizeArabicLookupKey('بدون مجموعة');

      if (!isValidGroup) return null;

      if (normCenter && centerMap.has(normCenter)) {
        const cId = centerMap.get(normCenter)!;
        const exact = groupByCenterAndName.get(`${cId}|${normGroup}`);
        if (exact) return exact;
      }
      const byName = groupByNameOnly.get(normGroup);
      if (byName) return byName;

      if (options.autoCreateMissingStudentsAndGroups) {
        const targetCenterId = await ensureCenterByName(cleanCenter);
        const stageVal = 'الثانوية';
        const gradeVal = 'الصف الأول الثانوي';
        const insertGroupRes = await tx.run(
          `INSERT INTO educational_groups (
            center_id, name, stage, grade, subject,
            lesson_days, weekly_days_count, hours_count,
            start_time, end_time, price_per_lesson, monthly_price, notes, created_at, is_active
          ) VALUES (?, ?, ?, ?, ?, '["السبت","الثلاثاء"]', 2, 2, '16:00', '18:00', 0, 0, 'مجموعة مستوردة من مدفوعات Excel', datetime('now', 'localtime'), 1)`,
          [targetCenterId, cleanGroup, stageVal, gradeVal, defaultSubject]
        );
        const newGroupId = Number(insertGroupRes.lastInsertRowId || 0);
        const gObj = { id: newGroupId, center_id: targetCenterId, stage: stageVal, grade: gradeVal };
        groupById.set(newGroupId, gObj);
        groupByCenterAndName.set(`${targetCenterId}|${normGroup}`, gObj);
        if (!groupByNameOnly.has(normGroup)) groupByNameOnly.set(normGroup, gObj);
        if (!fallbackGroup) fallbackGroup = gObj;
        createdGroupsCount++;
        return gObj;
      }

      return null;
    };

    const ensureDefaultGroup = async (): Promise<{ id: number; center_id: number; stage: string; grade: string }> => {
      if (fallbackGroup) return fallbackGroup;
      const cId = await ensureCenterByName('');
      const insertDefaultGroupRes = await tx.run(
        `INSERT INTO educational_groups (
          center_id, name, stage, grade, subject,
          lesson_days, weekly_days_count, hours_count,
          start_time, end_time, price_per_lesson, monthly_price, notes, created_at, is_active
        ) VALUES (?, 'المجموعة العامة', 'الثانوية', 'الصف الأول الثانوي', ?, '["السبت","الثلاثاء"]', 2, 2, '16:00', '18:00', 0, 0, 'مجموعة افتراضية', datetime('now', 'localtime'), 1)`,
        [cId, defaultSubject]
      );
      fallbackGroup = {
        id: Number(insertDefaultGroupRes.lastInsertRowId || 0),
        center_id: cId,
        stage: 'الثانوية',
        grade: 'الصف الأول الثانوي',
      };
      groupById.set(fallbackGroup.id, fallbackGroup);
      groupByCenterAndName.set(`${cId}|${normalizeArabicLookupKey('المجموعة العامة')}`, fallbackGroup);
      groupByNameOnly.set(normalizeArabicLookupKey('المجموعة العامة'), fallbackGroup);
      createdGroupsCount++;
      return fallbackGroup;
    };

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const row of rows) {
      const amountNum = Number(row.amount);
      if (!Number.isFinite(amountNum) || amountNum < 0) {
        skippedCount++;
        continue;
      }

      const cleanName = (row.student_name || '').trim();
      const normName = normalizeArabicLookupKey(cleanName);
      const requestedCode =
        row.student_code && Number.isFinite(row.student_code) && row.student_code > 0
          ? Math.floor(Number(row.student_code))
          : null;

      if (!cleanName && !requestedCode) {
        skippedCount++;
        continue;
      }

      let explicitGroup = await resolveGroupByNames(row.group_name, row.center_name);

      // Resolve student
      let matchedStudent: CachedStudent | null = null;
      if (requestedCode && codeToStudent.has(requestedCode)) {
        const byCode = codeToStudent.get(requestedCode)!;
        if (!normName || normalizeArabicLookupKey(byCode.full_name) === normName) {
          matchedStudent = byCode;
        }
      }

      if (!matchedStudent && normName) {
        const candidates = nameToStudents.get(normName) || [];
        if (candidates.length > 0) {
          matchedStudent =
            (explicitGroup && candidates.find((c) => c.group_id === explicitGroup!.id && c.is_archived === 0)) ||
            candidates.find((c) => c.is_archived === 0) ||
            candidates[0];
        }
      }

      if (!matchedStudent && requestedCode && codeToStudent.has(requestedCode) && !normName) {
        matchedStudent = codeToStudent.get(requestedCode)!;
      }

      if (!matchedStudent) {
        if (!options.autoCreateMissingStudentsAndGroups) {
          skippedCount++;
          continue;
        }
        const studentGroup = explicitGroup || await ensureDefaultGroup();
        const assignedCode =
          requestedCode && !usedCodes.has(requestedCode)
            ? requestedCode
            : allocateNextCode();
        usedCodes.add(assignedCode);
        if (assignedCode >= nextAutoCode) nextAutoCode = assignedCode + 1;

        const studentFullName = cleanName || `طالب #${assignedCode}`;
        const insertStudentRes = await tx.run(
          `INSERT INTO students (
            student_code, full_name, group_id, center_id, stage, grade,
            parent_whatsapp, student_phone, registration_date, has_sibling,
            discount_type, discount_value, notes, is_archived, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, '', NULL, ?, 0, 'none', 0, 'تم إنشاؤه تلقائياً عند استيراد المدفوعات', 0, datetime('now', 'localtime'))`,
          [
            assignedCode,
            studentFullName,
            studentGroup.id,
            studentGroup.center_id,
            studentGroup.stage,
            studentGroup.grade,
            todayIso,
          ]
        );
        const newStId = Number(insertStudentRes.lastInsertRowId || 0);
        matchedStudent = {
          id: newStId,
          student_code: assignedCode,
          full_name: studentFullName,
          group_id: studentGroup.id,
          center_id: studentGroup.center_id,
          is_archived: 0,
        };
        codeToStudent.set(assignedCode, matchedStudent);
        const stNorm = normalizeArabicLookupKey(studentFullName);
        if (stNorm) {
          const arr = nameToStudents.get(stNorm) || [];
          arr.push(matchedStudent);
          nameToStudents.set(stNorm, arr);
        }
        createdStudentsCount++;
      }

      const finalGroup =
        explicitGroup ||
        groupById.get(matchedStudent.group_id) ||
        await ensureDefaultGroup();
      const canonicalCenterId = finalGroup.center_id || matchedStudent.center_id;

      const payDate = (row.payment_date || '').trim() || todayIso;
      const payTime = sanitizeToEnglishTime(row.payment_time) || defaultTime;
      const periodText = (row.associated_period || '').trim() || 'سداد مستورد';
      const notesText = row.notes?.trim() || null;
      const payType: 'lesson' | 'monthly' | 'booklet' | 'other' =
        row.payment_type === 'lesson' ||
        row.payment_type === 'monthly' ||
        row.payment_type === 'booklet' ||
        row.payment_type === 'other'
          ? row.payment_type
          : 'monthly';

      const cleanInvoice = (row.invoice_number || '').trim();
      const existingPayment = cleanInvoice ? invoiceToInfo.get(cleanInvoice.toUpperCase()) : undefined;
      const isSameStudentAndMonth =
        Boolean(existingPayment) &&
        existingPayment!.student_id === matchedStudent.id &&
        existingPayment!.payment_date.slice(0, 7) === payDate.slice(0, 7);

      if (existingPayment && isSameStudentAndMonth) {
        if (options.duplicateMode === 'skip_existing_invoice') {
          skippedCount++;
          continue;
        }
        if (options.duplicateMode === 'update_existing_invoice') {
          await tx.run(
            `UPDATE payments SET
              student_id = ?,
              group_id = ?,
              center_id = ?,
              payment_type = ?,
              amount = ?,
              payment_date = ?,
              payment_time = ?,
              associated_period = ?,
              notes = ?
            WHERE id = ?`,
            [
              matchedStudent.id,
              finalGroup.id,
              canonicalCenterId,
              payType,
              amountNum,
              payDate,
              payTime,
              periodText,
              notesText,
              existingPayment.id,
            ]
          );
          updatedCount++;
          continue;
        }
      }

      const finalInvoice =
        options.duplicateMode !== 'always_create_new' &&
        cleanInvoice &&
        !invoiceToInfo.has(cleanInvoice.toUpperCase())
          ? cleanInvoice
          : allocateNextInvoiceNumber(payDate);

      const insertPayRes = await tx.run(
        `INSERT INTO payments (
          invoice_number, student_id, group_id, center_id, payment_type,
          amount, payment_date, payment_time, associated_period, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
        [
          finalInvoice,
          matchedStudent.id,
          finalGroup.id,
          canonicalCenterId,
          payType,
          amountNum,
          payDate,
          payTime,
          periodText,
          notesText,
        ]
      );
      const insertedPayId = Number(insertPayRes.lastInsertRowId || 0);
      invoiceToInfo.set(finalInvoice.toUpperCase(), {
        id: insertedPayId,
        student_id: matchedStudent.id,
        payment_date: payDate,
      });
      const mInv = finalInvoice.match(/^INV-(\d{4})-(\d+)$/i);
      if (mInv) {
        const seq = Number(mInv[2]);
        if (seq > (maxSeqByYear.get(mInv[1]) || 0)) {
          maxSeqByYear.set(mInv[1], seq);
        }
      }
      insertedCount++;
    }

    return {
      totalRows: rows.length,
      insertedCount,
      updatedCount,
      skippedCount,
      createdStudentsCount,
      createdCentersCount,
      createdGroupsCount,
    };
  });
}

export interface PaymentsMonthDeleteSummary {
  month: string; // YYYY-MM
  count: number;
  totalAmount: number;
}

export interface PaymentsDeletePreviewSummary {
  totalCount: number;
  totalAmount: number;
  months: PaymentsMonthDeleteSummary[];
}

/**
 * Returns total payment counts/amounts and a per-month breakdown for safe bulk deletion preview.
 */
export async function getPaymentsDeletePreviewSummary(): Promise<PaymentsDeletePreviewSummary> {
  const totalsRow = await dbQueryOne<{ count: number; total_amount: number }>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total_amount FROM payments`
  );

  const monthRows = await dbQuery<{ month: string; count: number; total_amount: number }>(
    `SELECT SUBSTR(payment_date, 1, 7) AS month,
            COUNT(*) AS count,
            COALESCE(SUM(amount), 0) AS total_amount
     FROM payments
     WHERE payment_date IS NOT NULL AND LENGTH(TRIM(payment_date)) >= 7
     GROUP BY SUBSTR(payment_date, 1, 7)
     ORDER BY month DESC`
  );

  return {
    totalCount: Number(totalsRow?.count || 0),
    totalAmount: Number(totalsRow?.total_amount || 0),
    months: monthRows
      .filter((r) => /^\d{4}-\d{2}$/.test(r.month))
      .map((r) => ({
        month: r.month,
        count: Number(r.count || 0),
        totalAmount: Number(r.total_amount || 0),
      })),
  };
}

/**
 * Deletes either ALL payments or payments belonging to selected YYYY-MM months inside a transaction.
 */
export async function deletePaymentsBulk(options: {
  scope: 'all' | 'months';
  months?: string[];
}): Promise<{ deletedCount: number }> {
  return dbTransaction(async (tx) => {
    if (options.scope === 'all') {
      const countRow = await tx.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM payments');
      const deletedCount = Number(countRow?.count || 0);
      await tx.run('DELETE FROM payments');
      return { deletedCount };
    }

    const cleanMonths = Array.from(
      new Set((options.months || []).map((m) => m.trim()).filter((m) => /^\d{4}-\d{2}$/.test(m)))
    );
    if (cleanMonths.length === 0) {
      throw new Error('يرجى تحديد شهر واحد على الأقل للحذف.');
    }

    const placeholders = cleanMonths.map(() => '?').join(',');
    const countRow = await tx.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM payments WHERE SUBSTR(payment_date, 1, 7) IN (${placeholders})`,
      cleanMonths
    );
    const deletedCount = Number(countRow?.count || 0);
    await tx.run(
      `DELETE FROM payments WHERE SUBSTR(payment_date, 1, 7) IN (${placeholders})`,
      cleanMonths
    );
    return { deletedCount };
  });
}

/* =========================================================================
   7. EXAMS & GRADES
   ========================================================================= */

export async function getExams(filter?: {
  month?: string;
  group_id?: number;
  center_id?: number;
}): Promise<Exam[]> {
  let sql = `
    SELECT e.*, g.name AS group_name, c.name AS center_name,
      (SELECT COUNT(*) FROM exam_grades eg WHERE eg.exam_id = e.id AND eg.score IS NOT NULL) AS graded_count,
      (SELECT COUNT(*) FROM students s WHERE s.group_id = e.group_id AND s.is_archived = 0) AS total_students,
      (SELECT AVG(score) FROM exam_grades eg WHERE eg.exam_id = e.id AND eg.score IS NOT NULL) AS average_score
    FROM exams e
    JOIN educational_groups g ON e.group_id = g.id
    JOIN educational_centers c ON e.center_id = c.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (filter?.month) {
    sql += ' AND e.month = ?';
    params.push(filter.month);
  }
  if (filter?.group_id) {
    sql += ' AND e.group_id = ?';
    params.push(filter.group_id);
  }
  if (filter?.center_id) {
    sql += ' AND e.center_id = ?';
    params.push(filter.center_id);
  }

  sql += ' ORDER BY e.exam_date DESC, e.week_number ASC';
  return dbQuery<Exam>(sql, params);
}

export async function createExam(data: {
  center_id: number;
  group_id: number;
  exam_name: string;
  month: string;
  week_number: number;
  exam_date: string;
  max_score: number;
  is_no_exam?: boolean;
}): Promise<number> {
  const targetGroup = await dbQueryOne<{ center_id: number }>(
    'SELECT center_id FROM educational_groups WHERE id = ?',
    [data.group_id]
  );
  const canonicalCenterId = targetGroup?.center_id ?? data.center_id;

  const res = await dbRun(
    `INSERT INTO exams (
      center_id, group_id, exam_name, month, week_number,
      exam_date, max_score, is_no_exam, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
    [
      canonicalCenterId,
      data.group_id,
      data.exam_name.trim(),
      data.month,
      data.week_number,
      data.exam_date,
      data.max_score,
      data.is_no_exam ? 1 : 0,
    ]
  );
  return res.lastInsertRowId;
}

export async function updateExam(
  examId: number,
  data: {
    center_id: number;
    group_id: number;
    exam_name: string;
    month: string;
    week_number: number;
    exam_date: string;
    max_score: number;
    is_no_exam?: boolean;
  }
): Promise<void> {
  const targetGroup = await dbQueryOne<{ center_id: number }>(
    'SELECT center_id FROM educational_groups WHERE id = ?',
    [data.group_id]
  );
  const canonicalCenterId = targetGroup?.center_id ?? data.center_id;

  await dbRun(
    `UPDATE exams
     SET center_id = ?,
         group_id = ?,
         exam_name = ?,
         month = ?,
         week_number = ?,
         exam_date = ?,
         max_score = ?,
         is_no_exam = ?
     WHERE id = ?`,
    [
      canonicalCenterId,
      data.group_id,
      data.exam_name.trim(),
      data.month,
      data.week_number,
      data.exam_date,
      data.max_score,
      data.is_no_exam ? 1 : 0,
      examId,
    ]
  );
}

export async function getExamGrades(examId: number): Promise<{
  exam: Exam;
  grades: {
    student: Student;
    grade: ExamGrade | null;
  }[];
}> {
  const exam = await dbQueryOne<Exam>(
    `SELECT e.*, g.name AS group_name, c.name AS center_name
     FROM exams e
     JOIN educational_groups g ON e.group_id = g.id
     JOIN educational_centers c ON e.center_id = c.id
     WHERE e.id = ?`,
    [examId]
  );
  if (!exam) throw new Error('Exam not found');

  const students = await dbQuery<Student>(
    `SELECT s.*, g.name as group_name, c.name as center_name
     FROM students s
     JOIN educational_groups g ON s.group_id = g.id
     JOIN educational_centers c ON s.center_id = c.id
     WHERE s.group_id = ? AND s.is_archived = 0
     ORDER BY s.student_code ASC`,
    [exam.group_id]
  );

  const existingGrades = await dbQuery<ExamGrade>(
    'SELECT * FROM exam_grades WHERE exam_id = ?',
    [examId]
  );
  const gradeMap = new Map<number, ExamGrade>();
  existingGrades.forEach((g) => gradeMap.set(g.student_id, g));

  const list = students.map((st) => ({
    student: st,
    grade: gradeMap.get(st.id) || null,
  }));

  return { exam, grades: list };
}

export async function saveExamGrade(data: {
  exam_id: number;
  student_id: number;
  score: number | null;
  is_absent: boolean;
  notes?: string;
}): Promise<void> {
  await dbRun(
    `INSERT INTO exam_grades (exam_id, student_id, score, is_absent, notes, created_at)
     VALUES (?, ?, ?, ?, ?, datetime('now', 'localtime'))
     ON CONFLICT(exam_id, student_id) DO UPDATE SET
       score = excluded.score,
       is_absent = excluded.is_absent,
       notes = excluded.notes`,
    [
      data.exam_id,
      data.student_id,
      data.score,
      data.is_absent ? 1 : 0,
      data.notes?.trim() || null,
    ]
  );
}

export async function deleteExam(examId: number): Promise<void> {
  await dbTransaction(async (tx) => {
    await tx.run('DELETE FROM exam_grades WHERE exam_id = ?', [examId]);
    await tx.run('DELETE FROM exams WHERE id = ?', [examId]);
  });
}

export async function deleteExamGrade(examId: number, studentId: number): Promise<void> {
  await dbRun('DELETE FROM exam_grades WHERE exam_id = ? AND student_id = ?', [examId, studentId]);
}

export interface ExportExamGradeRow {
  exam_id: number;
  exam_name: string;
  month: string;
  week_number: number;
  exam_date: string;
  max_score: number;
  is_no_exam: number;
  center_id: number;
  center_name: string;
  group_id: number;
  group_name: string;
  student_id: number;
  student_code: number;
  student_name: string;
  score: number | null;
  is_absent: number;
  notes: string | null;
}

export async function getAllExamGradesForExport(filter?: {
  center_id?: number;
  group_id?: number;
  month?: string;
}): Promise<ExportExamGradeRow[]> {
  let sql = `
    SELECT
      e.id AS exam_id,
      e.exam_name,
      e.month,
      e.week_number,
      e.exam_date,
      e.max_score,
      e.is_no_exam,
      e.center_id,
      c.name AS center_name,
      e.group_id,
      g.name AS group_name,
      s.id AS student_id,
      s.student_code,
      s.full_name AS student_name,
      eg.score,
      COALESCE(eg.is_absent, 1) AS is_absent,
      eg.notes
    FROM exams e
    JOIN educational_groups g ON e.group_id = g.id
    JOIN educational_centers c ON e.center_id = c.id
    JOIN students s ON s.group_id = e.group_id AND COALESCE(s.is_archived, 0) = 0
    LEFT JOIN exam_grades eg ON eg.exam_id = e.id AND eg.student_id = s.id
    WHERE 1=1
  `;
  const params: any[] = [];
  if (filter?.center_id) {
    sql += ' AND e.center_id = ?';
    params.push(filter.center_id);
  }
  if (filter?.group_id) {
    sql += ' AND e.group_id = ?';
    params.push(filter.group_id);
  }
  if (filter?.month) {
    sql += ' AND e.month = ?';
    params.push(filter.month);
  }
  sql += ' ORDER BY e.month DESC, e.week_number ASC, g.name ASC, s.student_code ASC';
  return dbQuery<ExportExamGradeRow>(sql, params);
}

export interface FullScoreStudentRow {
  exam_id: number;
  exam_name: string;
  month: string;
  week_number: number;
  exam_date: string;
  max_score: number;
  center_id: number;
  center_name: string;
  group_id: number;
  group_name: string;
  student_id: number;
  student_code: number;
  student_name: string;
  parent_whatsapp: string;
  score: number;
}

export async function getFullScoreExamStudents(filter?: {
  month?: string;
  group_id?: number;
}): Promise<FullScoreStudentRow[]> {
  let sql = `
    SELECT
      e.id AS exam_id,
      e.exam_name,
      e.month,
      e.week_number,
      e.exam_date,
      e.max_score,
      e.center_id,
      c.name AS center_name,
      e.group_id,
      g.name AS group_name,
      s.id AS student_id,
      s.student_code,
      s.full_name AS student_name,
      COALESCE(s.parent_whatsapp, '') AS parent_whatsapp,
      eg.score
    FROM exam_grades eg
    JOIN exams e ON eg.exam_id = e.id
    JOIN students s ON eg.student_id = s.id
    JOIN educational_groups g ON e.group_id = g.id
    JOIN educational_centers c ON e.center_id = c.id
    WHERE COALESCE(s.is_archived, 0) = 0
      AND COALESCE(e.is_no_exam, 0) = 0
      AND e.max_score > 0
      AND COALESCE(eg.is_absent, 0) = 0
      AND eg.score IS NOT NULL
      AND eg.score >= e.max_score
  `;
  const params: any[] = [];

  if (filter?.month && filter.month !== 'all') {
    sql += ' AND e.month = ?';
    params.push(filter.month);
  }
  if (filter?.group_id) {
    sql += ' AND e.group_id = ?';
    params.push(filter.group_id);
  }

  sql += ' ORDER BY e.month DESC, e.week_number ASC, g.name ASC, s.student_code ASC';
  return dbQuery<FullScoreStudentRow>(sql, params);
}

export async function getHighScoreExamStudents(filter: {
  center_id?: number;
  group_id?: number;
  month?: string;
  week_number?: number;
  score: number;
  mode?: 'gte' | 'eq';
}): Promise<FullScoreStudentRow[]> {
  let sql = `
    SELECT
      e.id AS exam_id,
      e.exam_name,
      e.month,
      e.week_number,
      e.exam_date,
      e.max_score,
      e.center_id,
      c.name AS center_name,
      e.group_id,
      g.name AS group_name,
      s.id AS student_id,
      s.student_code,
      s.full_name AS student_name,
      COALESCE(s.parent_whatsapp, '') AS parent_whatsapp,
      eg.score
    FROM exam_grades eg
    JOIN exams e ON eg.exam_id = e.id
    JOIN students s ON eg.student_id = s.id
    JOIN educational_groups g ON e.group_id = g.id
    JOIN educational_centers c ON e.center_id = c.id
    WHERE COALESCE(s.is_archived, 0) = 0
      AND COALESCE(e.is_no_exam, 0) = 0
      AND e.max_score > 0
      AND COALESCE(eg.is_absent, 0) = 0
      AND eg.score IS NOT NULL
  `;
  const params: any[] = [];

  if (filter.mode === 'eq') {
    sql += ' AND eg.score = ?';
  } else {
    sql += ' AND eg.score >= ?';
  }
  params.push(filter.score);

  if (filter.center_id) {
    sql += ' AND e.center_id = ?';
    params.push(filter.center_id);
  }
  if (filter.group_id) {
    sql += ' AND e.group_id = ?';
    params.push(filter.group_id);
  }
  if (filter.month && filter.month !== 'all') {
    sql += ' AND e.month = ?';
    params.push(filter.month);
  }
  if (filter.week_number) {
    sql += ' AND e.week_number = ?';
    params.push(filter.week_number);
  }

  sql += ' ORDER BY eg.score DESC, e.month DESC, e.week_number ASC, g.name ASC, s.student_code ASC';
  return dbQuery<FullScoreStudentRow>(sql, params);
}

export interface ExcelImportExamGradeRow {
  rowNumber: number;
  month: string;
  week_number: number;
  exam_name: string;
  exam_date?: string | null;
  max_score: number;
  is_no_exam?: boolean;
  center_name?: string | null;
  group_name?: string | null;
  student_code?: number | null;
  student_name?: string | null;
  score: number | null;
  is_absent: boolean;
  notes?: string | null;
}

export interface BulkImportExamGradesOptions {
  duplicateMode: 'update_existing' | 'skip_existing';
  autoCreateMissingEntities: boolean;
  fallbackCenterId?: number;
  fallbackGroupId?: number;
}

export interface BulkImportExamGradesResult {
  totalRows: number;
  insertedGradesCount: number;
  updatedGradesCount: number;
  skippedCount: number;
  createdExamsCount: number;
  createdStudentsCount: number;
  createdCentersCount: number;
  createdGroupsCount: number;
}

export async function bulkImportExamGrades(
  rows: ExcelImportExamGradeRow[],
  options: BulkImportExamGradesOptions
): Promise<BulkImportExamGradesResult> {
  const todayIso = getLocalTodayIso();
  const currentMonth = todayIso.slice(0, 7);

  return dbTransaction(async (tx) => {
    const centerRows = await tx.query<{ id: number; name: string }>('SELECT id, name FROM educational_centers');
    const centerMap = new Map<string, number>();
    let firstCenterId: number | null = options.fallbackCenterId ?? null;
    for (const r of centerRows) {
      const cId = Number(r.id);
      const cName = String(r.name || '');
      if (!firstCenterId) firstCenterId = cId;
      centerMap.set(normalizeArabicLookupKey(cName), cId);
    }

    const groupRows = await tx.query<{ id: number; center_id: number; name: string; stage: string; grade: string }>(
      'SELECT id, center_id, name, stage, grade FROM educational_groups'
    );
    const groupByCenterAndName = new Map<string, { id: number; center_id: number; stage: string; grade: string }>();
    const groupByNameOnly = new Map<string, { id: number; center_id: number; stage: string; grade: string }>();
    const groupById = new Map<number, { id: number; center_id: number; stage: string; grade: string }>();
    let fallbackGroup: { id: number; center_id: number; stage: string; grade: string } | null = null;

    for (const r of groupRows) {
      const gObj = {
        id: Number(r.id),
        center_id: Number(r.center_id),
        stage: String(r.stage || 'الثانوية'),
        grade: String(r.grade || 'الصف الأول الثانوي'),
      };
      const gNameNorm = normalizeArabicLookupKey(String(r.name || ''));
      groupById.set(gObj.id, gObj);
      groupByCenterAndName.set(`${gObj.center_id}|${gNameNorm}`, gObj);
      if (!groupByNameOnly.has(gNameNorm)) {
        groupByNameOnly.set(gNameNorm, gObj);
      }
      if (options.fallbackGroupId && gObj.id === options.fallbackGroupId) {
        fallbackGroup = gObj;
      }
      if (!fallbackGroup) {
        fallbackGroup = gObj;
      }
    }

    const teacherSubjRow = await tx.queryOne<{ subject_name: string | null }>(
      'SELECT subject_name FROM teachers_settings WHERE id = 1'
    );
    const defaultSubject = String(teacherSubjRow?.subject_name || 'المادة العامة');

    const studentRows = await tx.query<{
      id: number;
      student_code: number;
      full_name: string;
      group_id: number;
      center_id: number;
      is_archived: number;
    }>('SELECT id, student_code, full_name, group_id, center_id, COALESCE(is_archived, 0) AS is_archived FROM students');
    type CachedStudent = {
      id: number;
      student_code: number;
      full_name: string;
      group_id: number;
      center_id: number;
      is_archived: number;
    };
    const codeToStudent = new Map<number, CachedStudent>();
    const nameToStudents = new Map<string, CachedStudent[]>();
    const usedCodes = new Set<number>();
    let maxCode = 0;

    for (const r of studentRows) {
      const st: CachedStudent = {
        id: Number(r.id),
        student_code: Number(r.student_code),
        full_name: String(r.full_name || ''),
        group_id: Number(r.group_id),
        center_id: Number(r.center_id),
        is_archived: Number(r.is_archived || 0),
      };
      if (st.student_code > 0) {
        codeToStudent.set(st.student_code, st);
        usedCodes.add(st.student_code);
        if (st.student_code > maxCode) maxCode = st.student_code;
      }
      const normName = normalizeArabicLookupKey(st.full_name);
      if (normName) {
        const arr = nameToStudents.get(normName) || [];
        arr.push(st);
        nameToStudents.set(normName, arr);
      }
    }

    let nextAutoCode = Math.max(1, maxCode + 1);
    const allocateNextCode = () => {
      while (usedCodes.has(nextAutoCode)) nextAutoCode++;
      const assigned = nextAutoCode;
      usedCodes.add(assigned);
      nextAutoCode++;
      return assigned;
    };

    const examRows = await tx.query<{
      id: number;
      center_id: number;
      group_id: number;
      exam_name: string;
      month: string;
      week_number: number;
      max_score: number;
      is_no_exam: number;
    }>('SELECT id, center_id, group_id, exam_name, month, week_number, max_score, COALESCE(is_no_exam, 0) AS is_no_exam FROM exams');
    type CachedExam = {
      id: number;
      center_id: number;
      group_id: number;
      max_score: number;
    };
    const examByKey = new Map<string, CachedExam>();
    for (const r of examRows) {
      const ex: CachedExam = {
        id: Number(r.id),
        center_id: Number(r.center_id),
        group_id: Number(r.group_id),
        max_score: Number(r.max_score || 0),
      };
      const key = `${ex.group_id}|${String(r.month || '')}|${Number(r.week_number || 1)}|${normalizeArabicLookupKey(String(r.exam_name || ''))}`;
      examByKey.set(key, ex);
    }

    const gradeRows = await tx.query<{ exam_id: number; student_id: number }>('SELECT exam_id, student_id FROM exam_grades');
    const existingGrades = new Set<string>();
    for (const r of gradeRows) {
      existingGrades.add(`${Number(r.exam_id)}|${Number(r.student_id)}`);
    }

    const NO_CENTER_NORM = normalizeArabicLookupKey('بدون سنتر');
    const MAIN_CENTER_NORM = normalizeArabicLookupKey('السنتر الرئيسي');
    const NO_GROUP_NORM = normalizeArabicLookupKey('بدون مجموعة');
    const DEFAULT_GROUP_NORM = normalizeArabicLookupKey('المجموعة العامة');

    const insertCenterSql = `INSERT INTO educational_centers (name, location, created_at, is_active)
       VALUES (?, ?, datetime('now', 'localtime'), 1)`;
    const insertGroupSql = `INSERT INTO educational_groups (
        center_id, name, stage, grade, subject,
        lesson_days, weekly_days_count, hours_count,
        start_time, end_time, price_per_lesson, monthly_price, notes, created_at, is_active
      ) VALUES (?, ?, ?, ?, ?, '["السبت","الثلاثاء"]', 2, 2, '16:00', '18:00', 0, 0, ?, datetime('now', 'localtime'), 1)`;
    const insertStudentSql = `INSERT INTO students (
        student_code, full_name, group_id, center_id, stage, grade,
        parent_whatsapp, student_phone, registration_date, has_sibling,
        discount_type, discount_value, notes, is_archived, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, '', NULL, ?, 0, 'none', 0, 'تم إنشاؤه تلقائياً عند استيراد الدرجات', 0, datetime('now', 'localtime'))`;
    const insertExamSql = `INSERT INTO exams (
        center_id, group_id, exam_name, month, week_number,
        exam_date, max_score, is_no_exam, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`;
    const updateGradeSql = `UPDATE exam_grades SET score = ?, is_absent = ?, notes = ? WHERE exam_id = ? AND student_id = ?`;
    const insertGradeSql = `INSERT INTO exam_grades (exam_id, student_id, score, is_absent, notes, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now', 'localtime'))`;

    let createdCentersCount = 0;
    let createdGroupsCount = 0;
    let createdStudentsCount = 0;
    let createdExamsCount = 0;

    const ensureCenterByName = async (centerNameRaw: string): Promise<number> => {
      const cleaned = centerNameRaw.trim();
      const norm = normalizeArabicLookupKey(cleaned);
      if (norm && norm !== NO_CENTER_NORM) {
        const existing = centerMap.get(norm);
        if (existing) return existing;

        if (options.autoCreateMissingEntities) {
          const res = await tx.run(insertCenterSql, [cleaned, 'تم إنشاؤه تلقائياً عند استيراد درجات Excel']);
          const newId = Number(res.lastInsertRowId || 0);
          centerMap.set(norm, newId);
          if (!firstCenterId) firstCenterId = newId;
          createdCentersCount++;
          return newId;
        }
      }
      if (firstCenterId) return firstCenterId;
      const res = await tx.run(insertCenterSql, ['السنتر الرئيسي', 'تم إنشاؤه تلقائياً']);
      firstCenterId = Number(res.lastInsertRowId || 0);
      centerMap.set(MAIN_CENTER_NORM, firstCenterId);
      createdCentersCount++;
      return firstCenterId;
    };

    const resolveGroupByNames = async (
      groupNameRaw?: string | null,
      centerNameRaw?: string | null
    ): Promise<{ id: number; center_id: number; stage: string; grade: string } | null> => {
      const cleanGroup = (groupNameRaw || '').trim();
      const cleanCenter = (centerNameRaw || '').trim();
      const normGroup = normalizeArabicLookupKey(cleanGroup);
      const normCenter = normalizeArabicLookupKey(cleanCenter);
      const isValidGroup = Boolean(normGroup) && normGroup !== NO_GROUP_NORM;

      if (!isValidGroup) return null;

      if (normCenter && centerMap.has(normCenter)) {
        const cId = centerMap.get(normCenter)!;
        const exact = groupByCenterAndName.get(`${cId}|${normGroup}`);
        if (exact) return exact;
      }
      const byName = groupByNameOnly.get(normGroup);
      if (byName) return byName;

      if (options.autoCreateMissingEntities) {
        const targetCenterId = await ensureCenterByName(cleanCenter);
        const stageVal = 'الثانوية';
        const gradeVal = 'الصف الأول الثانوي';
        const res = await tx.run(insertGroupSql, [
          targetCenterId,
          cleanGroup,
          stageVal,
          gradeVal,
          defaultSubject,
          'مجموعة مستوردة من درجات Excel',
        ]);
        const newGroupId = Number(res.lastInsertRowId || 0);
        const gObj = { id: newGroupId, center_id: targetCenterId, stage: stageVal, grade: gradeVal };
        groupById.set(newGroupId, gObj);
        groupByCenterAndName.set(`${targetCenterId}|${normGroup}`, gObj);
        if (!groupByNameOnly.has(normGroup)) groupByNameOnly.set(normGroup, gObj);
        if (!fallbackGroup) fallbackGroup = gObj;
        createdGroupsCount++;
        return gObj;
      }

      return null;
    };

    const ensureDefaultGroup = async (): Promise<{ id: number; center_id: number; stage: string; grade: string }> => {
      if (fallbackGroup) return fallbackGroup;
      const cId = await ensureCenterByName('');
      const res = await tx.run(insertGroupSql, [
        cId,
        'المجموعة العامة',
        'الثانوية',
        'الصف الأول الثانوي',
        defaultSubject,
        'مجموعة افتراضية',
      ]);
      fallbackGroup = {
        id: Number(res.lastInsertRowId || 0),
        center_id: cId,
        stage: 'الثانوية',
        grade: 'الصف الأول الثانوي',
      };
      groupById.set(fallbackGroup.id, fallbackGroup);
      groupByCenterAndName.set(`${cId}|${DEFAULT_GROUP_NORM}`, fallbackGroup);
      groupByNameOnly.set(DEFAULT_GROUP_NORM, fallbackGroup);
      createdGroupsCount++;
      return fallbackGroup;
    };

    let insertedGradesCount = 0;
    let updatedGradesCount = 0;
    let skippedCount = 0;

    for (const row of rows) {
      const cleanName = (row.student_name || '').trim();
      const normName = normalizeArabicLookupKey(cleanName);
      const requestedCode =
        row.student_code && Number.isFinite(row.student_code) && row.student_code > 0
          ? Math.floor(Number(row.student_code))
          : null;

      if (!cleanName && !requestedCode) {
        skippedCount++;
        continue;
      }

      const explicitGroup = await resolveGroupByNames(row.group_name, row.center_name);

      let matchedStudent: CachedStudent | null = null;
      if (requestedCode && codeToStudent.has(requestedCode)) {
        const byCode = codeToStudent.get(requestedCode)!;
        if (!normName || normalizeArabicLookupKey(byCode.full_name) === normName) {
          matchedStudent = byCode;
        }
      }

      if (!matchedStudent && normName) {
        const candidates = nameToStudents.get(normName) || [];
        if (candidates.length > 0) {
          matchedStudent =
            (explicitGroup && candidates.find((c) => c.group_id === explicitGroup.id && c.is_archived === 0)) ||
            candidates.find((c) => c.is_archived === 0) ||
            candidates[0];
        }
      }

      if (!matchedStudent && requestedCode && codeToStudent.has(requestedCode) && !normName) {
        matchedStudent = codeToStudent.get(requestedCode)!;
      }

      if (!matchedStudent) {
        if (!options.autoCreateMissingEntities) {
          skippedCount++;
          continue;
        }
        const studentGroup = explicitGroup || await ensureDefaultGroup();
        const assignedCode =
          requestedCode && !usedCodes.has(requestedCode)
            ? requestedCode
            : allocateNextCode();
        usedCodes.add(assignedCode);
        if (assignedCode >= nextAutoCode) nextAutoCode = assignedCode + 1;

        const studentFullName = cleanName || `طالب #${assignedCode}`;
        const stRes = await tx.run(insertStudentSql, [
          assignedCode,
          studentFullName,
          studentGroup.id,
          studentGroup.center_id,
          studentGroup.stage,
          studentGroup.grade,
          todayIso,
        ]);
        const newStId = Number(stRes.lastInsertRowId || 0);
        matchedStudent = {
          id: newStId,
          student_code: assignedCode,
          full_name: studentFullName,
          group_id: studentGroup.id,
          center_id: studentGroup.center_id,
          is_archived: 0,
        };
        codeToStudent.set(assignedCode, matchedStudent);
        if (normName) {
          const arr = nameToStudents.get(normName) || [];
          arr.push(matchedStudent);
          nameToStudents.set(normName, arr);
        }
        createdStudentsCount++;
      }

      const finalGroup =
        explicitGroup ||
        groupById.get(matchedStudent.group_id) ||
        await ensureDefaultGroup();

      const weekNum = Math.min(5, Math.max(1, Math.floor(Number(row.week_number) || 1)));
      const monthStr = /^\d{4}-\d{2}$/.test((row.month || '').trim())
        ? row.month.trim()
        : currentMonth;
      const examName = (row.exam_name || '').trim() || `امتحان الأسبوع (${weekNum})`;
      const examDate = (row.exam_date || '').trim() || `${monthStr}-01`;
      const isNoExam = Boolean(row.is_no_exam);
      const numericScore =
        !row.is_absent && row.score !== null && Number.isFinite(Number(row.score))
          ? Math.max(0, Number(row.score))
          : null;
      const requestedMaxScore =
        isNoExam
          ? 0
          : Math.max(
              Number(row.max_score) > 0 ? Number(row.max_score) : 50,
              numericScore ?? 0
            );

      const examKey = `${finalGroup.id}|${monthStr}|${weekNum}|${normalizeArabicLookupKey(examName)}`;
      let targetExam = examByKey.get(examKey);

      if (!targetExam) {
        if (!options.autoCreateMissingEntities) {
          skippedCount++;
          continue;
        }
        const exRes = await tx.run(insertExamSql, [
          finalGroup.center_id,
          finalGroup.id,
          examName,
          monthStr,
          weekNum,
          examDate,
          requestedMaxScore,
          isNoExam ? 1 : 0,
        ]);
        targetExam = {
          id: Number(exRes.lastInsertRowId || 0),
          center_id: finalGroup.center_id,
          group_id: finalGroup.id,
          max_score: requestedMaxScore,
        };
        examByKey.set(examKey, targetExam);
        createdExamsCount++;
      }

      const gradeKey = `${targetExam.id}|${matchedStudent.id}`;
      const isAbsentInt = row.is_absent || numericScore === null ? 1 : 0;
      const storedScore = isAbsentInt === 1 ? 0 : numericScore;
      const notesClean = row.notes?.trim() || null;

      if (existingGrades.has(gradeKey)) {
        if (options.duplicateMode === 'skip_existing') {
          skippedCount++;
          continue;
        }
        await tx.run(updateGradeSql, [storedScore, isAbsentInt, notesClean, targetExam.id, matchedStudent.id]);
        updatedGradesCount++;
      } else {
        await tx.run(insertGradeSql, [targetExam.id, matchedStudent.id, storedScore, isAbsentInt, notesClean]);
        existingGrades.add(gradeKey);
        insertedGradesCount++;
      }
    }

    return {
      totalRows: rows.length,
      insertedGradesCount,
      updatedGradesCount,
      skippedCount,
      createdExamsCount,
      createdStudentsCount,
      createdCentersCount,
      createdGroupsCount,
    };
  });
}

export interface ExportAttendanceRecordRow {
  id: number;
  student_id: number;
  student_code: number;
  student_name: string;
  group_id: number;
  group_name: string;
  center_id: number;
  center_name: string;
  lesson_date: string;
  status: 'present' | 'absent';
  attendance_time: string;
  homework_status: 'completed' | 'not_completed' | 'partial' | 'none';
  teacher_notes?: string;
  session_number?: number | null;
}

export async function getAllAttendanceRecordsForExport(filter?: {
  center_id?: number;
  group_id?: number;
}): Promise<ExportAttendanceRecordRow[]> {
  let sql = `
    SELECT
      ar.id,
      ar.student_id,
      s.student_code,
      s.full_name AS student_name,
      ar.group_id,
      COALESCE(g.name, '') AS group_name,
      ar.center_id,
      COALESCE(c.name, '') AS center_name,
      ar.lesson_date,
      ar.status,
      COALESCE(ar.attendance_time, '') AS attendance_time,
      COALESCE(ar.homework_status, 'completed') AS homework_status,
      ar.teacher_notes,
      ar.session_number
    FROM attendance_records ar
    JOIN students s ON ar.student_id = s.id
    LEFT JOIN educational_groups g ON ar.group_id = g.id
    LEFT JOIN educational_centers c ON ar.center_id = c.id
    WHERE COALESCE(s.is_archived, 0) = 0
  `;
  const params: any[] = [];
  if (filter?.center_id) {
    sql += ' AND ar.center_id = ?';
    params.push(filter.center_id);
  }
  if (filter?.group_id) {
    sql += ' AND ar.group_id = ?';
    params.push(filter.group_id);
  }
  sql += ' ORDER BY ar.lesson_date DESC, g.name ASC, s.student_code ASC, ar.id DESC';
  return dbQuery<ExportAttendanceRecordRow>(sql, params);
}

export interface ExcelImportAttendanceRow {
  rowNumber: number;
  lesson_date: string;
  attendance_time?: string | null;
  student_code?: number | null;
  student_name?: string | null;
  center_name?: string | null;
  group_name?: string | null;
  status: 'present' | 'absent';
  homework_status: 'completed' | 'not_completed' | 'partial' | 'none';
  session_number?: number | null;
  teacher_notes?: string | null;
}

export interface BulkImportAttendanceOptions {
  duplicateMode: 'update_existing' | 'skip_existing';
  autoCreateMissingEntities: boolean;
  fallbackCenterId?: number;
  fallbackGroupId?: number;
}

export interface BulkImportAttendanceResult {
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  createdStudentsCount: number;
  createdCentersCount: number;
  createdGroupsCount: number;
}

export async function bulkImportAttendanceRecords(
  rows: ExcelImportAttendanceRow[],
  options: BulkImportAttendanceOptions
): Promise<BulkImportAttendanceResult> {
  const todayIso = getLocalTodayIso();

  return dbTransaction(async (tx) => {
    const centerRows = await tx.query<{ id: number; name: string }>('SELECT id, name FROM educational_centers');
    const centerMap = new Map<string, number>();
    let firstCenterId: number | null = options.fallbackCenterId ?? null;
    for (const r of centerRows) {
      const cId = Number(r.id);
      const cName = String(r.name || '');
      if (!firstCenterId) firstCenterId = cId;
      centerMap.set(normalizeArabicLookupKey(cName), cId);
    }

    type CachedGroupInfo = {
      id: number;
      center_id: number;
      stage: string;
      grade: string;
      start_time?: string | null;
      day_schedules?: string | null;
    };
    const groupRows = await tx.query<{
      id: number;
      center_id: number;
      name: string;
      stage: string;
      grade: string;
      start_time?: string | null;
      day_schedules?: string | null;
    }>('SELECT id, center_id, name, stage, grade, start_time, day_schedules FROM educational_groups');
    const groupByCenterAndName = new Map<string, CachedGroupInfo>();
    const groupByNameOnly = new Map<string, CachedGroupInfo>();
    const groupById = new Map<number, CachedGroupInfo>();
    let fallbackGroup: CachedGroupInfo | null = null;

    for (const r of groupRows) {
      const gObj: CachedGroupInfo = {
        id: Number(r.id),
        center_id: Number(r.center_id),
        stage: String(r.stage || 'الثانوية'),
        grade: String(r.grade || 'الصف الأول الثانوي'),
        start_time: r.start_time ?? '16:00',
        day_schedules: r.day_schedules ?? null,
      };
      const gNameNorm = normalizeArabicLookupKey(String(r.name || ''));
      groupById.set(gObj.id, gObj);
      groupByCenterAndName.set(`${gObj.center_id}|${gNameNorm}`, gObj);
      if (!groupByNameOnly.has(gNameNorm)) {
        groupByNameOnly.set(gNameNorm, gObj);
      }
      if (options.fallbackGroupId && gObj.id === options.fallbackGroupId) {
        fallbackGroup = gObj;
      }
      if (!fallbackGroup) {
        fallbackGroup = gObj;
      }
    }

    const teacherSubjRow = await tx.queryOne<{ subject_name: string | null }>(
      'SELECT subject_name FROM teachers_settings WHERE id = 1'
    );
    const defaultSubject = String(teacherSubjRow?.subject_name || 'المادة العامة');

    const studentRows = await tx.query<{
      id: number;
      student_code: number;
      full_name: string;
      group_id: number;
      center_id: number;
      is_archived: number;
    }>('SELECT id, student_code, full_name, group_id, center_id, COALESCE(is_archived, 0) AS is_archived FROM students');
    type CachedStudent = {
      id: number;
      student_code: number;
      full_name: string;
      group_id: number;
      center_id: number;
      is_archived: number;
    };
    const codeToStudent = new Map<number, CachedStudent>();
    const nameToStudents = new Map<string, CachedStudent[]>();
    const usedCodes = new Set<number>();
    let maxCode = 0;

    for (const r of studentRows) {
      const st: CachedStudent = {
        id: Number(r.id),
        student_code: Number(r.student_code),
        full_name: String(r.full_name || ''),
        group_id: Number(r.group_id),
        center_id: Number(r.center_id),
        is_archived: Number(r.is_archived || 0),
      };
      if (st.student_code > 0) {
        codeToStudent.set(st.student_code, st);
        usedCodes.add(st.student_code);
        if (st.student_code > maxCode) maxCode = st.student_code;
      }
      const normName = normalizeArabicLookupKey(st.full_name);
      if (normName) {
        const arr = nameToStudents.get(normName) || [];
        arr.push(st);
        nameToStudents.set(normName, arr);
      }
    }

    let nextAutoCode = Math.max(1, maxCode + 1);
    const allocateNextCode = () => {
      while (usedCodes.has(nextAutoCode)) nextAutoCode++;
      const assigned = nextAutoCode;
      usedCodes.add(assigned);
      nextAutoCode++;
      return assigned;
    };

    const existingAttendanceRows = await tx.query<{ student_id: number; lesson_date: string; group_id: number }>(
      'SELECT student_id, lesson_date, group_id FROM attendance_records'
    );
    const existingAttendanceKeys = new Set<string>();
    for (const r of existingAttendanceRows) {
      existingAttendanceKeys.add(`${Number(r.student_id)}|${String(r.lesson_date || '')}|${Number(r.group_id)}`);
    }

    const NO_CENTER_NORM = normalizeArabicLookupKey('بدون سنتر');
    const MAIN_CENTER_NORM = normalizeArabicLookupKey('السنتر الرئيسي');
    const NO_GROUP_NORM = normalizeArabicLookupKey('بدون مجموعة');
    const DEFAULT_GROUP_NORM = normalizeArabicLookupKey('المجموعة العامة');

    const insertCenterSql = `INSERT INTO educational_centers (name, location, created_at, is_active)
       VALUES (?, ?, datetime('now', 'localtime'), 1)`;
    const insertGroupSql = `INSERT INTO educational_groups (
        center_id, name, stage, grade, subject,
        lesson_days, weekly_days_count, hours_count,
        start_time, end_time, price_per_lesson, monthly_price, notes, created_at, is_active
      ) VALUES (?, ?, ?, ?, ?, '["السبت","الثلاثاء"]', 2, 2, '16:00', '18:00', 0, 0, ?, datetime('now', 'localtime'), 1)`;
    const insertStudentSql = `INSERT INTO students (
        student_code, full_name, group_id, center_id, stage, grade,
        parent_whatsapp, student_phone, registration_date, has_sibling,
        discount_type, discount_value, notes, is_archived, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, '', NULL, ?, 0, 'none', 0, 'تم إنشاؤه تلقائياً عند استيراد سجل الحضور', 0, datetime('now', 'localtime'))`;
    const insertAttendanceSql = `INSERT INTO attendance_records (
        student_id, group_id, center_id, lesson_date, status,
        attendance_time, homework_status, teacher_notes, session_number, late_minutes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`;
    const updateAttendanceSql = `UPDATE attendance_records
       SET center_id = ?,
           status = ?,
           attendance_time = ?,
           homework_status = ?,
           teacher_notes = COALESCE(?, teacher_notes),
           session_number = COALESCE(?, session_number),
           late_minutes = ?,
           updated_at = datetime('now', 'localtime')
       WHERE student_id = ? AND lesson_date = ? AND group_id = ?`;

    let createdCentersCount = 0;
    let createdGroupsCount = 0;
    let createdStudentsCount = 0;
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    const ensureCenterByName = async (centerNameRaw: string): Promise<number> => {
      const cleaned = centerNameRaw.trim();
      const norm = normalizeArabicLookupKey(cleaned);
      if (norm && norm !== NO_CENTER_NORM) {
        const existing = centerMap.get(norm);
        if (existing) return existing;

        if (options.autoCreateMissingEntities) {
          const res = await tx.run(insertCenterSql, [cleaned, 'تم إنشاؤه تلقائياً عند استيراد الحضور']);
          const newId = Number(res.lastInsertRowId || 0);
          centerMap.set(norm, newId);
          if (!firstCenterId) firstCenterId = newId;
          createdCentersCount++;
          return newId;
        }
      }
      if (firstCenterId) return firstCenterId;
      const res = await tx.run(insertCenterSql, ['السنتر الرئيسي', 'تم إنشاؤه تلقائياً']);
      firstCenterId = Number(res.lastInsertRowId || 0);
      centerMap.set(MAIN_CENTER_NORM, firstCenterId);
      createdCentersCount++;
      return firstCenterId;
    };

    const resolveGroupByNames = async (
      groupNameRaw?: string | null,
      centerNameRaw?: string | null
    ): Promise<CachedGroupInfo | null> => {
      const cleanGroup = (groupNameRaw || '').trim();
      const cleanCenter = (centerNameRaw || '').trim();
      const normGroup = normalizeArabicLookupKey(cleanGroup);
      const normCenter = normalizeArabicLookupKey(cleanCenter);
      const isValidGroup = Boolean(normGroup) && normGroup !== NO_GROUP_NORM;

      if (!isValidGroup) return null;

      if (normCenter && centerMap.has(normCenter)) {
        const cId = centerMap.get(normCenter)!;
        const exact = groupByCenterAndName.get(`${cId}|${normGroup}`);
        if (exact) return exact;
      }
      const byName = groupByNameOnly.get(normGroup);
      if (byName) return byName;

      if (options.autoCreateMissingEntities) {
        const targetCenterId = await ensureCenterByName(cleanCenter);
        const stageVal = 'الثانوية';
        const gradeVal = 'الصف الأول الثانوي';
        const res = await tx.run(insertGroupSql, [
          targetCenterId,
          cleanGroup,
          stageVal,
          gradeVal,
          defaultSubject,
          'مجموعة مستوردة من سجل الحضور Excel',
        ]);
        const newGroupId = Number(res.lastInsertRowId || 0);
        const gObj: CachedGroupInfo = {
          id: newGroupId,
          center_id: targetCenterId,
          stage: stageVal,
          grade: gradeVal,
          start_time: '16:00',
          day_schedules: null,
        };
        groupById.set(newGroupId, gObj);
        groupByCenterAndName.set(`${targetCenterId}|${normGroup}`, gObj);
        if (!groupByNameOnly.has(normGroup)) groupByNameOnly.set(normGroup, gObj);
        if (!fallbackGroup) fallbackGroup = gObj;
        createdGroupsCount++;
        return gObj;
      }

      return null;
    };

    const ensureDefaultGroup = async (): Promise<CachedGroupInfo> => {
      if (fallbackGroup) return fallbackGroup;
      const cId = await ensureCenterByName('');
      const res = await tx.run(insertGroupSql, [
        cId,
        'المجموعة العامة',
        'الثانوية',
        'الصف الأول الثانوي',
        defaultSubject,
        'مجموعة افتراضية',
      ]);
      fallbackGroup = {
        id: Number(res.lastInsertRowId || 0),
        center_id: cId,
        stage: 'الثانوية',
        grade: 'الصف الأول الثانوي',
        start_time: '16:00',
        day_schedules: null,
      };
      groupById.set(fallbackGroup.id, fallbackGroup);
      groupByCenterAndName.set(`${cId}|${DEFAULT_GROUP_NORM}`, fallbackGroup);
      groupByNameOnly.set(DEFAULT_GROUP_NORM, fallbackGroup);
      createdGroupsCount++;
      return fallbackGroup;
    };

    for (const row of rows) {
      const cleanName = (row.student_name || '').trim();
      const normName = normalizeArabicLookupKey(cleanName);
      const requestedCode =
        row.student_code && Number.isFinite(row.student_code) && row.student_code > 0
          ? Math.floor(Number(row.student_code))
          : null;

      if (!cleanName && !requestedCode) {
        skippedCount++;
        continue;
      }

      const explicitGroup = await resolveGroupByNames(row.group_name, row.center_name);

      let matchedStudent: CachedStudent | null = null;
      if (requestedCode && codeToStudent.has(requestedCode)) {
        const byCode = codeToStudent.get(requestedCode)!;
        if (!normName || normalizeArabicLookupKey(byCode.full_name) === normName) {
          matchedStudent = byCode;
        }
      }

      if (!matchedStudent && normName) {
        const candidates = nameToStudents.get(normName) || [];
        if (candidates.length > 0) {
          matchedStudent =
            (explicitGroup && candidates.find((c) => c.group_id === explicitGroup.id && c.is_archived === 0)) ||
            candidates.find((c) => c.is_archived === 0) ||
            candidates[0];
        }
      }

      if (!matchedStudent && requestedCode && codeToStudent.has(requestedCode) && !normName) {
        matchedStudent = codeToStudent.get(requestedCode)!;
      }

      if (!matchedStudent) {
        if (!options.autoCreateMissingEntities) {
          skippedCount++;
          continue;
        }
        const studentGroup = explicitGroup || await ensureDefaultGroup();
        const assignedCode =
          requestedCode && !usedCodes.has(requestedCode)
            ? requestedCode
            : allocateNextCode();
        usedCodes.add(assignedCode);
        if (assignedCode >= nextAutoCode) nextAutoCode = assignedCode + 1;

        const studentFullName = cleanName || `طالب #${assignedCode}`;
        const stRes = await tx.run(insertStudentSql, [
          assignedCode,
          studentFullName,
          studentGroup.id,
          studentGroup.center_id,
          studentGroup.stage,
          studentGroup.grade,
          todayIso,
        ]);
        const newStId = Number(stRes.lastInsertRowId || 0);
        matchedStudent = {
          id: newStId,
          student_code: assignedCode,
          full_name: studentFullName,
          group_id: studentGroup.id,
          center_id: studentGroup.center_id,
          is_archived: 0,
        };
        codeToStudent.set(assignedCode, matchedStudent);
        if (normName) {
          const arr = nameToStudents.get(normName) || [];
          arr.push(matchedStudent);
          nameToStudents.set(normName, arr);
        }
        createdStudentsCount++;
      }

      const finalGroup =
        explicitGroup ||
        groupById.get(matchedStudent.group_id) ||
        await ensureDefaultGroup();

      const lessonDateClean =
        row.lesson_date && /^\d{4}-\d{2}-\d{2}$/.test(row.lesson_date.trim())
          ? row.lesson_date.trim()
          : todayIso;
      const statusVal: 'present' | 'absent' = row.status === 'absent' ? 'absent' : 'present';
      const timeClean = sanitizeToEnglishTime(row.attendance_time || '') || formatEnglishTime(new Date());
      const hwVal = row.homework_status || (statusVal === 'absent' ? 'not_completed' : 'completed');
      const notesClean = row.teacher_notes?.trim() || null;
      const sessionNumVal =
        row.session_number && Number.isFinite(Number(row.session_number)) && Number(row.session_number) > 0
          ? Math.floor(Number(row.session_number))
          : null;
      const scheduledStart = resolveGroupStartTimeForDate(finalGroup, lessonDateClean);
      const lateMinutesVal = calculateStudentLateMinutes(timeClean, scheduledStart, statusVal);

      const key = `${matchedStudent.id}|${lessonDateClean}|${finalGroup.id}`;
      if (existingAttendanceKeys.has(key)) {
        if (options.duplicateMode === 'skip_existing') {
          skippedCount++;
          continue;
        }
        await tx.run(updateAttendanceSql, [
          finalGroup.center_id,
          statusVal,
          timeClean,
          hwVal,
          notesClean,
          sessionNumVal,
          lateMinutesVal,
          matchedStudent.id,
          lessonDateClean,
          finalGroup.id,
        ]);
        updatedCount++;
      } else {
        let insertNotes = notesClean;
        if (statusVal === 'present' && !insertNotes) {
          const grpSubjRow = await tx.queryOne<{ subject?: string | null }>(
            'SELECT subject FROM educational_groups WHERE id = ?',
            [finalGroup.id]
          );
          insertNotes = composeAttendanceNotes(DEFAULT_ATTENDANCE_FLAGS, {
            includeRecitation: canShowWordRecitation(grpSubjRow?.subject),
          });
        }
        await tx.run(insertAttendanceSql, [
          matchedStudent.id,
          finalGroup.id,
          finalGroup.center_id,
          lessonDateClean,
          statusVal,
          timeClean,
          hwVal,
          insertNotes,
          sessionNumVal,
          lateMinutesVal,
        ]);
        existingAttendanceKeys.add(key);
        insertedCount++;
      }
    }

    return {
      totalRows: rows.length,
      insertedCount,
      updatedCount,
      skippedCount,
      createdStudentsCount,
      createdCentersCount,
      createdGroupsCount,
    };
  });
}

export interface ExamGradesMonthDeleteSummary {
  month: string; // YYYY-MM
  examsCount: number;
  gradesCount: number;
}

export interface ExamGradesDeletePreviewSummary {
  totalExamsCount: number;
  totalGradesCount: number;
  months: ExamGradesMonthDeleteSummary[];
}

/**
 * Returns total exams/grades counts across all groups plus per-month breakdown for safe bulk deletion preview.
 */
export async function getExamGradesDeletePreviewSummary(): Promise<ExamGradesDeletePreviewSummary> {
  const examsRow = await dbQueryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM exams`);
  const gradesRow = await dbQueryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM exam_grades`);

  const monthRows = await dbQuery<{
    month: string;
    exams_count: number;
    grades_count: number;
  }>(
    `SELECT e.month AS month,
            COUNT(DISTINCT e.id) AS exams_count,
            COUNT(eg.id) AS grades_count
     FROM exams e
     LEFT JOIN exam_grades eg ON eg.exam_id = e.id
     WHERE e.month IS NOT NULL AND TRIM(e.month) != ''
     GROUP BY e.month
     ORDER BY e.month DESC`
  );

  return {
    totalExamsCount: Number(examsRow?.count || 0),
    totalGradesCount: Number(gradesRow?.count || 0),
    months: monthRows
      .filter((r) => /^\d{4}-\d{2}$/.test(r.month))
      .map((r) => ({
        month: r.month,
        examsCount: Number(r.exams_count || 0),
        gradesCount: Number(r.grades_count || 0),
      })),
  };
}

/**
 * Deletes ALL exam grades (and optionally exams) across all groups, or scoped to selected YYYY-MM months.
 */
export async function deleteExamGradesBulk(options: {
  scope: 'all' | 'months';
  months?: string[];
  alsoDeleteExams?: boolean;
}): Promise<{ deletedGradesCount: number; deletedExamsCount: number }> {
  const alsoDeleteExams = options.alsoDeleteExams !== false;

  return dbTransaction(async (tx) => {
    if (options.scope === 'all') {
      const gRow = await tx.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM exam_grades');
      const eRow = await tx.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM exams');
      const deletedGradesCount = Number(gRow?.count || 0);
      const totalExams = Number(eRow?.count || 0);

      await tx.run('DELETE FROM exam_grades');
      let deletedExamsCount = 0;
      if (alsoDeleteExams) {
        await tx.run('DELETE FROM exams');
        deletedExamsCount = totalExams;
      }

      return { deletedGradesCount, deletedExamsCount };
    }

    const cleanMonths = Array.from(
      new Set((options.months || []).map((m) => m.trim()).filter((m) => /^\d{4}-\d{2}$/.test(m)))
    );
    if (cleanMonths.length === 0) {
      throw new Error('يرجى تحديد شهر واحد على الأقل للحذف.');
    }

    const placeholders = cleanMonths.map(() => '?').join(',');
    const gRow = await tx.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM exam_grades WHERE exam_id IN (SELECT id FROM exams WHERE month IN (${placeholders}))`,
      cleanMonths
    );
    const eRow = await tx.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM exams WHERE month IN (${placeholders})`,
      cleanMonths
    );
    const deletedGradesCount = Number(gRow?.count || 0);
    const matchingExamsCount = Number(eRow?.count || 0);

    await tx.run(
      `DELETE FROM exam_grades WHERE exam_id IN (SELECT id FROM exams WHERE month IN (${placeholders}))`,
      cleanMonths
    );

    let deletedExamsCount = 0;
    if (alsoDeleteExams) {
      await tx.run(`DELETE FROM exams WHERE month IN (${placeholders})`, cleanMonths);
      deletedExamsCount = matchingExamsCount;
    }

    return { deletedGradesCount, deletedExamsCount };
  });
}

/* =========================================================================
   8. COMPREHENSIVE STUDENT REPORT (ALL-IN-ONE)
   ========================================================================= */

export async function getComprehensiveStudentReport(
  studentId: number,
  monthStr: string // "YYYY-MM"
): Promise<{
  student: Student;
  teacher: TeacherSettings;
  attendanceDays: AttendanceRecord[];
  absenceDays: AttendanceRecord[];
  allAttendance: AttendanceRecord[];
  examsByWeek: {
    week: number;
    exam: Exam | null;
    grade: ExamGrade | null;
    isNoExam: boolean;
  }[];
  payments: PaymentRecord[];
  totalPayments: number;
  attendanceStats: {
    presentCount: number;
    absentCount: number;
    attendanceRate: number;
  };
  examStats: {
    averagePercentage: number;
    highestPercentage: number;
  };
}> {
  const student = await getStudentById(studentId);
  if (!student) throw new Error('Student not found');

  const teacher = await getTeacherSettings();

  // 1. Attendance records for month (with attended group name and fallback lateness for legacy pre-v5 rows)
  const rawAttendance = await dbQuery<
    AttendanceRecord & {
      group_start_time?: string | null;
      group_day_schedules?: string | null;
    }
  >(
    `SELECT ar.*,
            COALESCE(g.name, '') AS group_name,
            g.start_time AS group_start_time,
            g.day_schedules AS group_day_schedules
     FROM attendance_records ar
     LEFT JOIN educational_groups g ON ar.group_id = g.id
     WHERE ar.student_id = ? AND ar.lesson_date LIKE ?
     ORDER BY ar.lesson_date ASC, ar.id ASC`,
    [studentId, `${monthStr}%`]
  );
  const attendance: AttendanceRecord[] = rawAttendance.map(
    ({ group_start_time, group_day_schedules, ...row }) => {
      const hasStoredLate =
        row.late_minutes !== null &&
        row.late_minutes !== undefined &&
        Number.isFinite(Number(row.late_minutes));
      const resolvedLate = hasStoredLate
        ? Math.max(0, Math.round(Number(row.late_minutes)))
        : calculateStudentLateMinutes(
            row.attendance_time,
            resolveGroupStartTimeForDate(
              { start_time: group_start_time, day_schedules: group_day_schedules },
              row.lesson_date
            ),
            row.status
          );
      return {
        ...row,
        late_minutes: resolvedLate,
      };
    }
  );

  const presentDays = attendance.filter((a) => a.status === 'present');
  const absentDays = attendance.filter((a) => a.status === 'absent');

  // 2. Exams for student's group in that month
  const exams = await dbQuery<Exam>(
    `SELECT * FROM exams WHERE group_id = ? AND month = ? ORDER BY week_number ASC`,
    [student.group_id, monthStr]
  );

  const grades = await dbQuery<ExamGrade>(
    `SELECT eg.* FROM exam_grades eg
     JOIN exams e ON eg.exam_id = e.id
     WHERE eg.student_id = ? AND e.month = ?`,
    [studentId, monthStr]
  );
  const gradeMap = new Map<number, ExamGrade>();
  grades.forEach((g) => gradeMap.set(g.exam_id, g));

  // Build 4 or 5 weeks structure
  const examsByWeek = [1, 2, 3, 4, 5].map((w) => {
    const ex = exams.find((e) => e.week_number === w) || null;
    const gr = ex ? gradeMap.get(ex.id) || null : null;
    return {
      week: w,
      exam: ex,
      grade: gr,
      isNoExam: ex ? ex.is_no_exam === 1 : true,
    };
  });

  // 3. Payments for this student in that month
  const payments = await dbQuery<PaymentRecord>(
    `SELECT * FROM payments WHERE student_id = ? AND (payment_date LIKE ? OR associated_period LIKE ?) ORDER BY payment_date ASC`,
    [studentId, `${monthStr}%`, `%${monthStr}%`]
  );
  const totalPayments = payments.reduce((sum, p) => sum + p.amount, 0);

  // 4. Calculations
  const totalSessions = attendance.length;
  const attendanceRate = totalSessions > 0 ? Math.round((presentDays.length / totalSessions) * 100) : 100;

  let totalPct = 0;
  let countPct = 0;
  let highestPct = 0;

  examsByWeek.forEach((item) => {
    if (item.exam && !item.isNoExam && item.grade && item.grade.score !== null && item.exam.max_score > 0) {
      const pct = (item.grade.score / item.exam.max_score) * 100;
      totalPct += pct;
      countPct++;
      if (pct > highestPct) highestPct = pct;
    }
  });

  const averagePercentage = countPct > 0 ? Math.round(totalPct / countPct) : 0;

  return {
    student,
    teacher,
    attendanceDays: presentDays,
    absenceDays: absentDays,
    allAttendance: attendance,
    examsByWeek,
    payments,
    totalPayments,
    attendanceStats: {
      presentCount: presentDays.length,
      absentCount: absentDays.length,
      attendanceRate,
    },
    examStats: {
      averagePercentage,
      highestPercentage: Math.round(highestPct),
    },
  };
}

/* =========================================================================
   9. WHATSAPP LOGGING & MESSAGE PREPARATION
   ========================================================================= */

/**
 * Convert any Arabic-Indic numerals (٠-٩) or Eastern numerals to standard English ASCII digits (0-9)
 */
export function toEnglishDigits(str: string | number | undefined | null): string {
  if (str === undefined || str === null) return '';
  const s = String(str);
  const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return s
    .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Format a Date object strictly in English numerals and English 12-hour AM/PM format (e.g. "04:30 PM", "10:15 AM")
 */
export function formatEnglishTime(
  date: Date = new Date(),
  options?: { hour12?: boolean; withSeconds?: boolean }
): string {
  const hour12 = options?.hour12 ?? true;
  const withSeconds = options?.withSeconds ?? false;

  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');

  if (hour12) {
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12; // 0 becomes 12
    const strHours = String(hours).padStart(2, '0');
    return withSeconds ? `${strHours}:${minutes}:${seconds} ${ampm}` : `${strHours}:${minutes} ${ampm}`;
  } else {
    const strHours = String(hours).padStart(2, '0');
    return withSeconds ? `${strHours}:${minutes}:${seconds}` : `${strHours}:${minutes}`;
  }
}

/**
 * Sanitize any existing time string to ensure it's strictly in English (digits 0-9 and AM/PM)
 */
export function sanitizeToEnglishTime(timeStr?: string | null): string {
  if (!timeStr || !timeStr.trim()) {
    return formatEnglishTime(new Date());
  }
  let clean = toEnglishDigits(timeStr);
  // Replace Arabic ص / م or صباحاً / مساءً
  clean = clean.replace(/صباحاً|صباحا|ص/gi, 'AM').replace(/مساءً|مساء|م/gi, 'PM').trim();
  return clean;
}

export function prepareWhatsAppMessage(
  template: string,
  variables: Record<string, string>,
  senderOverride?: SenderDepartmentInfo | null
): string {
  const effectiveSender =
    senderOverride !== undefined ? senderOverride : getEffectiveSenderDepartment();
  const deptLabel =
    effectiveSender && !effectiveSender.isAdmin
      ? `${formatDepartmentLabel(effectiveSender.departmentName)}${
          effectiveSender.memberName?.trim() ? ` - ${effectiveSender.memberName.trim()}` : ''
        }`
      : variables.TEACHER_NAME || '';

  const deptManagerName =
    effectiveSender?.memberName?.trim() || variables.TEACHER_NAME || '';

  const mergedVars: Record<string, string> = {
    DEPARTMENT_NAME: deptLabel,
    SENDER_DEPARTMENT: deptLabel,
    DEPARTMENT_MANAGER: deptManagerName,
    ...variables,
  };

  let text = template;
  for (const [key, val] of Object.entries(mergedVars)) {
    const placeholder = `{${key}}`;
    text = text.split(placeholder).join(val || '');
  }

  return applySenderDepartmentSignature(text, effectiveSender);
}

export function openWhatsAppDirect(
  phone: string,
  text: string,
  targetWindowName: string = '_blank'
): Window | null {
  let cleanPhone = toEnglishDigits(phone || '').replace(/[^0-9]/g, '');
  if (!cleanPhone) {
    alert('لا يوجد رقم هاتف/واتساب مسجل لهذا الطالب للإرسال.');
    return null;
  }
  if (cleanPhone.startsWith('01')) {
    cleanPhone = '20' + cleanPhone.substring(1);
  }

  const encodedText = encodeURIComponent(text);
  const url = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`;
  try {
    const win = window.open(url, targetWindowName);
    sound.playEvent('whatsapp_send');
    return win;
  } catch {
    return null;
  }
}

export function openWhatsAppDeepLink(
  phone: string,
  text: string,
  targetWindowName: string = '_blank',
  options?: {
    skipDepartmentPicker?: boolean;
    senderOverride?: SenderDepartmentInfo | null;
  }
): Window | null {
  let cleanPhone = toEnglishDigits(phone || '').replace(/[^0-9]/g, '');
  if (!cleanPhone) {
    alert('لا يوجد رقم هاتف/واتساب مسجل لهذا الطالب للإرسال.');
    return null;
  }

  const effectiveSender =
    options?.senderOverride !== undefined
      ? options.senderOverride
      : getEffectiveSenderDepartment();

  if (effectiveSender && !effectiveSender.isAdmin) {
    const signedText = applySenderDepartmentSignature(text, effectiveSender);
    return openWhatsAppDirect(phone, signedText, targetWindowName);
  }

  return openWhatsAppDirect(phone, text, targetWindowName);
}

export async function logWhatsAppMessage(log: {
  recipient_name: string;
  phone_number: string;
  message_type: 'attendance' | 'absence' | 'bulk' | 'financial' | 'report' | 'group_link';
  message_content: string;
  status: 'prepared' | 'opened_in_whatsapp' | 'confirmed_sent';
}): Promise<void> {
  await dbRun(
    `INSERT INTO whatsapp_logs (recipient_name, phone_number, message_type, message_content, status, created_at)
     VALUES (?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
    [log.recipient_name, log.phone_number, log.message_type, log.message_content, log.status]
  );
}

export async function getWhatsAppLogs(): Promise<WhatsAppLog[]> {
  return dbQuery<WhatsAppLog>('SELECT * FROM whatsapp_logs ORDER BY id DESC LIMIT 100');
}

export async function clearWhatsAppLogs(): Promise<void> {
  await dbRun('DELETE FROM whatsapp_logs');
}

export async function getWhatsAppGroupLinks(): Promise<WhatsAppGroupLink[]> {
  return dbQuery<WhatsAppGroupLink>('SELECT * FROM whatsapp_group_links ORDER BY id DESC');
}

export async function createWhatsAppGroupLink(data: {
  group_name: string;
  group_link: string;
  educational_group_id?: number | null;
  notes?: string;
}): Promise<number> {
  const cleanLink = normalizeWhatsAppGroupUrl(data.group_link);
  let newId = 0;
  await dbTransaction(async (tx) => {
    if (data.educational_group_id) {
      const existingRow = await tx.queryOne<{ id: number }>(
        'SELECT id FROM whatsapp_group_links WHERE educational_group_id = ? ORDER BY id DESC LIMIT 1',
        [data.educational_group_id]
      );
      const existingId = Number(existingRow?.id || 0);
      if (existingId > 0) {
        await tx.run(
          'UPDATE whatsapp_group_links SET group_name = ?, group_link = ?, notes = coalesce(?, notes) WHERE id = ?',
          [data.group_name.trim(), cleanLink, data.notes?.trim() || null, existingId]
        );
        newId = existingId;
      } else {
        const insertRes = await tx.run(
          `INSERT INTO whatsapp_group_links (group_name, group_link, educational_group_id, notes, created_at)
           VALUES (?, ?, ?, ?, datetime('now', 'localtime'))`,
          [
            data.group_name.trim(),
            cleanLink,
            data.educational_group_id,
            data.notes?.trim() || null,
          ]
        );
        newId = Number(insertRes.lastInsertRowId || 0);
      }

      if (cleanLink) {
        await tx.run('UPDATE educational_groups SET whatsapp_group_link = ? WHERE id = ?', [
          cleanLink,
          data.educational_group_id,
        ]);
      }
      return;
    }

    const insertRes = await tx.run(
      `INSERT INTO whatsapp_group_links (group_name, group_link, educational_group_id, notes, created_at)
       VALUES (?, ?, ?, ?, datetime('now', 'localtime'))`,
      [
        data.group_name.trim(),
        cleanLink,
        null,
        data.notes?.trim() || null,
      ]
    );
    newId = Number(insertRes.lastInsertRowId || 0);
  });
  return newId;
}

export async function updateWhatsAppGroupLink(
  id: number,
  data: { group_name: string; group_link: string; notes?: string }
): Promise<void> {
  const cleanLink = normalizeWhatsAppGroupUrl(data.group_link);
  await dbTransaction(async (tx) => {
    await tx.run(
      `UPDATE whatsapp_group_links SET group_name = ?, group_link = ?, notes = ? WHERE id = ?`,
      [data.group_name.trim(), cleanLink, data.notes?.trim() || null, id]
    );
    const row = await tx.queryOne<{ educational_group_id: number | null }>(
      'SELECT educational_group_id FROM whatsapp_group_links WHERE id = ?',
      [id]
    );
    const eduGroupId = row?.educational_group_id;
    if (eduGroupId && cleanLink) {
      await tx.run('UPDATE educational_groups SET whatsapp_group_link = ? WHERE id = ?', [
        cleanLink,
        eduGroupId,
      ]);
    }
  });
}

export async function deleteWhatsAppGroupLink(id: number): Promise<void> {
  await dbTransaction(async (tx) => {
    const row = await tx.queryOne<{ educational_group_id: number | null; group_link: string | null }>(
      'SELECT educational_group_id, group_link FROM whatsapp_group_links WHERE id = ?',
      [id]
    );
    const eduGroupId = row?.educational_group_id;
    const deletedUrl = row?.group_link;
    await tx.run('DELETE FROM whatsapp_group_links WHERE id = ?', [id]);
    if (eduGroupId && deletedUrl) {
      await tx.run(
        `UPDATE educational_groups SET whatsapp_group_link = NULL
         WHERE id = ? AND whatsapp_group_link = ?`,
        [eduGroupId, deletedUrl]
      );
    }
  });
}

export async function getCustomMessageTemplates(): Promise<CustomMessageTemplate[]> {
  return dbQuery<CustomMessageTemplate>('SELECT * FROM custom_message_templates ORDER BY id DESC');
}

export async function createCustomMessageTemplate(
  title: string,
  content: string
): Promise<number> {
  const cleanTitle = title.trim();
  const cleanContent = content.trim();
  if (!cleanTitle) {
    throw new Error('يرجى إدخال اسم القالب الجديد.');
  }
  if (!cleanContent) {
    throw new Error('يرجى كتابة نص الرسالة للقالب الجديد.');
  }
  const res = await dbRun(
    `INSERT INTO custom_message_templates (title, content, created_at, updated_at)
     VALUES (?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))`,
    [cleanTitle, cleanContent]
  );
  return res.lastInsertRowId;
}

export async function updateCustomMessageTemplate(
  id: number,
  title: string,
  content: string
): Promise<void> {
  const cleanTitle = title.trim();
  const cleanContent = content.trim();
  if (!cleanTitle) {
    throw new Error('اسم القالب لا يمكن أن يكون فارغاً.');
  }
  if (!cleanContent) {
    throw new Error('نص القالب لا يمكن أن يكون فارغاً.');
  }
  await dbRun(
    `UPDATE custom_message_templates
     SET title = ?, content = ?, updated_at = datetime('now', 'localtime')
     WHERE id = ?`,
    [cleanTitle, cleanContent, id]
  );
}

export async function deleteCustomMessageTemplate(id: number): Promise<void> {
  await dbRun('DELETE FROM custom_message_templates WHERE id = ?', [id]);
}

/* =========================================================================
   10. DASHBOARD STATS
   ========================================================================= */

export async function getDashboardStats(): Promise<DashboardStats> {
  const today = getLocalTodayIso();
  const currentMonth = today.slice(0, 7);

  // Totals
  const studentCountRow = await dbQueryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM students WHERE is_archived = 0'
  );
  const totalStudents = studentCountRow?.count || 0;

  const groupCountRow = await dbQueryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM educational_groups WHERE is_active = 1'
  );
  const totalGroups = groupCountRow?.count || 0;

  const centerCountRow = await dbQueryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM educational_centers WHERE is_active = 1'
  );
  const totalCenters = centerCountRow?.count || 0;

  // Today attendance
  const attendanceTodayRows = await dbQuery<{ status: string; count: number }>(
    `SELECT status, COUNT(*) as count FROM attendance_records WHERE lesson_date = ? GROUP BY status`,
    [today]
  );
  let presentToday = 0;
  let absentToday = 0;
  attendanceTodayRows.forEach((r) => {
    if (r.status === 'present') presentToday = r.count;
    if (r.status === 'absent') absentToday = r.count;
  });

  // Revenues
  const dailyRevRow = await dbQueryOne<{ sum: number }>(
    'SELECT SUM(amount) as sum FROM payments WHERE payment_date = ?',
    [today]
  );
  const dailyRevenue = dailyRevRow?.sum || 0;

  const monthlyRevRow = await dbQueryOne<{ sum: number }>(
    'SELECT SUM(amount) as sum FROM payments WHERE payment_date LIKE ?',
    [`${currentMonth}%`]
  );
  const monthlyRevenue = monthlyRevRow?.sum || 0;

  // Recent payments
  const recentPayments = await dbQuery<PaymentRecord>(
    `SELECT p.*, s.full_name AS student_name, s.student_code, g.name AS group_name, c.name AS center_name
     FROM payments p
     JOIN students s ON p.student_id = s.id
     JOIN educational_groups g ON p.group_id = g.id
     JOIN educational_centers c ON p.center_id = c.id
     ORDER BY p.id DESC LIMIT 5`
  );

  // Recent attendance
  const recentAttendance = await dbQuery<AttendanceRecord>(
    `SELECT a.*, s.full_name AS student_name, s.student_code, g.name AS group_name, c.name AS center_name
     FROM attendance_records a
     JOIN students s ON a.student_id = s.id
     JOIN educational_groups g ON a.group_id = g.id
     JOIN educational_centers c ON a.center_id = c.id
     ORDER BY a.id DESC LIMIT 5`
  );

  // Today's lessons schedule
  const daysOfWeekArabic = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const dayName = normalizeArabicTextForDayMatch(daysOfWeekArabic[new Date().getDay()]);

  const allGroups = await getGroups();
  const todayLessons = allGroups
    .filter((g) => g.lesson_days && g.lesson_days.some((d) => normalizeArabicTextForDayMatch(d) === dayName))
    .map((g) => ({
      group: g,
      centerName: g.center_name || 'السنتر',
      studentCount: g.student_count || 0,
      attendanceTaken: false, // will check if any attendance was marked today
    }));

  // Check attendance taken for each today lesson
  for (const l of todayLessons) {
    const countCheck = await dbQueryOne<{ count: number }>(
      'SELECT count(*) as count FROM attendance_records WHERE group_id = ? AND lesson_date = ?',
      [l.group.id, today]
    );
    l.attendanceTaken = (countCheck?.count || 0) > 0;
  }

  return {
    totalStudents,
    presentToday,
    absentToday,
    dailyRevenue,
    monthlyRevenue,
    totalGroups,
    totalCenters,
    todayLessons,
    recentPayments,
    recentAttendance,
  };
}
