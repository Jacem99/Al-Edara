/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Financial & Administrative HR Reports Tab: Department Report, Employee Report,
 * and General Monthly Report. Strictly permission-gated with safe Print/PDF export.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { Printer, FileDown } from 'lucide-react';
import type {
  HrDepartment,
  HrDepartmentReport,
  HrEmployee,
  HrEmployeeProfile,
  HrGeneralMonthlyReport,
  HrLang,
  HrMonthlyEmployeeStats,
} from '../../types/hr';
import { hasHrSubPermission, type HrActorContext } from '../../services/hrAccessGuard';
import {
  getDepartmentReport,
  getDepartments,
  getEmployeeMonthlyStats,
  getEmployeeProfile,
  getEmployees,
  getGeneralMonthlyReport,
} from '../../services/hrService';
import {
  downloadDepartmentHrReportPdf,
  downloadEmployeeHrReportPdf,
  downloadGeneralMonthlyHrReportPdf,
  printDepartmentHrReport,
  printEmployeeHrReport,
  printGeneralMonthlyHrReport,
} from '../../services/hrReportExportService';
import { formatLocalPayrollMonth } from '../../services/hrDateUtils';
import { showAppToast } from '../../services/appDialogService';
import { formatMoney, HrEmptyState, HrErrorBanner, HrLoadingState } from './HrSharedUi';
import { HrMonthPicker } from './HrMonthPicker';
import { ModernSelect } from '../common/ModernSelect';
import { getHrText } from './hrI18n';

interface HrReportsTabProps {
  actor: HrActorContext;
  currency: string;
  lang: HrLang;
}

export const HrReportsTab: React.FC<HrReportsTabProps> = ({ actor, currency, lang }) => {
  const t = getHrText(lang);
  const canSeeFinancial =
    hasHrSubPermission(actor, 'hr_view_financial_reports') || hasHrSubPermission(actor, 'hr_view_payroll');

  const [reportType, setReportType] = useState<'department' | 'employee' | 'general'>('department');
  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [selectedEmpId, setSelectedEmpId] = useState<number | null>(null);
  const [month, setMonth] = useState(formatLocalPayrollMonth());

  const [deptReport, setDeptReport] = useState<HrDepartmentReport | null>(null);
  const [empReport, setEmpReport] = useState<{
    profile: HrEmployeeProfile;
    stats: HrMonthlyEmployeeStats;
  } | null>(null);
  const [generalReport, setGeneralReport] = useState<HrGeneralMonthlyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [depts, emps] = await Promise.all([
        getDepartments(actor, { includeInactive: true }),
        getEmployees(actor, { status: 'all' }),
      ]);
      setDepartments(depts);
      setEmployees(emps);

      const dId = selectedDeptId ?? depts[0]?.id ?? null;
      const eId = selectedEmpId ?? emps[0]?.id ?? null;
      if (dId && !selectedDeptId) setSelectedDeptId(dId);
      if (eId && !selectedEmpId) setSelectedEmpId(eId);

      if (reportType === 'department' && dId) {
        setDeptReport(await getDepartmentReport(actor, dId, month));
      } else if (reportType === 'employee' && eId) {
        const profile = await getEmployeeProfile(actor, eId);
        const empDeptId = profile.employee.active_department_id ?? profile.memberships[0]?.department_id;
        if (empDeptId) {
          const stats = await getEmployeeMonthlyStats(actor, eId, empDeptId, month);
          setEmpReport({ profile, stats });
        } else {
          setEmpReport(null);
        }
      } else if (reportType === 'general' && canSeeFinancial) {
        setGeneralReport(await getGeneralMonthlyReport(actor, month));
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل التقرير.');
    } finally {
      setLoading(false);
    }
  }, [actor, reportType, selectedDeptId, selectedEmpId, month, canSeeFinancial]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handlePrint = () => {
    try {
      if (reportType === 'department' && deptReport) printDepartmentHrReport(deptReport);
      else if (reportType === 'employee' && empReport)
        printEmployeeHrReport(empReport.profile, empReport.stats, canSeeFinancial);
      else if (reportType === 'general' && generalReport) printGeneralMonthlyHrReport(generalReport);
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر فتح نافذة الطباعة.', 'error');
    }
  };

  const handleExportPdf = async () => {
    try {
      if (reportType === 'department' && deptReport) await downloadDepartmentHrReportPdf(deptReport);
      else if (reportType === 'employee' && empReport)
        await downloadEmployeeHrReportPdf(empReport.profile, empReport.stats, canSeeFinancial);
      else if (reportType === 'general' && generalReport) await downloadGeneralMonthlyHrReportPdf(generalReport);
      showAppToast('تم تصدير ملف PDF بنجاح.', 'success');
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تصدير ملف PDF.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setReportType('department')}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-extrabold ${reportType === 'department' ? 'bg-teal-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}
          >
            {lang === 'ar' ? 'تقرير القسم' : 'Department Report'}
          </button>
          <button
            type="button"
            onClick={() => setReportType('employee')}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-extrabold ${reportType === 'employee' ? 'bg-teal-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}
          >
            {lang === 'ar' ? 'تقرير الموظف' : 'Employee Report'}
          </button>
          {canSeeFinancial && (
            <button
              type="button"
              onClick={() => setReportType('general')}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-extrabold ${reportType === 'general' ? 'bg-teal-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}
            >
              {lang === 'ar' ? 'التقرير الشهري العام' : 'General Monthly'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {reportType === 'department' && (
            <ModernSelect
              value={selectedDeptId !== null ? String(selectedDeptId) : ''}
              onChange={(val) => setSelectedDeptId(Number(val))}
              title="اختيار القسم"
              placeholder="اختر القسم..."
              triggerClassName="min-h-[44px] text-sm font-bold"
              options={departments.map((d) => ({ value: String(d.id), label: d.name }))}
            />
          )}
          {reportType === 'employee' && (
            <ModernSelect
              value={selectedEmpId !== null ? String(selectedEmpId) : ''}
              onChange={(val) => setSelectedEmpId(Number(val))}
              title="اختيار الموظف"
              placeholder="اختر الموظف..."
              triggerClassName="min-h-[44px] text-sm font-bold"
              options={employees.map((emp) => ({ value: String(emp.id), label: emp.full_name }))}
            />
          )}
          <HrMonthPicker
            value={month}
            onChange={setMonth}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-xs font-bold"
          >
            <Printer className="w-4 h-4" />
            <span>{t.common.print}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-teal-700 text-white text-xs font-bold"
          >
            <FileDown className="w-4 h-4" />
            <span>{t.common.exportPdf}</span>
          </button>
        </div>
      </div>

      {error && <HrErrorBanner message={error} onRetry={() => void loadData()} />}

      {loading ? (
        <HrLoadingState label={t.common.loading} />
      ) : reportType === 'department' && deptReport ? (
        <div className="space-y-3">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
            <div><div className="text-slate-500">{lang === 'ar' ? 'الموظفون' : 'Employees'}</div><div className="text-lg font-extrabold">{deptReport.employee_count}</div></div>
            <div><div className="text-slate-500">{lang === 'ar' ? 'الحضور' : 'Present'}</div><div className="text-lg font-extrabold text-emerald-700">{deptReport.present_days_total}</div></div>
            <div><div className="text-slate-500">{lang === 'ar' ? 'التأخير' : 'Late'}</div><div className="text-lg font-extrabold text-amber-700">{deptReport.late_days_total} ({deptReport.late_minutes_total} د)</div></div>
            <div><div className="text-slate-500">{lang === 'ar' ? 'الغياب' : 'Absent'}</div><div className="text-lg font-extrabold text-red-700">{deptReport.absent_days_total}</div></div>
            {deptReport.financials && (
              <>
                <div><div className="text-slate-500">{lang === 'ar' ? 'الرواتب الأساسية' : 'Base'}</div><div className="text-base font-extrabold">{formatMoney(deptReport.financials.base_salary_total, currency)}</div></div>
                <div><div className="text-slate-500">{lang === 'ar' ? 'الإضافات' : 'Additions'}</div><div className="text-base font-extrabold text-emerald-700">{formatMoney(deptReport.financials.additions_total, currency)}</div></div>
                <div><div className="text-slate-500">{lang === 'ar' ? 'الخصومات' : 'Deductions'}</div><div className="text-base font-extrabold text-red-700">{formatMoney(deptReport.financials.deductions_total, currency)}</div></div>
                <div><div className="text-slate-500">{lang === 'ar' ? 'الصافي' : 'Net'}</div><div className="text-base font-extrabold text-teal-800 dark:text-teal-300">{formatMoney(deptReport.financials.net_salary_total, currency)}</div></div>
              </>
            )}
          </div>
          {deptReport.rows.map((r) => (
            <div key={r.employee_id} className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap justify-between gap-2">
              <div>
                <div className="font-extrabold text-sm">{r.employee_name}</div>
                <div className="text-slate-500 tabular-nums">
                  {lang === 'ar'
                    ? `حضور ${r.stats.present_days} · تأخير ${r.stats.late_days} (${r.stats.total_late_minutes} د) · غياب ${r.stats.absent_days} · إجازة ${r.stats.leave_days}`
                    : `P ${r.stats.present_days} · L ${r.stats.late_days} (${r.stats.total_late_minutes}m) · A ${r.stats.absent_days} · Leave ${r.stats.leave_days}`}
                </div>
              </div>
              {r.payroll && (
                <div className="font-extrabold text-teal-800 dark:text-teal-300 tabular-nums">
                  {formatMoney(r.payroll.net_salary, r.payroll.currency)} · {t.payrollStatus[r.payroll.payroll_status]}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : reportType === 'employee' && empReport ? (
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div className="text-base font-extrabold">{empReport.profile.employee.full_name}</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800">{lang === 'ar' ? 'المقررة' : 'Scheduled'}: <strong>{empReport.stats.scheduled_work_days}</strong></div>
            <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30">{lang === 'ar' ? 'الحضور' : 'Present'}: <strong>{empReport.stats.present_days}</strong></div>
            <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">{lang === 'ar' ? 'التأخير' : 'Late'}: <strong>{empReport.stats.late_days} ({empReport.stats.total_late_minutes} د)</strong></div>
            <div className="p-2.5 rounded-xl bg-red-50/70 dark:bg-red-950/30">{lang === 'ar' ? 'الغياب' : 'Absent'}: <strong>{empReport.stats.absent_days}</strong></div>
          </div>
          <div className="text-slate-600 dark:text-slate-300">
            {lang === 'ar' ? 'نسبة الحضور' : 'Attendance rate'}: <strong>{empReport.stats.attendance_rate_percent}%</strong> ({empReport.stats.attendance_numerator}/{empReport.stats.attendance_denominator})
          </div>
        </div>
      ) : reportType === 'general' && generalReport && generalReport.financials ? (
        <div className="space-y-3">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs tabular-nums">
            <div><div className="text-slate-500">{lang === 'ar' ? 'الموظفون النشطون' : 'Active Staff'}</div><div className="text-lg font-extrabold">{generalReport.active_employees_total}</div></div>
            <div><div className="text-slate-500">{lang === 'ar' ? 'إجمالي الرواتب' : 'Total Payroll'}</div><div className="text-lg font-extrabold">{formatMoney(generalReport.financials.total_salaries, currency)}</div></div>
            <div><div className="text-slate-500">{lang === 'ar' ? 'المتبقي غير المدفوع' : 'Unpaid Remaining'}</div><div className="text-lg font-extrabold text-amber-700">{formatMoney(generalReport.financials.unpaid_remaining_total, currency)}</div></div>
            <div><div className="text-slate-500">{lang === 'ar' ? 'مسودة' : 'Draft'}</div><div className="text-base font-bold">{generalReport.financials.draft_count}</div></div>
            <div><div className="text-slate-500">{lang === 'ar' ? 'معتمد' : 'Approved'}</div><div className="text-base font-bold">{generalReport.financials.approved_count}</div></div>
            <div><div className="text-slate-500">{lang === 'ar' ? 'مدفوع' : 'Paid'}</div><div className="text-base font-bold text-emerald-700">{generalReport.financials.paid_count} ({formatMoney(generalReport.financials.paid_total, currency)})</div></div>
          </div>
          {generalReport.departments.map((d) => (
            <div key={d.department_id} className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap justify-between gap-2 tabular-nums">
              <div>
                <div className="font-extrabold text-sm">{d.department_name}</div>
                <div className="text-slate-500">{d.active_employees} {lang === 'ar' ? 'موظف' : 'staff'} · {lang === 'ar' ? `حضور ${d.present_days} / تأخير ${d.late_days} / غياب ${d.absent_days}` : `P ${d.present_days} / L ${d.late_days} / A ${d.absent_days}`}</div>
              </div>
              <div className="font-bold text-teal-800 dark:text-teal-300">{formatMoney(d.net_salary_total, currency)}</div>
            </div>
          ))}
        </div>
      ) : (
        <HrEmptyState title={t.common.noData} />
      )}
    </div>
  );
};
