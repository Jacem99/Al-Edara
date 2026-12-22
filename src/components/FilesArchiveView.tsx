import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Printer,
  Users,
  CreditCard,
  Award,
  CheckSquare,
  Shield,
  Building2,
  MessageSquare,
  Download,
  RefreshCw,
  Check,
  AlertTriangle,
  Layers,
  ExternalLink,
  X,
} from 'lucide-react';
import {
  TeacherSettings,
  Student,
  EducationalCenter,
  EducationalGroup,
  SubjectItem,
  PaymentRecord,
  AttendanceRecord,
  StaffMember,
  WhatsAppLog,
  WhatsAppGroupLink,
} from '../types';
import {
  getStudents,
  getCenters,
  getGroups,
  getSubjects,
  getPayments,
  getAllAttendanceForExport,
  getAllExamGradesForExport,
  ExportExamGradeRow,
  getStaffMembers,
  getWhatsAppLogs,
  getWhatsAppGroupLinks,
} from '../services/dataService';
import { ModernSelect } from './common/ModernSelect';
import { APP_PERMISSIONS } from '../constants/permissions';
import {
  PDF_ISSUER_FOOTER_TEXT,
  printHtmlDocument,
  generatePdfBlobFromHtml,
  sanitizeFileNamePart,
} from '../services/pdfService';
import {
  prepareExportTarget,
  saveExportedFile,
} from '../services/exportFolderService';
import { ExportFolderControl } from './common/ExportFolderControl';
import { sound } from '../services/soundService';

interface FilesArchiveViewProps {
  teacher: TeacherSettings;
}

const MONTHS_AR: Record<string, string> = {
  '01': 'يناير',
  '02': 'فبراير',
  '03': 'مارس',
  '04': 'أبريل',
  '05': 'مايو',
  '06': 'يونيو',
  '07': 'يوليو',
  '08': 'أغسطس',
  '09': 'سبتمبر',
  '10': 'أكتوبر',
  '11': 'نوفمبر',
  '12': 'ديسمبر',
};

const PAYMENT_TYPE_AR: Record<string, string> = {
  monthly: 'اشتراك شهري',
  lesson: 'حصة منفردة',
  booklet: 'مذكرة دراسية',
  other: 'مستحقات أخرى',
};

const HOMEWORK_AR: Record<string, string> = {
  completed: 'مكتمل',
  partial: 'ناقص',
  missing: 'غير محلول',
  none: 'بدون واجب',
};

const DISCOUNT_AR: Record<string, string> = {
  none: 'بدون خصم',
  sibling: 'خصم أخوة',
  special: 'خصم خاص',
  percentage: 'نسبة مئوية (%)',
  fixed: 'مبلغ ثابت',
};

const PERM_LABEL_MAP = new Map(APP_PERMISSIONS.map((p) => [p.key, p.label]));

function escapeHtml(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMonthLabel(monthStr: string): string {
  if (!monthStr || !monthStr.includes('-')) return monthStr || 'كل الشهور';
  const [y, m] = monthStr.split('-');
  const ar = MONTHS_AR[m] || m;
  return `شهر ${Number(m)} (${ar}) ${y}`;
}

export const FilesArchiveView: React.FC<FilesArchiveViewProps> = ({ teacher }) => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [centers, setCenters] = useState<EducationalCenter[]>([]);
  const [groups, setGroups] = useState<EducationalGroup[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [activeStudents, setActiveStudents] = useState<Student[]>([]);
  const [archivedStudents, setArchivedStudents] = useState<Student[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [examGrades, setExamGrades] = useState<ExportExamGradeRow[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [whatsappGroups, setWhatsappGroups] = useState<WhatsAppGroupLink[]>([]);
  const [whatsappLogs, setWhatsappLogs] = useState<WhatsAppLog[]>([]);

  // Shared Filters
  const [selectedCenterId, setSelectedCenterId] = useState<number | ''>('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | ''>('');
  const [selectedMonth, setSelectedMonth] = useState<string>(''); // '' = all months
  const [studentArchiveScope, setStudentArchiveScope] = useState<'all' | 'active' | 'archived'>('all');
  const [exportingPdf, setExportingPdf] = useState(false);

  const [notice, setNotice] = useState<{
    text: string;
    type: 'success' | 'error';
    blockedByIframe?: boolean;
  } | null>(null);

  const showNotice = (
    text: string,
    type: 'success' | 'error' = 'success',
    blockedByIframe?: boolean
  ) => {
    setNotice({ text, type, blockedByIframe });
    if (!blockedByIframe) {
      window.setTimeout(() => {
        setNotice((prev) => (prev?.text === text ? null : prev));
      }, 4000);
    }
  };

  const loadAllData = async (options?: { silent?: boolean }): Promise<boolean> => {
    try {
      if (!options?.silent) {
        setLoading(true);
      }
      const [
        cList,
        gList,
        subList,
        sActive,
        sArchived,
        pList,
        gradesList,
        attList,
        staffList,
        waGroupsList,
        waLogsList,
      ] = await Promise.all([
        getCenters(),
        getGroups(),
        getSubjects(),
        getStudents({
          center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
          group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
          is_archived: 0,
        }),
        getStudents({
          center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
          group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
          is_archived: 1,
        }),
        getPayments({
          center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
          group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
          month: selectedMonth || undefined,
        }),
        getAllExamGradesForExport({
          center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
          group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
          month: selectedMonth || undefined,
        }),
        getAllAttendanceForExport({
          center_id: selectedCenterId ? Number(selectedCenterId) : undefined,
          group_id: selectedGroupId ? Number(selectedGroupId) : undefined,
          month: selectedMonth || undefined,
        }),
        getStaffMembers(),
        getWhatsAppGroupLinks(),
        getWhatsAppLogs(),
      ]);

      setCenters(cList);
      if (cList.length === 1 && Number(selectedCenterId) !== cList[0].id) {
        setSelectedCenterId(cList[0].id);
      }
      setGroups(gList);
      setSubjects(subList);
      setActiveStudents(sActive);
      setArchivedStudents(sArchived);
      setPayments(pList);
      setExamGrades(gradesList);
      setAttendance(attList);
      setStaffMembers(staffList);
      setWhatsappGroups(waGroupsList);
      setWhatsappLogs(waLogsList);
      return true;
    } catch (err: any) {
      console.error('Failed loading files archive data:', err);
      showNotice('تعذر تحميل البيانات: ' + (err?.message || 'حاول ثانية'), 'error');
      return false;
    } finally {
      if (!options?.silent) {
        setLoading(false);
      }
    }
  };

  const handleManualRefresh = async () => {
    if (refreshing || loading) return;
    setRefreshing(true);
    const minSpinDelay = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 850);
    });
    try {
      const [ok] = await Promise.all([loadAllData({ silent: true }), minSpinDelay]);
      if (ok) {
        showNotice('تم تحديث جميع السجلات والبيانات بنجاح');
      }
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAllData();
  }, [selectedCenterId, selectedGroupId, selectedMonth]);

  const displayedStudents = useMemo(() => {
    if (studentArchiveScope === 'active') return activeStudents;
    if (studentArchiveScope === 'archived') return archivedStudents;
    return [...activeStudents, ...archivedStudents];
  }, [activeStudents, archivedStudents, studentArchiveScope]);

  const filteredGroups = useMemo(() => {
    return groups.filter((g) => {
      if (selectedCenterId && g.center_id !== Number(selectedCenterId)) return false;
      if (selectedGroupId && g.id !== Number(selectedGroupId)) return false;
      return true;
    });
  }, [groups, selectedCenterId, selectedGroupId]);

  const totalPaymentsAmount = useMemo(
    () => payments.reduce((sum, p) => sum + (p.amount || 0), 0),
    [payments]
  );

  // Build tabular datasets for Excel and PDF
  const buildStudentsRows = () =>
    displayedStudents.map((s) => ({
      'كود الطالب': s.student_code,
      'اسم الطالب': s.full_name,
      'السنتر التعليمي': s.center_name || '-',
      'المجموعة': s.group_name || '-',
      'المادة': s.group_subject || '-',
      'المرحلة': s.stage,
      'الصف الدراسي': s.grade,
      'واتساب ولي الأمر': s.parent_whatsapp || '-',
      'هاتف الطالب': s.student_phone || '-',
      'تاريخ التسجيل': s.registration_date,
      'الأخوة': s.has_sibling === 1 || s.discount_type === 'sibling' ? 'لديه' : 'ليس لديه',
      'نوع الخصم': DISCOUNT_AR[s.discount_type || 'none'] || s.discount_type || '-',
      'قيمة الخصم': s.discount_value || 0,
      'الحالة': s.is_archived ? 'مؤرشف' : 'نشط',
      'ملاحظات': s.notes || '-',
    }));

  const buildPaymentsRows = () =>
    payments.map((p) => ({
      'رقم الإيصال': p.invoice_number,
      'كود الطالب': p.student_code || '-',
      'اسم الطالب': p.student_name || '-',
      'السنتر التعليمي': p.center_name || '-',
      'المجموعة': p.group_name || '-',
      'نوع السداد': PAYMENT_TYPE_AR[p.payment_type] || p.payment_type,
      'البيان / الشهر': p.associated_period,
      [`المبلغ (${teacher.currency_symbol})`]: p.amount,
      'تاريخ السداد': p.payment_date,
      'الوقت': p.payment_time,
      'ملاحظات': p.notes || '-',
    }));

  const buildGradesRows = () =>
    examGrades.map((g) => {
      const hasScore = g.score !== null && g.score !== undefined && !g.is_absent;
      const pct =
        hasScore && g.max_score > 0
          ? `${Math.round((Number(g.score) / g.max_score) * 100)}%`
          : '-';
      return {
        'الشهر': formatMonthLabel(g.month),
        'الأسبوع': `الأسبوع ${g.week_number}`,
        'اسم الامتحان': g.exam_name,
        'تاريخ الامتحان': g.exam_date,
        'السنتر': g.center_name,
        'المجموعة': g.group_name,
        'كود الطالب': g.student_code,
        'اسم الطالب': g.student_name,
        'الحالة': g.is_no_exam ? 'لا يوجد امتحان' : hasScore ? 'حاضر (أدى الامتحان)' : 'غائب (لم يؤدِّ)',
        'الدرجة': hasScore ? g.score : '-',
        'الدرجة النهائية': g.max_score,
        'النسبة المئوية': pct,
        'ملاحظات': g.notes || '-',
      };
    });

  const buildAttendanceRows = () =>
    attendance.map((a) => ({
      'التاريخ': a.lesson_date,
      'الوقت': a.attendance_time,
      'كود الطالب': a.student_code || '-',
      'اسم الطالب': a.student_name || '-',
      'السنتر': a.center_name || '-',
      'المجموعة': a.group_name || '-',
      'حالة الحضور': a.status === 'present' ? 'حاضر' : 'غائب',
      'حالة الواجب': HOMEWORK_AR[a.homework_status] || a.homework_status,
      'ملاحظات المعلم': a.teacher_notes || '-',
    }));

  const buildStaffRows = () =>
    staffMembers.map((m) => ({
      'القسم / فريق العمل': m.department,
      'اسم المسؤول': m.member_name,
      'رقم الهاتف / الواتساب': m.phone,
      'الصلاحيات المتاحة': (m.permissions || [])
        .map((k) => PERM_LABEL_MAP.get(k as any) || k)
        .join(' ، ') || '-',
      'ملاحظات': m.notes || '-',
      'تاريخ الإضافة': m.created_at || '-',
    }));

  const buildCentersGroupsRows = () =>
    filteredGroups.map((g) => {
      const daysFormatted =
        Array.isArray(g.lesson_days) && g.lesson_days.length > 0
          ? g.lesson_days
              .map((d) => {
                const slot = g.day_schedules?.[d];
                return slot ? `${d} (${slot.start_time} - ${slot.end_time})` : d;
              })
              .join(' ، ')
          : '-';
      return {
        'السنتر التعليمي': g.center_name || '-',
        'اسم المجموعة': g.name,
        'المادة': g.subject || '-',
        'المرحلة': g.stage,
        'الصف': g.grade,
        'أيام ومواعيد الحصص': daysFormatted,
        'عدد الأيام أسبوعياً': g.weekly_days_count || 1,
        'عدد الساعات': g.hours_count || 1,
        'موعد البدء الأساسي': g.start_time || '-',
        'موعد الانتهاء الأساسي': g.end_time || '-',
        [`سعر الحصة (${teacher.currency_symbol})`]: g.price_per_lesson || 0,
        [`الاشتراك الشهري (${teacher.currency_symbol})`]: g.monthly_price || 0,
        'عدد الطلاب المقيدين': g.student_count || 0,
      };
    });

  const buildSubjectsRows = () =>
    subjects.map((sub) => ({
      'اسم المادة': sub.name,
      'المرحلة': sub.stage || 'عامة',
      'ملاحظات': sub.notes || '-',
    }));

  const buildWhatsAppRows = () => {
    const groupItems = whatsappGroups.map((wg) => ({
      'النوع': 'رابط جروب واتساب',
      'الاسم / المستلم': wg.group_name,
      'الرابط / الرقم': wg.group_link,
      'الحالة / الملاحظات': wg.notes || '-',
      'التاريخ': wg.created_at || '-',
    }));
    const logItems = whatsappLogs.map((wl) => ({
      'النوع': `رسالة (${wl.message_type})`,
      'الاسم / المستلم': wl.recipient_name,
      'الرابط / الرقم': wl.phone_number,
      'الحالة / الملاحظات': wl.message_content,
      'التاريخ': wl.created_at,
    }));
    return [...groupItems, ...logItems];
  };

  // Helper: convert array of objects to RTL Excel worksheet with auto column widths
  const appendSheet = (
    wb: XLSX.WorkBook,
    sheetName: string,
    rows: Record<string, any>[]
  ) => {
    const safeRows = rows.length > 0 ? rows : [{ 'تنبيه': 'لا توجد بيانات مسجلة في هذا القسم' }];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    ws['!views'] = [{ rightToLeft: true }];

    const keys = Object.keys(safeRows[0]);
    ws['!cols'] = keys.map((k) => {
      const maxLen = Math.max(
        k.length,
        ...safeRows.map((r) => String(r[k] ?? '').length)
      );
      return { wch: Math.min(Math.max(maxLen + 4, 12), 45) };
    });

    const cleanSheetName = sheetName.slice(0, 31).replace(/[\\/*?:[\]]/g, '-');
    XLSX.utils.book_append_sheet(wb, ws, cleanSheetName);
  };

  const exportWorkbookToSelectedFolder = async (
    buildWorkbook: () => XLSX.WorkBook,
    filename: string,
    successLabel: string
  ) => {
    const target = await prepareExportTarget({
      forcePrompt: true,
      suggestedFileName: filename,
    });
    if (target.status === 'cancelled') return;

    const wb = buildWorkbook();
    const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbOut], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const res = await saveExportedFile(blob, filename, { target });
    if (res.cancelled) return;
    if (res.saved) {
      if (target.status === 'download_fallback' && target.blockedByIframe) {
        showNotice(
          `وضع المعاينة الحالي يمنع المتصفح من فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ${successLabel}. افتح البرنامج في نافذة مستقلة لاختيار المجلد مباشرة.`,
          'success',
          true
        );
      } else {
        showNotice(
          res.folderName
            ? `تم حفظ ${successLabel} داخل مجلد "${res.folderName}" بنجاح!`
            : `تم تحميل ${successLabel} بنجاح!`
        );
      }
    }
  };

  const exportSingleExcel = async (
    filePrefix: string,
    sheetName: string,
    rows: Record<string, any>[]
  ) => {
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      await exportWorkbookToSelectedFolder(
        () => {
          const wb = XLSX.utils.book_new();
          wb.Workbook = { Views: [{ RTL: true }] };
          appendSheet(wb, sheetName, rows);
          return wb;
        },
        `${filePrefix}_${dateTag}.xlsx`,
        `ملف Excel (${sheetName})`
      );
    } catch (err: any) {
      showNotice('تعذر تصدير ملف Excel: ' + (err?.message || 'حاول ثانية'), 'error');
    }
  };

  const exportAllSectionsExcel = async () => {
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      await exportWorkbookToSelectedFolder(
        () => {
          const wb = XLSX.utils.book_new();
          wb.Workbook = { Views: [{ RTL: true }] };
          appendSheet(wb, 'الطلاب', buildStudentsRows());
          appendSheet(wb, 'الماليات والإيصالات', buildPaymentsRows());
          appendSheet(wb, 'درجات كل الشهور', buildGradesRows());
          appendSheet(wb, 'الحضور والغياب', buildAttendanceRows());
          appendSheet(wb, 'فريق العمل', buildStaffRows());
          appendSheet(wb, 'المراكز والمجموعات', buildCentersGroupsRows());
          appendSheet(wb, 'المواد الدراسية', buildSubjectsRows());
          appendSheet(wb, 'سجل وجروبات الواتساب', buildWhatsAppRows());
          return wb;
        },
        `ملف_البرنامج_الشامل_${dateTag}.xlsx`,
        'ملف Excel الشامل لجميع أقسام البرنامج'
      );
    } catch (err: any) {
      showNotice('تعذر تصدير الملف الشامل: ' + (err?.message || 'حاول ثانية'), 'error');
    }
  };

  // Helper: render HTML table section for PDF print
  const renderHtmlTableSection = (
    sectionTitle: string,
    rows: Record<string, any>[],
    summaryNote?: string
  ): string => {
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    return `
      <div class="print-card" style="page-break-inside: auto;">
        <div class="header-box" style="margin-bottom: 12px; padding-bottom: 10px;">
          <div>
            <h2 class="brand-title" style="font-size: 16px;">${escapeHtml(sectionTitle)}</h2>
            <div class="sub-brand">${escapeHtml(teacher.teacher_name)} · ${escapeHtml(teacher.subject_name)}</div>
          </div>
          <div style="text-align: left;">
            <div class="invoice-tag" style="font-size: 12px;">عدد السجلات: ${rows.length}</div>
            ${summaryNote ? `<div style="font-size: 11px; color: #0f766e; font-weight: 700; margin-top: 4px;">${escapeHtml(summaryNote)}</div>` : ''}
          </div>
        </div>
        ${
          rows.length === 0
            ? `<div style="text-align: center; padding: 20px; color: #64748b;">لا توجد بيانات مسجلة في هذا القسم بحسب الفلتر المحدد.</div>`
            : `<table style="font-size: 11px;">
                <thead>
                  <tr>
                    ${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${rows
                    .map(
                      (r) =>
                        `<tr>${headers
                          .map((h) => `<td>${escapeHtml(r[h])}</td>`)
                          .join('')}</tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
        }
      </div>
    `;
  };

  const printSinglePdf = async (
    title: string,
    rows: Record<string, any>[],
    summaryNote?: string
  ) => {
    const filename = `${sanitizeFileNamePart(title)}_${new Date().toISOString().slice(0, 10)}.pdf`;
    const target = await prepareExportTarget({
      forcePrompt: true,
      suggestedFileName: filename,
    });
    if (target.status === 'cancelled') return;

    const filterInfo = [
      selectedCenterId
        ? `السنتر: ${centers.find((c) => c.id === Number(selectedCenterId))?.name || ''}`
        : 'جميع السناتر',
      selectedGroupId
        ? `المجموعة: ${groups.find((g) => g.id === Number(selectedGroupId))?.name || ''}`
        : 'جميع المجموعات',
      selectedMonth ? `الشهر: ${formatMonthLabel(selectedMonth)}` : 'كل الشهور',
    ].join(' · ');

    const html = `
      <div style="margin-bottom: 12px; font-size: 11px; color: #475569; background: #f8fafc; padding: 8px 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
        <strong>نطاق التقرير:</strong> ${escapeHtml(filterInfo)} · <strong>تاريخ الطباعة:</strong> ${new Date().toISOString().slice(0, 10)}
      </div>
      ${renderHtmlTableSection(title, rows, summaryNote)}
      <div class="watermark">${PDF_ISSUER_FOOTER_TEXT}</div>
    `;

    try {
      setExportingPdf(true);
      const blob = await generatePdfBlobFromHtml(title, html);
      const res = await saveExportedFile(blob, filename, { target });
      if (res.saved) {
        if (target.status === 'download_fallback' && target.blockedByIframe) {
          showNotice(
            `وضع المعاينة الحالي يمنع المتصفح من فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف PDF (${title}). افتح البرنامج في نافذة مستقلة لاختيار المجلد مباشرة.`,
            'success',
            true
          );
        } else {
          showNotice(
            res.folderName
              ? `تم تصدير ملف PDF (${title}) داخل مجلد "${res.folderName}" بنجاح!`
              : `تم تصدير ملف PDF (${title}) بنجاح!`
          );
        }
      }
    } catch (err) {
      console.error('Archive PDF generation failed, falling back to print:', err);
      printHtmlDocument(title, html);
    } finally {
      setExportingPdf(false);
    }
  };

  const printAllSectionsPdf = async () => {
    const filename = `تقرير_البرنامج_الشامل_${new Date().toISOString().slice(0, 10)}.pdf`;
    const target = await prepareExportTarget({
      forcePrompt: true,
      suggestedFileName: filename,
    });
    if (target.status === 'cancelled') return;

    const studentRows = buildStudentsRows();
    const paymentRows = buildPaymentsRows();
    const gradeRows = buildGradesRows();
    const attendanceRows = buildAttendanceRows();
    const staffRows = buildStaffRows();
    const groupRows = buildCentersGroupsRows();
    const subjectRows = buildSubjectsRows();
    const waRows = buildWhatsAppRows();

    const html = `
      <div class="print-card">
        <div class="header-box">
          <div>
            <h1 class="brand-title">الأرشيف الشامل لجميع أقسام البرنامج</h1>
            <div class="sub-brand">${escapeHtml(teacher.teacher_name)} (${escapeHtml(teacher.subject_name)}) · هاتف: ${escapeHtml(teacher.phone)}</div>
          </div>
          <div style="text-align: left;">
            <div class="invoice-tag">تقرير كامل - كل الأقسام</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 6px;">التاريخ: ${new Date().toISOString().slice(0, 10)}</div>
          </div>
        </div>
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; font-size: 11px;">
          <div style="background:#f8fafc;padding:8px;border-radius:8px;border:1px solid #e2e8f0;">الطلاب: <strong>${studentRows.length}</strong></div>
          <div style="background:#f8fafc;padding:8px;border-radius:8px;border:1px solid #e2e8f0;">الماليات: <strong>${totalPaymentsAmount.toLocaleString()} ${escapeHtml(teacher.currency_symbol)}</strong></div>
          <div style="background:#f8fafc;padding:8px;border-radius:8px;border:1px solid #e2e8f0;">سجلات الدرجات: <strong>${gradeRows.length}</strong></div>
          <div style="background:#f8fafc;padding:8px;border-radius:8px;border:1px solid #e2e8f0;">فريق العمل: <strong>${staffRows.length}</strong></div>
        </div>
      </div>
      ${renderHtmlTableSection('1. بيانات الطلاب', studentRows)}
      ${renderHtmlTableSection('2. الماليات وإيصالات السداد', paymentRows, `الإجمالي: ${totalPaymentsAmount.toLocaleString()} ${teacher.currency_symbol}`)}
      ${renderHtmlTableSection('3. درجات الطلاب على مدار الشهور', gradeRows)}
      ${renderHtmlTableSection('4. سجلات الحضور والغياب', attendanceRows)}
      ${renderHtmlTableSection('5. بيانات فريق العمل والصلاحيات', staffRows)}
      ${renderHtmlTableSection('6. المراكز والمجموعات الدراسية', groupRows)}
      ${renderHtmlTableSection('7. المواد الدراسية', subjectRows)}
      ${renderHtmlTableSection('8. جروبات وسجل الواتساب', waRows)}
      <div class="watermark">${PDF_ISSUER_FOOTER_TEXT}</div>
    `;

    try {
      setExportingPdf(true);
      const blob = await generatePdfBlobFromHtml('تقرير_البرنامج_الشامل', html);
      const res = await saveExportedFile(blob, filename, { target });
      if (res.saved) {
        if (target.status === 'download_fallback' && target.blockedByIframe) {
          showNotice(
            'وضع المعاينة الحالي يمنع المتصفح من فتح مجلدات الجهاز مباشرة، لذا تم تنزيل ملف PDF الشامل. افتح البرنامج في نافذة مستقلة لاختيار المجلد مباشرة.',
            'success',
            true
          );
        } else {
          showNotice(
            res.folderName
              ? `تم تصدير ملف PDF الشامل داخل مجلد "${res.folderName}" بنجاح!`
              : 'تم تصدير ملف PDF الشامل لكل الأقسام بنجاح!'
          );
        }
      }
    } catch (err) {
      console.error('Master PDF generation failed, falling back to print:', err);
      printHtmlDocument('تقرير_البرنامج_الشامل', html);
    } finally {
      setExportingPdf(false);
    }
  };

  const sectionCards = [
    {
      id: 'students',
      title: 'بيانات الطلاب',
      subtitle: 'الأسماء، الأكواد، السناتر، المجموعات، الهواتف، والخصومات',
      countLabel: `${displayedStudents.length} طالب`,
      extraBadge: `نشط: ${activeStudents.length} · مؤرشف: ${archivedStudents.length}`,
      icon: Users,
      accent: 'text-teal-700 bg-teal-50 dark:bg-teal-950/60 dark:text-teal-300',
      onPdf: () => printSinglePdf('سجل بيانات الطلاب', buildStudentsRows()),
      onExcel: () => exportSingleExcel('بيانات_الطلاب', 'الطلاب', buildStudentsRows()),
    },
    {
      id: 'payments',
      title: 'الماليات وإيصالات السداد',
      subtitle: 'جميع الفواتير، الاشتراكات الشهرية، الحصص، المذكرات والإيرادات',
      countLabel: `${payments.length} إيصال`,
      extraBadge: `الإجمالي: ${totalPaymentsAmount.toLocaleString()} ${teacher.currency_symbol}`,
      icon: CreditCard,
      accent: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-300',
      onPdf: () =>
        printSinglePdf(
          'سجل الماليات وإيصالات السداد',
          buildPaymentsRows(),
          `إجمالي المحصلات: ${totalPaymentsAmount.toLocaleString()} ${teacher.currency_symbol}`
        ),
      onExcel: () => exportSingleExcel('الماليات_والإيصالات', 'الماليات والإيصالات', buildPaymentsRows()),
    },
    {
      id: 'grades',
      title: 'درجات كل الطلاب (على مدار كل الشهور)',
      subtitle: 'جميع الامتحانات الأسبوعية والشهرية ودرجات الطلاب وحالات الغياب',
      countLabel: `${examGrades.length} سجل درجة`,
      extraBadge: selectedMonth ? formatMonthLabel(selectedMonth) : 'كل الشهور المتاحة',
      icon: Award,
      accent: 'text-blue-700 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-300',
      onPdf: () => printSinglePdf('سجل درجات الطلاب عبر كل الشهور', buildGradesRows()),
      onExcel: () => exportSingleExcel('درجات_الطلاب_كل_الشهور', 'درجات كل الشهور', buildGradesRows()),
    },
    {
      id: 'attendance',
      title: 'سجلات الحضور والغياب',
      subtitle: 'حالة حضور كل طالب وتاريخ الحصة وحالة الواجب والملاحظات',
      countLabel: `${attendance.length} سجل حضور`,
      extraBadge: `حاضر: ${attendance.filter((a) => a.status === 'present').length} · غائب: ${attendance.filter((a) => a.status === 'absent').length}`,
      icon: CheckSquare,
      accent: 'text-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-300',
      onPdf: () => printSinglePdf('سجل الحضور والغياب', buildAttendanceRows()),
      onExcel: () => exportSingleExcel('الحضور_والغياب', 'الحضور والغياب', buildAttendanceRows()),
    },
    {
      id: 'staff',
      title: 'بيانات فريق العمل والصلاحيات',
      subtitle: 'الأقسام، أسماء المسؤولين، أرقام الهواتف، والصلاحيات الممنوحة',
      countLabel: `${staffMembers.length} قسم / فريق`,
      extraBadge: 'كامل فرق العمل المسجلة',
      icon: Shield,
      accent: 'text-cyan-700 bg-cyan-50 dark:bg-cyan-950/60 dark:text-cyan-300',
      onPdf: () => printSinglePdf('بيانات فريق العمل والصلاحيات', buildStaffRows()),
      onExcel: () => exportSingleExcel('فريق_العمل_والصلاحيات', 'فريق العمل', buildStaffRows()),
    },
    {
      id: 'centers',
      title: 'المراكز والمجموعات والمواد',
      subtitle: 'السناتر التعليمية، المجموعات، المواعيد، الأسعار، والمواد الدراسية',
      countLabel: `${filteredGroups.length} مجموعة`,
      extraBadge: `السناتر: ${centers.length} · المواد: ${subjects.length}`,
      icon: Building2,
      accent: 'text-purple-700 bg-purple-50 dark:bg-purple-950/60 dark:text-purple-300',
      onPdf: () =>
        printSinglePdf(
          'المراكز والمجموعات الدراسية',
          buildCentersGroupsRows(),
          `المواد الدراسية (${subjects.length}): ${subjects.map((s) => s.name).join(' ، ')}`
        ),
      onExcel: async () => {
        try {
          const dateTag = new Date().toISOString().slice(0, 10);
          await exportWorkbookToSelectedFolder(
            () => {
              const wb = XLSX.utils.book_new();
              wb.Workbook = { Views: [{ RTL: true }] };
              appendSheet(wb, 'المراكز والمجموعات', buildCentersGroupsRows());
              appendSheet(wb, 'المواد الدراسية', buildSubjectsRows());
              return wb;
            },
            `المراكز_والمجموعات_والمواد_${dateTag}.xlsx`,
            'ملف Excel للمراكز والمجموعات والمواد'
          );
        } catch (err: any) {
          showNotice('تعذر تصدير الملف: ' + (err?.message || 'حاول ثانية'), 'error');
        }
      },
    },
    {
      id: 'whatsapp',
      title: 'جروبات وسجل رسائل الواتساب',
      subtitle: 'روابط الجروبات المحفوظة وسجل الإشعارات المرسلة للطلاب وأولياء الأمور',
      countLabel: `${whatsappGroups.length + whatsappLogs.length} سجل`,
      extraBadge: `جروبات: ${whatsappGroups.length} · رسائل: ${whatsappLogs.length}`,
      icon: MessageSquare,
      accent: 'text-amber-700 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-300',
      onPdf: () => printSinglePdf('جروبات وسجل رسائل الواتساب', buildWhatsAppRows()),
      onExcel: () => exportSingleExcel('سجل_وجروبات_الواتساب', 'سجل وجروبات الواتساب', buildWhatsAppRows()),
    },
  ];

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-8 text-right">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              قسم الملفات والطباعة الشاملة
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              طباعة وتصدير جميع بيانات وتخزين أقسام البرنامج بصيغة <strong>PDF</strong> أو ملف{' '}
              <strong>Excel (.xlsx)</strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={loading || refreshing}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition active:scale-95 disabled:opacity-75"
        >
          <RefreshCw
            className={`w-4 h-4 ${
              loading || refreshing ? 'animate-spin text-teal-600 dark:text-teal-400' : ''
            }`}
          />
          <span>{refreshing ? 'جاري التحديث...' : 'تحديث السجلات'}</span>
        </button>
      </div>

      {/* User-Selected Export Folder Bar */}
      <ExportFolderControl />

      {/* Filters Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <label className="block text-[11px] font-bold text-slate-500 mb-1">
            تصفية حسب السنتر:
          </label>
          <ModernSelect
            title="تصفية حسب السنتر"
            value={String(selectedCenterId)}
            onChange={(val) => {
              setSelectedCenterId(val ? Number(val) : '');
              setSelectedGroupId('');
            }}
            triggerClassName="bg-white dark:bg-slate-800"
            options={[
              { value: '', label: 'جميع السناتر' },
              ...centers.map((c) => ({ value: String(c.id), label: c.name })),
            ]}
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 mb-1">
            تصفية حسب المجموعة:
          </label>
          <ModernSelect
            title="تصفية حسب المجموعة"
            value={String(selectedGroupId)}
            onChange={(val) => setSelectedGroupId(val ? Number(val) : '')}
            triggerClassName="bg-white dark:bg-slate-800"
            options={[
              { value: '', label: 'جميع المجموعات' },
              ...groups
                .filter((g) => !selectedCenterId || g.center_id === Number(selectedCenterId))
                .map((g) => ({
                  value: String(g.id),
                  label: `${g.name} (${g.grade})`,
                })),
            ]}
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 mb-1">
            نطاق الشهور (للدرجات والماليات والحضور):
          </label>
          <div className="flex items-center gap-1.5">
            <ModernSelect
              className="flex-1 min-w-0"
              title="نطاق الشهور"
              layout="grid"
              value={selectedMonth}
              onChange={(val) => setSelectedMonth(val)}
              triggerClassName="bg-white dark:bg-slate-800"
              options={(() => {
                const names = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
                const cy = new Date().getFullYear();
                return [
                  { value: '', label: 'كل الشهور' },
                  ...[cy - 1, cy].flatMap((year) =>
                    names.map((name, idx) => ({
                      value: `${year}-${String(idx + 1).padStart(2, '0')}`,
                      label: `${name} ${year}`,
                      group: `سنة ${year}`,
                    }))
                  ),
                ];
              })()}
            />
            {selectedMonth && (
              <button
                type="button"
                onClick={() => setSelectedMonth('')}
                className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 shrink-0"
              >
                الكل
              </button>
            )}
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 mb-1">
            حالة الطلاب عند التصدير:
          </label>
          <ModernSelect
            title="حالة الطلاب عند التصدير"
            value={studentArchiveScope}
            onChange={(val) => setStudentArchiveScope(val as 'all' | 'active' | 'archived')}
            triggerClassName="bg-white dark:bg-slate-800"
            options={[
              { value: 'all', label: 'جميع الطلاب (النشطون + المؤرشفون)' },
              { value: 'active', label: 'الطلاب النشطون فقط' },
              { value: 'archived', label: 'الطلاب المؤرشفون فقط' },
            ]}
          />
        </div>
      </div>

      {/* Master Full-Program Export Banner */}
      <div className="rounded-3xl bg-gradient-to-l from-teal-800 to-emerald-900 text-white p-5 sm:p-6 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <Layers className="w-6 h-6 text-teal-100" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold">
              تصدير وطباعة كل أقسام البرنامج دفعة واحدة
            </h2>
            <p className="text-xs text-teal-100 mt-1">
              يشمل جميع الطلاب، الماليات، درجات الطلاب لكل الشهور، الحضور، فريق العمل، المجموعات، والمواد في ملف واحد.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={exportAllSectionsExcel}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-emerald-900 hover:bg-emerald-50 font-extrabold text-xs shadow-sm active:scale-95 transition disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>تحميل Excel شامل (.xlsx)</span>
          </button>
          <button
            type="button"
            disabled={loading || exportingPdf}
            onClick={printAllSectionsPdf}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-950/60 hover:bg-teal-950/80 border border-white/25 text-white font-extrabold text-xs shadow-sm active:scale-95 transition disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>{exportingPdf ? 'جاري التصدير...' : 'تصدير PDF شامل للمجلد'}</span>
          </button>
        </div>
      </div>

      {/* Individual Section Export Cards */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-slate-500">
          جاري تجميع بيانات جميع أقسام البرنامج...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sectionCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.id}
                className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm hover:border-teal-500/70 transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${card.accent}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold tabular-nums">
                      {card.countLabel}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      {card.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {card.subtitle}
                    </p>
                  </div>

                  <div className="text-[11px] font-bold text-teal-700 dark:text-teal-400 bg-teal-50/70 dark:bg-teal-950/40 px-3 py-1.5 rounded-xl border border-teal-100 dark:border-teal-900/50">
                    {card.extraBadge}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={card.onPdf}
                    className="py-2.5 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4" />
                    <span>تصدير PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={card.onExcel}
                    className="py-2.5 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>ملف Excel</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Toast Notification */}
      {notice && (
        <div
          className={`fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[70] max-w-lg w-[calc(100%-2rem)] sm:w-auto px-4 py-3 rounded-2xl shadow-2xl border flex flex-wrap items-center justify-between gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-200 ${
            notice.type === 'error'
              ? 'bg-red-900 text-white border-red-700/60'
              : notice.blockedByIframe
              ? 'bg-amber-900 text-white border-amber-700/60'
              : 'bg-emerald-900 text-white border-emerald-700/60'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {notice.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-red-300 shrink-0" />
            ) : (
              <Check className="w-4 h-4 text-emerald-400 stroke-[3] shrink-0" />
            )}
            <span className="leading-relaxed">{notice.text}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {notice.blockedByIframe && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-[11px] transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح في نافذة مستقلة</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-1 rounded-lg opacity-70 hover:opacity-100"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
