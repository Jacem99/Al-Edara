/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Monthly Payroll & Financial Adjustments Tab.
 * Supports Draft -> Approved -> Paid workflow with explicit confirmation, itemized breakdown,
 * and immutable post-approval adjustments.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  Calculator,
  CheckCircle2,
  Banknote,
  Plus,
  Eye,
  Lock,
  X,
} from 'lucide-react';
import type {
  HrAdjustmentType,
  HrDepartment,
  HrLang,
  HrPayrollAdjustment,
  HrPayrollRecord,
} from '../../types/hr';
import { hasHrSubPermission, type HrActorContext } from '../../services/hrAccessGuard';
import {
  addPayrollAdjustment,
  approvePayrollRecord,
  createOrRecalculatePayrollDraft,
  getDepartmentPayrollSheet,
  getDepartments,
  getPayrollAdjustments,
  markPayrollRecordPaid,
} from '../../services/hrService';
import { formatLocalPayrollMonth } from '../../services/hrDateUtils';
import { showAppConfirm, showAppToast } from '../../services/appDialogService';
import {
  formatMoney,
  HrEmptyState,
  HrErrorBanner,
  HrLoadingState,
  PayrollStatusText,
} from './HrSharedUi';
import { HrMonthPicker } from './HrMonthPicker';
import { ModernSelect } from '../common/ModernSelect';
import { getHrText } from './hrI18n';

interface HrPayrollTabProps {
  actor: HrActorContext;
  currency: string;
  lang: HrLang;
  mode: 'payroll' | 'adjustments';
}

export const HrPayrollTab: React.FC<HrPayrollTabProps> = ({ actor, currency, lang, mode }) => {
  const t = getHrText(lang);
  const canEdit = hasHrSubPermission(actor, 'hr_edit_payroll');
  const canApprove = hasHrSubPermission(actor, 'hr_approve_payroll');
  const canPay = hasHrSubPermission(actor, 'hr_mark_payroll_paid');

  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [month, setMonth] = useState<string>(formatLocalPayrollMonth());
  const [sheet, setSheet] = useState<Awaited<ReturnType<typeof getDepartmentPayrollSheet>> | null>(null);
  const [adjustments, setAdjustments] = useState<HrPayrollAdjustment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Breakdown modal
  const [viewingPayroll, setViewingPayroll] = useState<HrPayrollRecord | null>(null);

  // Adjustment modal
  const [adjTarget, setAdjTarget] = useState<HrPayrollRecord | null>(null);
  const [adjType, setAdjType] = useState<HrAdjustmentType>('addition');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const depts = await getDepartments(actor, { includeInactive: false });
      setDepartments(depts);
      const activeDeptId = selectedDeptId ?? depts[0]?.id ?? null;
      if (activeDeptId && !selectedDeptId) setSelectedDeptId(activeDeptId);

      if (mode === 'adjustments') {
        const list = await getPayrollAdjustments(actor, {
          departmentId: activeDeptId ?? undefined,
          month,
        });
        setAdjustments(list);
      }
      if (activeDeptId) {
        const data = await getDepartmentPayrollSheet(actor, activeDeptId, month);
        setSheet(data);
      } else {
        setSheet(null);
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل بيانات الرواتب.');
    } finally {
      setLoading(false);
    }
  }, [actor, selectedDeptId, month, mode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleGenerateDraft = async (employeeId: number) => {
    if (!selectedDeptId) return;
    try {
      await createOrRecalculatePayrollDraft(actor, {
        department_id: selectedDeptId,
        employee_id: employeeId,
        payroll_month: month,
        currency,
      });
      showAppToast('تم إنشاء/تحديث مسودة الراتب وفق سياسة القسم الحالية.', 'success');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر إنشاء المسودة.', 'error');
    }
  };

  const handleApprove = async (pr: HrPayrollRecord) => {
    const ok = await showAppConfirm(
      `هل تريد اعتماد راتب "${pr.employee_name}" لشهر ${pr.payroll_month} بقيمة صافية (${formatMoney(pr.net_salary, pr.currency)})؟ بعد الاعتماد لن يُسمح بالتعديل المباشر.`,
      { title: 'اعتماد الراتب الشهري', variant: 'warning' }
    );
    if (!ok) return;
    try {
      await approvePayrollRecord(actor, pr.id);
      showAppToast('تم اعتماد الراتب وحفظ تاريخ الاعتماد.', 'success');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر اعتماد الراتب.', 'error');
    }
  };

  const handleMarkPaid = async (pr: HrPayrollRecord) => {
    const ok = await showAppConfirm(
      `تأكيد تسجيل دفع راتب "${pr.employee_name}" بقيمة (${formatMoney(pr.net_salary, pr.currency)})؟ سيُغلق السجل نهائيًا.`,
      { title: 'تسجيل الدفع', variant: 'warning' }
    );
    if (!ok) return;
    try {
      await markPayrollRecordPaid(actor, pr.id);
      showAppToast('تم تسجيل الدفع وإغلاق السجل نهائيًا.', 'success');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تسجيل الدفع.', 'error');
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjTarget) return;
    try {
      setSaving(true);
      await addPayrollAdjustment(actor, {
        payroll_record_id: adjTarget.id,
        adjustment_type: adjType,
        amount: Number(adjAmount),
        reason: adjReason,
      });
      showAppToast(
        adjTarget.payroll_status === 'draft'
          ? 'تم تسجيل التسوية وتحديث المسودة.'
          : 'تم حفظ التسوية الموثقة بشكل منفصل دون تعديل الراتب التاريخي.',
        'success'
      );
      setAdjTarget(null);
      setAdjAmount('');
      setAdjReason('');
      await loadData();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر حفظ التسوية.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
            {t.common.department}
          </label>
          <ModernSelect
            value={selectedDeptId !== null ? String(selectedDeptId) : ''}
            onChange={(val) => setSelectedDeptId(Number(val))}
            title="اختيار القسم"
            placeholder="اختر القسم..."
            triggerClassName="min-h-[44px] text-sm font-bold"
            options={departments.map((d) => ({ value: String(d.id), label: d.name }))}
          />
        </div>
        <HrMonthPicker
          label={t.common.month}
          value={month}
          onChange={setMonth}
        />
      </div>

      {error && <HrErrorBanner message={error} onRetry={() => void loadData()} />}

      {loading ? (
        <HrLoadingState label={t.common.loading} />
      ) : mode === 'adjustments' ? (
        <div className="space-y-4">
          {canEdit && sheet && sheet.items.some((x) => x.payroll) && (
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="text-sm font-extrabold">
                {lang === 'ar' ? 'إضافة تسوية مالية موثقة لراتب مسجل' : 'Add Documented Adjustment'}
              </div>
              <div className="flex flex-wrap gap-2">
                {sheet.items
                  .filter((x) => x.payroll)
                  .map((x) => (
                    <button
                      key={x.employee_id}
                      type="button"
                      onClick={() => setAdjTarget(x.payroll!)}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{x.employee_name}</span>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {adjustments.length === 0 ? (
            <HrEmptyState title={lang === 'ar' ? 'لا توجد تسويات مالية مسجلة لهذا الشهر' : 'No adjustments for this month'} />
          ) : (
            <div className="space-y-2.5">
              {adjustments.map((a) => (
                <div key={a.id} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-1">
                    <div className="text-sm font-extrabold">
                      {a.employee_name} · {a.department_name}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">{a.reason}</div>
                    <div className="text-[11px] text-slate-400">
                      {a.created_by} · {a.created_at}
                    </div>
                  </div>
                  <div className={`text-base font-extrabold tabular-nums ${a.adjustment_type === 'addition' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                    {a.adjustment_type === 'addition' ? '+' : '-'} {formatMoney(a.amount, currency)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : !sheet || sheet.items.length === 0 ? (
        <HrEmptyState title={t.common.noData} />
      ) : (
        <div className="space-y-3">
          {!sheet.department.deduction_policy.autoDeductionsEnabled && (
            <div className="text-xs text-slate-600 dark:text-slate-300 p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80">
              {lang === 'ar'
                ? 'سياسة القسم الحالية: لا يوجد خصم تلقائي للتأخير أو الغياب. الإضافات والخصومات يدوية وموثقة فقط.'
                : 'Current policy: No automatic absence/lateness deductions. Adjustments are manual only.'}
            </div>
          )}

          {sheet.items.map((item) => {
            const pr = item.payroll;
            return (
              <div key={item.employee_id} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      {item.employee_name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {item.role_title || '—'} ·{' '}
                      {lang === 'ar'
                        ? `حضور ${item.stats.present_days} / تأخير ${item.stats.late_days} (${item.stats.total_late_minutes} د) / غياب ${item.stats.absent_days} / إجازة ${item.stats.leave_days}`
                        : `P ${item.stats.present_days} / L ${item.stats.late_days} (${item.stats.total_late_minutes}m) / A ${item.stats.absent_days} / Leave ${item.stats.leave_days}`}
                    </div>
                  </div>
                  {pr ? (
                    <div className="flex items-center gap-1.5">
                      {(pr.payroll_status === 'approved' || pr.payroll_status === 'paid') && (
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <PayrollStatusText status={pr.payroll_status} lang={lang} />
                    </div>
                  ) : (
                    <span className="text-xs font-bold text-slate-400">
                      {lang === 'ar' ? 'لم تُنشأ مسودة' : 'No draft'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-500">{lang === 'ar' ? 'الأساسي' : 'Base'}</div>
                    <div className="font-bold">{formatMoney(pr ? pr.base_salary : item.effective_salary, currency)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-emerald-700 dark:text-emerald-400">{lang === 'ar' ? 'الإضافات' : 'Additions'}</div>
                    <div className="font-bold text-emerald-700 dark:text-emerald-400">{formatMoney(pr ? pr.total_additions : 0, currency)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-red-700 dark:text-red-400">{lang === 'ar' ? 'الخصومات' : 'Deductions'}</div>
                    <div className="font-bold text-red-700 dark:text-red-400">{formatMoney(pr ? pr.total_deductions : item.preview.autoDeductionsTotal, currency)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">{lang === 'ar' ? 'الصافي' : 'Net'}</div>
                    <div className="font-extrabold text-teal-800 dark:text-teal-300">{formatMoney(pr ? pr.net_salary : item.preview.netSalary, currency)}</div>
                  </div>
                </div>

                {pr && pr.post_approval_adjustments_total !== undefined && pr.post_approval_adjustments_total !== 0 && (pr.payroll_status === 'approved' || pr.payroll_status === 'paid') && (
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                    {lang === 'ar'
                      ? `صافي التسويات المسجلة (منفصلة عن السجل التاريخي): ${formatMoney(pr.post_approval_adjustments_total, pr.currency)}`
                      : `Recorded adjustments (separate from locked record): ${formatMoney(pr.post_approval_adjustments_total, pr.currency)}`}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(!pr || pr.payroll_status === 'draft') && canEdit && (
                    <button
                      type="button"
                      onClick={() => void handleGenerateDraft(item.employee_id)}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-teal-700 text-white text-xs font-bold"
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>
                        {pr ? (lang === 'ar' ? 'إعادة احتساب المسودة' : 'Recalculate Draft') : (lang === 'ar' ? 'إنشاء مسودة راتب' : 'Create Draft')}
                      </span>
                    </button>
                  )}

                  {pr && (
                    <button
                      type="button"
                      onClick={() => setViewingPayroll(pr)}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'التفاصيل' : 'Breakdown'}</span>
                    </button>
                  )}

                  {pr && canEdit && (
                    <button
                      type="button"
                      onClick={() => setAdjTarget(pr)}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'إضافة / خصم موثق' : 'Add Adjustment'}</span>
                    </button>
                  )}

                  {pr && pr.payroll_status === 'draft' && canApprove && (
                    <button
                      type="button"
                      onClick={() => void handleApprove(pr)}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-sky-700 text-white text-xs font-bold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'اعتماد' : 'Approve'}</span>
                    </button>
                  )}

                  {pr && pr.payroll_status === 'approved' && canPay && (
                    <button
                      type="button"
                      onClick={() => void handleMarkPaid(pr)}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-bold"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تسجيل الدفع' : 'Mark Paid'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Breakdown Modal */}
      {viewingPayroll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={() => setViewingPayroll(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-extrabold">{viewingPayroll.employee_name}</h3>
                <div className="text-xs text-slate-500 tabular-nums">{viewingPayroll.payroll_month}</div>
              </div>
              <button type="button" onClick={() => setViewingPayroll(null)} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              {viewingPayroll.breakdown_lines.map((line, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <span>{lang === 'ar' ? line.label_ar : line.label_en}</span>
                  <span className={`font-bold tabular-nums ${line.kind === 'deduction' ? 'text-red-600' : line.kind === 'addition' ? 'text-emerald-700' : ''}`}>
                    {line.kind === 'info' ? '—' : formatMoney(line.amount, viewingPayroll.currency)}
                  </span>
                </div>
              ))}
              <div className="flex items-center justify-between p-3 rounded-xl bg-teal-50 dark:bg-teal-950/50 text-sm font-extrabold tabular-nums">
                <span>{lang === 'ar' ? 'صافي الراتب' : 'Net Salary'}</span>
                <span className="text-teal-800 dark:text-teal-300">{formatMoney(viewingPayroll.net_salary, viewingPayroll.currency)}</span>
              </div>
              {viewingPayroll.approved_at && (
                <div className="text-[11px] text-slate-500">
                  {lang === 'ar' ? 'اعتمد بواسطة' : 'Approved by'}: {viewingPayroll.approved_by} ({viewingPayroll.approved_at})
                </div>
              )}
              {viewingPayroll.paid_at && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  {lang === 'ar' ? 'دُفع بواسطة' : 'Paid by'}: {viewingPayroll.paid_by} ({viewingPayroll.paid_at})
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Adjustment Modal */}
      {adjTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={() => setAdjTarget(null)}>
          <form onSubmit={handleSaveAdjustment} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-extrabold">
                {lang === 'ar' ? `تسوية مالية: ${adjTarget.employee_name}` : `Adjustment: ${adjTarget.employee_name}`}
              </h3>
              <button type="button" onClick={() => setAdjTarget(null)} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAdjType('addition')}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold border ${adjType === 'addition' ? 'bg-emerald-700 text-white border-emerald-700' : 'border-slate-200 dark:border-slate-700'}`}
                >
                  {lang === 'ar' ? 'إضافة / مكافأة' : 'Addition / Bonus'}
                </button>
                <button
                  type="button"
                  onClick={() => setAdjType('deduction')}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold border ${adjType === 'deduction' ? 'bg-red-700 text-white border-red-700' : 'border-slate-200 dark:border-slate-700'}`}
                >
                  {lang === 'ar' ? 'خصم موثق' : 'Deduction'}
                </button>
              </div>
              <input
                type="number"
                min={0.01}
                step="any"
                required
                inputMode="decimal"
                placeholder={lang === 'ar' ? `المبلغ (${currency})` : `Amount (${currency})`}
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
              />
              <input
                type="text"
                required
                placeholder={lang === 'ar' ? 'السبب الموثق (إلزامي)' : 'Reason (required)'}
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjTarget(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
                {t.common.cancel}
              </button>
              <button type="submit" disabled={saving} className="min-h-[44px] px-5 rounded-xl bg-teal-700 text-white text-xs font-extrabold disabled:opacity-50">
                {saving ? '...' : t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
