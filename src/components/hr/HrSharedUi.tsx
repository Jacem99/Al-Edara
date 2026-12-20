/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared mobile-first UI primitives for the HR Departments & Payroll module.
 */

import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CalendarOff,
  Sun,
  XCircle,
  Loader2,
  Inbox,
} from 'lucide-react';
import type { HrAttendanceStatus, HrLang, HrPayrollStatus } from '../../types/hr';
import { getHrText } from './hrI18n';

export const HrLoadingState: React.FC<{ label?: string }> = ({ label = 'جاري التحميل...' }) => (
  <div className="flex flex-col items-center justify-center py-12 px-4 text-slate-500 dark:text-slate-400 gap-2.5">
    <Loader2 className="w-6 h-6 animate-spin text-teal-600 dark:text-teal-400" />
    <span className="text-xs font-semibold">{label}</span>
  </div>
);

export const HrEmptyState: React.FC<{ title: string; description?: string }> = ({
  title,
  description,
}) => (
  <div className="flex flex-col items-center justify-center py-12 px-4 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40">
    <Inbox className="w-8 h-8 text-slate-400 mb-2" />
    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{title}</p>
    {description && (
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm leading-relaxed">
        {description}
      </p>
    )}
  </div>
);

export const HrErrorBanner: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => (
  <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
    <div className="flex items-center gap-2 min-w-0">
      <AlertCircle className="w-4 h-4 shrink-0" />
      <span className="break-words">{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1.5 rounded-lg bg-red-600 text-white hover:bg-red-700 transition text-xs font-bold min-h-[36px]"
      >
        إعادة المحاولة
      </button>
    )}
  </div>
);

export function formatMoney(amount: number | null | undefined, currency: string): string {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return '—';
  const rounded = Math.round(Number(amount) * 100) / 100;
  return `${rounded.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency}`;
}

export const AttendanceStatusText: React.FC<{
  status: HrAttendanceStatus | 'unrecorded' | 'rest';
  lang: HrLang;
}> = ({ status, lang }) => {
  const t = getHrText(lang);
  const meta: Record<
    HrAttendanceStatus | 'unrecorded' | 'rest',
    { color: string; Icon: React.FC<{ className?: string }> }
  > = {
    present: { color: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
    late: { color: 'text-amber-700 dark:text-amber-400', Icon: Clock },
    absent: { color: 'text-red-700 dark:text-red-400', Icon: XCircle },
    leave: { color: 'text-sky-700 dark:text-sky-400', Icon: CalendarOff },
    holiday: { color: 'text-indigo-700 dark:text-indigo-400', Icon: Sun },
    unrecorded: { color: 'text-slate-500 dark:text-slate-400', Icon: Clock },
    rest: { color: 'text-slate-500 dark:text-slate-400', Icon: Sun },
  };
  const { color, Icon } = meta[status];
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap ${color}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{t.attendanceStatus[status]}</span>
    </span>
  );
};

export const PayrollStatusText: React.FC<{
  status: HrPayrollStatus;
  lang: HrLang;
}> = ({ status, lang }) => {
  const t = getHrText(lang);
  const colorMap: Record<HrPayrollStatus, string> = {
    draft: 'text-slate-600 dark:text-slate-300',
    approved: 'text-sky-700 dark:text-sky-400',
    paid: 'text-emerald-700 dark:text-emerald-400',
  };
  return (
    <span className={`text-xs font-extrabold whitespace-nowrap ${colorMap[status]}`}>
      {t.payrollStatus[status]}
    </span>
  );
};
