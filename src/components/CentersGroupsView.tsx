import React, { useState, useEffect } from 'react';
import {
  Building2,
  FolderKanban,
  Plus,
  Edit2,
  Trash2,
  Users,
  Clock,
  Calendar,
  X,
  MapPin,
  Check,
  Phone,
  MessageSquare,
  AlertTriangle,
  BookOpen,
  Printer,
  ClipboardList,
} from 'lucide-react';
import {
  EducationalCenter,
  EducationalGroup,
  DayScheduleTime,
  SubjectItem,
  TeacherSettings,
} from '../types';
import {
  getCenters,
  getGroups,
  createCenter,
  updateCenter,
  deleteCenter,
  createGroup,
  updateGroup,
  deleteGroup,
  getSubjects,
  createSubject,
  updateSubject,
  deleteSubject,
  prepareWhatsAppMessage,
  getGroupTimeForDay,
} from '../services/dataService';
import { showAppAlert, showAppConfirm } from '../services/appDialogService';
import { openWhatsAppDeepLinkSafe } from '../services/nativeExternalLauncher';
import { sound } from '../services/soundService';
import { ModernSelect } from './common/ModernSelect';
import {
  PDF_ISSUER_FOOTER_TEXT,
  printHtmlDocument,
  generatePdfBlobFromHtml,
  sanitizeFileNamePart,
} from '../services/pdfService';
import { prepareExportTarget, saveExportedFile } from '../services/exportFolderService';
import { getTemplateOrDefault } from '../constants/messageTemplates';
import { NumericInput } from './common/NumericInput';
import {
  SUBJECT_PRESET_OPTIONS,
  OTHER_SUBJECT_OPTION,
  findMatchingPresetSubject,
  validateSubjectNameInput,
} from '../constants/subjects';

interface CentersGroupsViewProps {
  teacher: TeacherSettings;
  initialTab?: 'centers' | 'groups' | 'subjects';
  onNavigateToGroupAttendance?: (groupId: number) => void;
  onSettingsUpdated?: () => void;
}

export const CentersGroupsView: React.FC<CentersGroupsViewProps> = ({
  teacher,
  initialTab,
  onNavigateToGroupAttendance,
}) => {
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [groups, setGroups] = useState<EducationalGroup[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [activeTab, setActiveTab] = useState<'centers' | 'groups' | 'subjects'>(initialTab || 'groups');
  const [selectedCenterFilter, setSelectedCenterFilter] = useState<number | ''>('');
  const [loading, setLoading] = useState(true);

  // Center Modal state
  const [isCenterModalOpen, setIsCenterModalOpen] = useState(false);
  const [editingCenter, setEditingCenter] = useState<EducationalCenter | null>(null);
  const [centerName, setCenterName] = useState('');
  const [centerLocation, setCenterLocation] = useState('');
  const [centerTeacherName, setCenterTeacherName] = useState('');
  const [centerTeacherPhone, setCenterTeacherPhone] = useState('');
  const [centerAssistantName, setCenterAssistantName] = useState('');
  const [centerNotes, setCenterNotes] = useState('');

  // Group Modal state
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<EducationalGroup | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupCenterId, setGroupCenterId] = useState<number | ''>('');
  const [groupStage, setGroupStage] = useState('الثانوية');
  const [groupGrade, setGroupGrade] = useState('الصف الأول الثانوي');
  const [groupSubject, setGroupSubject] = useState(teacher.subject_name || 'الرياضيات');
  const [groupDays, setGroupDays] = useState<string[]>(['الأحد', 'الثلاثاء']);
  const [groupDaySchedules, setGroupDaySchedules] = useState<Record<string, DayScheduleTime>>({
    'الأحد': { start_time: '16:00', end_time: '18:00' },
    'الثلاثاء': { start_time: '16:00', end_time: '18:00' },
  });
  const [groupWeeklyDaysCount, setGroupWeeklyDaysCount] = useState<number>(2);
  const [groupHoursCount, setGroupHoursCount] = useState<number>(2);
  const [groupStartTime, setGroupStartTime] = useState('16:00');
  const [groupEndTime, setGroupEndTime] = useState('18:00');
  const [groupPriceLesson, setGroupPriceLesson] = useState<number | ''>(63);
  const [groupPriceMonth, setGroupPriceMonth] = useState<number | ''>(500);
  const [groupPricingSource, setGroupPricingSource] = useState<'monthly' | 'lesson'>('monthly');
  const [groupFormError, setGroupFormError] = useState<string | null>(null);
  const [groupNotes, setGroupNotes] = useState('');

  const calculateSingleLessonPrice = (
    monthlyPrice: number | '',
    weeklyLessonsCount: number
  ): number | '' => {
    if (monthlyPrice === '' || monthlyPrice === null || monthlyPrice === undefined) return '';
    const numMonthly = Number(monthlyPrice);
    if (!Number.isFinite(numMonthly) || numMonthly < 0) return '';
    if (numMonthly === 0) return 0;
    const totalMonthlyLessons = Math.max(1, Number(weeklyLessonsCount) || 1) * 4;
    const rawPerLesson = Number((numMonthly / totalMonthlyLessons).toFixed(6));
    return Math.ceil(rawPerLesson);
  };

  const calculateMonthlyPriceFromLesson = (
    lessonPrice: number | '',
    weeklyLessonsCount: number
  ): number | '' => {
    if (lessonPrice === '' || lessonPrice === null || lessonPrice === undefined) return '';
    const numLesson = Number(lessonPrice);
    if (!Number.isFinite(numLesson) || numLesson < 0) return '';
    if (numLesson === 0) return 0;
    const totalMonthlyLessons = Math.max(1, Number(weeklyLessonsCount) || 1) * 4;
    return Number((numLesson * totalMonthlyLessons).toFixed(2));
  };

  // Subject Modal state
  const [isSubjectModalOpen, setIsSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SubjectItem | null>(null);
  const [subjectSelection, setSubjectSelection] = useState<string>(SUBJECT_PRESET_OPTIONS[0]);
  const [subjectName, setSubjectName] = useState('');
  const [subjectStage, setSubjectStage] = useState('الثانوية');
  const [subjectNotes, setSubjectNotes] = useState('');
  const [subjectFormError, setSubjectFormError] = useState<string | null>(null);
  const [subjectToDelete, setSubjectToDelete] = useState<SubjectItem | null>(null);

  // Groups Summary (حصر المجموعات) Modal state
  const [isGroupsSummaryOpen, setIsGroupsSummaryOpen] = useState(false);
  const [summaryCenterFilter, setSummaryCenterFilter] = useState<number | ''>('');

  const STAGE_OPTIONS = ['الثانوية', 'الإعدادية', 'الابتدائية'];
  const GRADES_BY_STAGE: Record<string, string[]> = {
    'الثانوية': ['الصف الأول الثانوي', 'الصف الثاني الثانوي', 'الصف الثالث الثانوي'],
    'الإعدادية': ['الصف الأول الإعدادي', 'الصف الثاني الإعدادي', 'الصف الثالث الإعدادي'],
    'الابتدائية': ['الصف الرابع الابتدائي', 'الصف الخامس الابتدائي', 'الصف السادس الابتدائي'],
  };

  const daysOfWeek = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

  const loadData = async () => {
    try {
      setLoading(true);
      const cList = await getCenters();
      const gList = await getGroups();
      const sList = await getSubjects();
      setCenters(cList);
      setGroups(gList);
      setSubjects(sList);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Delete confirmation modal states
  const [centerToDelete, setCenterToDelete] = useState<EducationalCenter | null>(null);
  const [groupToDelete, setGroupToDelete] = useState<EducationalGroup | null>(null);
  const [forceCascadePrompt, setForceCascadePrompt] = useState<{
    type: 'center' | 'group';
    item: EducationalCenter | EducationalGroup;
    message: string;
  } | null>(null);
  const [actionSuccessNotice, setActionSuccessNotice] = useState<string | null>(null);

  // Show auto-dismiss success notice
  const notifySuccess = (msg: string) => {
    setActionSuccessNotice(msg);
    setTimeout(() => {
      setActionSuccessNotice(null);
    }, 3500);
  };

  // Prevent background page scrolling when modal is open
  useEffect(() => {
    if (isCenterModalOpen || isGroupModalOpen || centerToDelete || groupToDelete || forceCascadePrompt) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isCenterModalOpen, isGroupModalOpen, centerToDelete, groupToDelete, forceCascadePrompt]);

  // Save Center
  const handleSaveCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!centerName.trim()) return;

    try {
      if (editingCenter) {
        await updateCenter(editingCenter.id, {
          name: centerName,
          location: centerLocation,
          teacher_name: centerTeacherName,
          teacher_phone: centerTeacherPhone,
          assistant_name: centerAssistantName,
          notes: centerNotes,
        });
        sound.playSuccessSound();
        notifySuccess(`تم تحديث بيانات المركز "${centerName}" بنجاح`);
      } else {
        await createCenter({
          name: centerName,
          location: centerLocation,
          teacher_name: centerTeacherName,
          teacher_phone: centerTeacherPhone,
          assistant_name: centerAssistantName,
          notes: centerNotes,
        });
        sound.playAddSound();
        notifySuccess(`تمت إضافة المركز التعليمي "${centerName}" بنجاح`);
      }
      setIsCenterModalOpen(false);
      setEditingCenter(null);
      loadData();
    } catch (err: any) {
      void showAppAlert('خطأ في حفظ بيانات المركز: ' + err.message);
    }
  };

  // Prompt delete center
  const requestDeleteCenter = (center: EducationalCenter) => {
    setCenterToDelete(center);
  };

  // Execute center deletion
  const executeDeleteCenter = async (center: EducationalCenter, force: boolean = false) => {
    try {
      const res = await deleteCenter(center.id, force);
      if (!res.success) {
        if (res.requireForce) {
          setCenterToDelete(null);
          setForceCascadePrompt({
            type: 'center',
            item: center,
            message: res.message || 'يحتوي هذا السنتر على مجموعات وطلاب مسجلين.',
          });
          return;
        } else {
          void showAppAlert(res.message || 'تعذر حذف المركز');
          return;
        }
      }

      sound.playDeleteSound();
      setCenterToDelete(null);
      setForceCascadePrompt(null);
      if (editingCenter?.id === center.id) {
        setIsCenterModalOpen(false);
        setEditingCenter(null);
      }
      notifySuccess(`تم حذف المركز "${center.name}" بنجاح من قاعدة البيانات`);
      loadData();
    } catch (err: any) {
      void showAppAlert('خطأ أثناء حذف المركز: ' + err.message);
    }
  };

  // Save Group
  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroupFormError(null);
    if (!groupName.trim() || !groupCenterId) {
      setGroupFormError('يرجى تحديد اسم المجموعة والمركز التعليمي');
      return;
    }
    if (groupDays.length === 0) {
      setGroupFormError('يرجى تحديد يوم واحد على الأقل للحصص الأسبوعية');
      return;
    }

    const orderedDays = daysOfWeek.filter((d) => groupDays.includes(d));
    const finalDays = orderedDays.length > 0 ? orderedDays : groupDays;
    const normalizedSchedules: Record<string, DayScheduleTime> = {};
    for (const day of finalDays) {
      const slot = groupDaySchedules[day];
      normalizedSchedules[day] = {
        start_time: slot?.start_time || groupStartTime || '16:00',
        end_time: slot?.end_time || groupEndTime || '18:00',
      };
    }
    const primaryStart = normalizedSchedules[finalDays[0]]?.start_time || groupStartTime || '16:00';
    const primaryEnd = normalizedSchedules[finalDays[0]]?.end_time || groupEndTime || '18:00';

    try {
      if (editingGroup) {
        await updateGroup(editingGroup.id, {
          center_id: Number(groupCenterId),
          name: groupName,
          stage: groupStage,
          grade: groupGrade,
          subject: groupSubject,
          lesson_days: finalDays,
          day_schedules: normalizedSchedules,
          weekly_days_count: Number(groupWeeklyDaysCount) || 1,
          hours_count: Number(groupHoursCount) || 1,
          start_time: primaryStart,
          end_time: primaryEnd,
          price_per_lesson: Number(groupPriceLesson || 0),
          monthly_price: Number(groupPriceMonth || 0),
          notes: groupNotes,
        });
        sound.playSuccessSound();
        notifySuccess(`تم تحديث بيانات المجموعة "${groupName}" بنجاح`);
      } else {
        await createGroup({
          center_id: Number(groupCenterId),
          name: groupName,
          stage: groupStage,
          grade: groupGrade,
          subject: groupSubject,
          lesson_days: finalDays,
          day_schedules: normalizedSchedules,
          weekly_days_count: Number(groupWeeklyDaysCount) || 1,
          hours_count: Number(groupHoursCount) || 1,
          start_time: primaryStart,
          end_time: primaryEnd,
          price_per_lesson: Number(groupPriceLesson || 0),
          monthly_price: Number(groupPriceMonth || 0),
          notes: groupNotes,
        });
        sound.playAddSound();
        notifySuccess(`تمت إضافة المجموعة الجديدة "${groupName}" بنجاح`);
      }
      setIsGroupModalOpen(false);
      setEditingGroup(null);
      loadData();
    } catch (err: any) {
      setGroupFormError('خطأ في حفظ المجموعة: ' + err.message);
    }
  };

  // Prompt delete group
  const requestDeleteGroup = (group: EducationalGroup) => {
    setGroupToDelete(group);
  };

  // Execute group deletion
  const executeDeleteGroup = async (group: EducationalGroup, force: boolean = false) => {
    try {
      const res = await deleteGroup(group.id, force);
      if (!res.success) {
        if (res.requireForce) {
          setGroupToDelete(null);
          setForceCascadePrompt({
            type: 'group',
            item: group,
            message: res.message || 'تحتوي هذه المجموعة على طلاب مسجلين.',
          });
          return;
        } else {
          void showAppAlert(res.message || 'تعذر حذف المجموعة');
          return;
        }
      }

      sound.playDeleteSound();
      setGroupToDelete(null);
      setForceCascadePrompt(null);
      if (editingGroup?.id === group.id) {
        setIsGroupModalOpen(false);
        setEditingGroup(null);
      }
      notifySuccess(`تم حذف المجموعة "${group.name}" بنجاح من قاعدة البيانات`);
      loadData();
    } catch (err: any) {
      void showAppAlert('خطأ أثناء حذف المجموعة: ' + err.message);
    }
  };

  // Save Subject
  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubjectFormError(null);
    const candidateName =
      subjectSelection === OTHER_SUBJECT_OPTION ? subjectName : subjectSelection;
    const validation = validateSubjectNameInput(candidateName);
    if (!validation.valid) {
      setSubjectFormError(validation.error || 'يرجى إدخال اسم مادة صحيح');
      return;
    }
    const finalName = validation.trimmed;
    try {
      if (editingSubject) {
        await updateSubject(editingSubject.id, {
          name: finalName,
          stage: subjectStage,
          notes: subjectNotes.trim(),
        });
        sound.playSuccessSound();
        notifySuccess(`تم تحديث المادة "${finalName}" بنجاح`);
      } else {
        await createSubject({
          name: finalName,
          stage: subjectStage,
          notes: subjectNotes.trim(),
        });
        sound.playAddSound();
        notifySuccess(`تم تسجيل المادة "${finalName}" بنجاح`);
      }
      setIsSubjectModalOpen(false);
      setEditingSubject(null);
      setSubjectFormError(null);
      loadData();
    } catch (err: any) {
      setSubjectFormError('خطأ أثناء حفظ المادة: ' + err.message);
    }
  };

  // Execute delete subject
  const executeDeleteSubject = async (subject: SubjectItem, force: boolean = false) => {
    try {
      const res = await deleteSubject(subject.id, force);
      if (!res.success) {
        if (res.requireForce) {
          if (await showAppConfirm(res.message || 'هل تريد تأكيد حذف المادة؟', { variant: 'error', confirmText: 'حذف' })) {
            await deleteSubject(subject.id, true);
            sound.playDeleteSound();
            setSubjectToDelete(null);
            notifySuccess(`تم حذف المادة "${subject.name}"`);
            loadData();
          }
        } else {
          void showAppAlert(res.message || 'تعذر حذف المادة');
        }
        return;
      }
      sound.playDeleteSound();
      setSubjectToDelete(null);
      notifySuccess(`تم حذف المادة "${subject.name}" بنجاح`);
      loadData();
    } catch (err: any) {
      void showAppAlert('خطأ أثناء حذف المادة: ' + err.message);
    }
  };

  const filteredGroups = groups.filter((g) => {
    if (!selectedCenterFilter) return true;
    return g.center_id === selectedCenterFilter;
  });

  const summaryGroups = groups.filter((g) => {
    if (!summaryCenterFilter) return true;
    return g.center_id === summaryCenterFilter;
  });

  const summaryTotalStudents = summaryGroups.reduce(
    (sum, g) => sum + (g.student_count || 0),
    0
  );

  const escapeHtml = (val: unknown): string => {
    const s = val === null || val === undefined ? '' : String(val);
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  const handlePrintGroupsSummaryPdf = async () => {
    const scopeLabel = summaryCenterFilter
      ? centers.find((c) => c.id === summaryCenterFilter)?.name || 'سنتر محدد'
      : 'جميع السناتر';
    const todayStr = new Date().toISOString().slice(0, 10);

    const html = `
      <div class="print-card">
        <div class="header-box">
          <div>
            <h1 class="brand-title">حصر المجموعات</h1>
            <div class="sub-brand">${escapeHtml(teacher.teacher_name)} (${escapeHtml(teacher.subject_name)}) · السنتر: ${escapeHtml(scopeLabel)}</div>
          </div>
          <div style="text-align: left;">
            <div class="invoice-tag">حصر المجموعات</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 6px;">التاريخ: ${todayStr}</div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px;">
          <div style="background: #f0fdfa; padding: 12px; border-radius: 8px; border: 1px solid #ccfbf1;">
            <div style="font-size: 11px; color: #0f766e;">إجمالي عدد المجموعات:</div>
            <div style="font-size: 20px; font-weight: 800; color: #0f766e;">${summaryGroups.length} مجموعة</div>
          </div>
          <div style="background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
            <div style="font-size: 11px; color: #475569;">إجمالي عدد الطلبة:</div>
            <div style="font-size: 20px; font-weight: 800; color: #0f172a;">${summaryTotalStudents} طالب</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 48px; text-align: center;">#</th>
              <th>اسم المجموعة</th>
              <th>السنتر التعليمي</th>
              <th>الصف الدراسي</th>
              <th style="text-align: center;">عدد الطلبة</th>
            </tr>
          </thead>
          <tbody>
            ${
              summaryGroups.length === 0
                ? `<tr><td colspan="5" style="text-align: center; color: #64748b; padding: 20px;">لا توجد مجموعات مسجلة حالياً.</td></tr>`
                : summaryGroups
                    .map(
                      (g, idx) => `
              <tr>
                <td style="text-align: center; font-weight: 700;">${idx + 1}</td>
                <td style="font-weight: 700; color: #0f172a;">${escapeHtml(g.name)}</td>
                <td>${escapeHtml(g.center_name || '-')}</td>
                <td>${escapeHtml(g.grade || '-')}</td>
                <td style="text-align: center; font-weight: 800; color: #0f766e;">${g.student_count || 0}</td>
              </tr>`
                    )
                    .join('')
            }
          </tbody>
          <tfoot>
            <tr style="background: #f1f5f9; font-weight: 800;">
              <td colspan="4" style="text-align: right;">الإجمالي الكلي (${summaryGroups.length} مجموعة)</td>
              <td style="text-align: center; color: #0f766e; font-size: 14px;">${summaryTotalStudents} طالب</td>
            </tr>
          </tfoot>
        </table>

        <div class="watermark">${PDF_ISSUER_FOOTER_TEXT}</div>
      </div>
    `;

    const filename = `${sanitizeFileNamePart('حصر_المجموعات')}_${new Date().toISOString().slice(0, 10)}.pdf`;
    const target = await prepareExportTarget({
      forcePrompt: true,
      suggestedFileName: filename,
    });
    if (target.status === 'cancelled') return;

    try {
      const blob = await generatePdfBlobFromHtml('حصر المجموعات', html);
      const res = await saveExportedFile(blob, filename, { target });
      if (res.saved) {
        notifySuccess(
          res.folderName
            ? `تم تصدير ملف PDF (حصر المجموعات) داخل مجلد "${res.folderName}" بنجاح!`
            : 'تم تصدير ملف PDF (حصر المجموعات) بنجاح!'
        );
      }
    } catch (err) {
      console.error('Groups summary PDF generation failed, falling back to print:', err);
      printHtmlDocument('حصر المجموعات', html);
      notifySuccess('تم تجهيز ملف PDF (حصر المجموعات) للطباعة والحفظ!');
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Top Header & Tab Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            المراكز والمجموعات والمواد
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            إدارة السناتر، القاعات، المجموعات والمواد الدراسية، المواعيد الأسبوعية، وأسعار الحصص والاشتراكات الشهرية
          </p>
        </div>

        {/* Tab switch & Add buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full">
            <button
              onClick={() => setActiveTab('groups')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition whitespace-nowrap ${
                activeTab === 'groups'
                  ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              المجموعات ({groups.length})
            </button>
            <button
              onClick={() => setActiveTab('centers')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition whitespace-nowrap ${
                activeTab === 'centers'
                  ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              السناتر ({centers.length})
            </button>
            <button
              onClick={() => setActiveTab('subjects')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition whitespace-nowrap ${
                activeTab === 'subjects'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              المواد ({subjects.length})
            </button>
          </div>

          {activeTab === 'groups' && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setSummaryCenterFilter(selectedCenterFilter);
                  setIsGroupsSummaryOpen(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 font-bold text-xs shadow-xs active:scale-95 transition"
              >
                <ClipboardList className="w-4 h-4" />
                <span>حصر المجموعات</span>
              </button>

              <button
                onClick={() => {
                  setEditingGroup(null);
                  setGroupName('');
                  setGroupCenterId(centers.length > 0 ? centers[0].id : '');
                  setGroupStage('الثانوية');
                  setGroupGrade('الصف الأول الثانوي');
                  setGroupSubject(subjects.length > 0 ? subjects[0].name : (teacher.subject_name || 'الرياضيات'));
                  setGroupDays(['الأحد', 'الثلاثاء']);
                  setGroupDaySchedules({
                    'الأحد': { start_time: '16:00', end_time: '18:00' },
                    'الثلاثاء': { start_time: '16:00', end_time: '18:00' },
                  });
                  setGroupWeeklyDaysCount(2);
                  setGroupHoursCount(2);
                  setGroupStartTime('16:00');
                  setGroupEndTime('18:00');
                  setGroupPriceMonth(500);
                  setGroupPriceLesson(calculateSingleLessonPrice(500, 2));
                  setGroupPricingSource('monthly');
                  setGroupFormError(null);
                  setGroupNotes('');
                  setIsGroupModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm active:scale-95 transition"
              >
                <Plus className="w-4 h-4" />
                <span>مجموعة جديدة</span>
              </button>
            </div>
          )}

          {activeTab === 'centers' && (
            <button
              onClick={() => {
                setEditingCenter(null);
                setCenterName('');
                setCenterLocation('');
                setCenterTeacherName(teacher.teacher_name || '');
                setCenterTeacherPhone(teacher.phone || '');
                setCenterAssistantName('');
                setCenterNotes('');
                setIsCenterModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm active:scale-95 transition"
            >
              <Plus className="w-4 h-4" />
              <span>سنتر جديد</span>
            </button>
          )}

          {activeTab === 'subjects' && (
            <button
              onClick={() => {
                setEditingSubject(null);
                setSubjectSelection(SUBJECT_PRESET_OPTIONS[0]);
                setSubjectName('');
                setSubjectStage('الثانوية');
                setSubjectNotes('');
                setSubjectFormError(null);
                setIsSubjectModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm active:scale-95 transition"
            >
              <Plus className="w-4 h-4" />
              <span>مادة جديدة</span>
            </button>
          )}
        </div>
      </div>

      {/* GROUPS TAB VIEW */}
      {activeTab === 'groups' && (
        <div className="space-y-4">
          {/* Center Filter Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setSelectedCenterFilter('')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
                selectedCenterFilter === ''
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              جميع السناتر ({groups.length})
            </button>
            {centers.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelectedCenterFilter(c.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
                  selectedCenterFilter === c.id
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          {/* Groups Grid */}
          {filteredGroups.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-12 text-center text-xs text-slate-500">
              لا توجد مجموعات مسجلة لهذا السنتر حتى الآن.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredGroups.map((g) => (
                <div
                  key={g.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm hover:border-teal-500 transition flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                          {g.center_name}
                        </span>
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5 break-words leading-snug">
                          {g.name}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {g.grade} · مادة {g.subject}
                        </p>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            setEditingGroup(g);
                            setGroupName(g.name);
                            setGroupCenterId(g.center_id);
                            setGroupStage(g.stage);
                            setGroupGrade(g.grade);
                            setGroupSubject(g.subject);
                            setGroupDays(g.lesson_days);
                            const initSchedules: Record<string, DayScheduleTime> = {};
                            g.lesson_days.forEach((d) => {
                              initSchedules[d] = getGroupTimeForDay(g, d);
                            });
                            setGroupDaySchedules(initSchedules);
                            setGroupWeeklyDaysCount(g.weekly_days_count || Math.max(1, g.lesson_days.length || 1));
                            setGroupHoursCount(g.hours_count || 2);
                            setGroupStartTime(g.start_time);
                            setGroupEndTime(g.end_time);
                            setGroupPriceLesson(g.price_per_lesson);
                            setGroupPriceMonth(g.monthly_price);
                            setGroupPricingSource(
                              Number(g.monthly_price || 0) === 0 && Number(g.price_per_lesson || 0) > 0
                                ? 'lesson'
                                : 'monthly'
                            );
                            setGroupFormError(null);
                            setGroupNotes(g.notes || '');
                            setIsGroupModalOpen(true);
                          }}
                          className="p-1.5 text-slate-400 hover:text-teal-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteGroup(g)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition active:scale-95"
                          title="حذف هذه المجموعة"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Schedule & Days */}
                    <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-4 h-4 text-teal-700 shrink-0" />
                          <span className="font-semibold">
                            المواعيد ({g.weekly_days_count || g.lesson_days.length || 1} أيام/أسبوع):
                          </span>
                        </div>
                        <span className="font-semibold text-teal-700 dark:text-teal-400 tabular-nums text-[11px]">
                          {g.hours_count || 2} ساعة
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {g.lesson_days.map((d, i) => {
                          const slot = getGroupTimeForDay(g, d);
                          return (
                            <div
                              key={i}
                              className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700/70 px-2.5 py-1.5 rounded-xl text-[11px]"
                            >
                              <span className="font-extrabold text-slate-800 dark:text-slate-200">{d}</span>
                              <span className="inline-flex items-center gap-1 font-bold text-teal-700 dark:text-teal-400 tabular-nums" dir="ltr">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>{slot.start_time} - {slot.end_time}</span>
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                        <div>
                          <span className="text-slate-500">سعر الحصة:</span>{' '}
                          <strong className="text-teal-700 dark:text-teal-400 font-extrabold">{g.price_per_lesson} {teacher.currency_symbol}</strong>
                        </div>
                        <div>
                          <span className="text-slate-500">الاشتراك الشهري:</span>{' '}
                          <strong className="text-teal-800 dark:text-teal-300 font-extrabold">{g.monthly_price} {teacher.currency_symbol}</strong>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Users className="w-4 h-4 text-teal-700" />
                      <span>{g.student_count || 0} طالب مقيد</span>
                    </div>

                    {onNavigateToGroupAttendance && (
                      <button
                        onClick={() => onNavigateToGroupAttendance(g.id)}
                        className="px-3 py-1 text-xs font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300 rounded-lg transition"
                      >
                        دفتر الحضور ←
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CENTERS TAB VIEW */}
      {activeTab === 'centers' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {centers.map((c) => (
            <div
              key={c.id}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 flex items-center justify-center shrink-0">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                        {c.name}
                      </h3>
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>{c.location || 'العنوان غير محدد'}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setEditingCenter(c);
                        setCenterName(c.name);
                        setCenterLocation(c.location || '');
                        setCenterTeacherName(c.teacher_name || teacher.teacher_name || '');
                        setCenterTeacherPhone(c.teacher_phone || teacher.phone || '');
                        setCenterAssistantName(c.assistant_name || '');
                        setCenterNotes(c.notes || '');
                        setIsCenterModalOpen(true);
                      }}
                      className="p-1.5 text-slate-400 hover:text-teal-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => requestDeleteCenter(c)}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition active:scale-95"
                      title="حذف هذا السنتر"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Teacher Info on Center Card */}
                <div className="mt-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 text-xs">المعلم المسؤول:</span>
                    <span className="font-bold text-teal-800 dark:text-teal-200">
                      {c.teacher_name || teacher.teacher_name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-200/50 dark:border-slate-700/50">
                    <span className="text-slate-400 text-xs">رقم الهاتف والواتساب:</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200" dir="ltr">
                        {c.teacher_phone || teacher.phone}
                      </span>
                      <Phone className="w-3.5 h-3.5 text-emerald-600" />
                    </div>
                  </div>
                  {c.assistant_name && (
                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200/50 dark:border-slate-700/50">
                      <span className="text-slate-400">المساعد / المشرف:</span>
                      <span className="text-slate-700 dark:text-slate-300 font-medium">{c.assistant_name}</span>
                    </div>
                  )}
                </div>

                {/* Notes Display */}
                {c.notes ? (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/40 text-xs text-amber-900 dark:text-amber-200">
                    <div className="font-bold text-[11px] text-amber-800 dark:text-amber-300 mb-0.5">ملاحظات السنتر:</div>
                    <p className="text-[11px] leading-relaxed line-clamp-3">{c.notes}</p>
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-slate-400 italic">
                    لا توجد ملاحظات مسجلة
                  </p>
                )}

                {/* Direct Action Buttons on Card */}
                <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    onClick={() => {
                      setEditingCenter(c);
                      setCenterName(c.name);
                      setCenterLocation(c.location || '');
                      setCenterTeacherName(c.teacher_name || teacher.teacher_name || '');
                      setCenterTeacherPhone(c.teacher_phone || teacher.phone || '');
                      setCenterAssistantName(c.assistant_name || '');
                      setCenterNotes(c.notes || '');
                      setIsCenterModalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-xs transition active:scale-95"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>تعديل السنتر والمستر</span>
                  </button>

                  <button
                    onClick={() => {
                      const phone = c.teacher_phone || teacher.phone;
                      if (!phone) {
                        void showAppAlert('لم يتم تسجيل رقم هاتف لهذا السنتر بعد');
                        return;
                      }
                      const msg = prepareWhatsAppMessage(
                        getTemplateOrDefault(teacher, 'whatsapp_center_direct_template'),
                        {
                          CENTER_NAME: c.name,
                          TEACHER_NAME: c.teacher_name || teacher.teacher_name,
                          TEACHER_PHONE: phone,
                        }
                      );
                      openWhatsAppDeepLinkSafe(phone, msg);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-xs transition active:scale-95 border border-emerald-200 dark:border-emerald-800"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                    <span>واتساب السنتر</span>
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                <span>{c.group_count || 0} مجموعات دراسية</span>
                <span>{c.student_count || 0} طالب مسجل</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SUBJECTS TAB VIEW */}
      {activeTab === 'subjects' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-indigo-600" />
                <span>المواد الدراسية المسجلة ({subjects.length})</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                المواد المسجلة هنا تظهر كقائمة اختيار منسدلة تلقائياً عند تسجيل المجموعات الدراسية
              </p>
            </div>
            <button
              onClick={() => {
                setEditingSubject(null);
                setSubjectSelection(SUBJECT_PRESET_OPTIONS[0]);
                setSubjectName('');
                setSubjectStage('الثانوية');
                setSubjectNotes('');
                setSubjectFormError(null);
                setIsSubjectModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm active:scale-95 transition whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مادة جديدة</span>
            </button>
          </div>

          {subjects.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
              لا توجد مواد مسجلة حالياً. اضغط على "إضافة مادة جديدة" للبدء.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {subjects.map((sub) => {
                const groupsCount = groups.filter((g) => g.subject === sub.name).length;
                return (
                  <div
                    key={sub.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                            <BookOpen className="w-5 h-5" />
                          </div>
                          <div>
                            <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                              {sub.name}
                            </h4>
                            <span className="inline-block mt-0.5 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold">
                              {sub.stage || 'جميع المراحل'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              const matchedPreset = findMatchingPresetSubject(sub.name);
                              setEditingSubject(sub);
                              setSubjectSelection(matchedPreset ?? OTHER_SUBJECT_OPTION);
                              setSubjectName(matchedPreset ? '' : sub.name);
                              setSubjectStage(sub.stage || 'الثانوية');
                              setSubjectNotes(sub.notes || '');
                              setSubjectFormError(null);
                              setIsSubjectModalOpen(true);
                            }}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                            title="تعديل المادة"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => executeDeleteSubject(sub)}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                            title="حذف المادة"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {sub.notes && (
                        <p className="mt-3 text-xs text-slate-500 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 leading-relaxed">
                          {sub.notes}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                      <span>مرتبطة بـ ({groupsCount}) مجموعات</span>
                      <button
                        onClick={() => {
                          setEditingGroup(null);
                          setGroupName('');
                          setGroupCenterId(centers.length > 0 ? centers[0].id : '');
                          setGroupStage(sub.stage || 'الثانوية');
                          setGroupGrade('الصف الأول الثانوي');
                          setGroupSubject(sub.name);
                          setGroupDays(['الأحد', 'الثلاثاء']);
                          setGroupDaySchedules({
                            'الأحد': { start_time: '16:00', end_time: '18:00' },
                            'الثلاثاء': { start_time: '16:00', end_time: '18:00' },
                          });
                          setGroupWeeklyDaysCount(2);
                          setGroupHoursCount(2);
                          setGroupStartTime('16:00');
                          setGroupEndTime('18:00');
                          setGroupPriceLesson(60);
                          setGroupPriceMonth(500);
                          setGroupFormError(null);
                          setGroupNotes('');
                          setIsGroupModalOpen(true);
                        }}
                        className="text-indigo-600 dark:text-indigo-400 hover:underline font-bold"
                      >
                        + إنشاء مجموعة
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Subject Modal */}
      {isSubjectModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto overscroll-none">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 relative max-h-[90vh] flex flex-col my-auto overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 pb-3 shrink-0 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-300 flex items-center justify-center">
                  <BookOpen className="w-4 h-4" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {editingSubject ? `تعديل مادة (${editingSubject.name})` : 'تسجيل مادة دراسية جديدة'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSubjectModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSubject} className="p-5 flex-1 overflow-y-auto space-y-4 text-right">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اسم المادة الدراسية *
                </label>
                <ModernSelect
                  title="اختيار اسم المادة الدراسية"
                  value={subjectSelection}
                  onChange={(val) => {
                    setSubjectSelection(val);
                    setSubjectFormError(null);
                    if (val !== OTHER_SUBJECT_OPTION) {
                      setSubjectName('');
                    }
                  }}
                  triggerClassName="bg-white dark:bg-slate-800 py-2.5"
                  options={[
                    ...SUBJECT_PRESET_OPTIONS.map((preset) => ({
                      value: preset,
                      label: preset,
                    })),
                    { value: OTHER_SUBJECT_OPTION, label: OTHER_SUBJECT_OPTION },
                  ]}
                />
              </div>

              {subjectSelection === OTHER_SUBJECT_OPTION && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اكتب اسم المادة *
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="text"
                    autoComplete="on"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    value={subjectName}
                    onChange={(e) => {
                      setSubjectName(e.target.value);
                      setSubjectFormError(null);
                    }}
                    placeholder="اكتب اسم المادة المخصصة..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              )}

              {subjectFormError && (
                <div className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                  {subjectFormError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  المرحلة الدراسية المقترحة
                </label>
                <ModernSelect
                  title="المرحلة الدراسية المقترحة"
                  value={subjectStage}
                  onChange={(val) => setSubjectStage(val)}
                  triggerClassName="bg-white dark:bg-slate-800"
                  options={[
                    { value: 'الثانوية', label: 'المرحلة الثانوية' },
                    { value: 'الإعدادية', label: 'المرحلة الإعدادية' },
                    { value: 'الابتدائية', label: 'المرحلة الابتدائية' },
                    { value: 'جميع المراحل', label: 'جميع المراحل التعليمية' },
                  ]}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ملاحظات أو وصف المنهج
                </label>
                <textarea
                  rows={2}
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  value={subjectNotes}
                  onChange={(e) => setSubjectNotes(e.target.value)}
                  placeholder="أي ملاحظات حول المنهج والمذكرات..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white resize-none outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsSubjectModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition active:scale-95"
                >
                  {editingSubject ? 'تحديث المادة' : 'تسجيل المادة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add or Edit Center */}
      {isCenterModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto overscroll-none">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 relative max-h-[90vh] flex flex-col my-auto overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="p-5 pb-3 shrink-0 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {editingCenter ? `تعديل بيانات المركز (${editingCenter.name})` : 'إضافة سنتر تعليمي جديد'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    بيانات السنتر والمستر المسؤول للتواصل والإرسال
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCenterModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form
              id="centers-modal-form"
              onSubmit={handleSaveCenter}
              className="p-5 flex-1 overflow-y-auto overscroll-contain space-y-4 text-right"
            >
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اسم المركز / السنتر التعليمي *
                </label>
                <input
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  type="text"
                  required
                  value={centerName}
                  onChange={(e) => setCenterName(e.target.value)}
                  placeholder="مثال: سنتر الأوائل التعليمي"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  العنوان والموقع الجغرافي:
                </label>
                <input
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  type="text"
                  value={centerLocation}
                  onChange={(e) => setCenterLocation(e.target.value)}
                  placeholder="مثال: مدينة نصر - شارع عباس العقاد"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-hidden"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اسم المعلم / المستر المسؤول *
                  </label>
                  <input
                    inputMode="text"
                    autoComplete="name"
                    autoCorrect="on"
                    autoCapitalize="words"
                    spellCheck={true}
                    type="text"
                    required
                    value={centerTeacherName}
                    onChange={(e) => setCenterTeacherName(e.target.value)}
                    placeholder="مثال: أ. محمد أحمد"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رقم هاتف المعلم والواتساب المعتمد *
                  </label>
                  <input
                    inputMode="tel"
                    autoComplete="tel"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    type="tel"
                    required
                    dir="ltr"
                    value={centerTeacherPhone}
                    onChange={(e) => setCenterTeacherPhone(e.target.value)}
                    placeholder="مثال: 01012345678"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-mono text-left focus:ring-2 focus:ring-teal-500 outline-hidden"
                  />
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed">
                💡 <span className="font-bold">ملاحظة:</span> يُستخدم هذا الرقم واسم المعلم تلقائياً عند إرسال التقارير، إشعارات الغياب، والرسائل لطلاب هذا السنتر.
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  اسم المساعد / المشرف بالسنتر (اختياري):
                </label>
                <input
                  inputMode="text"
                  autoComplete="name"
                  autoCorrect="on"
                  autoCapitalize="words"
                  spellCheck={true}
                  type="text"
                  value={centerAssistantName}
                  onChange={(e) => setCenterAssistantName(e.target.value)}
                  placeholder="مثال: كابتن أحمد / مس مروة"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  الملاحظات ومواصفات القاعة:
                </label>
                <textarea
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  rows={2}
                  value={centerNotes}
                  onChange={(e) => setCenterNotes(e.target.value)}
                  placeholder="ملاحظات حول المعمل، الشاشات، شروط الحجز، مواعيد العمل..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-900 dark:text-white resize-none focus:ring-2 focus:ring-teal-500 outline-hidden"
                />
              </div>
            </form>

            {/* Sticky Action Footer */}
            <div className="p-4 shrink-0 sticky bottom-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shadow-lg">
              {editingCenter && (
                <button
                  type="button"
                  onClick={() => requestDeleteCenter(editingCenter)}
                  className="py-2.5 px-3 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 font-bold text-xs flex items-center gap-1.5 transition active:scale-95"
                  title="حذف هذا السنتر"
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="hidden sm:inline">حذف السنتر</span>
                </button>
              )}

              <div className="flex items-center gap-2 flex-1 justify-end">
                <button
                  type="button"
                  onClick={() => setIsCenterModalOpen(false)}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition active:scale-95"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  form="centers-modal-form"
                  className="flex-1 sm:flex-initial py-2.5 px-6 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-md transition active:scale-95 flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>حفظ بيانات السنتر والمستر</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add or Edit Group */}
      {isGroupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto overscroll-none">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 relative max-h-[90vh] flex flex-col my-auto overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="p-5 pb-3 shrink-0 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 flex items-center justify-center">
                  <FolderKanban className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {editingGroup ? `تعديل المجموعة (${editingGroup.name})` : 'إضافة مجموعة دراسية جديدة'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    مواعيد الحصص وأيام الأسبوع والأسعار الشهرية
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsGroupModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form
              id="groups-modal-form"
              onSubmit={handleSaveGroup}
              className="p-5 flex-1 overflow-y-auto overscroll-contain space-y-4 text-right"
            >
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اسم المجموعة: *
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="text"
                    autoComplete="on"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="مثال: أوائل الثانوية (علمي)"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المركز التابع له: *
                  </label>
                  <ModernSelect
                    title="المركز التابع له"
                    value={String(groupCenterId)}
                    onChange={(val) => setGroupCenterId(Number(val))}
                    triggerClassName="bg-white dark:bg-slate-800 py-2.5"
                    options={centers.map((c) => ({
                      value: String(c.id),
                      label: c.name,
                    }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المرحلة التعليمية: *
                  </label>
                  <ModernSelect
                    title="المرحلة التعليمية"
                    value={groupStage}
                    onChange={(newStage) => {
                      setGroupStage(newStage);
                      const avail = GRADES_BY_STAGE[newStage] || [];
                      if (avail.length > 0) {
                        setGroupGrade(avail[0]);
                      }
                    }}
                    triggerClassName="bg-white dark:bg-slate-800"
                    options={STAGE_OPTIONS.map((stg) => ({
                      value: stg,
                      label: stg,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    الصف الدراسي: *
                  </label>
                  <ModernSelect
                    title="الصف الدراسي"
                    value={groupGrade}
                    onChange={(val) => setGroupGrade(val)}
                    triggerClassName="bg-white dark:bg-slate-800"
                    options={(GRADES_BY_STAGE[groupStage] || []).map((grd) => ({
                      value: grd,
                      label: grd,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المادة الدراسية: *
                  </label>
                  <ModernSelect
                    title="المادة الدراسية"
                    value={groupSubject}
                    onChange={(val) => setGroupSubject(val)}
                    triggerClassName="bg-white dark:bg-slate-800"
                    options={
                      subjects.length > 0
                        ? subjects.map((sub) => ({
                            value: sub.name,
                            label: sub.name,
                          }))
                        : [{ value: teacher.subject_name, label: teacher.subject_name }]
                    }
                  />
                </div>
              </div>

              {/* Weekly Days Count & Group Hours Dropdowns (starting from 1) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    عدد أيام المجموعة خلال الأسبوع: *
                  </label>
                  <ModernSelect
                    title="عدد أيام المجموعة خلال الأسبوع"
                    value={String(groupWeeklyDaysCount)}
                    onChange={(val) => {
                      const nextCount = Number(val);
                      setGroupWeeklyDaysCount(nextCount);
                      if (groupPricingSource === 'lesson' && groupPriceLesson !== '') {
                        setGroupPriceMonth(calculateMonthlyPriceFromLesson(groupPriceLesson, nextCount));
                      } else if (groupPriceMonth !== '') {
                        setGroupPriceLesson(calculateSingleLessonPrice(groupPriceMonth, nextCount));
                      }
                    }}
                    triggerClassName="bg-white dark:bg-slate-800 tabular-nums"
                    options={[1, 2, 3, 4, 5, 6, 7].map((num) => ({
                      value: String(num),
                      label: `${num} ${num === 1 ? 'يوم في الأسبوع' : num === 2 ? 'يومان في الأسبوع' : 'أيام في الأسبوع'}`,
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    عدد ساعات المجموعة: *
                  </label>
                  <ModernSelect
                    title="عدد ساعات المجموعة"
                    value={String(groupHoursCount)}
                    onChange={(val) => setGroupHoursCount(Number(val))}
                    triggerClassName="bg-white dark:bg-slate-800 tabular-nums"
                    options={Array.from({ length: 12 }, (_, idx) => idx + 1).map((num) => ({
                      value: String(num),
                      label: `${num} ${num === 1 ? 'ساعة' : num === 2 ? 'ساعتان' : num <= 10 ? 'ساعات' : 'ساعة'}`,
                    }))}
                  />
                </div>
              </div>

              {/* Lesson Days Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  تحديد أيام الحصص الأسبوعية:
                </label>
                <div className="flex flex-wrap gap-2">
                  {daysOfWeek.map((day) => {
                    const isSelected = groupDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => {
                          const nextDays = isSelected
                            ? groupDays.filter((d) => d !== day)
                            : [...groupDays, day];
                          setGroupDays(nextDays);
                          if (!isSelected) {
                            setGroupDaySchedules((prev) => {
                              if (prev[day]) return prev;
                              const firstExisting = groupDays[0] ? prev[groupDays[0]] : undefined;
                              return {
                                ...prev,
                                [day]: {
                                  start_time: firstExisting?.start_time || groupStartTime || '16:00',
                                  end_time: firstExisting?.end_time || groupEndTime || '18:00',
                                },
                              };
                            });
                          }
                          if (nextDays.length >= 1) {
                            setGroupWeeklyDaysCount(nextDays.length);
                            if (groupPricingSource === 'lesson' && groupPriceLesson !== '') {
                              setGroupPriceMonth(
                                calculateMonthlyPriceFromLesson(groupPriceLesson, nextDays.length)
                              );
                            } else if (groupPriceMonth !== '') {
                              setGroupPriceLesson(
                                calculateSingleLessonPrice(groupPriceMonth, nextDays.length)
                              );
                            }
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                          isSelected
                            ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Separate Time Per Selected Day */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-teal-600" />
                    <span>مواعيد الحصص لكل يوم:</span>
                  </label>
                  {groupDays.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const ordered = daysOfWeek.filter((d) => groupDays.includes(d));
                        const sourceDay = ordered[0] || groupDays[0];
                        const sourceSlot = groupDaySchedules[sourceDay] || {
                          start_time: groupStartTime || '16:00',
                          end_time: groupEndTime || '18:00',
                        };
                        const updated: Record<string, DayScheduleTime> = {};
                        for (const d of ordered) {
                          updated[d] = { ...sourceSlot };
                        }
                        setGroupDaySchedules((prev) => ({ ...prev, ...updated }));
                      }}
                      className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                    >
                      تطبيق أول موعد على كل الأيام
                    </button>
                  )}
                </div>

                {groupDays.length === 0 ? (
                  <div className="p-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                    اختر يوماً واحداً على الأقل من الأيام أعلاه لتحديد موعده.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {daysOfWeek
                      .filter((d) => groupDays.includes(d))
                      .map((day) => {
                        const slot = groupDaySchedules[day] || {
                          start_time: groupStartTime || '16:00',
                          end_time: groupEndTime || '18:00',
                        };
                        return (
                          <div
                            key={day}
                            className="p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-teal-700 text-white text-[11px] font-extrabold">
                                {day}
                              </span>
                              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                                {slot.start_time} - {slot.end_time}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                  وقت بدء الحصة:
                                </label>
                                <input
                                  type="time"
                                  required
                                  value={slot.start_time}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setGroupDaySchedules((prev) => ({
                                      ...prev,
                                      [day]: {
                                        start_time: val,
                                        end_time: prev[day]?.end_time || slot.end_time,
                                      },
                                    }));
                                  }}
                                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                  وقت انتهاء الحصة:
                                </label>
                                <input
                                  type="time"
                                  required
                                  value={slot.end_time}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setGroupDaySchedules((prev) => ({
                                      ...prev,
                                      [day]: {
                                        start_time: prev[day]?.start_time || slot.start_time,
                                        end_time: val,
                                      },
                                    }));
                                  }}
                                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* Pricing */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    سعر الحصة المنفردة ({teacher.currency_symbol}):
                  </label>
                  <NumericInput
                    min="0"
                    step="any"
                    required
                    value={groupPriceLesson}
                    onValueChange={(val) => {
                      const nextLesson = val === '' ? '' : Number(val);
                      setGroupPricingSource('lesson');
                      setGroupPriceLesson(nextLesson);
                      setGroupPriceMonth(
                        calculateMonthlyPriceFromLesson(nextLesson, groupWeeklyDaysCount)
                      );
                    }}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    الاشتراك الشهري ({teacher.currency_symbol}):
                  </label>
                  <NumericInput
                    min="0"
                    step="any"
                    required
                    value={groupPriceMonth}
                    onValueChange={(val) => {
                      const nextMonth = val === '' ? '' : Number(val);
                      setGroupPricingSource('monthly');
                      setGroupPriceMonth(nextMonth);
                      setGroupPriceLesson(
                        calculateSingleLessonPrice(nextMonth, groupWeeklyDaysCount)
                      );
                    }}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  ملاحظات المجموعة:
                </label>
                <textarea
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  rows={2}
                  value={groupNotes}
                  onChange={(e) => setGroupNotes(e.target.value)}
                  placeholder="ملاحظات حول المنهج وبنك الأسئلة..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs resize-none"
                />
              </div>

              {groupFormError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{groupFormError}</span>
                </div>
              )}
            </form>

            {/* Sticky Action Footer */}
            <div className="p-4 shrink-0 sticky bottom-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shadow-lg">
              {editingGroup && (
                <button
                  type="button"
                  onClick={() => requestDeleteGroup(editingGroup)}
                  className="py-2.5 px-3 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 font-bold text-xs flex items-center gap-1.5 transition active:scale-95"
                  title="حذف هذه المجموعة"
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="hidden sm:inline">حذف المجموعة</span>
                </button>
              )}

              <div className="flex items-center gap-2 flex-1 justify-end">
                <button
                  type="button"
                  onClick={() => setIsGroupModalOpen(false)}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition active:scale-95"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  form="groups-modal-form"
                  className="flex-1 sm:flex-initial py-2.5 px-6 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-md transition active:scale-95 flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>حفظ المجموعة</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Success Floating Toast Notification */}
      {actionSuccessNotice && (
        <div className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-emerald-900 text-white px-5 py-3 rounded-2xl shadow-2xl border border-emerald-700/60 flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-200">
          <Check className="w-4 h-4 text-emerald-400 stroke-[3]" />
          <span>{actionSuccessNotice}</span>
        </div>
      )}

      {/* Confirmation Modal: Delete Center */}
      {centerToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 my-auto animate-in fade-in zoom-in-95 duration-200 text-right">
            <div className="flex items-center gap-2.5 text-red-600">
              <div className="w-10 h-10 rounded-2xl bg-red-100 dark:bg-red-950/60 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  تأكيد حذف المركز التعليمي
                </h3>
                <p className="text-[11px] text-slate-500">
                  إجراء حذف نهائي من قاعدة بيانات SQLite المحلية
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              هل أنت متأكد من رغبتك في حذف السنتر:{' '}
              <strong className="text-slate-900 dark:text-white">"{centerToDelete.name}"</strong>؟
            </p>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
              <div className="flex justify-between items-center text-slate-500">
                <span>المعلم المسؤول:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {centerToDelete.teacher_name || teacher.teacher_name}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500">
                <span>المجموعات المقيدة:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {centerToDelete.group_count || 0} مجموعات
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500">
                <span>الطلاب المسجلين:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {centerToDelete.student_count || 0} طلاب
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => executeDeleteCenter(centerToDelete, false)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-sm transition active:scale-95 flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                <span>تأكيد الحذف الآن</span>
              </button>
              <button
                type="button"
                onClick={() => setCenterToDelete(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition active:scale-95"
              >
                إلغاء التراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete Group */}
      {groupToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 my-auto animate-in fade-in zoom-in-95 duration-200 text-right">
            <div className="flex items-center gap-2.5 text-red-600">
              <div className="w-10 h-10 rounded-2xl bg-red-100 dark:bg-red-950/60 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  تأكيد حذف المجموعة الدراسية
                </h3>
                <p className="text-[11px] text-slate-500">
                  حذف بيانات المجموعة ومواعيد الحصص
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              هل أنت متأكد من رغبتك في حذف المجموعة الدراسية:{' '}
              <strong className="text-slate-900 dark:text-white">"{groupToDelete.name}"</strong> ({groupToDelete.center_name})؟
            </p>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
              <div className="flex justify-between items-center text-slate-500">
                <span>المرحلة والصف:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {groupToDelete.grade}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500">
                <span>الطلاب المقيدين:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {groupToDelete.student_count || 0} طالب
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => executeDeleteGroup(groupToDelete, false)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-sm transition active:scale-95 flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                <span>تأكيد الحذف</span>
              </button>
              <button
                type="button"
                onClick={() => setGroupToDelete(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition active:scale-95"
              >
                إلغاء التراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Warning Modal: Force Cascade Deletion (Item has linked students/records) */}
      {forceCascadePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-red-200 dark:border-red-900/60 space-y-4 my-auto animate-in fade-in zoom-in-95 duration-200 text-right">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  تحذير: توجد بيانات مرتبطة مسجلة!
                </h3>
                <p className="text-[11px] text-slate-500">
                  {forceCascadePrompt.type === 'center' ? 'حذف السنتر بكافة ملحقاته' : 'حذف المجموعة بكافة طلابها'}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 leading-relaxed font-semibold">
              {forceCascadePrompt.message}
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              إذا أكدت الحذف، سيتم حذف العنصر مع جميع سجلات الحضور والغياب، إيصالات الدفع، درجات الامتحانات، وقوائم الطلاب التابعة له نهائياً من قاعدة بيانات هاتفك.
            </p>

            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  if (forceCascadePrompt.type === 'center') {
                    executeDeleteCenter(forceCascadePrompt.item as EducationalCenter, true);
                  } else {
                    executeDeleteGroup(forceCascadePrompt.item as EducationalGroup, true);
                  }
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs shadow-md transition active:scale-95 flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                <span>نعم، حذف شامل متسلسل لجميع السجلات</span>
              </button>

              <button
                type="button"
                onClick={() => setForceCascadePrompt(null)}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition active:scale-95"
              >
                إلغاء الأمر والاحتفاظ بالبيانات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: حصر المجموعات (Groups Student Count Summary & PDF Print) */}
      {isGroupsSummaryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto overscroll-none">
          <div className="w-full max-w-2xl rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-200 text-right">
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-indigo-50/80 dark:bg-indigo-950/30">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    حصر المجموعات
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    عرض إجمالي عدد الطلبة في كل مجموعة مع إمكانية طباعة ملف PDF
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsGroupsSummaryOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
              {/* Filter + Totals */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    تصفية حسب السنتر:
                  </label>
                  <ModernSelect
                    title="تصفية حسب السنتر"
                    value={String(summaryCenterFilter)}
                    onChange={(val) => setSummaryCenterFilter(val ? Number(val) : '')}
                    triggerClassName="bg-white dark:bg-slate-800"
                    options={[
                      { value: '', label: 'جميع السناتر' },
                      ...centers.map((c) => ({
                        value: String(c.id),
                        label: c.name,
                      })),
                    ]}
                  />
                </div>

                <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                    عدد المجموعات:
                  </span>
                  <span className="text-base font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                    {summaryGroups.length}
                  </span>
                </div>

                <div className="p-3 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 flex items-center justify-between">
                  <span className="text-xs font-bold text-teal-900 dark:text-teal-200">
                    إجمالي الطلبة:
                  </span>
                  <span className="text-base font-extrabold text-teal-700 dark:text-teal-300 tabular-nums">
                    {summaryTotalStudents} طالب
                  </span>
                </div>
              </div>

              {/* Groups Count Table */}
              {summaryGroups.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                  لا توجد مجموعات مسجلة في هذا السنتر.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-extrabold border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="p-3 w-12 text-center">#</th>
                        <th className="p-3">اسم المجموعة</th>
                        <th className="p-3">السنتر</th>
                        <th className="p-3">الصف</th>
                        <th className="p-3 text-center">عدد الطلبة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {summaryGroups.map((g, idx) => (
                        <tr
                          key={g.id}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        >
                          <td className="p-3 text-center font-bold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="p-3 font-extrabold text-slate-900 dark:text-white">
                            {g.name}
                          </td>
                          <td className="p-3 text-slate-600 dark:text-slate-300">
                            {g.center_name}
                          </td>
                          <td className="p-3 text-slate-500 dark:text-slate-400">
                            {g.grade}
                          </td>
                          <td className="p-3 text-center">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-extrabold tabular-nums">
                              <Users className="w-3.5 h-3.5" />
                              <span>{g.student_count || 0}</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Footer with PDF Print Button */}
            <div className="shrink-0 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrintGroupsSummaryPdf}
                className="flex-1 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-sm active:scale-95 transition flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة ملف PDF (حصر المجموعات)</span>
              </button>
              <button
                type="button"
                onClick={() => setIsGroupsSummaryOpen(false)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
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
