/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Main container view for "إدارة الأقسام والموظفين" (Staff Departments, Attendance,
 * Leaves, Holidays, Payroll, Adjustments, Reports & Work Policies).
 * Independent from Student Management views and gated by granular HR permissions.
 */

import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Building2,
  Users,
  Clock,
  CalendarOff,
  Wallet,
  Scale,
  FileBarChart2,
  Settings,
} from 'lucide-react';
import type { TeacherSettings } from '../../types';
import type { ActiveDepartmentSession } from '../DepartmentGateModal';
import type { HrLang } from '../../types/hr';
import {
  canAccessAnyHrFeature,
  hasHrSubPermission,
  type HrActorContext,
} from '../../services/hrAccessGuard';
import { resolveHrActorContext } from '../../services/hrService';
import { HrDashboardTab } from './HrDashboardTab';
import { HrDepartmentsTab } from './HrDepartmentsTab';
import { HrEmployeesTab } from './HrEmployeesTab';
import { HrAttendanceTab } from './HrAttendanceTab';
import { HrLeavesHolidaysTab } from './HrLeavesHolidaysTab';
import { HrPayrollTab } from './HrPayrollTab';
import { HrReportsTab } from './HrReportsTab';
import { HrSettingsTab } from './HrSettingsTab';
import { HrEmptyState, HrLoadingState } from './HrSharedUi';
import { getHrText } from './hrI18n';

interface HrDepartmentsModuleViewProps {
  teacher: TeacherSettings;
  activeSession: ActiveDepartmentSession | null;
  onSettingsUpdated?: () => void;
}

type HrSubTab =
  | 'dashboard'
  | 'departments'
  | 'employees'
  | 'attendance'
  | 'leaves'
  | 'payroll'
  | 'adjustments'
  | 'reports'
  | 'settings';

export const HrDepartmentsModuleView: React.FC<HrDepartmentsModuleViewProps> = ({
  teacher,
  activeSession,
  onSettingsUpdated,
}) => {
  const lang: HrLang = 'ar';
  const [actor, setActor] = useState<HrActorContext | null>(null);
  const [activeTab, setActiveTab] = useState<HrSubTab>('dashboard');
  const [jumpDeptId, setJumpDeptId] = useState<number | null>(null);

  const t = getHrText(lang);
  const currency = teacher.currency_symbol || t.common.currencyFallback;

  useEffect(() => {
    if (!activeSession) return;
    void resolveHrActorContext(activeSession, teacher).then(setActor);
  }, [activeSession, teacher]);

  if (!actor) return <HrLoadingState label={t.common.loading} />;

  if (!canAccessAnyHrFeature(actor)) {
    return (
      <div className="max-w-lg mx-auto my-12 px-4">
        <HrEmptyState title={t.common.noPermission} />
      </div>
    );
  }

  const canPayroll =
    hasHrSubPermission(actor, 'hr_view_payroll') ||
    hasHrSubPermission(actor, 'hr_edit_payroll') ||
    hasHrSubPermission(actor, 'hr_approve_payroll') ||
    hasHrSubPermission(actor, 'hr_mark_payroll_paid');

  const allTabs: Array<{ id: HrSubTab; label: string; Icon: React.FC<{ className?: string }>; visible: boolean }> = [
    { id: 'dashboard', label: t.tabs.dashboard, Icon: LayoutDashboard, visible: true },
    { id: 'departments', label: t.tabs.departments, Icon: Building2, visible: true },
    { id: 'employees', label: t.tabs.employees, Icon: Users, visible: true },
    { id: 'attendance', label: t.tabs.attendance, Icon: Clock, visible: true },
    { id: 'leaves', label: t.tabs.leaves, Icon: CalendarOff, visible: true },
    { id: 'payroll', label: t.tabs.payroll, Icon: Wallet, visible: canPayroll },
    { id: 'adjustments', label: t.tabs.adjustments, Icon: Scale, visible: canPayroll },
    { id: 'reports', label: t.tabs.reports, Icon: FileBarChart2, visible: true },
    {
      id: 'settings',
      label: t.tabs.settings,
      Icon: Settings,
      visible: hasHrSubPermission(actor, 'hr_manage_departments'),
    },
  ];
  const tabs = allTabs.filter((x) => x.visible);

  const safeActiveTab = tabs.some((x) => x.id === activeTab) ? activeTab : 'dashboard';

  return (
    <div
      dir="rtl"
      className="max-w-7xl mx-auto px-3 sm:px-6 pt-4 pb-24 lg:pb-10 space-y-4"
    >
      {/* Module Header */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
          {t.moduleTitle}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {t.moduleSubtitle}
        </p>
      </div>

      {/* Scrollable single-line Sub-tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {tabs.map(({ id, label, Icon }) => {
          const active = safeActiveTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                active
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-teal-500'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Sub-tab Content */}
      {safeActiveTab === 'dashboard' && (
        <HrDashboardTab
          actor={actor}
          currency={currency}
          lang={lang}
          onJumpTab={(tab) => setActiveTab(tab as HrSubTab)}
        />
      )}
      {safeActiveTab === 'departments' && (
        <HrDepartmentsTab
          actor={actor}
          currency={currency}
          lang={lang}
          teacher={teacher}
          onSettingsUpdated={onSettingsUpdated}
          onSelectDepartmentEmployees={(deptId) => {
            setJumpDeptId(deptId);
            setActiveTab('employees');
          }}
        />
      )}
      {safeActiveTab === 'employees' && (
        <HrEmployeesTab
          actor={actor}
          currency={currency}
          lang={lang}
          initialDepartmentId={jumpDeptId}
        />
      )}
      {safeActiveTab === 'attendance' && <HrAttendanceTab actor={actor} lang={lang} />}
      {safeActiveTab === 'leaves' && <HrLeavesHolidaysTab actor={actor} lang={lang} />}
      {safeActiveTab === 'payroll' && canPayroll && (
        <HrPayrollTab actor={actor} currency={currency} lang={lang} mode="payroll" />
      )}
      {safeActiveTab === 'adjustments' && canPayroll && (
        <HrPayrollTab actor={actor} currency={currency} lang={lang} mode="adjustments" />
      )}
      {safeActiveTab === 'reports' && (
        <HrReportsTab actor={actor} currency={currency} lang={lang} />
      )}
      {safeActiveTab === 'settings' && (
        <HrSettingsTab actor={actor} currency={currency} lang={lang} />
      )}
    </div>
  );
};
