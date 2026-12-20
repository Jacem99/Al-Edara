/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Domain types for the Staff Departments, Attendance, Leaves, Holidays, Payroll & Reporting system.
 */

export type HrLang = 'ar' | 'en';

export type HrLatenessMethod = 'after_grace' | 'from_start';
export type HrAttendanceStatus = 'present' | 'late' | 'absent' | 'leave' | 'holiday';
export type HrMembershipStatus = 'active' | 'transferred' | 'inactive' | 'terminated';
export type HrPayrollStatus = 'draft' | 'approved' | 'paid';
export type HrAdjustmentType = 'addition' | 'deduction';
export type HrLeaveType = 'paid' | 'unpaid' | 'sick' | 'annual' | 'emergency';
export type HrLeaveStatus = 'pending' | 'approved' | 'rejected';
export type HrHolidayScope = 'all' | 'department';
export type HrWorkDayDivisorMode = 'scheduled_days' | 'calendar_days' | 'fixed_30';
export type HrLateDeductionMode = 'per_minute' | 'per_hour' | 'after_threshold';
export type HrLateRateMode = 'proportional' | 'fixed_per_unit';

export interface HrDeductionPolicy {
  /** Master toggle. When false, ZERO automatic deductions are calculated. */
  autoDeductionsEnabled: boolean;
  workDayDivisorMode: HrWorkDayDivisorMode;
  fixedDivisor: number;
  paidLeaves: boolean;
  paidHolidays: boolean;
  deductAbsenceEnabled: boolean;
  absenceDayMultiplier: number;
  deductLateEnabled: boolean;
  lateDeductionMode: HrLateDeductionMode;
  lateThresholdMinutes: number;
  lateRateMode: HrLateRateMode;
  /** Used when lateRateMode === 'fixed_per_unit' (currency per minute or per hour depending on mode). */
  lateFixedAmountPerUnit: number;
  /** Minimum computed deduction amount required before applying (0 = no minimum). */
  minimumDeductionThreshold: number;
}

export interface HrDepartment {
  id: number;
  name: string;
  description: string | null;
  staff_team_id: number | null;
  staff_team_label?: string | null;
  login_password?: string | null;
  has_login_password?: boolean;
  login_permissions?: string[];
  work_days: string[];
  start_time: string;
  end_time: string;
  grace_minutes: number;
  lateness_method: HrLatenessMethod;
  default_monthly_salary: number | null;
  deduction_policy: HrDeductionPolicy;
  is_active: boolean;
  active_employee_count?: number;
  created_at: string;
  updated_at: string;
}

export interface StartupDepartmentGateEntry {
  key: string;
  kind: 'department' | 'legacy_staff';
  departmentId: number | null;
  staffTeamId: number | null;
  departmentName: string;
  memberName: string;
  phone: string;
  password: string;
  permissions: string[];
  activeEmployeeCount: number;
}

export interface HrEmployee {
  id: number;
  full_name: string;
  phone: string | null;
  role_title: string | null;
  notes: string | null;
  staff_team_id: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  // Active membership snapshot (when loaded with department context)
  active_membership_id?: number | null;
  active_department_id?: number | null;
  active_department_name?: string | null;
  joined_at?: string | null;
  current_salary?: number | null;
  current_salary_source?: 'department_default' | 'custom' | null;
}

export interface HrMembership {
  id: number;
  employee_id: number;
  department_id: number;
  department_name?: string;
  joined_at: string;
  ended_at: string | null;
  membership_status: HrMembershipStatus;
  created_at: string;
  updated_at: string;
}

export interface HrSalaryHistoryRow {
  id: number;
  employee_id: number;
  department_id: number;
  department_name?: string;
  monthly_salary: number;
  salary_source: 'department_default' | 'custom';
  effective_from: string;
  effective_to: string | null;
  change_reason: string | null;
  created_by: string | null;
  created_at: string;
}

export interface HrAttendanceRecord {
  id: number;
  department_id: number;
  employee_id: number;
  membership_id: number;
  work_date: string;
  attendance_status: HrAttendanceStatus;
  expected_start_time: string;
  expected_end_time: string;
  grace_minutes_snapshot: number;
  lateness_method_snapshot: HrLatenessMethod;
  check_in_at: string | null;
  check_out_at: string | null;
  late_minutes: number;
  notes: string | null;
  recorded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface HrAttendanceAuditLog {
  id: number;
  attendance_record_id: number;
  action_type: 'create' | 'update' | 'correction' | 'delete';
  old_values_json: string | null;
  new_values_json: string;
  reason: string | null;
  actor_user_id: string | null;
  created_at: string;
  employee_name?: string;
  work_date?: string;
}

export interface HrHoliday {
  id: number;
  title: string;
  start_date: string;
  end_date: string;
  scope: HrHolidayScope;
  department_id: number | null;
  department_name?: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export interface HrLeaveRecord {
  id: number;
  employee_id: number;
  employee_name?: string;
  department_id: number;
  department_name?: string;
  start_date: string;
  end_date: string;
  leave_type: HrLeaveType;
  status: HrLeaveStatus;
  reason: string;
  decided_by: string | null;
  decided_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface HrAuditLog {
  id: number;
  entity_type: 'department' | 'employee' | 'membership' | 'salary' | 'leave' | 'holiday' | 'payroll' | 'settings';
  entity_id: number | null;
  department_id: number | null;
  action_type: string;
  old_values_json: string | null;
  new_values_json: string;
  reason: string | null;
  actor_user_id: string;
  created_at: string;
}

export interface HrDailyAttendanceRow {
  employee_id: number;
  employee_name: string;
  role_title: string | null;
  phone: string | null;
  membership_id: number;
  joined_at: string;
  expected_start_time: string;
  expected_end_time: string;
  grace_minutes: number;
  lateness_method: HrLatenessMethod;
  record: HrAttendanceRecord | null;
  leave: HrLeaveRecord | null;
  holiday: HrHoliday | null;
  is_rest_day: boolean;
  is_future_date: boolean;
}

export interface HrDailyDepartmentAttendanceView {
  department: HrDepartment;
  work_date: string;
  weekday_ar: string;
  is_rest_day: boolean;
  is_future_date: boolean;
  holiday: HrHoliday | null;
  summary: {
    total_employees: number;
    present_count: number;
    late_count: number;
    absent_count: number;
    leave_count: number;
    holiday_count: number;
    unrecorded_count: number;
  };
  rows: HrDailyAttendanceRow[];
}

export interface HrMonthlyEmployeeStats {
  employee_id: number;
  department_id: number;
  payroll_month: string;
  scheduled_work_days: number;
  elapsed_work_days: number;
  present_days: number;
  late_days: number;
  total_late_minutes: number;
  absent_days: number;
  leave_days: number;
  paid_leave_days: number;
  unpaid_leave_days: number;
  holiday_days: number;
  rest_days: number;
  unrecorded_past_days: number;
  future_days: number;
  attendance_numerator: number;
  attendance_denominator: number;
  attendance_rate_percent: number;
}

export interface HrPayrollBreakdownLine {
  kind: 'base' | 'addition' | 'deduction' | 'info';
  label_ar: string;
  label_en: string;
  amount: number;
  note?: string;
}

export interface HrPayrollRecord {
  id: number;
  employee_id: number;
  employee_name?: string;
  department_id: number;
  department_name?: string;
  payroll_month: string;
  salary_history_id: number | null;
  base_salary: number;
  attendance_summary: HrMonthlyEmployeeStats;
  deduction_policy_snapshot: HrDeductionPolicy;
  breakdown_lines: HrPayrollBreakdownLine[];
  total_deductions: number;
  total_additions: number;
  net_salary: number;
  currency: string;
  payroll_status: HrPayrollStatus;
  calculated_at: string;
  approved_by: string | null;
  approved_at: string | null;
  paid_by: string | null;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  post_approval_adjustments_total?: number;
}

export interface HrPayrollAdjustment {
  id: number;
  payroll_record_id: number;
  adjustment_type: HrAdjustmentType;
  amount: number;
  reason: string;
  created_by: string;
  approved_by: string | null;
  created_at: string;
  employee_name?: string;
  department_name?: string;
  payroll_month?: string;
  payroll_status?: HrPayrollStatus;
}

export interface HrEmployeeProfile {
  employee: HrEmployee;
  memberships: HrMembership[];
  salary_history: HrSalaryHistoryRow[];
  active_department: HrDepartment | null;
  leaves: HrLeaveRecord[];
}

export interface HrDashboardSummary {
  month: string;
  today: string;
  active_departments: number;
  active_employees: number;
  present_today: number;
  late_today: number;
  absent_today: number;
  leave_today: number;
  holiday_today: number;
  financials: {
    payroll_due_total: number;
    payroll_paid_total: number;
    payroll_pending_approval_count: number;
    payroll_draft_count: number;
    payroll_approved_count: number;
    payroll_paid_count: number;
  } | null;
}

export interface HrDepartmentReport {
  department: HrDepartment;
  month: string;
  employee_count: number;
  present_days_total: number;
  late_days_total: number;
  absent_days_total: number;
  leave_days_total: number;
  late_minutes_total: number;
  financials: {
    base_salary_total: number;
    additions_total: number;
    deductions_total: number;
    net_salary_total: number;
    paid_total: number;
    unpaid_total: number;
  } | null;
  rows: Array<{
    employee_id: number;
    employee_name: string;
    role_title: string | null;
    stats: HrMonthlyEmployeeStats;
    payroll: HrPayrollRecord | null;
  }>;
}

export interface HrGeneralMonthlyReport {
  month: string;
  active_employees_total: number;
  financials: {
    total_salaries: number;
    draft_count: number;
    approved_count: number;
    paid_count: number;
    paid_total: number;
    unpaid_remaining_total: number;
  } | null;
  departments: Array<{
    department_id: number;
    department_name: string;
    active_employees: number;
    present_days: number;
    late_days: number;
    absent_days: number;
    late_minutes: number;
    net_salary_total: number | null;
    paid_total: number | null;
    unpaid_total: number | null;
  }>;
}
