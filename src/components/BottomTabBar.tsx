import React from 'react';
import { Home, CheckSquare, Users, CreditCard, Award, MoreHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import { isTabPermitted } from '../constants/permissions';

interface BottomTabBarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  onOpenMoreMenu: () => void;
  activePermissions: string[] | null;
}

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  currentTab,
  onSelectTab,
  onOpenMoreMenu,
  activePermissions,
}) => {
  const primaryTabs = [
    { id: 'dashboard', label: 'الرئيسية', icon: Home },
    { id: 'attendance', label: 'الحضور', icon: CheckSquare },
    { id: 'students', label: 'الطلاب', icon: Users },
    { id: 'payments', label: 'الماليات', icon: CreditCard },
    { id: 'exams', label: 'الدرجات', icon: Award },
  ].filter((item) => isTabPermitted(item.id, activePermissions));

  const isMoreActive = !primaryTabs.some((t) => t.id === currentTab);
  const totalCols = primaryTabs.length + 1;

  return (
    <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe shadow-[0_-4px_20px_rgba(15,23,42,0.06)]">
      <div
        className="grid h-16 items-center px-1"
        style={{ gridTemplateColumns: `repeat(${totalCols}, minmax(0, 1fr))` }}
      >
        {primaryTabs.map((item) => {
          const Icon = item.icon;
          const active = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center h-full min-h-[44px] px-0.5 transition-colors duration-75 active:scale-90 ${
                active
                  ? 'text-teal-700 dark:text-teal-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="bottom-tab-active-pill"
                  transition={{ duration: 0.02, ease: 'linear' }}
                  className="absolute top-0 inset-x-2 h-0.5 rounded-full bg-teal-700 dark:bg-teal-400"
                />
              )}
              <Icon
                className={`w-[19px] h-[19px] transition-transform duration-75 ${
                  active ? 'stroke-[2.4] -translate-y-0.5 scale-105' : 'stroke-[1.8]'
                }`}
              />
              <span className="text-[10px] sm:text-[11px] mt-1 tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}

        {/* More Tab */}
        <button
          type="button"
          onClick={onOpenMoreMenu}
          className={`relative flex flex-col items-center justify-center h-full min-h-[44px] px-0.5 transition-colors duration-75 active:scale-90 ${
            isMoreActive
              ? 'text-teal-700 dark:text-teal-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          {isMoreActive && (
            <motion.span
              layoutId="bottom-tab-active-pill"
              transition={{ duration: 0.02, ease: 'linear' }}
              className="absolute top-0 inset-x-2 h-0.5 rounded-full bg-teal-700 dark:bg-teal-400"
            />
          )}
          <MoreHorizontal
            className={`w-[19px] h-[19px] transition-transform duration-75 ${
              isMoreActive ? 'stroke-[2.4] -translate-y-0.5 scale-105' : 'stroke-[1.8]'
            }`}
          />
          <span className="text-[10px] sm:text-[11px] mt-1 tracking-tight whitespace-nowrap">
            المزيد
          </span>
        </button>
      </div>
    </div>
  );
};
