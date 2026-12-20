/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Work & Deduction Policy Settings Tab: explicit opt-in payroll deduction rules per department.
 * ZERO automatic deductions run unless the manager explicitly enables and configures them.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { ShieldAlert, Save } from 'lucide-react';
import type { HrDeductionPolicy, HrDepartment, HrLang } from '../../types/hr';
import { hasHrSubPermission, type HrActorContext } from '../../services/hrAccessGuard';
import { getDepartments, updateDepartment } from '../../services/hrService';
import { DEFAULT_DEDUCTION_POLICY } from '../../services/hrCalculations';
import { showAppToast } from '../../services/appDialogService';
import { HrEmptyState, HrErrorBanner, HrLoadingState } from './HrSharedUi';
import { ModernSelect } from '../common/ModernSelect';
import { getHrText } from './hrI18n';

interface HrSettingsTabProps {
  actor: HrActorContext;
  currency: string;
  lang: HrLang;
}

export const HrSettingsTab: React.FC<HrSettingsTabProps> = ({ actor, currency, lang }) => {
  const t = getHrText(lang);
  const canManage = hasHrSubPermission(actor, 'hr_manage_departments');

  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [policy, setPolicy] = useState<HrDeductionPolicy>({ ...DEFAULT_DEDUCTION_POLICY });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDepartments = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const list = await getDepartments(actor, { includeInactive: false });
      setDepartments(list);
      if (list.length > 0 && !selectedDeptId) {
        setSelectedDeptId(list[0].id);
        setPolicy({ ...list[0].deduction_policy });
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل إعدادات العمل.');
    } finally {
      setLoading(false);
    }
  }, [actor, selectedDeptId]);

  useEffect(() => {
    void loadDepartments();
  }, [loadDepartments]);

  const handleSelectDept = (id: number) => {
    setSelectedDeptId(id);
    const dept = departments.find((d) => d.id === id);
    if (dept) setPolicy({ ...dept.deduction_policy });
  };

  const handleSave = async () => {
    if (!selectedDeptId) return;
    try {
      setSaving(true);
      await updateDepartment(actor, selectedDeptId, {
        deduction_policy: policy,
        reason: 'تحديث سياسة احتساب الرواتب والخصومات',
      });
      showAppToast('تم حفظ سياسة احتساب الرواتب بنجاح.', 'success');
      await loadDepartments();
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر حفظ السياسة.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <HrLoadingState label={t.common.loading} />;
  if (error) return <HrErrorBanner message={error} onRetry={() => void loadDepartments()} />;
  if (departments.length === 0) {
    return (
      <HrEmptyState
        title={lang === 'ar' ? 'أضف قسم عمل أولًا' : 'Add a department first'}
        description={
          lang === 'ar'
            ? 'يمكنك ضبط سياسة احتساب اليوم والخصومات لكل قسم بعد إنشائه.'
            : 'Configure workday and deduction rules per department after creating one.'
        }
      />
    );
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5 leading-relaxed">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <span>
          {lang === 'ar'
            ? 'النظام لا يطبّق أي خصم تلقائي للغياب أو التأخير افتراضيًا. لن يُخصم أي مبلغ تلقائيًا إلا إذا فعّلت خيار "تفعيل الخصومات التلقائية" وحددت القواعد صراحة.'
            : 'No automatic absence or lateness deductions run by default. Automatic deductions apply only when explicitly enabled and configured below.'}
        </span>
      </div>

      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            {t.common.department}
          </label>
          <ModernSelect
            value={selectedDeptId !== null ? String(selectedDeptId) : ''}
            onChange={(val) => handleSelectDept(Number(val))}
            title="اختيار القسم"
            placeholder="اختر القسم..."
            triggerClassName="min-h-[44px] text-sm font-bold"
            options={departments.map((d) => ({ value: String(d.id), label: d.name }))}
          />
        </div>

        {/* Master Toggle */}
        <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer min-h-[52px]">
          <div>
            <div className="text-sm font-extrabold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'تفعيل الخصومات التلقائية عند حساب المسودة' : 'Enable automatic deductions'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'عند التعطيل، تظل الإضافات والخصومات يدوية وموثقة فقط.'
                : 'When disabled, only documented manual adjustments apply.'}
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!canManage}
            checked={policy.autoDeductionsEnabled}
            onChange={(e) => setPolicy((p) => ({ ...p, autoDeductionsEnabled: e.target.checked }))}
            className="w-5 h-5 accent-teal-700 shrink-0"
          />
        </label>

        {/* Workday calculation */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {lang === 'ar' ? 'طريقة حساب قيمة يوم العمل' : 'Workday Rate Divisor'}
            </label>
            <ModernSelect
              disabled={!canManage}
              value={policy.workDayDivisorMode}
              onChange={(val) =>
                setPolicy((p) => ({
                  ...p,
                  workDayDivisorMode: val as HrDeductionPolicy['workDayDivisorMode'],
                }))
              }
              title="طريقة حساب قيمة يوم العمل"
              triggerClassName="min-h-[44px] text-sm font-semibold"
              options={[
                { value: 'scheduled_days', label: 'أيام العمل المقررة بالشهر' },
                { value: 'calendar_days', label: 'عدد أيام الشهر الميلادي' },
                { value: 'fixed_30', label: 'قاسم ثابت (مثلاً 30 يومًا)' },
              ]}
            />
          </div>
          {policy.workDayDivisorMode === 'fixed_30' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'ar' ? 'القاسم الثابت' : 'Fixed Divisor Days'}
              </label>
              <input
                type="number"
                disabled={!canManage}
                min={1}
                max={31}
                value={policy.fixedDivisor}
                onChange={(e) => setPolicy((p) => ({ ...p, fixedDivisor: Number(e.target.value) || 30 }))}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white"
              />
            </div>
          )}
        </div>

        {/* Paid Leaves & Holidays */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer min-h-[48px]">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
              {lang === 'ar' ? 'الإجازات مدفوعة الأجر' : 'Paid leaves'}
            </span>
            <input
              type="checkbox"
              disabled={!canManage}
              checked={policy.paidLeaves}
              onChange={(e) => setPolicy((p) => ({ ...p, paidLeaves: e.target.checked }))}
              className="w-4 h-4 accent-teal-700"
            />
          </label>
          <label className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer min-h-[48px]">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
              {lang === 'ar' ? 'العطلات مدفوعة الأجر' : 'Paid holidays'}
            </span>
            <input
              type="checkbox"
              disabled={!canManage}
              checked={policy.paidHolidays}
              onChange={(e) => setPolicy((p) => ({ ...p, paidHolidays: e.target.checked }))}
              className="w-4 h-4 accent-teal-700"
            />
          </label>
        </div>

        {/* Absence & Lateness rules */}
        {policy.autoDeductionsEnabled && (
          <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="space-y-2">
              <label className="flex items-center justify-between gap-2 cursor-pointer min-h-[44px]">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'خصم يوم الغياب تلقائيًا' : 'Auto-deduct absent days'}
                </span>
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={policy.deductAbsenceEnabled}
                  onChange={(e) => setPolicy((p) => ({ ...p, deductAbsenceEnabled: e.target.checked }))}
                  className="w-4 h-4 accent-teal-700"
                />
              </label>
              {policy.deductAbsenceEnabled && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'معامل خصم اليوم الواحد (مثال: 1 = يوم، 1.5 = يوم ونصف)' : 'Absence day multiplier'}
                  </label>
                  <input
                    type="number"
                    disabled={!canManage}
                    min={0}
                    step="0.25"
                    value={policy.absenceDayMultiplier}
                    onChange={(e) =>
                      setPolicy((p) => ({ ...p, absenceDayMultiplier: Number(e.target.value) || 0 }))
                    }
                    className="w-full sm:w-48 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-center justify-between gap-2 cursor-pointer min-h-[44px]">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'خصم التأخير تلقائيًا' : 'Auto-deduct lateness'}
                </span>
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={policy.deductLateEnabled}
                  onChange={(e) => setPolicy((p) => ({ ...p, deductLateEnabled: e.target.checked }))}
                  className="w-4 h-4 accent-teal-700"
                />
              </label>
              {policy.deductLateEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'ar' ? 'طريقة خصم التأخير' : 'Late Deduction Mode'}
                    </label>
                    <ModernSelect
                      disabled={!canManage}
                      value={policy.lateDeductionMode}
                      onChange={(val) =>
                        setPolicy((p) => ({
                          ...p,
                          lateDeductionMode: val as HrDeductionPolicy['lateDeductionMode'],
                        }))
                      }
                      title="طريقة خصم التأخير"
                      triggerClassName="min-h-[44px] text-sm font-semibold"
                      options={[
                        { value: 'per_minute', label: 'لكل دقيقة تأخير' },
                        { value: 'per_hour', label: 'بالساعة النسبية' },
                        { value: 'after_threshold', label: 'بعد تجاوز حد شهري بالدقائق' },
                      ]}
                    />
                  </div>

                  {policy.lateDeductionMode === 'after_threshold' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? 'الحد الشهري المعفى (دقائق)' : 'Monthly Exempt Minutes'}
                      </label>
                      <input
                        type="number"
                        disabled={!canManage}
                        min={0}
                        value={policy.lateThresholdMinutes}
                        onChange={(e) =>
                          setPolicy((p) => ({ ...p, lateThresholdMinutes: Number(e.target.value) || 0 }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'ar' ? 'قيمة الوحدة' : 'Rate Calculation'}
                    </label>
                    <ModernSelect
                      disabled={!canManage}
                      value={policy.lateRateMode}
                      onChange={(val) =>
                        setPolicy((p) => ({
                          ...p,
                          lateRateMode: val as HrDeductionPolicy['lateRateMode'],
                        }))
                      }
                      title="قيمة الوحدة"
                      triggerClassName="min-h-[44px] text-sm font-semibold"
                      options={[
                        { value: 'proportional', label: 'نسبيًا من الراتب الأساسي وساعات الدوام' },
                        { value: 'fixed_per_unit', label: 'مبلغ ثابت لكل وحدة' },
                      ]}
                    />
                  </div>

                  {policy.lateRateMode === 'fixed_per_unit' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? `المبلغ الثابت (${currency})` : `Fixed Amount (${currency})`}
                      </label>
                      <input
                        type="number"
                        disabled={!canManage}
                        min={0}
                        step="any"
                        value={policy.lateFixedAmountPerUnit}
                        onChange={(e) =>
                          setPolicy((p) => ({ ...p, lateFixedAmountPerUnit: Number(e.target.value) || 0 }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'ar'
                  ? `الحد الأدنى لإجمالي الخصم التلقائي (${currency}) — 0 يعني بدون حد أدنى`
                  : `Minimum auto-deduction threshold (${currency})`}
              </label>
              <input
                type="number"
                disabled={!canManage}
                min={0}
                step="any"
                value={policy.minimumDeductionThreshold}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, minimumDeductionThreshold: Number(e.target.value) || 0 }))
                }
                className="w-full sm:w-48 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white"
              />
            </div>
          </div>
        )}

        {canManage && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? '...' : t.common.save}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
