import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import JSZip from 'jszip';
import {
  FileText,
  Printer,
  MessageSquare,
  CheckCircle,
  Award,
  CreditCard,
  BarChart2,
  QrCode,
  FolderDown,
  Download,
  X,
  Loader2,
  Users,
  Building2,
  Layers,
  Archive,
  Send,
  Share2,
} from 'lucide-react';
import {
  Student,
  TeacherSettings,
  EducationalCenter,
  EducationalGroup,
} from '../types';
import {
  getStudents,
  getCenters,
  getGroups,
  getStaffMembers,
  getComprehensiveStudentReport,
  getSessionOrdinalLabel,
  prepareWhatsAppMessage,
  logWhatsAppMessage,
  toEnglishDigits,
} from '../services/dataService';
import {
  openWhatsAppDeepLinkSafe,
  openWhatsAppDirectSafe,
} from '../services/nativeExternalLauncher';
import { isCapacitorNativeApp } from '../services/nativeStorage';
import {
  formatLateMinutesLabel,
  getAttendanceStructuredDetails,
  getHomeworkLabel,
  summarizeStudentAttendanceNotes,
} from '../constants/attendanceNotes';
import { ModernSelect } from './common/ModernSelect';
import {
  generateStudentReportHtml,
  printHtmlDocument,
  generatePdfBlobFromHtml,
  triggerBlobDownload,
  formatStudentReportFileName,
  sanitizeFileNamePart,
} from '../services/pdfService';
import {
  prepareExportTarget,
  saveExportedFile,
  writeBlobToDirectoryHandle,
  loadPersistedDirHandle,
  ExportTargetResult,
} from '../services/exportFolderService';
import {
  applySenderDepartmentSignature,
  getEffectiveSenderDepartment,
  getWhatsAppPickerHandler,
} from '../services/senderDepartmentService';
import { ExportFolderControl } from './common/ExportFolderControl';
import { StudentQrModal } from './common/StudentQrModal';
import {
  WhatsAppBulkDispatcherModal,
  DispatchQueueItem,
  PreparedPdfPayload,
} from './common/WhatsAppBulkDispatcherModal';
import { sound } from '../services/soundService';

interface StudentReportViewProps {
  teacher: TeacherSettings;
  initialStudentId?: number;
}

interface ExportedPdfItem {
  studentId: number;
  studentName: string;
  groupName: string;
  filename: string;
  blob: Blob;
}

export const StudentReportView: React.FC<StudentReportViewProps> = ({
  teacher,
  initialStudentId,
}) => {
  const [students, setStudents] = useState<Student[]>([]);
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [groups, setGroups] = useState<EducationalGroup[]>([]);

  const [selectedCenterId, setSelectedCenterId] = useState<number | ''>('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | ''>('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | ''>(
    initialStudentId || ''
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(
    new Date().toISOString().slice(0, 7)
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Student Report Modal state
  const [isReportModalOpen, setIsReportModalOpen] = useState<boolean>(
    Boolean(initialStudentId)
  );
  const [showQrModal, setShowQrModal] = useState(false);
  const [reportData, setReportData] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [singleExporting, setSingleExporting] = useState(false);
  const [singleSendingPdf, setSingleSendingPdf] = useState(false);
  const [preparingGroupDispatch, setPreparingGroupDispatch] = useState(false);
  const [isGroupDispatchOpen, setIsGroupDispatchOpen] = useState(false);
  const [groupDispatchQueue, setGroupDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [hasStaffMembers, setHasStaffMembers] = useState(false);
  const [lastSinglePdfShare, setLastSinglePdfShare] = useState<{
    file: File;
    fileName: string;
    caption: string;
    studentName: string;
  } | null>(null);

  // Batch PDF Export Modal state
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [batchTitle, setBatchTitle] = useState('');
  const [batchTargetFolderLabel, setBatchTargetFolderLabel] = useState('');
  const [batchSaveMode, setBatchSaveMode] = useState<'directory' | 'download'>('directory');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchTotal, setBatchTotal] = useState(0);
  const [batchCurrent, setBatchCurrent] = useState(0);
  const [batchCurrentLabel, setBatchCurrentLabel] = useState('');
  const [batchExportedItems, setBatchExportedItems] = useState<ExportedPdfItem[]>([]);
  const [batchErrors, setBatchErrors] = useState<string[]>([]);
  const [exportNotice, setExportNotice] = useState<{
    text: string;
    type: 'success' | 'error';
  } | null>(null);
  const batchCancelRef = useRef(false);

  const showExportNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setExportNotice({ text, type });
    window.setTimeout(() => {
      setExportNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  useEffect(() => {
    (async () => {
      const [sList, cList, gList, staffList] = await Promise.all([
        getStudents(),
        getCenters(),
        getGroups(),
        getStaffMembers(),
      ]);
      setStudents(sList);
      setCenters(cList);
      setGroups(gList);
      setHasStaffMembers(staffList.length > 0);

      if (initialStudentId) {
        const target = sList.find((s) => s.id === initialStudentId);
        if (target) {
          setSelectedCenterId(target.center_id);
          setSelectedGroupId(target.group_id);
          setSelectedStudentId(target.id);
          setIsReportModalOpen(true);
        }
      } else {
        if (cList.length > 0) {
          setSelectedCenterId(cList[0].id);
        }
      }
    })();
  }, [initialStudentId]);

  useEffect(() => {
    if (!selectedStudentId || !selectedMonth) {
      setReportData(null);
      return;
    }

    (async () => {
      try {
        setLoading(true);
        const data = await getComprehensiveStudentReport(
          Number(selectedStudentId),
          selectedMonth
        );
        setReportData(data);
      } catch (err) {
        console.error('Error generating report:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, [selectedStudentId, selectedMonth]);

  // Groups filtered by selected center
  const centerGroups = useMemo(() => {
    if (!selectedCenterId) return groups;
    return groups.filter((g) => g.center_id === Number(selectedCenterId));
  }, [groups, selectedCenterId]);

  // Keep selectedGroupId consistent if center changes
  const handleCenterChange = (newCenterId: number | '') => {
    setSelectedCenterId(newCenterId);
    if (newCenterId && selectedGroupId) {
      const grp = groups.find((g) => g.id === Number(selectedGroupId));
      if (grp && grp.center_id !== Number(newCenterId)) {
        setSelectedGroupId('');
      }
    }
  };

  const handleGroupChange = (newGroupId: number | '') => {
    setSelectedGroupId(newGroupId);
    if (newGroupId) {
      const grp = groups.find((g) => g.id === Number(newGroupId));
      if (grp) {
        setSelectedCenterId(grp.center_id);
      }
      if (selectedStudentId) {
        const curSt = students.find((s) => s.id === Number(selectedStudentId));
        if (curSt && curSt.group_id !== Number(newGroupId)) {
          setSelectedStudentId('');
        }
      }
    }
  };

  const normalizedSearchQuery = useMemo(
    () => toEnglishDigits(searchQuery).trim().replace(/^#/, '').toLowerCase(),
    [searchQuery]
  );

  // When searching by code/name, search across ALL students regardless of group or center.
  // If numeric code is entered, return ONLY the student with that exact code.
  const displayedBottomStudents = useMemo(() => {
    const q = normalizedSearchQuery;
    if (q) {
      const isNumericCodeQuery = /^\d+$/.test(q);
      if (isNumericCodeQuery) {
        const targetCode = Number(q);
        return students
          .filter((s) => Number(s.student_code) === targetCode)
          .sort((a, b) => Number(a.student_code) - Number(b.student_code));
      }
      return students
        .filter((s) => s.full_name.toLowerCase().includes(q))
        .sort((a, b) => Number(a.student_code) - Number(b.student_code));
    }

    if (!selectedGroupId) return [];
    return students
      .filter((s) => s.group_id === Number(selectedGroupId))
      .sort((a, b) => Number(a.student_code) - Number(b.student_code));
  }, [students, selectedGroupId, normalizedSearchQuery]);

  // Students shown in quick search dropdown (global when searching, filtered when browsing)
  const filteredDropdownStudents = useMemo(() => {
    const q = normalizedSearchQuery;
    if (q) {
      return displayedBottomStudents;
    }
    return students
      .filter((s) => {
        if (selectedCenterId && s.center_id !== Number(selectedCenterId)) return false;
        if (selectedGroupId && s.group_id !== Number(selectedGroupId)) return false;
        return true;
      })
      .sort((a, b) => Number(a.student_code) - Number(b.student_code));
  }, [students, selectedCenterId, selectedGroupId, normalizedSearchQuery, displayedBottomStudents]);

  const handleOpenStudentReport = (student: Student) => {
    setSelectedStudentId(student.id);
    setIsReportModalOpen(true);
  };

  // Export single student report as PDF named "إسم المجموعة - إسم الطالب.pdf" inside chosen folder
  const handleExportSinglePdf = async () => {
    if (!reportData) return;
    const baseTitle = formatStudentReportFileName(
      reportData.student.group_name,
      reportData.student.full_name
    );
    const filename = `${baseTitle}.pdf`;

    const target = await prepareExportTarget({
      forcePrompt: true,
      suggestedFileName: filename,
      isBatch: false,
    });
    if (target.status === 'cancelled') return;

    const html = generateStudentReportHtml({
      ...reportData,
      monthStr: selectedMonth,
    });

    try {
      setSingleExporting(true);
      const blob = await generatePdfBlobFromHtml(baseTitle, html);
      const res = await saveExportedFile(blob, filename, { target });
      if (res.saved) {
        showExportNotice(
          res.folderName
            ? `تم تصدير التقرير (${filename}) داخل مجلد "${res.folderName}" بنجاح.`
            : `تم تصدير التقرير (${filename}) بنجاح.`
        );
      }
    } catch (err) {
      console.error('Direct PDF generation failed, falling back to print:', err);
      printHtmlDocument(baseTitle, html);
    } finally {
      setSingleExporting(false);
    }
  };

  const handlePrintSinglePdf = () => {
    if (!reportData) return;
    const baseTitle = formatStudentReportFileName(
      reportData.student.group_name,
      reportData.student.full_name
    );
    const html = generateStudentReportHtml({
      ...reportData,
      monthStr: selectedMonth,
    });
    printHtmlDocument(baseTitle, html);
  };

  const buildStudentReportWhatsAppText = useCallback(
    (data: any, applySignature: boolean = false): string => {
      const { student, attendanceStats, examStats, totalPayments } = data;
      const studentCenter = centers.find((c) => c.id === student.center_id);
      const teacherName = studentCenter?.teacher_name || teacher.teacher_name;
      const teacherPhone = studentCenter?.teacher_phone || teacher.phone;

      const summaryText = prepareWhatsAppMessage(teacher.whatsapp_report_template, {
        STUDENT_NAME: student.full_name,
        GROUP_NAME: student.group_name || '',
        CENTER_NAME: studentCenter?.name || student.center_name || '',
        SUBJECT_NAME: student.group_subject || student.subject || teacher.subject_name,
        MONTH: selectedMonth,
        ATTENDANCE_DAYS: String(attendanceStats.presentCount),
        ABSENCE_DAYS: String(attendanceStats.absentCount),
        AVERAGE_GRADE: String(examStats.averagePercentage),
        TOTAL_PAYMENTS: String(totalPayments),
        CURRENCY: teacher.currency_symbol || 'ج.م',
        TEACHER_NAME: teacherName,
        TEACHER_PHONE: teacherPhone,
      });

      const notesSummary = summarizeStudentAttendanceNotes(data.allAttendance || []);
      const notesLines: string[] = [];
      if (notesSummary.presentSessions > 0) {
        notesLines.push('ملخص ملاحظات الحضور خلال الشهر:');
        notesLines.push(
          `▫️ الأدوات: كاملة (${notesSummary.toolsCompleteCount}) | لم يأتي بأدواته كاملة (${notesSummary.missingToolsCount})`
        );
        notesLines.push(
          `▫️ التركيز: كامل (${notesSummary.focusCompleteCount}) | لم يعطِ التركيز الكامل (${notesSummary.lowFocusCount})`
        );
        if (notesSummary.unpreparedCount > 0) {
          notesLines.push(`▫️ التحضير: لم يذاكر حصته السابقة (${notesSummary.unpreparedCount} مرة)`);
        }
        if (notesSummary.excellenceCount > 0) {
          notesLines.push(`▫️ التميز: ${notesSummary.excellenceCount} مرة`);
        }
        if (notesSummary.hasRecitationRecords) {
          notesLines.push(
            `▫️ التسميع: كاملة (${notesSummary.recitationCompletedCount}) | جزئي (${notesSummary.recitationPartialCount}) | لم يسمّع (${notesSummary.recitationNotMemorizedCount})`
          );
        }
      }
      const fullText =
        notesLines.length > 0 ? `${summaryText}\n\n${notesLines.join('\n')}` : summaryText;

      return applySignature ? applySenderDepartmentSignature(fullText) : fullText;
    },
    [centers, selectedMonth, teacher]
  );

  // Saves generated PDF silently to already-authorized export folder (without popping folder picker) or downloads directly
  const savePdfSilently = useCallback(
    async (blob: Blob, filename: string): Promise<string | null> => {
      try {
        const dirHandle = await loadPersistedDirHandle();
        if (dirHandle) {
          const anyHandle = dirHandle as any;
          const perm =
            typeof anyHandle.queryPermission === 'function'
              ? await anyHandle.queryPermission({ mode: 'readwrite' })
              : 'granted';
          if (perm === 'granted') {
            await writeBlobToDirectoryHandle(dirHandle, filename, blob);
            sound.playEvent('export');
            return dirHandle.name;
          }
        }
      } catch (err) {
        console.warn('Silent folder write fell back to browser download:', err);
      }
      triggerBlobDownload(blob, filename);
      sound.playEvent('export');
      return null;
    },
    []
  );

  const handleSendWhatsApp = async () => {
    if (!reportData) return;
    const { student } = reportData;
    const summaryText = buildStudentReportWhatsAppText(reportData, false);

    await logWhatsAppMessage({
      recipient_name: student.full_name,
      phone_number: student.parent_whatsapp,
      message_type: 'report',
      message_content: summaryText,
      status: 'opened_in_whatsapp',
    });

    openWhatsAppDeepLinkSafe(student.parent_whatsapp, summaryText);
  };

  // Send single student PDF report directly to parent WhatsApp
  const handleSendSingleStudentPdfReport = async () => {
    const matchedInDisplayed = selectedStudentId
      ? displayedBottomStudents.find((s) => s.id === Number(selectedStudentId))
      : undefined;

    const targetStudent =
      displayedBottomStudents.length === 1
        ? displayedBottomStudents[0]
        : normalizedSearchQuery
        ? matchedInDisplayed
        : students.find((s) => s.id === Number(selectedStudentId));

    if (!targetStudent) {
      showExportNotice(
        'يرجى تحديد الطالب أولاً من القائمة أو البحث بكوده بالأسفل لإرسال تقريره.',
        'error'
      );
      return;
    }

    if (Number(selectedStudentId) !== targetStudent.id) {
      setSelectedStudentId(targetStudent.id);
    }

    let cleanPhone = toEnglishDigits(targetStudent.parent_whatsapp || '').replace(/[^0-9]/g, '');
    if (!cleanPhone) {
      showExportNotice(
        `لا يوجد رقم واتساب مسجل لولي أمر الطالب (${targetStudent.full_name}).`,
        'error'
      );
      return;
    }
    if (cleanPhone.startsWith('01')) {
      cleanPhone = '20' + cleanPhone.substring(1);
    }

    const effectiveSender = getEffectiveSenderDepartment();
    const willOpenPicker =
      (!effectiveSender || effectiveSender.isAdmin) &&
      hasStaffMembers &&
      Boolean(getWhatsAppPickerHandler());

    // Synchronously reserve tab before async PDF work on Web only so browser popup blockers don't block WhatsApp
    let reservedWin: Window | null = null;
    if (!willOpenPicker && !isCapacitorNativeApp()) {
      try {
        reservedWin = window.open('about:blank', 'wa_single_report_tab');
      } catch {
        reservedWin = null;
      }
    }

    try {
      setSingleSendingPdf(true);
      const data = await getComprehensiveStudentReport(targetStudent.id, selectedMonth);
      const baseTitle = formatStudentReportFileName(
        data.student.group_name,
        data.student.full_name
      );
      const filename = `${baseTitle}.pdf`;
      const html = generateStudentReportHtml({
        ...data,
        monthStr: selectedMonth,
      });

      const blob = await generatePdfBlobFromHtml(baseTitle, html);
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });
      const savedFolderName = await savePdfSilently(blob, filename);

      const baseCaption = buildStudentReportWhatsAppText(data, false);
      const fullCaption = `${baseCaption}\n\n📎 مرفق تقرير الطالب PDF: ${filename}`;
      const signedCaption = applySenderDepartmentSignature(fullCaption, effectiveSender);

      setLastSinglePdfShare({
        file: pdfFile,
        fileName: filename,
        caption: signedCaption,
        studentName: data.student.full_name,
      });

      await logWhatsAppMessage({
        recipient_name: data.student.full_name,
        phone_number: targetStudent.parent_whatsapp,
        message_type: 'report',
        message_content: signedCaption,
        status: 'opened_in_whatsapp',
      });

      if (reservedWin && !reservedWin.closed) {
        const waUrl = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(
          signedCaption
        )}`;
        reservedWin.location.href = waUrl;
        reservedWin.focus?.();
        sound.playEvent('whatsapp_send');
      } else if (isCapacitorNativeApp() && !willOpenPicker) {
        await openWhatsAppDirectSafe(targetStudent.parent_whatsapp, signedCaption);
      } else {
        openWhatsAppDeepLinkSafe(targetStudent.parent_whatsapp, fullCaption);
      }

      showExportNotice(
        savedFolderName
          ? `تم حفظ تقرير "${filename}" في مجلد "${savedFolderName}" وفتح واتساب ولي الأمر.`
          : `تم تجهيز تقرير "${filename}" وفتح واتساب ولي الأمر مباشرة.`
      );
    } catch (err) {
      console.error('Failed to prepare & send single student PDF report:', err);
      if (reservedWin && !reservedWin.closed) {
        try {
          reservedWin.close();
        } catch {
          // Ignore
        }
      }
      showExportNotice('حدث خطأ أثناء تجهيز ملف PDF للتقرير.', 'error');
    } finally {
      setSingleSendingPdf(false);
    }
  };

  // Prepare per-student PDF on demand during bulk dispatch (Manual & Auto)
  const handlePrepareStudentPdfForDispatch = useCallback(
    async (item: DispatchQueueItem): Promise<PreparedPdfPayload | null> => {
      const st = students.find((s) => s.id === Number(item.id));
      if (!st) return null;

      const data = await getComprehensiveStudentReport(st.id, selectedMonth);
      const baseTitle = formatStudentReportFileName(
        data.student.group_name,
        data.student.full_name
      );
      const fileName = `${baseTitle}.pdf`;
      const html = generateStudentReportHtml({
        ...data,
        monthStr: selectedMonth,
      });

      const blob = await generatePdfBlobFromHtml(baseTitle, html);
      const file = new File([blob], fileName, { type: 'application/pdf' });
      const savedFolderName = await savePdfSilently(blob, fileName);

      return { file, fileName, savedFolderName };
    },
    [savePdfSilently, selectedMonth, students]
  );

  // Open bulk dispatcher (Manual & Auto) for all students in the selected group
  const handleOpenGroupPdfReportsDispatcher = async () => {
    if (!selectedGroupId) {
      showExportNotice('يرجى تحديد المجموعة أولاً من قائمة "تحديد المجموعة" بالأسفل.', 'error');
      return;
    }

    const groupStudents = students
      .filter((s) => s.group_id === Number(selectedGroupId))
      .sort((a, b) => Number(a.student_code) - Number(b.student_code));

    if (groupStudents.length === 0) {
      showExportNotice('لا يوجد طلاب مسجلون في هذه المجموعة حالياً.', 'error');
      return;
    }

    const withWhatsApp = groupStudents.filter(
      (s) => toEnglishDigits(s.parent_whatsapp || '').replace(/[^0-9]/g, '').length > 0
    );

    if (withWhatsApp.length === 0) {
      showExportNotice(
        'لا يوجد طلاب لديهم أرقام واتساب مسجلة لولي الأمر في هذه المجموعة.',
        'error'
      );
      return;
    }

    try {
      setPreparingGroupDispatch(true);
      const reports = await Promise.all(
        withWhatsApp.map((st) => getComprehensiveStudentReport(st.id, selectedMonth))
      );

      const queue: DispatchQueueItem[] = withWhatsApp.map((st, idx) => {
        const rep = reports[idx];
        return {
          id: st.id,
          recipientName: st.full_name,
          studentCode: st.student_code,
          phone: st.parent_whatsapp,
          message: buildStudentReportWhatsAppText(rep, false),
          status: 'pending',
          groupId: st.group_id,
          groupName: st.group_name,
          todayStatusLabel: `حضور: ${rep.attendanceStats.presentCount} · غياب: ${rep.attendanceStats.absentCount} · متوسط: ${rep.examStats.averagePercentage}%`,
        };
      });

      setGroupDispatchQueue(queue);
      setIsGroupDispatchOpen(true);
    } catch (err) {
      console.error('Error building group report dispatch queue:', err);
      showExportNotice('تعذر تجهيز قائمة تقارير المجموعة للإرسال.', 'error');
    } finally {
      setPreparingGroupDispatch(false);
    }
  };

  // Batch export helper: generates separate PDF file for every student inside user-selected folder
  const runBatchPdfExport = async (targetStudents: Student[], title: string) => {
    if (targetStudents.length === 0) {
      showExportNotice('لا يوجد طلاب مسجلون للتصدير في هذا الاختيار.', 'error');
      return;
    }

    const target: ExportTargetResult = await prepareExportTarget({
      forcePrompt: true,
      isBatch: true,
      suggestedFileName: `${title} (${targetStudents.length} طالب)`,
    });
    if (target.status === 'cancelled') return;

    batchCancelRef.current = false;
    setBatchTitle(title);
    setBatchTargetFolderLabel(
      target.status === 'directory' ? target.folderName : 'التنزيلات'
    );
    setBatchSaveMode(target.status === 'directory' ? 'directory' : 'download');
    setBatchTotal(targetStudents.length);
    setBatchCurrent(0);
    setBatchCurrentLabel('');
    setBatchExportedItems([]);
    setBatchErrors([]);
    setBatchRunning(true);
    setIsBatchModalOpen(true);

    const completed: ExportedPdfItem[] = [];
    const errors: string[] = [];
    const usedNames = new Map<string, number>();

    for (let i = 0; i < targetStudents.length; i++) {
      if (batchCancelRef.current) break;

      const st = targetStudents[i];
      const baseName = formatStudentReportFileName(st.group_name, st.full_name);
      let filename = `${baseName}.pdf`;
      const dupCount = usedNames.get(filename) || 0;
      if (dupCount > 0) {
        filename = `${baseName} (${dupCount + 1}).pdf`;
      }
      usedNames.set(`${baseName}.pdf`, dupCount + 1);

      setBatchCurrent(i + 1);
      setBatchCurrentLabel(filename);

      try {
        const data = await getComprehensiveStudentReport(st.id, selectedMonth);
        const html = generateStudentReportHtml({
          ...data,
          monthStr: selectedMonth,
        });
        const blob = await generatePdfBlobFromHtml(baseName, html);

        if (batchCancelRef.current) break;

        if (target.status === 'directory') {
          await writeBlobToDirectoryHandle(target.handle, filename, blob);
        } else {
          triggerBlobDownload(blob, filename);
          await new Promise((resolve) => setTimeout(resolve, 250));
        }

        const item: ExportedPdfItem = {
          studentId: st.id,
          studentName: st.full_name,
          groupName: st.group_name || '',
          filename,
          blob,
        };
        completed.push(item);
        setBatchExportedItems([...completed]);
      } catch (err: any) {
        console.error('Batch PDF error for student:', st.full_name, err);
        errors.push(`${filename}: ${err?.message || 'فشل التصدير'}`);
        setBatchErrors([...errors]);
      }
    }

    setBatchRunning(false);
    if (completed.length > 0) {
      sound.playEvent('export');
      showExportNotice(
        target.status === 'directory'
          ? `تم تصدير ${completed.length} ملف PDF داخل مجلد "${target.folderName}" بنجاح.`
          : `تم تصدير ${completed.length} ملف PDF منفصل بنجاح.`
      );
    }
  };

  // 1. Export all student reports for ALL groups belonging to the selected center (separate files)
  const handleExportAllCenterStudents = () => {
    const activeCenterId = selectedCenterId || (centers[0]?.id ?? '');
    if (!activeCenterId) {
      showExportNotice('لا توجد مراكز تعليمية مسجلة للتصدير.', 'error');
      return;
    }

    const centerGroupIds = new Set(
      groups.filter((g) => g.center_id === Number(activeCenterId)).map((g) => g.id)
    );
    const targetStudents = students
      .filter(
        (s) =>
          s.center_id === Number(activeCenterId) || centerGroupIds.has(s.group_id)
      )
      .sort((a, b) => {
        const gCmp = (a.group_name || '').localeCompare(b.group_name || '', 'ar');
        if (gCmp !== 0) return gCmp;
        return Number(a.student_code) - Number(b.student_code);
      });

    const centerName =
      centers.find((c) => c.id === Number(activeCenterId))?.name || 'السنتر';
    runBatchPdfExport(
      targetStudents,
      `تصدير كل تقارير طلبة سنتر (${centerName}) - ${selectedMonth}`
    );
  };

  // 2. Export all student reports for the selected group (separate files)
  const handleExportGroupStudents = () => {
    if (!selectedGroupId) {
      showExportNotice('يرجى تحديد المجموعة أولاً من قائمة "تحديد المجموعة" بالأسفل.', 'error');
      return;
    }

    const targetStudents = students
      .filter((s) => s.group_id === Number(selectedGroupId))
      .sort((a, b) => Number(a.student_code) - Number(b.student_code));

    const grpName =
      groups.find((g) => g.id === Number(selectedGroupId))?.name || 'المجموعة';
    runBatchPdfExport(
      targetStudents,
      `تصدير تقارير طلبة مجموعة (${grpName}) - ${selectedMonth}`
    );
  };

  // Download all generated PDFs inside a single ZIP file inside chosen folder
  const handleDownloadAllAsZip = async () => {
    if (batchExportedItems.length === 0) return;
    const zip = new JSZip();
    const folderSlug =
      sanitizeFileNamePart(batchTargetFolderLabel || batchTitle) || 'تقارير_الطلاب';
    const folder = zip.folder(folderSlug);
    const usedNames = new Map<string, number>();

    batchExportedItems.forEach((item) => {
      let finalName = item.filename;
      const count = usedNames.get(finalName) || 0;
      if (count > 0) {
        finalName = item.filename.replace(/\.pdf$/i, ` (${count + 1}).pdf`);
      }
      usedNames.set(item.filename, count + 1);
      folder?.file(finalName, item.blob);
    });

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const zipName = `${sanitizeFileNamePart(batchTitle)}.zip`;
    const res = await saveExportedFile(zipBlob, zipName, { forcePromptFolder: true });
    if (res.saved) {
      showExportNotice(
        res.folderName
          ? `تم حفظ الملف المضغوط (${zipName}) داخل مجلد "${res.folderName}" بنجاح.`
          : `تم حفظ الملف المضغوط (${zipName}) بنجاح.`
      );
    }
  };

  const selectedGroupObj = groups.find((g) => g.id === Number(selectedGroupId));
  const selectedCenterObj = centers.find((c) => c.id === Number(selectedCenterId));

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Header Card (فوق الشكل المحدد) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            تقرير المتابعة الشامل للطالب
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            كشف شهري شامل (حضور وغياب، نتائج الامتحانات الأسبوعية، والمدفوعات) مع تصدير PDF وإرسال واتساب
          </p>
        </div>

        {/* Export & Send Report Action Buttons */}
        <div className="grid grid-cols-2 gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={handleExportAllCenterStudents}
            disabled={batchRunning}
            className="flex items-center justify-center gap-1 px-2 sm:px-3.5 py-2.5 text-[10.5px] sm:text-xs font-extrabold rounded-xl bg-teal-700 hover:bg-teal-800 text-white shadow-sm transition active:scale-95 disabled:opacity-50"
            title="تصدير ملفات PDF منفصلة لجميع الطلبة في كل مجموعات السنتر المحدد"
          >
            <FolderDown className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="leading-tight">تصدير كل تقارير الطلبة</span>
          </button>

          <button
            type="button"
            onClick={handleSendSingleStudentPdfReport}
            disabled={singleSendingPdf || batchRunning}
            className="flex items-center justify-center gap-1 px-2 sm:px-3.5 py-2.5 text-[10.5px] sm:text-xs font-extrabold rounded-xl bg-sky-600 hover:bg-sky-700 text-white shadow-sm transition active:scale-95 disabled:opacity-50"
            title="إرسال ملف PDF لتقرير الطالب المحدد بالأسفل على رقم ولي الأمر مباشرة"
          >
            {singleSendingPdf ? (
              <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin shrink-0" />
            ) : (
              <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            )}
            <span className="leading-tight">
              {singleSendingPdf ? 'جاري التجهيز...' : 'إرسال تقرير الطالب'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportGroupStudents}
            disabled={batchRunning}
            className="flex items-center justify-center gap-1 px-2 sm:px-3.5 py-2.5 text-[10.5px] sm:text-xs font-extrabold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition active:scale-95 disabled:opacity-50"
            title="تصدير ملفات PDF منفصلة لكل طلبة المجموعة المحددة بالأسفل"
          >
            <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="leading-tight">تصدير تقرير مجموعة</span>
          </button>

          <button
            type="button"
            onClick={handleOpenGroupPdfReportsDispatcher}
            disabled={preparingGroupDispatch || batchRunning}
            className="flex items-center justify-center gap-1 px-2 sm:px-3.5 py-2.5 text-[10.5px] sm:text-xs font-extrabold rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm transition active:scale-95 disabled:opacity-50"
            title="إرسال كل تقارير الطلبة PDF للمجموعة المحددة بالأسفل (يدوي وتلقائي)"
          >
            {preparingGroupDispatch ? (
              <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin shrink-0" />
            ) : (
              <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            )}
            <span className="leading-tight">
              {preparingGroupDispatch ? 'جاري التحضير...' : 'تقارير المجموعة'}
            </span>
          </button>
        </div>
      </div>

      {/* User-Selected Export Folder Bar */}
      <ExportFolderControl />

      {/* Filter Box (الشكل المحدد) */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
        {/* Row 1: Select Month */}
        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            اختر شهر التقرير:
          </label>
          <ModernSelect
            title="اختر شهر التقرير"
            layout="grid"
            value={selectedMonth}
            onChange={(val) => setSelectedMonth(val)}
            triggerClassName="bg-white dark:bg-slate-800"
            options={(() => {
              const names = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
              const cy = new Date().getFullYear();
              return [cy - 1, cy].flatMap((year) =>
                names.map((name, idx) => ({
                  value: `${year}-${String(idx + 1).padStart(2, '0')}`,
                  label: `${name} ${year}`,
                  group: `سنة ${year}`,
                }))
              );
            })()}
          />
        </div>

        {/* Row 2: Select Center & Select Group (تحت أيقونة اختر شهر التحديد) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              <Building2 className="w-3.5 h-3.5 text-teal-600" />
              <span>السنتر المحدد:</span>
            </label>
            <ModernSelect
              title="السنتر المحدد"
              value={String(selectedCenterId)}
              onChange={(val) => handleCenterChange(val ? Number(val) : '')}
              placeholder="لا توجد مراكز"
              triggerClassName="bg-white dark:bg-slate-800"
              options={
                centers.length === 0
                  ? [{ value: '', label: 'لا توجد مراكز' }]
                  : centers.map((c) => ({ value: String(c.id), label: c.name }))
              }
            />
          </div>

          <div>
            <label className="flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              <Layers className="w-3.5 h-3.5 text-teal-600" />
              <span>تحديد المجموعة:</span>
            </label>
            <ModernSelect
              title="تحديد المجموعة"
              value={String(selectedGroupId)}
              onChange={(val) => handleGroupChange(val ? Number(val) : '')}
              triggerClassName="border-teal-300 dark:border-teal-700 bg-teal-50/40 dark:bg-slate-800 text-teal-900 dark:text-teal-200"
              options={[
                { value: '', label: '-- اختر المجموعة لعرض الطلبة --' },
                ...centerGroups.map((g) => ({
                  value: String(g.id),
                  label: `${g.name} - ${g.grade}`,
                })),
              ]}
            />
          </div>
        </div>

        {/* Row 3: Search / Quick Student Select */}
        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            اختر أو ابحث عن الطالب:
          </label>
          <div className="flex gap-2">
            <input
              inputMode="search"
              autoComplete="off"
              autoCorrect="on"
              autoCapitalize="none"
              spellCheck={true}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بالكود أو الاسم..."
              className="w-1/3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
            />
            <ModernSelect
              className="flex-1 min-w-0"
              title="اختر الطالب لفتح تقريره"
              searchable={true}
              onOpen={() => {
                if (searchQuery) setSearchQuery('');
              }}
              value={String(selectedStudentId)}
              onChange={(val) => {
                const id = Number(val);
                if (!id) return;
                if (searchQuery) setSearchQuery('');
                setSelectedStudentId(id);
                setIsReportModalOpen(true);
              }}
              triggerClassName="border-teal-300 dark:border-teal-700 bg-teal-50/40 dark:bg-slate-800 text-teal-900 dark:text-teal-200"
              options={[
                { value: '', label: '-- اختر طالب لفتح تقريره --' },
                ...filteredDropdownStudents.map((s) => ({
                  value: String(s.id),
                  label: `#${s.student_code} - ${s.full_name}`,
                  sublabel: s.group_name || undefined,
                })),
              ]}
            />
          </div>
        </div>
      </div>

      {/* Group or Search Students List Below Filter Box */}
      {!selectedGroupId && !normalizedSearchQuery ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-2">
          <Users className="w-8 h-8 mx-auto text-teal-600/70" />
          <div className="text-sm font-extrabold text-slate-800 dark:text-slate-200">
            اختر المجموعة من القائمة أعلاه أو ابحث بكود الطالب
          </div>
          <p className="text-xs text-slate-500">
            عند كتابة كود الطالب أو اختيار المجموعة سيظهر الطالب تلقائياً هنا، وبالضغط عليه يفتح التقرير الخاص به مباشرة.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {normalizedSearchQuery ? (
                  <>
                    نتائج البحث عن ({searchQuery.trim()}){' '}
                    <span className="text-teal-700 dark:text-teal-400">
                      ({displayedBottomStudents.length} طالب)
                    </span>
                  </>
                ) : (
                  <>
                    طلاب مجموعة: {selectedGroupObj?.name || ''}{' '}
                    <span className="text-teal-700 dark:text-teal-400">
                      ({displayedBottomStudents.length} طالب)
                    </span>
                  </>
                )}
              </h2>
            </div>
            <span className="text-[11px] font-bold text-slate-500">
              اضغط على أي طالب لفتح قائمة بالتقرير الخاص به
            </span>
          </div>

          {displayedBottomStudents.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {normalizedSearchQuery
                ? `لا يوجد طالب مطابق للبحث (${searchQuery.trim()}) في أي مجموعة.`
                : 'لا يوجد طلاب مسجلون في هذه المجموعة حالياً.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {displayedBottomStudents.map((st) => {
                const isTargeted =
                  Number(selectedStudentId) === st.id || displayedBottomStudents.length === 1;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleOpenStudentReport(st)}
                    className={`w-full text-right p-3.5 rounded-2xl border transition active:scale-[0.99] flex items-center gap-3 ${
                      isTargeted
                        ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40 ring-2 ring-teal-500/25'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-teal-50/70 dark:hover:bg-teal-950/30 hover:border-teal-400 dark:hover:border-teal-600'
                    }`}
                  >
                    <span className="px-2.5 py-1.5 rounded-xl bg-teal-700 text-white font-black text-xs shrink-0 tabular-nums">
                      #{st.student_code}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {st.full_name}
                      </div>
                      {normalizedSearchQuery && (
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {st.group_name
                            ? `${st.group_name}${st.center_name ? ` · ${st.center_name}` : ''}`
                            : 'بدون مجموعة محددة'}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: Student Report Popup (عند الضغط على الطالب) */}
      {isReportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto"
          onClick={() => setIsReportModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 my-4 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Modal Top Toolbar */}
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                    {reportData?.student
                      ? `#${reportData.student.student_code} - ${reportData.student.full_name}`
                      : 'تقرير المتابعة الشامل للطالب'}
                  </h3>
                  {reportData?.student && (
                    <div className="text-[11px] text-slate-500 truncate">
                      {reportData.student.group_name} · {reportData.student.center_name} · شهر{' '}
                      {selectedMonth}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {reportData && (
                  <>
                    <button
                      type="button"
                      onClick={handleExportSinglePdf}
                      disabled={singleExporting}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-teal-700 hover:bg-teal-800 text-white shadow-sm transition active:scale-95 disabled:opacity-50"
                    >
                      {singleExporting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>
                        {singleExporting ? 'جاري التصدير...' : 'تصدير التقرير كـ PDF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handlePrintSinglePdf}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition"
                      title="طباعة التقرير"
                    >
                      <Printer className="w-4 h-4" />
                      <span className="hidden sm:inline">طباعة</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSendWhatsApp}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition active:scale-95"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>إرسال لولي الأمر بالواتساب</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowQrModal(true)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-xs shadow-sm active:scale-95 transition"
                      title="عرض وإرسال QR Code للطالب"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>QR</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setIsReportModalOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Report Body */}
            <div className="p-4 sm:p-6">
              {loading ? (
                <div className="py-16 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
                  <span>جاري إعداد التقرير وحساب السجلات الإحصائية...</span>
                </div>
              ) : !reportData ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  لا توجد بيانات متاحة لهذا الطالب.
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Student Profile Card Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center font-extrabold text-base shrink-0">
                        #{reportData.student.student_code}
                      </div>
                      <div>
                        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                          {reportData.student.full_name}
                        </h2>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {reportData.student.group_name} · {reportData.student.center_name} (
                          {reportData.student.grade})
                        </div>
                      </div>
                    </div>

                    <div className="text-right sm:text-left">
                      <div className="text-xs font-bold text-teal-700 dark:text-teal-400">
                        تقرير شهر: {selectedMonth}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        واتساب ولي الأمر:{' '}
                        <strong
                          className="text-slate-800 dark:text-slate-200"
                          dir="ltr"
                        >
                          {reportData.student.parent_whatsapp || 'غير مسجل'}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Quick Metrics Bar */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-center">
                      <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        أيام الحضور
                      </span>
                      <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
                        {reportData.attendanceStats.presentCount}
                      </div>
                      <span className="text-[11px] text-emerald-600">
                        نسبة الانضباط: {reportData.attendanceStats.attendanceRate}%
                      </span>
                    </div>

                    <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-center">
                      <span className="text-xs font-bold text-red-800 dark:text-red-300">
                        أيام الغياب
                      </span>
                      <div className="text-2xl font-extrabold text-red-700 dark:text-red-400 mt-1">
                        {reportData.attendanceStats.absentCount}
                      </div>
                      <span className="text-[11px] text-red-600">حصة غياب</span>
                    </div>

                    <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-center">
                      <span className="text-xs font-bold text-blue-800 dark:text-blue-300">
                        متوسط الامتحانات
                      </span>
                      <div className="text-2xl font-extrabold text-blue-700 dark:text-blue-400 mt-1">
                        {reportData.examStats.averagePercentage}%
                      </div>
                      <span className="text-[11px] text-blue-600">
                        أعلى نتيجة: {reportData.examStats.highestPercentage}%
                      </span>
                    </div>

                    <div className="p-4 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 text-center">
                      <span className="text-xs font-bold text-teal-800 dark:text-teal-300">
                        المدفوعات
                      </span>
                      <div className="text-2xl font-extrabold text-teal-700 dark:text-teal-400 mt-1">
                        {reportData.totalPayments} {teacher.currency_symbol}
                      </div>
                      <span className="text-[11px] text-teal-600">مسددة بالكامل</span>
                    </div>
                  </div>

                  {/* Visual Performance Column Chart */}
                  <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 flex items-center justify-center shrink-0">
                          <BarChart2 className="w-4 h-4" />
                        </div>
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                            الرسم البياني بالأعمدة لمستوى درجات الطالب أسبوعياً
                          </h3>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            مقارنة نسب درجات الاختبارات الأسبوعية خلال الشهر
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
                        <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                          <span>ممتاز (85% فأكثر)</span>
                        </span>
                        <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                          <span>جيد (65% فأكثر)</span>
                        </span>
                        <span className="flex items-center gap-1 text-red-500 dark:text-red-400">
                          <span className="w-2.5 h-2.5 rounded-sm bg-red-500" />
                          <span>يحتاج تحسين (&lt;65%)</span>
                        </span>
                      </div>
                    </div>

                    <div className="w-full">
                      <svg
                        viewBox="0 0 440 205"
                        className="w-full h-52 sm:h-60 select-none overflow-visible"
                      >
                        <defs>
                          <linearGradient
                            id="gradeGradientGreen"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop offset="0%" stopColor="#34d399" />
                            <stop offset="100%" stopColor="#059669" />
                          </linearGradient>
                          <linearGradient
                            id="gradeGradientAmber"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop offset="0%" stopColor="#fbbf24" />
                            <stop offset="100%" stopColor="#d97706" />
                          </linearGradient>
                          <linearGradient
                            id="gradeGradientRed"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop offset="0%" stopColor="#f87171" />
                            <stop offset="100%" stopColor="#dc2626" />
                          </linearGradient>
                        </defs>

                        {[0, 25, 50, 75, 100].map((level) => {
                          const y = 160 - (level / 100) * 125;
                          return (
                            <g key={level}>
                              <line
                                x1="44"
                                y1={y}
                                x2="426"
                                y2={y}
                                className={
                                  level === 0
                                    ? 'stroke-slate-300 dark:stroke-slate-600'
                                    : 'stroke-slate-200 dark:stroke-slate-700/70'
                                }
                                strokeDasharray={level === 0 ? 'none' : '3 3'}
                                strokeWidth={level === 0 ? '1.5' : '1'}
                              />
                              <text
                                x="38"
                                y={y + 3.5}
                                fontSize="10"
                                direction="ltr"
                                textAnchor="end"
                                className="fill-slate-400 dark:fill-slate-400 font-semibold"
                              >
                                {level}%
                              </text>
                            </g>
                          );
                        })}

                        <line
                          x1="44"
                          y1={160 - 0.85 * 125}
                          x2="426"
                          y2={160 - 0.85 * 125}
                          stroke="#10b981"
                          strokeDasharray="4 3"
                          strokeWidth="1.25"
                          opacity="0.75"
                        />
                        <text
                          x="38"
                          y={160 - 0.85 * 125 + 3}
                          fontSize="8.5"
                          fontWeight="bold"
                          direction="ltr"
                          textAnchor="end"
                          className="fill-emerald-600 dark:fill-emerald-400"
                        >
                          85%
                        </text>

                        {reportData.examsByWeek.map((item: any, idx: number) => {
                          const x = 388 - idx * 76;
                          const barWidth = 38;
                          const chartHeight = 125;
                          const baselineY = 160;

                          let pct = 0;
                          let hasScore = false;
                          let isAbsent = false;
                          let scoreSubtext = '';

                          if (item.exam && item.grade) {
                            if (item.grade.is_absent) {
                              isAbsent = true;
                              pct = 0;
                            } else if (item.grade.score !== null) {
                              hasScore = true;
                              pct = Math.min(
                                100,
                                Math.round(
                                  (item.grade.score / item.exam.max_score) * 100
                                )
                              );
                              scoreSubtext = `${item.grade.score}/${item.exam.max_score}`;
                            }
                          }

                          const barHeight = Math.max(6, (pct / 100) * chartHeight);
                          const y = baselineY - barHeight;
                          const fill =
                            pct >= 85
                              ? 'url(#gradeGradientGreen)'
                              : pct >= 65
                              ? 'url(#gradeGradientAmber)'
                              : 'url(#gradeGradientRed)';

                          return (
                            <g key={item.week}>
                              <rect
                                x={x - barWidth / 2}
                                y={baselineY - chartHeight}
                                width={barWidth}
                                height={chartHeight}
                                rx="8"
                                className="fill-slate-100/80 dark:fill-slate-800/70"
                              />
                              {hasScore && (
                                <rect
                                  x={x - barWidth / 2}
                                  y={y}
                                  width={barWidth}
                                  height={barHeight}
                                  rx="8"
                                  fill={fill}
                                  className="transition-all duration-300"
                                />
                              )}
                              {isAbsent && (
                                <rect
                                  x={x - barWidth / 2}
                                  y={baselineY - 6}
                                  width={barWidth}
                                  height="6"
                                  rx="3"
                                  fill="#ef4444"
                                />
                              )}
                              {hasScore ? (
                                <text
                                  x={x}
                                  y={y - 6}
                                  fontSize="11"
                                  fontWeight="800"
                                  direction="ltr"
                                  fill={
                                    pct >= 85
                                      ? '#10b981'
                                      : pct >= 65
                                      ? '#f59e0b'
                                      : '#ef4444'
                                  }
                                  textAnchor="middle"
                                >
                                  {pct}%
                                </text>
                              ) : isAbsent ? (
                                <text
                                  x={x}
                                  y={baselineY - 12}
                                  fontSize="10"
                                  fontWeight="bold"
                                  fill="#ef4444"
                                  textAnchor="middle"
                                >
                                  غائب
                                </text>
                              ) : item.isNoExam ? (
                                <text
                                  x={x}
                                  y={baselineY - 12}
                                  fontSize="8.5"
                                  className="fill-slate-400 dark:fill-slate-500"
                                  textAnchor="middle"
                                >
                                  بدون
                                </text>
                              ) : (
                                <text
                                  x={x}
                                  y={baselineY - 12}
                                  fontSize="10"
                                  className="fill-slate-400 dark:fill-slate-500"
                                  textAnchor="middle"
                                >
                                  —
                                </text>
                              )}

                              <text
                                x={x}
                                y="178"
                                fontSize="10.5"
                                fontWeight="700"
                                className="fill-slate-600 dark:fill-slate-300"
                                textAnchor="middle"
                              >
                                أسبوع {item.week}
                              </text>

                              {scoreSubtext && (
                                <text
                                  x={x}
                                  y="194"
                                  fontSize="9.5"
                                  direction="ltr"
                                  className="fill-slate-400 dark:fill-slate-400 font-semibold"
                                  textAnchor="middle"
                                >
                                  {scoreSubtext}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </div>

                  {/* Section 1: Weekly Exams */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <Award className="w-4 h-4 text-teal-700" />
                      <span>نتائج الامتحانات الأسبوعية (أسابيع 1 إلى 5)</span>
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                      {reportData.examsByWeek.map((item: any) => {
                        let statusBadge = '';
                        let scoreText = '—';
                        let pct = 0;

                        if (item.isNoExam) {
                          statusBadge = 'لا يوجد امتحان هذا الأسبوع';
                        } else if (item.exam) {
                          if (item.grade) {
                            if (item.grade.is_absent) {
                              statusBadge = 'غائب';
                              scoreText = '0';
                            } else if (item.grade.score !== null) {
                              scoreText = `${item.grade.score} / ${item.exam.max_score}`;
                              pct = Math.round(
                                (item.grade.score / item.exam.max_score) * 100
                              );
                              statusBadge = `${pct}%`;
                            } else {
                              statusBadge = 'قيد الرصد';
                            }
                          } else {
                            statusBadge = 'لم يرصد';
                          }
                        } else {
                          statusBadge = 'لا يوجد امتحان';
                        }

                        return (
                          <div
                            key={item.week}
                            className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-center"
                          >
                            <span className="text-[11px] font-bold text-slate-400">
                              الأسبوع {item.week}
                            </span>
                            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-1 truncate">
                              {item.exam?.exam_name || 'بدون امتحان'}
                            </h4>

                            <div className="mt-2">
                              <div className="text-lg font-extrabold text-teal-700 dark:text-teal-400">
                                {scoreText}
                              </div>
                              <span
                                className={`inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                                  item.isNoExam
                                    ? 'bg-slate-200 text-slate-600'
                                    : pct >= 85
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : pct >= 65
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-red-100 text-red-800'
                                }`}
                              >
                                {statusBadge}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Section 2: Attendance Records */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-emerald-600" />
                      <span>سجل الحضور والانضباط للحصص</span>
                    </h3>

                    {(() => {
                      const notesSummary = summarizeStudentAttendanceNotes(reportData.allAttendance);
                      if (notesSummary.presentSessions === 0) return null;
                      return (
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                            <div
                              className={`p-2.5 rounded-xl border text-center ${
                                notesSummary.missingToolsCount > 0
                                  ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                                  : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
                              }`}
                            >
                              <div className="text-slate-600 dark:text-slate-300 font-bold">الأدوات</div>
                              <div
                                className={`font-extrabold mt-0.5 ${
                                  notesSummary.missingToolsCount > 0
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                كاملة: {notesSummary.toolsCompleteCount} · نقص: {notesSummary.missingToolsCount}
                              </div>
                            </div>
                            <div
                              className={`p-2.5 rounded-xl border text-center ${
                                notesSummary.lowFocusCount > 0
                                  ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                                  : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
                              }`}
                            >
                              <div className="text-slate-600 dark:text-slate-300 font-bold">التركيز</div>
                              <div
                                className={`font-extrabold mt-0.5 ${
                                  notesSummary.lowFocusCount > 0
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                كامل: {notesSummary.focusCompleteCount} · تنبيه: {notesSummary.lowFocusCount}
                              </div>
                            </div>
                            <div
                              className={`p-2.5 rounded-xl border text-center ${
                                notesSummary.unpreparedCount > 0
                                  ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <div className="text-slate-600 dark:text-slate-300 font-bold">عدم مذاكرة الحصة السابقة</div>
                              <div
                                className={`font-extrabold mt-0.5 ${
                                  notesSummary.unpreparedCount > 0
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {notesSummary.unpreparedCount} مرة
                              </div>
                            </div>
                            <div
                              className={`p-2.5 rounded-xl border text-center ${
                                notesSummary.excellenceCount > 0
                                  ? 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-900'
                                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <div className="text-slate-600 dark:text-slate-300 font-bold">مرات التميز</div>
                              <div
                                className={`font-extrabold mt-0.5 ${
                                  notesSummary.excellenceCount > 0
                                    ? 'text-indigo-700 dark:text-indigo-300'
                                    : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {notesSummary.excellenceCount} مرة
                              </div>
                            </div>
                          </div>
                          {notesSummary.totalLateMinutes > 0 && (
                            <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                              إجمالي وقت التأخير: {notesSummary.totalLateMinutes} دقيقة ({notesSummary.lateSessionsCount} حصة)
                            </div>
                          )}
                          {notesSummary.hasRecitationRecords && (
                            <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                              ملخص التسميع: كاملة ({notesSummary.recitationCompletedCount}) · جزئي ({notesSummary.recitationPartialCount}) · لم يسمّع ({notesSummary.recitationNotMemorizedCount})
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {reportData.allAttendance.length === 0 ? (
                      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 text-center text-xs text-slate-500">
                        لا توجد حصص مسجلة في هذا الشهر.
                      </div>
                    ) : (() => {
                      const allAtt = reportData.allAttendance || [];
                      const showRecitationCol = summarizeStudentAttendanceNotes(allAtt).hasRecitationRecords;
                      const showExtraCol = allAtt.some((att: any) => {
                        if (att.status !== 'present') return Boolean(att.teacher_notes?.trim());
                        return getAttendanceStructuredDetails(att.teacher_notes).customNotes.length > 0;
                      });
                      return (
                        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                          <table className="w-full text-center text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700">
                              <tr>
                                <th className="p-2.5 whitespace-nowrap">تاريخ الحصة</th>
                                <th className="p-2.5 whitespace-nowrap">المجموعة</th>
                                <th className="p-2.5 whitespace-nowrap">الحالة</th>
                                <th className="p-2.5 whitespace-nowrap">الوقت</th>
                                <th className="p-2.5 whitespace-nowrap">وقت التأخير</th>
                                <th className="p-2.5 whitespace-nowrap">الواجب</th>
                                <th className="p-2.5 whitespace-nowrap">الأدوات</th>
                                <th className="p-2.5 whitespace-nowrap">التركيز</th>
                                <th className="p-2.5 whitespace-nowrap">التحضير</th>
                                <th className="p-2.5 whitespace-nowrap">التميز</th>
                                {showRecitationCol && (
                                  <th className="p-2.5 whitespace-nowrap">التسميع</th>
                                )}
                                {showExtraCol && (
                                  <th className="p-2.5 whitespace-nowrap">ملاحظات إضافية</th>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {allAtt.map((att: any) => {
                                const isPresentRow = att.status === 'present';
                                const details = isPresentRow
                                  ? getAttendanceStructuredDetails(att.teacher_notes)
                                  : null;
                                const lateMins =
                                  isPresentRow &&
                                  att.late_minutes !== null &&
                                  att.late_minutes !== undefined
                                    ? Math.max(0, Math.round(Number(att.late_minutes) || 0))
                                    : 0;
                                const extraText = details
                                  ? details.customNotes.join(' - ')
                                  : att.teacher_notes?.trim() || '';
                                return (
                                  <tr key={att.id}>
                                    <td className="p-2.5 font-bold whitespace-nowrap">
                                      {att.lesson_date}
                                    </td>
                                    <td className="p-2.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                      {att.group_name || reportData.student.group_name || '—'}
                                      {att.group_id !== reportData.student.group_id &&
                                      isPresentRow ? (
                                        <span className="mr-1 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                          تعويض
                                        </span>
                                      ) : null}
                                    </td>
                                    <td className="p-2.5">
                                      <span
                                        className={`px-2 py-0.5 rounded text-[11px] font-bold whitespace-nowrap ${
                                          isPresentRow
                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                            : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                        }`}
                                      >
                                        {isPresentRow
                                          ? 'حاضر'
                                          : att.session_number
                                          ? `غائب (${getSessionOrdinalLabel(att.session_number)})`
                                          : 'غائب'}
                                      </span>
                                    </td>
                                    <td className="p-2.5 whitespace-nowrap" dir="ltr">
                                      {att.attendance_time || '—'}
                                    </td>
                                    <td
                                      className={`p-2.5 text-[11px] whitespace-nowrap ${
                                        isPresentRow
                                          ? lateMins > 0
                                            ? 'text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 font-bold'
                                            : 'text-slate-600 dark:text-slate-300 font-semibold'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {formatLateMinutesLabel(att.late_minutes, att.status)}
                                    </td>
                                    <td
                                      className={`p-2.5 whitespace-nowrap ${
                                        att.homework_status === 'none'
                                          ? 'text-slate-500 dark:text-slate-400'
                                          : att.homework_status === 'completed'
                                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                          : 'text-red-700 dark:text-red-400 font-bold'
                                      }`}
                                    >
                                      {getHomeworkLabel(att.homework_status)}
                                    </td>
                                    <td
                                      className={`p-2.5 text-[11px] ${
                                        details
                                          ? details.toolsIsAlert
                                            ? 'text-red-700 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30 font-bold'
                                            : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {details ? details.toolsLabel : '—'}
                                    </td>
                                    <td
                                      className={`p-2.5 text-[11px] ${
                                        details
                                          ? details.focusIsAlert
                                            ? 'text-black dark:text-white font-bold'
                                            : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {details ? details.focusLabel : '—'}
                                    </td>
                                    <td
                                      className={`p-2.5 text-[11px] ${
                                        details?.preparationIsAlert
                                          ? 'text-red-700 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30 font-bold'
                                          : details?.preparationStatus === 'studied'
                                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {details?.preparationLabel || '—'}
                                    </td>
                                    <td
                                      className={`p-2.5 text-[11px] whitespace-nowrap ${
                                        details?.excellenceLabel
                                          ? 'text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 font-bold'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {details?.excellenceLabel ? 'متميز 🌟👏' : '—'}
                                    </td>
                                    {showRecitationCol && (
                                      <td
                                        className={`p-2.5 text-[11px] ${
                                          details?.recitationStatus === 'not_memorized'
                                            ? 'text-red-700 dark:text-red-400 font-bold'
                                            : details?.recitationStatus === 'partial'
                                            ? 'text-amber-700 dark:text-amber-300 font-bold'
                                            : details?.recitationStatus === 'completed'
                                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                            : 'text-slate-500'
                                        }`}
                                      >
                                        {details?.recitationLabel || '—'}
                                      </td>
                                    )}
                                    {showExtraCol && (
                                      <td
                                        className={`p-2.5 text-[11px] ${
                                          isPresentRow
                                            ? 'text-slate-600 dark:text-slate-300'
                                            : 'text-red-700 dark:text-red-400 font-semibold'
                                        }`}
                                      >
                                        {extraText || '—'}
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Section 3: Financials */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-teal-700" />
                      <span>المدفوعات والإيصالات خلال الشهر</span>
                    </h3>

                    {reportData.payments.length === 0 ? (
                      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 text-center text-xs text-slate-500">
                        لا توجد مدفوعات مسجلة لهذا الشهر.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-right text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700">
                            <tr>
                              <th className="p-3">رقم الإيصال</th>
                              <th className="p-3">تاريخ السداد</th>
                              <th className="p-3">البيان / الفترة</th>
                              <th className="p-3 text-left">المبلغ المسدد</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {reportData.payments.map((p: any) => (
                              <tr key={p.id}>
                                <td className="p-3 font-bold text-teal-700 dark:text-teal-400">
                                  {p.invoice_number}
                                </td>
                                <td className="p-3">{p.payment_date}</td>
                                <td className="p-3">{p.associated_period}</td>
                                <td className="p-3 text-left font-extrabold text-teal-700 dark:text-teal-400">
                                  {p.amount} {teacher.currency_symbol}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Batch PDF Export Progress & Files List */}
      {isBatchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={() => {
            if (!batchRunning) setIsBatchModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {batchTitle}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {batchRunning
                    ? `جاري تصدير الملفات (${batchCurrent} من ${batchTotal})...`
                    : batchSaveMode === 'directory'
                    ? `تم حفظ ${batchExportedItems.length} ملف PDF منفصل مباشرة داخل مجلد "${batchTargetFolderLabel}"`
                    : `تم تجهيز وتصدير ${batchExportedItems.length} ملف PDF منفصل`}
                </p>
              </div>
              {!batchRunning && (
                <button
                  type="button"
                  onClick={() => setIsBatchModalOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-teal-600 transition-all duration-300"
                  style={{
                    width: `${batchTotal > 0 ? Math.round((batchCurrent / batchTotal) * 100) : 0}%`,
                  }}
                />
              </div>
              {batchRunning && batchCurrentLabel && (
                <div className="text-[11px] font-bold text-teal-700 dark:text-teal-400 flex items-center gap-2 truncate">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="truncate">{batchCurrentLabel}</span>
                </div>
              )}
            </div>

            {batchErrors.length > 0 && (
              <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300 space-y-1">
                <div className="font-bold">تنبيهات أثناء التصدير:</div>
                {batchErrors.map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {batchRunning ? (
                <button
                  type="button"
                  onClick={() => {
                    batchCancelRef.current = true;
                    setBatchRunning(false);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs transition"
                >
                  إيقاف التصدير
                </button>
              ) : (
                <>
                  {batchExportedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadAllAsZip}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-sm transition active:scale-95"
                    >
                      <Archive className="w-4 h-4" />
                      <span>تنزيل الكل في ملف واحد (ZIP)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsBatchModalOpen(false)}
                    className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold"
                  >
                    إغلاق
                  </button>
                </>
              )}
            </div>

            {/* Individual Files List */}
            {batchExportedItems.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 max-h-60 overflow-y-auto">
                <div className="text-[11px] font-bold text-slate-500 mb-1">
                  الملفات المُصدرة ({batchExportedItems.length}) — اضغط على أي ملف لإعادة التنزيل منفرداً:
                </div>
                {batchExportedItems.map((item) => (
                  <button
                    key={item.studentId}
                    type="button"
                    onClick={async () => {
                      const res = await saveExportedFile(item.blob, item.filename);
                      if (res.saved) {
                        showExportNotice(
                          res.folderName
                            ? `تم حفظ "${item.filename}" داخل مجلد "${res.folderName}"`
                            : `تم حفظ "${item.filename}"`
                        );
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-teal-50 dark:hover:bg-teal-950/30 border border-slate-200 dark:border-slate-700 text-right transition"
                  >
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                      {item.filename}
                    </span>
                    <Download className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showQrModal && reportData?.student && (
        <StudentQrModal
          student={reportData.student}
          teacher={teacher}
          onClose={() => setShowQrModal(false)}
        />
      )}

      {/* Bulk Dispatcher Modal for Group Student PDF Reports (Manual & Auto) */}
      {isGroupDispatchOpen && (
        <WhatsAppBulkDispatcherModal
          isOpen={isGroupDispatchOpen}
          onClose={() => setIsGroupDispatchOpen(false)}
          title={`إرسال تقارير PDF لطلبة مجموعة (${selectedGroupObj?.name || 'المحددة'})`}
          subtitle={`المجموعة: ${selectedGroupObj?.name || ''} · الشهر: ${selectedMonth} · المستلمون: ${groupDispatchQueue.length} طالب`}
          messageType="report"
          items={groupDispatchQueue}
          availableGroups={
            selectedGroupObj ? [{ id: selectedGroupObj.id, name: selectedGroupObj.name }] : []
          }
          onItemsUpdate={(updated) => setGroupDispatchQueue(updated)}
          onDispatchPreparePdf={handlePrepareStudentPdfForDispatch}
        />
      )}

      {exportNotice && (
        <div
          className={`fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[75] px-4 sm:px-5 py-3 rounded-2xl shadow-2xl border flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-200 max-w-[92vw] ${
            exportNotice.type === 'error'
              ? 'bg-red-900 text-white border-red-700/60'
              : 'bg-emerald-900 text-white border-emerald-700/60'
          }`}
        >
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span className="leading-snug">{exportNotice.text}</span>
          {exportNotice.type === 'success' &&
            lastSinglePdfShare &&
            typeof navigator !== 'undefined' &&
            typeof navigator.share === 'function' && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    if (
                      typeof navigator.canShare !== 'function' ||
                      navigator.canShare({ files: [lastSinglePdfShare.file] })
                    ) {
                      await navigator.share({
                        files: [lastSinglePdfShare.file],
                        title: lastSinglePdfShare.fileName,
                        text: lastSinglePdfShare.caption,
                      });
                    }
                  } catch {
                    // Ignore user cancel
                  }
                }}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-extrabold transition"
              >
                <Share2 className="w-3 h-3" />
                <span>مشاركة PDF</span>
              </button>
            )}
        </div>
      )}
    </div>
  );
};
