/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * SQLite-backed domain services for Staff Departments, Employees, Memberships,
 * Salary History, Daily Attendance, Audit Logs, Leaves, Holidays, Payroll & Reports.
 * Works identically on Native Android SQLite and Web Preview (sql.js) via databaseClient.
 */

import { dbQuery, dbQueryOne, dbTransaction } from '../db/databaseClient';
import type { TransactionRunner } from '../db/types';
import {
  hasConfiguredPassword,
  hashPassword,
  isHashedPassword,
  verifyPassword,
} from './passwordService';
import {
  formatLocalDate,
  formatLocalDateTime,
  formatLocalPayrollMonth,
  isFutureLocalDate,
  isValidLocalDate,
  isValidLocalTime,
  isValidPayrollMonth,
} from './hrDateUtils';
import {
  assertCanAccessDepartmentScope,
  assertCanApprovePayroll,
  assertCanEditAttendance,
  assertCanManageDepartments,
  assertCanManageEmployees,
  assertCanManageHolidays,
  assertCanManagePayrollAdjustment,
  assertCanMarkPayrollPaid,
  assertCanMutateEmployeeSalary,
  assertCanReadEmployeePayroll,
  assertCanRecordAttendance,
  assertCanViewFinancialReports,
  assertCanViewHrModule,
  hasHrSubPermission,
  isHrAdmin,
  type HrActorContext,
} from './hrAccessGuard';
import {
  addDaysToLocalDate,
  computeLateMinutes,
  computeMonthlyEmployeeStats,
  computePayrollBreakdown,
  computeShiftDurationMinutes,
  DEFAULT_DEDUCTION_POLICY,
  findApprovedLeaveForDate,
  findHolidayForDate,
  getDateRangeList,
  getMonthDateList,
  getWeekdayNameAr,
  isRestDayForDepartment,
  parseDeductionPolicy,
  parseTimeToMinutes,
  parseWorkDays,
} from './hrCalculations';
import type {
  HrAdjustmentType,
  HrAttendanceAuditLog,
  HrAttendanceRecord,
  HrAttendanceStatus,
  HrAuditLog,
  HrDailyAttendanceRow,
  HrDailyDepartmentAttendanceView,
  HrDashboardSummary,
  HrDeductionPolicy,
  HrDepartment,
  HrDepartmentReport,
  HrEmployee,
  HrEmployeeProfile,
  HrGeneralMonthlyReport,
  HrHoliday,
  HrHolidayScope,
  HrLatenessMethod,
  HrLeaveRecord,
  HrLeaveStatus,
  HrLeaveType,
  HrMembership,
  HrMonthlyEmployeeStats,
  HrPayrollAdjustment,
  HrPayrollBreakdownLine,
  HrPayrollRecord,
  HrSalaryHistoryRow,
  StartupDepartmentGateEntry,
} from '../types/hr';
import type { ActiveDepartmentSession } from '../components/DepartmentGateModal';
import type { TeacherSettings } from '../types';

function parsePermissionsJson(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.filter((v): v is string => typeof v === 'string' && v.trim() !== '')));
  }
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((v): v is string => typeof v === 'string' && v.trim() !== '')));
  } catch {
    return [];
  }
}

function mapDepartmentRow(row: Record<string, any>): HrDepartment {
  return {
    id: Number(row.id),
    name: String(row.name),
    description: row.description ?? null,
    staff_team_id: row.staff_team_id !== null && row.staff_team_id !== undefined ? Number(row.staff_team_id) : null,
    staff_team_label: row.staff_team_label ?? null,
    login_password: null,
    has_login_password: hasConfiguredPassword(row.login_password),
    login_permissions: parsePermissionsJson(row.login_permissions_json),
    work_days: parseWorkDays(row.work_days),
    start_time: String(row.start_time || '09:00'),
    end_time: String(row.end_time || '17:00'),
    grace_minutes: Number(row.grace_minutes || 0),
    lateness_method: 'from_start',
    default_monthly_salary:
      row.default_monthly_salary !== null && row.default_monthly_salary !== undefined
        ? Number(row.default_monthly_salary)
        : null,
    deduction_policy: parseDeductionPolicy(row.deduction_policy_json),
    is_active: Number(row.is_active) === 1,
    active_employee_count:
      row.active_employee_count !== undefined ? Number(row.active_employee_count) : undefined,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

function mapPayrollRow(row: Record<string, any>): HrPayrollRecord {
  let summary: HrMonthlyEmployeeStats;
  try {
    summary = JSON.parse(row.attendance_summary_json || '{}');
  } catch {
    summary = {} as HrMonthlyEmployeeStats;
  }

  let policySnap: HrDeductionPolicy;
  let breakdownLines: HrPayrollBreakdownLine[] = [];
  try {
    const parsed = JSON.parse(row.deduction_policy_snapshot_json || '{}');
    if (parsed && typeof parsed === 'object' && 'policy' in parsed) {
      policySnap = parseDeductionPolicy(JSON.stringify(parsed.policy));
      if (Array.isArray(parsed.breakdown_lines)) {
        breakdownLines = parsed.breakdown_lines;
      }
    } else {
      policySnap = parseDeductionPolicy(row.deduction_policy_snapshot_json);
    }
  } catch {
    policySnap = { ...DEFAULT_DEDUCTION_POLICY };
  }

  return {
    id: Number(row.id),
    employee_id: Number(row.employee_id),
    employee_name: row.employee_name ?? undefined,
    department_id: Number(row.department_id),
    department_name: row.department_name ?? undefined,
    payroll_month: String(row.payroll_month),
    salary_history_id:
      row.salary_history_id !== null && row.salary_history_id !== undefined
        ? Number(row.salary_history_id)
        : null,
    base_salary: Number(row.base_salary || 0),
    attendance_summary: summary,
    deduction_policy_snapshot: policySnap,
    breakdown_lines: breakdownLines,
    total_deductions: Number(row.total_deductions || 0),
    total_additions: Number(row.total_additions || 0),
    net_salary: Number(row.net_salary || 0),
    currency: String(row.currency || 'ج.م'),
    payroll_status: row.payroll_status as 'draft' | 'approved' | 'paid',
    calculated_at: String(row.calculated_at || ''),
    approved_by: row.approved_by ?? null,
    approved_at: row.approved_at ?? null,
    paid_by: row.paid_by ?? null,
    paid_at: row.paid_at ?? null,
    notes: row.notes ?? null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    post_approval_adjustments_total:
      row.post_approval_adjustments_total !== undefined
        ? Number(row.post_approval_adjustments_total)
        : undefined,
  };
}

async function writeHrAudit(
  tx: TransactionRunner,
  actor: HrActorContext,
  payload: {
    entityType: HrAuditLog['entity_type'];
    entityId?: number | null;
    departmentId?: number | null;
    actionType: string;
    oldValues?: unknown;
    newValues: unknown;
    reason?: string | null;
  }
): Promise<void> {
  await tx.run(
    `INSERT INTO hr_audit_logs (entity_type, entity_id, department_id, action_type, old_values_json, new_values_json, reason, actor_user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      payload.entityType,
      payload.entityId ?? null,
      payload.departmentId ?? null,
      payload.actionType,
      payload.oldValues !== undefined ? JSON.stringify(payload.oldValues) : null,
      JSON.stringify(payload.newValues),
      payload.reason?.trim() || null,
      actor.actorId,
      formatLocalDateTime(),
    ]
  );
}

/**
 * Resolves a DepartmentGateModal session into a scoped HrActorContext by checking
 * optional staff_team_id links in staff_employees and departments.
 */
export async function resolveHrActorContext(
  session: ActiveDepartmentSession,
  teacher: TeacherSettings
): Promise<HrActorContext> {
  if (session.isAdmin && session.permissions === null) {
    return {
      isAdmin: true,
      permissions: null,
      actorId: `admin:${teacher.teacher_name || 'master'}`,
      actorName: teacher.teacher_name || 'المستر',
      staffTeamId: null,
      linkedEmployeeId: null,
      allowedDepartmentIds: null,
    };
  }

  let staffTeamId = session.staffTeamId ?? null;
  if (!staffTeamId && session.departmentName) {
    const teamRow = await dbQueryOne<{ id: number }>(
      `SELECT id FROM staff_team WHERE department = ? AND member_name = ? LIMIT 1`,
      [session.departmentName, session.memberName]
    );
    staffTeamId = teamRow ? Number(teamRow.id) : null;
  }

  let linkedEmployeeId: number | null = null;
  let allowedDepartmentIds: number[] | null = null;

  if (staffTeamId) {
    const empRow = await dbQueryOne<{ id: number }>(
      `SELECT id FROM staff_employees WHERE staff_team_id = ? LIMIT 1`,
      [staffTeamId]
    );
    linkedEmployeeId = empRow ? Number(empRow.id) : null;

    const deptRows = await dbQuery<{ id: number }>(
      `SELECT id FROM departments WHERE staff_team_id = ?`,
      [staffTeamId]
    );
    if (deptRows.length > 0) {
      allowedDepartmentIds = deptRows.map((d) => Number(d.id));
    }
  }

  return {
    isAdmin: false,
    permissions: session.permissions ?? [],
    actorId: staffTeamId ? `staff_team:${staffTeamId}` : `staff:${session.departmentName}:${session.memberName}`,
    actorName: session.memberName || session.departmentName,
    staffTeamId,
    linkedEmployeeId,
    allowedDepartmentIds,
  };
}

// ---------------------------------------------------------------------------
// Departments
// ---------------------------------------------------------------------------

export async function getDepartments(
  actor: HrActorContext,
  options?: { includeInactive?: boolean }
): Promise<HrDepartment[]> {
  assertCanViewHrModule(actor);
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (!options?.includeInactive) {
    conditions.push('d.is_active = 1');
  }
  if (!isHrAdmin(actor) && Array.isArray(actor.allowedDepartmentIds) && actor.allowedDepartmentIds.length > 0) {
    const placeholders = actor.allowedDepartmentIds.map(() => '?').join(',');
    conditions.push(`d.id IN (${placeholders})`);
    params.push(...actor.allowedDepartmentIds);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await dbQuery<Record<string, any>>(
    `SELECT d.*,
            st.department AS staff_team_label,
            st.password AS login_password,
            st.permissions AS login_permissions_json,
            (
              SELECT COUNT(*)
              FROM department_memberships dm
              INNER JOIN staff_employees se ON se.id = dm.employee_id
              WHERE dm.department_id = d.id
                AND dm.membership_status = 'active'
                AND se.is_active = 1
            ) AS active_employee_count
     FROM departments d
     LEFT JOIN staff_team st ON st.id = d.staff_team_id
     ${whereSql}
     ORDER BY d.is_active DESC, d.name COLLATE NOCASE ASC`,
    params
  );

  return rows.map(mapDepartmentRow);
}

export async function getDepartmentById(
  actor: HrActorContext,
  departmentId: number
): Promise<HrDepartment | null> {
  assertCanViewHrModule(actor);
  assertCanAccessDepartmentScope(actor, departmentId, 'عرض بيانات القسم');

  const row = await dbQueryOne<Record<string, any>>(
    `SELECT d.*,
            st.department AS staff_team_label,
            st.password AS login_password,
            st.permissions AS login_permissions_json,
            (
              SELECT COUNT(*)
              FROM department_memberships dm
              INNER JOIN staff_employees se ON se.id = dm.employee_id
              WHERE dm.department_id = d.id
                AND dm.membership_status = 'active'
                AND se.is_active = 1
            ) AS active_employee_count
     FROM departments d
     LEFT JOIN staff_team st ON st.id = d.staff_team_id
     WHERE d.id = ?`,
    [departmentId]
  );

  return row ? mapDepartmentRow(row) : null;
}

/**
 * Loads login gate entries at app startup (before user sign-in).
 * Lists all active HR departments (with their shared password & permissions)
 * plus any legacy active staff_team rows not yet linked to a department.
 */
export async function getStartupDepartmentGateEntries(): Promise<StartupDepartmentGateEntry[]> {
  const deptRows = await dbQuery<Record<string, any>>(
    `SELECT d.id AS department_id,
            d.name AS department_name,
            d.staff_team_id,
            st.member_name AS staff_member_name,
            st.phone AS staff_phone,
            st.password AS login_password,
            st.permissions AS login_permissions_json,
            (
              SELECT COUNT(*)
              FROM department_memberships dm
              INNER JOIN staff_employees se ON se.id = dm.employee_id
              WHERE dm.department_id = d.id
                AND dm.membership_status = 'active'
                AND se.is_active = 1
            ) AS active_employee_count
     FROM departments d
     LEFT JOIN staff_team st ON st.id = d.staff_team_id
     WHERE d.is_active = 1
     ORDER BY d.name COLLATE NOCASE ASC`
  );

  const entries: StartupDepartmentGateEntry[] = deptRows.map((row) => ({
    key: `dept:${row.department_id}`,
    kind: 'department',
    departmentId: Number(row.department_id),
    staffTeamId: row.staff_team_id !== null && row.staff_team_id !== undefined ? Number(row.staff_team_id) : null,
    departmentName: String(row.department_name),
    memberName: String(row.staff_member_name || row.department_name),
    phone: String(row.staff_phone || ''),
    password: String(row.login_password || '').trim(),
    permissions: parsePermissionsJson(row.login_permissions_json),
    activeEmployeeCount: Number(row.active_employee_count || 0),
  }));

  const legacyRows = await dbQuery<Record<string, any>>(
    `SELECT st.id, st.department, st.member_name, st.phone, st.password, st.permissions
     FROM staff_team st
     WHERE st.is_active = 1
       AND NOT EXISTS (
         SELECT 1 FROM departments d WHERE d.staff_team_id = st.id
       )
     ORDER BY st.department COLLATE NOCASE ASC, st.member_name COLLATE NOCASE ASC`
  );

  for (const row of legacyRows) {
    entries.push({
      key: `legacy:${row.id}`,
      kind: 'legacy_staff',
      departmentId: null,
      staffTeamId: Number(row.id),
      departmentName: String(row.department),
      memberName: String(row.member_name || row.department),
      phone: String(row.phone || ''),
      password: String(row.password || '').trim(),
      permissions: parsePermissionsJson(row.permissions),
      activeEmployeeCount: 0,
    });
  }

  return entries;
}

async function syncDepartmentStaffTeamInTx(
  tx: TransactionRunner,
  params: {
    existingStaffTeamId: number | null;
    previousDepartmentName: string | null;
    departmentName: string;
    isActive: boolean;
    loginPassword?: string | null;
    loginPermissions?: string[];
  }
): Promise<number> {
  const cleanPassProvided = params.loginPassword !== undefined;
  const normalizedPass =
    params.loginPassword !== undefined && params.loginPassword !== null && params.loginPassword.trim() !== ''
      ? await hashPassword(params.loginPassword)
      : null;
  const cleanPermsProvided = params.loginPermissions !== undefined;
  const normalizedPerms = parsePermissionsJson(params.loginPermissions ?? []);

  if (params.existingStaffTeamId) {
    const existingRow = await tx.queryOne<{
      id: number;
      member_name: string | null;
      password: string | null;
      permissions: string | null;
    }>(
      `SELECT id, member_name, password, permissions FROM staff_team WHERE id = ?`,
      [params.existingStaffTeamId]
    );

    if (existingRow) {
      const nextMemberName =
        !existingRow.member_name || existingRow.member_name === params.previousDepartmentName
          ? params.departmentName
          : existingRow.member_name;
      const nextPassword = cleanPassProvided ? normalizedPass : (existingRow.password ?? null);
      const nextPermsJson = cleanPermsProvided
        ? JSON.stringify(normalizedPerms)
        : (existingRow.permissions ?? '[]');

      await tx.run(
        `UPDATE staff_team
         SET department = ?, member_name = ?, password = ?, permissions = ?, is_active = ?
         WHERE id = ?`,
        [
          params.departmentName,
          nextMemberName,
          nextPassword,
          nextPermsJson,
          params.isActive ? 1 : 0,
          params.existingStaffTeamId,
        ]
      );
      return params.existingStaffTeamId;
    }
  }

  const res = await tx.run(
    `INSERT INTO staff_team (department, member_name, phone, password, permissions, notes, is_active, created_at)
     VALUES (?, ?, '', ?, ?, NULL, ?, ?)`,
    [
      params.departmentName,
      params.departmentName,
      cleanPassProvided ? normalizedPass : null,
      JSON.stringify(cleanPermsProvided ? normalizedPerms : []),
      params.isActive ? 1 : 0,
      formatLocalDateTime(),
    ]
  );
  return res.lastInsertRowId;
}

/**
 * Safely upgrades a legacy plaintext staff_team password to a salted PBKDF2 hash
 * only after re-verifying the plaintext matches the stored value.
 */
export async function upgradeLegacyStaffPassword(
  staffTeamId: number,
  plainPassword: string
): Promise<void> {
  if (!Number.isInteger(staffTeamId) || staffTeamId <= 0) return;
  const row = await dbQueryOne<{ id: number; password: string | null }>(
    `SELECT id, password FROM staff_team WHERE id = ?`,
    [staffTeamId]
  );
  if (!row || !hasConfiguredPassword(row.password) || isHashedPassword(row.password)) {
    return;
  }
  const result = await verifyPassword(plainPassword, row.password);
  if (!result.valid || !result.needsRehash) return;
  const hashed = await hashPassword(plainPassword);
  await dbTransaction(async (tx) => {
    await tx.run(`UPDATE staff_team SET password = ? WHERE id = ?`, [hashed, staffTeamId]);
  });
}

export async function createDepartment(
  actor: HrActorContext,
  input: {
    name: string;
    description?: string | null;
    staff_team_id?: number | null;
    login_password?: string | null;
    login_permissions?: string[];
    work_days: string[];
    start_time: string;
    end_time: string;
    grace_minutes: number;
    lateness_method?: HrLatenessMethod;
    default_monthly_salary?: number | null;
    deduction_policy?: HrDeductionPolicy;
  }
): Promise<HrDepartment> {
  assertCanManageDepartments(actor);

  const name = input.name.trim();
  if (!name) throw new Error('يرجى إدخال اسم القسم.');
  if (!isValidLocalTime(input.start_time) || !isValidLocalTime(input.end_time)) {
    throw new Error('صيغة وقت بداية أو نهاية الدوام غير صالحة (HH:MM).');
  }
  const grace = Math.round(Number(input.grace_minutes) || 0);
  if (grace < 0 || grace > 240) {
    throw new Error('فترة السماح يجب أن تكون بين 0 و240 دقيقة.');
  }
  if (!Array.isArray(input.work_days) || input.work_days.length === 0) {
    throw new Error('يرجى اختيار يوم عمل واحد على الأقل.');
  }
  const defaultSalary =
    input.default_monthly_salary !== null && input.default_monthly_salary !== undefined
      ? Number(input.default_monthly_salary)
      : null;
  if (defaultSalary !== null && (!Number.isFinite(defaultSalary) || defaultSalary < 0)) {
    throw new Error('الراتب الافتراضي يجب أن يكون رقمًا غير سالب.');
  }

  const now = formatLocalDateTime();
  const policyJson = JSON.stringify(input.deduction_policy ?? DEFAULT_DEDUCTION_POLICY);
  const workDaysJson = JSON.stringify(input.work_days);
  const enforcedLatenessMethod: HrLatenessMethod = 'from_start';

  const newId = await dbTransaction(async (tx) => {
    const linkedTeamId = await syncDepartmentStaffTeamInTx(tx, {
      existingStaffTeamId: input.staff_team_id ?? null,
      previousDepartmentName: null,
      departmentName: name,
      isActive: true,
      loginPassword: input.login_password ?? null,
      loginPermissions: input.login_permissions ?? [],
    });

    const res = await tx.run(
      `INSERT INTO departments (name, description, staff_team_id, work_days, start_time, end_time, grace_minutes, lateness_method, default_monthly_salary, deduction_policy_json, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        name,
        input.description?.trim() || null,
        linkedTeamId,
        workDaysJson,
        input.start_time,
        input.end_time,
        grace,
        enforcedLatenessMethod,
        defaultSalary,
        policyJson,
        now,
        now,
      ]
    );
    await writeHrAudit(tx, actor, {
      entityType: 'department',
      entityId: res.lastInsertRowId,
      departmentId: res.lastInsertRowId,
      actionType: 'create',
      newValues: {
        name,
        start_time: input.start_time,
        end_time: input.end_time,
        grace_minutes: grace,
        lateness_method: enforcedLatenessMethod,
        default_monthly_salary: defaultSalary,
        has_login_password: Boolean(input.login_password && input.login_password.trim()),
        login_permissions_count: parsePermissionsJson(input.login_permissions ?? []).length,
      },
    });
    return res.lastInsertRowId;
  });

  const created = await getDepartmentById(actor, newId);
  if (!created) throw new Error('تعذر قراءة القسم بعد الإنشاء.');
  return created;
}

export async function updateDepartment(
  actor: HrActorContext,
  departmentId: number,
  input: {
    name?: string;
    description?: string | null;
    staff_team_id?: number | null;
    login_password?: string | null;
    login_permissions?: string[];
    work_days?: string[];
    start_time?: string;
    end_time?: string;
    grace_minutes?: number;
    lateness_method?: HrLatenessMethod;
    default_monthly_salary?: number | null;
    deduction_policy?: HrDeductionPolicy;
    is_active?: boolean;
    reason?: string;
  }
): Promise<HrDepartment> {
  assertCanManageDepartments(actor);
  assertCanAccessDepartmentScope(actor, departmentId, 'تعديل القسم');

  const existing = await getDepartmentById(actor, departmentId);
  if (!existing) throw new Error('القسم غير موجود.');

  const name = input.name !== undefined ? input.name.trim() : existing.name;
  if (!name) throw new Error('يرجى إدخال اسم القسم.');
  const startTime = input.start_time ?? existing.start_time;
  const endTime = input.end_time ?? existing.end_time;
  if (!isValidLocalTime(startTime) || !isValidLocalTime(endTime)) {
    throw new Error('صيغة وقت بداية أو نهاية الدوام غير صالحة (HH:MM).');
  }
  const grace = input.grace_minutes !== undefined ? Math.round(Number(input.grace_minutes)) : existing.grace_minutes;
  if (grace < 0 || grace > 240) {
    throw new Error('فترة السماح يجب أن تكون بين 0 و240 دقيقة.');
  }
  const workDays = input.work_days ?? existing.work_days;
  if (!Array.isArray(workDays) || workDays.length === 0) {
    throw new Error('يرجى اختيار يوم عمل واحد على الأقل.');
  }
  const defaultSalary =
    input.default_monthly_salary !== undefined ? input.default_monthly_salary : existing.default_monthly_salary;
  if (defaultSalary !== null && (!Number.isFinite(defaultSalary) || defaultSalary < 0)) {
    throw new Error('الراتب الافتراضي يجب أن يكون رقمًا غير سالب.');
  }
  const latenessMethod: HrLatenessMethod = 'from_start';
  const policy = input.deduction_policy ?? existing.deduction_policy;
  const isActive = input.is_active !== undefined ? input.is_active : existing.is_active;
  const baseStaffTeamId = input.staff_team_id !== undefined ? input.staff_team_id : existing.staff_team_id;
  const description = input.description !== undefined ? input.description?.trim() || null : existing.description;

  await dbTransaction(async (tx) => {
    const syncedStaffTeamId = await syncDepartmentStaffTeamInTx(tx, {
      existingStaffTeamId: baseStaffTeamId,
      previousDepartmentName: existing.name,
      departmentName: name,
      isActive,
      loginPassword: input.login_password,
      loginPermissions: input.login_permissions,
    });

    await tx.run(
      `UPDATE departments
       SET name = ?, description = ?, staff_team_id = ?, work_days = ?, start_time = ?, end_time = ?,
           grace_minutes = ?, lateness_method = ?, default_monthly_salary = ?, deduction_policy_json = ?,
           is_active = ?, updated_at = ?
       WHERE id = ?`,
      [
        name,
        description,
        syncedStaffTeamId,
        JSON.stringify(workDays),
        startTime,
        endTime,
        grace,
        latenessMethod,
        defaultSalary,
        JSON.stringify(policy),
        isActive ? 1 : 0,
        formatLocalDateTime(),
        departmentId,
      ]
    );
    await writeHrAudit(tx, actor, {
      entityType: input.deduction_policy ? 'settings' : 'department',
      entityId: departmentId,
      departmentId,
      actionType: input.is_active !== undefined && input.is_active !== existing.is_active ? (isActive ? 'activate' : 'deactivate') : 'update',
      oldValues: {
        name: existing.name,
        work_days: existing.work_days,
        start_time: existing.start_time,
        end_time: existing.end_time,
        grace_minutes: existing.grace_minutes,
        lateness_method: existing.lateness_method,
        default_monthly_salary: existing.default_monthly_salary,
        is_active: existing.is_active,
        deduction_policy: existing.deduction_policy,
        has_login_password: Boolean(existing.has_login_password),
        login_permissions_count: existing.login_permissions?.length ?? 0,
      },
      newValues: {
        name,
        work_days: workDays,
        start_time: startTime,
        end_time: endTime,
        grace_minutes: grace,
        lateness_method: latenessMethod,
        default_monthly_salary: defaultSalary,
        is_active: isActive,
        deduction_policy: policy,
        has_login_password:
          input.login_password !== undefined
            ? Boolean(input.login_password && input.login_password.trim())
            : Boolean(existing.has_login_password),
        login_permissions_count:
          input.login_permissions !== undefined
            ? parsePermissionsJson(input.login_permissions).length
            : (existing.login_permissions?.length ?? 0),
      },
      reason: input.reason ?? null,
    });
  });

  const updated = await getDepartmentById(actor, departmentId);
  if (!updated) throw new Error('تعذر قراءة القسم بعد التعديل.');
  return updated;
}

export async function getHrAuditLogs(
  actor: HrActorContext,
  options?: { departmentId?: number; entityType?: HrAuditLog['entity_type']; limit?: number }
): Promise<HrAuditLog[]> {
  assertCanViewHrModule(actor);
  if (options?.departmentId) {
    assertCanAccessDepartmentScope(actor, options.departmentId, 'عرض سجل التعديلات');
  }
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (options?.departmentId) {
    conditions.push('department_id = ?');
    params.push(options.departmentId);
  }
  if (options?.entityType) {
    conditions.push('entity_type = ?');
    params.push(options.entityType);
  }
  if (!isHrAdmin(actor) && Array.isArray(actor.allowedDepartmentIds) && actor.allowedDepartmentIds.length > 0) {
    const placeholders = actor.allowedDepartmentIds.map(() => '?').join(',');
    conditions.push(`(department_id IN (${placeholders}) OR department_id IS NULL)`);
    params.push(...actor.allowedDepartmentIds);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, options?.limit ?? 80));
  const rows = await dbQuery<HrAuditLog>(
    `SELECT * FROM hr_audit_logs ${whereSql} ORDER BY id DESC LIMIT ?`,
    [...params, limit]
  );
  return rows;
}

// ---------------------------------------------------------------------------
// Employees & Memberships
// ---------------------------------------------------------------------------

export async function getEmployees(
  actor: HrActorContext,
  filters?: { departmentId?: number | null; status?: 'all' | 'active' | 'inactive'; search?: string }
): Promise<HrEmployee[]> {
  assertCanViewHrModule(actor);
  const canSeeSalary =
    hasHrSubPermission(actor, 'hr_view_payroll') ||
    hasHrSubPermission(actor, 'hr_edit_payroll') ||
    hasHrSubPermission(actor, 'hr_approve_payroll') ||
    hasHrSubPermission(actor, 'hr_mark_payroll_paid');

  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (filters?.status === 'active') {
    conditions.push('se.is_active = 1');
  } else if (filters?.status === 'inactive') {
    conditions.push('se.is_active = 0');
  }

  if (filters?.departmentId) {
    assertCanAccessDepartmentScope(actor, filters.departmentId, 'عرض موظفي القسم');
    conditions.push('dm.department_id = ?');
    params.push(filters.departmentId);
  } else if (!isHrAdmin(actor) && Array.isArray(actor.allowedDepartmentIds) && actor.allowedDepartmentIds.length > 0) {
    const placeholders = actor.allowedDepartmentIds.map(() => '?').join(',');
    conditions.push(`dm.department_id IN (${placeholders})`);
    params.push(...actor.allowedDepartmentIds);
  }

  if (filters?.search && filters.search.trim().length > 0) {
    const q = `%${filters.search.trim()}%`;
    conditions.push('(se.full_name LIKE ? OR COALESCE(se.phone, \'\') LIKE ? OR COALESCE(se.role_title, \'\') LIKE ?)');
    params.push(q, q, q);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const today = formatLocalDate();

  const rows = await dbQuery<Record<string, any>>(
    `SELECT se.*,
            dm.id AS active_membership_id,
            dm.department_id AS active_department_id,
            dm.joined_at AS joined_at,
            d.name AS active_department_name,
            (
              SELECT sh.monthly_salary FROM employee_salary_history sh
              WHERE sh.employee_id = se.id
                AND sh.department_id = dm.department_id
                AND sh.effective_from <= ?
                AND (sh.effective_to IS NULL OR sh.effective_to >= ?)
              ORDER BY sh.effective_from DESC, sh.id DESC
              LIMIT 1
            ) AS current_salary,
            (
              SELECT sh.salary_source FROM employee_salary_history sh
              WHERE sh.employee_id = se.id
                AND sh.department_id = dm.department_id
                AND sh.effective_from <= ?
                AND (sh.effective_to IS NULL OR sh.effective_to >= ?)
              ORDER BY sh.effective_from DESC, sh.id DESC
              LIMIT 1
            ) AS current_salary_source
     FROM staff_employees se
     LEFT JOIN department_memberships dm ON dm.employee_id = se.id AND dm.membership_status = 'active'
     LEFT JOIN departments d ON d.id = dm.department_id
     ${whereSql}
     ORDER BY se.is_active DESC, se.full_name ASC`,
    [today, today, today, today, ...params]
  );

  return rows.map((r) => ({
    id: Number(r.id),
    full_name: String(r.full_name),
    phone: r.phone ?? null,
    role_title: r.role_title ?? null,
    notes: r.notes ?? null,
    staff_team_id: r.staff_team_id !== null && r.staff_team_id !== undefined ? Number(r.staff_team_id) : null,
    is_active: Number(r.is_active) === 1,
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
    active_membership_id: r.active_membership_id ? Number(r.active_membership_id) : null,
    active_department_id: r.active_department_id ? Number(r.active_department_id) : null,
    active_department_name: r.active_department_name ?? null,
    joined_at: r.joined_at ?? null,
    current_salary:
      canSeeSalary && r.current_salary !== null && r.current_salary !== undefined
        ? Number(r.current_salary)
        : null,
    current_salary_source: canSeeSalary ? (r.current_salary_source ?? null) : null,
  }));
}

export async function createEmployee(
  actor: HrActorContext,
  input: {
    full_name: string;
    phone?: string | null;
    role_title?: string | null;
    department_id: number;
    joined_at: string;
    monthly_salary?: number | null;
    salary_source?: 'department_default' | 'custom';
    notes?: string | null;
    staff_team_id?: number | null;
  }
): Promise<number> {
  assertCanManageEmployees(actor);
  assertCanAccessDepartmentScope(actor, input.department_id, 'إضافة موظف للقسم');

  const fullName = input.full_name.trim();
  if (!fullName) throw new Error('يرجى إدخال اسم الموظف الكامل.');
  if (!isValidLocalDate(input.joined_at)) throw new Error('تاريخ الانضمام غير صالح.');

  const dept = await getDepartmentById(actor, input.department_id);
  if (!dept) throw new Error('القسم المحدد غير موجود.');

  const initialSalary =
    input.monthly_salary !== null && input.monthly_salary !== undefined
      ? Number(input.monthly_salary)
      : dept.default_monthly_salary;

  if (initialSalary !== null && (!Number.isFinite(initialSalary) || initialSalary < 0)) {
    throw new Error('الراتب الشهري يجب أن يكون رقمًا غير سالب.');
  }
  const salarySource: 'department_default' | 'custom' =
    input.salary_source ??
    (dept.default_monthly_salary !== null && initialSalary === dept.default_monthly_salary
      ? 'department_default'
      : 'custom');

  const now = formatLocalDateTime();
  return dbTransaction(async (tx) => {
    const empRes = await tx.run(
      `INSERT INTO staff_employees (full_name, phone, role_title, notes, staff_team_id, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        fullName,
        input.phone?.trim() || null,
        input.role_title?.trim() || null,
        input.notes?.trim() || null,
        input.staff_team_id ?? null,
        now,
        now,
      ]
    );
    const employeeId = empRes.lastInsertRowId;

    await tx.run(
      `INSERT INTO department_memberships (employee_id, department_id, joined_at, membership_status, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?)`,
      [employeeId, input.department_id, input.joined_at, now, now]
    );

    if (initialSalary !== null) {
      await tx.run(
        `INSERT INTO employee_salary_history (employee_id, department_id, monthly_salary, salary_source, effective_from, effective_to, change_reason, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'الراتب الابتدائي عند التعيين', ?, ?)`,
        [employeeId, input.department_id, initialSalary, salarySource, input.joined_at, actor.actorId, now]
      );
    }

    await writeHrAudit(tx, actor, {
      entityType: 'employee',
      entityId: employeeId,
      departmentId: input.department_id,
      actionType: 'create',
      newValues: { full_name: fullName, role_title: input.role_title ?? null, department_id: input.department_id, joined_at: input.joined_at, monthly_salary: initialSalary },
    });

    return employeeId;
  });
}

export async function updateEmployee(
  actor: HrActorContext,
  employeeId: number,
  input: {
    full_name: string;
    phone?: string | null;
    role_title?: string | null;
    notes?: string | null;
    staff_team_id?: number | null;
  }
): Promise<void> {
  assertCanManageEmployees(actor);
  const fullName = input.full_name.trim();
  if (!fullName) throw new Error('يرجى إدخال اسم الموظف الكامل.');

  const existing = await dbQueryOne<Record<string, any>>(
    `SELECT se.*, dm.department_id FROM staff_employees se
     LEFT JOIN department_memberships dm ON dm.employee_id = se.id AND dm.membership_status = 'active'
     WHERE se.id = ?`,
    [employeeId]
  );
  if (!existing) throw new Error('الموظف غير موجود.');
  if (existing.department_id) {
    assertCanAccessDepartmentScope(actor, Number(existing.department_id), 'تعديل بيانات الموظف');
  }

  await dbTransaction(async (tx) => {
    await tx.run(
      `UPDATE staff_employees
       SET full_name = ?, phone = ?, role_title = ?, notes = ?, staff_team_id = ?, updated_at = ?
       WHERE id = ?`,
      [
        fullName,
        input.phone?.trim() || null,
        input.role_title?.trim() || null,
        input.notes?.trim() || null,
        input.staff_team_id ?? null,
        formatLocalDateTime(),
        employeeId,
      ]
    );
    await writeHrAudit(tx, actor, {
      entityType: 'employee',
      entityId: employeeId,
      departmentId: existing.department_id ? Number(existing.department_id) : null,
      actionType: 'update',
      oldValues: { full_name: existing.full_name, phone: existing.phone, role_title: existing.role_title },
      newValues: { full_name: fullName, phone: input.phone ?? null, role_title: input.role_title ?? null },
    });
  });
}

export async function transferEmployeeToDepartment(
  actor: HrActorContext,
  input: {
    employee_id: number;
    to_department_id: number;
    transfer_date: string;
    new_monthly_salary?: number | null;
    salary_source?: 'department_default' | 'custom';
    reason?: string;
  }
): Promise<void> {
  assertCanManageEmployees(actor);
  assertCanAccessDepartmentScope(actor, input.to_department_id, 'نقل الموظف إلى القسم');

  if (!isValidLocalDate(input.transfer_date)) throw new Error('تاريخ النقل غير صالح.');

  const currentMembership = await dbQueryOne<HrMembership>(
    `SELECT * FROM department_memberships WHERE employee_id = ? AND membership_status = 'active' LIMIT 1`,
    [input.employee_id]
  );
  if (currentMembership) {
    assertCanAccessDepartmentScope(actor, currentMembership.department_id, 'نقل الموظف من القسم');
    if (currentMembership.department_id === input.to_department_id) {
      throw new Error('الموظف مسجل بالفعل في هذا القسم.');
    }
    if (input.transfer_date < currentMembership.joined_at) {
      throw new Error('تاريخ النقل لا يمكن أن يكون قبل تاريخ الانضمام الحالي.');
    }
  }

  const targetDept = await getDepartmentById(actor, input.to_department_id);
  if (!targetDept) throw new Error('القسم الهدف غير موجود.');

  const now = formatLocalDateTime();
  await dbTransaction(async (tx) => {
    if (currentMembership) {
      const endDate =
        input.transfer_date > currentMembership.joined_at
          ? addDaysToLocalDate(input.transfer_date, -1)
          : currentMembership.joined_at;
      await tx.run(
        `UPDATE department_memberships SET membership_status = 'transferred', ended_at = ?, updated_at = ? WHERE id = ?`,
        [endDate, now, currentMembership.id]
      );
      // Close open salary history in old department without modifying past values
      const openSalary = await tx.queryOne<HrSalaryHistoryRow>(
        `SELECT * FROM employee_salary_history WHERE employee_id = ? AND department_id = ? AND effective_to IS NULL ORDER BY effective_from DESC LIMIT 1`,
        [input.employee_id, currentMembership.department_id]
      );
      if (openSalary) {
        const closeTo = endDate >= openSalary.effective_from ? endDate : openSalary.effective_from;
        await tx.run(`UPDATE employee_salary_history SET effective_to = ? WHERE id = ?`, [closeTo, openSalary.id]);
      }
    }

    await tx.run(
      `INSERT INTO department_memberships (employee_id, department_id, joined_at, membership_status, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?)`,
      [input.employee_id, input.to_department_id, input.transfer_date, now, now]
    );

    const newSalary =
      input.new_monthly_salary !== null && input.new_monthly_salary !== undefined
        ? Number(input.new_monthly_salary)
        : targetDept.default_monthly_salary;

    if (newSalary !== null && Number.isFinite(newSalary) && newSalary >= 0) {
      await tx.run(
        `INSERT INTO employee_salary_history (employee_id, department_id, monthly_salary, salary_source, effective_from, effective_to, change_reason, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          input.employee_id,
          input.to_department_id,
          newSalary,
          input.salary_source ?? 'department_default',
          input.transfer_date,
          input.reason?.trim() || 'نقل إلى قسم جديد',
          actor.actorId,
          now,
        ]
      );
    }

    await writeHrAudit(tx, actor, {
      entityType: 'membership',
      entityId: input.employee_id,
      departmentId: input.to_department_id,
      actionType: 'transfer',
      oldValues: currentMembership ? { from_department_id: currentMembership.department_id } : null,
      newValues: { to_department_id: input.to_department_id, transfer_date: input.transfer_date, new_monthly_salary: newSalary },
      reason: input.reason ?? null,
    });
  });
}

export async function setEmployeeActiveStatus(
  actor: HrActorContext,
  employeeId: number,
  isActive: boolean,
  effectiveDate: string = formatLocalDate(),
  reason?: string,
  options?: {
    departmentId?: number | null;
    monthlySalary?: number | null;
  }
): Promise<void> {
  assertCanManageEmployees(actor);
  if (!isValidLocalDate(effectiveDate)) throw new Error('التاريخ غير صالح.');

  const emp = await dbQueryOne<HrEmployee>(`SELECT * FROM staff_employees WHERE id = ?`, [employeeId]);
  if (!emp) throw new Error('الموظف غير موجود.');

  const now = formatLocalDateTime();
  await dbTransaction(async (tx) => {
    const activeMem = await tx.queryOne<HrMembership>(
      `SELECT * FROM department_memberships WHERE employee_id = ? AND membership_status = 'active' LIMIT 1`,
      [employeeId]
    );

    if (!isActive) {
      if (activeMem) {
        assertCanAccessDepartmentScope(actor, activeMem.department_id, 'إيقاف الموظف');
      }
      await tx.run(`UPDATE staff_employees SET is_active = 0, updated_at = ? WHERE id = ?`, [
        now,
        employeeId,
      ]);

      if (activeMem) {
        const endDate = effectiveDate >= activeMem.joined_at ? effectiveDate : activeMem.joined_at;
        await tx.run(
          `UPDATE department_memberships SET membership_status = 'inactive', ended_at = ?, updated_at = ? WHERE id = ?`,
          [endDate, now, activeMem.id]
        );
      }

      await writeHrAudit(tx, actor, {
        entityType: 'employee',
        entityId: employeeId,
        departmentId: activeMem?.department_id ?? null,
        actionType: 'deactivate',
        oldValues: { is_active: Boolean(emp.is_active), membership_id: activeMem?.id ?? null },
        newValues: { is_active: false, effective_date: effectiveDate },
        reason: reason ?? null,
      });
      return;
    }

    // Reactivation path: never allow an employee to become active without a valid active department membership.
    let targetDepartmentId: number;
    let newMembershipId: number | null = null;
    let insertedSalary: number | null = null;

    if (activeMem) {
      targetDepartmentId = Number(activeMem.department_id);
      assertCanAccessDepartmentScope(actor, targetDepartmentId, 'إعادة تفعيل الموظف');
    } else {
      const requestedDeptId = options?.departmentId !== undefined && options?.departmentId !== null
        ? Number(options.departmentId)
        : NaN;
      if (!Number.isInteger(requestedDeptId) || requestedDeptId <= 0) {
        throw new Error('لإعادة تفعيل الموظف يجب تحديد القسم المطلوب أولًا.');
      }

      assertCanAccessDepartmentScope(actor, requestedDeptId, 'إعادة تفعيل الموظف');
      const targetDept = await tx.queryOne<{
        id: number;
        name: string;
        default_monthly_salary: number | null;
        is_active: number;
      }>(
        `SELECT id, name, default_monthly_salary, is_active FROM departments WHERE id = ?`,
        [requestedDeptId]
      );
      if (!targetDept) {
        throw new Error('القسم المحدد غير موجود.');
      }
      if (Number(targetDept.is_active) !== 1) {
        throw new Error('لا يمكن إعادة تفعيل الموظف داخل قسم معطل. يرجى اختيار قسم نشط.');
      }

      targetDepartmentId = Number(targetDept.id);

      // Preserve all historical membership rows and insert a brand-new active membership.
      const memRes = await tx.run(
        `INSERT INTO department_memberships (employee_id, department_id, joined_at, ended_at, membership_status, created_at, updated_at)
         VALUES (?, ?, ?, NULL, 'active', ?, ?)`,
        [employeeId, targetDepartmentId, effectiveDate, now, now]
      );
      newMembershipId = memRes.lastInsertRowId;

      const explicitSalary =
        options?.monthlySalary !== undefined && options?.monthlySalary !== null
          ? Number(options.monthlySalary)
          : null;
      if (explicitSalary !== null && (!Number.isFinite(explicitSalary) || explicitSalary < 0)) {
        throw new Error('الراتب الشهري يجب أن يكون رقمًا غير سالب.');
      }

      const openSalaryRow = await tx.queryOne<{ id: number; effective_from: string; monthly_salary: number }>(
        `SELECT id, effective_from, monthly_salary
         FROM employee_salary_history
         WHERE employee_id = ? AND department_id = ? AND effective_to IS NULL
         ORDER BY effective_from DESC LIMIT 1`,
        [employeeId, targetDepartmentId]
      );

      if (explicitSalary !== null) {
        if (openSalaryRow && effectiveDate > openSalaryRow.effective_from) {
          const closeDate = addDaysToLocalDate(effectiveDate, -1);
          await tx.run(`UPDATE employee_salary_history SET effective_to = ? WHERE id = ?`, [
            closeDate,
            openSalaryRow.id,
          ]);
        }

        const overlappingSalary = await tx.queryOne<{ id: number; monthly_salary: number }>(
          `SELECT id, monthly_salary
           FROM employee_salary_history
           WHERE employee_id = ? AND department_id = ?
             AND ? <= COALESCE(effective_to, '9999-12-31')
           LIMIT 1`,
          [employeeId, targetDepartmentId, effectiveDate]
        );

        if (overlappingSalary) {
          if (Number(overlappingSalary.monthly_salary) !== explicitSalary) {
            throw new Error(
              'يوجد سجل راتب متداخل في هذا القسم بنفس التاريخ أو بعده. اختر تاريخ تفعيل أحدث أو اترك حقل الراتب فارغًا للإبقاء على الراتب الحالي.'
            );
          }
        } else {
          await tx.run(
            `INSERT INTO employee_salary_history (employee_id, department_id, monthly_salary, salary_source, effective_from, effective_to, change_reason, created_by, created_at)
             VALUES (?, ?, ?, 'custom', ?, NULL, ?, ?, ?)`,
            [
              employeeId,
              targetDepartmentId,
              explicitSalary,
              effectiveDate,
              reason?.trim() || 'إعادة تفعيل موظف',
              actor.actorId,
              now,
            ]
          );
          insertedSalary = explicitSalary;
        }
      } else if (targetDept.default_monthly_salary !== null && targetDept.default_monthly_salary !== undefined) {
        const overlappingSalary = await tx.queryOne<{ id: number }>(
          `SELECT id
           FROM employee_salary_history
           WHERE employee_id = ? AND department_id = ?
             AND ? <= COALESCE(effective_to, '9999-12-31')
           LIMIT 1`,
          [employeeId, targetDepartmentId, effectiveDate]
        );
        if (!overlappingSalary) {
          const defaultSalaryVal = Number(targetDept.default_monthly_salary);
          await tx.run(
            `INSERT INTO employee_salary_history (employee_id, department_id, monthly_salary, salary_source, effective_from, effective_to, change_reason, created_by, created_at)
             VALUES (?, ?, ?, 'department_default', ?, NULL, ?, ?, ?)`,
            [
              employeeId,
              targetDepartmentId,
              defaultSalaryVal,
              effectiveDate,
              reason?.trim() || 'إعادة تفعيل موظف (الراتب الافتراضي للقسم)',
              actor.actorId,
              now,
            ]
          );
          insertedSalary = defaultSalaryVal;
        }
      }
    }

    await tx.run(`UPDATE staff_employees SET is_active = 1, updated_at = ? WHERE id = ?`, [
      now,
      employeeId,
    ]);

    await writeHrAudit(tx, actor, {
      entityType: 'employee',
      entityId: employeeId,
      departmentId: targetDepartmentId,
      actionType: 'activate',
      oldValues: { is_active: Boolean(emp.is_active), membership_id: activeMem?.id ?? null },
      newValues: {
        is_active: true,
        effective_date: effectiveDate,
        department_id: targetDepartmentId,
        membership_id: newMembershipId ?? activeMem?.id ?? null,
        monthly_salary: insertedSalary,
      },
      reason: reason ?? null,
    });
  });
}

export async function getEmployeeProfile(
  actor: HrActorContext,
  employeeId: number
): Promise<HrEmployeeProfile> {
  assertCanViewHrModule(actor);
  const canSeeSalary =
    hasHrSubPermission(actor, 'hr_view_payroll') ||
    hasHrSubPermission(actor, 'hr_edit_payroll') ||
    hasHrSubPermission(actor, 'hr_approve_payroll') ||
    hasHrSubPermission(actor, 'hr_mark_payroll_paid');

  const empRow = await dbQueryOne<Record<string, any>>(
    `SELECT se.*,
            dm.id AS active_membership_id,
            dm.department_id AS active_department_id,
            dm.joined_at AS joined_at,
            d.name AS active_department_name
     FROM staff_employees se
     LEFT JOIN department_memberships dm ON dm.employee_id = se.id AND dm.membership_status = 'active'
     LEFT JOIN departments d ON d.id = dm.department_id
     WHERE se.id = ?`,
    [employeeId]
  );
  if (!empRow) throw new Error('الموظف غير موجود.');
  if (empRow.active_department_id) {
    assertCanAccessDepartmentScope(actor, Number(empRow.active_department_id), 'عرض ملف الموظف');
  }

  const memberships = await dbQuery<HrMembership>(
    `SELECT dm.*, d.name AS department_name
     FROM department_memberships dm
     INNER JOIN departments d ON d.id = dm.department_id
     WHERE dm.employee_id = ?
     ORDER BY dm.joined_at DESC, dm.id DESC`,
    [employeeId]
  );

  const salaryHistory = canSeeSalary
    ? await dbQuery<HrSalaryHistoryRow>(
        `SELECT sh.*, d.name AS department_name
         FROM employee_salary_history sh
         INNER JOIN departments d ON d.id = sh.department_id
         WHERE sh.employee_id = ?
         ORDER BY sh.effective_from DESC, sh.id DESC`,
        [employeeId]
      )
    : [];

  const activeDepartment = empRow.active_department_id
    ? await getDepartmentById(actor, Number(empRow.active_department_id))
    : null;

  const leaves = await dbQuery<HrLeaveRecord>(
    `SELECT l.*, d.name AS department_name
     FROM hr_leave_records l
     INNER JOIN departments d ON d.id = l.department_id
     WHERE l.employee_id = ?
     ORDER BY l.start_date DESC, l.id DESC`,
    [employeeId]
  );

  const today = formatLocalDate();
  const currentSalaryRow = canSeeSalary
    ? salaryHistory.find(
        (s) =>
          s.department_id === Number(empRow.active_department_id) &&
          s.effective_from <= today &&
          (!s.effective_to || s.effective_to >= today)
      )
    : undefined;

  return {
    employee: {
      id: Number(empRow.id),
      full_name: String(empRow.full_name),
      phone: empRow.phone ?? null,
      role_title: empRow.role_title ?? null,
      notes: empRow.notes ?? null,
      staff_team_id: empRow.staff_team_id ? Number(empRow.staff_team_id) : null,
      is_active: Number(empRow.is_active) === 1,
      created_at: String(empRow.created_at || ''),
      updated_at: String(empRow.updated_at || ''),
      active_membership_id: empRow.active_membership_id ? Number(empRow.active_membership_id) : null,
      active_department_id: empRow.active_department_id ? Number(empRow.active_department_id) : null,
      active_department_name: empRow.active_department_name ?? null,
      joined_at: empRow.joined_at ?? null,
      current_salary: currentSalaryRow ? Number(currentSalaryRow.monthly_salary) : null,
      current_salary_source: currentSalaryRow ? currentSalaryRow.salary_source : null,
    },
    memberships,
    salary_history: salaryHistory,
    active_department: activeDepartment,
    leaves,
  };
}

// ---------------------------------------------------------------------------
// Salary History
// ---------------------------------------------------------------------------

export async function getEffectiveSalaryForMonth(
  employeeId: number,
  departmentId: number,
  payrollMonth: string
): Promise<HrSalaryHistoryRow | null> {
  const dates = getMonthDateList(payrollMonth);
  if (dates.length === 0) return null;
  const monthStart = dates[0];
  const monthEnd = dates[dates.length - 1];
  return dbQueryOne<HrSalaryHistoryRow>(
    `SELECT * FROM employee_salary_history
     WHERE employee_id = ?
       AND department_id = ?
       AND effective_from <= ?
       AND (effective_to IS NULL OR effective_to >= ?)
     ORDER BY effective_from DESC, id DESC
     LIMIT 1`,
    [employeeId, departmentId, monthEnd, monthStart]
  );
}

export async function addEmployeeSalaryChange(
  actor: HrActorContext,
  input: {
    employee_id: number;
    department_id: number;
    monthly_salary: number;
    salary_source?: 'department_default' | 'custom';
    effective_from: string;
    change_reason: string;
  }
): Promise<void> {
  assertCanMutateEmployeeSalary(actor, input.employee_id);
  assertCanAccessDepartmentScope(actor, input.department_id, 'تعديل راتب الموظف');

  const amount = Number(input.monthly_salary);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('الراتب الشهري يجب أن يكون رقمًا غير سالب.');
  }
  if (!isValidLocalDate(input.effective_from)) {
    throw new Error('تاريخ بدء السريان غير صالح.');
  }
  const reason = input.change_reason.trim();
  if (!reason) {
    throw new Error('يرجى كتابة سبب تغيير الراتب.');
  }

  await dbTransaction(async (tx) => {
    const existingRows = await tx.query<HrSalaryHistoryRow>(
      `SELECT * FROM employee_salary_history
       WHERE employee_id = ? AND department_id = ?
       ORDER BY effective_from ASC, id ASC`,
      [input.employee_id, input.department_id]
    );

    // Prevent overwriting an already started period with an earlier/equal start date
    const sameOrLater = existingRows.find((r) => r.effective_from >= input.effective_from);
    if (sameOrLater) {
      throw new Error(
        `يوجد سجل راتب مسجل بدءًا من (${sameOrLater.effective_from}). لا يمكن تعديل الفترات السابقة بصمت؛ اختر تاريخًا أحدث.`
      );
    }

    const openRow = existingRows.find((r) => !r.effective_to && r.effective_from < input.effective_from);
    if (openRow) {
      const closeDate = addDaysToLocalDate(input.effective_from, -1);
      await tx.run(`UPDATE employee_salary_history SET effective_to = ? WHERE id = ?`, [closeDate, openRow.id]);
    }

    const res = await tx.run(
      `INSERT INTO employee_salary_history (employee_id, department_id, monthly_salary, salary_source, effective_from, effective_to, change_reason, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      [
        input.employee_id,
        input.department_id,
        amount,
        input.salary_source ?? 'custom',
        input.effective_from,
        reason,
        actor.actorId,
        formatLocalDateTime(),
      ]
    );

    await writeHrAudit(tx, actor, {
      entityType: 'salary',
      entityId: res.lastInsertRowId,
      departmentId: input.department_id,
      actionType: 'salary_change',
      oldValues: openRow ? { monthly_salary: openRow.monthly_salary, effective_from: openRow.effective_from } : null,
      newValues: { employee_id: input.employee_id, monthly_salary: amount, effective_from: input.effective_from },
      reason,
    });
  });
}

// ---------------------------------------------------------------------------
// Holidays & Leaves
// ---------------------------------------------------------------------------

export async function getHolidays(
  actor: HrActorContext,
  options?: { departmentId?: number; month?: string }
): Promise<HrHoliday[]> {
  assertCanViewHrModule(actor);
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (options?.departmentId) {
    conditions.push(`(h.scope = 'all' OR h.department_id = ?)`);
    params.push(options.departmentId);
  }
  if (options?.month && isValidPayrollMonth(options.month)) {
    const dates = getMonthDateList(options.month);
    conditions.push(`(h.start_date <= ? AND h.end_date >= ?)`);
    params.push(dates[dates.length - 1], dates[0]);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await dbQuery<Record<string, any>>(
    `SELECT h.*, d.name AS department_name
     FROM hr_holidays h
     LEFT JOIN departments d ON d.id = h.department_id
     ${whereSql}
     ORDER BY h.start_date DESC, h.id DESC`,
    params
  );

  return rows.map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    start_date: String(r.start_date),
    end_date: String(r.end_date),
    scope: r.scope as HrHolidayScope,
    department_id: r.department_id ? Number(r.department_id) : null,
    department_name: r.department_name ?? null,
    notes: r.notes ?? null,
    created_by: r.created_by ?? null,
    created_at: String(r.created_at || ''),
  }));
}

export async function createHoliday(
  actor: HrActorContext,
  input: {
    title: string;
    start_date: string;
    end_date: string;
    scope: HrHolidayScope;
    department_id?: number | null;
    notes?: string | null;
  }
): Promise<HrHoliday> {
  assertCanManageHolidays(actor);
  const title = input.title.trim();
  if (!title) throw new Error('يرجى إدخال اسم العطلة.');
  if (!isValidLocalDate(input.start_date) || !isValidLocalDate(input.end_date) || input.end_date < input.start_date) {
    throw new Error('نطاق تاريخ العطلة غير صالح.');
  }
  const deptId = input.scope === 'department' ? input.department_id ?? null : null;
  if (input.scope === 'department' && !deptId) {
    throw new Error('يرجى اختيار القسم الخاص بهذه العطلة.');
  }
  if (deptId) {
    assertCanAccessDepartmentScope(actor, deptId, 'إضافة عطلة للقسم');
  }

  const newId = await dbTransaction(async (tx) => {
    const res = await tx.run(
      `INSERT INTO hr_holidays (title, start_date, end_date, scope, department_id, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [title, input.start_date, input.end_date, input.scope, deptId, input.notes?.trim() || null, actor.actorId, formatLocalDateTime()]
    );
    await writeHrAudit(tx, actor, {
      entityType: 'holiday',
      entityId: res.lastInsertRowId,
      departmentId: deptId,
      actionType: 'create',
      newValues: { title, start_date: input.start_date, end_date: input.end_date, scope: input.scope, department_id: deptId },
    });
    return res.lastInsertRowId;
  });

  const rows = await getHolidays(actor);
  return rows.find((h) => h.id === newId)!;
}

export async function deleteHoliday(actor: HrActorContext, holidayId: number): Promise<void> {
  assertCanManageHolidays(actor);
  const existing = await dbQueryOne<HrHoliday>(`SELECT * FROM hr_holidays WHERE id = ?`, [holidayId]);
  if (!existing) throw new Error('العطلة غير موجودة.');
  if (existing.department_id) {
    assertCanAccessDepartmentScope(actor, existing.department_id, 'حذف عطلة القسم');
  }
  await dbTransaction(async (tx) => {
    await tx.run(`DELETE FROM hr_holidays WHERE id = ?`, [holidayId]);
    await writeHrAudit(tx, actor, {
      entityType: 'holiday',
      entityId: holidayId,
      departmentId: existing.department_id,
      actionType: 'delete',
      oldValues: existing,
      newValues: { deleted: true },
    });
  });
}

export async function getLeaveRecords(
  actor: HrActorContext,
  filters?: { departmentId?: number; employeeId?: number; status?: HrLeaveStatus | 'all' }
): Promise<HrLeaveRecord[]> {
  assertCanViewHrModule(actor);
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (filters?.departmentId) {
    assertCanAccessDepartmentScope(actor, filters.departmentId, 'عرض إجازات القسم');
    conditions.push('l.department_id = ?');
    params.push(filters.departmentId);
  } else if (!isHrAdmin(actor) && Array.isArray(actor.allowedDepartmentIds) && actor.allowedDepartmentIds.length > 0) {
    const placeholders = actor.allowedDepartmentIds.map(() => '?').join(',');
    conditions.push(`l.department_id IN (${placeholders})`);
    params.push(...actor.allowedDepartmentIds);
  }
  if (filters?.employeeId) {
    conditions.push('l.employee_id = ?');
    params.push(filters.employeeId);
  }
  if (filters?.status && filters.status !== 'all') {
    conditions.push('l.status = ?');
    params.push(filters.status);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return dbQuery<HrLeaveRecord>(
    `SELECT l.*, se.full_name AS employee_name, d.name AS department_name
     FROM hr_leave_records l
     INNER JOIN staff_employees se ON se.id = l.employee_id
     INNER JOIN departments d ON d.id = l.department_id
     ${whereSql}
     ORDER BY l.start_date DESC, l.id DESC`,
    params
  );
}

async function syncApprovedLeaveAttendanceInTx(
  tx: TransactionRunner,
  actor: HrActorContext,
  leave: HrLeaveRecord
): Promise<void> {
  const deptRow = await tx.queryOne<Record<string, any>>(`SELECT * FROM departments WHERE id = ?`, [leave.department_id]);
  if (!deptRow) return;
  const workDays = parseWorkDays(deptRow.work_days);
  const dates = getDateRangeList(leave.start_date, leave.end_date);
  const now = formatLocalDateTime();

  const memberships = await tx.query<HrMembership>(
    `SELECT * FROM department_memberships WHERE employee_id = ? AND department_id = ? ORDER BY joined_at ASC`,
    [leave.employee_id, leave.department_id]
  );

  for (const d of dates) {
    if (isRestDayForDepartment(d, workDays)) continue;
    const mem = memberships.find((m) => d >= m.joined_at && (!m.ended_at || d <= m.ended_at));
    if (!mem) continue;

    const existing = await tx.queryOne<HrAttendanceRecord>(
      `SELECT * FROM employee_attendance_records WHERE department_id = ? AND employee_id = ? AND work_date = ?`,
      [leave.department_id, leave.employee_id, d]
    );
    if (!existing) {
      const res = await tx.run(
        `INSERT INTO employee_attendance_records (department_id, employee_id, membership_id, work_date, attendance_status, expected_start_time, expected_end_time, grace_minutes_snapshot, lateness_method_snapshot, check_in_at, check_out_at, late_minutes, notes, recorded_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'leave', ?, ?, ?, ?, NULL, NULL, 0, ?, ?, ?, ?)`,
        [
          leave.department_id,
          leave.employee_id,
          mem.id,
          d,
          String(deptRow.start_time),
          String(deptRow.end_time),
          Number(deptRow.grace_minutes || 0),
          'from_start',
          `إجازة معتمدة: ${leave.reason}`,
          actor.actorId,
          now,
          now,
        ]
      );
      await tx.run(
        `INSERT INTO employee_attendance_audit_logs (attendance_record_id, action_type, old_values_json, new_values_json, reason, actor_user_id, created_at)
         VALUES (?, 'create', NULL, ?, ?, ?, ?)`,
        [res.lastInsertRowId, JSON.stringify({ attendance_status: 'leave', late_minutes: 0, leave_id: leave.id }), leave.reason, actor.actorId, now]
      );
    }
  }
}

export async function createLeaveRecord(
  actor: HrActorContext,
  input: {
    employee_id: number;
    department_id: number;
    start_date: string;
    end_date: string;
    leave_type: HrLeaveType;
    status?: HrLeaveStatus;
    reason: string;
  }
): Promise<number> {
  assertCanRecordAttendance(actor, input.employee_id);
  assertCanAccessDepartmentScope(actor, input.department_id, 'تسجيل إجازة للموظف');

  const reason = input.reason.trim();
  if (!reason) throw new Error('يرجى كتابة سبب الإجازة.');
  if (!isValidLocalDate(input.start_date) || !isValidLocalDate(input.end_date) || input.end_date < input.start_date) {
    throw new Error('نطاق تاريخ الإجازة غير صالح.');
  }

  const status: HrLeaveStatus = input.status ?? 'approved';
  const now = formatLocalDateTime();
  return dbTransaction(async (tx) => {
    const res = await tx.run(
      `INSERT INTO hr_leave_records (employee_id, department_id, start_date, end_date, leave_type, status, reason, decided_by, decided_at, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.employee_id,
        input.department_id,
        input.start_date,
        input.end_date,
        input.leave_type,
        status,
        reason,
        status === 'pending' ? null : actor.actorId,
        status === 'pending' ? null : now,
        actor.actorId,
        now,
        now,
      ]
    );
    if (status === 'approved') {
      await syncApprovedLeaveAttendanceInTx(tx, actor, {
        id: res.lastInsertRowId,
        employee_id: input.employee_id,
        department_id: input.department_id,
        start_date: input.start_date,
        end_date: input.end_date,
        leave_type: input.leave_type,
        status: 'approved',
        reason,
        decided_by: actor.actorId,
        decided_at: now,
        created_by: actor.actorId,
        created_at: now,
        updated_at: now,
      });
    }
    await writeHrAudit(tx, actor, {
      entityType: 'leave',
      entityId: res.lastInsertRowId,
      departmentId: input.department_id,
      actionType: 'create',
      newValues: { employee_id: input.employee_id, start_date: input.start_date, end_date: input.end_date, leave_type: input.leave_type, status },
      reason,
    });
    return res.lastInsertRowId;
  });
}

export async function decideLeaveRecord(
  actor: HrActorContext,
  leaveId: number,
  decision: 'approved' | 'rejected'
): Promise<void> {
  const leave = await dbQueryOne<HrLeaveRecord>(`SELECT * FROM hr_leave_records WHERE id = ?`, [leaveId]);
  if (!leave) throw new Error('سجل الإجازة غير موجود.');
  assertCanEditAttendance(actor, leave.employee_id);
  assertCanAccessDepartmentScope(actor, leave.department_id, 'مراجعة الإجازة');

  const now = formatLocalDateTime();
  await dbTransaction(async (tx) => {
    await tx.run(
      `UPDATE hr_leave_records SET status = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?`,
      [decision, actor.actorId, now, now, leaveId]
    );
    if (decision === 'approved') {
      await syncApprovedLeaveAttendanceInTx(tx, actor, { ...leave, status: 'approved' });
    }
    await writeHrAudit(tx, actor, {
      entityType: 'leave',
      entityId: leaveId,
      departmentId: leave.department_id,
      actionType: decision,
      oldValues: { status: leave.status },
      newValues: { status: decision },
      reason: leave.reason,
    });
  });
}

// ---------------------------------------------------------------------------
// Daily Attendance & Audit Logs
// ---------------------------------------------------------------------------

export async function getDailyDepartmentAttendance(
  actor: HrActorContext,
  departmentId: number,
  workDate: string
): Promise<HrDailyDepartmentAttendanceView> {
  assertCanViewHrModule(actor);
  assertCanAccessDepartmentScope(actor, departmentId, 'عرض الحضور اليومي للقسم');
  if (!isValidLocalDate(workDate)) throw new Error('تاريخ اليوم غير صالح.');

  const department = await getDepartmentById(actor, departmentId);
  if (!department) throw new Error('القسم غير موجود.');

  const todayLocal = formatLocalDate();
  const isFutureDate = isFutureLocalDate(workDate, todayLocal);
  const isRestDay = isRestDayForDepartment(workDate, department.work_days);

  const [holidays, leaves, memberships, records] = await Promise.all([
    getHolidays(actor, { departmentId, month: workDate.slice(0, 7) }),
    dbQuery<HrLeaveRecord>(
      `SELECT * FROM hr_leave_records WHERE department_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
      [departmentId, workDate, workDate]
    ),
    dbQuery<Record<string, any>>(
      `SELECT dm.id AS membership_id, dm.employee_id, dm.joined_at, dm.ended_at,
              se.full_name AS employee_name, se.role_title, se.phone, se.is_active
       FROM department_memberships dm
       INNER JOIN staff_employees se ON se.id = dm.employee_id
       WHERE dm.department_id = ?
         AND dm.joined_at <= ?
         AND (dm.ended_at IS NULL OR dm.ended_at >= ?)
         AND (se.is_active = 1 OR EXISTS (
           SELECT 1 FROM employee_attendance_records ar
           WHERE ar.department_id = dm.department_id AND ar.employee_id = dm.employee_id AND ar.work_date = ?
         ))
       ORDER BY se.full_name ASC`,
      [departmentId, workDate, workDate, workDate]
    ),
    dbQuery<HrAttendanceRecord>(
      `SELECT * FROM employee_attendance_records WHERE department_id = ? AND work_date = ?`,
      [departmentId, workDate]
    ),
  ]);

  const holiday = findHolidayForDate(workDate, holidays, departmentId);
  const recordByEmp = new Map<number, HrAttendanceRecord>();
  for (const r of records) recordByEmp.set(Number(r.employee_id), r);

  const rows: HrDailyAttendanceRow[] = memberships.map((m) => {
    const empId = Number(m.employee_id);
    const rec = recordByEmp.get(empId) ?? null;
    const leave = findApprovedLeaveForDate(workDate, leaves, empId, departmentId);
    return {
      employee_id: empId,
      employee_name: String(m.employee_name),
      role_title: m.role_title ?? null,
      phone: m.phone ?? null,
      membership_id: Number(m.membership_id),
      joined_at: String(m.joined_at),
      expected_start_time: rec ? rec.expected_start_time : department.start_time,
      expected_end_time: rec ? rec.expected_end_time : department.end_time,
      grace_minutes: rec ? Number(rec.grace_minutes_snapshot) : department.grace_minutes,
      lateness_method: rec ? rec.lateness_method_snapshot : department.lateness_method,
      record: rec,
      leave,
      holiday,
      is_rest_day: isRestDay,
      is_future_date: isFutureDate,
    };
  });

  const summary = {
    total_employees: rows.length,
    present_count: 0,
    late_count: 0,
    absent_count: 0,
    leave_count: 0,
    holiday_count: 0,
    unrecorded_count: 0,
  };

  for (const row of rows) {
    if (row.record) {
      if (row.record.attendance_status === 'present') summary.present_count++;
      else if (row.record.attendance_status === 'late') summary.late_count++;
      else if (row.record.attendance_status === 'absent') summary.absent_count++;
      else if (row.record.attendance_status === 'leave') summary.leave_count++;
      else if (row.record.attendance_status === 'holiday') summary.holiday_count++;
    } else if (row.holiday) {
      summary.holiday_count++;
    } else if (row.leave) {
      summary.leave_count++;
    } else if (!row.is_rest_day) {
      summary.unrecorded_count++;
    }
  }

  return {
    department,
    work_date: workDate,
    weekday_ar: getWeekdayNameAr(workDate),
    is_rest_day: isRestDay,
    is_future_date: isFutureDate,
    holiday,
    summary,
    rows,
  };
}

export async function recordEmployeeAttendance(
  actor: HrActorContext,
  input: {
    department_id: number;
    employee_id: number;
    work_date: string;
    attendance_status: HrAttendanceStatus;
    check_in_at?: string | null;
    check_out_at?: string | null;
    notes?: string | null;
    reason?: string | null;
    admin_checkout_override?: boolean;
  }
): Promise<HrAttendanceRecord> {
  assertCanAccessDepartmentScope(actor, input.department_id, 'تسجيل أو تعديل الحضور');
  if (!isValidLocalDate(input.work_date)) throw new Error('تاريخ اليوم غير صالح.');

  const existing = await dbQueryOne<HrAttendanceRecord>(
    `SELECT * FROM employee_attendance_records WHERE department_id = ? AND employee_id = ? AND work_date = ?`,
    [input.department_id, input.employee_id, input.work_date]
  );

  // Separate create vs edit authorization check (both block self-modification!)
  if (existing) {
    assertCanEditAttendance(actor, input.employee_id);
  } else {
    assertCanRecordAttendance(actor, input.employee_id);
  }

  const todayLocal = formatLocalDate();
  if (
    isFutureLocalDate(input.work_date, todayLocal) &&
    (input.attendance_status === 'present' || input.attendance_status === 'late' || input.attendance_status === 'absent')
  ) {
    throw new Error('لا يمكن تسجيل حضور أو تأخير أو غياب في يوم مستقبلي.');
  }

  const dept = await getDepartmentById(actor, input.department_id);
  if (!dept) throw new Error('القسم غير موجود.');

  // Membership covering work_date
  const membership = await dbQueryOne<HrMembership>(
    `SELECT * FROM department_memberships
     WHERE employee_id = ? AND department_id = ? AND joined_at <= ? AND (ended_at IS NULL OR ended_at >= ?)
     ORDER BY joined_at DESC LIMIT 1`,
    [input.employee_id, input.department_id, input.work_date, input.work_date]
  );
  if (!membership) {
    throw new Error('الموظف لم يكن مسجلًا في هذا القسم بهذا التاريخ.');
  }

  const checkIn = input.check_in_at?.trim() || null;
  const checkOut = input.check_out_at?.trim() || null;

  if (checkIn && !isValidLocalTime(checkIn)) {
    throw new Error('صيغة وقت الحضور غير صالحة (HH:MM).');
  }
  if (checkOut && !isValidLocalTime(checkOut)) {
    throw new Error('صيغة وقت الانصراف غير صالحة (HH:MM).');
  }

  // Prevent checkout without checkin unless explicitly documented administrative override
  if (checkOut && !checkIn && !input.admin_checkout_override) {
    throw new Error('لا يمكن تسجيل وقت الانصراف قبل وجود وقت حضور إلا عبر إجراء إداري موثق.');
  }
  if (checkOut && !checkIn && input.admin_checkout_override && !(input.reason?.trim())) {
    throw new Error('يرجى كتابة سبب إداري موثق لتسجيل الانصراف دون حضور.');
  }
  if (checkIn && checkOut) {
    const inM = parseTimeToMinutes(checkIn)!;
    const outM = parseTimeToMinutes(checkOut)!;
    if (outM < inM) {
      throw new Error('وقت الانصراف لا يمكن أن يكون قبل وقت الحضور.');
    }
  }

  // Snapshot schedule/grace/method (preserve original snapshot when editing existing record)
  const expectedStart = existing ? existing.expected_start_time : dept.start_time;
  const expectedEnd = existing ? existing.expected_end_time : dept.end_time;
  const graceSnapshot = existing ? existing.grace_minutes_snapshot : dept.grace_minutes;
  const methodSnapshot: HrLatenessMethod = 'from_start';

  let status: HrAttendanceStatus = input.attendance_status;
  let lateMinutes = 0;

  if (status === 'absent' || status === 'leave' || status === 'holiday') {
    lateMinutes = 0;
  } else {
    lateMinutes = checkIn ? computeLateMinutes(expectedStart, checkIn, graceSnapshot, methodSnapshot) : 0;
    if (status === 'present' && lateMinutes > 0) {
      status = 'late';
    } else if (status === 'late') {
      if (!checkIn) {
        throw new Error('يجب إدخال وقت الحضور الفعلي عند تسجيل حالة "متأخر".');
      }
      if (lateMinutes <= 0) {
        status = 'present';
      }
    }
  }

  if (existing && !(input.reason?.trim()) && status !== existing.attendance_status) {
    // Encourage audit documentation; allow check-out completion cleanly when status unchanged
  }

  const now = formatLocalDateTime();
  const savedId = await dbTransaction(async (tx) => {
    if (existing) {
      await tx.run(
        `UPDATE employee_attendance_records
         SET attendance_status = ?, check_in_at = ?, check_out_at = ?, late_minutes = ?, notes = ?, recorded_by = ?, updated_at = ?
         WHERE id = ?`,
        [
          status,
          status === 'absent' || status === 'leave' || status === 'holiday' ? null : checkIn,
          status === 'absent' || status === 'leave' || status === 'holiday' ? null : checkOut,
          lateMinutes,
          input.notes?.trim() || null,
          actor.actorId,
          now,
          existing.id,
        ]
      );
      await tx.run(
        `INSERT INTO employee_attendance_audit_logs (attendance_record_id, action_type, old_values_json, new_values_json, reason, actor_user_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          existing.id,
          input.reason?.trim() ? 'correction' : 'update',
          JSON.stringify({
            attendance_status: existing.attendance_status,
            check_in_at: existing.check_in_at,
            check_out_at: existing.check_out_at,
            late_minutes: existing.late_minutes,
            notes: existing.notes,
          }),
          JSON.stringify({
            attendance_status: status,
            check_in_at: status === 'absent' || status === 'leave' || status === 'holiday' ? null : checkIn,
            check_out_at: status === 'absent' || status === 'leave' || status === 'holiday' ? null : checkOut,
            late_minutes: lateMinutes,
            notes: input.notes?.trim() || null,
            admin_checkout_override: Boolean(input.admin_checkout_override),
          }),
          input.reason?.trim() || null,
          actor.actorId,
          now,
        ]
      );
      return existing.id;
    }

    const res = await tx.run(
      `INSERT INTO employee_attendance_records (
         department_id, employee_id, membership_id, work_date, attendance_status,
         expected_start_time, expected_end_time, grace_minutes_snapshot, lateness_method_snapshot,
         check_in_at, check_out_at, late_minutes, notes, recorded_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.department_id,
        input.employee_id,
        membership.id,
        input.work_date,
        status,
        expectedStart,
        expectedEnd,
        graceSnapshot,
        methodSnapshot,
        status === 'absent' || status === 'leave' || status === 'holiday' ? null : checkIn,
        status === 'absent' || status === 'leave' || status === 'holiday' ? null : checkOut,
        lateMinutes,
        input.notes?.trim() || null,
        actor.actorId,
        now,
        now,
      ]
    );
    await tx.run(
      `INSERT INTO employee_attendance_audit_logs (attendance_record_id, action_type, old_values_json, new_values_json, reason, actor_user_id, created_at)
       VALUES (?, 'create', NULL, ?, ?, ?, ?)`,
      [
        res.lastInsertRowId,
        JSON.stringify({
          attendance_status: status,
          check_in_at: checkIn,
          check_out_at: checkOut,
          late_minutes: lateMinutes,
          expected_start_time: expectedStart,
          grace_minutes_snapshot: graceSnapshot,
          lateness_method_snapshot: methodSnapshot,
        }),
        input.reason?.trim() || null,
        actor.actorId,
        now,
      ]
    );
    return res.lastInsertRowId;
  });

  const saved = await dbQueryOne<HrAttendanceRecord>(`SELECT * FROM employee_attendance_records WHERE id = ?`, [savedId]);
  if (!saved) throw new Error('تعذر قراءة سجل الحضور بعد الحفظ.');
  return saved;
}

export async function getAttendanceAuditLogs(
  actor: HrActorContext,
  options: { departmentId?: number; attendanceRecordId?: number; limit?: number }
): Promise<HrAttendanceAuditLog[]> {
  assertCanViewHrModule(actor);
  if (options.departmentId) {
    assertCanAccessDepartmentScope(actor, options.departmentId, 'عرض سجل تدقيق الحضور');
  }
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (options.departmentId) {
    conditions.push('ar.department_id = ?');
    params.push(options.departmentId);
  }
  if (options.attendanceRecordId) {
    conditions.push('l.attendance_record_id = ?');
    params.push(options.attendanceRecordId);
  }
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, options.limit ?? 80));

  return dbQuery<HrAttendanceAuditLog>(
    `SELECT l.*, se.full_name AS employee_name, ar.work_date
     FROM employee_attendance_audit_logs l
     INNER JOIN employee_attendance_records ar ON ar.id = l.attendance_record_id
     INNER JOIN staff_employees se ON se.id = ar.employee_id
     ${whereSql}
     ORDER BY l.id DESC LIMIT ?`,
    [...params, limit]
  );
}

// ---------------------------------------------------------------------------
// Monthly Statistics
// ---------------------------------------------------------------------------

export async function getEmployeeMonthlyStats(
  actor: HrActorContext,
  employeeId: number,
  departmentId: number,
  payrollMonth: string
): Promise<HrMonthlyEmployeeStats> {
  assertCanViewHrModule(actor);
  assertCanAccessDepartmentScope(actor, departmentId, 'عرض إحصائيات الموظف');
  if (!isValidPayrollMonth(payrollMonth)) throw new Error('صيغة الشهر غير صالحة (YYYY-MM).');

  const dept = await getDepartmentById(actor, departmentId);
  if (!dept) throw new Error('القسم غير موجود.');

  const dates = getMonthDateList(payrollMonth);
  const monthStart = dates[0];
  const monthEnd = dates[dates.length - 1];

  const [records, holidays, leaves, memberships] = await Promise.all([
    dbQuery<HrAttendanceRecord>(
      `SELECT * FROM employee_attendance_records WHERE employee_id = ? AND department_id = ? AND work_date BETWEEN ? AND ?`,
      [employeeId, departmentId, monthStart, monthEnd]
    ),
    getHolidays(actor, { departmentId, month: payrollMonth }),
    dbQuery<HrLeaveRecord>(
      `SELECT * FROM hr_leave_records WHERE employee_id = ? AND department_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
      [employeeId, departmentId, monthEnd, monthStart]
    ),
    dbQuery<{ joined_at: string; ended_at: string | null }>(
      `SELECT joined_at, ended_at FROM department_memberships WHERE employee_id = ? AND department_id = ?`,
      [employeeId, departmentId]
    ),
  ]);

  return computeMonthlyEmployeeStats({
    employeeId,
    departmentId,
    payrollMonth,
    workDays: dept.work_days,
    records,
    holidays,
    leaves,
    membershipRanges: memberships,
  });
}

// ---------------------------------------------------------------------------
// Payroll & Adjustments
// ---------------------------------------------------------------------------

export async function getDepartmentPayrollSheet(
  actor: HrActorContext,
  departmentId: number,
  payrollMonth: string
): Promise<{
  department: HrDepartment;
  payroll_month: string;
  items: Array<{
    employee_id: number;
    employee_name: string;
    role_title: string | null;
    effective_salary: number | null;
    salary_history_id: number | null;
    stats: HrMonthlyEmployeeStats;
    payroll: HrPayrollRecord | null;
    preview: ReturnType<typeof computePayrollBreakdown>;
  }>;
}> {
  assertCanReadEmployeePayroll(actor);
  assertCanAccessDepartmentScope(actor, departmentId, 'عرض رواتب القسم');
  if (!isValidPayrollMonth(payrollMonth)) throw new Error('صيغة الشهر غير صالحة.');

  const dept = await getDepartmentById(actor, departmentId);
  if (!dept) throw new Error('القسم غير موجود.');

  const dates = getMonthDateList(payrollMonth);
  const monthStart = dates[0];
  const monthEnd = dates[dates.length - 1];
  const shiftMinutes = computeShiftDurationMinutes(dept.start_time, dept.end_time);

  const [memberships, records, holidays, leaves, payrollRows] = await Promise.all([
    dbQuery<Record<string, any>>(
      `SELECT DISTINCT se.id AS employee_id, se.full_name, se.role_title
       FROM department_memberships dm
       INNER JOIN staff_employees se ON se.id = dm.employee_id
       WHERE dm.department_id = ?
         AND dm.joined_at <= ?
         AND (dm.ended_at IS NULL OR dm.ended_at >= ?)
       ORDER BY se.full_name ASC`,
      [departmentId, monthEnd, monthStart]
    ),
    dbQuery<HrAttendanceRecord>(
      `SELECT * FROM employee_attendance_records WHERE department_id = ? AND work_date BETWEEN ? AND ?`,
      [departmentId, monthStart, monthEnd]
    ),
    getHolidays(actor, { departmentId, month: payrollMonth }),
    dbQuery<HrLeaveRecord>(
      `SELECT * FROM hr_leave_records WHERE department_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
      [departmentId, monthEnd, monthStart]
    ),
    dbQuery<Record<string, any>>(
      `SELECT pr.*, se.full_name AS employee_name, d.name AS department_name,
              COALESCE((
                SELECT SUM(CASE WHEN pa.adjustment_type = 'addition' THEN pa.amount ELSE -pa.amount END)
                FROM employee_payroll_adjustments pa
                WHERE pa.payroll_record_id = pr.id
              ), 0) AS post_approval_adjustments_total
       FROM employee_payroll_records pr
       INNER JOIN staff_employees se ON se.id = pr.employee_id
       INNER JOIN departments d ON d.id = pr.department_id
       WHERE pr.department_id = ? AND pr.payroll_month = ?`,
      [departmentId, payrollMonth]
    ),
  ]);

  const payrollByEmp = new Map<number, HrPayrollRecord>();
  for (const r of payrollRows) {
    payrollByEmp.set(Number(r.employee_id), mapPayrollRow(r));
  }

  const allMemberships = await dbQuery<{ employee_id: number; joined_at: string; ended_at: string | null }>(
    `SELECT employee_id, joined_at, ended_at FROM department_memberships WHERE department_id = ?`,
    [departmentId]
  );

  const items = [];
  for (const m of memberships) {
    const empId = Number(m.employee_id);
    const empMemRanges = allMemberships.filter((x) => Number(x.employee_id) === empId);
    const stats = computeMonthlyEmployeeStats({
      employeeId: empId,
      departmentId,
      payrollMonth,
      workDays: dept.work_days,
      records,
      holidays,
      leaves,
      membershipRanges: empMemRanges,
    });
    const salaryRow = await getEffectiveSalaryForMonth(empId, departmentId, payrollMonth);
    const baseSalary = salaryRow
      ? Number(salaryRow.monthly_salary)
      : dept.default_monthly_salary !== null
        ? Number(dept.default_monthly_salary)
        : 0;
    const payroll = payrollByEmp.get(empId) ?? null;

    const preview = computePayrollBreakdown({
      baseSalary,
      stats,
      policy: dept.deduction_policy,
      shiftDurationMinutes: shiftMinutes,
      daysInMonth: dates.length,
    });

    items.push({
      employee_id: empId,
      employee_name: String(m.full_name),
      role_title: m.role_title ?? null,
      effective_salary: salaryRow ? Number(salaryRow.monthly_salary) : dept.default_monthly_salary,
      salary_history_id: salaryRow ? Number(salaryRow.id) : null,
      stats,
      payroll,
      preview,
    });
  }

  return { department: dept, payroll_month: payrollMonth, items };
}

export async function createOrRecalculatePayrollDraft(
  actor: HrActorContext,
  input: {
    department_id: number;
    employee_id: number;
    payroll_month: string;
    currency?: string;
    notes?: string;
  }
): Promise<HrPayrollRecord> {
  assertCanMutateEmployeeSalary(actor, input.employee_id);
  assertCanAccessDepartmentScope(actor, input.department_id, 'إنشاء مسودة راتب');
  if (!isValidPayrollMonth(input.payroll_month)) throw new Error('صيغة الشهر غير صالحة.');

  const existing = await dbQueryOne<Record<string, any>>(
    `SELECT * FROM employee_payroll_records WHERE employee_id = ? AND department_id = ? AND payroll_month = ?`,
    [input.employee_id, input.department_id, input.payroll_month]
  );
  if (existing && (existing.payroll_status === 'approved' || existing.payroll_status === 'paid')) {
    throw new Error('لا يمكن إعادة احتساب راتب معتمد أو مدفوع. استخدم آلية التسويات المالية الموثقة.');
  }

  const dept = await getDepartmentById(actor, input.department_id);
  if (!dept) throw new Error('القسم غير موجود.');

  const stats = await getEmployeeMonthlyStats(actor, input.employee_id, input.department_id, input.payroll_month);
  const salaryRow = await getEffectiveSalaryForMonth(input.employee_id, input.department_id, input.payroll_month);
  const baseSalary = salaryRow
    ? Number(salaryRow.monthly_salary)
    : dept.default_monthly_salary !== null
      ? Number(dept.default_monthly_salary)
      : 0;

  let existingManualAdd = 0;
  let existingManualDed = 0;
  if (existing) {
    const adjs = await dbQuery<HrPayrollAdjustment>(
      `SELECT adjustment_type, amount FROM employee_payroll_adjustments WHERE payroll_record_id = ?`,
      [Number(existing.id)]
    );
    for (const a of adjs) {
      if (a.adjustment_type === 'addition') existingManualAdd += Number(a.amount);
      else existingManualDed += Number(a.amount);
    }
  }

  const dates = getMonthDateList(input.payroll_month);
  const shiftMinutes = computeShiftDurationMinutes(dept.start_time, dept.end_time);
  const calc = computePayrollBreakdown({
    baseSalary,
    stats,
    policy: dept.deduction_policy,
    shiftDurationMinutes: shiftMinutes,
    daysInMonth: dates.length,
    manualAdditions: existingManualAdd,
    manualDeductions: existingManualDed,
  });

  const snapshotJson = JSON.stringify({
    policy: dept.deduction_policy,
    breakdown_lines: calc.breakdownLines,
    daily_rate: calc.dailyRate,
    divisor_days: calc.divisorDays,
  });
  const now = formatLocalDateTime();
  const currency = input.currency || 'ج.م';

  const savedId = await dbTransaction(async (tx) => {
    if (existing) {
      await tx.run(
        `UPDATE employee_payroll_records
         SET salary_history_id = ?, base_salary = ?, attendance_summary_json = ?, deduction_policy_snapshot_json = ?,
             total_deductions = ?, total_additions = ?, net_salary = ?, currency = ?, calculated_at = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          salaryRow?.id ?? null,
          baseSalary,
          JSON.stringify(stats),
          snapshotJson,
          calc.totalDeductions,
          calc.totalAdditions,
          calc.netSalary,
          currency,
          now,
          input.notes?.trim() ?? existing.notes ?? null,
          now,
          Number(existing.id),
        ]
      );
      await writeHrAudit(tx, actor, {
        entityType: 'payroll',
        entityId: Number(existing.id),
        departmentId: input.department_id,
        actionType: 'recalculate_draft',
        oldValues: { net_salary: existing.net_salary, base_salary: existing.base_salary },
        newValues: { net_salary: calc.netSalary, base_salary: baseSalary, payroll_month: input.payroll_month },
      });
      return Number(existing.id);
    }

    const res = await tx.run(
      `INSERT INTO employee_payroll_records (
         employee_id, department_id, payroll_month, salary_history_id, base_salary,
         attendance_summary_json, deduction_policy_snapshot_json,
         total_deductions, total_additions, net_salary, currency, payroll_status,
         calculated_at, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`,
      [
        input.employee_id,
        input.department_id,
        input.payroll_month,
        salaryRow?.id ?? null,
        baseSalary,
        JSON.stringify(stats),
        snapshotJson,
        calc.totalDeductions,
        calc.totalAdditions,
        calc.netSalary,
        currency,
        now,
        input.notes?.trim() || null,
        now,
        now,
      ]
    );
    await writeHrAudit(tx, actor, {
      entityType: 'payroll',
      entityId: res.lastInsertRowId,
      departmentId: input.department_id,
      actionType: 'create_draft',
      newValues: { employee_id: input.employee_id, payroll_month: input.payroll_month, base_salary: baseSalary, net_salary: calc.netSalary },
    });
    return res.lastInsertRowId;
  });

  const saved = await dbQueryOne<Record<string, any>>(
    `SELECT pr.*, se.full_name AS employee_name, d.name AS department_name
     FROM employee_payroll_records pr
     INNER JOIN staff_employees se ON se.id = pr.employee_id
     INNER JOIN departments d ON d.id = pr.department_id
     WHERE pr.id = ?`,
    [savedId]
  );
  return mapPayrollRow(saved!);
}

export async function addPayrollAdjustment(
  actor: HrActorContext,
  input: {
    payroll_record_id: number;
    adjustment_type: HrAdjustmentType;
    amount: number;
    reason: string;
  }
): Promise<HrPayrollAdjustment> {
  const payroll = await dbQueryOne<Record<string, any>>(
    `SELECT * FROM employee_payroll_records WHERE id = ?`,
    [input.payroll_record_id]
  );
  if (!payroll) throw new Error('سجل الراتب غير موجود.');

  assertCanManagePayrollAdjustment(actor, Number(payroll.employee_id));
  assertCanAccessDepartmentScope(actor, Number(payroll.department_id), 'إضافة تسوية مالية');

  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('مبلغ التسوية يجب أن يكون أكبر من صفر.');
  }
  const reason = input.reason.trim();
  if (!reason) throw new Error('يرجى كتابة سبب واضح للتسوية المالية.');

  const now = formatLocalDateTime();
  const adjId = await dbTransaction(async (tx) => {
    const res = await tx.run(
      `INSERT INTO employee_payroll_adjustments (payroll_record_id, adjustment_type, amount, reason, created_by, approved_by, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      [input.payroll_record_id, input.adjustment_type, amount, reason, actor.actorId, now]
    );

    // Only update payroll totals directly when still in draft!
    // Approved/Paid payroll rows stay strictly immutable (protected by DB triggers).
    if (payroll.payroll_status === 'draft') {
      const nextAdd =
        Number(payroll.total_additions) + (input.adjustment_type === 'addition' ? amount : 0);
      const nextDed =
        Number(payroll.total_deductions) + (input.adjustment_type === 'deduction' ? amount : 0);
      const nextNet = Math.max(0, Math.round((Number(payroll.base_salary) + nextAdd - nextDed) * 100) / 100);
      await tx.run(
        `UPDATE employee_payroll_records SET total_additions = ?, total_deductions = ?, net_salary = ?, updated_at = ? WHERE id = ?`,
        [nextAdd, nextDed, nextNet, now, input.payroll_record_id]
      );
    }

    await writeHrAudit(tx, actor, {
      entityType: 'payroll',
      entityId: input.payroll_record_id,
      departmentId: Number(payroll.department_id),
      actionType: 'adjustment',
      newValues: { adjustment_id: res.lastInsertRowId, type: input.adjustment_type, amount, payroll_status: payroll.payroll_status },
      reason,
    });

    return res.lastInsertRowId;
  });

  const row = await dbQueryOne<HrPayrollAdjustment>(
    `SELECT pa.*, se.full_name AS employee_name, d.name AS department_name, pr.payroll_month, pr.payroll_status
     FROM employee_payroll_adjustments pa
     INNER JOIN employee_payroll_records pr ON pr.id = pa.payroll_record_id
     INNER JOIN staff_employees se ON se.id = pr.employee_id
     INNER JOIN departments d ON d.id = pr.department_id
     WHERE pa.id = ?`,
    [adjId]
  );
  return row!;
}

export async function getPayrollAdjustments(
  actor: HrActorContext,
  filters?: { departmentId?: number; payrollRecordId?: number; month?: string }
): Promise<HrPayrollAdjustment[]> {
  assertCanReadEmployeePayroll(actor);
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (filters?.departmentId) {
    assertCanAccessDepartmentScope(actor, filters.departmentId, 'عرض التسويات المالية');
    conditions.push('pr.department_id = ?');
    params.push(filters.departmentId);
  } else if (!isHrAdmin(actor) && Array.isArray(actor.allowedDepartmentIds) && actor.allowedDepartmentIds.length > 0) {
    const placeholders = actor.allowedDepartmentIds.map(() => '?').join(',');
    conditions.push(`pr.department_id IN (${placeholders})`);
    params.push(...actor.allowedDepartmentIds);
  }
  if (filters?.payrollRecordId) {
    conditions.push('pa.payroll_record_id = ?');
    params.push(filters.payrollRecordId);
  }
  if (filters?.month && isValidPayrollMonth(filters.month)) {
    conditions.push('pr.payroll_month = ?');
    params.push(filters.month);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return dbQuery<HrPayrollAdjustment>(
    `SELECT pa.*, se.full_name AS employee_name, d.name AS department_name, pr.payroll_month, pr.payroll_status
     FROM employee_payroll_adjustments pa
     INNER JOIN employee_payroll_records pr ON pr.id = pa.payroll_record_id
     INNER JOIN staff_employees se ON se.id = pr.employee_id
     INNER JOIN departments d ON d.id = pr.department_id
     ${whereSql}
     ORDER BY pa.id DESC`,
    params
  );
}

export async function approvePayrollRecord(
  actor: HrActorContext,
  payrollRecordId: number
): Promise<void> {
  const payroll = await dbQueryOne<Record<string, any>>(
    `SELECT * FROM employee_payroll_records WHERE id = ?`,
    [payrollRecordId]
  );
  if (!payroll) throw new Error('سجل الراتب غير موجود.');
  assertCanApprovePayroll(actor, Number(payroll.employee_id));
  assertCanAccessDepartmentScope(actor, Number(payroll.department_id), 'اعتماد الراتب');

  if (payroll.payroll_status !== 'draft') {
    throw new Error('يمكن اعتماد الرواتب التي في حالة مسودة (Draft) فقط.');
  }

  const now = formatLocalDateTime();
  await dbTransaction(async (tx) => {
    await tx.run(
      `UPDATE employee_payroll_records
       SET payroll_status = 'approved', approved_by = ?, approved_at = ?, updated_at = ?
       WHERE id = ?`,
      [actor.actorId, now, now, payrollRecordId]
    );
    await writeHrAudit(tx, actor, {
      entityType: 'payroll',
      entityId: payrollRecordId,
      departmentId: Number(payroll.department_id),
      actionType: 'approve',
      oldValues: { payroll_status: 'draft' },
      newValues: { payroll_status: 'approved', net_salary: payroll.net_salary, approved_by: actor.actorId },
    });
  });
}

export async function markPayrollRecordPaid(
  actor: HrActorContext,
  payrollRecordId: number,
  notes?: string
): Promise<void> {
  assertCanMarkPayrollPaid(actor);
  const payroll = await dbQueryOne<Record<string, any>>(
    `SELECT * FROM employee_payroll_records WHERE id = ?`,
    [payrollRecordId]
  );
  if (!payroll) throw new Error('سجل الراتب غير موجود.');
  assertCanAccessDepartmentScope(actor, Number(payroll.department_id), 'تسجيل دفع الراتب');

  if (payroll.payroll_status !== 'approved') {
    throw new Error('يجب اعتماد الراتب أولًا قبل تسجيل الدفع.');
  }

  const now = formatLocalDateTime();
  await dbTransaction(async (tx) => {
    await tx.run(
      `UPDATE employee_payroll_records
       SET payroll_status = 'paid', paid_by = ?, paid_at = ?, notes = COALESCE(?, notes), updated_at = ?
       WHERE id = ?`,
      [actor.actorId, now, notes?.trim() || null, now, payrollRecordId]
    );
    await writeHrAudit(tx, actor, {
      entityType: 'payroll',
      entityId: payrollRecordId,
      departmentId: Number(payroll.department_id),
      actionType: 'mark_paid',
      oldValues: { payroll_status: 'approved' },
      newValues: { payroll_status: 'paid', net_salary: payroll.net_salary, paid_by: actor.actorId },
      reason: notes?.trim() || null,
    });
  });
}

// ---------------------------------------------------------------------------
// Dashboard & Reports
// ---------------------------------------------------------------------------

export async function getHrDashboardSummary(
  actor: HrActorContext,
  options?: { departmentId?: number | null; month?: string }
): Promise<HrDashboardSummary> {
  assertCanViewHrModule(actor);
  const today = formatLocalDate();
  const month = options?.month && isValidPayrollMonth(options.month) ? options.month : formatLocalPayrollMonth();

  const canSeeFinancials =
    hasHrSubPermission(actor, 'hr_view_payroll') ||
    hasHrSubPermission(actor, 'hr_view_financial_reports');

  const depts = await getDepartments(actor, { includeInactive: false });
  const scopedDepts = options?.departmentId
    ? depts.filter((d) => d.id === Number(options.departmentId))
    : depts;

  const deptIds = scopedDepts.map((d) => d.id);
  if (deptIds.length === 0) {
    return {
      month,
      today,
      active_departments: 0,
      active_employees: 0,
      present_today: 0,
      late_today: 0,
      absent_today: 0,
      leave_today: 0,
      holiday_today: 0,
      financials: canSeeFinancials
        ? {
            payroll_due_total: 0,
            payroll_paid_total: 0,
            payroll_pending_approval_count: 0,
            payroll_draft_count: 0,
            payroll_approved_count: 0,
            payroll_paid_count: 0,
          }
        : null,
    };
  }

  const placeholders = deptIds.map(() => '?').join(',');
  const activeEmpRow = await dbQueryOne<{ c: number }>(
    `SELECT COUNT(DISTINCT dm.employee_id) AS c
     FROM department_memberships dm
     INNER JOIN staff_employees se ON se.id = dm.employee_id
     WHERE dm.department_id IN (${placeholders}) AND dm.membership_status = 'active' AND se.is_active = 1`,
    deptIds
  );

  const attTodayRows = await dbQuery<{ attendance_status: string; c: number }>(
    `SELECT attendance_status, COUNT(*) AS c
     FROM employee_attendance_records
     WHERE department_id IN (${placeholders}) AND work_date = ?
     GROUP BY attendance_status`,
    [...deptIds, today]
  );

  const counts: Record<string, number> = {};
  for (const r of attTodayRows) counts[r.attendance_status] = Number(r.c);

  let financials: HrDashboardSummary['financials'] = null;
  if (canSeeFinancials) {
    const payrollAgg = await dbQuery<{ payroll_status: string; c: number; s: number }>(
      `SELECT payroll_status, COUNT(*) AS c, COALESCE(SUM(net_salary), 0) AS s
       FROM employee_payroll_records
       WHERE department_id IN (${placeholders}) AND payroll_month = ?
       GROUP BY payroll_status`,
      [...deptIds, month]
    );
    let draftCount = 0;
    let approvedCount = 0;
    let paidCount = 0;
    let dueTotal = 0;
    let paidTotal = 0;
    for (const r of payrollAgg) {
      if (r.payroll_status === 'draft') {
        draftCount = Number(r.c);
        dueTotal += Number(r.s);
      } else if (r.payroll_status === 'approved') {
        approvedCount = Number(r.c);
        dueTotal += Number(r.s);
      } else if (r.payroll_status === 'paid') {
        paidCount = Number(r.c);
        paidTotal += Number(r.s);
      }
    }
    financials = {
      payroll_due_total: Math.round(dueTotal * 100) / 100,
      payroll_paid_total: Math.round(paidTotal * 100) / 100,
      payroll_pending_approval_count: draftCount,
      payroll_draft_count: draftCount,
      payroll_approved_count: approvedCount,
      payroll_paid_count: paidCount,
    };
  }

  return {
    month,
    today,
    active_departments: scopedDepts.length,
    active_employees: Number(activeEmpRow?.c || 0),
    present_today: counts.present || 0,
    late_today: counts.late || 0,
    absent_today: counts.absent || 0,
    leave_today: counts.leave || 0,
    holiday_today: counts.holiday || 0,
    financials,
  };
}

export async function getDepartmentReport(
  actor: HrActorContext,
  departmentId: number,
  month: string
): Promise<HrDepartmentReport> {
  assertCanViewHrModule(actor);
  assertCanAccessDepartmentScope(actor, departmentId, 'عرض تقرير القسم');
  if (!isValidPayrollMonth(month)) throw new Error('صيغة الشهر غير صالحة.');

  const canSeeFinancials =
    hasHrSubPermission(actor, 'hr_view_financial_reports') ||
    hasHrSubPermission(actor, 'hr_view_payroll');

  const department = await getDepartmentById(actor, departmentId);
  if (!department) throw new Error('القسم غير موجود.');

  const dates = getMonthDateList(month);
  const monthStart = dates[0];
  const monthEnd = dates[dates.length - 1];

  const [memberships, records, holidays, leaves, allMemberships, payrollRows] = await Promise.all([
    dbQuery<{ employee_id: number; full_name: string; role_title: string | null }>(
      `SELECT DISTINCT se.id AS employee_id, se.full_name, se.role_title
       FROM department_memberships dm
       INNER JOIN staff_employees se ON se.id = dm.employee_id
       WHERE dm.department_id = ? AND dm.joined_at <= ? AND (dm.ended_at IS NULL OR dm.ended_at >= ?)
       ORDER BY se.full_name ASC`,
      [departmentId, monthEnd, monthStart]
    ),
    dbQuery<HrAttendanceRecord>(
      `SELECT * FROM employee_attendance_records WHERE department_id = ? AND work_date BETWEEN ? AND ?`,
      [departmentId, monthStart, monthEnd]
    ),
    getHolidays(actor, { departmentId, month }),
    dbQuery<HrLeaveRecord>(
      `SELECT * FROM hr_leave_records WHERE department_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
      [departmentId, monthEnd, monthStart]
    ),
    dbQuery<{ employee_id: number; joined_at: string; ended_at: string | null }>(
      `SELECT employee_id, joined_at, ended_at FROM department_memberships WHERE department_id = ?`,
      [departmentId]
    ),
    canSeeFinancials
      ? dbQuery<Record<string, any>>(
          `SELECT pr.*, se.full_name AS employee_name, d.name AS department_name
           FROM employee_payroll_records pr
           INNER JOIN staff_employees se ON se.id = pr.employee_id
           INNER JOIN departments d ON d.id = pr.department_id
           WHERE pr.department_id = ? AND pr.payroll_month = ?`,
          [departmentId, month]
        )
      : Promise.resolve([]),
  ]);

  const payrollByEmp = new Map<number, HrPayrollRecord>();
  for (const pr of payrollRows) payrollByEmp.set(Number(pr.employee_id), mapPayrollRow(pr));

  let presentTotal = 0;
  let lateTotal = 0;
  let absentTotal = 0;
  let leaveTotal = 0;
  let lateMinutesTotal = 0;
  let baseTotal = 0;
  let addTotal = 0;
  let dedTotal = 0;
  let netTotal = 0;
  let paidTotal = 0;
  let unpaidTotal = 0;

  const rows = memberships.map((m) => {
    const empId = Number(m.employee_id);
    const stats = computeMonthlyEmployeeStats({
      employeeId: empId,
      departmentId,
      payrollMonth: month,
      workDays: department.work_days,
      records,
      holidays,
      leaves,
      membershipRanges: allMemberships.filter((x) => Number(x.employee_id) === empId),
    });
    presentTotal += stats.present_days;
    lateTotal += stats.late_days;
    absentTotal += stats.absent_days;
    leaveTotal += stats.leave_days;
    lateMinutesTotal += stats.total_late_minutes;

    const payroll = canSeeFinancials ? payrollByEmp.get(empId) ?? null : null;
    if (payroll) {
      baseTotal += payroll.base_salary;
      addTotal += payroll.total_additions;
      dedTotal += payroll.total_deductions;
      netTotal += payroll.net_salary;
      if (payroll.payroll_status === 'paid') paidTotal += payroll.net_salary;
      else unpaidTotal += payroll.net_salary;
    }

    return {
      employee_id: empId,
      employee_name: String(m.full_name),
      role_title: m.role_title ?? null,
      stats,
      payroll,
    };
  });

  return {
    department,
    month,
    employee_count: rows.length,
    present_days_total: presentTotal,
    late_days_total: lateTotal,
    absent_days_total: absentTotal,
    leave_days_total: leaveTotal,
    late_minutes_total: lateMinutesTotal,
    financials: canSeeFinancials
      ? {
          base_salary_total: Math.round(baseTotal * 100) / 100,
          additions_total: Math.round(addTotal * 100) / 100,
          deductions_total: Math.round(dedTotal * 100) / 100,
          net_salary_total: Math.round(netTotal * 100) / 100,
          paid_total: Math.round(paidTotal * 100) / 100,
          unpaid_total: Math.round(unpaidTotal * 100) / 100,
        }
      : null,
    rows,
  };
}

export async function getGeneralMonthlyReport(
  actor: HrActorContext,
  month: string
): Promise<HrGeneralMonthlyReport> {
  assertCanViewFinancialReports(actor);
  if (!isValidPayrollMonth(month)) throw new Error('صيغة الشهر غير صالحة.');

  const depts = await getDepartments(actor, { includeInactive: false });
  let totalSalaries = 0;
  let draftCount = 0;
  let approvedCount = 0;
  let paidCount = 0;
  let paidTotal = 0;
  let unpaidTotal = 0;
  let activeEmployeesTotal = 0;

  const departments = [];
  for (const d of depts) {
    const rep = await getDepartmentReport(actor, d.id, month);
    activeEmployeesTotal += d.active_employee_count || 0;
    if (rep.financials) {
      totalSalaries += rep.financials.net_salary_total;
      paidTotal += rep.financials.paid_total;
      unpaidTotal += rep.financials.unpaid_total;
    }
    for (const r of rep.rows) {
      if (r.payroll?.payroll_status === 'draft') draftCount++;
      else if (r.payroll?.payroll_status === 'approved') approvedCount++;
      else if (r.payroll?.payroll_status === 'paid') paidCount++;
    }
    departments.push({
      department_id: d.id,
      department_name: d.name,
      active_employees: d.active_employee_count || 0,
      present_days: rep.present_days_total,
      late_days: rep.late_days_total,
      absent_days: rep.absent_days_total,
      late_minutes: rep.late_minutes_total,
      net_salary_total: rep.financials ? rep.financials.net_salary_total : null,
      paid_total: rep.financials ? rep.financials.paid_total : null,
      unpaid_total: rep.financials ? rep.financials.unpaid_total : null,
    });
  }

  return {
    month,
    active_employees_total: activeEmployeesTotal,
    financials: {
      total_salaries: Math.round(totalSalaries * 100) / 100,
      draft_count: draftCount,
      approved_count: approvedCount,
      paid_count: paidCount,
      paid_total: Math.round(paidTotal * 100) / 100,
      unpaid_remaining_total: Math.round(unpaidTotal * 100) / 100,
    },
    departments,
  };
}
