import React from 'react';
import { ShieldCheck, Sun, Moon, ArrowLeftRight } from 'lucide-react';
import { isTabPermitted } from '../constants/permissions';

interface NavbarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  isDark: boolean;
  onToggleDark: () => void;
  isOnline: boolean;
  activePermissions: string[] | null;
  activeDepartmentLabel: string;
  onSwitchDepartment: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  isDark,
  onToggleDark,
  activePermissions,
  activeDepartmentLabel,
  onSwitchDepartment,
}) => {
  const navItems = [
    { id: 'dashboard', label: 'الرئيسية' },
    { id: 'teacher-profile', label: 'بيانات المستر' },
    { id: 'attendance', label: 'تسجيل الحضور' },
    { id: 'students', label: 'شؤون الطلاب' },
    { id: 'exams', label: 'الامتحانات والدرجات' },
    { id: 'payments', label: 'الماليات والفواتير' },
    { id: 'report', label: 'تقرير الطالب الشامل' },
    { id: 'whatsapp', label: 'رسائل الواتساب' },
    { id: 'centers', label: 'المراكز والمجموعات والمواد' },
    { id: 'schedule', label: 'الجدول الأسبوعي' },
    { id: 'hr-departments', label: 'الأقسام والموظفون' },
    { id: 'files', label: 'الملفات' },
    { id: 'sounds', label: 'الأصوات' },
    { id: 'storage-location', label: 'مكان التخزين' },
    { id: 'backup', label: 'النسخ الاحتياطي والإعدادات' },
    { id: 'about', label: 'About' },
  ].filter((item) => isTabPermitted(item.id, activePermissions));

  const canOpenDashboard = isTabPermitted('dashboard', activePermissions);

  return (
    <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
        {/* Zone 1: Single element brand wordmark with academic icon */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-sm">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
              <path d="M6 12v5c3 3 9 3 12 0v-5" />
            </svg>
          </div>
          <button
            type="button"
            onClick={() => {
              if (canOpenDashboard) onSelectTab('dashboard');
            }}
            className="text-right text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap"
          >
            Al-Edara <span className="text-teal-700 dark:text-teal-400 font-bold">(الإدارة)</span>
          </button>
        </div>

        {/* Zone 2: Desktop Navigation Links */}
        <nav className="hidden lg:flex items-center gap-1 overflow-x-auto text-xs font-semibold text-slate-600 dark:text-slate-300">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`px-2.5 py-1.5 rounded-lg whitespace-nowrap transition-colors shrink-0 ${
                currentTab === item.id ||
                (item.id === 'centers' && currentTab === 'subjects')
                  ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 font-bold'
                  : 'hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Department Switcher, Offline Indicator, Theme */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Active Department + Switch Button */}
          <button
            type="button"
            onClick={onSwitchDepartment}
            title="تبديل القسم الحالي"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-teal-50 hover:bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:hover:bg-teal-900/70 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/70 whitespace-nowrap transition active:scale-95"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
            <span className="max-w-[110px] sm:max-w-[150px] truncate">{activeDepartmentLabel}</span>
          </button>

          {/* Offline/Online local indicator */}
          <div
            title="يعمل التطبيق بنظام SQLite المحلي 100% دون الحاجة إلى إنترنت"
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60 whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>محلي 100%</span>
          </div>

          {/* Theme Switcher */}
          <button
            onClick={onToggleDark}
            aria-label="تبديل الوضع الليلي والنهاري"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
          </button>
        </div>
      </div>
    </header>
  );
};
