/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Employees Management Tab: CRUD, search/filter, transfer preserving membership history,
 * deactivate/reactivate, and Employee Profile modal (Overview, Memberships, Salary History, Monthly Stats).
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  Search,
  Edit2,
  ArrowLeftRight,
  Power,
  UserCircle2,
  X,
  Phone,
  Wallet,
} from 'lucide-react';
import type {
  HrDepartment,
  HrEmployee,
  HrEmployeeProfile,
  HrLang,
  HrMonthlyEmployeeStats,
} from '../../types/hr';
import { hasHrSubPermission, type HrActorContext } from '../../services/hrAccessGuard';
import {
  addEmployeeSalaryChange,
  createEmployee,
  getDepartments,
  getEmployeeMonthlyStats,
  getEmployeeProfile,
  getEmployees,
  setEmployeeActiveStatus,
  transferEmployeeToDepartment,
  updateEmployee,
} from '../../services/hrService';
import { formatLocalDate, formatLocalPayrollMonth } from '../../services/hrDateUtils';
import { showAppConfirm, showAppToast } from '../../services/appDialogService';
import { formatMoney, HrEmptyState, HrErrorBanner, HrLoadingState } from './HrSharedUi';
import { HrMonthPicker } from './HrMonthPicker';
import { ModernSelect } from '../common/ModernSelect';
import { getHrText } from './hrI18n';

interface HrEmployeesTabProps {
  actor: HrActorContext;
  currency: string;
  lang: HrLang;
  initialDepartmentId?: number | null;
}

export const HrEmployeesTab: React.FC<HrEmployeesTabProps> = ({
  actor,
  currency,
  lang,
  initialDepartmentId,
}) => {
  const t = getHrText(lang);
  const canManage = hasHrSubPermission(actor, 'hr_manage_employees');
  const canEditSalary = hasHrSubPermission(actor, 'hr_edit_payroll');
  const canViewSalary =
    hasHrSubPermission(actor, 'hr_view_payroll') || canEditSalary || hasHrSubPermission(actor, 'hr_approve_payroll');

  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [filterDeptId, setFilterDeptId] = useState<string>(initialDepartmentId ? String(initialDepartmentId) : 'all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'inactive'>('active');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add/Edit Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<HrEmployee | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [joinedAt, setJoinedAt] = useState(formatLocalDate());
  const [monthlySalary, setMonthlySalary] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Transfer Modal
  const [transferEmp, setTransferEmp] = useState<HrEmployee | null>(null);
  const [toDeptId, setToDeptId] = useState('');
  const [transferDate, setTransferDate] = useState(formatLocalDate());
  const [transferSalary, setTransferSalary] = useState('');
  const [transferReason, setTransferReason] = useState('');

  // Reactivation Modal (required when employee has no active department membership)
  const [reactivateEmp, setReactivateEmp] = useState<HrEmployee | null>(null);
  const [reactivateDeptId, setReactivateDeptId] = useState('');
  const [reactivateDate, setReactivateDate] = useState(formatLocalDate());
  const [reactivateSalary, setReactivateSalary] = useState('');
  const [reactivateReason, setReactivateReason] = useState('');
  const [reactivating, setReactivating] = useState(false);

  // Profile Modal
  const [profile, setProfile] = useState<HrEmployeeProfile | null>(null);
  const [profileTab, setProfileTab] = useState<'info' | 'memberships' | 'salaries' | 'stats'>('info');
  const [statsMonth, setStatsMonth] = useState(formatLocalPayrollMonth());
  const [monthlyStats, setMonthlyStats] = useState<HrMonthlyEmployeeStats | null>(null);
  const [newSalary, setNewSalary] = useState('');
  const [salaryEffectiveFrom, setSalaryEffectiveFrom] = useState(formatLocalDate());
  const [salaryReason, setSalaryReason] = useState('');

  useEffect(() => {
    if (initialDepartmentId) setFilterDeptId(String(initialDepartmentId));
  }, [initialDepartmentId]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [depts, emps] = await Promise.all([
        getDepartments(actor, { includeInactive: true }),
        getEmployees(actor, {
          departmentId: filterDeptId === 'all' ? null : Number(filterDeptId),
          status: filterStatus,
          search,
        }),
      ]);
      setDepartments(depts);
      setEmployees(emps);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل الموظفين.');
    } finally {
      setLoading(false);
    }
  }, [actor, filterDeptId, filterStatus, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeDepartments = departments.filter((d) => d.is_active);

  const openAdd = () => {
    const defaultDept = activeDepartments[0];
    setEditing(null);
    setFullName('');
    setPhone('');
    setRoleTitle('');
    setDepartmentId(defaultDept ? String(defaultDept.id) : '');
    setJoinedAt(formatLocalDate());
    setMonthlySalary(defaultDept?.default_monthly_salary != null ? String(defaultDept.default_monthly_salary) : '');
    setNotes('');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEdit = (emp: HrEmployee) => {
    setEditing(emp);
    setFullName(emp.full_name);
    setPhone(emp.phone || '');
    setRoleTitle(emp.role_title || '');
    setDepartmentId(emp.active_department_id ? String(emp.active_department_id) : '');
    setJoinedAt(emp.joined_at || formatLocalDate());
    setMonthlySalary(emp.current_salary != null ? String(emp.current_salary) : '');
    setNotes(emp.notes || '');
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleDeptChangeInForm = (deptIdStr: string) => {
    setDepartmentId(deptIdStr);
    if (!editing) {
      const d = departments.find((x) => String(x.id) === deptIdStr);
      if (d?.default_monthly_salary != null) {
        setMonthlySalary(String(d.default_monthly_salary));
      }
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    try {
      setSaving(true);
      if (editing) {
        await updateEmployee(actor, editing.id, {
          full_name: fullName,
          phone,
          role_title: roleTitle,
          notes,
        });
        showAppToast('تم تحديث بيانات الموظف بنجاح.', 'success');
      } else {
        if (!departmentId) {
          setFormError('يرجى اختيار القسم.');
          return;
        }
        await createEmployee(actor, {
          full_name: fullName,
          phone,
          role_title: roleTitle,
          department_id: Number(departmentId),
          joined_at: joinedAt,
          monthly_salary: monthlySalary.trim() === '' ? null : Number(monthlySalary),
          notes,
        });
        showAppToast('تم إضافة الموظف بنجاح.', 'success');
      }
      setIsFormOpen(false);
      await loadData();
    } catch (err: any) {
      setFormError(err?.message || 'حدث خطأ أثناء الحفظ.');
    } finally {
      setSaving(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferEmp || !toDeptId) return;
    try {
      await transferEmployeeToDepartment(actor, {
        employee_id: transferEmp.id,
        to_department_id: Number(toDeptId),
        transfer_date: transferDate,
        new_monthly_salary: transferSalary.trim() === '' ? null : Number(transferSalary),
        reason: transferReason,
      });
      showAppToast('تم نقل الموظف مع الاحتفاظ بسجل العضوية السابق.', 'success');
      setTransferEmp(null);
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر نقل الموظف.', 'error');
    }
  };

  const handleToggleActive = async (emp: HrEmployee) => {
    const next = !emp.is_active;
    if (next && !emp.active_department_id) {
      if (activeDepartments.length === 0) {
        showAppToast('لا توجد أقسام نشطة متاحة لإعادة تفعيل الموظف. فعّل قسمًا أو أنشئ قسمًا جديدًا أولًا.', 'error');
        return;
      }
      setReactivateEmp(emp);
      setReactivateDeptId('');
      setReactivateDate(formatLocalDate());
      setReactivateSalary('');
      setReactivateReason('');
      return;
    }

    const ok = await showAppConfirm(
      next
        ? `هل تريد إعادة تفعيل الموظف "${emp.full_name}"؟`
        : `هل تريد إيقاف الموظف "${emp.full_name}"؟ لن تُحذف بياناته أو تاريخ حضوره ورواتبه.`,
      { title: next ? 'تفعيل موظف' : 'إيقاف موظف', variant: 'warning' }
    );
    if (!ok) return;
    try {
      await setEmployeeActiveStatus(actor, emp.id, next);
      showAppToast(next ? 'تم تفعيل الموظف.' : 'تم إيقاف الموظف.', 'success');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تحديث الحالة.', 'error');
    }
  };

  const handleReactivateDeptChange = (deptIdStr: string) => {
    setReactivateDeptId(deptIdStr);
    const dept = activeDepartments.find((d) => String(d.id) === deptIdStr);
    if (dept && dept.default_monthly_salary !== null && reactivateSalary.trim() === '') {
      setReactivateSalary(String(dept.default_monthly_salary));
    }
  };

  const handleConfirmReactivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reactivateEmp) return;
    if (!reactivateDeptId) {
      showAppToast('يجب تحديد القسم المطلوب قبل إعادة تفعيل الموظف.', 'error');
      return;
    }
    try {
      setReactivating(true);
      await setEmployeeActiveStatus(
        actor,
        reactivateEmp.id,
        true,
        reactivateDate,
        reactivateReason.trim() || undefined,
        {
          departmentId: Number(reactivateDeptId),
          monthlySalary: reactivateSalary.trim() === '' ? null : Number(reactivateSalary),
        }
      );
      showAppToast('تمت إعادة تفعيل الموظف وإنشاء عضوية جديدة مع الحفاظ على السجل السابق.', 'success');
      setReactivateEmp(null);
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر إعادة تفعيل الموظف.', 'error');
    } finally {
      setReactivating(false);
    }
  };

  const openProfile = async (empId: number) => {
    try {
      const p = await getEmployeeProfile(actor, empId);
      setProfile(p);
      setProfileTab('info');
      setNewSalary('');
      setSalaryReason('');
      setSalaryEffectiveFrom(formatLocalDate());
      const deptId = p.employee.active_department_id ?? p.memberships[0]?.department_id;
      if (deptId) {
        const s = await getEmployeeMonthlyStats(actor, empId, deptId, statsMonth);
        setMonthlyStats(s);
      } else {
        setMonthlyStats(null);
      }
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر فتح ملف الموظف.', 'error');
    }
  };

  const refreshProfileStats = async (monthVal: string) => {
    setStatsMonth(monthVal);
    if (!profile) return;
    const deptId = profile.employee.active_department_id ?? profile.memberships[0]?.department_id;
    if (!deptId) return;
    try {
      const s = await getEmployeeMonthlyStats(actor, profile.employee.id, deptId, monthVal);
      setMonthlyStats(s);
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر حساب الإحصائيات.', 'error');
    }
  };

  const handleAddSalaryChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !profile.employee.active_department_id) return;
    try {
      await addEmployeeSalaryChange(actor, {
        employee_id: profile.employee.id,
        department_id: profile.employee.active_department_id,
        monthly_salary: Number(newSalary),
        effective_from: salaryEffectiveFrom,
        change_reason: salaryReason,
      });
      showAppToast('تم تسجيل تغيير الراتب بداية من التاريخ المحدد دون المساس بالشهور السابقة.', 'success');
      const updated = await getEmployeeProfile(actor, profile.employee.id);
      setProfile(updated);
      setNewSalary('');
      setSalaryReason('');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تسجيل الراتب الجديد.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-3.5" />
            <input
              type="search"
              inputMode="search"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'ar' ? 'ابحث بالاسم أو الهاتف...' : 'Search name or phone...'}
              className="w-full min-h-[44px] ps-9 pe-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <ModernSelect
            value={filterDeptId}
            onChange={setFilterDeptId}
            title="تصفية حسب القسم"
            placeholder={t.common.allDepartments}
            triggerClassName="min-h-[44px] text-sm font-semibold"
            options={[
              { value: 'all', label: t.common.allDepartments },
              ...departments.map((d) => ({
                value: String(d.id),
                label: `${d.name} (${d.active_employee_count ?? 0})`,
              })),
            ]}
          />

          <ModernSelect
            value={filterStatus}
            onChange={(val) => setFilterStatus(val as 'all' | 'active' | 'inactive')}
            title="تصفية حسب الحالة"
            triggerClassName="min-h-[44px] text-sm font-semibold"
            options={[
              { value: 'active', label: t.common.active },
              { value: 'inactive', label: t.common.inactive },
              { value: 'all', label: t.common.all },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
            {lang === 'ar' ? `عدد النتائج: ${employees.length}` : `Results: ${employees.length}`}
          </span>
          {canManage && activeDepartments.length > 0 && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إضافة موظف' : 'Add Employee'}</span>
            </button>
          )}
        </div>
      </div>

      {error && <HrErrorBanner message={error} onRetry={() => void loadData()} />}

      {loading ? (
        <HrLoadingState label={t.common.loading} />
      ) : employees.length === 0 ? (
        <HrEmptyState
          title={lang === 'ar' ? 'لا يوجد موظفون مطابقون للبحث' : 'No matching employees'}
          description={
            activeDepartments.length === 0
              ? lang === 'ar'
                ? 'أضف قسم عمل أولًا ثم أضف الموظفين بداخله.'
                : 'Add a department first before adding employees.'
              : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {employees.map((emp) => (
            <div
              key={emp.id}
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white break-words">
                    {emp.full_name}
                  </h4>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span>{emp.active_department_name || (lang === 'ar' ? 'بدون قسم نشط' : 'No active dept')}</span>
                    {emp.role_title && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{emp.role_title}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className={emp.is_active ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-red-600 font-bold'}>
                      {emp.is_active ? t.common.active : t.common.inactive}
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-3">
                {emp.phone && (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums" dir="ltr">
                    <Phone className="w-3.5 h-3.5 text-teal-600" />
                    {emp.phone}
                  </span>
                )}
                {canViewSalary && emp.current_salary !== null && (
                  <span className="inline-flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    <Wallet className="w-3.5 h-3.5 text-emerald-600" />
                    {formatMoney(emp.current_salary, currency)}
                  </span>
                )}
                {emp.joined_at && (
                  <span className="text-slate-500 tabular-nums">
                    {lang === 'ar' ? `انضم: ${emp.joined_at}` : `Joined: ${emp.joined_at}`}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => void openProfile(emp.id)}
                  className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 text-xs font-bold"
                >
                  <UserCircle2 className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'الملف والإحصائيات' : 'Profile & Stats'}</span>
                </button>
                {canManage && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEdit(emp)}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>{t.common.edit}</span>
                    </button>
                    {emp.is_active && activeDepartments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setTransferEmp(emp);
                          const other = activeDepartments.find((d) => d.id !== emp.active_department_id);
                          setToDeptId(other ? String(other.id) : '');
                          setTransferSalary(other?.default_monthly_salary != null ? String(other.default_monthly_salary) : '');
                          setTransferDate(formatLocalDate());
                          setTransferReason('');
                        }}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'نقل' : 'Transfer'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(emp)}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{emp.is_active ? (lang === 'ar' ? 'إيقاف' : 'Deactivate') : (lang === 'ar' ? 'تفعيل' : 'Activate')}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add/Edit Employee Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={() => setIsFormOpen(false)}>
          <form
            onSubmit={handleSaveEmployee}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {editing ? (lang === 'ar' ? 'تعديل موظف' : 'Edit Employee') : (lang === 'ar' ? 'إضافة موظف جديد' : 'Add Employee')}
              </h3>
              <button type="button" onClick={() => setIsFormOpen(false)} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            {formError && <HrErrorBanner message={formError} />}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'الاسم الكامل *' : 'Full Name *'}
                </label>
                <input
                  type="text"
                  inputMode="text"
                  autoComplete="name"
                  autoCorrect="on"
                  autoCapitalize="words"
                  spellCheck={false}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'رقم الهاتف' : 'Phone'}
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'المسمى الوظيفي' : 'Role Title'}
                  </label>
                  <input
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              {!editing && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {t.common.department} *
                      </label>
                      <ModernSelect
                        value={departmentId}
                        onChange={handleDeptChangeInForm}
                        title="اختيار القسم"
                        placeholder="اختر القسم..."
                        triggerClassName="min-h-[44px] text-sm font-semibold"
                        options={activeDepartments.map((d) => ({
                          value: String(d.id),
                          label: d.name,
                        }))}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? 'تاريخ الانضمام *' : 'Join Date *'}
                      </label>
                      <input
                        type="date"
                        value={joinedAt}
                        onChange={(e) => setJoinedAt(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'ar' ? `الراتب الشهري الابتدائي (${currency})` : `Initial Monthly Salary (${currency})`}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      value={monthlySalary}
                      onChange={(e) => setMonthlySalary(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t.common.notes}
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm text-slate-900 dark:text-white resize-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setIsFormOpen(false)} className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
                {t.common.cancel}
              </button>
              <button type="submit" disabled={saving} className="min-h-[44px] px-5 rounded-xl bg-teal-700 text-white text-xs font-extrabold disabled:opacity-50">
                {saving ? '...' : t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Transfer Modal */}
      {transferEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={() => setTransferEmp(null)}>
          <form
            onSubmit={handleTransfer}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {lang === 'ar' ? `نقل الموظف: ${transferEmp.full_name}` : `Transfer: ${transferEmp.full_name}`}
              </h3>
              <button type="button" onClick={() => setTransferEmp(null)} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'القسم الجديد' : 'Target Department'}</label>
                <ModernSelect
                  value={toDeptId}
                  onChange={setToDeptId}
                  title="اختيار القسم الجديد"
                  placeholder="اختر القسم الجديد..."
                  triggerClassName="min-h-[44px] text-sm font-semibold"
                  options={activeDepartments
                    .filter((d) => d.id !== transferEmp.active_department_id)
                    .map((d) => ({
                      value: String(d.id),
                      label: d.name,
                    }))}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'تاريخ النقل' : 'Transfer Date'}</label>
                <input
                  type="date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? `الراتب في القسم الجديد (${currency})` : `New Salary (${currency})`}</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  value={transferSalary}
                  onChange={(e) => setTransferSalary(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t.common.reason}</label>
                <input
                  type="text"
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTransferEmp(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
                {t.common.cancel}
              </button>
              <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-teal-700 text-white text-xs font-extrabold">
                {t.common.confirm}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reactivate Employee Modal */}
      {reactivateEmp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3"
          onClick={() => !reactivating && setReactivateEmp(null)}
        >
          <form
            onSubmit={handleConfirmReactivate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? `إعادة تفعيل: ${reactivateEmp.full_name}`
                  : `Reactivate: ${reactivateEmp.full_name}`}
              </h3>
              <button
                type="button"
                disabled={reactivating}
                onClick={() => setReactivateEmp(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300 bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-800/60 rounded-xl p-3">
              {lang === 'ar'
                ? 'لا توجد عضوية قسم نشطة لهذا الموظف. اختر القسم المطلوب لإنشاء عضوية جديدة مع الاحتفاظ بكامل سجل العضويات السابقة.'
                : 'This employee has no active department membership. Select a department to create a new membership while preserving previous history.'}
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">
                  {lang === 'ar' ? 'القسم المطلوب *' : 'Target Department *'}
                </label>
                <ModernSelect
                  value={reactivateDeptId}
                  onChange={handleReactivateDeptChange}
                  title="اختيار القسم لإعادة التفعيل"
                  placeholder="اختر القسم النشط..."
                  triggerClassName="min-h-[44px] text-sm font-semibold"
                  options={activeDepartments.map((d) => ({
                    value: String(d.id),
                    label: d.name,
                  }))}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">
                  {lang === 'ar' ? 'تاريخ إعادة التفعيل' : 'Reactivation Date'}
                </label>
                <input
                  type="date"
                  value={reactivateDate}
                  onChange={(e) => setReactivateDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">
                  {lang === 'ar' ? `الراتب الشهري (${currency}) — اختياري` : `Monthly Salary (${currency}) — Optional`}
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  value={reactivateSalary}
                  onChange={(e) => setReactivateSalary(e.target.value)}
                  placeholder="اتركه فارغًا للاعتماد على السجل السابق أو الافتراضي"
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t.common.reason}</label>
                <input
                  type="text"
                  value={reactivateReason}
                  onChange={(e) => setReactivateReason(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={reactivating}
                onClick={() => setReactivateEmp(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={reactivating || !reactivateDeptId}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold"
              >
                {reactivating ? '...' : (lang === 'ar' ? 'تأكيد إعادة التفعيل' : 'Confirm Reactivation')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Employee Profile Modal */}
      {profile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={() => setProfile(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {profile.employee.full_name}
                </h3>
                <div className="text-xs text-slate-500">
                  {profile.employee.active_department_name || '—'} · {profile.employee.role_title || '—'}
                </div>
              </div>
              <button type="button" onClick={() => setProfile(null)} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-1 p-2 overflow-x-auto border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              {(
                [
                  { id: 'info', label: lang === 'ar' ? 'البيانات' : 'Overview' },
                  { id: 'memberships', label: lang === 'ar' ? 'سجل الأقسام' : 'Memberships' },
                  ...(canViewSalary ? [{ id: 'salaries', label: lang === 'ar' ? 'سجل الرواتب' : 'Salaries' }] : []),
                  { id: 'stats', label: lang === 'ar' ? 'الإحصائيات الشهرية' : 'Monthly Stats' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProfileTab(tab.id as any)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    profileTab === tab.id
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-4 overflow-y-auto space-y-4">
              {profileTab === 'info' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-slate-500">{lang === 'ar' ? 'الهاتف' : 'Phone'}</div>
                    <div className="font-bold mt-0.5 tabular-nums" dir="ltr">{profile.employee.phone || '—'}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-slate-500">{lang === 'ar' ? 'تاريخ الانضمام' : 'Join Date'}</div>
                    <div className="font-bold mt-0.5 tabular-nums">{profile.employee.joined_at || '—'}</div>
                  </div>
                  {canViewSalary && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-slate-500">{lang === 'ar' ? 'الراتب الحالي' : 'Current Salary'}</div>
                      <div className="font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                        {formatMoney(profile.employee.current_salary, currency)}
                      </div>
                    </div>
                  )}
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-slate-500">{lang === 'ar' ? 'الحالة' : 'Status'}</div>
                    <div className="font-bold mt-0.5">{profile.employee.is_active ? t.common.active : t.common.inactive}</div>
                  </div>
                  {profile.employee.notes && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 sm:col-span-2">
                      <div className="text-slate-500">{t.common.notes}</div>
                      <div className="mt-0.5">{profile.employee.notes}</div>
                    </div>
                  )}
                </div>
              )}

              {profileTab === 'memberships' && (
                <div className="space-y-2">
                  {profile.memberships.map((m) => (
                    <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs flex flex-wrap justify-between gap-2">
                      <span className="font-bold">{m.department_name}</span>
                      <span className="tabular-nums text-slate-500">
                        {m.joined_at} → {m.ended_at || (lang === 'ar' ? 'مستمر' : 'Active')} · {m.membership_status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {profileTab === 'salaries' && canViewSalary && (
                <div className="space-y-4">
                  {canEditSalary && profile.employee.active_department_id && (
                    <form onSubmit={handleAddSalaryChange} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                      <h4 className="text-xs font-extrabold">{lang === 'ar' ? 'تغيير الراتب بداية من تاريخ محدد' : 'Schedule Salary Change'}</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          required
                          placeholder={lang === 'ar' ? `الراتب الجديد (${currency})` : `New salary (${currency})`}
                          value={newSalary}
                          onChange={(e) => setNewSalary(e.target.value)}
                          className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs tabular-nums"
                        />
                        <input
                          type="date"
                          required
                          value={salaryEffectiveFrom}
                          onChange={(e) => setSalaryEffectiveFrom(e.target.value)}
                          className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs tabular-nums"
                        />
                      </div>
                      <input
                        type="text"
                        required
                        placeholder={lang === 'ar' ? 'سبب تغيير الراتب (إلزامي)' : 'Change reason (required)'}
                        value={salaryReason}
                        onChange={(e) => setSalaryReason(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                      />
                      <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-teal-700 text-white text-xs font-extrabold">
                        {lang === 'ar' ? 'حفظ الراتب الجديد' : 'Save New Salary'}
                      </button>
                    </form>
                  )}

                  <div className="space-y-2">
                    {profile.salary_history.map((s) => (
                      <div key={s.id} className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                        <div className="flex items-center justify-between font-extrabold tabular-nums">
                          <span className="text-emerald-700 dark:text-emerald-400">{formatMoney(s.monthly_salary, currency)}</span>
                          <span className="text-slate-500">
                            {s.effective_from} → {s.effective_to || (lang === 'ar' ? 'سارٍ' : 'Current')}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {s.department_name} · {s.change_reason || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {profileTab === 'stats' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">{t.common.month}:</label>
                    <HrMonthPicker
                      compact
                      value={statsMonth}
                      onChange={(next) => void refreshProfileStats(next)}
                      className="min-w-[200px]"
                    />
                  </div>
                  {monthlyStats ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-slate-500">{lang === 'ar' ? 'أيام العمل المقررة' : 'Scheduled Workdays'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.scheduled_work_days}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30">
                        <div className="text-emerald-700 dark:text-emerald-400">{lang === 'ar' ? 'أيام الحضور' : 'Present Days'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.present_days}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">
                        <div className="text-amber-700 dark:text-amber-400">{lang === 'ar' ? 'أيام التأخير' : 'Late Days'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.late_days}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">
                        <div className="text-amber-700 dark:text-amber-400">{lang === 'ar' ? 'إجمالي دقائق التأخير' : 'Total Late Minutes'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.total_late_minutes}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-red-50/70 dark:bg-red-950/30">
                        <div className="text-red-700 dark:text-red-400">{lang === 'ar' ? 'أيام الغياب' : 'Absent Days'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.absent_days}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30">
                        <div className="text-sky-700 dark:text-sky-400">{lang === 'ar' ? 'أيام الإجازة' : 'Leave Days'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.leave_days}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30">
                        <div className="text-indigo-700 dark:text-indigo-400">{lang === 'ar' ? 'أيام العطلات' : 'Holidays'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.holiday_days}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-slate-500">{lang === 'ar' ? 'أيام الراحة' : 'Rest Days'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.rest_days}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-slate-500">{lang === 'ar' ? 'لم تُسجل بعد' : 'Unrecorded'}</div>
                        <div className="text-lg font-extrabold tabular-nums mt-0.5">{monthlyStats.unrecorded_past_days}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-teal-50/80 dark:bg-teal-950/40 col-span-2 sm:col-span-3">
                        <div className="text-teal-800 dark:text-teal-300 font-bold">
                          {lang === 'ar' ? 'نسبة الحضور' : 'Attendance Rate'}
                        </div>
                        <div className="text-xl font-extrabold tabular-nums text-teal-800 dark:text-teal-300 mt-0.5">
                          {monthlyStats.attendance_rate_percent}%{' '}
                          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                            ({monthlyStats.attendance_numerator} / {monthlyStats.attendance_denominator}{' '}
                            {lang === 'ar' ? 'يوم عمل مسجل' : 'recorded workdays'})
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <HrEmptyState title={t.common.noData} />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
