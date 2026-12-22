import React, { useState, useEffect, useMemo } from 'react';
import { Calendar, Clock, Users, Table2 } from 'lucide-react';
import { EducationalGroup, EducationalCenter, TeacherSettings } from '../types';
import { getGroups, getCenters, getGroupTimeForDay } from '../services/dataService';
import { ModernSelect } from './common/ModernSelect';

interface ScheduleViewProps {
  teacher: TeacherSettings;
  onNavigateToAttendance?: (groupId: number) => void;
}

function normalizeDayName(day: string): string {
  return (day || '').trim().replace(/[أإآ]/g, 'ا');
}

function parseTimeToMinutes(timeStr: string): number {
  const s = (timeStr || '').trim().toUpperCase();
  const isPm = s.includes('PM') || s.includes('م');
  const isAm = s.includes('AM') || s.includes('ص');
  const match = s.match(/(\d{1,2}):(\d{2})/);
  if (!match) return 0;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (isPm && h < 12) h += 12;
  if (isAm && h === 12) h = 0;
  return h * 60 + m;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  onNavigateToAttendance,
}) => {
  const [groups, setGroups] = useState<EducationalGroup[]>([]);
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [selectedDay, setSelectedDay] = useState<string>('');
  const [selectedCenterId, setSelectedCenterId] = useState<string>('');

  const daysOfWeek = [
    'السبت',
    'الأحد',
    'الاثنين',
    'الثلاثاء',
    'الأربعاء',
    'الخميس',
    'الجمعة',
  ];

  const todayArabic = useMemo(() => {
    const daysArabic = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return daysArabic[new Date().getDay()];
  }, []);

  useEffect(() => {
    (async () => {
      const [g, c] = await Promise.all([getGroups(), getCenters()]);
      setGroups(g);
      setCenters(c);
      if (c.length === 1) {
        setSelectedCenterId(String(c[0].id));
      }
      setSelectedDay(todayArabic);
    })();
  }, [todayArabic]);

  const filteredGroups = useMemo(() => {
    if (!selectedCenterId) return groups;
    return groups.filter((g) => String(g.center_id) === selectedCenterId);
  }, [groups, selectedCenterId]);

  const getGroupsForDaySorted = (day: string) => {
    const targetNorm = normalizeDayName(day);
    return filteredGroups
      .filter(
        (g) =>
          Array.isArray(g.lesson_days) &&
          g.lesson_days.some((d) => normalizeDayName(d) === targetNorm)
      )
      .map((g) => ({
        group: g,
        slot: getGroupTimeForDay(g, day),
      }))
      .sort(
        (a, b) =>
          parseTimeToMinutes(a.slot.start_time) - parseTimeToMinutes(b.slot.start_time)
      );
  };

  const totalWeeklySessions = useMemo(() => {
    return daysOfWeek.reduce((sum, d) => sum + getGroupsForDaySorted(d).length, 0);
  }, [filteredGroups]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-6 h-6 text-teal-700" />
            <span>جدول الحصص والمواعيد الأسبوعية</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            تنظيم مواعيد المجموعات عبر السناتر، مواعيد البدء والانتهاء، وأعداد الطلاب المقيدين
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {centers.length > 0 && (
            <ModernSelect
              title="تصفية حسب السنتر"
              value={selectedCenterId}
              onChange={(val) => setSelectedCenterId(val)}
              className="w-44"
              triggerClassName="bg-slate-50 dark:bg-slate-800 text-xs"
              options={[
                { value: '', label: 'كل السناتر' },
                ...centers.map((c) => ({ value: String(c.id), label: c.name })),
              ]}
            />
          )}
          <div className="text-xs font-bold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 border border-teal-200/60 dark:border-teal-800/60 px-3 py-2 rounded-xl tabular-nums whitespace-nowrap">
            إجمالي المجموعات: {filteredGroups.length} مجموعة
          </div>
        </div>
      </div>

      {/* Days Tabs Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2">
        <button
          type="button"
          onClick={() => setSelectedDay('')}
          className={`px-4 py-2 text-xs font-bold rounded-2xl shrink-0 whitespace-nowrap transition flex items-center gap-1.5 ${
            selectedDay === ''
              ? 'bg-teal-700 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-teal-400'
          }`}
        >
          <Table2 className="w-3.5 h-3.5" />
          <span>كافة الأيام الأسبوعية</span>
        </button>

        {daysOfWeek.map((day) => {
          const count = getGroupsForDaySorted(day).length;
          return (
            <button
              type="button"
              key={day}
              onClick={() => setSelectedDay(day)}
              className={`px-4 py-2 text-xs font-bold rounded-2xl shrink-0 whitespace-nowrap transition flex items-center gap-2 ${
                selectedDay === day
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-teal-400'
              }`}
            >
              <span>{day}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
                  selectedDay === day
                    ? 'bg-teal-800 text-teal-100'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* All Days Weekly Table OR Single Day Cards */}
      {selectedDay === '' ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
            <div className="flex items-center gap-2">
              <Table2 className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                جدول رصد المواعيد الأسبوعي الشامل
              </h2>
            </div>
            <div className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
              {totalWeeklySessions} حصة مجدولة خلال الأسبوع
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] sm:text-xs font-extrabold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4 whitespace-nowrap">اليوم</th>
                  <th className="py-3 px-4 whitespace-nowrap">الموعد (من - إلى)</th>
                  <th className="py-3 px-4 whitespace-nowrap">المجموعة والصف</th>
                  <th className="py-3 px-4 whitespace-nowrap">السنتر والمادة</th>
                  <th className="py-3 px-4 whitespace-nowrap">المدة</th>
                  <th className="py-3 px-4 whitespace-nowrap">الطلاب</th>
                  {onNavigateToAttendance && (
                    <th className="py-3 px-4 whitespace-nowrap text-center">الإجراء</th>
                  )}
                </tr>
              </thead>
              <tbody className="text-xs divide-y divide-slate-200 dark:divide-slate-800">
                {daysOfWeek.map((day) => {
                  const entries = getGroupsForDaySorted(day);
                  const isToday = normalizeDayName(day) === normalizeDayName(todayArabic);
                  const rowBg = isToday
                    ? 'bg-teal-50/35 dark:bg-teal-950/20'
                    : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40';

                  if (entries.length === 0) {
                    return (
                      <tr key={day} className={`${rowBg} transition-colors`}>
                        <td className="py-3.5 px-4 font-extrabold text-slate-900 dark:text-white whitespace-nowrap border-l border-slate-100 dark:border-slate-800/80">
                          <div className="flex flex-col gap-0.5">
                            <span>{day}</span>
                            {isToday && (
                              <span className="text-[10px] font-bold text-teal-700 dark:text-teal-400">
                                اليوم
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          colSpan={onNavigateToAttendance ? 6 : 5}
                          className="py-3.5 px-4 text-slate-400 dark:text-slate-500 text-xs"
                        >
                          لا توجد حصص مجدولة في هذا اليوم (يوم راحة)
                        </td>
                      </tr>
                    );
                  }

                  return entries.map(({ group: g, slot }, idx) => (
                    <tr key={`${day}-${g.id}`} className={`${rowBg} transition-colors`}>
                      {idx === 0 && (
                        <td
                          rowSpan={entries.length}
                          className="py-3.5 px-4 align-top font-extrabold text-slate-900 dark:text-white whitespace-nowrap border-l border-slate-100 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-900/40"
                        >
                          <div className="flex flex-col gap-1">
                            <span>{day}</span>
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                              {entries.length} {entries.length === 1 ? 'حصة' : 'حصص'}
                              {isToday ? ' · اليوم' : ''}
                            </span>
                          </div>
                        </td>
                      )}

                      <td className="py-3.5 px-4 whitespace-nowrap font-bold text-teal-800 dark:text-teal-300 tabular-nums">
                        <div className="inline-flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                          <span dir="ltr">
                            {slot.start_time} - {slot.end_time}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 min-w-[170px]">
                        <div className="font-extrabold text-slate-900 dark:text-white">
                          {g.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {g.stage} · {g.grade}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 min-w-[140px]">
                        <div className="font-bold text-slate-800 dark:text-slate-200">
                          {g.center_name || '-'}
                        </div>
                        {g.subject && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {g.subject}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300 font-semibold tabular-nums">
                        {g.hours_count || 2} ساعة
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300 font-bold tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          <span>{g.student_count || 0} طالب</span>
                        </span>
                      </td>

                      {onNavigateToAttendance && (
                        <td className="py-3.5 px-4 whitespace-nowrap text-center">
                          <button
                            type="button"
                            onClick={() => onNavigateToAttendance(g.id)}
                            className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-[11px] shadow-xs transition active:scale-95 whitespace-nowrap"
                          >
                            دفتر الحضور
                          </button>
                        </td>
                      )}
                    </tr>
                  ));
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {(() => {
            const dayGroups = getGroupsForDaySorted(selectedDay);
            return (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    يوم {selectedDay}
                  </h3>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {dayGroups.length} حصص مجدولة
                  </span>
                </div>

                {dayGroups.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    لا توجد حصص مجدولة في هذا اليوم (يوم راحة).
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {dayGroups.map(({ group: g, slot: daySlot }) => (
                      <div
                        key={g.id}
                        className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 hover:border-teal-500 transition flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-teal-700 dark:text-teal-400">
                              {g.center_name}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500">
                              {g.grade}
                            </span>
                          </div>

                          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white mt-1">
                            {g.name}
                          </h4>

                          <div className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                            <div className="flex items-center justify-between gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                              <span className="flex items-center gap-1.5 tabular-nums">
                                <Clock className="w-4 h-4 text-teal-700" />
                                <span dir="ltr">
                                  {daySlot.start_time} - {daySlot.end_time}
                                </span>
                              </span>
                              <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                                {g.hours_count || 2} ساعة ·{' '}
                                {g.weekly_days_count || g.lesson_days.length || 1} أيام/أسبوع
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                              <Users className="w-3.5 h-3.5" />
                              <span>{g.student_count || 0} طالب مقيد بالمجموعة</span>
                            </div>
                          </div>
                        </div>

                        {onNavigateToAttendance && (
                          <button
                            type="button"
                            onClick={() => onNavigateToAttendance(g.id)}
                            className="mt-4 w-full py-2 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm transition active:scale-95"
                          >
                            فتح دفتر الحضور لهذه المجموعة
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
