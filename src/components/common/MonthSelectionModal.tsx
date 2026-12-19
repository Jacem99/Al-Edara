import React from 'react';
import { Calendar, Check, FileSpreadsheet, FileText, Upload, X } from 'lucide-react';

const ARABIC_MONTH_NAMES = [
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
];

export const UNDATED_MONTH_KEY = '__undated__';

export function formatMonthKeyArabic(key: string): string {
  if (!key || key === UNDATED_MONTH_KEY) return 'بدون تاريخ محدد';
  const parts = key.split('-');
  if (parts.length !== 2) return key;
  const idx = parseInt(parts[1], 10) - 1;
  const name = ARABIC_MONTH_NAMES[idx];
  return name ? `${name} ${parts[0]}` : key;
}

export function sortMonthKeysDesc(keys: string[]): string[] {
  return Array.from(new Set(keys)).sort((a, b) => {
    if (a === UNDATED_MONTH_KEY) return 1;
    if (b === UNDATED_MONTH_KEY) return -1;
    return b.localeCompare(a);
  });
}

export function buildCalendarMonthOptions(extraMonthKeys: string[] = []): MonthOptionItem[] {
  const currentYear = new Date().getFullYear();
  const keys = new Set<string>(
    extraMonthKeys.filter((k) => /^\d{4}-\d{2}$/.test((k || '').trim()))
  );
  for (const year of [currentYear - 1, currentYear, currentYear + 1]) {
    for (let m = 1; m <= 12; m++) {
      keys.add(`${year}-${String(m).padStart(2, '0')}`);
    }
  }
  return sortMonthKeysDesc(Array.from(keys)).map((k) => ({
    month: k,
    label: formatMonthKeyArabic(k),
    countLabel: k,
    count: 1,
  }));
}

export interface MonthOptionItem {
  month: string;
  label: string;
  countLabel: string;
  count: number;
}

interface ExportMonthSelectionModalProps {
  isOpen: boolean;
  exportFormat: 'pdf' | 'excel';
  title: string;
  totalRecordsCount: number;
  totalSummaryText: string;
  monthItems: MonthOptionItem[];
  scope: 'all' | 'months';
  onScopeChange: (scope: 'all' | 'months') => void;
  selectedMonths: string[];
  onToggleMonth: (month: string) => void;
  onSelectAllMonths: () => void;
  onClearMonths: () => void;
  onConfirm: () => void;
  onClose: () => void;
  isExporting?: boolean;
}

export const ExportMonthSelectionModal: React.FC<ExportMonthSelectionModalProps> = ({
  isOpen,
  exportFormat,
  title,
  totalRecordsCount,
  totalSummaryText,
  monthItems,
  scope,
  onScopeChange,
  selectedMonths,
  onToggleMonth,
  onSelectAllMonths,
  onClearMonths,
  onConfirm,
  onClose,
  isExporting = false,
}) => {
  if (!isOpen) return null;

  const selectedCount =
    scope === 'all'
      ? totalRecordsCount
      : monthItems
          .filter((m) => selectedMonths.includes(m.month))
          .reduce((sum, m) => sum + m.count, 0);

  const canConfirm =
    !isExporting &&
    totalRecordsCount > 0 &&
    (scope === 'all' || (selectedMonths.length > 0 && selectedCount > 0));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden text-right animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div
          className={`flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0 ${
            exportFormat === 'pdf'
              ? 'bg-rose-50/70 dark:bg-rose-950/30'
              : 'bg-emerald-50/70 dark:bg-emerald-950/30'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                exportFormat === 'pdf'
                  ? 'bg-rose-600 text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {exportFormat === 'pdf' ? (
                <FileText className="w-5 h-5" />
              ) : (
                <FileSpreadsheet className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {title} ({exportFormat === 'pdf' ? 'PDF' : 'Excel'})
              </h3>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                اختر تصدير جميع الشهور أو تحديد شهور معينة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isExporting && onClose()}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {totalRecordsCount === 0 ? (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200 text-center">
              لا توجد بيانات مسجلة متاحة للتصدير حالياً.
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <div className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                  اختر نطاق التصدير:
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onScopeChange('all')}
                    disabled={isExporting}
                    className={`p-3.5 rounded-2xl border text-right transition ${
                      scope === 'all'
                        ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-600 dark:border-teal-500 ring-1 ring-teal-500'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        تصدير الكل
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-teal-100 dark:bg-teal-900/70 text-teal-800 dark:text-teal-200 tabular-nums">
                        {totalRecordsCount}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {totalSummaryText}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onScopeChange('months')}
                    disabled={isExporting}
                    className={`p-3.5 rounded-2xl border text-right transition ${
                      scope === 'months'
                        ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-600 dark:border-teal-500 ring-1 ring-teal-500'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        تصدير شهور محددة
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 tabular-nums">
                        {monthItems.length} شهر
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      اختيار شهر واحد أو عدة شهور فقط
                    </p>
                  </button>
                </div>
              </div>

              {scope === 'months' && (
                <div className="space-y-2.5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-teal-600" />
                      <span>حدد الشهور المراد تصديرها:</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onSelectAllMonths}
                        className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        تحديد الكل
                      </button>
                      <span className="text-slate-300 dark:text-slate-600">|</span>
                      <button
                        type="button"
                        onClick={onClearMonths}
                        className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:underline"
                      >
                        إلغاء التحديد
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-0.5">
                    {monthItems.map((m) => {
                      const checked = selectedMonths.includes(m.month);
                      return (
                        <button
                          key={m.month}
                          type="button"
                          onClick={() => onToggleMonth(m.month)}
                          className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-right transition ${
                            checked
                              ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-500 dark:border-teal-600 text-teal-900 dark:text-teal-100'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                checked
                                  ? 'bg-teal-600 border-teal-600 text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span className="text-xs font-extrabold truncate">{m.label}</span>
                          </div>
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {m.countLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {scope === 'months' && selectedMonths.length === 0 && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200">
                  حدد شهراً واحداً على الأقل من القائمة أعلاه للمتابعة.
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            إلغاء
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={!canConfirm}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-sm transition active:scale-95 disabled:opacity-50 ${
              exportFormat === 'pdf'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {exportFormat === 'pdf' ? (
              <FileText className="w-4 h-4 shrink-0" />
            ) : (
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
            )}
            <span>
              {isExporting
                ? 'جاري التحضير...'
                : `تصدير ${exportFormat === 'pdf' ? 'PDF' : 'Excel'} (${selectedCount})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface ImportScopePromptModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  availableMonths: MonthOptionItem[];
  scope: 'all' | 'months';
  onScopeChange: (scope: 'all' | 'months') => void;
  selectedMonths: string[];
  onToggleMonth: (month: string) => void;
  onSelectAllMonths: () => void;
  onClearMonths: () => void;
  selectAfterLoad: boolean;
  onToggleSelectAfterLoad: (checked: boolean) => void;
  onProceedPickFile: () => void;
  onClose: () => void;
}

export const ImportScopePromptModal: React.FC<ImportScopePromptModalProps> = ({
  isOpen,
  title,
  description,
  availableMonths,
  scope,
  onScopeChange,
  selectedMonths,
  onToggleMonth,
  onSelectAllMonths,
  onClearMonths,
  selectAfterLoad,
  onToggleSelectAfterLoad,
  onProceedPickFile,
  onClose,
}) => {
  if (!isOpen) return null;

  const canProceed = scope === 'all' || selectAfterLoad || selectedMonths.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden text-right animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0 bg-teal-50/70 dark:bg-teal-950/30">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{title}</h3>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
              هل تريد تحميل كل البيانات أم شهور معينة؟
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onScopeChange('all')}
                className={`p-3.5 rounded-2xl border text-right transition ${
                  scope === 'all'
                    ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-600 dark:border-teal-500 ring-1 ring-teal-500'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    تحميل كل البيانات
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-teal-100 dark:bg-teal-900/70 text-teal-800 dark:text-teal-200">
                    كامل الملف
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  استعادة كافة الشهور والسجلات الموجودة في الملف بالكامل دون تجاهل أي شهر.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onScopeChange('months')}
                className={`p-3.5 rounded-2xl border text-right transition ${
                  scope === 'months'
                    ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-600 dark:border-teal-500 ring-1 ring-teal-500'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    تحميل شهور معينة
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 tabular-nums">
                    {selectAfterLoad ? 'من الملف' : `${selectedMonths.length} شهر`}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  استعادة الشهور المحددة فقط لقاعدة البيانات دون تداخل مع بقية الشهور.
                </p>
              </button>
            </div>
          </div>

          {scope === 'months' && (
            <div className="space-y-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
              <label className="flex items-start gap-2 cursor-pointer p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <input
                  type="checkbox"
                  checked={selectAfterLoad}
                  onChange={(e) => onToggleSelectAfterLoad(e.target.checked)}
                  className="mt-0.5 w-4 h-4 text-teal-600 rounded focus:ring-teal-500 cursor-pointer"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    عرض الشهور الموجودة داخل الملف لأختار منها بعد اختياره
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    مفيد إذا كان الملف يحتوي على شهور أو سنوات قديمة تريد رؤيتها أولاً قبل الاستعادة.
                  </p>
                </div>
              </label>

              {!selectAfterLoad && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-teal-600" />
                      <span>حدد الشهور المراد استعادتها من الملف:</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onSelectAllMonths}
                        className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        تحديد الكل
                      </button>
                      <span className="text-slate-300 dark:text-slate-600">|</span>
                      <button
                        type="button"
                        onClick={onClearMonths}
                        className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:underline"
                      >
                        إلغاء التحديد
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-0.5">
                    {availableMonths.map((m) => {
                      const checked = selectedMonths.includes(m.month);
                      return (
                        <button
                          key={m.month}
                          type="button"
                          onClick={() => onToggleMonth(m.month)}
                          className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-right transition ${
                            checked
                              ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-500 dark:border-teal-600 text-teal-900 dark:text-teal-100'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                checked
                                  ? 'bg-teal-600 border-teal-600 text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span className="text-xs font-extrabold truncate">{m.label}</span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {m.month}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {scope === 'months' && !selectAfterLoad && selectedMonths.length === 0 && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200">
              حدد شهراً واحداً على الأقل من القائمة أعلاه، أو فعّل خيار «عرض الشهور الموجودة داخل الملف» للمتابعة.
            </div>
          )}

          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
            سيتم قراءة السجلات المطابقة للنطاق الذي اخترته فقط، وما يتم تحميله وتأكيده هو فقط ما يُستعاد لقاعدة البيانات دون تداخل مع أي شهور أخرى.
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            إلغاء
          </button>

          <button
            type="button"
            onClick={onProceedPickFile}
            disabled={!canProceed}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold text-white bg-teal-700 hover:bg-teal-800 shadow-sm transition active:scale-95 disabled:opacity-50"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>
              {scope === 'all'
                ? 'اختيار ملف Excel (كل البيانات)'
                : selectAfterLoad
                ? 'اختيار ملف Excel ثم تحديد الشهور'
                : `اختيار ملف Excel (${selectedMonths.length} شهر)`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface ImportMonthScopeSelectorProps {
  monthItems: MonthOptionItem[];
  scope: 'all' | 'months';
  onScopeChange: (scope: 'all' | 'months') => void;
  selectedMonths: string[];
  onToggleMonth: (month: string) => void;
  onSelectAllMonths: () => void;
  onClearMonths: () => void;
  totalRows: number;
  filteredRowsCount: number;
}

export const ImportMonthScopeSelector: React.FC<ImportMonthScopeSelectorProps> = ({
  monthItems,
  scope,
  onScopeChange,
  selectedMonths,
  onToggleMonth,
  onSelectAllMonths,
  onClearMonths,
  totalRows,
  filteredRowsCount,
}) => {
  if (monthItems.length === 0) return null;

  return (
    <div className="p-3.5 rounded-2xl bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800/70 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-extrabold text-slate-800 dark:text-slate-200">
          <Calendar className="w-4 h-4 text-teal-600 shrink-0" />
          <span>نطاق الشهور المستعادة من الملف:</span>
        </div>

        <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => onScopeChange('all')}
            className={`px-3 py-1 rounded-lg text-[11px] font-bold transition ${
              scope === 'all'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            كل الملف ({totalRows})
          </button>
          <button
            type="button"
            onClick={() => onScopeChange('months')}
            className={`px-3 py-1 rounded-lg text-[11px] font-bold transition ${
              scope === 'months'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            شهور محددة ({monthItems.length})
          </button>
        </div>
      </div>

      {scope === 'months' && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
              اختر الشهور المراد استعادتها وتسجيلها ({filteredRowsCount} سجل محدد):
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onSelectAllMonths}
                className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
              >
                تحديد الكل
              </button>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <button
                type="button"
                onClick={onClearMonths}
                className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:underline"
              >
                إلغاء التحديد
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-0.5">
            {monthItems.map((m) => {
              const checked = selectedMonths.includes(m.month);
              return (
                <button
                  key={m.month}
                  type="button"
                  onClick={() => onToggleMonth(m.month)}
                  className={`flex items-center justify-between gap-2 p-2 rounded-xl border text-right transition ${
                    checked
                      ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-500 dark:border-teal-600 text-teal-900 dark:text-teal-100'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                        checked
                          ? 'bg-teal-600 border-teal-600 text-white'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span className="text-[11px] font-extrabold truncate">{m.label}</span>
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {m.countLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredRowsCount === 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-200">
              لا توجد سجلات مطابقة للشهور المحددة حالياً — اضغط على الشهور المكتشفة بالملف أعلاه لتحديدها، ولن يُسجل أي سجل قبل تحديده.
            </div>
          )}
        </div>
      )}

      <div className="text-[11px] font-bold text-teal-800 dark:text-teal-300">
        {scope === 'all'
          ? `سيتم استعادة كافة السجلات المحمّلة من الملف (${totalRows}) إلى قاعدة البيانات.`
          : `ما يتم تحميله وتحديده فقط (${filteredRowsCount} من أصل ${totalRows}) هو الذي يُستعاد لقاعدة البيانات دون المساس بأي شهور أخرى.`}
      </div>
    </div>
  );
};
