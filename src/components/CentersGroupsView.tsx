import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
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
  FileText,
  FileSpreadsheet,
  Upload,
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
  bulkImportGroups,
  bulkImportCenters,
  bulkImportSubjects,
  ExcelImportGroupRow,
  ExcelImportCenterRow,
  ExcelImportSubjectRow,
  getSubjects,
  createSubject,
  updateSubject,
  deleteSubject,
  prepareWhatsAppMessage,
  getGroupTimeForDay,
  toEnglishDigits,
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

  // Groups Export (PDF / Excel) & Import (Excel) state
  const [exportingType, setExportingType] = useState<'pdf' | 'excel' | null>(null);
  const excelImportInputRef = useRef<HTMLInputElement | null>(null);
  const [excelImportPreview, setExcelImportPreview] = useState<{
    fileName: string;
    rows: ExcelImportGroupRow[];
  } | null>(null);
  const [importDuplicateMode, setImportDuplicateMode] = useState<'skip_existing' | 'update_existing'>(
    'update_existing'
  );
  const [importAutoCreateCenters, setImportAutoCreateCenters] = useState<boolean>(true);
  const [importFallbackCenterId, setImportFallbackCenterId] = useState<number | ''>('');
  const [importTimerModal, setImportTimerModal] = useState<{
    totalRows: number;
    elapsedMs: number;
    entityLabel?: string;
  } | null>(null);

  // Centers Export/Import state
  const centersImportInputRef = useRef<HTMLInputElement | null>(null);
  const [centersImportPreview, setCentersImportPreview] = useState<{
    fileName: string;
    rows: ExcelImportCenterRow[];
  } | null>(null);
  const [centersDuplicateMode, setCentersDuplicateMode] = useState<'skip_existing' | 'update_existing'>(
    'update_existing'
  );

  // Subjects Export/Import state
  const subjectsImportInputRef = useRef<HTMLInputElement | null>(null);
  const [subjectsImportPreview, setSubjectsImportPreview] = useState<{
    fileName: string;
    rows: ExcelImportSubjectRow[];
  } | null>(null);
  const [subjectsDuplicateMode, setSubjectsDuplicateMode] = useState<'skip_existing' | 'update_existing'>(
    'update_existing'
  );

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
      if (cList.length === 1) {
        setSelectedCenterFilter((prev) => (prev === cList[0].id ? prev : cList[0].id));
        setSummaryCenterFilter((prev) => (prev === cList[0].id ? prev : cList[0].id));
        setGroupCenterId((prev) => (prev === cList[0].id ? prev : cList[0].id));
        setImportFallbackCenterId((prev) => (prev === cList[0].id ? prev : cList[0].id));
      }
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
    if (
      isCenterModalOpen ||
      isGroupModalOpen ||
      centerToDelete ||
      groupToDelete ||
      forceCascadePrompt ||
      excelImportPreview ||
      centersImportPreview ||
      subjectsImportPreview ||
      importTimerModal
    ) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [
    isCenterModalOpen,
    isGroupModalOpen,
    centerToDelete,
    groupToDelete,
    forceCascadePrompt,
    excelImportPreview,
    centersImportPreview,
    subjectsImportPreview,
    importTimerModal,
  ]);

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

  // Format days + per-day times into a readable and re-importable string
  const formatGroupDaysAndSchedules = (g: EducationalGroup): string => {
    if (!Array.isArray(g.lesson_days) || g.lesson_days.length === 0) return '-';
    return g.lesson_days
      .map((d) => {
        const slot = getGroupTimeForDay(g, d);
        return `${d} (${slot.start_time} - ${slot.end_time})`;
      })
      .join(' ، ');
  };

  // Export ALL Groups (PDF)
  const handleExportAllGroupsPdf = async () => {
    if (groups.length === 0) {
      void showAppAlert('لا توجد مجموعات مسجلة لتصديرها حالياً.');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`بيانات_المجموعات_${dateTag}.pdf`);
    const totalStudents = groups.reduce((sum, g) => sum + (g.student_count || 0), 0);
    const uniqueCentersCount = new Set(groups.map((g) => g.center_id)).size;

    const rowsHtml = groups
      .map(
        (g, idx) => `
          <tr>
            <td style="text-align:center; font-weight:700;">${idx + 1}</td>
            <td style="font-weight:800; color:#0f172a;">${escapeHtml(g.name)}</td>
            <td>${escapeHtml(g.center_name || '—')}</td>
            <td style="text-align:center;">${escapeHtml(g.grade || g.stage || '—')}</td>
            <td style="text-align:center;">${escapeHtml(g.subject || '—')}</td>
            <td style="font-size:10px; line-height:1.5;">${escapeHtml(formatGroupDaysAndSchedules(g))}</td>
            <td style="text-align:center; font-weight:700;">${g.weekly_days_count || g.lesson_days.length || 1} أيام / ${g.hours_count || 2} س</td>
            <td style="text-align:center; font-weight:700; color:#0f766e;">${g.price_per_lesson || 0} ${escapeHtml(teacher.currency_symbol)}</td>
            <td style="text-align:center; font-weight:800; color:#0f766e;">${g.monthly_price || 0} ${escapeHtml(teacher.currency_symbol)}</td>
            <td style="text-align:center; font-weight:700;">${g.student_count || 0}</td>
          </tr>`
      )
      .join('');

    const html = `
      <div class="print-card">
        <div class="header-box">
          <div>
            <h1 class="brand-title">سجل بيانات جميع المجموعات</h1>
            <div class="sub-brand">${escapeHtml(teacher.teacher_name)} (${escapeHtml(teacher.subject_name)}) · تصدير شامل</div>
          </div>
          <div style="text-align: left;">
            <div class="invoice-tag">بيانات المجموعات</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 6px;">التاريخ: ${dateTag}</div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 16px;">
          <div style="background: #f0fdfa; padding: 10px; border-radius: 8px; border: 1px solid #ccfbf1; text-align: center;">
            <div style="font-size: 11px; color: #0f766e; font-weight: 700;">إجمالي المجموعات</div>
            <div style="font-size: 19px; font-weight: 800; color: #0f766e;">${groups.length}</div>
          </div>
          <div style="background: #f8fafc; padding: 10px; border-radius: 8px; border: 1px solid #e2e8f0; text-align: center;">
            <div style="font-size: 11px; color: #475569; font-weight: 700;">عدد السناتر</div>
            <div style="font-size: 19px; font-weight: 800; color: #0f172a;">${uniqueCentersCount}</div>
          </div>
          <div style="background: #eff6ff; padding: 10px; border-radius: 8px; border: 1px solid #bfdbfe; text-align: center;">
            <div style="font-size: 11px; color: #1e40af; font-weight: 700;">إجمالي الطلاب المقيدين</div>
            <div style="font-size: 19px; font-weight: 800; color: #1d4ed8;">${totalStudents}</div>
          </div>
        </div>

        <table style="font-size:10px;">
          <thead>
            <tr>
              <th style="width:30px; text-align:center;">م</th>
              <th>اسم المجموعة</th>
              <th>السنتر</th>
              <th style="text-align:center;">الصف الدراسي</th>
              <th style="text-align:center;">المادة</th>
              <th>أيام ومواعيد الحصص</th>
              <th style="text-align:center;">الأيام/الساعات</th>
              <th style="text-align:center;">سعر الحصة</th>
              <th style="text-align:center;">الاشتراك الشهري</th>
              <th style="text-align:center;">الطلاب</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
        <div class="watermark">${PDF_ISSUER_FOOTER_TEXT}</div>
      </div>
    `;

    try {
      setExportingType('pdf');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      try {
        const blob = await generatePdfBlobFromHtml('بيانات جميع المجموعات', html);
        const res = await saveExportedFile(blob, filename, { target });
        if (res.cancelled) return;
        if (target.status === 'download_fallback' && target.blockedByIframe) {
          notifySuccess(
            'وضع المعاينة الحالي يمنع فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف PDF لبيانات المجموعات.'
          );
        } else if (res.folderName) {
          notifySuccess(
            `تم تصدير ملف PDF لجميع المجموعات (${groups.length}) داخل مجلد "${res.folderName}" بنجاح!`
          );
        } else {
          notifySuccess(`تم تصدير ملف PDF لجميع المجموعات (${groups.length}) بنجاح!`);
        }
      } catch (pdfErr) {
        console.error('Groups PDF blob failed, falling back to print:', pdfErr);
        printHtmlDocument('بيانات جميع المجموعات', html);
        notifySuccess('تم فتح نافذة طباعة / حفظ PDF لبيانات المجموعات.');
      }
    } catch (err: any) {
      void showAppAlert('تعذر تصدير ملف PDF: ' + (err?.message || 'حاول ثانية'));
    } finally {
      setExportingType(null);
    }
  };

  // Export ALL Groups (Excel)
  const handleExportAllGroupsExcel = async () => {
    if (groups.length === 0) {
      void showAppAlert('لا توجد مجموعات مسجلة لتصديرها حالياً.');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`بيانات_المجموعات_${dateTag}.xlsx`);

    try {
      setExportingType('excel');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rows = groups.map((g, idx) => ({
        'م': idx + 1,
        'اسم المجموعة': g.name,
        'السنتر التعليمي': g.center_name || 'بدون سنتر',
        'المرحلة': g.stage || 'الثانوية',
        'الصف الدراسي': g.grade || 'الصف الأول الثانوي',
        'المادة': g.subject || teacher.subject_name || '',
        'أيام ومواعيد الحصص': formatGroupDaysAndSchedules(g),
        'عدد الأيام أسبوعياً': g.weekly_days_count || Math.max(1, g.lesson_days.length || 1),
        'عدد الساعات': g.hours_count || 2,
        'موعد البدء الأساسي': g.start_time || '16:00',
        'موعد الانتهاء الأساسي': g.end_time || '18:00',
        'سعر الحصة': g.price_per_lesson || 0,
        'الاشتراك الشهري': g.monthly_price || 0,
        'عدد الطلاب المقيدين': g.student_count || 0,
        'رابط جروب الواتساب': g.whatsapp_group_link || '',
        'ملاحظات': g.notes || '',
      }));

      const wb = XLSX.utils.book_new();
      wb.Workbook = { Views: [{ RTL: true }] };
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!views'] = [{ rightToLeft: true }];

      const keys = Object.keys(rows[0]);
      ws['!cols'] = keys.map((k) => {
        const maxLen = Math.max(
          k.length,
          ...rows.map((r) => String((r as Record<string, any>)[k] ?? '').length)
        );
        return { wch: Math.min(Math.max(maxLen + 4, 14), 52) };
      });

      XLSX.utils.book_append_sheet(wb, ws, 'بيانات المجموعات');
      const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbOut], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const res = await saveExportedFile(blob, filename, { target });
      if (res.cancelled) return;

      if (target.status === 'download_fallback' && target.blockedByIframe) {
        notifySuccess(
          'وضع المعاينة الحالي يمنع فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف Excel لجميع المجموعات.'
        );
      } else if (res.folderName) {
        notifySuccess(
          `تم تصدير ملف Excel لجميع المجموعات (${groups.length}) داخل مجلد "${res.folderName}" بنجاح!`
        );
      } else {
        notifySuccess(`تم تصدير ملف Excel لجميع المجموعات (${groups.length}) بنجاح!`);
      }
    } catch (err: any) {
      void showAppAlert('تعذر تصدير ملف Excel: ' + (err?.message || 'حاول ثانية'));
    } finally {
      setExportingType(null);
    }
  };

  // Parse uploaded Excel file and prepare bulk groups import preview
  const handleGroupsExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        void showAppAlert('ملف Excel المختار فارغ ولا يحتوي على أوراق عمل.');
        return;
      }

      const pickField = (normRow: Record<string, any>, candidates: string[]): string => {
        for (const key of candidates) {
          const val = normRow[key];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
          }
        }
        return '';
      };

      const pickFieldByPrefix = (normRow: Record<string, any>, prefixes: string[]): string => {
        for (const [k, val] of Object.entries(normRow)) {
          if (val === undefined || val === null || String(val).trim() === '') continue;
          if (prefixes.some((p) => k.startsWith(p))) {
            return String(val).trim();
          }
        }
        return '';
      };

      const parseNumericCell = (raw: string, fallback: number): number => {
        if (!raw) return fallback;
        const cleaned = toEnglishDigits(raw).replace(/[^0-9.]/g, '');
        if (!cleaned) return fallback;
        const num = Number(cleaned);
        return Number.isFinite(num) ? num : fallback;
      };

      const normalizeTimeCell = (raw: string, fallback: string): string => {
        const cleaned = toEnglishDigits(raw || '').trim();
        const match = cleaned.match(/(\d{1,2}):(\d{2})/);
        if (!match) return fallback;
        const h = String(Math.min(23, Math.max(0, Number(match[1])))).padStart(2, '0');
        const m = String(Math.min(59, Math.max(0, Number(match[2])))).padStart(2, '0');
        return `${h}:${m}`;
      };

      const normArabicDay = (raw: string): string | null => {
        const n = raw.replace(/[أإآ]/g, 'ا').trim();
        for (const d of daysOfWeek) {
          if (d.replace(/[أإآ]/g, 'ا') === n) return d;
        }
        return null;
      };

      const parseDaysAndSchedules = (
        rawText: string,
        fallbackStart: string,
        fallbackEnd: string
      ): { lessonDays: string[]; daySchedules: Record<string, DayScheduleTime> } => {
        const lessonDays: string[] = [];
        const daySchedules: Record<string, DayScheduleTime> = {};
        const cleaned = toEnglishDigits(rawText || '').trim();

        if (cleaned && cleaned !== '-') {
          // Format: "الأحد (16:00 - 18:00) ، الأربعاء (17:00 - 19:00)"
          const segments = cleaned.split(/[،,;|\n]+/).map((s) => s.trim()).filter(Boolean);
          for (const seg of segments) {
            const slotMatch = seg.match(
              /^([^\(]+?)\s*\(\s*(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\s*\)/
            );
            if (slotMatch) {
              const matchedDay = normArabicDay(slotMatch[1]);
              if (matchedDay) {
                if (!lessonDays.includes(matchedDay)) lessonDays.push(matchedDay);
                daySchedules[matchedDay] = {
                  start_time: normalizeTimeCell(slotMatch[2], fallbackStart),
                  end_time: normalizeTimeCell(slotMatch[3], fallbackEnd),
                };
                continue;
              }
            }
            const plainDay = normArabicDay(seg);
            if (plainDay && !lessonDays.includes(plainDay)) {
              lessonDays.push(plainDay);
              daySchedules[plainDay] = {
                start_time: fallbackStart,
                end_time: fallbackEnd,
              };
            }
          }
        }

        if (lessonDays.length === 0) {
          lessonDays.push('السبت', 'الثلاثاء');
          daySchedules['السبت'] = { start_time: fallbackStart, end_time: fallbackEnd };
          daySchedules['الثلاثاء'] = { start_time: fallbackStart, end_time: fallbackEnd };
        }

        return { lessonDays, daySchedules };
      };

      const parsedRows: ExcelImportGroupRow[] = [];
      let totalRawRowsCount = 0;

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
        totalRawRowsCount += rawRows.length;

        rawRows.forEach((raw, idx) => {
          const normRow: Record<string, any> = {};
          for (const [k, val] of Object.entries(raw)) {
            normRow[k.trim().replace(/\s+/g, ' ')] = val;
          }

          const name = pickField(normRow, [
            'اسم المجموعة',
            'اسم المجموعه',
            'المجموعة',
            'المجموعه',
            'group_name',
            'name',
          ]);
          if (!name) return;

          const centerName = pickField(normRow, [
            'السنتر التعليمي',
            'السنتر المسجل به',
            'السنتر',
            'المركز التعليمي',
            'المركز',
            'center_name',
          ]);
          const stage = pickField(normRow, ['المرحلة', 'المرحلة التعليمية', 'stage']) || 'الثانوية';
          const grade =
            pickField(normRow, ['الصف الدراسي', 'الصف', 'grade']) || 'الصف الأول الثانوي';
          const subject =
            pickField(normRow, ['المادة', 'الماده', 'المادة الدراسية', 'subject']) ||
            teacher.subject_name ||
            'الرياضيات';

          const startRaw = pickField(normRow, [
            'موعد البدء الأساسي',
            'موعد البدء الاساسي',
            'وقت البدء',
            'بداية الحصة',
            'start_time',
          ]);
          const endRaw = pickField(normRow, [
            'موعد الانتهاء الأساسي',
            'موعد الانتهاء الاساسي',
            'وقت الانتهاء',
            'نهاية الحصة',
            'end_time',
          ]);
          const fallbackStart = normalizeTimeCell(startRaw, '16:00');
          const fallbackEnd = normalizeTimeCell(endRaw, '18:00');

          const daysRaw = pickField(normRow, [
            'أيام ومواعيد الحصص',
            'ايام ومواعيد الحصص',
            'أيام الحصص',
            'ايام الحصص',
            'المواعيد',
            'lesson_days',
          ]);
          const { lessonDays, daySchedules } = parseDaysAndSchedules(
            daysRaw,
            fallbackStart,
            fallbackEnd
          );

          const weeklyDaysCountRaw = pickField(normRow, [
            'عدد الأيام أسبوعياً',
            'عدد الايام اسبوعيا',
            'عدد الأيام',
            'weekly_days_count',
          ]);
          const hoursCountRaw = pickField(normRow, [
            'عدد الساعات',
            'الساعات',
            'hours_count',
          ]);

          const priceLessonRaw =
            pickField(normRow, ['سعر الحصة', 'سعر الحصه', 'price_per_lesson']) ||
            pickFieldByPrefix(normRow, ['سعر الحصة', 'سعر الحصه']);
          const monthlyPriceRaw =
            pickField(normRow, ['الاشتراك الشهري', 'سعر الشهر', 'monthly_price']) ||
            pickFieldByPrefix(normRow, ['الاشتراك الشهري', 'سعر الشهر']);

          const waLinkRaw = pickField(normRow, [
            'رابط جروب الواتساب',
            'جروب الواتساب',
            'رابط الواتساب',
            'whatsapp_group_link',
          ]);
          const notesRaw = pickField(normRow, ['ملاحظات', 'notes']);

          parsedRows.push({
            rowNumber: idx + 2,
            name,
            center_name: centerName === 'بدون سنتر' || centerName === '-' ? '' : centerName,
            stage,
            grade,
            subject,
            lesson_days: lessonDays,
            day_schedules: daySchedules,
            weekly_days_count: Math.max(
              1,
              Math.min(7, Math.round(parseNumericCell(weeklyDaysCountRaw, lessonDays.length || 2)))
            ),
            hours_count: Math.max(
              1,
              Math.min(12, Math.round(parseNumericCell(hoursCountRaw, 2)))
            ),
            start_time: daySchedules[lessonDays[0]]?.start_time || fallbackStart,
            end_time: daySchedules[lessonDays[0]]?.end_time || fallbackEnd,
            price_per_lesson: parseNumericCell(priceLessonRaw, 0),
            monthly_price: parseNumericCell(monthlyPriceRaw, 0),
            whatsapp_group_link: waLinkRaw && waLinkRaw !== '-' ? waLinkRaw : undefined,
            notes: notesRaw && notesRaw !== '-' ? notesRaw : undefined,
          });
        });
      }

      if (totalRawRowsCount === 0) {
        void showAppAlert('لم يتم العثور على صفوف بيانات داخل ملف Excel.');
        return;
      }

      if (parsedRows.length === 0) {
        void showAppAlert(
          'لم يتم العثور على أسماء مجموعات صالحة. تأكد من وجود عمود "اسم المجموعة" كما في ملف التصدير.'
        );
        return;
      }

      if (!importFallbackCenterId && centers.length > 0) {
        setImportFallbackCenterId(centers[0].id);
      }

      setExcelImportPreview({
        fileName: file.name,
        rows: parsedRows,
      });
    } catch (err: any) {
      void showAppAlert('تعذر قراءة ملف Excel: ' + (err?.message || 'تأكد من سلامة الملف'));
    }
  };

  // Execute bulk groups import with live timer overlay
  const handleConfirmGroupsExcelImport = async () => {
    if (!excelImportPreview || excelImportPreview.rows.length === 0) return;

    const targetRows = excelImportPreview.rows;
    const totalRows = targetRows.length;
    setExcelImportPreview(null);

    const startTime = Date.now();
    setImportTimerModal({ totalRows, elapsedMs: 0 });
    const timerId = window.setInterval(() => {
      setImportTimerModal((prev) =>
        prev ? { ...prev, elapsedMs: Date.now() - startTime } : null
      );
    }, 100);

    try {
      await new Promise((resolve) => window.setTimeout(resolve, 120));

      const result = await bulkImportGroups(targetRows, {
        duplicateMode: importDuplicateMode,
        autoCreateMissingCenters: importAutoCreateCenters,
        fallbackCenterId: importFallbackCenterId ? Number(importFallbackCenterId) : undefined,
      });

      await loadData();
      sound.playAddSound();

      const parts: string[] = [];
      if (result.insertedCount > 0) parts.push(`إضافة ${result.insertedCount} مجموعة جديدة`);
      if (result.updatedCount > 0) parts.push(`تحديث ${result.updatedCount} مجموعة`);
      if (result.skippedCount > 0) parts.push(`تخطي ${result.skippedCount} مجموعة مسجلة مسبقاً`);
      if (result.createdCentersCount > 0) {
        parts.push(`إنشاء ${result.createdCentersCount} سنتر جديد`);
      }

      notifySuccess(
        `تم استرداد بيانات المجموعات بنجاح!${parts.length > 0 ? ` (${parts.join(' · ')})` : ''}`
      );
    } catch (err: any) {
      void showAppAlert('حدث خطأ أثناء استرداد المجموعات من الملف: ' + (err?.message || 'حاول ثانية'));
    } finally {
      window.clearInterval(timerId);
      setImportTimerModal(null);
    }
  };

  // Shared helper for cleaning Excel phone cells
  const cleanExcelPhoneCell = (v: unknown): string => {
    const raw = toEnglishDigits(v === null || v === undefined ? '' : String(v).trim()).replace(/\.0+$/, '');
    if (!raw || raw === '-' || raw === '—' || raw === 'غير مسجل') return '';
    const digitsOnly = raw.replace(/[^0-9+]/g, '');
    if (/^1[0125]\d{8}$/.test(digitsOnly)) {
      return '0' + digitsOnly;
    }
    return digitsOnly || raw;
  };

  // ==================== CENTERS EXPORT & IMPORT ====================
  const handleExportAllCentersPdf = async () => {
    if (centers.length === 0) {
      void showAppAlert('لا توجد سناتر مسجلة لتصديرها حالياً.');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`بيانات_السناتر_${dateTag}.pdf`);
    const totalGroupsCount = centers.reduce((sum, c) => sum + (c.group_count || 0), 0);
    const totalStudentsCount = centers.reduce((sum, c) => sum + (c.student_count || 0), 0);

    const rowsHtml = centers
      .map(
        (c, idx) => `
          <tr>
            <td style="text-align:center; font-weight:700;">${idx + 1}</td>
            <td style="font-weight:800; color:#0f172a;">${escapeHtml(c.name)}</td>
            <td>${escapeHtml(c.location || '—')}</td>
            <td>${escapeHtml(c.teacher_name || teacher.teacher_name || '—')}</td>
            <td style="text-align:center;" dir="ltr">${escapeHtml(c.teacher_phone || teacher.phone || '—')}</td>
            <td style="text-align:center;">${escapeHtml(c.assistant_name || '—')}</td>
            <td style="text-align:center; font-weight:700;">${c.group_count || 0}</td>
            <td style="text-align:center; font-weight:800; color:#0f766e;">${c.student_count || 0}</td>
            <td>${escapeHtml(c.notes || '—')}</td>
          </tr>`
      )
      .join('');

    const html = `
      <div class="print-card">
        <div class="header-box">
          <div>
            <h1 class="brand-title">سجل بيانات جميع السناتر والمراكز</h1>
            <div class="sub-brand">${escapeHtml(teacher.teacher_name)} (${escapeHtml(teacher.subject_name)}) · تصدير شامل</div>
          </div>
          <div style="text-align: left;">
            <div class="invoice-tag">بيانات السناتر</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 6px;">التاريخ: ${dateTag}</div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 16px;">
          <div style="background: #f0fdfa; padding: 10px; border-radius: 8px; border: 1px solid #ccfbf1; text-align: center;">
            <div style="font-size: 11px; color: #0f766e; font-weight: 700;">إجمالي السناتر</div>
            <div style="font-size: 19px; font-weight: 800; color: #0f766e;">${centers.length}</div>
          </div>
          <div style="background: #f8fafc; padding: 10px; border-radius: 8px; border: 1px solid #e2e8f0; text-align: center;">
            <div style="font-size: 11px; color: #475569; font-weight: 700;">إجمالي المجموعات</div>
            <div style="font-size: 19px; font-weight: 800; color: #0f172a;">${totalGroupsCount}</div>
          </div>
          <div style="background: #eff6ff; padding: 10px; border-radius: 8px; border: 1px solid #bfdbfe; text-align: center;">
            <div style="font-size: 11px; color: #1e40af; font-weight: 700;">إجمالي الطلاب المقيدين</div>
            <div style="font-size: 19px; font-weight: 800; color: #1d4ed8;">${totalStudentsCount}</div>
          </div>
        </div>

        <table style="font-size:10px;">
          <thead>
            <tr>
              <th style="width:30px; text-align:center;">م</th>
              <th>اسم السنتر</th>
              <th>العنوان / الموقع</th>
              <th>المعلم المسؤول</th>
              <th style="text-align:center;">رقم الهاتف / الواتساب</th>
              <th style="text-align:center;">المساعد / المشرف</th>
              <th style="text-align:center;">المجموعات</th>
              <th style="text-align:center;">الطلاب</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
        <div class="watermark">${PDF_ISSUER_FOOTER_TEXT}</div>
      </div>
    `;

    try {
      setExportingType('pdf');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      try {
        const blob = await generatePdfBlobFromHtml('بيانات جميع السناتر', html);
        const res = await saveExportedFile(blob, filename, { target });
        if (res.cancelled) return;
        if (target.status === 'download_fallback' && target.blockedByIframe) {
          notifySuccess(
            'وضع المعاينة الحالي يمنع فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف PDF لبيانات السناتر.'
          );
        } else if (res.folderName) {
          notifySuccess(
            `تم تصدير ملف PDF لجميع السناتر (${centers.length}) داخل مجلد "${res.folderName}" بنجاح!`
          );
        } else {
          notifySuccess(`تم تصدير ملف PDF لجميع السناتر (${centers.length}) بنجاح!`);
        }
      } catch (pdfErr) {
        console.error('Centers PDF blob failed, falling back to print:', pdfErr);
        printHtmlDocument('بيانات جميع السناتر', html);
        notifySuccess('تم فتح نافذة طباعة / حفظ PDF لبيانات السناتر.');
      }
    } catch (err: any) {
      void showAppAlert('تعذر تصدير ملف PDF: ' + (err?.message || 'حاول ثانية'));
    } finally {
      setExportingType(null);
    }
  };

  const handleExportAllCentersExcel = async () => {
    if (centers.length === 0) {
      void showAppAlert('لا توجد سناتر مسجلة لتصديرها حالياً.');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`بيانات_السناتر_${dateTag}.xlsx`);

    try {
      setExportingType('excel');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rows = centers.map((c, idx) => ({
        'م': idx + 1,
        'اسم السنتر': c.name,
        'العنوان / الموقع': c.location || '',
        'المعلم المسؤول': c.teacher_name || teacher.teacher_name || '',
        'رقم الهاتف / الواتساب': c.teacher_phone || teacher.phone || '',
        'المساعد / المشرف': c.assistant_name || '',
        'عدد المجموعات': c.group_count || 0,
        'عدد الطلاب': c.student_count || 0,
        'ملاحظات': c.notes || '',
      }));

      const wb = XLSX.utils.book_new();
      wb.Workbook = { Views: [{ RTL: true }] };
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!views'] = [{ rightToLeft: true }];

      const keys = Object.keys(rows[0]);
      ws['!cols'] = keys.map((k) => {
        const maxLen = Math.max(
          k.length,
          ...rows.map((r) => String((r as Record<string, any>)[k] ?? '').length)
        );
        return { wch: Math.min(Math.max(maxLen + 4, 14), 48) };
      });

      XLSX.utils.book_append_sheet(wb, ws, 'بيانات السناتر');
      const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbOut], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const res = await saveExportedFile(blob, filename, { target });
      if (res.cancelled) return;

      if (target.status === 'download_fallback' && target.blockedByIframe) {
        notifySuccess(
          'وضع المعاينة الحالي يمنع فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف Excel لجميع السناتر.'
        );
      } else if (res.folderName) {
        notifySuccess(
          `تم تصدير ملف Excel لجميع السناتر (${centers.length}) داخل مجلد "${res.folderName}" بنجاح!`
        );
      } else {
        notifySuccess(`تم تصدير ملف Excel لجميع السناتر (${centers.length}) بنجاح!`);
      }
    } catch (err: any) {
      void showAppAlert('تعذر تصدير ملف Excel: ' + (err?.message || 'حاول ثانية'));
    } finally {
      setExportingType(null);
    }
  };

  const handleCentersExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        void showAppAlert('ملف Excel المختار فارغ ولا يحتوي على أوراق عمل.');
        return;
      }

      const pickField = (normRow: Record<string, any>, candidates: string[]): string => {
        for (const key of candidates) {
          const val = normRow[key];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
          }
        }
        return '';
      };

      const parsedRows: ExcelImportCenterRow[] = [];
      let totalRawRowsCount = 0;

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
        totalRawRowsCount += rawRows.length;

        rawRows.forEach((raw, idx) => {
          const normRow: Record<string, any> = {};
          for (const [k, val] of Object.entries(raw)) {
            normRow[k.trim().replace(/\s+/g, ' ')] = val;
          }

          const name = pickField(normRow, [
            'اسم السنتر',
            'السنتر التعليمي',
            'السنتر',
            'اسم المركز',
            'المركز التعليمي',
            'المركز',
            'center_name',
            'name',
          ]);
          if (!name || name === '-' || name === 'بدون سنتر') return;

          const location = pickField(normRow, [
            'العنوان / الموقع',
            'العنوان',
            'الموقع',
            'location',
          ]);
          const teacherName = pickField(normRow, [
            'المعلم المسؤول',
            'المعلم',
            'المدرس',
            'teacher_name',
          ]);
          const teacherPhone = cleanExcelPhoneCell(
            pickField(normRow, [
              'رقم الهاتف / الواتساب',
              'رقم الهاتف',
              'الهاتف',
              'الواتساب',
              'teacher_phone',
              'phone',
            ])
          );
          const assistantName = pickField(normRow, [
            'المساعد / المشرف',
            'المساعد',
            'المشرف',
            'assistant_name',
          ]);
          const notes = pickField(normRow, ['ملاحظات', 'notes']);

          parsedRows.push({
            rowNumber: idx + 2,
            name,
            location: location && location !== '-' ? location : undefined,
            teacher_name: teacherName && teacherName !== '-' ? teacherName : undefined,
            teacher_phone: teacherPhone || undefined,
            assistant_name: assistantName && assistantName !== '-' ? assistantName : undefined,
            notes: notes && notes !== '-' ? notes : undefined,
          });
        });
      }

      if (totalRawRowsCount === 0) {
        void showAppAlert('لم يتم العثور على صفوف بيانات داخل ملف Excel.');
        return;
      }

      if (parsedRows.length === 0) {
        void showAppAlert(
          'لم يتم العثور على أسماء سناتر صالحة. تأكد من وجود عمود "اسم السنتر" كما في ملف التصدير.'
        );
        return;
      }

      setCentersImportPreview({
        fileName: file.name,
        rows: parsedRows,
      });
    } catch (err: any) {
      void showAppAlert('تعذر قراءة ملف Excel: ' + (err?.message || 'تأكد من سلامة الملف'));
    }
  };

  const handleConfirmCentersExcelImport = async () => {
    if (!centersImportPreview || centersImportPreview.rows.length === 0) return;

    const targetRows = centersImportPreview.rows;
    const totalRows = targetRows.length;
    setCentersImportPreview(null);

    const startTime = Date.now();
    setImportTimerModal({ totalRows, elapsedMs: 0, entityLabel: 'سنتر' });
    const timerId = window.setInterval(() => {
      setImportTimerModal((prev) =>
        prev ? { ...prev, elapsedMs: Date.now() - startTime } : null
      );
    }, 100);

    try {
      await new Promise((resolve) => window.setTimeout(resolve, 120));
      const result = await bulkImportCenters(targetRows, {
        duplicateMode: centersDuplicateMode,
      });
      await loadData();
      sound.playAddSound();

      const parts: string[] = [];
      if (result.insertedCount > 0) parts.push(`إضافة ${result.insertedCount} سنتر جديد`);
      if (result.updatedCount > 0) parts.push(`تحديث ${result.updatedCount} سنتر`);
      if (result.skippedCount > 0) parts.push(`تخطي ${result.skippedCount} سنتر مسجل مسبقاً`);

      notifySuccess(
        `تم استرداد بيانات السناتر بنجاح!${parts.length > 0 ? ` (${parts.join(' · ')})` : ''}`
      );
    } catch (err: any) {
      void showAppAlert('حدث خطأ أثناء استرداد السناتر من الملف: ' + (err?.message || 'حاول ثانية'));
    } finally {
      window.clearInterval(timerId);
      setImportTimerModal(null);
    }
  };

  // ==================== SUBJECTS EXPORT & IMPORT ====================
  const handleExportAllSubjectsPdf = async () => {
    if (subjects.length === 0) {
      void showAppAlert('لا توجد مواد دراسية مسجلة لتصديرها حالياً.');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`بيانات_المواد_${dateTag}.pdf`);

    const rowsHtml = subjects
      .map(
        (sub, idx) => `
          <tr>
            <td style="text-align:center; font-weight:700;">${idx + 1}</td>
            <td style="font-weight:800; color:#0f172a;">${escapeHtml(sub.name)}</td>
            <td style="text-align:center;">${escapeHtml(sub.stage || 'عامة')}</td>
            <td>${escapeHtml(sub.notes || '—')}</td>
          </tr>`
      )
      .join('');

    const html = `
      <div class="print-card">
        <div class="header-box">
          <div>
            <h1 class="brand-title">سجل بيانات جميع المواد الدراسية</h1>
            <div class="sub-brand">${escapeHtml(teacher.teacher_name)} (${escapeHtml(teacher.subject_name)}) · تصدير شامل</div>
          </div>
          <div style="text-align: left;">
            <div class="invoice-tag">بيانات المواد</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 6px;">التاريخ: ${dateTag}</div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr; gap: 10px; margin-bottom: 16px;">
          <div style="background: #eef2ff; padding: 10px; border-radius: 8px; border: 1px solid #c7d2fe; text-align: center;">
            <div style="font-size: 11px; color: #3730a3; font-weight: 700;">إجمالي المواد الدراسية المسجلة</div>
            <div style="font-size: 19px; font-weight: 800; color: #4338ca;">${subjects.length} مادة</div>
          </div>
        </div>

        <table style="font-size:11px;">
          <thead>
            <tr>
              <th style="width:40px; text-align:center;">م</th>
              <th>اسم المادة</th>
              <th style="text-align:center;">المرحلة التعليمية</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
        <div class="watermark">${PDF_ISSUER_FOOTER_TEXT}</div>
      </div>
    `;

    try {
      setExportingType('pdf');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      try {
        const blob = await generatePdfBlobFromHtml('بيانات جميع المواد', html);
        const res = await saveExportedFile(blob, filename, { target });
        if (res.cancelled) return;
        if (target.status === 'download_fallback' && target.blockedByIframe) {
          notifySuccess(
            'وضع المعاينة الحالي يمنع فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف PDF لبيانات المواد.'
          );
        } else if (res.folderName) {
          notifySuccess(
            `تم تصدير ملف PDF لجميع المواد (${subjects.length}) داخل مجلد "${res.folderName}" بنجاح!`
          );
        } else {
          notifySuccess(`تم تصدير ملف PDF لجميع المواد (${subjects.length}) بنجاح!`);
        }
      } catch (pdfErr) {
        console.error('Subjects PDF blob failed, falling back to print:', pdfErr);
        printHtmlDocument('بيانات جميع المواد', html);
        notifySuccess('تم فتح نافذة طباعة / حفظ PDF لبيانات المواد.');
      }
    } catch (err: any) {
      void showAppAlert('تعذر تصدير ملف PDF: ' + (err?.message || 'حاول ثانية'));
    } finally {
      setExportingType(null);
    }
  };

  const handleExportAllSubjectsExcel = async () => {
    if (subjects.length === 0) {
      void showAppAlert('لا توجد مواد دراسية مسجلة لتصديرها حالياً.');
      return;
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = sanitizeFileNamePart(`بيانات_المواد_${dateTag}.xlsx`);

    try {
      setExportingType('excel');
      const target = await prepareExportTarget({
        forcePrompt: true,
        suggestedFileName: filename,
      });
      if (target.status === 'cancelled') return;

      const rows = subjects.map((sub, idx) => ({
        'م': idx + 1,
        'اسم المادة': sub.name,
        'المرحلة التعليمية': sub.stage || 'عامة',
        'ملاحظات': sub.notes || '',
      }));

      const wb = XLSX.utils.book_new();
      wb.Workbook = { Views: [{ RTL: true }] };
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!views'] = [{ rightToLeft: true }];

      const keys = Object.keys(rows[0]);
      ws['!cols'] = keys.map((k) => {
        const maxLen = Math.max(
          k.length,
          ...rows.map((r) => String((r as Record<string, any>)[k] ?? '').length)
        );
        return { wch: Math.min(Math.max(maxLen + 4, 14), 48) };
      });

      XLSX.utils.book_append_sheet(wb, ws, 'بيانات المواد');
      const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbOut], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const res = await saveExportedFile(blob, filename, { target });
      if (res.cancelled) return;

      if (target.status === 'download_fallback' && target.blockedByIframe) {
        notifySuccess(
          'وضع المعاينة الحالي يمنع فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف Excel لجميع المواد.'
        );
      } else if (res.folderName) {
        notifySuccess(
          `تم تصدير ملف Excel لجميع المواد (${subjects.length}) داخل مجلد "${res.folderName}" بنجاح!`
        );
      } else {
        notifySuccess(`تم تصدير ملف Excel لجميع المواد (${subjects.length}) بنجاح!`);
      }
    } catch (err: any) {
      void showAppAlert('تعذر تصدير ملف Excel: ' + (err?.message || 'حاول ثانية'));
    } finally {
      setExportingType(null);
    }
  };

  const handleSubjectsExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        void showAppAlert('ملف Excel المختار فارغ ولا يحتوي على أوراق عمل.');
        return;
      }

      const pickField = (normRow: Record<string, any>, candidates: string[]): string => {
        for (const key of candidates) {
          const val = normRow[key];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
          }
        }
        return '';
      };

      const parsedRows: ExcelImportSubjectRow[] = [];
      let totalRawRowsCount = 0;

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
        totalRawRowsCount += rawRows.length;

        rawRows.forEach((raw, idx) => {
          const normRow: Record<string, any> = {};
          for (const [k, val] of Object.entries(raw)) {
            normRow[k.trim().replace(/\s+/g, ' ')] = val;
          }

          const name = pickField(normRow, [
            'اسم المادة',
            'اسم الماده',
            'المادة الدراسية',
            'المادة',
            'الماده',
            'subject_name',
            'subject',
            'name',
          ]);
          if (!name || name === '-') return;

          const stage = pickField(normRow, [
            'المرحلة التعليمية',
            'المرحلة',
            'المرحله',
            'stage',
          ]);
          const notes = pickField(normRow, ['ملاحظات', 'notes']);

          parsedRows.push({
            rowNumber: idx + 2,
            name,
            stage: stage && stage !== '-' ? stage : 'عامة',
            notes: notes && notes !== '-' ? notes : undefined,
          });
        });
      }

      if (totalRawRowsCount === 0) {
        void showAppAlert('لم يتم العثور على صفوف بيانات داخل ملف Excel.');
        return;
      }

      if (parsedRows.length === 0) {
        void showAppAlert(
          'لم يتم العثور على أسماء مواد صالحة. تأكد من وجود عمود "اسم المادة" كما في ملف التصدير.'
        );
        return;
      }

      setSubjectsImportPreview({
        fileName: file.name,
        rows: parsedRows,
      });
    } catch (err: any) {
      void showAppAlert('تعذر قراءة ملف Excel: ' + (err?.message || 'تأكد من سلامة الملف'));
    }
  };

  const handleConfirmSubjectsExcelImport = async () => {
    if (!subjectsImportPreview || subjectsImportPreview.rows.length === 0) return;

    const targetRows = subjectsImportPreview.rows;
    const totalRows = targetRows.length;
    setSubjectsImportPreview(null);

    const startTime = Date.now();
    setImportTimerModal({ totalRows, elapsedMs: 0, entityLabel: 'مادة' });
    const timerId = window.setInterval(() => {
      setImportTimerModal((prev) =>
        prev ? { ...prev, elapsedMs: Date.now() - startTime } : null
      );
    }, 100);

    try {
      await new Promise((resolve) => window.setTimeout(resolve, 120));
      const result = await bulkImportSubjects(targetRows, {
        duplicateMode: subjectsDuplicateMode,
      });
      await loadData();
      sound.playAddSound();

      const parts: string[] = [];
      if (result.insertedCount > 0) parts.push(`إضافة ${result.insertedCount} مادة جديدة`);
      if (result.updatedCount > 0) parts.push(`تحديث ${result.updatedCount} مادة`);
      if (result.skippedCount > 0) parts.push(`تخطي ${result.skippedCount} مادة مسجلة مسبقاً`);

      notifySuccess(
        `تم استرداد بيانات المواد بنجاح!${parts.length > 0 ? ` (${parts.join(' · ')})` : ''}`
      );
    } catch (err: any) {
      void showAppAlert('حدث خطأ أثناء استرداد المواد من الملف: ' + (err?.message || 'حاول ثانية'));
    } finally {
      window.clearInterval(timerId);
      setImportTimerModal(null);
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
                  setSummaryCenterFilter(
                    centers.length === 1 ? centers[0].id : selectedCenterFilter
                  );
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

          {/* Groups Export & Import Action Bar */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleExportAllGroupsPdf}
              disabled={exportingType !== null}
              title="تصدير بيانات جميع المجموعات في ملف PDF"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-200 border border-rose-200 dark:border-rose-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'pdf' ? 'جاري التصدير...' : 'تصدير pdf'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportAllGroupsExcel}
              disabled={exportingType !== null}
              title="تصدير بيانات جميع المجموعات في ملف Excel"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'excel' ? 'جاري التصدير...' : 'تصدير Excel'}</span>
            </button>

            <input
              ref={excelImportInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleGroupsExcelFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => excelImportInputRef.current?.click()}
              disabled={Boolean(importTimerModal)}
              title="استرداد واستعادة بيانات المجموعات من ملف Excel خارجي"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 dark:text-teal-200 border border-teal-200 dark:border-teal-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>استرداد Excel</span>
            </button>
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
        <div className="space-y-4">
          {/* Centers Export & Import Action Bar */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleExportAllCentersPdf}
              disabled={exportingType !== null}
              title="تصدير بيانات جميع السناتر في ملف PDF"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-200 border border-rose-200 dark:border-rose-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'pdf' ? 'جاري التصدير...' : 'تصدير pdf'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportAllCentersExcel}
              disabled={exportingType !== null}
              title="تصدير بيانات جميع السناتر في ملف Excel"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'excel' ? 'جاري التصدير...' : 'تصدير Excel'}</span>
            </button>

            <input
              ref={centersImportInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleCentersExcelFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => centersImportInputRef.current?.click()}
              disabled={Boolean(importTimerModal)}
              title="استرداد واستعادة بيانات السناتر من ملف Excel خارجي"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 dark:text-teal-200 border border-teal-200 dark:border-teal-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>استرداد Excel</span>
            </button>
          </div>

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

          {/* Subjects Export & Import Action Bar */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleExportAllSubjectsPdf}
              disabled={exportingType !== null}
              title="تصدير بيانات جميع المواد في ملف PDF"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-200 border border-rose-200 dark:border-rose-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'pdf' ? 'جاري التصدير...' : 'تصدير pdf'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportAllSubjectsExcel}
              disabled={exportingType !== null}
              title="تصدير بيانات جميع المواد في ملف Excel"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{exportingType === 'excel' ? 'جاري التصدير...' : 'تصدير Excel'}</span>
            </button>

            <input
              ref={subjectsImportInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleSubjectsExcelFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => subjectsImportInputRef.current?.click()}
              disabled={Boolean(importTimerModal)}
              title="استرداد واستعادة بيانات المواد من ملف Excel خارجي"
              className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 dark:text-teal-200 border border-teal-200 dark:border-teal-800/70 font-bold text-[11px] sm:text-xs shadow-xs active:scale-95 transition whitespace-nowrap disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>استرداد Excel</span>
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

      {/* Modal: Groups Excel Import Preview */}
      {excelImportPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-3xl my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-teal-50 dark:bg-teal-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    مراجعة واسترداد بيانات المجموعات (Excel)
                  </h3>
                  <span className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold block truncate max-w-xs sm:max-w-md">
                    الملف: {excelImportPreview.fileName} · إجمالي المستخرج: {excelImportPreview.rows.length} مجموعة
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExcelImportPreview(null)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    عند وجود مجموعة بنفس الاسم والسنتر:
                  </label>
                  <ModernSelect
                    title="عند وجود مجموعة مسجلة مسبقاً"
                    value={importDuplicateMode}
                    onChange={(val) =>
                      setImportDuplicateMode(val as 'skip_existing' | 'update_existing')
                    }
                    triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    options={[
                      {
                        value: 'update_existing',
                        label: 'تحديث بيانات المجموعة المسجلة مسبقاً (موصى به)',
                      },
                      {
                        value: 'skip_existing',
                        label: 'تخطي أي مجموعة مسجلة مسبقاً',
                      },
                    ]}
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    السنتر الافتراضي (إذا خلا صف من اسم السنتر):
                  </label>
                  <ModernSelect
                    title="السنتر الافتراضي للاسترداد"
                    value={String(importFallbackCenterId)}
                    onChange={(val) => setImportFallbackCenterId(val ? Number(val) : '')}
                    placeholder="سيتم إنشاء سنتر تلقائياً"
                    triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    options={
                      centers.length === 0
                        ? [{ value: '', label: 'سيتم إنشاء السنتر الرئيسي تلقائياً' }]
                        : centers.map((c) => ({
                            value: String(c.id),
                            label: c.name,
                          }))
                    }
                  />
                </div>

                <label className="sm:col-span-2 inline-flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={importAutoCreateCenters}
                    onChange={(e) => setImportAutoCreateCenters(e.target.checked)}
                    className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 cursor-pointer"
                  />
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    إنشاء أي سنتر تعليمي موجود بالملف وغير مسجل بالنظام تلقائياً
                  </span>
                </label>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-extrabold sticky top-0 z-10">
                      <tr>
                        <th className="p-2.5 text-center w-10">م</th>
                        <th className="p-2.5">اسم المجموعة</th>
                        <th className="p-2.5">السنتر</th>
                        <th className="p-2.5">الصف</th>
                        <th className="p-2.5">المادة</th>
                        <th className="p-2.5">الأيام والمواعيد</th>
                        <th className="p-2.5 text-center">سعر الحصة</th>
                        <th className="p-2.5 text-center">الشهري</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {excelImportPreview.rows.slice(0, 150).map((row, i) => (
                        <tr
                          key={`${row.rowNumber}-${i}`}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <td className="p-2 text-center text-slate-400 font-mono">{i + 1}</td>
                          <td className="p-2 font-bold text-slate-900 dark:text-white">{row.name}</td>
                          <td className="p-2 text-slate-600 dark:text-slate-300">
                            {row.center_name || <span className="text-slate-400">الافتراضي</span>}
                          </td>
                          <td className="p-2 text-slate-600 dark:text-slate-300">{row.grade || '—'}</td>
                          <td className="p-2 text-slate-600 dark:text-slate-300">{row.subject || '—'}</td>
                          <td className="p-2 text-[11px] text-slate-700 dark:text-slate-300">
                            {row.lesson_days
                              .map((d) => {
                                const slot = row.day_schedules?.[d];
                                return slot ? `${d} (${slot.start_time}-${slot.end_time})` : d;
                              })
                              .join(' ، ')}
                          </td>
                          <td className="p-2 text-center font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                            {row.price_per_lesson}
                          </td>
                          <td className="p-2 text-center font-bold text-teal-800 dark:text-teal-300 tabular-nums">
                            {row.monthly_price}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {excelImportPreview.rows.length > 150 && (
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 text-[11px] font-bold text-slate-500 text-center border-t border-slate-200 dark:border-slate-700">
                    يتم عرض أول 150 مجموعة للمعاينة — سيتم استرداد جميع المجموعات ({excelImportPreview.rows.length}) عند التأكيد.
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="shrink-0 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setExcelImportPreview(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmGroupsExcelImport}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-extrabold text-white bg-teal-700 hover:bg-teal-800 shadow-md active:scale-95 transition"
              >
                <Check className="w-4 h-4" />
                <span>استرداد ({excelImportPreview.rows.length} مجموعة)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Centers Excel Import Preview */}
      {centersImportPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-3xl my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-teal-50 dark:bg-teal-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    مراجعة واسترداد بيانات السناتر (Excel)
                  </h3>
                  <span className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold block truncate max-w-xs sm:max-w-md">
                    الملف: {centersImportPreview.fileName} · إجمالي المستخرج: {centersImportPreview.rows.length} سنتر
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCentersImportPreview(null)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  عند وجود سنتر بنفس الاسم مسجل مسبقاً:
                </label>
                <ModernSelect
                  title="عند وجود سنتر مسجل مسبقاً"
                  value={centersDuplicateMode}
                  onChange={(val) =>
                    setCentersDuplicateMode(val as 'skip_existing' | 'update_existing')
                  }
                  triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                  options={[
                    {
                      value: 'update_existing',
                      label: 'تحديث بيانات السنتر المسجل مسبقاً (موصى به)',
                    },
                    {
                      value: 'skip_existing',
                      label: 'تخطي أي سنتر مسجل مسبقاً',
                    },
                  ]}
                />
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-extrabold sticky top-0 z-10">
                      <tr>
                        <th className="p-2.5 text-center w-10">م</th>
                        <th className="p-2.5">اسم السنتر</th>
                        <th className="p-2.5">العنوان / الموقع</th>
                        <th className="p-2.5">المعلم المسؤول</th>
                        <th className="p-2.5">رقم الهاتف</th>
                        <th className="p-2.5">المساعد / المشرف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {centersImportPreview.rows.slice(0, 150).map((row, i) => (
                        <tr
                          key={`${row.rowNumber}-${i}`}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <td className="p-2 text-center text-slate-400 font-mono">{i + 1}</td>
                          <td className="p-2 font-bold text-slate-900 dark:text-white">{row.name}</td>
                          <td className="p-2 text-slate-600 dark:text-slate-300">{row.location || '—'}</td>
                          <td className="p-2 text-slate-600 dark:text-slate-300">{row.teacher_name || '—'}</td>
                          <td className="p-2 font-mono" dir="ltr">{row.teacher_phone || '—'}</td>
                          <td className="p-2 text-slate-600 dark:text-slate-300">{row.assistant_name || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="shrink-0 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCentersImportPreview(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmCentersExcelImport}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-extrabold text-white bg-teal-700 hover:bg-teal-800 shadow-md active:scale-95 transition"
              >
                <Check className="w-4 h-4" />
                <span>استرداد ({centersImportPreview.rows.length} سنتر)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Subjects Excel Import Preview */}
      {subjectsImportPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
          <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
            <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-teal-50 dark:bg-teal-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    مراجعة واسترداد بيانات المواد (Excel)
                  </h3>
                  <span className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold block truncate max-w-xs sm:max-w-md">
                    الملف: {subjectsImportPreview.fileName} · إجمالي المستخرج: {subjectsImportPreview.rows.length} مادة
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubjectsImportPreview(null)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  عند وجود مادة بنفس الاسم مسجلة مسبقاً:
                </label>
                <ModernSelect
                  title="عند وجود مادة مسجلة مسبقاً"
                  value={subjectsDuplicateMode}
                  onChange={(val) =>
                    setSubjectsDuplicateMode(val as 'skip_existing' | 'update_existing')
                  }
                  triggerClassName="border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                  options={[
                    {
                      value: 'update_existing',
                      label: 'تحديث بيانات المادة المسجلة مسبقاً (موصى به)',
                    },
                    {
                      value: 'skip_existing',
                      label: 'تخطي أي مادة مسجلة مسبقاً',
                    },
                  ]}
                />
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-extrabold sticky top-0 z-10">
                      <tr>
                        <th className="p-2.5 text-center w-10">م</th>
                        <th className="p-2.5">اسم المادة</th>
                        <th className="p-2.5">المرحلة التعليمية</th>
                        <th className="p-2.5">ملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {subjectsImportPreview.rows.slice(0, 150).map((row, i) => (
                        <tr
                          key={`${row.rowNumber}-${i}`}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <td className="p-2 text-center text-slate-400 font-mono">{i + 1}</td>
                          <td className="p-2 font-bold text-slate-900 dark:text-white">{row.name}</td>
                          <td className="p-2 text-slate-600 dark:text-slate-300">{row.stage || 'عامة'}</td>
                          <td className="p-2 text-slate-600 dark:text-slate-300">{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="shrink-0 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSubjectsImportPreview(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmSubjectsExcelImport}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-extrabold text-white bg-teal-700 hover:bg-teal-800 shadow-md active:scale-95 transition"
              >
                <Check className="w-4 h-4" />
                <span>استرداد ({subjectsImportPreview.rows.length} مادة)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Live Import Timer Panel */}
      {importTimerModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-teal-200 dark:border-teal-800 text-center space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="w-16 h-16 rounded-2xl bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 mx-auto flex items-center justify-center">
              <Clock className="w-8 h-8 animate-spin" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {importTimerModal.entityLabel === 'سنتر'
                  ? 'جاري استرداد بيانات السناتر'
                  : importTimerModal.entityLabel === 'مادة'
                  ? 'جاري استرداد بيانات المواد'
                  : 'جاري استرداد بيانات المجموعات'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                جاري حفظ ({importTimerModal.totalRows}) {importTimerModal.entityLabel || 'مجموعة'} في قاعدة البيانات...
              </p>
            </div>

            <div className="py-3 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                عداد وقت الاسترداد
              </div>
              <div className="text-3xl font-black font-mono tabular-nums text-teal-700 dark:text-teal-400" dir="ltr">
                {(() => {
                  const totalSec = Math.floor(importTimerModal.elapsedMs / 1000);
                  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
                  const secs = String(totalSec % 60).padStart(2, '0');
                  const tenths = Math.floor((importTimerModal.elapsedMs % 1000) / 100);
                  return `${mins}:${secs}.${tenths}`;
                })()}
              </div>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full w-2/3 bg-teal-600 rounded-full animate-pulse" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
