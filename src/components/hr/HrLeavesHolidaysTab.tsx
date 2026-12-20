/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Leaves & Holidays Management Tab: multi-day employee leaves (with approve/reject)
 * and department-specific or global holidays. Neither is ever counted as absent.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Trash2, Check, X as XIcon } from 'lucide-react';
import type {
  HrDepartment,
  HrEmployee,
  HrHoliday,
  HrHolidayScope,
  HrLang,
  HrLeaveRecord,
  HrLeaveStatus,
  HrLeaveType,
} from '../../types/hr';
import { hasHrSubPermission, type HrActorContext } from '../../services/hrAccessGuard';
import {
  createHoliday,
  createLeaveRecord,
  decideLeaveRecord,
  deleteHoliday,
  getDepartments,
  getEmployees,
  getHolidays,
  getLeaveRecords,
} from '../../services/hrService';
import { formatLocalDate } from '../../services/hrDateUtils';
import { showAppConfirm, showAppToast } from '../../services/appDialogService';
import { HrEmptyState, HrErrorBanner, HrLoadingState } from './HrSharedUi';
import { ModernSelect } from '../common/ModernSelect';
import { getHrText } from './hrI18n';

interface HrLeavesHolidaysTabProps {
  actor: HrActorContext;
  lang: HrLang;
}

export const HrLeavesHolidaysTab: React.FC<HrLeavesHolidaysTabProps> = ({ actor, lang }) => {
  const t = getHrText(lang);
  const canRecordLeave =
    hasHrSubPermission(actor, 'hr_record_attendance') || hasHrSubPermission(actor, 'hr_edit_attendance');
  const canManageHolidays =
    hasHrSubPermission(actor, 'hr_edit_attendance') || hasHrSubPermission(actor, 'hr_manage_departments');

  const [section, setSection] = useState<'leaves' | 'holidays'>('leaves');
  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [leaves, setLeaves] = useState<HrLeaveRecord[]>([]);
  const [holidays, setHolidays] = useState<HrHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Leave form
  const [leaveEmployeeId, setLeaveEmployeeId] = useState('');
  const [leaveStart, setLeaveStart] = useState(formatLocalDate());
  const [leaveEnd, setLeaveEnd] = useState(formatLocalDate());
  const [leaveType, setLeaveType] = useState<HrLeaveType>('paid');
  const [leaveStatus, setLeaveStatus] = useState<HrLeaveStatus>('approved');
  const [leaveReason, setLeaveReason] = useState('');

  // Holiday form
  const [holTitle, setHolTitle] = useState('');
  const [holStart, setHolStart] = useState(formatLocalDate());
  const [holEnd, setHolEnd] = useState(formatLocalDate());
  const [holScope, setHolScope] = useState<HrHolidayScope>('all');
  const [holDeptId, setHolDeptId] = useState('');
  const [holNotes, setHolNotes] = useState('');

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [depts, emps, lv, hol] = await Promise.all([
        getDepartments(actor, { includeInactive: false }),
        getEmployees(actor, { status: 'active' }),
        getLeaveRecords(actor),
        getHolidays(actor),
      ]);
      setDepartments(depts);
      setEmployees(emps);
      setLeaves(lv);
      setHolidays(hol);
      if (emps.length > 0 && !leaveEmployeeId) setLeaveEmployeeId(String(emps[0].id));
      if (depts.length > 0 && !holDeptId) setHolDeptId(String(depts[0].id));
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل الإجازات والعطلات.');
    } finally {
      setLoading(false);
    }
  }, [actor, leaveEmployeeId, holDeptId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => String(x.id) === leaveEmployeeId);
    if (!emp || !emp.active_department_id) {
      showAppToast('يرجى اختيار موظف نشط مرتبط بقسم.', 'warning');
      return;
    }
    try {
      await createLeaveRecord(actor, {
        employee_id: emp.id,
        department_id: emp.active_department_id,
        start_date: leaveStart,
        end_date: leaveEnd,
        leave_type: leaveType,
        status: leaveStatus,
        reason: leaveReason,
      });
      showAppToast('تم تسجيل الإجازة بنجاح ولن تُحتسب أيامها غيابًا.', 'success');
      setLeaveReason('');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تسجيل الإجازة.', 'error');
    }
  };

  const handleDecideLeave = async (id: number, decision: 'approved' | 'rejected') => {
    try {
      await decideLeaveRecord(actor, id, decision);
      showAppToast(decision === 'approved' ? 'تم قبول الإجازة ومزامنتها مع الحضور.' : 'تم رفض الإجازة.', 'success');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تنفيذ القرار.', 'error');
    }
  };

  const handleCreateHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createHoliday(actor, {
        title: holTitle,
        start_date: holStart,
        end_date: holEnd,
        scope: holScope,
        department_id: holScope === 'department' ? Number(holDeptId) : null,
        notes: holNotes,
      });
      showAppToast('تم إضافة العطلة بنجاح.', 'success');
      setHolTitle('');
      setHolNotes('');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر إضافة العطلة.', 'error');
    }
  };

  const handleDeleteHoliday = async (h: HrHoliday) => {
    const ok = await showAppConfirm(`هل تريد حذف العطلة "${h.title}"؟`, {
      title: 'حذف عطلة',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      await deleteHoliday(actor, h.id);
      showAppToast('تم حذف العطلة.', 'success');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر حذف العطلة.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setSection('leaves')}
          className={`min-h-[40px] px-4 rounded-lg text-xs font-extrabold transition ${
            section === 'leaves' ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          {lang === 'ar' ? 'إجازات الموظفين' : 'Employee Leaves'}
        </button>
        <button
          type="button"
          onClick={() => setSection('holidays')}
          className={`min-h-[40px] px-4 rounded-lg text-xs font-extrabold transition ${
            section === 'holidays' ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          {lang === 'ar' ? 'العطلات الرسمية' : 'Official Holidays'}
        </button>
      </div>

      {error && <HrErrorBanner message={error} onRetry={() => void loadData()} />}

      {loading ? (
        <HrLoadingState label={t.common.loading} />
      ) : section === 'leaves' ? (
        <div className="space-y-4">
          {canRecordLeave && employees.length > 0 && (
            <form onSubmit={handleCreateLeave} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'تسجيل إجازة جديدة' : 'Record New Leave'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ModernSelect
                  value={leaveEmployeeId}
                  onChange={setLeaveEmployeeId}
                  title="اختيار الموظف"
                  placeholder="اختر الموظف..."
                  triggerClassName="min-h-[44px] text-sm font-semibold"
                  options={employees.map((emp) => ({
                    value: String(emp.id),
                    label: `${emp.full_name} (${emp.active_department_name || '—'})`,
                  }))}
                />
                <div className="grid grid-cols-2 gap-2">
                  <ModernSelect
                    value={leaveType}
                    onChange={(val) => setLeaveType(val as HrLeaveType)}
                    title="نوع الإجازة"
                    triggerClassName="min-h-[44px] text-xs font-bold"
                    options={[
                      { value: 'paid', label: t.leaveType.paid },
                      { value: 'unpaid', label: t.leaveType.unpaid },
                      { value: 'sick', label: t.leaveType.sick },
                      { value: 'annual', label: t.leaveType.annual },
                      { value: 'emergency', label: t.leaveType.emergency },
                    ]}
                  />
                  <ModernSelect
                    value={leaveStatus}
                    onChange={(val) => setLeaveStatus(val as HrLeaveStatus)}
                    title="حالة الإجازة"
                    triggerClassName="min-h-[44px] text-xs font-bold"
                    options={[
                      { value: 'approved', label: t.leaveStatus.approved },
                      { value: 'pending', label: t.leaveStatus.pending },
                    ]}
                  />
                </div>
                <input
                  type="date"
                  value={leaveStart}
                  onChange={(e) => setLeaveStart(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                />
                <input
                  type="date"
                  value={leaveEnd}
                  onChange={(e) => setLeaveEnd(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                />
              </div>
              <input
                type="text"
                required
                placeholder={lang === 'ar' ? 'سبب الإجازة *' : 'Leave reason *'}
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
              />
              <button type="submit" className="inline-flex items-center gap-1.5 min-h-[44px] px-5 rounded-xl bg-teal-700 text-white text-xs font-extrabold">
                <Plus className="w-4 h-4" />
                <span>{lang === 'ar' ? 'حفظ الإجازة' : 'Save Leave'}</span>
              </button>
            </form>
          )}

          {leaves.length === 0 ? (
            <HrEmptyState title={t.common.noData} />
          ) : (
            <div className="space-y-2.5">
              {leaves.map((l) => (
                <div key={l.id} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 text-xs">
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {l.employee_name} · <span className="text-slate-500 font-semibold">{l.department_name}</span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 tabular-nums">
                      {l.start_date} → {l.end_date} · {t.leaveType[l.leave_type]} ·{' '}
                      <span className={l.status === 'approved' ? 'text-emerald-700 dark:text-emerald-400 font-bold' : l.status === 'rejected' ? 'text-red-600 font-bold' : 'text-amber-600 font-bold'}>
                        {t.leaveStatus[l.status]}
                      </span>
                    </div>
                    <div className="text-slate-500">{l.reason}</div>
                  </div>
                  {l.status === 'pending' && canManageHolidays && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDecideLeave(l.id, 'approved')}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-bold"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'قبول' : 'Approve'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDecideLeave(l.id, 'rejected')}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold"
                      >
                        <XIcon className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'رفض' : 'Reject'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {canManageHolidays && (
            <form onSubmit={handleCreateHoliday} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'إضافة عطلة رسمية أو عطلة قسم' : 'Add Official or Department Holiday'}
              </h3>
              <input
                type="text"
                required
                placeholder={lang === 'ar' ? 'اسم العطلة (مثال: عيد الفطر، إجازة صيانة...)' : 'Holiday title'}
                value={holTitle}
                onChange={(e) => setHolTitle(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="date"
                  value={holStart}
                  onChange={(e) => setHolStart(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                />
                <input
                  type="date"
                  value={holEnd}
                  onChange={(e) => setHolEnd(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                />
                <ModernSelect
                  value={holScope}
                  onChange={(val) => setHolScope(val as HrHolidayScope)}
                  title="نطاق العطلة"
                  triggerClassName="min-h-[44px] text-sm font-semibold"
                  options={[
                    { value: 'all', label: 'جميع الأقسام' },
                    { value: 'department', label: 'قسم محدد فقط' },
                  ]}
                />
                {holScope === 'department' && (
                  <ModernSelect
                    value={holDeptId}
                    onChange={setHolDeptId}
                    title="اختيار القسم"
                    placeholder="اختر القسم..."
                    triggerClassName="min-h-[44px] text-sm font-semibold"
                    options={departments.map((d) => ({
                      value: String(d.id),
                      label: d.name,
                    }))}
                  />
                )}
              </div>
              <input
                type="text"
                placeholder={t.common.notes}
                value={holNotes}
                onChange={(e) => setHolNotes(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
              />
              <button type="submit" className="inline-flex items-center gap-1.5 min-h-[44px] px-5 rounded-xl bg-teal-700 text-white text-xs font-extrabold">
                <Plus className="w-4 h-4" />
                <span>{lang === 'ar' ? 'إضافة العطلة' : 'Add Holiday'}</span>
              </button>
            </form>
          )}

          {holidays.length === 0 ? (
            <HrEmptyState title={t.common.noData} />
          ) : (
            <div className="space-y-2.5">
              {holidays.map((h) => (
                <div key={h.id} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="text-xs space-y-1">
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">{h.title}</div>
                    <div className="text-slate-500 tabular-nums">
                      {h.start_date} → {h.end_date} ·{' '}
                      {h.scope === 'all' ? (lang === 'ar' ? 'جميع الأقسام' : 'All departments') : h.department_name}
                    </div>
                  </div>
                  {canManageHolidays && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteHoliday(h)}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
