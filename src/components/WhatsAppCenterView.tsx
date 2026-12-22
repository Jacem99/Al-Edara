import React, { useState, useEffect, useMemo } from 'react';
import {
  MessageSquare,
  Send,
  Users,
  CheckCircle2,
  Clock,
  Settings,
  Search,
  ExternalLink,
  ChevronLeft,
  Calendar,
  Building2,
  FolderKanban,
  Check,
  X,
  History,
  Trash2,
  Link2,
  Copy,
  Plus,
  Share2,
  RotateCcw,
  Sparkles,
  Save,
  UserCheck,
  Edit3,
} from 'lucide-react';
import {
  Student,
  EducationalCenter,
  EducationalGroup,
  TeacherSettings,
  WhatsAppLog,
  WhatsAppGroupLink,
  StaffMember,
  CustomMessageTemplate,
} from '../types';
import {
  getStudents,
  getCenters,
  getGroups,
  getStaffMembers,
  updateTeacherSettings,
  prepareWhatsAppMessage,
  logWhatsAppMessage,
  getWhatsAppLogs,
  clearWhatsAppLogs,
  getWhatsAppGroupLinks,
  createWhatsAppGroupLink,
  deleteWhatsAppGroupLink,
  getCustomMessageTemplates,
  createCustomMessageTemplate,
  updateCustomMessageTemplate,
  deleteCustomMessageTemplate,
  getAttendanceForGroupDate,
  getAttendanceRecordsByDate,
  formatEnglishTime,
  sanitizeToEnglishTime,
  getLocalTodayIso,
  toEnglishDigits,
} from '../services/dataService';
import { showAppAlert, showAppConfirm } from '../services/appDialogService';
import {
  openWhatsAppDeepLinkSafe,
  openWhatsAppGroupSafe,
  openWhatsAppShareTextSafe,
} from '../services/nativeExternalLauncher';
import { sound } from '../services/soundService';
import { ModernSelect } from './common/ModernSelect';
import {
  SenderDepartmentInfo,
  applySenderDepartmentSignature,
  formatDepartmentLabel,
  getActiveSessionSender,
  getEffectiveSenderDepartment,
} from '../services/senderDepartmentService';
import { WhatsAppBulkDispatcherModal, DispatchQueueItem } from './common/WhatsAppBulkDispatcherModal';
import {
  DEFAULT_MESSAGE_TEMPLATES,
  MESSAGE_TEMPLATE_DEFINITIONS,
  MessageTemplateKey,
  getTemplateOrDefault,
  normalizeAttendanceTemplate,
} from '../constants/messageTemplates';
import { canShowWordRecitation } from '../constants/subjects';
import {
  formatAttendanceDetailsForWhatsApp,
  formatAttendanceNotesLinesForWhatsApp,
  getHomeworkLabel,
} from '../constants/attendanceNotes';

const CUSTOM_TEMPLATE_VARIABLES = [
  { code: '{STUDENT_NAME}', label: 'اسم الطالب' },
  { code: '{STUDENT_CODE}', label: 'كود الطالب' },
  { code: '{GROUP_NAME}', label: 'المجموعة' },
  { code: '{CENTER_NAME}', label: 'السنتر' },
  { code: '{SUBJECT_NAME}', label: 'المادة' },
  { code: '{GRADE}', label: 'الصف' },
  { code: '{DATE}', label: 'التاريخ' },
  { code: '{TEACHER_NAME}', label: 'اسم المدرس' },
  { code: '{TEACHER_PHONE}', label: 'هاتف المدرس' },
  { code: '{DEPARTMENT_NAME}', label: 'القسم المرسل' },
  { code: '{DEPARTMENT_MANAGER}', label: 'اسم مسئول القسم' },
];

type WhatsAppSubTab = 'attendance_absence' | 'bulk_broadcast' | 'group_links' | 'templates' | 'history';

interface WhatsAppCenterViewProps {
  teacher: TeacherSettings;
  onSettingsUpdated: () => void;
  initialSubTab?: WhatsAppSubTab;
}

const buildTemplatesMap = (teacher: TeacherSettings): Record<MessageTemplateKey, string> => ({
  whatsapp_attendance_template: getTemplateOrDefault(teacher, 'whatsapp_attendance_template'),
  whatsapp_absence_template: getTemplateOrDefault(teacher, 'whatsapp_absence_template'),
  whatsapp_excellence_template: getTemplateOrDefault(teacher, 'whatsapp_excellence_template'),
  whatsapp_missing_tools_template: getTemplateOrDefault(teacher, 'whatsapp_missing_tools_template'),
  whatsapp_complaint_template: getTemplateOrDefault(teacher, 'whatsapp_complaint_template'),
  whatsapp_compensation_template: getTemplateOrDefault(teacher, 'whatsapp_compensation_template'),
  whatsapp_exam_uncompleted_template: getTemplateOrDefault(teacher, 'whatsapp_exam_uncompleted_template'),
  whatsapp_exam_grade_template: getTemplateOrDefault(teacher, 'whatsapp_exam_grade_template'),
  whatsapp_high_score_template: getTemplateOrDefault(teacher, 'whatsapp_high_score_template'),
  whatsapp_exam_codes_file_template: getTemplateOrDefault(teacher, 'whatsapp_exam_codes_file_template'),
  whatsapp_payment_template: getTemplateOrDefault(teacher, 'whatsapp_payment_template'),
  whatsapp_unpaid_months_template: getTemplateOrDefault(teacher, 'whatsapp_unpaid_months_template'),
  whatsapp_report_template: getTemplateOrDefault(teacher, 'whatsapp_report_template'),
  whatsapp_general_template: getTemplateOrDefault(teacher, 'whatsapp_general_template'),
  whatsapp_group_template: getTemplateOrDefault(teacher, 'whatsapp_group_template'),
  whatsapp_qr_template: getTemplateOrDefault(teacher, 'whatsapp_qr_template'),
  whatsapp_student_chat_template: getTemplateOrDefault(teacher, 'whatsapp_student_chat_template'),
  whatsapp_center_quick_template: getTemplateOrDefault(teacher, 'whatsapp_center_quick_template'),
  whatsapp_center_direct_template: getTemplateOrDefault(teacher, 'whatsapp_center_direct_template'),
  whatsapp_staff_chat_template: getTemplateOrDefault(teacher, 'whatsapp_staff_chat_template'),
});

export const WhatsAppCenterView: React.FC<WhatsAppCenterViewProps> = ({
  teacher,
  onSettingsUpdated,
  initialSubTab,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<WhatsAppSubTab>(
    initialSubTab || 'attendance_absence'
  );
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [groups, setGroups] = useState<EducationalGroup[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [logs, setLogs] = useState<WhatsAppLog[]>([]);
  const [savedGroupLinks, setSavedGroupLinks] = useState<WhatsAppGroupLink[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [selectedSenderKey, setSelectedSenderKey] = useState<string>('auto_current');

  // Attendance/Absence group sending
  const [selectedGroupId, setSelectedGroupId] = useState<number | ''>('');
  const [targetDate, setTargetDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [targetType, setTargetType] = useState<'present' | 'absent'>('absent');
  const [preparedQueue, setPreparedQueue] = useState<{
    student: Student;
    phone: string;
    message: string;
    status: 'pending' | 'opened' | 'confirmed';
  }[]>([]);

  // Bulk Announcements
  const [broadcastTarget, setBroadcastTarget] = useState<'all' | 'center' | 'group'>('group');
  const [broadcastCenterId, setBroadcastCenterId] = useState<number | ''>('');
  const [broadcastGroupId, setBroadcastGroupId] = useState<number | ''>('');
  const [customBroadcastText, setCustomBroadcastText] = useState('');
  const [bulkQueue, setBulkQueue] = useState<{
    student: Student;
    phone: string;
    message: string;
    status: 'pending' | 'opened' | 'confirmed';
  }[]>([]);

  // Group Link Dispatch state
  const [groupLinkName, setGroupLinkName] = useState('');
  const [groupLinkUrl, setGroupLinkUrl] = useState('');
  const [groupLinkNotes, setGroupLinkNotes] = useState('');
  const [groupMessageContent, setGroupMessageContent] = useState('');
  const [groupDispatchNotice, setGroupDispatchNotice] = useState<string | null>(null);
  const [groupDispatchError, setGroupDispatchError] = useState<string | null>(null);

  // Bulk Dispatch Modals with Configurable Delay Timer
  const [isPreparedBulkModalOpen, setIsPreparedBulkModalOpen] = useState(false);
  const [preparedAllGroupsItems, setPreparedAllGroupsItems] = useState<DispatchQueueItem[]>([]);
  const [isBulkBroadcastModalOpen, setIsBulkBroadcastModalOpen] = useState(false);

  const [templatesMap, setTemplatesMap] = useState<Record<MessageTemplateKey, string>>(() =>
    buildTemplatesMap(teacher)
  );
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState<
    'all' | 'custom' | 'attendance' | 'exams_payments' | 'broadcasts' | 'quick_actions'
  >('all');
  const attTemplate = templatesMap.whatsapp_attendance_template;
  const absTemplate = templatesMap.whatsapp_absence_template;
  const genTemplate = templatesMap.whatsapp_general_template;
  const groupTemplate = templatesMap.whatsapp_group_template;
  const setGroupTemplate = (val: string) =>
    setTemplatesMap((prev) => ({ ...prev, whatsapp_group_template: val }));
  const updateTemplateField = (key: MessageTemplateKey, val: string) =>
    setTemplatesMap((prev) => ({ ...prev, [key]: val }));
  const [savingTemplates, setSavingTemplates] = useState(false);
  const [saveTemplateNotice, setSaveTemplateNotice] = useState(false);
  const [editingBuiltInTemplateKeys, setEditingBuiltInTemplateKeys] = useState<
    Record<string, boolean>
  >({});
  const [editingCustomTemplateIds, setEditingCustomTemplateIds] = useState<
    Record<number, boolean>
  >({});
  const [isEditingGroupInlineTemplate, setIsEditingGroupInlineTemplate] = useState(false);

  // Custom User Templates State
  const [customTemplates, setCustomTemplates] = useState<CustomMessageTemplate[]>([]);
  const [customDrafts, setCustomDrafts] = useState<Record<number, { title: string; content: string }>>({});
  const [isCreatingCustomTemplate, setIsCreatingCustomTemplate] = useState(false);
  const [newTemplateTitle, setNewTemplateTitle] = useState('');
  const [newTemplateContent, setNewTemplateContent] = useState('');
  const newTemplateTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const [savingCustomTemplate, setSavingCustomTemplate] = useState(false);
  const [customTemplateNotice, setCustomTemplateNotice] = useState<{
    text: string;
    type: 'success' | 'error';
  } | null>(null);
  const [confirmDeleteCustomId, setConfirmDeleteCustomId] = useState<number | null>(null);

  // "Use Template" inline search & multi-student send state
  const [activeUseTemplateId, setActiveUseTemplateId] = useState<number | null>(null);
  const [templateStudentSearch, setTemplateStudentSearch] = useState('');
  const [selectedTemplateStudentIds, setSelectedTemplateStudentIds] = useState<number[]>([]);
  const [isCustomTemplateDispatchModalOpen, setIsCustomTemplateDispatchModalOpen] = useState(false);
  const [customTemplateDispatchTitle, setCustomTemplateDispatchTitle] = useState('');
  const [customTemplateDispatchItems, setCustomTemplateDispatchItems] = useState<DispatchQueueItem[]>([]);

  const activeSession = getActiveSessionSender();
  const isStaffSessionLocked = Boolean(activeSession && !activeSession.isAdmin);

  const resolveSenderFromKey = (key: string, members: StaffMember[]): SenderDepartmentInfo | null => {
    const active = getEffectiveSenderDepartment();
    if (isStaffSessionLocked && activeSession) {
      return activeSession;
    }
    if (key === 'admin_default') {
      return {
        isAdmin: true,
        departmentName: 'الإدارة الرئيسية',
        memberName: teacher.teacher_name,
        phone: teacher.phone,
      };
    }
    if (key.startsWith('staff_')) {
      const idNum = Number(key.replace('staff_', ''));
      const matched = members.find((m) => m.id === idNum);
      if (matched) {
        return {
          isAdmin: false,
          departmentName: matched.department,
          memberName: matched.member_name,
          phone: matched.phone,
        };
      }
    }
    return active;
  };

  const selectedSenderObj = useMemo<SenderDepartmentInfo | null>(
    () => resolveSenderFromKey(selectedSenderKey, staffList),
    [selectedSenderKey, staffList, isStaffSessionLocked, teacher.teacher_name, teacher.phone]
  );

  const handleChangeCenterSender = (newKey: string) => {
    setSelectedSenderKey(newKey);
    const nextSender = resolveSenderFromKey(newKey, staffList);
    if (preparedQueue.length > 0) {
      setPreparedQueue((prev) =>
        prev.map((q) => ({
          ...q,
          message: applySenderDepartmentSignature(q.message, nextSender),
        }))
      );
    }
    if (bulkQueue.length > 0) {
      setBulkQueue((prev) =>
        prev.map((q) => ({
          ...q,
          message: applySenderDepartmentSignature(q.message, nextSender),
        }))
      );
    }
  };

  const loadData = async () => {
    const [cList, gList, sList, lList, glList, stfList, ctList] = await Promise.all([
      getCenters(),
      getGroups(),
      getStudents(),
      getWhatsAppLogs(),
      getWhatsAppGroupLinks(),
      getStaffMembers(),
      getCustomMessageTemplates(),
    ]);
    setCenters(cList);
    setGroups(gList);
    setStudents(sList);
    setLogs(lList);
    setSavedGroupLinks(glList);
    setStaffList(stfList);
    setCustomTemplates(ctList);
    setCustomDrafts((prev) => {
      const next: Record<number, { title: string; content: string }> = {};
      ctList.forEach((tpl) => {
        next[tpl.id] = prev[tpl.id] || { title: tpl.title, content: tpl.content };
      });
      return next;
    });

    const currentActive = getEffectiveSenderDepartment();
    if (currentActive && !currentActive.isAdmin) {
      const matched = stfList.find((m) => m.department === currentActive.departmentName);
      setSelectedSenderKey(matched ? `staff_${matched.id}` : 'auto_current');
    } else if (stfList.length > 0 && selectedSenderKey === 'auto_current') {
      setSelectedSenderKey(`staff_${stfList[0].id}`);
    }

    if (gList.length > 0 && !selectedGroupId) {
      setSelectedGroupId(gList[0].id);
      setBroadcastGroupId(gList[0].id);
    }
    if (cList.length === 1) {
      setBroadcastCenterId(cList[0].id);
    } else if (cList.length > 0 && !broadcastCenterId) {
      setBroadcastCenterId(cList[0].id);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    setTemplatesMap(buildTemplatesMap(teacher));
  }, [teacher]);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  useEffect(() => {
    if (activeUseTemplateId !== null) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [activeUseTemplateId]);

  // Prepare Attendance or Absence Messages for selected group & date
  const handlePrepareGroupMessages = async () => {
    if (!selectedGroupId) return;
    const res = await getAttendanceForGroupDate(Number(selectedGroupId), targetDate);
    const grp = groups.find((g) => g.id === Number(selectedGroupId));
    const cnt = centers.find((c) => c.id === grp?.center_id);

    const matches = res.students.filter((item) => {
      if (targetType === 'present') return item.record?.status === 'present';
      return item.record?.status === 'absent';
    });

    if (matches.length === 0) {
      void showAppAlert(`لا يوجد طلاب مسجلين كـ [${targetType === 'present' ? 'حاضر' : 'غائب'}] في هذا التاريخ.`);
      setPreparedQueue([]);
      return;
    }

    const withPhone = matches.filter((m) => m.student.parent_whatsapp && m.student.parent_whatsapp.trim() !== '');
    if (withPhone.length === 0) {
      void showAppAlert('لا يوجد لدى هؤلاء الطلاب أرقام واتساب مسجلة لأولياء الأمور.');
      setPreparedQueue([]);
      return;
    }

    const template = targetType === 'present' ? normalizeAttendanceTemplate(attTemplate) : absTemplate;

    const queue = withPhone.map((item) => {
      const st = item.student;
      const rec = item.record;
      const tName = cnt?.teacher_name || teacher.teacher_name;
      const tPhone = cnt?.teacher_phone || teacher.phone;
      const studentSubject = grp?.subject || st.group_subject || st.subject || teacher.subject_name;
      const hwLabel = getHomeworkLabel(rec?.homework_status);
      const includeRecitation = canShowWordRecitation(grp?.subject, st.group_subject);
      const attendanceDetails = formatAttendanceDetailsForWhatsApp({
        homeworkLabel: hwLabel,
        notes: rec?.teacher_notes,
        includeRecitation,
      });
      const msg = prepareWhatsAppMessage(
        template,
        {
          STUDENT_NAME: st.full_name,
          GROUP_NAME: grp?.name || '',
          CENTER_NAME: cnt?.name || '',
          SUBJECT_NAME: studentSubject,
          DATE: targetDate,
          ATTENDANCE_TIME: rec?.attendance_time
            ? sanitizeToEnglishTime(rec.attendance_time)
            : formatEnglishTime(new Date()),
          ATTENDANCE_DETAILS: attendanceDetails,
          HOMEWORK_STATUS: hwLabel,
          TEACHER_NOTES:
            targetType === 'present'
              ? formatAttendanceNotesLinesForWhatsApp(rec?.teacher_notes, { includeRecitation })
              : rec?.teacher_notes || 'لا توجد ملاحظات',
          TEACHER_NAME: tName,
          TEACHER_PHONE: tPhone,
        },
        selectedSenderObj
      );

      return {
        student: st,
        phone: st.parent_whatsapp,
        message: msg,
        status: 'pending' as const,
      };
    });

    setPreparedQueue(queue);
  };

  // Prepare Bulk Broadcast Announcement
  const handlePrepareBulk = () => {
    if (!customBroadcastText.trim()) {
      void showAppAlert('يرجى كتابة نص الرسالة أولاً');
      return;
    }

    let targetStudents: Student[] = [];
    if (broadcastTarget === 'all') {
      targetStudents = students;
    } else if (broadcastTarget === 'center' && broadcastCenterId) {
      targetStudents = students.filter((s) => s.center_id === Number(broadcastCenterId));
    } else if (broadcastTarget === 'group' && broadcastGroupId) {
      targetStudents = students.filter((s) => s.group_id === Number(broadcastGroupId));
    }

    if (targetStudents.length === 0) {
      void showAppAlert('لم يتم العثور على أي طلاب في النطاق المحدد.');
      return;
    }

    const withPhone = targetStudents.filter((s) => s.parent_whatsapp && s.parent_whatsapp.trim() !== '');
    if (withPhone.length === 0) {
      void showAppAlert('الطلاب في هذا النطاق ليس لديهم أرقام واتساب مسجلة لأولياء الأمور.');
      return;
    }

    const queue = withPhone.map((st) => {
      const cnt = centers.find((c) => c.id === st.center_id);
      const tName = cnt?.teacher_name || teacher.teacher_name;
      const tPhone = cnt?.teacher_phone || teacher.phone;
      const msg = prepareWhatsAppMessage(
        genTemplate || teacher.whatsapp_general_template,
        {
          STUDENT_NAME: st.full_name,
          MESSAGE_CONTENT: customBroadcastText,
          TEACHER_NAME: tName,
          TEACHER_PHONE: tPhone,
          SUBJECT_NAME: st.group_subject || st.subject || teacher.subject_name,
        },
        selectedSenderObj
      );

      return {
        student: st,
        phone: st.parent_whatsapp,
        message: msg,
        status: 'pending' as const,
      };
    });

    setBulkQueue(queue);
  };

  // Open single message in WhatsApp
  const handleSendSingleInQueue = async (
    item: { student: Student; phone: string; message: string; status: any },
    index: number,
    isBulk: boolean
  ) => {
    openWhatsAppDeepLinkSafe(item.phone, item.message, '_blank', {
      senderOverride: selectedSenderObj,
      skipDepartmentPicker: Boolean(selectedSenderObj),
    });

    await logWhatsAppMessage({
      recipient_name: item.student.full_name,
      phone_number: item.phone,
      message_type: 'bulk',
      message_content: item.message,
      status: 'opened_in_whatsapp',
    });

    if (isBulk) {
      setBulkQueue((prev) =>
        prev.map((q, i) => (i === index ? { ...q, status: 'opened' } : q))
      );
    } else {
      setPreparedQueue((prev) =>
        prev.map((q, i) => (i === index ? { ...q, status: 'opened' } : q))
      );
    }

    loadData();
  };

  // Mark confirmed sent
  const handleMarkConfirmed = async (
    item: { student: Student; phone: string; message: string; status: any },
    index: number,
    isBulk: boolean
  ) => {
    await logWhatsAppMessage({
      recipient_name: item.student.full_name,
      phone_number: item.phone,
      message_type: 'bulk',
      message_content: item.message,
      status: 'confirmed_sent',
    });

    if (isBulk) {
      setBulkQueue((prev) =>
        prev.map((q, i) => (i === index ? { ...q, status: 'confirmed' } : q))
      );
    } else {
      setPreparedQueue((prev) =>
        prev.map((q, i) => (i === index ? { ...q, status: 'confirmed' } : q))
      );
    }

    loadData();
  };

  // Save all built-in templates
  const handleSaveTemplates = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    try {
      setSavingTemplates(true);
      await updateTeacherSettings(templatesMap);
      setSaveTemplateNotice(true);
      setTimeout(() => setSaveTemplateNotice(false), 3000);
      onSettingsUpdated();
    } catch (e: any) {
      setGroupDispatchError('خطأ في حفظ القوالب: ' + e.message);
    } finally {
      setSavingTemplates(false);
    }
  };

  const showCustomNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setCustomTemplateNotice({ text, type });
    window.setTimeout(() => {
      setCustomTemplateNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleInsertVariableIntoNewTemplate = (variableCode: string) => {
    const textarea = newTemplateTextareaRef.current;
    if (textarea && typeof textarea.selectionStart === 'number') {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd ?? start;
      const updated =
        newTemplateContent.slice(0, start) + variableCode + newTemplateContent.slice(end);
      setNewTemplateContent(updated);
      window.requestAnimationFrame(() => {
        textarea.focus();
        const cursorPos = start + variableCode.length;
        textarea.setSelectionRange(cursorPos, cursorPos);
      });
    } else {
      setNewTemplateContent((prev) => (prev ? `${prev} ${variableCode}` : variableCode));
    }
  };

  const handleCreateCustomTemplate = async () => {
    if (!newTemplateTitle.trim()) {
      showCustomNotice('يرجى إدخال اسم القالب الجديد أولاً.', 'error');
      return;
    }
    if (!newTemplateContent.trim()) {
      showCustomNotice('يرجى كتابة نص الرسالة للقالب الجديد أولاً.', 'error');
      return;
    }

    try {
      setSavingCustomTemplate(true);
      const newId = await createCustomMessageTemplate(newTemplateTitle, newTemplateContent);
      const updatedList = await getCustomMessageTemplates();
      setCustomTemplates(updatedList);
      setCustomDrafts((prev) => ({
        ...prev,
        [newId]: {
          title: newTemplateTitle.trim(),
          content: newTemplateContent.trim(),
        },
      }));
      setNewTemplateTitle('');
      setNewTemplateContent('');
      setIsCreatingCustomTemplate(false);
      if (templateCategoryFilter !== 'all' && templateCategoryFilter !== 'custom') {
        setTemplateCategoryFilter('all');
      }
      sound.playAddSound();
      showCustomNotice(
        'تم إنشاء وحفظ القالب الجديد بنجاح! يمكنك الآن الضغط على زر "استخدم القالب" لإرساله للطلاب.'
      );
    } catch (err: any) {
      showCustomNotice(err?.message || 'حدث خطأ أثناء حفظ القالب الجديد.', 'error');
    } finally {
      setSavingCustomTemplate(false);
    }
  };

  const handleUpdateCustomTemplate = async (id: number) => {
    const draft = customDrafts[id];
    if (!draft) return;
    try {
      setSavingCustomTemplate(true);
      await updateCustomMessageTemplate(id, draft.title, draft.content);
      const updatedList = await getCustomMessageTemplates();
      setCustomTemplates(updatedList);
      setCustomDrafts((prev) => ({
        ...prev,
        [id]: { title: draft.title.trim(), content: draft.content.trim() },
      }));
      sound.playSuccessSound();
      showCustomNotice('تم حفظ تعديلات القالب المخصص بنجاح.');
    } catch (err: any) {
      showCustomNotice(err?.message || 'تعذر حفظ تعديلات القالب.', 'error');
    } finally {
      setSavingCustomTemplate(false);
    }
  };

  const handleDeleteCustomTemplate = async (id: number) => {
    try {
      await deleteCustomMessageTemplate(id);
      if (activeUseTemplateId === id) {
        setActiveUseTemplateId(null);
        setSelectedTemplateStudentIds([]);
      }
      setConfirmDeleteCustomId(null);
      const updatedList = await getCustomMessageTemplates();
      setCustomTemplates(updatedList);
      sound.playDeleteSound();
      showCustomNotice('تم حذف القالب المخصص بنجاح.');
    } catch (err: any) {
      showCustomNotice(err?.message || 'تعذر حذف القالب.', 'error');
    }
  };

  const handleToggleUseCustomTemplate = (templateId: number) => {
    if (activeUseTemplateId === templateId) {
      setActiveUseTemplateId(null);
      return;
    }
    setActiveUseTemplateId(templateId);
    setTemplateStudentSearch('');
    setSelectedTemplateStudentIds([]);
  };

  const activeStudentsList = useMemo(
    () => students.filter((s) => s.is_archived === 0),
    [students]
  );

  const hasActiveTemplateFilter =
    toEnglishDigits(templateStudentSearch).trim().length > 0;

  const filteredTemplateStudents = useMemo(() => {
    const q = toEnglishDigits(templateStudentSearch).trim().toLowerCase();
    if (!q) {
      return [];
    }
    return activeStudentsList
      .filter((st) => {
        const codeStr = String(st.student_code).toLowerCase();
        const nameStr = (st.full_name || '').toLowerCase();
        return nameStr.includes(q) || codeStr.includes(q);
      })
      .sort((a, b) => {
        const aExact = String(a.student_code) === q ? 0 : 1;
        const bExact = String(b.student_code) === q ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        return a.student_code - b.student_code;
      });
  }, [activeStudentsList, templateStudentSearch]);

  const formatCustomTemplateMessageForStudent = (
    templateContent: string,
    st: Student
  ): string => {
    const grp = groups.find((g) => g.id === st.group_id);
    const cnt = centers.find((c) => c.id === (grp?.center_id || st.center_id));
    const tName = cnt?.teacher_name || teacher.teacher_name;
    const tPhone = cnt?.teacher_phone || teacher.phone;
    const studentSubject =
      grp?.subject || st.group_subject || st.subject || teacher.subject_name;

    return prepareWhatsAppMessage(
      templateContent,
      {
        STUDENT_NAME: st.full_name,
        STUDENT_CODE: String(st.student_code),
        GROUP_NAME: grp?.name || st.group_name || '',
        CENTER_NAME: cnt?.name || st.center_name || '',
        SUBJECT_NAME: studentSubject,
        GRADE: st.grade || grp?.grade || '',
        STAGE: st.stage || grp?.stage || '',
        DATE: getLocalTodayIso(),
        TEACHER_NAME: tName,
        TEACHER_PHONE: tPhone,
        DEPARTMENT_MANAGER: selectedSenderObj?.memberName?.trim() || tName,
      },
      selectedSenderObj
    );
  };

  const handleToggleSelectTemplateStudent = (student: Student) => {
    if (!student.parent_whatsapp || !student.parent_whatsapp.trim()) {
      showCustomNotice(
        `الطالب "${student.full_name}" ليس لديه رقم واتساب مسجل لولي الأمر.`,
        'error'
      );
      return;
    }
    setSelectedTemplateStudentIds((prev) =>
      prev.includes(student.id)
        ? prev.filter((id) => id !== student.id)
        : [...prev, student.id]
    );
  };

  const handleSelectAllFilteredTemplateStudents = () => {
    const selectableIds = filteredTemplateStudents
      .filter((s) => s.parent_whatsapp && s.parent_whatsapp.trim() !== '')
      .map((s) => s.id);
    if (selectableIds.length === 0) {
      showCustomNotice('لا يوجد طلاب في نتائج البحث لديهم أرقام واتساب مسجلة.', 'error');
      return;
    }
    setSelectedTemplateStudentIds((prev) => Array.from(new Set([...prev, ...selectableIds])));
  };

  const handleSendCustomTemplateToSelected = async (template: CustomMessageTemplate) => {
    const draft = customDrafts[template.id] || {
      title: template.title,
      content: template.content,
    };

    const chosenStudents = selectedTemplateStudentIds
      .map((id) => activeStudentsList.find((s) => s.id === id))
      .filter((s): s is Student => Boolean(s && s.parent_whatsapp && s.parent_whatsapp.trim() !== ''));

    if (chosenStudents.length === 0) {
      showCustomNotice('يرجى اختيار طالب واحد على الأقل لديه رقم واتساب للإرسال.', 'error');
      return;
    }

    const queueItems: DispatchQueueItem[] = chosenStudents.map((st) => {
      const grp = groups.find((g) => g.id === st.group_id);
      return {
        id: st.id,
        recipientName: st.full_name,
        studentCode: st.student_code,
        phone: st.parent_whatsapp,
        message: formatCustomTemplateMessageForStudent(draft.content, st),
        status: 'pending' as const,
        groupId: st.group_id,
        groupName: grp?.name || st.group_name || 'بدون مجموعة',
      };
    });

    if (queueItems.length === 1) {
      const item = queueItems[0];
      openWhatsAppDeepLinkSafe(item.phone, item.message, '_blank', {
        senderOverride: selectedSenderObj,
        skipDepartmentPicker: Boolean(selectedSenderObj),
      });
      await logWhatsAppMessage({
        recipient_name: item.recipientName,
        phone_number: item.phone,
        message_type: 'bulk',
        message_content: item.message,
        status: 'opened_in_whatsapp',
      });
      setActiveUseTemplateId(null);
      showCustomNotice(`تم فتح الواتساب لإرسال رسالة القالب إلى "${item.recipientName}".`);
      await loadData();
      return;
    }

    setActiveUseTemplateId(null);
    setCustomTemplateDispatchTitle(`إرسال قالب: ${draft.title || template.title}`);
    setCustomTemplateDispatchItems(queueItems);
    setIsCustomTemplateDispatchModalOpen(true);
  };

  const formattedGroupPreview = prepareWhatsAppMessage(
    groupTemplate,
    {
      GROUP_NAME: groupLinkName.trim() || 'جروب المجموعة',
      GROUP_LINK: groupLinkUrl.trim(),
      MESSAGE_CONTENT: groupMessageContent.trim() || '(اكتب نص الرسالة المراد إرسالها للجروب هنا)',
      TEACHER_NAME: teacher.teacher_name,
      TEACHER_PHONE: teacher.phone,
      SUBJECT_NAME: teacher.subject_name,
      DATE: targetDate,
    },
    selectedSenderObj
  );

  const handleSaveGroupLink = async () => {
    setGroupDispatchError(null);
    setGroupDispatchNotice(null);
    const cleanUrl = normalizeGroupUrl(groupLinkUrl);
    const cleanName = groupLinkName.trim();
    if (!cleanName) {
      setGroupDispatchError('يرجى كتابة اسم الجروب لحفظه في القائمة.');
      return;
    }
    if (!cleanUrl || (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://'))) {
      setGroupDispatchError('يرجى إدخال رابط جروب واتساب صحيح يبدأ بـ https://');
      return;
    }

    await createWhatsAppGroupLink({
      group_name: cleanName,
      group_link: cleanUrl,
      notes: groupLinkNotes.trim(),
    });
    setGroupLinkUrl(cleanUrl);
    sound.playEvent('settings_save');
    setGroupDispatchNotice(`تم حفظ رابط جروب "${cleanName}" بنجاح في قائمة الجروبات.`);
    setTimeout(() => setGroupDispatchNotice(null), 3500);
    await loadData();
  };

  const handleDeleteGroupLink = async (item: WhatsAppGroupLink) => {
    await deleteWhatsAppGroupLink(item.id);
    sound.playEvent('delete_alert');
    setGroupDispatchNotice(`تم حذف رابط جروب "${item.group_name}".`);
    setTimeout(() => setGroupDispatchNotice(null), 3000);
    await loadData();
  };

  const handleSaveGroupTemplateInline = async () => {
    setGroupDispatchError(null);
    try {
      setSavingTemplates(true);
      await updateTeacherSettings({
        whatsapp_group_template: groupTemplate,
      });
      onSettingsUpdated();
      setGroupDispatchNotice('تم حفظ قالب رسالة الجروبات بنجاح في قاعدة البيانات.');
      setTimeout(() => setGroupDispatchNotice(null), 3500);
    } catch (err: any) {
      setGroupDispatchError('خطأ أثناء حفظ قالب الجروب: ' + err.message);
    } finally {
      setSavingTemplates(false);
    }
  };

  const copyMessageToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  };

  const normalizeGroupUrl = (rawUrl: string): string => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    if (trimmed.startsWith('chat.whatsapp.com') || trimmed.startsWith('wa.me')) {
      return `https://${trimmed}`;
    }
    return trimmed;
  };

  const handleSendToGroupLink = async (overrideName?: string, overrideUrl?: string) => {
    setGroupDispatchError(null);
    setGroupDispatchNotice(null);

    const cleanUrl = normalizeGroupUrl(overrideUrl ?? groupLinkUrl);
    const targetName = (overrideName ?? groupLinkName).trim() || 'جروب واتساب';

    if (!cleanUrl || (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://'))) {
      setGroupDispatchError('يرجى إدخال رابط جروب واتساب صحيح (مثال: https://chat.whatsapp.com/...)');
      return;
    }
    if (!groupMessageContent.trim()) {
      setGroupDispatchError('يرجى كتابة نص الرسالة المراد إرسالها للجروب أولاً.');
      return;
    }

    const messageToSend = prepareWhatsAppMessage(
      groupTemplate,
      {
        GROUP_NAME: targetName,
        GROUP_LINK: cleanUrl,
        MESSAGE_CONTENT: groupMessageContent.trim(),
        TEACHER_NAME: teacher.teacher_name,
        TEACHER_PHONE: teacher.phone,
        SUBJECT_NAME: teacher.subject_name,
        DATE: targetDate,
      },
      selectedSenderObj
    );

    const copied = await copyMessageToClipboard(messageToSend);

    // Open group link via safe native Android intent or web tab fallback
    const opened = await openWhatsAppGroupSafe(cleanUrl, messageToSend);

    await logWhatsAppMessage({
      recipient_name: targetName,
      phone_number: cleanUrl,
      message_type: 'group_link',
      message_content: messageToSend,
      status: 'opened_in_whatsapp',
    });

    if (opened) {
      setGroupDispatchNotice(
        copied
          ? 'تم فتح الجروب تلقائياً ونسخ الرسالة جاهزة — قم باللصق (Ctrl+V / لصق) داخل الجروب واضغط إرسال (Enter).'
          : 'تم فتح رابط الجروب تلقائياً في واتساب.'
      );
    }
    await loadData();
  };

  const handleShareViaWhatsAppPicker = async () => {
    setGroupDispatchError(null);
    if (!groupMessageContent.trim()) {
      setGroupDispatchError('يرجى كتابة نص الرسالة أولاً.');
      return;
    }

    const opened = await openWhatsAppShareTextSafe(formattedGroupPreview);

    await logWhatsAppMessage({
      recipient_name: groupLinkName.trim() || 'مشاركة إلى جروب واتساب',
      phone_number: groupLinkUrl.trim() || 'اختيار مباشر من واتساب',
      message_type: 'group_link',
      message_content: formattedGroupPreview,
      status: 'opened_in_whatsapp',
    });

    if (opened) {
      setGroupDispatchNotice('تم فتح واتساب مع الرسالة جاهزة — اختر الجروب واضغط إرسال.');
    }
    await loadData();
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Header & Sub-Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-emerald-600" />
            <span>مركز رسائل وتنبيهات الواتساب</span>
          </h1>
          {staffList.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {isStaffSessionLocked && activeSession ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 px-3 py-1 rounded-xl">
                  <Users className="w-3.5 h-3.5" />
                  <span>
                    القسم المرسل النشط: {formatDepartmentLabel(activeSession.departmentName)}
                    {activeSession.memberName?.trim() ? ` - ${activeSession.memberName.trim()}` : ''}
                  </span>
                </span>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-teal-600" />
                    <span>القسم المرسل للرسائل:</span>
                  </label>
                  <ModernSelect
                    title="القسم المرسل للرسائل"
                    value={selectedSenderKey}
                    onChange={(val) => handleChangeCenterSender(val)}
                    triggerClassName="border-teal-300 dark:border-teal-700 bg-teal-50/70 dark:bg-slate-800 py-1 font-extrabold text-teal-900 dark:text-teal-200"
                    options={[
                      ...staffList.map((member) => ({
                        value: `staff_${member.id}`,
                        label: `${formatDepartmentLabel(member.department)} (${member.member_name})`,
                      })),
                      { value: 'admin_default', label: 'الإدارة الرئيسية (المستر)' },
                    ]}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sub-tab navigation */}
        <div className="flex flex-wrap p-1 bg-slate-100 dark:bg-slate-800 rounded-xl gap-1">
          {[
            { id: 'attendance_absence', label: 'إشعارات الحصص' },
            { id: 'bulk_broadcast', label: 'إعلانات جماعية' },
            { id: 'group_links', label: 'إرسال للجروبات (روابط)' },
            { id: 'templates', label: 'قوالب الرسائل' },
            { id: 'history', label: 'سجل الإرسال' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id as any)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition whitespace-nowrap ${
                activeSubTab === tab.id
                  ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-TAB 1: ATTENDANCE & ABSENCE BATCH SEND */}
      {activeSubTab === 'attendance_absence' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              إعداد إشعارات الحضور أو الغياب للمجموعة
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  المجموعة المستهدفة:
                </label>
                <ModernSelect
                  title="المجموعة المستهدفة"
                  value={String(selectedGroupId)}
                  onChange={(val) => setSelectedGroupId(Number(val))}
                  triggerClassName="bg-white dark:bg-slate-800"
                  options={groups.map((g) => ({
                    value: String(g.id),
                    label: g.name,
                    sublabel: g.center_name || undefined,
                  }))}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  تاريخ الحصة:
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  نوع الإشعار:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTargetType('absent')}
                    className={`py-2 rounded-xl text-xs font-bold border transition ${
                      targetType === 'absent'
                        ? 'bg-red-50 text-red-800 border-red-500 shadow-sm'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    إشعار غياب
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetType('present')}
                    className={`py-2 rounded-xl text-xs font-bold border transition ${
                      targetType === 'present'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-500 shadow-sm'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    إشعار حضور
                  </button>
                </div>
              </div>
            </div>

            <button
              onClick={handlePrepareGroupMessages}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm transition active:scale-95"
            >
              تجهيز الرسائل ومراجعة المستلمين ({targetType === 'absent' ? 'الطلاب الغائبين' : 'الطلاب الحاضرين'})
            </button>
          </div>

          {/* Prepared Queue */}
          {preparedQueue.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 gap-3">
                <div>
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    قائمة أولياء الأمور الجاهزة للإرسال ({preparedQueue.length} رسالة)
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    يمكنك إرسال كل رسالة منفرداً، أو الضغط على الزر لبدء الإرسال التلقائي مع فاصل زمني لتفادي الحظر
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const allDateRecords = await getAttendanceRecordsByDate(targetDate);
                    const recMap = new Map<number, any>();
                    allDateRecords.forEach((r) => {
                      const ex = recMap.get(r.student_id);
                      if (!ex || r.group_id === Number(selectedGroupId)) {
                        recMap.set(r.student_id, r);
                      }
                    });

                    const tpl = targetType === 'present' ? attTemplate : absTemplate;
                    const preparedById = new Map<number, DispatchQueueItem>();
                    preparedQueue.forEach((item, idx) => {
                      const grp = groups.find((g) => g.id === item.student.group_id);
                      preparedById.set(item.student.id, {
                        id: item.student.id || idx,
                        recipientName: item.student.full_name,
                        studentCode: item.student.student_code,
                        phone: item.phone,
                        message: item.message,
                        status: item.status,
                        groupId: item.student.group_id,
                        groupName: grp?.name || item.student.group_name || 'بدون مجموعة',
                        todayStatusLabel: targetType === 'present' ? 'حاضر اليوم' : 'غائب اليوم',
                      });
                    });

                    const allItems: DispatchQueueItem[] = students
                      .filter((st) => !st.is_archived && st.parent_whatsapp && st.parent_whatsapp.trim() !== '')
                      .map((st) => {
                        const existingPrepared = preparedById.get(st.id);
                        if (existingPrepared) {
                          return { item: existingPrepared, priority: 0, code: st.student_code };
                        }
                        const rec = recMap.get(st.id);
                        const grp = groups.find((g) => g.id === st.group_id);
                        const cnt = centers.find((c) => c.id === (grp?.center_id || st.center_id));
                        const tName = cnt?.teacher_name || teacher.teacher_name;
                        const tPhone = cnt?.teacher_phone || teacher.phone;
                        const studentSubject = grp?.subject || st.group_subject || st.subject || teacher.subject_name;
                        const hwLabel = getHomeworkLabel(rec?.homework_status);
                        const includeRecitation = canShowWordRecitation(grp?.subject, st.group_subject);
                        const attendanceDetails = formatAttendanceDetailsForWhatsApp({
                          homeworkLabel: hwLabel,
                          notes: rec?.teacher_notes,
                          includeRecitation,
                        });
                        const normalizedTpl =
                          tpl === attTemplate ? normalizeAttendanceTemplate(tpl) : tpl;
                        const msg = prepareWhatsAppMessage(
                          normalizedTpl,
                          {
                            STUDENT_NAME: st.full_name,
                            GROUP_NAME: grp?.name || st.group_name || '',
                            CENTER_NAME: cnt?.name || st.center_name || '',
                            SUBJECT_NAME: studentSubject,
                            DATE: targetDate,
                            ATTENDANCE_TIME: rec?.attendance_time
                              ? sanitizeToEnglishTime(rec.attendance_time)
                              : formatEnglishTime(new Date()),
                            ATTENDANCE_DETAILS: attendanceDetails,
                            HOMEWORK_STATUS: hwLabel,
                            TEACHER_NOTES:
                              tpl === attTemplate
                                ? formatAttendanceNotesLinesForWhatsApp(rec?.teacher_notes, {
                                    includeRecitation,
                                  })
                                : rec?.teacher_notes || 'لا توجد ملاحظات',
                            TEACHER_NAME: tName,
                            TEACHER_PHONE: tPhone,
                          },
                          selectedSenderObj
                        );
                        const todayStatusLabel =
                          rec?.status === 'present'
                            ? 'حاضر اليوم'
                            : rec?.status === 'absent'
                            ? 'غائب اليوم'
                            : 'لم يُسجل بعد';
                        return {
                          item: {
                            id: st.id,
                            recipientName: st.full_name,
                            studentCode: st.student_code,
                            phone: st.parent_whatsapp,
                            message: msg,
                            status: 'pending' as const,
                            groupId: st.group_id,
                            groupName: grp?.name || st.group_name || 'بدون مجموعة',
                            todayStatusLabel,
                          },
                          priority: rec?.status === targetType ? 1 : rec ? 2 : 3,
                          code: st.student_code,
                        };
                      })
                      .sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.code - b.code))
                      .map((entry) => entry.item);

                    setPreparedAllGroupsItems(allItems);
                    setIsPreparedBulkModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm transition active:scale-95"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>بدء الإرسال التلقائي للجميع بمؤقت</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {preparedQueue.map((item, index) => (
                  <div
                    key={index}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col md:flex-row md:items-center justify-between gap-3 text-right text-xs"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <strong className="text-slate-900 dark:text-white">
                          {item.student.full_name}
                        </strong>
                        <span className="text-slate-400">#{item.student.student_code}</span>
                        <span className="text-[11px] text-slate-500" dir="ltr">
                          ({item.phone})
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700 font-mono">
                        {item.message}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.status === 'confirmed' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>تم التأكيد</span>
                        </span>
                      ) : (
                        <>
                          <button
                            onClick={() => handleSendSingleInQueue(item, index, false)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition active:scale-95"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{item.status === 'opened' ? 'إعادة الفتح' : 'فتح بالواتساب'}</span>
                          </button>
                          {item.status === 'opened' && (
                            <button
                              onClick={() => handleMarkConfirmed(item, index, false)}
                              className="px-2.5 py-1.5 rounded-xl bg-teal-100 text-teal-800 hover:bg-teal-200 text-xs font-bold"
                            >
                              تأكيد الإرسال
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: BULK BROADCAST & ANNOUNCEMENTS */}
      {activeSubTab === 'bulk_broadcast' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              إرسال إعلانات وتنبيهات جماعية (إجازات، مواعيد، رسائل عامة)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  نطاق الإرسال:
                </label>
                <ModernSelect
                  title="نطاق الإرسال"
                  value={broadcastTarget}
                  onChange={(val) => setBroadcastTarget(val as any)}
                  triggerClassName="bg-white dark:bg-slate-800"
                  options={[
                    { value: 'group', label: 'مجموعة محددة' },
                    { value: 'center', label: 'مركز تعليمي بالكامل' },
                    { value: 'all', label: `جميع أولياء الأمور المسجلين (${students.length})` },
                  ]}
                />
              </div>

              {broadcastTarget === 'center' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المركز:
                  </label>
                  <ModernSelect
                    title="اختيار المركز"
                    value={String(broadcastCenterId)}
                    onChange={(val) => setBroadcastCenterId(Number(val))}
                    triggerClassName="bg-white dark:bg-slate-800"
                    options={centers.map((c) => ({
                      value: String(c.id),
                      label: c.name,
                    }))}
                  />
                </div>
              )}

              {broadcastTarget === 'group' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المجموعة:
                  </label>
                  <ModernSelect
                    title="اختيار المجموعة"
                    value={String(broadcastGroupId)}
                    onChange={(val) => setBroadcastGroupId(Number(val))}
                    triggerClassName="bg-white dark:bg-slate-800"
                    options={groups.map((g) => ({
                      value: String(g.id),
                      label: g.name,
                      sublabel: g.center_name || undefined,
                    }))}
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                نص الإعلان أو التنبيه:
              </label>
              <textarea
                inputMode="text"
                autoComplete="on"
                autoCorrect="on"
                autoCapitalize="sentences"
                spellCheck={true}
                rows={3}
                value={customBroadcastText}
                onChange={(e) => setCustomBroadcastText(e.target.value)}
                placeholder="اكتب رسالة الإعلان، التهنئة، أو التنبيه هنا..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <button
              onClick={handlePrepareBulk}
              className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm transition active:scale-95"
            >
              تجهيز الرسائل الجماعية
            </button>
          </div>

          {/* Bulk Queue */}
          {bulkQueue.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 gap-3">
                <div>
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    قائمة الإرسال الجماعي ({bulkQueue.length} مستلم)
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    يمكنك إرسال كل رسالة منفرداً، أو تشغيل الإرسال التلقائي للجميع مع فاصل زمني لتجنب حظر واتساب
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsBulkBroadcastModalOpen(true)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm transition active:scale-95"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>بدء الإرسال التلقائي للجميع بمؤقت</span>
                </button>
              </div>

              <div className="space-y-2">
                {bulkQueue.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {item.student.full_name}
                      </div>
                      <div className="text-[11px] text-slate-500" dir="ltr">
                        {item.phone}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {item.status === 'confirmed' ? (
                        <span className="text-emerald-700 font-bold text-xs flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" />
                          <span>تم الإرسال</span>
                        </span>
                      ) : (
                        <button
                          onClick={() => handleSendSingleInQueue(item, idx, true)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm flex items-center gap-1"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{item.status === 'opened' ? 'إعادة الإرسال' : 'إرسال'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: GROUP LINKS DISPATCH & TEMPLATE */}
      {activeSubTab === 'group_links' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left / Main Composer (2 cols on lg) */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-emerald-600" />
                    <span>إرسال رسالة لجروب واتساب عبر رابط الجروب</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    أدخل رابط دعوة الجروب، واكتب رسالتك أو عدّل قالب الجروبات ليتم تنسيقها ونسخها وفتح الجروب فوراً
                  </p>
                </div>
              </div>

              {groupDispatchError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                  {groupDispatchError}
                </div>
              )}

              {groupDispatchNotice && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{groupDispatchNotice}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اسم الجروب (يُعوض في {'{GROUP_NAME}'}):
                  </label>
                  <input
                    inputMode="text"
                    autoComplete="on"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    type="text"
                    value={groupLinkName}
                    onChange={(e) => setGroupLinkName(e.target.value)}
                    placeholder="مثال: جروب الصف الثالث الثانوي - سنتر النور"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رابط جروب الواتساب: *
                  </label>
                  <input
                    inputMode="url"
                    autoComplete="url"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    type="url"
                    dir="ltr"
                    value={groupLinkUrl}
                    onChange={(e) => setGroupLinkUrl(e.target.value)}
                    placeholder="https://chat.whatsapp.com/..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono text-left text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  محتوى الرسالة المطلوب إرسالها للجروب ({'{MESSAGE_CONTENT}'}): *
                </label>
                <textarea
                  inputMode="text"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  rows={3}
                  value={groupMessageContent}
                  onChange={(e) => setGroupMessageContent(e.target.value)}
                  placeholder="اكتب التنبيه، موعد الحصة الإضافية، الملخص، أو رابط الواجب هنا..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>

              {/* Editable Group Template inside the Group Links tab */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    قالب رسالة الجروبات:
                  </label>
                  <div className="flex items-center gap-1.5">
                    {isEditingGroupInlineTemplate && (
                      <button
                        type="button"
                        onClick={async () => {
                          await handleSaveGroupTemplateInline();
                          setIsEditingGroupInlineTemplate(false);
                        }}
                        disabled={savingTemplates}
                        className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold transition active:scale-95 disabled:opacity-50"
                      >
                        {savingTemplates ? 'جاري الحفظ...' : 'حفظ تعديل القالب'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsEditingGroupInlineTemplate((prev) => !prev)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition active:scale-95 ${
                        isEditingGroupInlineTemplate
                          ? 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-700'
                      }`}
                    >
                      {isEditingGroupInlineTemplate ? (
                        <>
                          <X className="w-3.5 h-3.5" />
                          <span>إغلاق التعديل</span>
                        </>
                      ) : (
                        <>
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>تعديل</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isEditingGroupInlineTemplate ? (
                  <>
                    <textarea
                      inputMode="text"
                      autoComplete="on"
                      autoCorrect="on"
                      autoCapitalize="sentences"
                      spellCheck={true}
                      rows={4}
                      value={groupTemplate}
                      onChange={(e) => setGroupTemplate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />

                    <div className="flex flex-wrap gap-1.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                      <span className="font-sans font-bold text-slate-500">المتغيرات المتاحة:</span>
                      <code className="bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">{'{GROUP_NAME}'}</code>
                      <code className="bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">{'{MESSAGE_CONTENT}'}</code>
                      <code className="bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">{'{GROUP_LINK}'}</code>
                      <code className="bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">{'{TEACHER_NAME}'}</code>
                      <code className="bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">{'{TEACHER_PHONE}'}</code>
                      <code className="bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">{'{SUBJECT_NAME}'}</code>
                      <code className="bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">{'{DATE}'}</code>
                    </div>
                  </>
                ) : (
                  <div className="w-full rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-white/80 dark:bg-slate-900/70 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {groupTemplate}
                  </div>
                )}
              </div>

              {/* Live Message Preview */}
              <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-emerald-900 dark:text-emerald-300">
                    معاينة الرسالة النهائية بعد تطبيق القالب:
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await copyMessageToClipboard(formattedGroupPreview);
                      setGroupDispatchNotice('تم نسخ نص الرسالة النهائية إلى الحافظة.');
                      setTimeout(() => setGroupDispatchNotice(null), 2500);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/60 transition"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ النص فقط</span>
                  </button>
                </div>
                <pre className="whitespace-pre-wrap text-xs text-slate-800 dark:text-slate-200 font-sans leading-relaxed bg-white dark:bg-slate-900 p-3 rounded-xl border border-emerald-100 dark:border-emerald-900">
                  {formattedGroupPreview}
                </pre>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleSendToGroupLink()}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm transition active:scale-95"
                >
                  <Send className="w-4 h-4" />
                  <span>ارسال الرسالة</span>
                </button>

                <button
                  type="button"
                  onClick={handleShareViaWhatsAppPicker}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm transition active:scale-95"
                >
                  <Share2 className="w-4 h-4" />
                  <span>مشاركة مباشرة بالنص مكتوب</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveGroupLink}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>حفظ رابط الجروب</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                عند الضغط على <strong>"ارسال الرسالة"</strong> يفتح النظام رابط الجروب تلقائياً وينسخ الرسالة المنسقة، ثم تقوم بلصقها (Ctrl+V) والضغط على إرسال داخل واتساب (نظراً لقيود حماية المتصفح وواتساب على المواقع الخارجية).
              </p>
            </div>
          </div>

          {/* Right: Saved Group Links Directory */}
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-teal-700" />
                  <span>روابط الجروبات المحفوظة ({savedGroupLinks.length})</span>
                </h3>
              </div>

              <p className="text-[11px] text-slate-500">
                اضغط على أي جروب محفوظ لتعبئة اسمه ورابطه مباشرة في نافذة الإرسال
              </p>

              {savedGroupLinks.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                  لا توجد روابط جروبات محفوظة بعد. اكتب اسم الجروب والرابط ثم اضغط "حفظ رابط الجروب".
                </div>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto">
                  {savedGroupLinks.map((gl) => {
                    const isSelected = groupLinkUrl.trim() === gl.group_link;
                    return (
                      <div
                        key={gl.id}
                        className={`p-3 rounded-xl border transition flex items-start justify-between gap-2 ${
                          isSelected
                            ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 hover:border-teal-400'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setGroupLinkName(gl.group_name);
                            setGroupLinkUrl(gl.group_link);
                            setGroupLinkNotes(gl.notes || '');
                          }}
                          className="flex-1 text-right min-w-0"
                        >
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            {gl.group_name}
                          </div>
                          <div className="text-[10px] font-mono text-teal-700 dark:text-teal-400 truncate mt-0.5" dir="ltr">
                            {gl.group_link}
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setGroupLinkName(gl.group_name);
                              setGroupLinkUrl(gl.group_link);
                              setGroupLinkNotes(gl.notes || '');
                              handleSendToGroupLink(gl.group_name, gl.group_link);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition active:scale-95"
                            title="ارسال الرسالة لهذا الجروب"
                          >
                            <Send className="w-3 h-3" />
                            <span>ارسال الرسالة</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGroupLink(gl)}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                            title="حذف الرابط"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: ALL MESSAGE TEMPLATES EDITOR + CUSTOM TEMPLATES */}
      {activeSubTab === 'templates' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  محرر قوالب جميع رسائل البرنامج ({MESSAGE_TEMPLATE_DEFINITIONS.length + customTemplates.length} قالب)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  يمكنك إنشاء قوالب رسائل جديدة خاصة بك وإرسالها مباشرة للطلاب، أو تعديل قوالب البرنامج الأساسية
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingCustomTemplate((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm active:scale-95 transition"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{isCreatingCustomTemplate ? 'إغلاق نموذج القالب' : 'عمل قالب جديد'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveTemplates()}
                  disabled={savingTemplates}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-extrabold text-xs shadow-sm transition"
                >
                  {savingTemplates ? 'جاري الحفظ...' : 'حفظ القوالب الأساسية'}
                </button>
              </div>
            </div>

            {customTemplateNotice && (
              <div
                className={`p-3 text-xs font-bold rounded-xl flex items-center justify-between gap-2 border ${
                  customTemplateNotice.type === 'error'
                    ? 'text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800'
                    : 'text-emerald-800 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800'
                }`}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{customTemplateNotice.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomTemplateNotice(null)}
                  className="p-0.5 rounded hover:bg-black/5"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* New Custom Template Creator Panel */}
            {isCreatingCustomTemplate && (
              <div className="p-4 sm:p-5 rounded-2xl border-2 border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-3.5 animate-in fade-in duration-150">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-emerald-600 shrink-0" />
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      إنشاء قالب رسالة جديد
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCreatingCustomTemplate(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اسم القالب الجديد: *
                  </label>
                  <input
                    inputMode="text"
                    autoComplete="on"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    type="text"
                    value={newTemplateTitle}
                    onChange={(e) => setNewTemplateTitle(e.target.value)}
                    placeholder="مثال: تنبيه موعد المراجعة النهائية، رسالة تهنئة، إشعار هام..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    نص رسالة القالب: *
                  </label>
                  <textarea
                    inputMode="text"
                    autoComplete="on"
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck={true}
                    ref={newTemplateTextareaRef}
                    rows={4}
                    value={newTemplateContent}
                    onChange={(e) => setNewTemplateContent(e.target.value)}
                    placeholder="مثال: السلام عليكم ولي أمر الطالب {STUDENT_NAME}، نذكركم بموعد حصة المراجعة الخاصة بمجموعة {GROUP_NAME}..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                    اضغط على أي متغير لإدراجه تلقائياً داخل الرسالة:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {CUSTOM_TEMPLATE_VARIABLES.map((v) => (
                      <button
                        key={v.code}
                        type="button"
                        onClick={() => handleInsertVariableIntoNewTemplate(v.code)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 hover:border-emerald-500 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition active:scale-95"
                      >
                        <span className="text-emerald-700 dark:text-emerald-400 font-mono text-[10px]">
                          {v.code}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span>{v.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingCustomTemplate(false);
                      setNewTemplateTitle('');
                      setNewTemplateContent('');
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateCustomTemplate}
                    disabled={savingCustomTemplate}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-xs shadow-sm active:scale-95 transition"
                  >
                    <Save className="w-4 h-4 shrink-0" />
                    <span>{savingCustomTemplate ? 'جاري الحفظ...' : 'حفظ القالب الجديد'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Category filter tabs */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                {
                  id: 'all',
                  label: `الكل (${MESSAGE_TEMPLATE_DEFINITIONS.length + customTemplates.length})`,
                },
                {
                  id: 'custom',
                  label: `القوالب المخصصة (${customTemplates.length})`,
                },
                { id: 'attendance', label: 'الحضور والمتابعة' },
                { id: 'exams_payments', label: 'الامتحانات والماليات' },
                { id: 'broadcasts', label: 'الجروبات والإعلانات' },
                { id: 'quick_actions', label: 'المراسلة السريعة والـ QR' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setTemplateCategoryFilter(cat.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    templateCategoryFilter === cat.id
                      ? 'bg-teal-700 text-white border-teal-700 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {saveTemplateNotice && (
              <div className="p-3 text-xs font-bold text-emerald-800 bg-emerald-100 rounded-xl flex items-center gap-2">
                <Check className="w-4 h-4" />
                <span>تم حفظ جميع قوالب الرسائل بنجاح في قاعدة البيانات المحلية.</span>
              </div>
            )}

            {/* Custom Templates List */}
            {(templateCategoryFilter === 'all' || templateCategoryFilter === 'custom') && (
              <div className="space-y-3">
                {customTemplates.length > 0 && (
                  <div className="flex items-center justify-between pt-1">
                    <h4 className="text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4" />
                      <span>قوالبك المخصصة ({customTemplates.length})</span>
                    </h4>
                  </div>
                )}

                {templateCategoryFilter === 'custom' && customTemplates.length === 0 && !isCreatingCustomTemplate && (
                  <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 space-y-3">
                    <p className="text-xs font-bold text-slate-500">
                      لا توجد قوالب مخصصة من إنشائك حتى الآن.
                    </p>
                    <button
                      type="button"
                      onClick={() => setIsCreatingCustomTemplate(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm transition"
                    >
                      <Plus className="w-4 h-4" />
                      <span>عمل قالب جديد الآن</span>
                    </button>
                  </div>
                )}

                {customTemplates.map((ct, idx) => {
                  const draft = customDrafts[ct.id] || { title: ct.title, content: ct.content };
                  const isDirty =
                    draft.title.trim() !== ct.title.trim() ||
                    draft.content.trim() !== ct.content.trim();
                  const isUseOpen = activeUseTemplateId === ct.id;
                  const isEditingCustom = Boolean(editingCustomTemplateIds[ct.id]);

                  return (
                    <div
                      key={ct.id}
                      className={`p-4 rounded-2xl border-2 space-y-3 transition ${
                        isUseOpen
                          ? 'border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/20'
                          : 'border-teal-200 dark:border-teal-800/80 bg-teal-50/20 dark:bg-teal-950/10'
                      }`}
                    >
                      {/* Custom Template Card Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-extrabold shrink-0">
                            قالب مخصص #{idx + 1}
                          </span>
                          {isEditingCustom ? (
                            <input
                              inputMode="text"
                              autoComplete="on"
                              autoCorrect="on"
                              autoCapitalize="sentences"
                              spellCheck={true}
                              type="text"
                              value={draft.title}
                              onChange={(e) =>
                                setCustomDrafts((prev) => ({
                                  ...prev,
                                  [ct.id]: { ...draft, title: e.target.value },
                                }))
                              }
                              className="flex-1 min-w-0 rounded-lg border border-teal-400 bg-white dark:bg-slate-900 px-2 py-1 text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white focus:outline-none"
                            />
                          ) : (
                            <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              {draft.title}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {isEditingCustom && isDirty && (
                            <button
                              type="button"
                              onClick={async () => {
                                await handleUpdateCustomTemplate(ct.id);
                                setEditingCustomTemplateIds((prev) => ({ ...prev, [ct.id]: false }));
                              }}
                              disabled={savingCustomTemplate}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-xs transition active:scale-95"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>حفظ التعديل</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setEditingCustomTemplateIds((prev) => ({
                                ...prev,
                                [ct.id]: !prev[ct.id],
                              }))
                            }
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold border transition active:scale-95 ${
                              isEditingCustom
                                ? 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100'
                                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-700'
                            }`}
                          >
                            {isEditingCustom ? (
                              <>
                                <X className="w-3.5 h-3.5" />
                                <span>إغلاق التعديل</span>
                              </>
                            ) : (
                              <>
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>تعديل</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleUseCustomTemplate(ct.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-extrabold shadow-sm transition active:scale-95 bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <Send className="w-3.5 h-3.5 shrink-0" />
                            <span>استخدم القالب</span>
                          </button>

                          {confirmDeleteCustomId === ct.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomTemplate(ct.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCustomId(null)}
                                className="px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300"
                              >
                                تراجع
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCustomId(ct.id)}
                              title="حذف هذا القالب"
                              className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditingCustom ? (
                        <>
                          <textarea
                            inputMode="text"
                            autoComplete="on"
                            autoCorrect="on"
                            autoCapitalize="sentences"
                            spellCheck={true}
                            rows={3}
                            value={draft.content}
                            onChange={(e) =>
                              setCustomDrafts((prev) => ({
                                ...prev,
                                [ct.id]: { ...draft, content: e.target.value },
                              }))
                            }
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />

                          <div className="space-y-1.5">
                            <span className="block text-[11px] font-bold text-slate-500">
                              إدراج متغير داخل الرسالة:
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                              {CUSTOM_TEMPLATE_VARIABLES.map((v) => (
                                <button
                                  key={v.code}
                                  type="button"
                                  onClick={() =>
                                    setCustomDrafts((prev) => ({
                                      ...prev,
                                      [ct.id]: {
                                        ...draft,
                                        content: draft.content
                                          ? `${draft.content} ${v.code}`
                                          : v.code,
                                      },
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 bg-white dark:bg-slate-900 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 transition active:scale-95"
                                  title={v.label}
                                >
                                  <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                                    {v.code}
                                  </span>
                                  <span className="text-slate-400">·</span>
                                  <span className="font-bold text-[10px]">{v.label}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="w-full rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-white/80 dark:bg-slate-900/70 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                          {draft.content}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Built-in Program Templates */}
            {templateCategoryFilter !== 'custom' && (
              <div className="grid grid-cols-1 gap-4 pt-2">
                {MESSAGE_TEMPLATE_DEFINITIONS.filter(
                  (meta) => templateCategoryFilter === 'all' || meta.category === templateCategoryFilter
                ).map((meta, idx) => {
                  const isEditing = Boolean(editingBuiltInTemplateKeys[meta.key]);
                  return (
                    <div
                      key={meta.key}
                      className={`p-4 rounded-2xl border space-y-2.5 ${
                        meta.accentClass || 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <label className="block text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                            {idx + 1}. {meta.label}
                          </label>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {meta.locationHint}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {isEditing && (
                            <button
                              type="button"
                              onClick={() =>
                                updateTemplateField(meta.key, DEFAULT_MESSAGE_TEMPLATES[meta.key])
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-teal-700 hover:border-teal-400 transition shrink-0"
                              title="استعادة النص الافتراضي لهذا القالب"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>استعادة الافتراضي</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setEditingBuiltInTemplateKeys((prev) => ({
                                ...prev,
                                [meta.key]: !prev[meta.key],
                              }))
                            }
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg border text-[11px] font-bold transition shrink-0 ${
                              isEditing
                                ? 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100'
                                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-teal-700 hover:border-teal-400'
                            }`}
                          >
                            {isEditing ? (
                              <>
                                <X className="w-3 h-3" />
                                <span>إغلاق التعديل</span>
                              </>
                            ) : (
                              <>
                                <Edit3 className="w-3 h-3" />
                                <span>تعديل</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <>
                          <textarea
                            inputMode="text"
                            autoComplete="on"
                            autoCorrect="on"
                            autoCapitalize="sentences"
                            spellCheck={true}
                            rows={3}
                            value={templatesMap[meta.key]}
                            onChange={(e) => updateTemplateField(meta.key, e.target.value)}
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />

                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                            <span className="font-sans font-bold text-slate-500">المتغيرات المتاحة:</span>
                            {meta.variables.map((v) => (
                              <code
                                key={v}
                                className="bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700"
                              >
                                {v}
                              </code>
                            ))}
                          </div>
                        </>
                      ) : (
                        <div className="w-full rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-white/80 dark:bg-slate-900/70 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                          {templatesMap[meta.key]}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {saveTemplateNotice && (
              <div className="p-3 text-xs font-bold text-emerald-800 bg-emerald-100 rounded-xl flex items-center gap-2">
                <Check className="w-4 h-4" />
                <span>تم حفظ جميع قوالب الرسائل بنجاح في قاعدة البيانات المحلية.</span>
              </div>
            )}

            {templateCategoryFilter !== 'custom' && (
              <button
                type="button"
                onClick={() => handleSaveTemplates()}
                disabled={savingTemplates}
                className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition"
              >
                {savingTemplates ? 'جاري الحفظ...' : 'حفظ القوالب المعدلة'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 5: LOGS & HISTORY */}
      {activeSubTab === 'history' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-teal-700" />
              <span>سجل مراسلات الواتساب المحلية (آخر 100 رسالة)</span>
            </h3>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-500">{logs.length} رسالة موثقة</span>
              {logs.length > 0 && (
                <button
                  onClick={async () => {
                    if (!(await showAppConfirm('هل تريد مسح سجل رسائل الواتساب بالكامل؟', { variant: 'error', confirmText: 'مسح السجل' }))) return;
                    await clearWhatsAppLogs();
                    loadData();
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 rounded-lg transition"
                  title="مسح سجل الرسائل"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>مسح السجل</span>
                </button>
              )}
            </div>
          </div>

          {logs.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              لا توجد رسائل مسجلة في السجل حتى الآن.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {logs.map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between text-xs text-right">
                  <div>
                    <div className="flex items-center gap-2">
                      <strong className="text-slate-900 dark:text-white">{log.recipient_name}</strong>
                      <span className="text-slate-500" dir="ltr">({log.phone_number})</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {log.message_type === 'attendance'
                          ? 'حضور'
                          : log.message_type === 'absence'
                          ? 'غياب'
                          : log.message_type === 'report'
                          ? 'تقرير شامل'
                          : log.message_type === 'group_link'
                          ? 'رابط جروب'
                          : 'إعلان'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate max-w-lg mt-0.5">
                      {log.message_content}
                    </p>
                  </div>

                  <div className="text-left shrink-0">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                        log.status === 'confirmed_sent'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-teal-50 text-teal-700'
                      }`}
                    >
                      {log.status === 'confirmed_sent' ? 'تم التأكيد' : 'تم الفتح بواتساب'}
                    </span>
                    <div className="text-[10px] text-slate-400 mt-0.5">{log.created_at}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Attendance / Absence Bulk Dispatcher Modal with Timer */}
      {isPreparedBulkModalOpen && preparedQueue.length > 0 && (
        <WhatsAppBulkDispatcherModal
          isOpen={isPreparedBulkModalOpen}
          onClose={() => {
            setIsPreparedBulkModalOpen(false);
            loadData();
          }}
          title={targetType === 'present' ? 'إرسال إشعارات الحضور للطلاب المحددين' : 'إرسال إشعارات الغياب للطلاب المحددين'}
          subtitle={`التاريخ: ${targetDate} · الإجمالي: ${preparedQueue.length} رسالة`}
          messageType={targetType === 'present' ? 'attendance' : 'absence'}
          items={preparedQueue.map((item, idx) => ({
            id: item.student.id || idx,
            recipientName: item.student.full_name,
            studentCode: item.student.student_code,
            phone: item.phone,
            message: item.message,
            status: item.status,
            groupId: item.student.group_id,
            groupName: groups.find((g) => g.id === item.student.group_id)?.name || item.student.group_name || '',
            todayStatusLabel: targetType === 'present' ? 'حاضر اليوم' : 'غائب اليوم',
          }))}
          allGroupsItems={preparedAllGroupsItems}
          availableGroups={groups.map((g) => ({ id: g.id, name: g.name }))}
          initialSender={selectedSenderObj}
        />
      )}

      {/* Bulk Broadcast Dispatcher Modal with Timer */}
      {isBulkBroadcastModalOpen && bulkQueue.length > 0 && (
        <WhatsAppBulkDispatcherModal
          isOpen={isBulkBroadcastModalOpen}
          onClose={() => {
            setIsBulkBroadcastModalOpen(false);
            loadData();
          }}
          title="إرسال التنبيهات والإعلانات الجماعية"
          subtitle={`الإجمالي: ${bulkQueue.length} مستلم`}
          messageType="bulk"
          items={bulkQueue.map((item, idx) => ({
            id: item.student.id || idx,
            recipientName: item.student.full_name,
            studentCode: item.student.student_code,
            phone: item.phone,
            message: item.message,
            status: item.status,
            groupId: item.student.group_id,
            groupName: groups.find((g) => g.id === item.student.group_id)?.name || item.student.group_name || '',
          }))}
          allGroupsItems={students
            .filter((st) => !st.is_archived && st.parent_whatsapp && st.parent_whatsapp.trim() !== '')
            .map((st) => {
              const cnt = centers.find((c) => c.id === st.center_id);
              const grp = groups.find((g) => g.id === st.group_id);
              const tName = cnt?.teacher_name || teacher.teacher_name;
              const tPhone = cnt?.teacher_phone || teacher.phone;
              const msg = prepareWhatsAppMessage(
                genTemplate || teacher.whatsapp_general_template,
                {
                  STUDENT_NAME: st.full_name,
                  MESSAGE_CONTENT: customBroadcastText,
                  TEACHER_NAME: tName,
                  TEACHER_PHONE: tPhone,
                  SUBJECT_NAME: st.group_subject || st.subject || teacher.subject_name,
                },
                selectedSenderObj
              );
              return {
                id: st.id,
                recipientName: st.full_name,
                studentCode: st.student_code,
                phone: st.parent_whatsapp,
                message: msg,
                status: 'pending' as const,
                groupId: st.group_id,
                groupName: grp?.name || st.group_name || 'بدون مجموعة',
              };
            })}
          availableGroups={groups.map((g) => ({ id: g.id, name: g.name }))}
          initialSender={selectedSenderObj}
        />
      )}

      {/* Modal: Use Custom Template (Search by Code/Name, Multi-Select Students & Send) */}
      {(() => {
        const activeTemplate = customTemplates.find((t) => t.id === activeUseTemplateId);
        if (!activeTemplate) return null;

        const draft = customDrafts[activeTemplate.id] || {
          title: activeTemplate.title,
          content: activeTemplate.content,
        };

        const selectedStudentsObjects = selectedTemplateStudentIds
          .map((id) => activeStudentsList.find((s) => s.id === id))
          .filter((s): s is Student => Boolean(s));

        const previewSampleStudent = selectedStudentsObjects[0] || null;
        const livePreviewText = previewSampleStudent
          ? formatCustomTemplateMessageForStudent(draft.content, previewSampleStudent)
          : prepareWhatsAppMessage(
              draft.content,
              {
                STUDENT_NAME: 'اسم الطالب',
                STUDENT_CODE: '101',
                GROUP_NAME: 'اسم المجموعة',
                CENTER_NAME: 'اسم السنتر',
                SUBJECT_NAME: teacher.subject_name,
                GRADE: 'الصف الدراسي',
                DATE: getLocalTodayIso(),
                TEACHER_NAME: teacher.teacher_name,
                TEACHER_PHONE: teacher.phone,
                DEPARTMENT_MANAGER:
                  selectedSenderObj?.memberName?.trim() || teacher.teacher_name,
              },
              selectedSenderObj
            );

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
            <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right">
              {/* Modal Header */}
              <div className="shrink-0 flex items-center justify-between gap-3 p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/40">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                      استخدام القالب: {draft.title || activeTemplate.title}
                    </h3>
                    <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                      ابحث عن الطلبة بالكود أو بالاسم وحددهم للإرسال
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-extrabold">
                    المحددون: {selectedTemplateStudentIds.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveUseTemplateId(null)}
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
                {/* Search strictly by Code or Name */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    inputMode="search"
                    autoComplete="off"
                    autoCorrect="on"
                    autoCapitalize="none"
                    spellCheck={true}
                    type="text"
                    autoFocus
                    value={templateStudentSearch}
                    onChange={(e) => setTemplateStudentSearch(e.target.value)}
                    placeholder="ابحث عن الطالب بالكود (مثل 101) أو بالاسم..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-9 pl-8 py-2.5 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {templateStudentSearch && (
                    <button
                      type="button"
                      onClick={() => setTemplateStudentSearch('')}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Selected Students Chips Bar (persists across searches!) */}
                {selectedStudentsObjects.length > 0 && (
                  <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/70 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-teal-800 dark:text-teal-300">
                      <span>الطلبة المحددون للإرسال ({selectedStudentsObjects.length}):</span>
                      <button
                        type="button"
                        onClick={() => setSelectedTemplateStudentIds([])}
                        className="text-red-600 hover:underline"
                      >
                        مسح الكل
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {selectedStudentsObjects.map((st) => (
                        <span
                          key={st.id}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-700 text-[11px] font-bold text-slate-800 dark:text-slate-200"
                        >
                          <span className="text-teal-700 dark:text-teal-400 font-mono">
                            #{st.student_code}
                          </span>
                          <span>{st.full_name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedTemplateStudentIds((prev) =>
                                prev.filter((id) => id !== st.id)
                              )
                            }
                            className="text-slate-400 hover:text-red-600"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Search-Gated Results: Only show students when user searches by code or name */}
                {!hasActiveTemplateFilter ? (
                  <div className="py-8 px-4 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-bold text-slate-500 dark:text-slate-400">
                    ابحث عن الطالب بالكود أو بالاسم في الخانة بالأعلى لإظهار الطلبة والاختيار منهم.
                  </div>
                ) : (
                  <>
                    {/* Multi-Select Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-slate-500">
                        نتائج البحث: {filteredTemplateStudents.length} طالب
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSelectAllFilteredTemplateStudents}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold transition"
                        >
                          تحديد كل النتائج
                        </button>
                        {selectedTemplateStudentIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedTemplateStudentIds([])}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold transition"
                          >
                            إلغاء التحديد
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Student Results List with Checkboxes */}
                    <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredTemplateStudents.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-400 font-bold">
                          لم يتم العثور على طلاب يطابقون البحث بالكود أو الاسم.
                        </div>
                      ) : (
                        filteredTemplateStudents.map((st) => {
                          const isChecked = selectedTemplateStudentIds.includes(st.id);
                          const hasPhone = Boolean(
                            st.parent_whatsapp && st.parent_whatsapp.trim() !== ''
                          );
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => handleToggleSelectTemplateStudent(st)}
                              className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-right transition ${
                                isChecked
                                  ? 'bg-emerald-50/80 dark:bg-emerald-950/40'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                              } ${!hasPhone ? 'opacity-60' : ''}`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <span
                                  className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                                    isChecked
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                                  }`}
                                >
                                  {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                      {st.full_name}
                                    </span>
                                    <span className="text-[11px] font-mono font-bold text-teal-700 dark:text-teal-400">
                                      #{st.student_code}
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate mt-0.5">
                                    {st.group_name || 'بدون مجموعة'}
                                    {st.center_name ? ` · ${st.center_name}` : ''}
                                  </div>
                                </div>
                              </div>

                              <div className="shrink-0 text-left">
                                {hasPhone ? (
                                  <span
                                    className="text-[11px] font-mono text-slate-600 dark:text-slate-300"
                                    dir="ltr"
                                  >
                                    {st.parent_whatsapp}
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-bold text-red-600 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 rounded">
                                    بدون واتساب
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                )}

                {/* Live Message Preview */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
                  <span className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                    معاينة الرسالة
                    {previewSampleStudent
                      ? ` (للطالب: ${previewSampleStudent.full_name})`
                      : ''}
                    :
                  </span>
                  <pre className="whitespace-pre-wrap text-xs text-slate-800 dark:text-slate-200 font-sans leading-relaxed bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    {livePreviewText}
                  </pre>
                </div>
              </div>

              {/* Sticky Modal Footer */}
              <div className="shrink-0 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setActiveUseTemplateId(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  onClick={() => handleSendCustomTemplateToSelected(activeTemplate)}
                  disabled={selectedTemplateStudentIds.length === 0}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-xs shadow-md active:scale-95 transition"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>
                    {selectedTemplateStudentIds.length > 0
                      ? `إرسال (${selectedTemplateStudentIds.length} طالب)`
                      : 'إرسال'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Custom Template Multi-Student Bulk Dispatcher Modal */}
      {isCustomTemplateDispatchModalOpen && customTemplateDispatchItems.length > 0 && (
        <WhatsAppBulkDispatcherModal
          isOpen={isCustomTemplateDispatchModalOpen}
          onClose={() => {
            setIsCustomTemplateDispatchModalOpen(false);
            loadData();
          }}
          title={customTemplateDispatchTitle || 'إرسال رسالة القالب للطلاب المحددين'}
          subtitle={`إجمالي المحددين: ${customTemplateDispatchItems.length} طالب`}
          messageType="bulk"
          items={customTemplateDispatchItems}
          availableGroups={groups.map((g) => ({ id: g.id, name: g.name }))}
          initialSender={selectedSenderObj}
        />
      )}
    </div>
  );
};
