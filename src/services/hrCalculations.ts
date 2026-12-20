/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure, engine-agnostic business calculations for Al-Edara HR, Attendance & Payroll.
 * All date calculations use local calendar dates (no UTC shift via toISOString).
 */

import { formatLocalDate, isValidLocalDate, isValidLocalTime, isValidPayrollMonth } from './hrDateUtils';
import type {
  HrAttendanceRecord,
  HrDeductionPolicy,
  HrHoliday,
  HrLatenessMethod,
  HrLeaveRecord,
  HrMonthlyEmployeeStats,
  HrPayrollBreakdownLine,
} from '../types/hr';

export const CANONICAL_WEEKDAYS_AR = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

export const WEEKDAY_DISPLAY_ORDER_AR = [
  'السبت',
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
] as const;

export const WEEKDAY_AR_TO_EN: Record<string, string> = {
  السبت: 'Saturday',
  الأحد: 'Sunday',
  الاثنين: 'Monday',
  الثلاثاء: 'Tuesday',
  الأربعاء: 'Wednesday',
  الخميس: 'Thursday',
  الجمعة: 'Friday',
};

export const DEFAULT_DEDUCTION_POLICY: HrDeductionPolicy = {
  autoDeductionsEnabled: false,
  workDayDivisorMode: 'scheduled_days',
  fixedDivisor: 30,
  paidLeaves: true,
  paidHolidays: true,
  deductAbsenceEnabled: false,
  absenceDayMultiplier: 1,
  deductLateEnabled: false,
  lateDeductionMode: 'per_minute',
  lateThresholdMinutes: 0,
  lateRateMode: 'proportional',
  lateFixedAmountPerUnit: 0,
  minimumDeductionThreshold: 0,
};

export function parseDeductionPolicy(raw: string | null | undefined): HrDeductionPolicy {
  if (!raw || typeof raw !== 'string') return { ...DEFAULT_DEDUCTION_POLICY };
  try {
    const parsed = JSON.parse(raw) as Partial<HrDeductionPolicy>;
    return {
      autoDeductionsEnabled: Boolean(parsed.autoDeductionsEnabled),
      workDayDivisorMode:
        parsed.workDayDivisorMode === 'calendar_days' ||
        parsed.workDayDivisorMode === 'fixed_30' ||
        parsed.workDayDivisorMode === 'scheduled_days'
          ? parsed.workDayDivisorMode
          : 'scheduled_days',
      fixedDivisor:
        typeof parsed.fixedDivisor === 'number' && Number.isFinite(parsed.fixedDivisor) && parsed.fixedDivisor >= 1
          ? Math.min(31, Math.round(parsed.fixedDivisor))
          : 30,
      paidLeaves: parsed.paidLeaves !== undefined ? Boolean(parsed.paidLeaves) : true,
      paidHolidays: parsed.paidHolidays !== undefined ? Boolean(parsed.paidHolidays) : true,
      deductAbsenceEnabled: Boolean(parsed.deductAbsenceEnabled),
      absenceDayMultiplier:
        typeof parsed.absenceDayMultiplier === 'number' &&
        Number.isFinite(parsed.absenceDayMultiplier) &&
        parsed.absenceDayMultiplier >= 0
          ? parsed.absenceDayMultiplier
          : 1,
      deductLateEnabled: Boolean(parsed.deductLateEnabled),
      lateDeductionMode:
        parsed.lateDeductionMode === 'per_hour' ||
        parsed.lateDeductionMode === 'after_threshold' ||
        parsed.lateDeductionMode === 'per_minute'
          ? parsed.lateDeductionMode
          : 'per_minute',
      lateThresholdMinutes:
        typeof parsed.lateThresholdMinutes === 'number' &&
        Number.isFinite(parsed.lateThresholdMinutes) &&
        parsed.lateThresholdMinutes >= 0
          ? Math.round(parsed.lateThresholdMinutes)
          : 0,
      lateRateMode: parsed.lateRateMode === 'fixed_per_unit' ? 'fixed_per_unit' : 'proportional',
      lateFixedAmountPerUnit:
        typeof parsed.lateFixedAmountPerUnit === 'number' &&
        Number.isFinite(parsed.lateFixedAmountPerUnit) &&
        parsed.lateFixedAmountPerUnit >= 0
          ? parsed.lateFixedAmountPerUnit
          : 0,
      minimumDeductionThreshold:
        typeof parsed.minimumDeductionThreshold === 'number' &&
        Number.isFinite(parsed.minimumDeductionThreshold) &&
        parsed.minimumDeductionThreshold >= 0
          ? parsed.minimumDeductionThreshold
          : 0,
    };
  } catch {
    return { ...DEFAULT_DEDUCTION_POLICY };
  }
}

export function parseWorkDays(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const allowed = new Set<string>(CANONICAL_WEEKDAYS_AR);
    return Array.from(new Set(arr.map((d) => String(d).trim()).filter((d) => allowed.has(d))));
  } catch {
    return [];
  }
}

export function getWeekdayNameAr(localDate: string): string {
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return CANONICAL_WEEKDAYS_AR[dt.getDay()];
}

export function isRestDayForDepartment(localDate: string, workDays: readonly string[]): boolean {
  if (!isValidLocalDate(localDate)) return false;
  const weekday = getWeekdayNameAr(localDate);
  return !workDays.includes(weekday);
}

export function parseTimeToMinutes(hhmm: string): number | null {
  if (!isValidLocalTime(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Computes late minutes directly from the scheduled start time.
 * Always returns 0 when checkInAt is missing or within grace window.
 * Once the grace window is exceeded, all minutes since expectedStartTime count as late.
 */
export function computeLateMinutes(
  expectedStartTime: string,
  checkInAt: string | null | undefined,
  graceMinutes: number,
  _latenessMethod?: HrLatenessMethod
): number {
  if (!checkInAt || !isValidLocalTime(checkInAt)) return 0;
  const startMins = parseTimeToMinutes(expectedStartTime);
  const checkInMins = parseTimeToMinutes(checkInAt);
  if (startMins === null || checkInMins === null) return 0;

  const safeGrace = Math.max(0, Math.round(Number(graceMinutes) || 0));
  const diff = checkInMins - startMins;
  if (diff <= safeGrace) return 0;

  return diff;
}

export function computeShiftDurationMinutes(expectedStartTime: string, expectedEndTime: string): number {
  const start = parseTimeToMinutes(expectedStartTime);
  const end = parseTimeToMinutes(expectedEndTime);
  if (start === null || end === null) return 480; // safe 8h fallback
  let diff = end - start;
  if (diff <= 0) {
    diff += 24 * 60; // overnight shift support
  }
  return Math.max(60, diff);
}

export function addDaysToLocalDate(localDate: string, deltaDays: number): string {
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return formatLocalDate(dt);
}

export function getPreviousMonthKey(payrollMonth: string): string {
  const [y, m] = payrollMonth.split('-').map(Number);
  const dt = new Date(y, m - 2, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function getNextMonthKey(payrollMonth: string): string {
  const [y, m] = payrollMonth.split('-').map(Number);
  const dt = new Date(y, m, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function getMonthDateList(payrollMonth: string): string[] {
  if (!isValidPayrollMonth(payrollMonth)) return [];
  const [year, month] = payrollMonth.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const list: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    list.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return list;
}

export function getDateRangeList(startDate: string, endDate: string, maxDays = 370): string[] {
  if (!isValidLocalDate(startDate) || !isValidLocalDate(endDate) || endDate < startDate) {
    return [];
  }
  const result: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate && result.length < maxDays) {
    result.push(cursor);
    cursor = addDaysToLocalDate(cursor, 1);
  }
  return result;
}

export function findHolidayForDate(
  localDate: string,
  holidays: readonly HrHoliday[],
  departmentId: number
): HrHoliday | null {
  for (const h of holidays) {
    if (localDate >= h.start_date && localDate <= h.end_date) {
      if (h.scope === 'all' || (h.scope === 'department' && Number(h.department_id) === Number(departmentId))) {
        return h;
      }
    }
  }
  return null;
}

export function findApprovedLeaveForDate(
  localDate: string,
  leaves: readonly HrLeaveRecord[],
  employeeId: number,
  departmentId: number
): HrLeaveRecord | null {
  for (const l of leaves) {
    if (
      l.status === 'approved' &&
      Number(l.employee_id) === Number(employeeId) &&
      Number(l.department_id) === Number(departmentId) &&
      localDate >= l.start_date &&
      localDate <= l.end_date
    ) {
      return l;
    }
  }
  return null;
}

export function computeMonthlyEmployeeStats(params: {
  employeeId: number;
  departmentId: number;
  payrollMonth: string;
  workDays: readonly string[];
  records: readonly HrAttendanceRecord[];
  holidays: readonly HrHoliday[];
  leaves: readonly HrLeaveRecord[];
  todayLocal?: string;
  membershipRanges?: readonly { joined_at: string; ended_at: string | null }[];
}): HrMonthlyEmployeeStats {
  const {
    employeeId,
    departmentId,
    payrollMonth,
    workDays,
    records,
    holidays,
    leaves,
    todayLocal = formatLocalDate(),
    membershipRanges,
  } = params;

  const dates = getMonthDateList(payrollMonth);
  const recordByDate = new Map<string, HrAttendanceRecord>();
  for (const r of records) {
    if (Number(r.employee_id) === Number(employeeId) && Number(r.department_id) === Number(departmentId)) {
      recordByDate.set(r.work_date, r);
    }
  }

  const isDateInMembership = (dateStr: string): boolean => {
    if (!membershipRanges || membershipRanges.length === 0) return true;
    return membershipRanges.some((m) => dateStr >= m.joined_at && (!m.ended_at || dateStr <= m.ended_at));
  };

  let scheduledWorkDays = 0;
  let elapsedWorkDays = 0;
  let presentDays = 0;
  let lateDays = 0;
  let totalLateMinutes = 0;
  let absentDays = 0;
  let leaveDays = 0;
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let holidayDays = 0;
  let restDays = 0;
  let unrecordedPastDays = 0;
  let futureDays = 0;

  for (const d of dates) {
    const inMembership = isDateInMembership(d);
    const rest = isRestDayForDepartment(d, workDays);
    const holiday = findHolidayForDate(d, holidays, departmentId);
    const rec = recordByDate.get(d);
    const approvedLeave = findApprovedLeaveForDate(d, leaves, employeeId, departmentId);
    const isFuture = d > todayLocal;

    if (!inMembership) {
      continue;
    }

    if (rest) {
      restDays++;
      continue;
    }

    if (holiday || rec?.attendance_status === 'holiday') {
      holidayDays++;
      continue;
    }

    scheduledWorkDays++;

    if (isFuture) {
      // Only approved leaves count in future preview; never count future days as absent.
      if (approvedLeave || rec?.attendance_status === 'leave') {
        leaveDays++;
        if (approvedLeave?.leave_type === 'unpaid') unpaidLeaveDays++;
        else paidLeaveDays++;
      } else {
        futureDays++;
      }
      continue;
    }

    elapsedWorkDays++;

    if (rec) {
      if (rec.attendance_status === 'present') {
        presentDays++;
        totalLateMinutes += Math.max(0, Number(rec.late_minutes) || 0);
      } else if (rec.attendance_status === 'late') {
        lateDays++;
        totalLateMinutes += Math.max(0, Number(rec.late_minutes) || 0);
      } else if (rec.attendance_status === 'absent') {
        absentDays++;
      } else if (rec.attendance_status === 'leave') {
        leaveDays++;
        if (approvedLeave?.leave_type === 'unpaid') unpaidLeaveDays++;
        else paidLeaveDays++;
      }
    } else if (approvedLeave) {
      leaveDays++;
      if (approvedLeave.leave_type === 'unpaid') unpaidLeaveDays++;
      else paidLeaveDays++;
    } else {
      unrecordedPastDays++;
    }
  }

  // Clear denominator: present + late + absent recorded workdays (excluding leave, holiday, rest, unrecorded, future)
  const attendanceNumerator = presentDays + lateDays;
  const attendanceDenominator = presentDays + lateDays + absentDays;
  const attendanceRatePercent =
    attendanceDenominator > 0 ? Math.round((attendanceNumerator / attendanceDenominator) * 1000) / 10 : 0;

  return {
    employee_id: employeeId,
    department_id: departmentId,
    payroll_month: payrollMonth,
    scheduled_work_days: scheduledWorkDays,
    elapsed_work_days: elapsedWorkDays,
    present_days: presentDays,
    late_days: lateDays,
    total_late_minutes: totalLateMinutes,
    absent_days: absentDays,
    leave_days: leaveDays,
    paid_leave_days: paidLeaveDays,
    unpaid_leave_days: unpaidLeaveDays,
    holiday_days: holidayDays,
    rest_days: restDays,
    unrecorded_past_days: unrecordedPastDays,
    future_days: futureDays,
    attendance_numerator: attendanceNumerator,
    attendance_denominator: attendanceDenominator,
    attendance_rate_percent: attendanceRatePercent,
  };
}

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export interface PayrollCalculationResult {
  dailyRate: number;
  divisorDays: number;
  absenceDeduction: number;
  unpaidLeaveDeduction: number;
  lateDeduction: number;
  autoDeductionsTotal: number;
  manualAdditions: number;
  manualDeductions: number;
  totalAdditions: number;
  totalDeductions: number;
  netSalary: number;
  breakdownLines: HrPayrollBreakdownLine[];
}

/**
 * Calculates itemized payroll strictly honoring the department's explicit deduction policy.
 * When policy.autoDeductionsEnabled is false, automatic absence & late deductions are ALWAYS 0.
 */
export function computePayrollBreakdown(params: {
  baseSalary: number;
  stats: HrMonthlyEmployeeStats;
  policy: HrDeductionPolicy;
  shiftDurationMinutes: number;
  daysInMonth: number;
  manualAdditions?: number;
  manualDeductions?: number;
}): PayrollCalculationResult {
  const {
    baseSalary,
    stats,
    policy,
    shiftDurationMinutes,
    daysInMonth,
    manualAdditions = 0,
    manualDeductions = 0,
  } = params;

  const safeBase = Math.max(0, roundMoney(Number(baseSalary) || 0));
  const safeManualAdd = Math.max(0, roundMoney(Number(manualAdditions) || 0));
  const safeManualDed = Math.max(0, roundMoney(Number(manualDeductions) || 0));

  let divisorDays = 30;
  if (policy.workDayDivisorMode === 'calendar_days') {
    divisorDays = Math.max(1, daysInMonth || 30);
  } else if (policy.workDayDivisorMode === 'scheduled_days') {
    divisorDays = Math.max(1, stats.scheduled_work_days || daysInMonth || 30);
  } else {
    divisorDays = Math.max(1, policy.fixedDivisor || 30);
  }

  const dailyRate = roundMoney(safeBase / divisorDays);
  const minuteRate = dailyRate / Math.max(60, shiftDurationMinutes);
  const hourRate = minuteRate * 60;

  const breakdownLines: HrPayrollBreakdownLine[] = [
    {
      kind: 'base',
      label_ar: 'الراتب الأساسي',
      label_en: 'Base Salary',
      amount: safeBase,
    },
  ];

  let absenceDeduction = 0;
  let unpaidLeaveDeduction = 0;
  let lateDeduction = 0;

  if (!policy.autoDeductionsEnabled) {
    breakdownLines.push({
      kind: 'info',
      label_ar: 'الخصومات التلقائية غير مفعّلة في سياسة القسم',
      label_en: 'Automatic deductions are disabled in department policy',
      amount: 0,
    });
  } else {
    if (policy.deductAbsenceEnabled && stats.absent_days > 0) {
      absenceDeduction = roundMoney(stats.absent_days * dailyRate * Math.max(0, policy.absenceDayMultiplier));
      if (absenceDeduction > 0) {
        breakdownLines.push({
          kind: 'deduction',
          label_ar: `خصم غياب (${stats.absent_days} يوم × ${policy.absenceDayMultiplier})`,
          label_en: `Absence deduction (${stats.absent_days}d × ${policy.absenceDayMultiplier})`,
          amount: absenceDeduction,
          note: `${dailyRate} / يوم`,
        });
      }
    }

    if (!policy.paidLeaves && stats.unpaid_leave_days > 0) {
      unpaidLeaveDeduction = roundMoney(stats.unpaid_leave_days * dailyRate);
      if (unpaidLeaveDeduction > 0) {
        breakdownLines.push({
          kind: 'deduction',
          label_ar: `خصم إجازة غير مدفوعة (${stats.unpaid_leave_days} يوم)`,
          label_en: `Unpaid leave deduction (${stats.unpaid_leave_days}d)`,
          amount: unpaidLeaveDeduction,
        });
      }
    } else if (policy.paidLeaves && stats.leave_days > 0) {
      breakdownLines.push({
        kind: 'info',
        label_ar: `إجازات مدفوعة (${stats.leave_days} يوم)`,
        label_en: `Paid leaves (${stats.leave_days}d)`,
        amount: 0,
      });
    }

    if (policy.deductLateEnabled && stats.total_late_minutes > 0) {
      const chargeableMinutes =
        policy.lateDeductionMode === 'after_threshold'
          ? Math.max(0, stats.total_late_minutes - Math.max(0, policy.lateThresholdMinutes))
          : stats.total_late_minutes;

      if (chargeableMinutes > 0) {
        if (policy.lateDeductionMode === 'per_hour') {
          const hours = chargeableMinutes / 60;
          const unitRate = policy.lateRateMode === 'fixed_per_unit' ? policy.lateFixedAmountPerUnit : hourRate;
          lateDeduction = roundMoney(hours * Math.max(0, unitRate));
        } else {
          const unitRate = policy.lateRateMode === 'fixed_per_unit' ? policy.lateFixedAmountPerUnit : minuteRate;
          lateDeduction = roundMoney(chargeableMinutes * Math.max(0, unitRate));
        }
        if (lateDeduction > 0) {
          breakdownLines.push({
            kind: 'deduction',
            label_ar: `خصم تأخير (${chargeableMinutes} دقيقة)`,
            label_en: `Lateness deduction (${chargeableMinutes} min)`,
            amount: lateDeduction,
          });
        }
      }
    }
  }

  let autoDeductionsTotal = roundMoney(absenceDeduction + unpaidLeaveDeduction + lateDeduction);
  if (policy.minimumDeductionThreshold > 0 && autoDeductionsTotal > 0 && autoDeductionsTotal < policy.minimumDeductionThreshold) {
    breakdownLines.push({
      kind: 'info',
      label_ar: `تجاهل الخصم التلقائي (${autoDeductionsTotal}) لأنه أقل من الحد الأدنى (${policy.minimumDeductionThreshold})`,
      label_en: `Auto deduction (${autoDeductionsTotal}) below minimum threshold (${policy.minimumDeductionThreshold})`,
      amount: 0,
    });
    absenceDeduction = 0;
    unpaidLeaveDeduction = 0;
    lateDeduction = 0;
    autoDeductionsTotal = 0;
  }

  if (safeManualAdd > 0) {
    breakdownLines.push({
      kind: 'addition',
      label_ar: 'إضافات ومكافآت موثقة',
      label_en: 'Documented additions / bonuses',
      amount: safeManualAdd,
    });
  }

  if (safeManualDed > 0) {
    breakdownLines.push({
      kind: 'deduction',
      label_ar: 'خصومات يدوية موثقة',
      label_en: 'Documented manual deductions',
      amount: safeManualDed,
    });
  }

  const totalAdditions = safeManualAdd;
  const totalDeductions = roundMoney(autoDeductionsTotal + safeManualDed);
  const netSalary = Math.max(0, roundMoney(safeBase + totalAdditions - totalDeductions));

  return {
    dailyRate,
    divisorDays,
    absenceDeduction,
    unpaidLeaveDeduction,
    lateDeduction,
    autoDeductionsTotal,
    manualAdditions: safeManualAdd,
    manualDeductions: safeManualDed,
    totalAdditions,
    totalDeductions,
    netSalary,
    breakdownLines,
  };
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
