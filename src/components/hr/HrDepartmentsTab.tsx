/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Unified Departments Management Tab:
 * - Admin login password card (Admin-only, preserved from old StaffTeamView)
 * - Full CRUD for departments including schedule, grace period (lateness always from start time),
 *   default salary, shared department login password, and granular permissions checklist.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  Edit2,
  Power,
  History,
  X,
  Users,
  Clock,
  Wallet,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Crown,
  KeyRound,
  Shield,
  CheckSquare,
  Square,
  Info,
} from 'lucide-react';
import type { TeacherSettings } from '../../types';
import type { HrAuditLog, HrDepartment, HrLang } from '../../types/hr';
import { hasHrSubPermission, type HrActorContext } from '../../services/hrAccessGuard';
import {
  createDepartment,
  getDepartments,
  getHrAuditLogs,
  updateDepartment,
} from '../../services/hrService';
import { getStaffMembers, updateTeacherSettings } from '../../services/dataService';
import { APP_PERMISSIONS, STANDARD_NON_HR_PERMISSION_KEYS } from '../../constants/permissions';
import { WEEKDAY_DISPLAY_ORDER_AR } from '../../services/hrCalculations';
import { showAppConfirm, showAppToast } from '../../services/appDialogService';
import { sound } from '../../services/soundService';
import { formatMoney, HrEmptyState, HrErrorBanner, HrLoadingState } from './HrSharedUi';
import { getHrText } from './hrI18n';

interface HrDepartmentsTabProps {
  actor: HrActorContext;
  currency: string;
  lang: HrLang;
  teacher?: TeacherSettings;
  onSettingsUpdated?: () => void;
  onSelectDepartmentEmployees: (deptId: number) => void;
}

export const HrDepartmentsTab: React.FC<HrDepartmentsTabProps> = ({
  actor,
  currency,
  lang,
  teacher,
  onSettingsUpdated,
  onSelectDepartmentEmployees,
}) => {
  const t = getHrText(lang);
  const canManage = hasHrSubPermission(actor, 'hr_manage_departments');
  const canSeePayroll =
    hasHrSubPermission(actor, 'hr_view_payroll') || hasHrSubPermission(actor, 'hr_manage_departments');

  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [showInactive, setShowInactive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Admin Password state (Admin-only card) — never prefill stored password/hash
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [savingAdminPassword, setSavingAdminPassword] = useState(false);
  const adminHasPassword = Boolean(teacher?.app_password && teacher.app_password.trim() !== '');

  // Add/Edit Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<HrDepartment | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [workDays, setWorkDays] = useState<string[]>([
    'السبت',
    'الأحد',
    'الاثنين',
    'الثلاثاء',
    'الأربعاء',
    'الخميس',
  ]);
  const [startTime, setStartTime] = useState('15:00');
  const [endTime, setEndTime] = useState('21:00');
  const [graceMinutes, setGraceMinutes] = useState('10');
  const [defaultSalary, setDefaultSalary] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [removeDeptPassword, setRemoveDeptPassword] = useState(false);
  const [showDeptPassword, setShowDeptPassword] = useState(false);
  const [loginPermissions, setLoginPermissions] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Audit Log modal
  const [auditDept, setAuditDept] = useState<HrDepartment | null>(null);
  const [auditLogs, setAuditLogs] = useState<HrAuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadDepartments = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const list = await getDepartments(actor, { includeInactive: showInactive });
      setDepartments(list);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل الأقسام.');
    } finally {
      setLoading(false);
    }
  }, [actor, showInactive]);

  useEffect(() => {
    void loadDepartments();
  }, [loadDepartments]);

  const handleSaveAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = adminPasswordInput.trim();
    if (!cleaned) {
      showAppToast(
        adminHasPassword
          ? 'اكتب كلمة مرور جديدة لتغييرها، أو اضغط زر إزالة لإلغائها.'
          : 'اكتب كلمة مرور جديدة أولاً.',
        'info'
      );
      return;
    }
    try {
      setSavingAdminPassword(true);
      await updateTeacherSettings({ app_password: cleaned });
      setAdminPasswordInput('');
      setShowAdminPassword(false);
      sound.playSuccessSound();
      showAppToast('تم حفظ وتشفير كلمة مرور دخول الأدمن بنجاح.', 'success');
      onSettingsUpdated?.();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر حفظ كلمة مرور الأدمن.', 'error');
    } finally {
      setSavingAdminPassword(false);
    }
  };

  const handleRemoveAdminPassword = async () => {
    const ok = await showAppConfirm(
      'هل تريد إزالة كلمة مرور دخول الأدمن؟ سيتم الدخول مباشرة لحساب الأدمن دون كلمة مرور.',
      { title: 'إزالة كلمة مرور الأدمن', variant: 'warning' }
    );
    if (!ok) return;
    try {
      setSavingAdminPassword(true);
      await updateTeacherSettings({ app_password: '' });
      setAdminPasswordInput('');
      setShowAdminPassword(false);
      sound.playSuccessSound();
      showAppToast('تم إزالة كلمة مرور دخول الأدمن.', 'success');
      onSettingsUpdated?.();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر إزالة كلمة مرور الأدمن.', 'error');
    } finally {
      setSavingAdminPassword(false);
    }
  };

  const openAdd = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setWorkDays(['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس']);
    setStartTime('15:00');
    setEndTime('21:00');
    setGraceMinutes('10');
    setDefaultSalary('');
    setLoginPassword('');
    setRemoveDeptPassword(false);
    setShowDeptPassword(false);
    setLoginPermissions([]);
    setReason('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEdit = (dept: HrDepartment) => {
    setEditing(dept);
    setName(dept.name);
    setDescription(dept.description || '');
    setWorkDays([...dept.work_days]);
    setStartTime(dept.start_time);
    setEndTime(dept.end_time);
    setGraceMinutes(String(dept.grace_minutes));
    setDefaultSalary(dept.default_monthly_salary !== null ? String(dept.default_monthly_salary) : '');
    setLoginPassword('');
    setRemoveDeptPassword(false);
    setShowDeptPassword(false);
    setLoginPermissions(Array.isArray(dept.login_permissions) ? [...dept.login_permissions] : []);
    setReason('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const toggleWorkDay = (day: string) => {
    setWorkDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const togglePermission = (key: string) => {
    setLoginPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    try {
      setSaving(true);
      const parsedSalary = defaultSalary.trim() === '' ? null : Number(defaultSalary);
      const cleanedPassword = loginPassword.trim();
      if (editing) {
        const nextLoginPassword = removeDeptPassword
          ? null
          : cleanedPassword !== ''
            ? cleanedPassword
            : undefined;
        await updateDepartment(actor, editing.id, {
          name,
          description,
          work_days: workDays,
          start_time: startTime,
          end_time: endTime,
          grace_minutes: Number(graceMinutes),
          lateness_method: 'from_start',
          default_monthly_salary: parsedSalary,
          login_password: nextLoginPassword,
          login_permissions: loginPermissions,
          reason: reason.trim() || undefined,
        });
        sound.playSuccessSound();
        showAppToast('تم تحديث إعدادات القسم وكلمة المرور والصلاحيات بنجاح.', 'success');
      } else {
        await createDepartment(actor, {
          name,
          description,
          work_days: workDays,
          start_time: startTime,
          end_time: endTime,
          grace_minutes: Number(graceMinutes),
          lateness_method: 'from_start',
          default_monthly_salary: parsedSalary,
          login_password: cleanedPassword || null,
          login_permissions: loginPermissions,
        });
        sound.playAddSound();
        showAppToast('تم إنشاء القسم الجديد وحفظ قواعد الدخول والصلاحيات بنجاح.', 'success');
      }
      setIsModalOpen(false);
      await Promise.all([loadDepartments(), getStaffMembers().catch(() => [])]);
      onSettingsUpdated?.();
    } catch (err: any) {
      setFormError(err?.message || 'حدث خطأ أثناء حفظ القسم.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (dept: HrDepartment) => {
    const nextState = !dept.is_active;
    const ok = await showAppConfirm(
      nextState
        ? `هل تريد إعادة تفعيل قسم "${dept.name}"؟`
        : `هل تريد تعطيل قسم "${dept.name}"؟ لن تُحذف أي بيانات أو سجلات تاريخية، وسيتوقف دخول القسم للبرنامج مؤقتًا.`,
      { title: nextState ? 'تفعيل القسم' : 'تعطيل القسم', variant: 'warning' }
    );
    if (!ok) return;
    try {
      await updateDepartment(actor, dept.id, { is_active: nextState });
      showAppToast(nextState ? 'تم تفعيل القسم.' : 'تم تعطيل القسم.', 'success');
      await Promise.all([loadDepartments(), getStaffMembers().catch(() => [])]);
      onSettingsUpdated?.();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تغيير حالة القسم.', 'error');
    }
  };

  const openAudit = async (dept: HrDepartment) => {
    setAuditDept(dept);
    setAuditLoading(true);
    try {
      const logs = await getHrAuditLogs(actor, { departmentId: dept.id, limit: 60 });
      setAuditLogs(logs);
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تحميل سجل التعديلات.', 'error');
    } finally {
      setAuditLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Admin Dedicated Password Card (Admin-only) */}
      {actor.isAdmin && teacher && (
        <form
          onSubmit={handleSaveAdminPassword}
          className="bg-gradient-to-l from-amber-50/90 via-white to-white dark:from-amber-950/30 dark:via-slate-900 dark:to-slate-900 rounded-3xl border border-amber-200/80 dark:border-amber-800/50 p-4 sm:p-5 shadow-sm"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-400/90 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
                <Crown className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    كلمة مرور دخول الأدمن (المستر: {teacher.teacher_name})
                  </h2>
                  {teacher.app_password?.trim() ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-700">
                      <Lock className="w-3 h-3" />
                      <span>مفعّلة</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                      <Unlock className="w-3 h-3" />
                      <span>غير محددة</span>
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  تحمي دخول الإدارة الكاملة عند فتح التطبيق
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:min-w-[360px]">
              <div className="relative flex-1">
                <KeyRound className="w-4 h-4 absolute right-3 top-3 text-amber-600 pointer-events-none" />
                <input
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  type={showAdminPassword ? 'text' : 'password'}
                  dir="ltr"
                  value={adminPasswordInput}
                  onChange={(e) => setAdminPasswordInput(e.target.value)}
                  placeholder={
                    adminHasPassword
                      ? 'اكتب باسورد جديد لتغييره...'
                      : 'اكتب باسورد الأدمن...'
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pr-9 pl-10 text-xs font-bold text-left text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword((v) => !v)}
                  className="absolute left-2.5 top-2.5 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  title={showAdminPassword ? 'إخفاء' : 'إظهار'}
                >
                  {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={savingAdminPassword}
                className="min-h-[42px] px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs shadow-sm transition active:scale-95 whitespace-nowrap disabled:opacity-50"
              >
                {savingAdminPassword
                  ? 'جاري الحفظ...'
                  : adminHasPassword
                    ? 'تغيير الباسورد'
                    : 'حفظ باسورد الأدمن'}
              </button>
              {adminHasPassword && (
                <button
                  type="button"
                  disabled={savingAdminPassword}
                  onClick={() => void handleRemoveAdminPassword()}
                  className="min-h-[42px] px-3 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 font-bold text-xs hover:bg-red-100 dark:hover:bg-red-950/70 transition whitespace-nowrap disabled:opacity-50"
                >
                  إزالة
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer min-h-[40px]">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="w-4 h-4 rounded accent-teal-700"
          />
          <span>إظهار الأقسام المعطلة</span>
        </label>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold shadow-sm transition active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة قسم جديد</span>
          </button>
        )}
      </div>

      {error && <HrErrorBanner message={error} onRetry={() => void loadDepartments()} />}

      {loading ? (
        <HrLoadingState label={t.common.loading} />
      ) : departments.length === 0 ? (
        <HrEmptyState
          title="لا توجد أقسام عمل مسجلة بعد"
          description="أضف أقسام العمل مثل: قسم الحصص، الاستقبال، الإدارة، النظافة، الأمن، أو الحسابات. يمكنك تحديد مواعيد العمل وكلمة مرور موحدة وصلاحيات الدخول لكل قسم."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {departments.map((dept) => {
            const hasPassword = Boolean(dept.has_login_password);
            const permsCount = Array.isArray(dept.login_permissions) ? dept.login_permissions.length : 0;

            return (
              <div
                key={dept.id}
                className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border transition space-y-3 ${
                  dept.is_active
                    ? 'border-slate-200 dark:border-slate-800'
                    : 'border-slate-200/70 dark:border-slate-800/70 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white break-words">
                      {dept.name}
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                      <span
                        className={
                          dept.is_active
                            ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                            : 'text-red-600 dark:text-red-400 font-bold'
                        }
                      >
                        {dept.is_active ? t.common.active : t.common.inactive}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {dept.active_employee_count ?? 0} موظف نشط
                      </span>
                    </div>
                  </div>
                </div>

                {/* Access / Password / Permissions Summary */}
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  {hasPassword ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
                      <Lock className="w-3 h-3" />
                      <span>محمي بكلمة مرور</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700">
                      <Unlock className="w-3 h-3" />
                      <span>بدون كلمة مرور</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/60 tabular-nums">
                    <Shield className="w-3 h-3" />
                    <span>{permsCount} صلاحية</span>
                  </span>
                </div>

                {dept.description && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {dept.description}
                  </p>
                )}

                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    <span className="tabular-nums" dir="ltr">
                      {dept.start_time} - {dept.end_time}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>سماح {dept.grace_minutes} د</span>
                    <span aria-hidden="true">·</span>
                    <span>التأخير من بداية الدوام</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {dept.work_days.join(' · ')}
                  </div>
                  {canSeePayroll && (
                    <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                      <Wallet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>
                        الراتب الافتراضي:{' '}
                        {dept.default_monthly_salary !== null
                          ? formatMoney(dept.default_monthly_salary, currency)
                          : 'غير محدد'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => onSelectDepartmentEmployees(dept.id)}
                    className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>الموظفون</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void openAudit(dept)}
                    className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>{t.common.auditLog}</span>
                  </button>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(dept)}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 text-teal-800 dark:text-teal-300 text-xs font-bold transition"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>{t.common.edit}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(dept)}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-slate-700 dark:text-slate-300 text-xs font-bold transition"
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{dept.is_active ? 'تعطيل' : 'تفعيل'}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {editing ? `تعديل قسم: ${editing.name}` : 'إضافة قسم عمل جديد'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  حدد مواعيد العمل وكلمة المرور الموحدة وصلاحيات الدخول لأعضاء القسم
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {formError && <HrErrorBanner message={formError} />}

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اسم القسم *
                  </label>
                  <input
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: قسم الحصص، الاستقبال، الأمن..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    الوصف (اختياري)
                  </label>
                  <input
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    أيام العمل الأسبوعية *
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAY_DISPLAY_ORDER_AR.map((day) => {
                      const selected = workDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => toggleWorkDay(day)}
                          className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border transition ${
                            selected
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      بداية الدوام
                    </label>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      نهاية الدوام
                    </label>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      فترة السماح (دقائق)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={240}
                      inputMode="numeric"
                      value={graceMinutes}
                      onChange={(e) => setGraceMinutes(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      الراتب الافتراضي ({currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      value={defaultSalary}
                      onChange={(e) => setDefaultSalary(e.target.value)}
                      placeholder="3000"
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>

                {/* Informative note for direct lateness rule */}
                <div className="flex items-start gap-2 p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/60 text-[11px] text-sky-900 dark:text-sky-200 leading-relaxed">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                  <span>
                    يُحتسب التأخير تلقائيًا من وقت بداية الدوام مباشرة بعد تجاوز فترة السماح إن وجدت (مثال: بداية 3:00 مع سماح 10 د وحضور 3:15 = 15 دقيقة تأخير).
                  </span>
                </div>

                {/* Shared Department Password */}
                <div className="p-3.5 rounded-2xl bg-teal-50/60 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/60 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-extrabold text-teal-900 dark:text-teal-200">
                    <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span>كلمة مرور دخول القسم (موحدة لجميع أعضاء القسم)</span>
                  </label>
                  <div className="relative">
                    <input
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      type={showDeptPassword ? 'text' : 'password'}
                      dir="ltr"
                      disabled={removeDeptPassword}
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        if (removeDeptPassword && e.target.value) setRemoveDeptPassword(false);
                      }}
                      placeholder={
                        editing?.has_login_password
                          ? 'اتركه فارغًا للإبقاء على كلمة المرور الحالية...'
                          : 'اتركه فارغًا إذا كان القسم بدون كلمة مرور...'
                      }
                      className="w-full min-h-[44px] rounded-xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 pr-3.5 pl-11 text-sm font-bold text-left text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-none disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDeptPassword((v) => !v)}
                      className="absolute left-3 top-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      title={showDeptPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    >
                      {showDeptPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {editing?.has_login_password && (
                    <label className="inline-flex items-center gap-2 text-[11px] font-bold text-red-700 dark:text-red-300 cursor-pointer pt-0.5">
                      <input
                        type="checkbox"
                        checked={removeDeptPassword}
                        onChange={(e) => {
                          setRemoveDeptPassword(e.target.checked);
                          if (e.target.checked) setLoginPassword('');
                        }}
                        className="w-3.5 h-3.5 accent-red-600 rounded"
                      />
                      <span>إزالة كلمة المرور الحالية وجعل القسم مفتوحًا بدون باسورد</span>
                    </label>
                  )}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    أي موظف داخل هذا القسم يستخدم نفس كلمة المرور هذه لفتح البرنامج بالصلاحيات المحددة أدناه.
                  </p>
                </div>

                {/* Department Permissions Checklist */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                        صلاحيات القسم داخل البرنامج
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        حدد الأقسام المتاحة لأعضاء هذا القسم عند تسجيل الدخول
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setLoginPermissions([...STANDARD_NON_HR_PERMISSION_KEYS])}
                        className="min-h-[34px] px-2.5 rounded-lg bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 text-[11px] font-bold hover:bg-teal-200 transition"
                      >
                        تحديد الكل (الأساسية فقط)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLoginPermissions([])}
                        className="min-h-[34px] px-2.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold hover:bg-slate-300 transition"
                      >
                        إلغاء الكل
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {APP_PERMISSIONS.filter((perm) => !perm.sensitiveHr).map((perm) => {
                      const checked = loginPermissions.includes(perm.key);
                      return (
                        <button
                          key={perm.key}
                          type="button"
                          onClick={() => togglePermission(perm.key)}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-right transition ${
                            checked
                              ? 'bg-teal-50/80 dark:bg-teal-950/40 border-teal-500 text-slate-900 dark:text-white'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                          }`}
                        >
                          <div className="mt-0.5 shrink-0 text-teal-700 dark:text-teal-400">
                            {checked ? (
                              <CheckSquare className="w-4 h-4" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold">{perm.label}</div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                              {perm.description}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Visually separated sensitive HR & Payroll permissions */}
                  <div className="mt-3 pt-3 border-t border-amber-300/70 dark:border-amber-800/70 space-y-2.5">
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800">
                      <div className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                        صلاحيات حساسة: إدارة الأقسام والموظفين والرواتب
                      </div>
                      <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5 leading-snug">
                        لا تُمنح هذه الصلاحيات تلقائيًا عند الضغط على «تحديد الكل»، ويجب اختيار كل صلاحية يدويًا للمسؤولين المصرح لهم فقط.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {APP_PERMISSIONS.filter((perm) => perm.sensitiveHr).map((perm) => {
                        const checked = loginPermissions.includes(perm.key);
                        return (
                          <button
                            key={perm.key}
                            type="button"
                            onClick={() => togglePermission(perm.key)}
                            className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-right transition ${
                              checked
                                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-500 text-slate-900 dark:text-white'
                                : 'bg-white dark:bg-slate-900 border-amber-200/80 dark:border-amber-900/60 text-slate-600 dark:text-slate-400 hover:border-amber-400'
                            }`}
                          >
                            <div className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-400">
                              {checked ? (
                                <CheckSquare className="w-4 h-4" />
                              ) : (
                                <Square className="w-4 h-4 text-amber-500/70" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold">{perm.label}</div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                                {perm.description}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {editing && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      سبب التعديل (يُسجل في التدقيق)
                    </label>
                    <input
                      type="text"
                      inputMode="text"
                      autoComplete="off"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="مثال: تعديل مواعيد الموسم الدراسي أو تحديث الصلاحيات"
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {saving ? '...' : t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audit Log Modal */}
      {auditDept && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4"
          onClick={() => setAuditDept(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[85vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl"
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {t.common.auditLog}: {auditDept.name}
              </h3>
              <button
                type="button"
                onClick={() => setAuditDept(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5">
              {auditLoading ? (
                <HrLoadingState />
              ) : auditLogs.length === 0 ? (
                <HrEmptyState title={t.common.noData} />
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-800 dark:text-slate-100">
                      <span>
                        {log.entity_type} · {log.action_type}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {log.created_at}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {log.actor_user_id}
                      {log.reason ? ` · ${log.reason}` : ''}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
