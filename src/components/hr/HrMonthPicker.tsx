/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modern RTL Arabic Month Picker replacing native <input type="month" /> wheels.
 * Supports quick previous/next month arrows and a sleek year + 12-month modal grid.
 */

import React, { useState, useEffect } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { formatLocalPayrollMonth } from '../../services/hrDateUtils';
import { getNextMonthKey, getPreviousMonthKey } from '../../services/hrCalculations';

export const ARABIC_MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

export function formatArabicMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey || '');
  if (!match) return monthKey || 'اختر الشهر';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const name = ARABIC_MONTH_NAMES[monthIdx] || match[2];
  return `${name} ${year}`;
}

interface HrMonthPickerProps {
  value: string;
  onChange: (nextMonth: string) => void;
  label?: string;
  compact?: boolean;
  className?: string;
}

export const HrMonthPicker: React.FC<HrMonthPickerProps> = ({
  value,
  onChange,
  label,
  compact = false,
  className = '',
}) => {
  const currentMonthKey = formatLocalPayrollMonth();
  const safeValue = /^\d{4}-\d{2}$/.test(value) ? value : currentMonthKey;
  const [selectedYear, selectedMonthNum] = safeValue.split('-').map(Number);

  const [isOpen, setIsOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(selectedYear);

  useEffect(() => {
    if (isOpen) {
      setPickerYear(selectedYear);
    }
  }, [isOpen, selectedYear]);

  const handleSelectMonth = (monthIndex: number) => {
    const next = `${pickerYear}-${String(monthIndex + 1).padStart(2, '0')}`;
    onChange(next);
    setIsOpen(false);
  };

  const handleSelectCurrent = () => {
    onChange(currentMonthKey);
    setIsOpen(false);
  };

  const btnHeight = compact ? 'min-h-[40px]' : 'min-h-[44px]';

  return (
    <div className={className}>
      {label && (
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
          {label}
        </label>
      )}

      <div
        className={`flex items-stretch rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 overflow-hidden transition focus-within:ring-2 focus-within:ring-teal-500 ${btnHeight}`}
      >
        <button
          type="button"
          onClick={() => onChange(getPreviousMonthKey(safeValue))}
          aria-label="الشهر السابق"
          title="الشهر السابق"
          className="w-11 shrink-0 flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition active:scale-95 border-l border-slate-200/80 dark:border-slate-700/80"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          className="flex-1 min-w-0 px-3 flex items-center justify-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white hover:bg-teal-50/70 dark:hover:bg-teal-950/40 transition tabular-nums whitespace-nowrap"
        >
          <Calendar className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <span className="truncate">{formatArabicMonthLabel(safeValue)}</span>
        </button>

        <button
          type="button"
          onClick={() => onChange(getNextMonthKey(safeValue))}
          aria-label="الشهر التالي"
          title="الشهر التالي"
          className="w-11 shrink-0 flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition active:scale-95 border-r border-slate-200/80 dark:border-slate-700/80"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {isOpen && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="اختيار الشهر"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setIsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 flex items-center justify-center">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    اختر الشهر
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    المحدد: {formatArabicMonthLabel(safeValue)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="إغلاق"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Year Switcher */}
            <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPickerYear((y) => y - 1)}
                aria-label="السنة السابقة"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition active:scale-95"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <div className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums tracking-wide">
                {pickerYear}
              </div>
              <button
                type="button"
                onClick={() => setPickerYear((y) => y + 1)}
                aria-label="السنة التالية"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition active:scale-95"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            </div>

            {/* 3x4 Arabic Month Grid */}
            <div className="px-5 py-3 grid grid-cols-3 gap-2">
              {ARABIC_MONTH_NAMES.map((monthName, idx) => {
                const candidate = `${pickerYear}-${String(idx + 1).padStart(2, '0')}`;
                const isSelected = pickerYear === selectedYear && idx + 1 === selectedMonthNum;
                const isCurrentMonth = candidate === currentMonthKey;

                return (
                  <button
                    key={monthName}
                    type="button"
                    onClick={() => handleSelectMonth(idx)}
                    className={`min-h-[48px] px-2 rounded-2xl text-xs font-extrabold transition active:scale-95 flex flex-col items-center justify-center border ${
                      isSelected
                        ? 'bg-teal-700 text-white border-teal-700 shadow-md shadow-teal-900/25'
                        : isCurrentMonth
                          ? 'bg-teal-50/70 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border-teal-400/70 dark:border-teal-600'
                          : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700 hover:border-teal-500 hover:bg-teal-50/40 dark:hover:bg-teal-950/30'
                    }`}
                  >
                    <span>{monthName}</span>
                    <span
                      className={`text-[10px] tabular-nums mt-0.5 ${
                        isSelected ? 'text-teal-100' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Footer Actions */}
            <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-slate-800/40 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleSelectCurrent}
                className="min-h-[40px] px-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800 text-xs font-extrabold transition"
              >
                الشهر الحالي
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
