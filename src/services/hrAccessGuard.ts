/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Service-layer authorization guards for the Department Attendance & Payroll system.
 * Supports the backward-compatible master key 'department_attendance_payroll' AND
 * granular sub-permissions ('hr_manage_departments', 'hr_view_payroll', etc.).
 */

import { HR_GRANULAR_PERMISSION_KEYS, type AppPermissionKey } from '../constants/permissions';

export const DEPARTMENT_ATTENDANCE_PAYROLL_PERMISSION = 'department_attendance_payroll' as const;

export type HrSubPermissionKey = (typeof HR_GRANULAR_PERMISSION_KEYS)[number];

export interface HrActorContext {
  isAdmin: boolean;
  /** null represents full Admin access; an array represents granted keys for a department session. */
  permissions: readonly string[] | null;
  /** Stable identifier of the acting user/account for audit logs. */
  actorId: string;
  /** Optional display name of the acting user/account. */
  actorName?: string;
  /** Optional linked staff_team.id when signed in through a department gate account. */
  staffTeamId?: number | null;
  /** Optional linked staff_employees.id when the session belongs to an individual employee. */
  linkedEmployeeId?: number | null;
  /**
   * Optional list of department IDs accessible to a scoped department session.
   * null/undefined means cross-department access (Admin or unlinked HR manager).
   */
  allowedDepartmentIds?: readonly number[] | null;
}

export class HrPermissionError extends Error {
  readonly code: 'FORBIDDEN' | 'SELF_MODIFICATION_BLOCKED' | 'DEPARTMENT_SCOPE_DENIED' | 'INVALID_ACTOR';

  constructor(
    message: string,
    code: 'FORBIDDEN' | 'SELF_MODIFICATION_BLOCKED' | 'DEPARTMENT_SCOPE_DENIED' | 'INVALID_ACTOR' = 'FORBIDDEN'
  ) {
    super(message);
    this.name = 'HrPermissionError';
    this.code = code;
  }
}

export function isHrAdmin(actor: HrActorContext | null | undefined): boolean {
  return Boolean(actor && actor.isAdmin && actor.permissions === null);
}

export function hasDepartmentPayrollAccess(actor: HrActorContext | null | undefined): boolean {
  if (!actor) return false;
  if (isHrAdmin(actor)) return true;
  if (Array.isArray(actor.permissions)) {
    return actor.permissions.includes(DEPARTMENT_ATTENDANCE_PAYROLL_PERMISSION);
  }
  return false;
}

export function hasHrSubPermission(
  actor: HrActorContext | null | undefined,
  permissionKey: AppPermissionKey
): boolean {
  if (!actor) return false;
  if (isHrAdmin(actor)) return true;
  if (!Array.isArray(actor.permissions)) return false;
  if (actor.permissions.includes(DEPARTMENT_ATTENDANCE_PAYROLL_PERMISSION)) {
    return true;
  }
  return actor.permissions.includes(permissionKey);
}

export function canAccessAnyHrFeature(actor: HrActorContext | null | undefined): boolean {
  if (!actor) return false;
  if (isHrAdmin(actor)) return true;
  if (!Array.isArray(actor.permissions)) return false;
  if (actor.permissions.includes(DEPARTMENT_ATTENDANCE_PAYROLL_PERMISSION)) return true;
  return HR_GRANULAR_PERMISSION_KEYS.some((k) => actor.permissions!.includes(k));
}

function assertValidActor(
  actor: HrActorContext | null | undefined,
  actionLabel: string
): asserts actor is HrActorContext {
  if (!actor || typeof actor.actorId !== 'string' || actor.actorId.trim().length === 0) {
    throw new HrPermissionError(
      `لا يمكن تنفيذ (${actionLabel}) دون هوية مستخدم صالحة.`,
      'INVALID_ACTOR'
    );
  }
}

export function assertDepartmentPayrollAccess(
  actor: HrActorContext | null | undefined,
  actionLabel = 'الوصول إلى بيانات الأقسام والرواتب'
): asserts actor is HrActorContext {
  assertValidActor(actor, actionLabel);
  if (!hasDepartmentPayrollAccess(actor)) {
    throw new HrPermissionError(
      `ليس لديك صلاحية (${DEPARTMENT_ATTENDANCE_PAYROLL_PERMISSION}) لتنفيذ: ${actionLabel}.`,
      'FORBIDDEN'
    );
  }
}

export function assertHrSubPermission(
  actor: HrActorContext | null | undefined,
  permissionKey: AppPermissionKey,
  actionLabel: string
): asserts actor is HrActorContext {
  assertValidActor(actor, actionLabel);
  if (!hasHrSubPermission(actor, permissionKey)) {
    throw new HrPermissionError(
      `ليس لديك صلاحية (${permissionKey}) لتنفيذ: ${actionLabel}.`,
      'FORBIDDEN'
    );
  }
}

export function assertCanAccessDepartmentScope(
  actor: HrActorContext,
  departmentId: number,
  actionLabel = 'الوصول إلى بيانات هذا القسم'
): void {
  if (isHrAdmin(actor)) return;
  if (Array.isArray(actor.allowedDepartmentIds) && actor.allowedDepartmentIds.length > 0) {
    if (!actor.allowedDepartmentIds.includes(Number(departmentId))) {
      throw new HrPermissionError(
        `غير مصرح لك بـ (${actionLabel}) خارج نطاق قسمك.`,
        'DEPARTMENT_SCOPE_DENIED'
      );
    }
  }
}

function assertNotSelfModification(
  actor: HrActorContext,
  targetEmployeeId: number,
  actionLabel: string
): void {
  if (
    !actor.isAdmin &&
    actor.linkedEmployeeId !== null &&
    actor.linkedEmployeeId !== undefined &&
    Number(actor.linkedEmployeeId) === Number(targetEmployeeId)
  ) {
    throw new HrPermissionError(
      `لا يُسمح للموظف بتنفيذ (${actionLabel}) على سجله الشخصي.`,
      'SELF_MODIFICATION_BLOCKED'
    );
  }
}

export function assertCanViewHrModule(actor: HrActorContext | null | undefined): asserts actor is HrActorContext {
  assertValidActor(actor, 'فتح إدارة الأقسام والموظفين');
  if (!canAccessAnyHrFeature(actor)) {
    throw new HrPermissionError('ليس لديك صلاحية الوصول إلى إدارة الأقسام والموظفين.', 'FORBIDDEN');
  }
}

export function assertCanManageDepartments(
  actor: HrActorContext | null | undefined
): asserts actor is HrActorContext {
  assertHrSubPermission(actor, 'hr_manage_departments', 'إدارة أقسام العمل وإعداداتها');
}

export function assertCanManageEmployees(
  actor: HrActorContext | null | undefined
): asserts actor is HrActorContext {
  assertHrSubPermission(actor, 'hr_manage_employees', 'إدارة الموظفين ونقلهم');
}

export function assertCanRecordAttendance(
  actor: HrActorContext | null | undefined,
  targetEmployeeId: number
): asserts actor is HrActorContext {
  assertValidActor(actor, 'تسجيل حضور الموظف');
  if (
    !hasHrSubPermission(actor, 'hr_record_attendance') &&
    !hasHrSubPermission(actor, 'hr_edit_attendance')
  ) {
    throw new HrPermissionError('ليس لديك صلاحية تسجيل الحضور والانصراف.', 'FORBIDDEN');
  }
  assertNotSelfModification(actor, targetEmployeeId, 'تسجيل أو تعديل الحضور');
}

export function assertCanEditAttendance(
  actor: HrActorContext | null | undefined,
  targetEmployeeId: number
): asserts actor is HrActorContext {
  assertHrSubPermission(actor, 'hr_edit_attendance', 'تعديل سجل حضور موظف');
  assertNotSelfModification(actor, targetEmployeeId, 'تعديل سجل الحضور');
}

export function assertCanManageHolidays(
  actor: HrActorContext | null | undefined
): asserts actor is HrActorContext {
  assertValidActor(actor, 'إدارة العطلات الرسمية');
  if (
    !hasHrSubPermission(actor, 'hr_edit_attendance') &&
    !hasHrSubPermission(actor, 'hr_manage_departments')
  ) {
    throw new HrPermissionError('ليس لديك صلاحية إدارة العطلات الرسمية.', 'FORBIDDEN');
  }
}

export function assertCanReadEmployeePayroll(
  actor: HrActorContext | null | undefined
): asserts actor is HrActorContext {
  assertValidActor(actor, 'عرض بيانات الرواتب');
  if (
    !hasHrSubPermission(actor, 'hr_view_payroll') &&
    !hasHrSubPermission(actor, 'hr_edit_payroll') &&
    !hasHrSubPermission(actor, 'hr_approve_payroll') &&
    !hasHrSubPermission(actor, 'hr_mark_payroll_paid')
  ) {
    throw new HrPermissionError(
      'ليس لديك صلاحية عرض بيانات الرواتب.',
      'FORBIDDEN'
    );
  }
}

export function assertCanMutateEmployeeSalary(
  actor: HrActorContext | null | undefined,
  targetEmployeeId: number
): asserts actor is HrActorContext {
  assertHrSubPermission(actor, 'hr_edit_payroll', 'تعديل راتب موظف');
  assertNotSelfModification(actor, targetEmployeeId, 'تعديل الراتب');
}

export function assertCanMutateEmployeeAttendance(
  actor: HrActorContext | null | undefined,
  targetEmployeeId: number
): asserts actor is HrActorContext {
  assertHrSubPermission(actor, 'hr_edit_attendance', 'تعديل سجل حضور موظف');
  assertNotSelfModification(actor, targetEmployeeId, 'تعديل سجل الحضور');
}

export function assertCanManagePayrollAdjustment(
  actor: HrActorContext | null | undefined,
  targetEmployeeId: number
): asserts actor is HrActorContext {
  assertHrSubPermission(actor, 'hr_edit_payroll', 'إضافة تعديل مالي على الراتب');
  assertNotSelfModification(actor, targetEmployeeId, 'تعديل الراتب أو إضافة تسوية مالية');
}

export function assertCanApprovePayroll(
  actor: HrActorContext | null | undefined,
  targetEmployeeId: number
): asserts actor is HrActorContext {
  assertHrSubPermission(actor, 'hr_approve_payroll', 'اعتماد الراتب الشهري');
  assertNotSelfModification(actor, targetEmployeeId, 'اعتماد الراتب');
}

export function assertCanMarkPayrollPaid(
  actor: HrActorContext | null | undefined
): asserts actor is HrActorContext {
  assertHrSubPermission(actor, 'hr_mark_payroll_paid', 'تسجيل دفع الراتب');
}

export function assertCanViewFinancialReports(
  actor: HrActorContext | null | undefined
): asserts actor is HrActorContext {
  assertValidActor(actor, 'عرض التقارير المالية للموظفين');
  if (
    !hasHrSubPermission(actor, 'hr_view_financial_reports') &&
    !hasHrSubPermission(actor, 'hr_view_payroll')
  ) {
    throw new HrPermissionError('ليس لديك صلاحية عرض التقارير المالية للموظفين.', 'FORBIDDEN');
  }
}
