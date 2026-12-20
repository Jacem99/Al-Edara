/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Safe HTML Print & PDF export helpers for HR Department, Employee & Monthly General reports.
 * Reuses Al-Edara's existing pdfService.ts — zero extra packages required.
 * Escapes all dynamic text via escapeHtml().
 */

import {
  generatePdfBlobFromHtml,
  getStyledHtmlWrapper,
  printHtmlDocument,
  sanitizeFileNamePart,
  triggerBlobDownload,
} from './pdfService';
import { escapeHtml } from './hrCalculations';
import type {
  HrDepartmentReport,
  HrEmployeeProfile,
  HrGeneralMonthlyReport,
  HrMonthlyEmployeeStats,
} from '../types/hr';

function buildDepartmentReportHtml(report: HrDepartmentReport): string {
  const f = report.financials;
  const rowsHtml = report.rows
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(r.employee_name)}</td>
        <td>${escapeHtml(r.role_title || '—')}</td>
        <td style="text-align:center">${r.stats.present_days}</td>
        <td style="text-align:center">${r.stats.late_days} (${r.stats.total_late_minutes} د)</td>
        <td style="text-align:center">${r.stats.absent_days}</td>
        <td style="text-align:center">${r.stats.leave_days}</td>
        ${
          f
            ? `<td style="text-align:center">${r.payroll ? escapeHtml(r.payroll.base_salary) : '—'}</td>
               <td style="text-align:center">${r.payroll ? escapeHtml(r.payroll.total_additions) : '—'}</td>
               <td style="text-align:center">${r.payroll ? escapeHtml(r.payroll.total_deductions) : '—'}</td>
               <td style="text-align:center;font-weight:bold">${r.payroll ? escapeHtml(r.payroll.net_salary) : '—'}</td>
               <td style="text-align:center">${r.payroll ? escapeHtml(r.payroll.payroll_status) : '—'}</td>`
            : ''
        }
      </tr>`
    )
    .join('');

  return getStyledHtmlWrapper(
    `تقرير قسم ${report.department.name} — ${report.month}`,
    `
      <div style="direction:rtl;font-family:Cairo,sans-serif;padding:12px">
        <h2 style="margin:0 0 4px">تقرير قسم: ${escapeHtml(report.department.name)}</h2>
        <p style="margin:0 0 12px;color:#475569;font-size:12px">الشهر: ${escapeHtml(report.month)} · عدد الموظفين: ${report.employee_count} · أيام الحضور: ${report.present_days_total} · أيام التأخير: ${report.late_days_total} (${report.late_minutes_total} دقيقة) · الغياب: ${report.absent_days_total}</p>
        ${
          f
            ? `<div style="margin-bottom:12px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px">
                 إجمالي الرواتب الأساسية: <strong>${f.base_salary_total}</strong> ·
                 الإضافات: <strong>${f.additions_total}</strong> ·
                 الخصومات: <strong>${f.deductions_total}</strong> ·
                 الصافي: <strong>${f.net_salary_total}</strong> ·
                 المدفوع: <strong>${f.paid_total}</strong> ·
                 المتبقي: <strong>${f.unpaid_total}</strong>
               </div>`
            : ''
        }
        <table style="width:100%;border-collapse:collapse;font-size:11px" border="1" cellpadding="6">
          <thead style="background:#f1f5f9">
            <tr>
              <th>الموظف</th>
              <th>الوظيفة</th>
              <th>الحضور</th>
              <th>التأخير</th>
              <th>الغياب</th>
              <th>الإجازة</th>
              ${
                f
                  ? '<th>الأساسي</th><th>الإضافات</th><th>الخصومات</th><th>الصافي</th><th>الحالة</th>'
                  : ''
              }
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `
  );
}

function buildEmployeeReportHtml(
  profile: HrEmployeeProfile,
  stats: HrMonthlyEmployeeStats,
  includeSalary: boolean
): string {
  const memHtml = profile.memberships
    .map(
      (m) =>
        `<tr><td>${escapeHtml(m.department_name || m.department_id)}</td><td>${escapeHtml(m.joined_at)}</td><td>${escapeHtml(m.ended_at || 'مستمر')}</td><td>${escapeHtml(m.membership_status)}</td></tr>`
    )
    .join('');

  const salaryHtml = includeSalary
    ? profile.salary_history
        .map(
          (s) =>
            `<tr><td>${escapeHtml(s.department_name || s.department_id)}</td><td>${escapeHtml(s.monthly_salary)}</td><td>${escapeHtml(s.effective_from)}</td><td>${escapeHtml(s.effective_to || 'سارٍ')}</td><td>${escapeHtml(s.change_reason || '—')}</td></tr>`
        )
        .join('')
    : '';

  return getStyledHtmlWrapper(
    `تقرير الموظف ${profile.employee.full_name} — ${stats.payroll_month}`,
    `
      <div style="direction:rtl;font-family:Cairo,sans-serif;padding:12px">
        <h2 style="margin:0 0 4px">تقرير الموظف: ${escapeHtml(profile.employee.full_name)}</h2>
        <p style="margin:0 0 12px;color:#475569;font-size:12px">الوظيفة: ${escapeHtml(profile.employee.role_title || '—')} · القسم الحالي: ${escapeHtml(profile.employee.active_department_name || '—')} · الهاتف: ${escapeHtml(profile.employee.phone || '—')} · الشهر: ${escapeHtml(stats.payroll_month)}</p>
        <div style="margin-bottom:12px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px">
          أيام العمل المقررة: <strong>${stats.scheduled_work_days}</strong> ·
          الحضور: <strong>${stats.present_days}</strong> ·
          التأخير: <strong>${stats.late_days} يوم (${stats.total_late_minutes} دقيقة)</strong> ·
          الغياب: <strong>${stats.absent_days}</strong> ·
          الإجازة: <strong>${stats.leave_days}</strong> ·
          العطلات: <strong>${stats.holiday_days}</strong> ·
          نسبة الحضور: <strong>${stats.attendance_rate_percent}% (${stats.attendance_numerator}/${stats.attendance_denominator})</strong>
        </div>
        <h3>سجل الأقسام والعضويات</h3>
        <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:12px" border="1" cellpadding="6">
          <thead style="background:#f1f5f9"><tr><th>القسم</th><th>من</th><th>إلى</th><th>الحالة</th></tr></thead>
          <tbody>${memHtml}</tbody>
        </table>
        ${
          includeSalary
            ? `<h3>سجل الرواتب</h3>
               <table style="width:100%;border-collapse:collapse;font-size:11px" border="1" cellpadding="6">
                 <thead style="background:#f1f5f9"><tr><th>القسم</th><th>الراتب</th><th>من</th><th>إلى</th><th>السبب</th></tr></thead>
                 <tbody>${salaryHtml}</tbody>
               </table>`
            : ''
        }
      </div>
    `
  );
}

function buildGeneralMonthlyReportHtml(report: HrGeneralMonthlyReport): string {
  const f = report.financials;
  const rowsHtml = report.departments
    .map(
      (d) => `
      <tr>
        <td>${escapeHtml(d.department_name)}</td>
        <td style="text-align:center">${d.active_employees}</td>
        <td style="text-align:center">${d.present_days}</td>
        <td style="text-align:center">${d.late_days} (${d.late_minutes} د)</td>
        <td style="text-align:center">${d.absent_days}</td>
        <td style="text-align:center">${d.net_salary_total ?? '—'}</td>
        <td style="text-align:center">${d.paid_total ?? '—'}</td>
        <td style="text-align:center">${d.unpaid_total ?? '—'}</td>
      </tr>`
    )
    .join('');

  return getStyledHtmlWrapper(
    `التقرير الشهري العام للأقسام والموظفين — ${report.month}`,
    `
      <div style="direction:rtl;font-family:Cairo,sans-serif;padding:12px">
        <h2 style="margin:0 0 4px">التقرير الشهري العام للأقسام والموظفين</h2>
        <p style="margin:0 0 12px;color:#475569;font-size:12px">الشهر: ${escapeHtml(report.month)} · إجمالي الموظفين النشطين: ${report.active_employees_total}</p>
        ${
          f
            ? `<div style="margin-bottom:12px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px">
                 إجمالي الرواتب: <strong>${f.total_salaries}</strong> ·
                 مسودة: <strong>${f.draft_count}</strong> ·
                 معتمد: <strong>${f.approved_count}</strong> ·
                 مدفوع: <strong>${f.paid_count}</strong> (${f.paid_total}) ·
                 المتبقي غير المدفوع: <strong>${f.unpaid_remaining_total}</strong>
               </div>`
            : ''
        }
        <table style="width:100%;border-collapse:collapse;font-size:11px" border="1" cellpadding="6">
          <thead style="background:#f1f5f9">
            <tr>
              <th>القسم</th><th>الموظفون</th><th>الحضور</th><th>التأخير</th><th>الغياب</th>
              <th>إجمالي الصافي</th><th>المدفوع</th><th>المتبقي</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `
  );
}

export function printDepartmentHrReport(report: HrDepartmentReport): void {
  printHtmlDocument(`تقرير قسم ${report.department.name}`, buildDepartmentReportHtml(report));
}

export async function downloadDepartmentHrReportPdf(report: HrDepartmentReport): Promise<void> {
  const html = buildDepartmentReportHtml(report);
  const blob = await generatePdfBlobFromHtml(html, `تقرير_${report.department.name}_${report.month}`);
  const safeName = sanitizeFileNamePart(`تقرير_قسم_${report.department.name}_${report.month}`);
  triggerBlobDownload(blob, `${safeName}.pdf`);
}

export function printEmployeeHrReport(
  profile: HrEmployeeProfile,
  stats: HrMonthlyEmployeeStats,
  includeSalary: boolean
): void {
  printHtmlDocument(`تقرير الموظف ${profile.employee.full_name}`, buildEmployeeReportHtml(profile, stats, includeSalary));
}

export async function downloadEmployeeHrReportPdf(
  profile: HrEmployeeProfile,
  stats: HrMonthlyEmployeeStats,
  includeSalary: boolean
): Promise<void> {
  const html = buildEmployeeReportHtml(profile, stats, includeSalary);
  const blob = await generatePdfBlobFromHtml(html, `تقرير_${profile.employee.full_name}_${stats.payroll_month}`);
  const safeName = sanitizeFileNamePart(`تقرير_موظف_${profile.employee.full_name}_${stats.payroll_month}`);
  triggerBlobDownload(blob, `${safeName}.pdf`);
}

export function printGeneralMonthlyHrReport(report: HrGeneralMonthlyReport): void {
  printHtmlDocument(`التقرير الشهري العام ${report.month}`, buildGeneralMonthlyReportHtml(report));
}

export async function downloadGeneralMonthlyHrReportPdf(report: HrGeneralMonthlyReport): Promise<void> {
  const html = buildGeneralMonthlyReportHtml(report);
  const blob = await generatePdfBlobFromHtml(html, `التقرير_الشهري_العام_${report.month}`);
  const safeName = sanitizeFileNamePart(`التقرير_الشهري_العام_${report.month}`);
  triggerBlobDownload(blob, `${safeName}.pdf`);
}
