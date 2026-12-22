import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface ModernSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  group?: string;
  disabled?: boolean;
}

interface ModernSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ModernSelectOption[];
  title: string;
  placeholder?: string;
  layout?: 'list' | 'grid';
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  ariaLabel?: string;
  keepOpenOnSelect?: boolean;
  onOpen?: () => void;
}

export const ModernSelect: React.FC<ModernSelectProps> = ({
  value,
  onChange,
  options,
  title,
  placeholder = 'اختر...',
  layout = 'list',
  searchable,
  disabled = false,
  className = '',
  triggerClassName = '',
  ariaLabel,
  keepOpenOnSelect = false,
  onOpen,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const showSearch = searchable ?? (layout === 'list' && options.length > 8);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q)) ||
        (opt.group && opt.group.toLowerCase().includes(q))
    );
  }, [options, query]);

  const { ungrouped, groupedSections } = useMemo(() => {
    const topItems: ModernSelectOption[] = [];
    const groupsMap = new Map<string, ModernSelectOption[]>();

    filteredOptions.forEach((opt) => {
      if (!opt.group) {
        topItems.push(opt);
      } else {
        const list = groupsMap.get(opt.group) || [];
        list.push(opt);
        groupsMap.set(opt.group, list);
      }
    });

    return {
      ungrouped: topItems,
      groupedSections: Array.from(groupsMap.entries()),
    };
  }, [filteredOptions]);

  const handleOpen = () => {
    if (disabled) return;
    onOpen?.();
    setQuery('');
    setIsOpen(true);
  };

  const handleSelect = (opt: ModernSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    if (!keepOpenOnSelect) {
      setIsOpen(false);
    }
  };

  return (
    <div className={className}>
      <button
        type="button"
        disabled={disabled}
        onClick={handleOpen}
        aria-label={ariaLabel || title}
        className={`w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2 hover:border-teal-500 dark:hover:border-teal-500 disabled:opacity-50 disabled:cursor-not-allowed transition text-right ${triggerClassName}`}
      >
        <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown className="w-4 h-4 shrink-0 text-slate-400" />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir="rtl"
            onClick={(e) => {
              e.stopPropagation();
              if (!keepOpenOnSelect) setIsOpen(false);
            }}
            className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm pt-[max(env(safe-area-inset-top,0px),16px)] px-0 pb-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl max-h-full sm:max-h-[85dvh] flex flex-col overflow-hidden text-right pb-[env(safe-area-inset-bottom,0px)]"
            >
            {/* Mobile Sheet Handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>

            {/* Header with Prominent Close Button */}
            <div className="shrink-0 px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white break-words leading-snug">
                  {title}
                </h3>
                {selectedOption && (
                  <p className="text-[11px] text-teal-700 dark:text-teal-400 font-bold break-words leading-snug mt-0.5">
                    المحدد حالياً: {selectedOption.label}
                  </p>
                )}
                {keepOpenOnSelect && (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold mt-0.5">
                    اضغط على أي اختيار للتجربة والحفظ — ثم اضغط ✕ للإغلاق
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="إغلاق"
                className="shrink-0 w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Optional Search */}
            {showSearch && (
              <div className="shrink-0 px-4 pt-3">
                <div className="relative">
                  <Search className="w-4 h-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    inputMode="search"
                    autoComplete="off"
                    autoCorrect="on"
                    autoCapitalize="none"
                    spellCheck={true}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="ابحث داخل القائمة..."
                    className="w-full min-h-[40px] pr-9 pl-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-hidden"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="absolute left-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Options Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
              {filteredOptions.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد نتائج مطابقة للبحث.
                </div>
              ) : (
                <>
                  {ungrouped.length > 0 && (
                    <div className="space-y-2">
                      {ungrouped.map((opt) => {
                        const isSelected = opt.value === value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={opt.disabled}
                            onClick={() => handleSelect(opt)}
                            className={`w-full min-h-[44px] px-4 py-2.5 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 transition active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-right ${
                              isSelected
                                ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 text-teal-800 dark:text-teal-200 shadow-xs'
                                : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-200 hover:border-teal-400 dark:hover:border-teal-600'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="whitespace-normal break-words leading-snug">{opt.label}</div>
                              {opt.sublabel && (
                                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-normal break-words leading-snug mt-0.5">
                                  {opt.sublabel}
                                </div>
                              )}
                            </div>
                            <span
                              className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center border transition ${
                                isSelected
                                  ? 'bg-teal-600 border-teal-600 text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {groupedSections.map(([groupLabel, items]) => (
                    <div key={groupLabel} className="space-y-2.5">
                      <div className="text-xs font-extrabold text-teal-700 dark:text-teal-400 px-1 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                        {groupLabel}
                      </div>

                      <div
                        className={
                          layout === 'grid'
                            ? 'grid grid-cols-2 sm:grid-cols-3 gap-2'
                            : 'space-y-2'
                        }
                      >
                        {items.map((opt) => {
                          const isSelected = opt.value === value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={opt.disabled}
                              onClick={() => handleSelect(opt)}
                              className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-right ${
                                isSelected
                                  ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 text-teal-800 dark:text-teal-200 shadow-xs'
                                  : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-200 hover:border-teal-400 dark:hover:border-teal-600'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="whitespace-normal break-words leading-snug">{opt.label}</div>
                                {opt.sublabel && (
                                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 whitespace-normal break-words leading-snug mt-0.5">
                                    {opt.sublabel}
                                  </div>
                                )}
                              </div>
                              <span
                                className={`shrink-0 w-4 h-4 rounded-full flex items-center justify-center border transition ${
                                  isSelected
                                    ? 'bg-teal-600 border-teal-600 text-white'
                                    : 'border-slate-300 dark:border-slate-600'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
};
