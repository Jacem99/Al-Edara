/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Daily Department Attendance Tab: independent from student attendance.
 * Enforces grace window, schedule snapshots, no future absence, rest/holiday awareness,
 * documented manual override, and immutable audit log viewer.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  ChevronRight,
  ChevronLeft,
  LogIn,
  LogOut,
  Edit3,
  History,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  HrAttendanceAuditLog,
  HrAttendanceStatus,
  HrDailyAttendanceRow,
  HrDailyDepartmentAttendanceView,
  HrDepartment,
  HrLang,
} from '../../types/hr';
import { hasHrSubPermission, type HrActorContext } from '../../services/hrAccessGuard';
import {
  getAttendanceAuditLogs,
  getDailyDepartmentAttendance,
  getDepartments,
  recordEmployeeAttendance,
} from '../../services/hrService';
import { formatLocalDate, formatLocalTime } from '../../services/hrDateUtils';
import { addDaysToLocalDate, computeLateMinutes } from '../../services/hrCalculations';
import { showAppToast } from '../../services/appDialogService';
import { ModernSelect } from '../common/ModernSelect';
import { AttendanceStatusText, HrEmptyState, HrErrorBanner, HrLoadingState } from './HrSharedUi';
import { getHrText } from './hrI18n';

interface HrAttendanceTabProps {
  actor: HrActorContext;
  lang: HrLang;
}

export const HrAttendanceTab: React.FC<HrAttendanceTabProps> = ({ actor, lang }) => {
  const t = getHrText(lang);
  const canRecord =
    hasHrSubPermission(actor, 'hr_record_attendance') || hasHrSubPermission(actor, 'hr_edit_attendance');
  const canEdit = hasHrSubPermission(actor, 'hr_edit_attendance');

  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [workDate, setWorkDate] = useState<string>(formatLocalDate());
  const [dailyView, setDailyView] = useState<HrDailyDepartmentAttendanceView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Manual Entry / Edit Modal
  const [editRow, setEditRow] = useState<HrDailyAttendanceRow | null>(null);
  const [statusInput, setStatusInput] = useState<HrAttendanceStatus>('present');
  const [checkInInput, setCheckInInput] = useState('');
  const [checkOutInput, setCheckOutInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [checkoutOverride, setCheckoutOverride] = useState(false);
  const [saving, setSaving] = useState(false);

  // Audit Log Modal
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<HrAttendanceAuditLog[]>([]);

  const loadDepartments = useCallback(async () => {
    const list = await getDepartments(actor, { includeInactive: false });
    setDepartments(list);
    if (list.length > 0 && !selectedDeptId) {
      setSelectedDeptId(list[0].id);
    }
    return list;
  }, [actor, selectedDeptId]);

  const loadDaily = useCallback(async (deptId: number, dateStr: string) => {
    try {
      setLoading(true);
      setError(null);
      const data = await getDailyDepartmentAttendance(actor, deptId, dateStr);
      setDailyView(data);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل حضور القسم.');
    } finally {
      setLoading(false);
    }
  }, [actor]);

  useEffect(() => {
    void (async () => {
      try {
        const list = await loadDepartments();
        if (list.length === 0) setLoading(false);
      } catch (err: any) {
        setError(err?.message || 'تعذر تحميل الأقسام.');
        setLoading(false);
      }
    })();
  }, [loadDepartments]);

  useEffect(() => {
    if (selectedDeptId) {
      void loadDaily(selectedDeptId, workDate);
    }
  }, [selectedDeptId, workDate, loadDaily]);

  const handleQuickAction = async (
    row: HrDailyAttendanceRow,
    mode: 'check_in' | 'check_out' | 'absent' | 'leave' | 'holiday'
  ) => {
    if (!selectedDeptId) return;
    const nowTime = formatLocalTime();
    try {
      if (mode === 'check_in') {
        await recordEmployeeAttendance(actor, {
          department_id: selectedDeptId,
          employee_id: row.employee_id,
          work_date: workDate,
          attendance_status: 'present',
          check_in_at: row.record?.check_in_at || nowTime,
          check_out_at: row.record?.check_out_at || null,
          notes: row.record?.notes || null,
        });
        showAppToast(`تم تسجيل حضور ${row.employee_name} الساعة ${nowTime}.`, 'success');
      } else if (mode === 'check_out') {
        await recordEmployeeAttendance(actor, {
          department_id: selectedDeptId,
          employee_id: row.employee_id,
          work_date: workDate,
          attendance_status: row.record?.attendance_status || 'present',
          check_in_at: row.record?.check_in_at || null,
          check_out_at: nowTime,
          notes: row.record?.notes || null,
        });
        showAppToast(`تم تسجيل انصراف ${row.employee_name} الساعة ${nowTime}.`, 'success');
      } else {
        await recordEmployeeAttendance(actor, {
          department_id: selectedDeptId,
          employee_id: row.employee_id,
          work_date: workDate,
          attendance_status: mode,
          check_in_at: null,
          check_out_at: null,
          notes: row.record?.notes || null,
        });
        showAppToast(`تم تسجيل حالة (${t.attendanceStatus[mode]}) للموظف ${row.employee_name}.`, 'success');
      }
      await loadDaily(selectedDeptId, workDate);
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تسجيل الحركة.', 'error');
    }
  };

  const openEditModal = (row: HrDailyAttendanceRow) => {
    setEditRow(row);
    setStatusInput(row.record?.attendance_status || (row.holiday ? 'holiday' : row.leave ? 'leave' : 'present'));
    setCheckInInput(row.record?.check_in_at || '');
    setCheckOutInput(row.record?.check_out_at || '');
    setNotesInput(row.record?.notes || '');
    setReasonInput('');
    setCheckoutOverride(false);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRow || !selectedDeptId) return;
    try {
      setSaving(true);
      await recordEmployeeAttendance(actor, {
        department_id: selectedDeptId,
        employee_id: editRow.employee_id,
        work_date: workDate,
        attendance_status: statusInput,
        check_in_at: checkInInput || null,
        check_out_at: checkOutInput || null,
        notes: notesInput || null,
        reason: reasonInput || null,
        admin_checkout_override: checkoutOverride,
      });
      showAppToast('تم حفظ سجل الحضور وتسجيله في سجل التدقيق.', 'success');
      setEditRow(null);
      await loadDaily(selectedDeptId, workDate);
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر حفظ السجل.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openAudit = async () => {
    if (!selectedDeptId) return;
    try {
      const logs = await getAttendanceAuditLogs(actor, { departmentId: selectedDeptId, limit: 80 });
      setAuditLogs(logs);
      setAuditOpen(true);
    } catch (err: any) {
      showAppToast(err?.message || 'تعذر تحميل سجل التدقيق.', 'error');
    }
  };

  const previewLateMinutes = editRow && checkInInput && (statusInput === 'present' || statusInput === 'late')
    ? computeLateMinutes(editRow.expected_start_time, checkInInput, editRow.grace_minutes, editRow.lateness_method)
    : 0;

  if (!loading && departments.length === 0) {
    return (
      <HrEmptyState
        title={lang === 'ar' ? 'أضف قسم عمل أولًا' : 'Add a department first'}
        description={lang === 'ar' ? 'شاشة الحضور اليومي مستقلة لكل قسم.' : 'Attendance is tracked independently per department.'}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
              {t.common.date}
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous day"
                onClick={() => setWorkDate(addDaysToLocalDate(workDate, -1))}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {lang === 'ar' ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
              <input
                type="date"
                value={workDate}
                onChange={(e) => setWorkDate(e.target.value)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums text-slate-900 dark:text-white"
              />
              <button
                type="button"
                aria-label="Next day"
                onClick={() => setWorkDate(addDaysToLocalDate(workDate, 1))}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {lang === 'ar' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
            <span className="font-bold text-slate-800 dark:text-slate-100">{dailyView?.weekday_ar}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums" dir="ltr">
              {dailyView?.department.start_time} - {dailyView?.department.end_time}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void openAudit()}
            className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold"
          >
            <History className="w-3.5 h-3.5" />
            <span>{t.common.auditLog}</span>
          </button>
        </div>
      </div>

      {error && <HrErrorBanner message={error} onRetry={() => selectedDeptId && void loadDaily(selectedDeptId, workDate)} />}

      {/* Context Banners */}
      {dailyView?.is_future_date && (
        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>
            {lang === 'ar'
              ? 'هذا يوم مستقبلي — لا يُسمح بتسجيل حضور أو تأخير أو غياب فعلي قبل حلول موعده.'
              : 'Future date — actual attendance, lateness, or absence cannot be recorded ahead of time.'}
          </span>
        </div>
      )}
      {dailyView?.holiday && (
        <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs font-bold text-indigo-800 dark:text-indigo-200">
          {lang === 'ar' ? `عطلة رسمية: ${dailyView.holiday.title}` : `Official Holiday: ${dailyView.holiday.title}`}
        </div>
      )}
      {dailyView?.is_rest_day && !dailyView.holiday && (
        <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200">
          {lang === 'ar'
            ? `يوم راحة أسبوعي (${dailyView.weekday_ar}) — لا يُحتسب غيابًا.`
            : `Weekly rest day — not counted as absent.`}
        </div>
      )}

      {/* Daily Summary Strip */}
      {dailyView && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">{lang === 'ar' ? 'الإجمالي' : 'Total'}</div>
            <div className="text-base font-extrabold tabular-nums">{dailyView.summary.total_employees}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">{lang === 'ar' ? 'حاضر' : 'Present'}</div>
            <div className="text-base font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">{dailyView.summary.present_count}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-amber-700 dark:text-amber-400">{lang === 'ar' ? 'متأخر' : 'Late'}</div>
            <div className="text-base font-extrabold tabular-nums text-amber-700 dark:text-amber-400">{dailyView.summary.late_count}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-red-700 dark:text-red-400">{lang === 'ar' ? 'غائب' : 'Absent'}</div>
            <div className="text-base font-extrabold tabular-nums text-red-700 dark:text-red-400">{dailyView.summary.absent_count}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-sky-700 dark:text-sky-400">{lang === 'ar' ? 'إجازة' : 'Leave'}</div>
            <div className="text-base font-extrabold tabular-nums text-sky-700 dark:text-sky-400">{dailyView.summary.leave_count}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-indigo-700 dark:text-indigo-400">{lang === 'ar' ? 'عطلة' : 'Holiday'}</div>
            <div className="text-base font-extrabold tabular-nums text-indigo-700 dark:text-indigo-400">{dailyView.summary.holiday_count}</div>
          </div>
        </div>
      )}

      {/* Employee Cards */}
      {loading || !dailyView ? (
        <HrLoadingState label={t.common.loading} />
      ) : dailyView.rows.length === 0 ? (
        <HrEmptyState
          title={lang === 'ar' ? 'لا يوجد موظفون في هذا القسم بهذا التاريخ' : 'No employees assigned on this date'}
        />
      ) : (
        <div className="space-y-3">
          {dailyView.rows.map((row) => {
            const effectiveStatus =
              row.record?.attendance_status ??
              (row.holiday ? 'holiday' : row.leave ? 'leave' : row.is_rest_day ? 'rest' : 'unrecorded');
            const lateMinutes = row.record ? Number(row.record.late_minutes || 0) : 0;

            return (
              <div
                key={row.employee_id}
                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      {row.employee_name}
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span>{row.role_title || '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums" dir="ltr">
                        {row.expected_start_time} - {row.expected_end_time}
                      </span>
                    </div>
                  </div>
                  <AttendanceStatusText status={effectiveStatus} lang={lang} />
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl">
                  <div>
                    <div className="text-[10px] text-slate-500">{lang === 'ar' ? 'الحضور' : 'Check-In'}</div>
                    <div className="font-bold tabular-nums mt-0.5" dir="ltr">
                      {row.record?.check_in_at || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">{lang === 'ar' ? 'الانصراف' : 'Check-Out'}</div>
                    <div className="font-bold tabular-nums mt-0.5" dir="ltr">
                      {row.record?.check_out_at || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">{lang === 'ar' ? 'التأخير' : 'Late'}</div>
                    <div className={`font-extrabold tabular-nums mt-0.5 ${lateMinutes > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'}`}>
                      {lateMinutes} {t.common.minutes}
                    </div>
                  </div>
                </div>

                {(row.record?.notes || row.leave?.reason) && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {row.record?.notes || row.leave?.reason}
                  </p>
                )}

                {(canRecord || canEdit) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!row.is_future_date && !row.record?.check_in_at && (
                      <button
                        type="button"
                        onClick={() => void handleQuickAction(row, 'check_in')}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'تسجيل حضور' : 'Check In'}</span>
                      </button>
                    )}
                    {!row.is_future_date && row.record?.check_in_at && !row.record?.check_out_at && (
                      <button
                        type="button"
                        onClick={() => void handleQuickAction(row, 'check_out')}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'انصراف' : 'Check Out'}</span>
                      </button>
                    )}
                    {!row.is_future_date && !row.record && !row.holiday && !row.is_rest_day && !row.leave && (
                      <button
                        type="button"
                        onClick={() => void handleQuickAction(row, 'absent')}
                        className="min-h-[40px] px-3 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 text-xs font-bold border border-red-200 dark:border-red-900"
                      >
                        {lang === 'ar' ? 'غائب' : 'Absent'}
                      </button>
                    )}
                    {(!row.record || canEdit) && (
                      <button
                        type="button"
                        onClick={() => openEditModal(row)}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'تسجيل/تعديل يدوي' : 'Manual Edit'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Edit Modal */}
      {editRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={() => setEditRow(null)}>
          <form
            onSubmit={handleSaveModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{editRow.employee_name}</h3>
                <div className="text-xs text-slate-500 tabular-nums">{workDate}</div>
              </div>
              <button type="button" onClick={() => setEditRow(null)} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'الحالة' : 'Status'}</label>
                <ModernSelect
                  value={statusInput}
                  onChange={(val) => setStatusInput(val as HrAttendanceStatus)}
                  title="حالة الحضور"
                  triggerClassName="min-h-[44px] text-sm font-bold"
                  options={[
                    { value: 'present', label: t.attendanceStatus.present },
                    { value: 'late', label: t.attendanceStatus.late },
                    { value: 'absent', label: t.attendanceStatus.absent },
                    { value: 'leave', label: t.attendanceStatus.leave },
                    { value: 'holiday', label: t.attendanceStatus.holiday },
                  ]}
                />
              </div>

              {(statusInput === 'present' || statusInput === 'late') && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'وقت الحضور' : 'Check-In'}</label>
                      <input
                        type="time"
                        value={checkInInput}
                        onChange={(e) => setCheckInInput(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'وقت الانصراف' : 'Check-Out'}</label>
                      <input
                        type="time"
                        value={checkOutInput}
                        onChange={(e) => setCheckOutInput(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                    {lang === 'ar'
                      ? `التأخير المحسوب تلقائيًا: ${previewLateMinutes} دقيقة`
                      : `Computed lateness: ${previewLateMinutes} min`}
                  </div>
                  {checkOutInput && !checkInInput && (
                    <label className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checkoutOverride}
                        onChange={(e) => setCheckoutOverride(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-amber-600"
                      />
                      <span>
                        {lang === 'ar'
                          ? 'إجراء إداري موثق: تسجيل انصراف دون وجود وقت حضور (يتطلب كتابة السبب)'
                          : 'Documented admin override: check-out without check-in (reason required)'}
                      </span>
                    </label>
                  )}
                </>
              )}

              <div>
                <label className="block text-xs font-bold mb-1">{t.common.notes}</label>
                <input
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'سبب التعديل (يُسجل في التدقيق)' : 'Audit Reason'}</label>
                <input
                  type="text"
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditRow(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
                {t.common.cancel}
              </button>
              <button type="submit" disabled={saving} className="min-h-[44px] px-5 rounded-xl bg-teal-700 text-white text-xs font-extrabold disabled:opacity-50">
                {saving ? '...' : t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Attendance Audit Log Modal */}
      {auditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={() => setAuditOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg max-h-[85vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl">
            <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-extrabold">{t.common.auditLog}</h3>
              <button type="button" onClick={() => setAuditOpen(false)} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2">
              {auditLogs.length === 0 ? (
                <HrEmptyState title={t.common.noData} />
              ) : (
                auditLogs.map((l) => (
                  <div key={l.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                    <div className="flex justify-between gap-2 font-bold">
                      <span>{l.employee_name} · {l.work_date}</span>
                      <span className="font-mono text-[10px] text-slate-500">{l.action_type}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {l.actor_user_id} · {l.created_at}
                      {l.reason ? ` · ${l.reason}` : ''}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
