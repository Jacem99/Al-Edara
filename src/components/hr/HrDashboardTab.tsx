/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * HR Departments Dashboard Tab: live KPI summary from SQLite, scoped by actor permissions.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  Building2,
  Users,
  CheckCircle2,
  Clock,
  XCircle,
  CalendarOff,
  Wallet,
  RefreshCw,
} from 'lucide-react';
import type { HrDashboardSummary, HrDepartment, HrLang } from '../../types/hr';
import type { HrActorContext } from '../../services/hrAccessGuard';
import { getDepartments, getHrDashboardSummary } from '../../services/hrService';
import { formatLocalPayrollMonth } from '../../services/hrDateUtils';
import { formatMoney, HrErrorBanner, HrLoadingState } from './HrSharedUi';
import { HrMonthPicker } from './HrMonthPicker';
import { ModernSelect } from '../common/ModernSelect';
import { getHrText } from './hrI18n';

interface HrDashboardTabProps {
  actor: HrActorContext;
  currency: string;
  lang: HrLang;
  onJumpTab: (tab: string) => void;
}

export const HrDashboardTab: React.FC<HrDashboardTabProps> = ({
  actor,
  currency,
  lang,
  onJumpTab,
}) => {
  const t = getHrText(lang);
  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<string>('all');
  const [month, setMonth] = useState<string>(formatLocalPayrollMonth());
  const [summary, setSummary] = useState<HrDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [deptList, sum] = await Promise.all([
        getDepartments(actor, { includeInactive: false }),
        getHrDashboardSummary(actor, {
          departmentId: selectedDeptId === 'all' ? null : Number(selectedDeptId),
          month,
        }),
      ]);
      setDepartments(deptList);
      setSummary(sum);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل لوحة تحكم الأقسام.');
    } finally {
      setLoading(false);
    }
  }, [actor, selectedDeptId, month]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="space-y-5">
      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t.common.department}
            </label>
            <ModernSelect
              value={selectedDeptId}
              onChange={setSelectedDeptId}
              title="اختيار القسم"
              placeholder={t.common.allDepartments}
              triggerClassName="min-h-[44px] text-sm font-semibold"
              options={[
                { value: 'all', label: t.common.allDepartments },
                ...departments.map((d) => ({ value: String(d.id), label: d.name })),
              ]}
            />
          </div>
          <HrMonthPicker
            label={t.common.month}
            value={month}
            onChange={setMonth}
          />
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition active:scale-95 shrink-0"
        >
          <RefreshCw className="w-4 h-4" />
          <span>{t.common.refresh}</span>
        </button>
      </div>

      {error && <HrErrorBanner message={error} onRetry={() => void loadData()} />}

      {loading || !summary ? (
        <HrLoadingState label={t.common.loading} />
      ) : (
        <>
          {/* Attendance & Structure KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => onJumpTab('departments')}
              className="text-start p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-500 transition min-h-[88px]"
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>{lang === 'ar' ? 'الأقسام النشطة' : 'Active Departments'}</span>
                <Building2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-2">
                {summary.active_departments}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onJumpTab('employees')}
              className="text-start p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-500 transition min-h-[88px]"
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>{lang === 'ar' ? 'الموظفون النشطون' : 'Active Employees'}</span>
                <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-2">
                {summary.active_employees}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onJumpTab('attendance')}
              className="text-start p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 transition min-h-[88px]"
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>{lang === 'ar' ? 'حضور اليوم' : 'Present Today'}</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums mt-2">
                {summary.present_today}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onJumpTab('attendance')}
              className="text-start p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500 transition min-h-[88px]"
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>{lang === 'ar' ? 'تأخيرات اليوم' : 'Late Today'}</span>
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="text-2xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums mt-2">
                {summary.late_today}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onJumpTab('attendance')}
              className="text-start p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-red-500 transition min-h-[88px]"
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>{lang === 'ar' ? 'غياب اليوم' : 'Absent Today'}</span>
                <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
              </div>
              <div className="text-2xl font-extrabold text-red-700 dark:text-red-400 tabular-nums mt-2">
                {summary.absent_today}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onJumpTab('leaves')}
              className="text-start p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 transition min-h-[88px]"
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                <span>{lang === 'ar' ? 'إجازات اليوم' : 'On Leave Today'}</span>
                <CalendarOff className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div className="text-2xl font-extrabold text-sky-700 dark:text-sky-400 tabular-nums mt-2">
                {summary.leave_today}
              </div>
            </button>
          </div>

          {/* Financial KPIs (strictly hidden when actor lacks payroll/financial permission) */}
          {summary.financials && (
            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {lang === 'ar' ? `ملخص رواتب شهر ${summary.month}` : `Payroll Summary (${summary.month})`}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpTab('payroll')}
                  className="text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline min-h-[36px] px-2"
                >
                  {lang === 'ar' ? 'فتح الرواتب' : 'Open Payroll'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700/60">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'الرواتب المستحقة' : 'Due Payroll'}
                  </div>
                  <div className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
                    {formatMoney(summary.financials.payroll_due_total, currency)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700/60">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'الرواتب المدفوعة' : 'Paid Payroll'}
                  </div>
                  <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
                    {formatMoney(summary.financials.payroll_paid_total, currency)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700/60">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'بانتظار الاعتماد (مسودة)' : 'Pending Approval (Draft)'}
                  </div>
                  <div className="text-xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums mt-1">
                    {summary.financials.payroll_pending_approval_count}
                  </div>
                </div>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-2">
                <span>
                  {lang === 'ar' ? 'مسودة' : 'Draft'}: {summary.financials.payroll_draft_count}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {lang === 'ar' ? 'معتمد' : 'Approved'}: {summary.financials.payroll_approved_count}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {lang === 'ar' ? 'مدفوع' : 'Paid'}: {summary.financials.payroll_paid_count}
                </span>
              </div>
            </div>
          )}

          {/* Active date metadata */}
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar' ? 'تاريخ اليوم المحلي' : 'Local Date'}: <span className="font-mono tabular-nums">{summary.today}</span>
          </div>
        </>
      )}
    </div>
  );
};
