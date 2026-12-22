/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Al-Edara Offline PDF and Document Printing Service
 * Generates beautiful, RTL Arabic documents offline
 */

import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { PaymentRecord, Student, TeacherSettings, Exam, ExamGrade } from '../types';
import { sound } from './soundService';
import { isCapacitorNativeApp, saveExportedBlobNatively } from './nativeStorage';
import { showAppAlert, showAppToast } from './appDialogService';
import {
  formatLateMinutesLabel,
  getAttendanceStructuredDetails,
  getHomeworkLabel,
  summarizeStudentAttendanceNotes,
} from '../constants/attendanceNotes';

function escapePdfHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const PDF_ISSUER_FOOTER_TEXT = 'صدر من منظمة MK - المنظمة التابعة لمستر مصطفى خليل';

export function sanitizeFileNamePart(name: string): string {
  return (name || '').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
}

export function formatStudentReportFileName(
  groupName?: string | null,
  studentName?: string | null
): string {
  const g = sanitizeFileNamePart(groupName || 'بدون مجموعة');
  const s = sanitizeFileNamePart(studentName || 'طالب');
  return `${g} - ${s}`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (isCapacitorNativeApp()) {
    void saveExportedBlobNatively(blob, filename, { shareAfterSave: true }).catch((err) => {
      console.error('Native Android file save failed:', err);
    });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      document.body.removeChild(a);
    } catch {
      // ignore
    }
    URL.revokeObjectURL(url);
  }, 1500);
}

export async function generatePdfBlobFromHtml(
  title: string,
  htmlContent: string
): Promise<Blob> {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-99999px';
  iframe.style.top = '0';
  iframe.style.width = '794px';
  iframe.style.height = '1200px';
  iframe.style.border = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      throw new Error('تعذر تهيئة مستند PDF');
    }

    const wrapped = getStyledHtmlWrapper(title, htmlContent).replace(
      '</style>',
      'body { padding: 16px; width: 794px; box-sizing: border-box; }\n  </style>'
    );

    doc.open();
    doc.write(wrapped);
    doc.close();

    // Wait briefly for fonts/layout (with timeout cap so offline mode stays fast)
    await Promise.race([
      doc.fonts?.ready || Promise.resolve(),
      new Promise((resolve) => setTimeout(resolve, 650)),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 120));

    const targetEl = doc.body;
    const fullHeight = Math.max(targetEl.scrollHeight, doc.documentElement.scrollHeight, 600);
    iframe.style.height = `${fullHeight + 32}px`;

    const canvas = await html2canvas(targetEl, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      width: 794,
      windowWidth: 794,
      height: fullHeight,
      windowHeight: fullHeight,
      logging: false,
    });

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageWidthMm = 210;
    const pageHeightMm = 297;
    const marginMm = 8;
    const contentWidthMm = pageWidthMm - marginMm * 2;
    const contentHeightMm = pageHeightMm - marginMm * 2;
    const pxPerMm = canvas.width / contentWidthMm;
    const pageSliceHeightPx = Math.floor(contentHeightMm * pxPerMm);

    let yOffset = 0;
    let pageIndex = 0;
    while (yOffset < canvas.height) {
      const sliceHeight = Math.min(pageSliceHeightPx, canvas.height - yOffset);
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = sliceHeight;
      const ctx = sliceCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        ctx.drawImage(
          canvas,
          0,
          yOffset,
          canvas.width,
          sliceHeight,
          0,
          0,
          canvas.width,
          sliceHeight
        );
      }

      const sliceDataUrl = sliceCanvas.toDataURL('image/jpeg', 0.92);
      const sliceHeightMm = (sliceHeight / canvas.width) * contentWidthMm;

      if (pageIndex > 0) {
        pdf.addPage();
      }
      pdf.addImage(sliceDataUrl, 'JPEG', marginMm, marginMm, contentWidthMm, sliceHeightMm);

      yOffset += sliceHeight;
      pageIndex++;
    }

    return pdf.output('blob');
  } finally {
    try {
      document.body.removeChild(iframe);
    } catch {
      // ignore
    }
  }
}

function buildLocalCairoFontCss(): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  const weights = [400, 500, 600, 700, 800];
  const rules: string[] = [];
  for (const w of weights) {
    rules.push(
      `@font-face { font-family: 'Cairo'; font-style: normal; font-weight: ${w}; font-display: block; src: url('${origin}/fonts/cairo-arabic-${w}-normal.woff2') format('woff2'); unicode-range: U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC; }`
    );
    rules.push(
      `@font-face { font-family: 'Cairo'; font-style: normal; font-weight: ${w}; font-display: block; src: url('${origin}/fonts/cairo-latin-${w}-normal.woff2') format('woff2'); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }`
    );
  }
  return rules.join('\n    ');
}

export function printHtmlDocument(title: string, htmlContent: string) {
  sound.playEvent('print');

  if (isCapacitorNativeApp()) {
    const filename = `${sanitizeFileNamePart(title) || 'document'}.pdf`;
    showAppToast('جاري تجهيز ملف PDF للمشاركة أو الطباعة...', 'info', 2500);
    void generatePdfBlobFromHtml(title, htmlContent)
      .then((blob) =>
        saveExportedBlobNatively(blob, filename, { shareAfterSave: true })
      )
      .then(() => {
        showAppToast(`تم حفظ ومشاركة "${filename}" بنجاح.`, 'success');
      })
      .catch((err) => {
        console.error('Native Android PDF export failed:', err);
        void showAppAlert(
          'تعذر تجهيز ملف PDF على الجهاز. يرجى المحاولة مرة أخرى.',
          { title: 'خطأ في تصدير PDF', variant: 'error' }
        );
      });
    return;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    // Fallback if popup blocked: inject an iframe to print
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(getStyledHtmlWrapper(title, htmlContent));
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => document.body.removeChild(iframe), 1000);
      }, 300);
    }
    return;
  }

  printWindow.document.open();
  printWindow.document.write(getStyledHtmlWrapper(title, htmlContent));
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
  }, 400);
}

export function getStyledHtmlWrapper(title: string, bodyContent: string): string {
  const localFontCss = buildLocalCairoFontCss();
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <title>${title}</title>
  <style>
    ${localFontCss}
    @page {
      size: A4;
      margin: 15mm;
    }
    body {
      font-family: 'Cairo', system-ui, sans-serif;
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #ffffff;
      line-height: 1.5;
      font-size: 13px;
    }
    .print-card {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 24px;
      margin-bottom: 20px;
    }
    .header-box {
      border-bottom: 2px solid #0f766e;
      padding-bottom: 16px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .brand-title {
      font-size: 20px;
      font-weight: 800;
      color: #0f766e;
      margin: 0;
    }
    .sub-brand {
      font-size: 13px;
      color: #64748b;
      margin-top: 4px;
    }
    .invoice-tag {
      background: #f0fdfa;
      border: 1px solid #ccfbf1;
      color: #0f766e;
      font-size: 14px;
      font-weight: 700;
      padding: 6px 14px;
      border-radius: 8px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
    }
    th, td {
      border: 1px solid #e2e8f0;
      padding: 8px 12px;
      text-align: right;
    }
    th {
      background-color: #f8fafc;
      color: #475569;
      font-weight: 700;
      font-size: 12px;
    }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
    }
    .badge-present { background: #dcfce7; color: #15803d; }
    .badge-absent { background: #fee2e2; color: #b91c1c; }
    .badge-paid { background: #dbeafe; color: #1e40af; }
    .footer-note {
      margin-top: 24px;
      padding-top: 12px;
      border-top: 1px dashed #cbd5e1;
      font-size: 11px;
      color: #64748b;
      text-align: center;
    }
    .watermark {
      text-align: center;
      margin-top: 30px;
      font-size: 11px;
      color: #94a3b8;
    }
    .mk-page-watermark {
      text-align: center;
      margin-top: 24px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.35em;
      color: #94a3b8;
      user-select: none;
    }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  ${bodyContent}
  <div class="mk-page-watermark">MK HOUSE</div>
</body>
</html>`;
}

/**
 * Generates Printable HTML Invoice for a Payment
 */
export function generateInvoiceHtml(
  payment: PaymentRecord,
  teacher: TeacherSettings
): string {
  const paymentTypeLabels: Record<string, string> = {
    lesson: 'سداد حصة منفردة',
    monthly: 'اشتراك شهري كامل',
    booklet: 'مذكرة دراسية وبنك أسئلة',
    other: 'رسوم ومستحقات إضافية',
  };

  return `
    <div class="print-card">
      <div class="header-box">
        <div>
          <h1 class="brand-title">إيصال سداد مالي إلكتروني</h1>
          <div class="sub-brand">نظام الإدارة - ${teacher.teacher_name} (${teacher.subject_name})</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">هاتف التواصل: ${teacher.phone}</div>
        </div>
        <div style="text-align: left;">
          <div class="invoice-tag">${payment.invoice_number}</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 6px;">تاريخ السداد: ${payment.payment_date} (${payment.payment_time})</div>
        </div>
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px;">
        <div style="background: #f8fafc; padding: 12px; border-radius: 8px;">
          <div style="font-size: 11px; color: #64748b;">بيانات الطالب:</div>
          <div style="font-size: 15px; font-weight: 700; color: #0f172a; margin-top: 2px;">${payment.student_name}</div>
          <div style="font-size: 12px; color: #334155;">كود الطالب: <strong style="color: #0f766e;">#${payment.student_code}</strong></div>
        </div>
        <div style="background: #f8fafc; padding: 12px; border-radius: 8px;">
          <div style="font-size: 11px; color: #64748b;">المجموعة والسنتر:</div>
          <div style="font-size: 14px; font-weight: 700; color: #0f172a; margin-top: 2px;">${payment.group_name}</div>
          <div style="font-size: 12px; color: #334155;">المركز التعليمي: <strong>${payment.center_name}</strong></div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>بيان السداد</th>
            <th>الفترة / الحصة المرتبطة</th>
            <th>ملاحظات</th>
            <th style="text-align: left;">المبلغ المسدد</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <strong style="font-size: 14px;">${paymentTypeLabels[payment.payment_type] || payment.payment_type}</strong>
            </td>
            <td>${payment.associated_period || 'الحصة الحالية'}</td>
            <td>${payment.notes || 'سداد معتمد بالكامل'}</td>
            <td style="text-align: left; font-size: 16px; font-weight: 800; color: #0f766e;">
              ${payment.amount} ${teacher.currency_symbol || 'ج.م'}
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr style="background: #f0fdfa;">
            <td colspan="3" style="text-align: right; font-weight: 700; font-size: 14px;">الإجمالي المسدد نقداً:</td>
            <td style="text-align: left; font-weight: 800; font-size: 18px; color: #0f766e;">
              ${payment.amount} ${teacher.currency_symbol || 'ج.م'}
            </td>
          </tr>
        </tfoot>
      </table>

      <div class="footer-note">
        ${teacher.invoice_footer || 'شكراً لتعاونكم وثقتكم بنا. تم استلام المبلغ نقداً وتوثيقه بالنظام.'}
      </div>

      <div class="watermark">
        ${PDF_ISSUER_FOOTER_TEXT}
      </div>
    </div>
  `;
}

/**
 * Generates Printable HTML Report for Comprehensive Student Report
 */
export function generateStudentReportHtml(reportData: {
  student: Student;
  teacher: TeacherSettings;
  monthStr: string;
  attendanceDays: any[];
  absenceDays: any[];
  allAttendance: any[];
  examsByWeek: any[];
  payments: any[];
  totalPayments: number;
  attendanceStats: { presentCount: number; absentCount: number; attendanceRate: number };
  examStats: { averagePercentage: number; highestPercentage: number };
}): string {
  const {
    student,
    teacher,
    monthStr,
    attendanceDays,
    absenceDays,
    examsByWeek,
    payments,
    totalPayments,
    attendanceStats,
    examStats,
  } = reportData;

  const examsRows = examsByWeek.map((item) => {
    let statusDisplay = '';
    let gradeDisplay = '';

    if (item.isNoExam) {
      statusDisplay = '<span style="color:#64748b; font-style:italic;">لا يوجد امتحان هذا الأسبوع</span>';
      gradeDisplay = '—';
    } else if (item.exam) {
      if (item.grade) {
        if (item.grade.is_absent) {
          statusDisplay = '<span class="badge badge-absent">غائب عن الامتحان</span>';
          gradeDisplay = '0 / ' + item.exam.max_score;
        } else if (item.grade.score !== null) {
          const pct = Math.round((item.grade.score / item.exam.max_score) * 100);
          statusDisplay = `<strong style="color: ${pct >= 85 ? '#0f766e' : pct >= 65 ? '#d97706' : '#dc2626'}">${pct}%</strong>`;
          gradeDisplay = `${item.grade.score} من ${item.exam.max_score}`;
        } else {
          statusDisplay = 'لم تسجل الدرجة بعد';
          gradeDisplay = '—';
        }
      } else {
        statusDisplay = 'قيد الرصد';
        gradeDisplay = '—';
      }
    } else {
      statusDisplay = '<span style="color:#64748b;">لا يوجد امتحان محدد</span>';
      gradeDisplay = '—';
    }

    return `
      <tr>
        <td style="font-weight: 700;">الأسبوع ${item.week}</td>
        <td>${item.exam?.exam_name || 'امتحان أسبوعي'}</td>
        <td style="text-align: center;">${gradeDisplay}</td>
        <td style="text-align: center;">${statusDisplay}</td>
      </tr>
    `;
  }).join('');

  const ordinalMap: Record<number, string> = {
    1: 'الحصة الأولى',
    2: 'الحصة الثانية',
    3: 'الحصة الثالثة',
    4: 'الحصة الرابعة',
    5: 'الحصة الخامسة',
    6: 'الحصة السادسة',
    7: 'الحصة السابعة',
  };

  const notesSummary = summarizeStudentAttendanceNotes(reportData.allAttendance || []);
  const allAttendanceList = reportData.allAttendance || [];
  const hasRecitationColumn = notesSummary.hasRecitationRecords;
  const hasExtraNotesColumn = allAttendanceList.some((att) => {
    if (att.status !== 'present') return Boolean(att.teacher_notes?.trim());
    return getAttendanceStructuredDetails(att.teacher_notes).customNotes.length > 0;
  });
  const attendanceColCount = 10 + (hasRecitationColumn ? 1 : 0) + (hasExtraNotesColumn ? 1 : 0);

  const cellStyle = 'padding: 5px 3px; font-size: 8.5px; text-align: center; vertical-align: middle; line-height: 1.35;';

  const attendanceRows = allAttendanceList.map((att) => {
    const absLabel = att.session_number
      ? `غائب (${ordinalMap[att.session_number] || `الحصة ${att.session_number}`})`
      : 'غائب';
    const isMakeup = att.status === 'present' && att.group_id && att.group_id !== student.group_id;
    const grpDisplay = `${escapePdfHtml(att.group_name || student.group_name || '—')}${isMakeup ? ' (تعويض)' : ''}`;
    const isPresentRow = att.status === 'present';
    const details = isPresentRow ? getAttendanceStructuredDetails(att.teacher_notes) : null;
    const lateMins =
      isPresentRow && att.late_minutes !== null && att.late_minutes !== undefined
        ? Math.max(0, Math.round(Number(att.late_minutes) || 0))
        : 0;
    const lateLabel = formatLateMinutesLabel(att.late_minutes, att.status);
    const lateCell = isPresentRow
      ? `<td style="${cellStyle} white-space: nowrap; color:${lateMins > 0 ? '#b45309' : '#475569'}; font-weight:${lateMins > 0 ? '800' : '600'}; background:${lateMins > 0 ? '#fffbeb' : 'transparent'};">${escapePdfHtml(lateLabel)}</td>`
      : `<td style="${cellStyle} color:#94a3b8;">—</td>`;

    const toolsCell = details
      ? `<td style="${cellStyle} color:${details.toolsIsAlert ? '#b91c1c' : '#166534'}; font-weight:${details.toolsIsAlert ? '800' : '600'}; background:${details.toolsIsAlert ? '#fef2f2' : 'transparent'};">${escapePdfHtml(details.toolsLabel)}</td>`
      : `<td style="${cellStyle} color:#94a3b8;">—</td>`;

    const focusCell = details
      ? `<td style="${cellStyle} color:${details.focusIsAlert ? '#000000' : '#166534'}; font-weight:${details.focusIsAlert ? '800' : '600'}; background:transparent;">${escapePdfHtml(details.focusLabel)}</td>`
      : `<td style="${cellStyle} color:#94a3b8;">—</td>`;

    const prepCell = details?.preparationIsAlert
      ? `<td style="${cellStyle} color:#b91c1c; font-weight:800; background:#fef2f2;">${escapePdfHtml(details.preparationLabel)}</td>`
      : details?.preparationStatus === 'studied'
      ? `<td style="${cellStyle} color:#166534; font-weight:600;">${escapePdfHtml(details.preparationLabel)}</td>`
      : `<td style="${cellStyle} color:#64748b;">${escapePdfHtml(details?.preparationLabel || '—')}</td>`;

    const excellenceCell = details?.excellenceLabel
      ? `<td style="${cellStyle} color:#4338ca; font-weight:800; background:#eef2ff;">متميز 🌟👏</td>`
      : `<td style="${cellStyle} color:#94a3b8;">—</td>`;

    const recitationCell = hasRecitationColumn
      ? details?.recitationLabel
        ? `<td style="${cellStyle} color:${details.recitationStatus === 'not_memorized' ? '#b91c1c' : details.recitationStatus === 'partial' ? '#b45309' : details.recitationStatus === 'completed' ? '#166534' : '#475569'}; font-weight:${details.recitationStatus === 'none' ? '500' : '700'};">${escapePdfHtml(details.recitationLabel)}</td>`
        : `<td style="${cellStyle} color:#94a3b8;">—</td>`
      : '';

    const extraText = details
      ? details.customNotes.join(' - ')
      : att.teacher_notes?.trim() || '';
    const extraCell = hasExtraNotesColumn
      ? `<td style="${cellStyle} color:${isPresentRow ? '#475569' : '#991b1b'};">${extraText ? escapePdfHtml(extraText) : '—'}</td>`
      : '';

    return `
    <tr>
      <td style="${cellStyle} white-space: nowrap; font-weight: 600;">${escapePdfHtml(att.lesson_date)}</td>
      <td style="${cellStyle}">${grpDisplay}</td>
      <td style="${cellStyle}">
        <span class="badge ${isPresentRow ? 'badge-present' : 'badge-absent'}" style="font-size: 8px; padding: 2px 4px;">
          ${isPresentRow ? 'حاضر' : escapePdfHtml(absLabel)}
        </span>
      </td>
      <td style="${cellStyle} white-space: nowrap;" dir="ltr">${escapePdfHtml(att.attendance_time || '—')}</td>
      ${lateCell}
      <td style="${cellStyle}">${escapePdfHtml(getHomeworkLabel(att.homework_status))}</td>
      ${toolsCell}
      ${focusCell}
      ${prepCell}
      ${excellenceCell}
      ${recitationCell}
      ${extraCell}
    </tr>
  `;
  }).join('');

  const paymentsRows = payments.map((p) => `
    <tr>
      <td>${p.invoice_number}</td>
      <td>${p.payment_date}</td>
      <td>${p.associated_period || 'سداد دراسي'}</td>
      <td style="font-weight: 700; color: #0f766e;">${p.amount} ${teacher.currency_symbol}</td>
    </tr>
  `).join('');

  return `
    <div class="print-card">
      <div class="header-box">
        <div>
          <h1 class="brand-title">تقرير المتابعة الشامل للطالب</h1>
          <div class="sub-brand">الأستاذ: ${teacher.teacher_name} - مادة ${teacher.subject_name}</div>
        </div>
        <div style="text-align: left;">
          <div class="invoice-tag">عن شهر: ${monthStr}</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 4px;">كود الطالب: #${student.student_code}</div>
        </div>
      </div>

      <!-- Student Banner -->
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin-bottom: 20px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px;">
        <div>
          <div style="font-size: 11px; color: #64748b;">اسم الطالب الرباعي:</div>
          <div style="font-size: 14px; font-weight: 800; color: #0f172a;">${student.full_name}</div>
        </div>
        <div>
          <div style="font-size: 11px; color: #64748b;">المجموعة والصف:</div>
          <div style="font-size: 13px; font-weight: 700; color: #334155;">${student.group_name} (${student.grade})</div>
        </div>
        <div>
          <div style="font-size: 11px; color: #64748b;">المركز التعليمي:</div>
          <div style="font-size: 13px; font-weight: 700; color: #334155;">${student.center_name}</div>
        </div>
        <div>
          <div style="font-size: 11px; color: #64748b;">رقم ولي الأمر:</div>
          <div style="font-size: 13px; font-weight: 700; color: #334155;" dir="ltr">${student.parent_whatsapp || 'غير مسجل'}</div>
        </div>
      </div>

      <!-- Summary KPI strips -->
      <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px;">
        <div style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; text-align: center; background: #f0fdf4;">
          <div style="font-size: 11px; color: #166534; font-weight: 600;">أيام الحضور</div>
          <div style="font-size: 20px; font-weight: 800; color: #15803d;">${attendanceStats.presentCount}</div>
        </div>
        <div style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; text-align: center; background: #fef2f2;">
          <div style="font-size: 11px; color: #991b1b; font-weight: 600;">أيام الغياب</div>
          <div style="font-size: 20px; font-weight: 800; color: #b91c1c;">${attendanceStats.absentCount}</div>
        </div>
        <div style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; text-align: center; background: #eff6ff;">
          <div style="font-size: 11px; color: #1e40af; font-weight: 600;">متوسط الامتحانات</div>
          <div style="font-size: 20px; font-weight: 800; color: #2563eb;">${examStats.averagePercentage}%</div>
        </div>
        <div style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; text-align: center; background: #f0fdfa;">
          <div style="font-size: 11px; color: #115e59; font-weight: 600;">إجمالي المدفوعات</div>
          <div style="font-size: 20px; font-weight: 800; color: #0f766e;">${totalPayments} ${teacher.currency_symbol}</div>
        </div>
      </div>

      <!-- Visual Performance Chart -->
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin-bottom: 16px; text-align: center;">
        <div style="font-size: 12px; font-weight: 700; color: #0f766e; margin-bottom: 8px;">الرسم البياني لتطور درجات الطالب أسبوعياً (نسب الاختبارات)</div>
        <svg viewBox="0 0 420 125" style="max-width: 420px; height: 110px; margin: 0 auto; display: block;">
          <line x1="25" y1="20" x2="395" y2="20" stroke="#e2e8f0" stroke-dasharray="2 2" />
          <line x1="25" y1="60" x2="395" y2="60" stroke="#e2e8f0" stroke-dasharray="2 2" />
          <line x1="25" y1="100" x2="395" y2="100" stroke="#cbd5e1" stroke-width="1.5" />
          <line x1="25" y1="${100 - 0.85 * 80}" x2="395" y2="${100 - 0.85 * 80}" stroke="#0f766e" stroke-dasharray="3 2" opacity="0.6" />
          <text x="390" y="${100 - 0.85 * 80 - 2}" font-size="8" fill="#0f766e" text-anchor="end" font-weight="bold">مستوى التفوق 85%</text>
          ${examsByWeek.map((item, idx) => {
            const x = 55 + idx * 75;
            let pct = 0;
            let hasScore = false;
            let isAbsent = false;

            if (item.exam && item.grade) {
              if (item.grade.is_absent) {
                isAbsent = true;
              } else if (item.grade.score !== null) {
                hasScore = true;
                pct = Math.min(100, Math.round((item.grade.score / item.exam.max_score) * 100));
              }
            }

            const barHeight = Math.max(3, (pct / 100) * 80);
            const y = 100 - barHeight;
            const barColor = pct >= 85 ? '#0f766e' : pct >= 65 ? '#d97706' : '#dc2626';

            return `
              ${hasScore ? `<rect x="${x - 14}" y="${y}" width="28" height="${barHeight}" rx="4" fill="${barColor}" />` : ''}
              ${isAbsent ? `<rect x="${x - 14}" y="97" width="28" height="3" fill="#ef4444" />` : ''}
              <text x="${x}" y="${hasScore ? y - 4 : 94}" font-size="9" font-weight="bold" fill="${barColor}" text-anchor="middle">${hasScore ? pct + '%' : isAbsent ? 'غائب' : '—'}</text>
              <text x="${x}" y="115" font-size="9" fill="#475569" text-anchor="middle">أسبوع ${item.week}</text>
            `;
          }).join('')}
        </svg>
      </div>

      <!-- Section 1: Exams -->
      <h3 style="font-size: 14px; font-weight: 700; color: #0f766e; margin-top: 16px; margin-bottom: 8px;">
        أولاً: تقرير الاختبارات الأسبوعية خلال الشهر
      </h3>
      <table>
        <thead>
          <tr>
            <th>الأسبوع</th>
            <th>عنوان الامتحان</th>
            <th style="text-align: center;">الدرجة</th>
            <th style="text-align: center;">النسبة المئوية / التقييم</th>
          </tr>
        </thead>
        <tbody>
          ${examsRows}
        </tbody>
      </table>

      <!-- Section 2: Attendance -->
      <h3 style="font-size: 14px; font-weight: 700; color: #0f766e; margin-top: 20px; margin-bottom: 8px;">
        ثانياً: سجل الحضور والانضباط والواجبات والملاحظات
      </h3>
      ${
        notesSummary.presentSessions > 0
          ? `
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px;">
          <div style="border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; text-align: center; background: ${notesSummary.missingToolsCount > 0 ? '#fef2f2' : '#f0fdf4'};">
            <div style="font-size: 10px; color: #475569; font-weight: 700;">الأدوات</div>
            <div style="font-size: 11px; font-weight: 800; color: ${notesSummary.missingToolsCount > 0 ? '#b91c1c' : '#166534'};">
              كاملة: ${notesSummary.toolsCompleteCount} | نقص: ${notesSummary.missingToolsCount}
            </div>
          </div>
          <div style="border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; text-align: center; background: ${notesSummary.lowFocusCount > 0 ? '#fef2f2' : '#f0fdf4'};">
            <div style="font-size: 10px; color: #475569; font-weight: 700;">التركيز</div>
            <div style="font-size: 11px; font-weight: 800; color: ${notesSummary.lowFocusCount > 0 ? '#b91c1c' : '#166534'};">
              كامل: ${notesSummary.focusCompleteCount} | تنبيه: ${notesSummary.lowFocusCount}
            </div>
          </div>
          <div style="border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; text-align: center; background: ${notesSummary.unpreparedCount > 0 ? '#fef2f2' : '#f8fafc'};">
            <div style="font-size: 10px; color: #475569; font-weight: 700;">عدم مذاكرة الحصة السابقة</div>
            <div style="font-size: 11px; font-weight: 800; color: ${notesSummary.unpreparedCount > 0 ? '#b91c1c' : '#475569'};">
              ${notesSummary.unpreparedCount} مرة
            </div>
          </div>
          <div style="border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; text-align: center; background: ${notesSummary.excellenceCount > 0 ? '#eef2ff' : '#f8fafc'};">
            <div style="font-size: 10px; color: #475569; font-weight: 700;">مرات التميز</div>
            <div style="font-size: 11px; font-weight: 800; color: ${notesSummary.excellenceCount > 0 ? '#4338ca' : '#475569'};">
              ${notesSummary.excellenceCount} مرة
            </div>
          </div>
        </div>
        ${
          notesSummary.totalLateMinutes > 0
            ? `<div style="margin-bottom: 10px; padding: 6px 10px; border-radius: 6px; background: #fffbeb; border: 1px solid #fde68a; font-size: 10.5px; color: #92400e; font-weight: 700;">
                إجمالي وقت التأخير: ${notesSummary.totalLateMinutes} دقيقة (${notesSummary.lateSessionsCount} حصة)
              </div>`
            : ''
        }
        ${
          notesSummary.hasRecitationRecords
            ? `<div style="margin-bottom: 10px; padding: 6px 10px; border-radius: 6px; background: #f8fafc; border: 1px solid #e2e8f0; font-size: 10.5px; color: #334155; font-weight: 700;">
                ملخص التسميع: كاملة (${notesSummary.recitationCompletedCount}) · جزئي (${notesSummary.recitationPartialCount}) · لم يسمّع (${notesSummary.recitationNotMemorizedCount})
              </div>`
            : ''
        }
      `
          : ''
      }
      <table style="table-layout: fixed; width: 100%; border-collapse: collapse;">
        <thead>
          <tr>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center; width: 9.5%;">تاريخ الحصة</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center; width: 9%;">المجموعة</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center; width: 6.5%;">الحالة</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center; width: 8%;">الوقت</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center; width: 7.5%;">وقت التأخير</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center; width: 8%;">الواجب</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center;">الأدوات</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center;">التركيز</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center;">التحضير</th>
            <th style="padding: 6px 3px; font-size: 8.5px; text-align: center; width: 7.5%;">التميز</th>
            ${hasRecitationColumn ? '<th style="padding: 6px 3px; font-size: 8.5px; text-align: center;">التسميع</th>' : ''}
            ${hasExtraNotesColumn ? '<th style="padding: 6px 3px; font-size: 8.5px; text-align: center;">ملاحظات إضافية</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${attendanceRows.length > 0 ? attendanceRows : `<tr><td colspan="${attendanceColCount}" style="text-align: center; color: #64748b;">لا توجد سجلات حضور مسجلة لهذا الشهر</td></tr>`}
        </tbody>
      </table>

      <!-- Section 3: Financials -->
      <h3 style="font-size: 14px; font-weight: 700; color: #0f766e; margin-top: 20px; margin-bottom: 8px;">
        ثالثاً: السجل المالي والمدفوعات
      </h3>
      <table>
        <thead>
          <tr>
            <th>رقم الإيصال</th>
            <th>تاريخ السداد</th>
            <th>الفترة / البيان</th>
            <th>المبلغ</th>
          </tr>
        </thead>
        <tbody>
          ${paymentsRows.length > 0 ? paymentsRows : '<tr><td colspan="4" style="text-align: center; color: #64748b;">لا توجد مدفوعات مسجلة لهذا الشهر</td></tr>'}
        </tbody>
      </table>

      <div class="footer-note">
        ${teacher.invoice_footer || 'نعمل معاً لمستقبل دراسي باهر لأبنائنا الطلاب.'}
      </div>

      <div class="watermark">
        ${PDF_ISSUER_FOOTER_TEXT}
      </div>
    </div>
  `;
}

/**
 * Generates Printable HTML Exam Sheet for a whole Group
 */
/**
 * Generates Printable HTML Exam Sheet for a whole Group
 * @param codesOnly if true, hides student names and displays only codes for public posting/privacy
 */
export function generateExamSheetHtml(
  exam: Exam,
  gradesList: { student: Student; grade: ExamGrade | null }[],
  teacher: TeacherSettings,
  codesOnly: boolean = false
): string {
  const getRating = (pct: number) => {
    if (pct >= 90) return { text: 'ممتاز 🌟', color: '#0f766e' };
    if (pct >= 80) return { text: 'جيد جداً ✨', color: '#0284c7' };
    if (pct >= 65) return { text: 'جيد 👍', color: '#d97706' };
    if (pct >= 50) return { text: 'مقبول ⚠️', color: '#ea580c' };
    return { text: 'يحتاج تحسين 🚨', color: '#dc2626' };
  };

  const rows = gradesList.map((item, index) => {
    let scoreText = '—';
    let pctText = '—';
    let ratingBadge = '—';
    if (item.grade) {
      if (item.grade.is_absent) {
        scoreText = '<span class="badge badge-absent">غائب</span>';
        pctText = '0%';
        ratingBadge = '<span style="color:#dc2626; font-size:11px;">غياب</span>';
      } else if (item.grade.score !== null) {
        scoreText = `${item.grade.score} / ${exam.max_score}`;
        const pct = Math.round((item.grade.score / exam.max_score) * 100);
        pctText = `<strong>${pct}%</strong>`;
        const r = getRating(pct);
        ratingBadge = `<span style="color:${r.color}; font-weight:700; font-size:11px;">${r.text}</span>`;
      }
    }

    if (codesOnly) {
      return `
        <tr>
          <td style="text-align: center;">${index + 1}</td>
          <td style="text-align: center; font-weight: 800; font-size: 15px; color: #0f766e;">#${item.student.student_code}</td>
          <td style="text-align: center; font-size: 14px; font-weight: 700;">${scoreText}</td>
          <td style="text-align: center;">${pctText}</td>
          <td style="text-align: center;">${ratingBadge}</td>
          <td style="font-size: 11px; color: #64748b;">${item.grade?.notes || '—'}</td>
        </tr>
      `;
    }

    return `
      <tr>
        <td style="text-align: center;">${index + 1}</td>
        <td style="text-align: center; font-weight: 700;">#${item.student.student_code}</td>
        <td style="font-weight: 700;">${item.student.full_name}</td>
        <td style="text-align: center; font-size: 14px;">${scoreText}</td>
        <td style="text-align: center;">${pctText}</td>
        <td style="font-size: 11px; color: #64748b;">${item.grade?.notes || '—'}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="print-card">
      <div class="header-box">
        <div>
          <h1 class="brand-title">${codesOnly ? 'كشف درجات الامتحان (بالكود فقط)' : 'كشف رصد درجات الامتحان'}</h1>
          <div class="sub-brand">${exam.exam_name} - الأستاذ: ${teacher.teacher_name} (${teacher.subject_name})</div>
          ${codesOnly ? '<div style="font-size: 11px; color: #0f766e; margin-top: 2px; font-weight: 600;">كشف خاص باللوحة الإعلانية ولوحة الشرف (خصوصية تامة بدون أسماء)</div>' : ''}
        </div>
        <div style="text-align: left;">
          <div class="invoice-tag">${exam.group_name} (${exam.center_name})</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 4px;">تاريخ الامتحان: ${exam.exam_date} | النهاية العظمى: ${exam.max_score} درجة</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width: 40px; text-align: center;">م</th>
            <th style="width: ${codesOnly ? '120px' : '90px'}; text-align: center;">كود الطالب</th>
            ${codesOnly ? '' : '<th>اسم الطالب الرباعي</th>'}
            <th style="width: 120px; text-align: center;">الدرجة المحققة</th>
            <th style="width: 90px; text-align: center;">النسبة المئوية</th>
            ${codesOnly ? '<th style="width: 110px; text-align: center;">التقدير</th>' : ''}
            <th>ملاحظات الأستاذ</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>

      <div class="footer-note">
        ${teacher.invoice_footer || 'نعمل معاً لمستقبل دراسي باهر لأبنائنا الطلاب.'}
      </div>

      <div class="watermark">
        ${PDF_ISSUER_FOOTER_TEXT}
      </div>
    </div>
  `;
}
