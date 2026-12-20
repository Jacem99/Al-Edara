import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  QrCode,
  X,
  Download,
  Copy,
  Check,
  MessageSquare,
  Share2,
  Phone,
  AlertCircle,
} from 'lucide-react';
import { Student, TeacherSettings } from '../../types';
import {
  logWhatsAppMessage,
  prepareWhatsAppMessage,
  toEnglishDigits,
} from '../../services/dataService';
import { openWhatsAppDeepLinkSafe } from '../../services/nativeExternalLauncher';
import { getTemplateOrDefault } from '../../constants/messageTemplates';
import { saveExportedFile } from '../../services/exportFolderService';
import { triggerBlobDownload } from '../../services/pdfService';

interface StudentQrModalProps {
  student: Student;
  teacher: TeacherSettings;
  onClose: () => void;
}

export const StudentQrModal: React.FC<StudentQrModalProps> = ({
  student,
  teacher,
  onClose,
}) => {
  const [cardDataUrl, setCardDataUrl] = useState<string>('');
  const [generating, setGenerating] = useState(true);
  const [selectedTarget, setSelectedTarget] = useState<'student' | 'parent' | 'custom'>(() => {
    if (student.student_phone?.trim()) return 'student';
    if (student.parent_whatsapp?.trim()) return 'parent';
    return 'custom';
  });
  const [customPhone, setCustomPhone] = useState<string>(
    student.student_phone || student.parent_whatsapp || ''
  );
  const [statusMsg, setStatusMsg] = useState<{
    text: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);
  const [copiedImage, setCopiedImage] = useState(false);

  const activePhone =
    selectedTarget === 'student'
      ? student.student_phone || ''
      : selectedTarget === 'parent'
      ? student.parent_whatsapp || ''
      : customPhone;

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  // Build crisp high-resolution Student QR ID Card image encoding ONLY student.student_code
  useEffect(() => {
    let cancelled = false;

    const buildQrCard = async () => {
      try {
        setGenerating(true);
        const qrPayload = String(student.student_code);

        // Generate crisp high-res QR code canvas
        const qrCanvas = document.createElement('canvas');
        await QRCode.toCanvas(qrCanvas, qrPayload, {
          width: 420,
          margin: 2,
          errorCorrectionLevel: 'H',
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });

        // Compose complete Student QR Card on canvas
        const cardWidth = 600;
        const cardHeight = 760;
        const canvas = document.createElement('canvas');
        canvas.width = cardWidth;
        canvas.height = cardHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // White card background
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cardWidth, cardHeight);

        // Outer subtle frame
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 8;
        ctx.strokeRect(12, 12, cardWidth - 24, cardHeight - 24);

        // Top Teal Header Banner
        ctx.fillStyle = '#0f766e';
        ctx.fillRect(12, 12, cardWidth - 24, 108);

        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 28px Cairo, Tahoma, Arial, sans-serif';
        ctx.fillText(teacher.teacher_name || 'بطاقة حضور الطالب', cardWidth / 2, 60);

        ctx.fillStyle = '#ccfbf1';
        ctx.font = 'bold 18px Cairo, Tahoma, Arial, sans-serif';
        ctx.fillText(
          `${teacher.subject_name || 'النظام التعليمي'} · بطاقة QR Code`,
          cardWidth / 2,
          96
        );

        // Student Full Name
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 30px Cairo, Tahoma, Arial, sans-serif';
        ctx.fillText(student.full_name, cardWidth / 2, 168, cardWidth - 64);

        // Group & Center
        ctx.fillStyle = '#475569';
        ctx.font = '600 18px Cairo, Tahoma, Arial, sans-serif';
        const subtitle = [student.group_name, student.center_name]
          .filter(Boolean)
          .join(' · ');
        ctx.fillText(subtitle || student.grade, cardWidth / 2, 202, cardWidth - 64);

        // QR Code White Frame
        const qrSize = 400;
        const qrX = (cardWidth - qrSize) / 2;
        const qrY = 228;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(qrX - 10, qrY - 10, qrSize + 20, qrSize + 20);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        ctx.strokeRect(qrX - 10, qrY - 10, qrSize + 20, qrSize + 20);

        ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

        // Student Code Pill below QR
        const pillW = 300;
        const pillH = 54;
        const pillX = (cardWidth - pillW) / 2;
        const pillY = 656;
        ctx.fillStyle = '#f0fdfa';
        ctx.fillRect(pillX, pillY, pillW, pillH);
        ctx.strokeStyle = '#14b8a6';
        ctx.lineWidth = 2;
        ctx.strokeRect(pillX, pillY, pillW, pillH);

        ctx.fillStyle = '#0f766e';
        ctx.font = 'bold 26px monospace, Cairo, Arial, sans-serif';
        ctx.fillText(`كود الطالب: #${student.student_code}`, cardWidth / 2, pillY + 36);

        if (!cancelled) {
          setCardDataUrl(canvas.toDataURL('image/png'));
        }
      } catch (err) {
        console.error('Failed generating student QR card:', err);
        if (!cancelled) {
          setStatusMsg({
            text: 'تعذر إنشاء صورة الـ QR، يرجى المحاولة مرة أخرى.',
            type: 'error',
          });
        }
      } finally {
        if (!cancelled) setGenerating(false);
      }
    };

    buildQrCard();
    return () => {
      cancelled = true;
    };
  }, [student, teacher]);

  const dataUrlToBlob = async (url: string): Promise<Blob> => {
    const res = await fetch(url);
    return res.blob();
  };

  const formatWhatsAppPhone = (raw: string): string => {
    let clean = toEnglishDigits(raw || '').replace(/[^0-9]/g, '');
    if (!clean) return '';
    if (clean.startsWith('01')) {
      clean = '20' + clean.substring(1);
    }
    return clean;
  };

  const handleCopyQrImage = async (): Promise<boolean> => {
    if (!cardDataUrl) return false;
    try {
      const blob = await dataUrlToBlob(cardDataUrl);
      if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedImage(true);
        setStatusMsg({
          text: 'تم نسخ صورة الـ QR بنجاح! يمكنك لصقها مباشرة في محادثة الواتساب.',
          type: 'success',
        });
        window.setTimeout(() => setCopiedImage(false), 3000);
        return true;
      }
    } catch (err) {
      console.warn('Clipboard image copy unavailable:', err);
    }
    return false;
  };

  const handleDownloadQrImage = async () => {
    if (!cardDataUrl) return;
    const blob = await dataUrlToBlob(cardDataUrl);
    const filename = `QR-${student.student_code}-${student.full_name}.png`;
    try {
      const res = await saveExportedFile(blob, filename);
      if (res.cancelled) return;
      if (res.saved) {
        setStatusMsg({
          text: res.folderName
            ? `تم حفظ صورة كود QR للطالب (#${student.student_code}) داخل مجلد "${res.folderName}" بنجاح.`
            : `تم تحميل صورة كود QR للطالب (#${student.student_code}) بنجاح.`,
          type: 'success',
        });
      }
    } catch {
      triggerBlobDownload(blob, filename);
      setStatusMsg({
        text: `تم تحميل صورة كود QR للطالب (#${student.student_code}) بنجاح.`,
        type: 'success',
      });
    }
  };

  const handleSendWhatsAppQr = async () => {
    if (!cardDataUrl) return;

    const cleanPhone = formatWhatsAppPhone(activePhone);
    const messageText = prepareWhatsAppMessage(
      getTemplateOrDefault(teacher, 'whatsapp_qr_template'),
      {
        STUDENT_NAME: student.full_name,
        STUDENT_CODE: String(student.student_code),
        GROUP_NAME: student.group_name || '',
        CENTER_NAME: student.center_name || '',
        TEACHER_NAME: teacher.teacher_name,
        TEACHER_PHONE: teacher.phone,
      }
    );

    try {
      const blob = await dataUrlToBlob(cardDataUrl);
      const file = new File([blob], `QR-${student.student_code}.png`, {
        type: 'image/png',
      });

      // 1. Try native file sharing (works directly to WhatsApp on Mobile Android/iOS)
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({
            files: [file],
            title: `QR كود الطالب ${student.full_name}`,
            text: messageText,
          });
          if (cleanPhone) {
            await logWhatsAppMessage({
              recipient_name: student.full_name,
              phone_number: cleanPhone,
              message_type: 'report',
              message_content: `إرسال صورة QR Code (كود #${student.student_code})`,
              status: 'opened_in_whatsapp',
            });
          }
          setStatusMsg({
            text: 'تمت مشاركة صورة الـ QR بنجاح عبر الواتساب.',
            type: 'success',
          });
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') {
            return;
          }
          // Fall through to clipboard + WhatsApp link flow if blocked in iframe/desktop
        }
      }

      // 2. Fallback for Desktop / iframe: verify phone, copy QR image (or download), and open student WhatsApp chat
      if (!cleanPhone) {
        setStatusMsg({
          text: 'يرجى إدخال رقم واتساب الطالب أو ولي الأمر أولاً لإرسال الصورة.',
          type: 'error',
        });
        return;
      }

      const copied = await handleCopyQrImage();
      if (!copied) {
        await saveExportedFile(blob, `QR-${student.student_code}.png`);
      }

      openWhatsAppDeepLinkSafe(activePhone, messageText);

      await logWhatsAppMessage({
        recipient_name: student.full_name,
        phone_number: cleanPhone,
        message_type: 'report',
        message_content: `إرسال صورة QR Code (كود #${student.student_code})`,
        status: 'opened_in_whatsapp',
      });

      setStatusMsg({
        text: copied
          ? 'تم نسخ صورة الـ QR وفتح واتساب الطالب — اضغط لصق (Paste) داخل الشات لإرسال الصورة فوراً.'
          : 'تم تحميل صورة الـ QR وفتح واتساب الطالب — قم بإرفاق الصورة المحملة داخل المحادثة.',
        type: 'info',
      });
    } catch (err: any) {
      setStatusMsg({
        text: 'حدث خطأ أثناء تجهيز الإرسال: ' + (err?.message || 'حاول ثانية'),
        type: 'error',
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto overscroll-none">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200 text-right">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-purple-50/80 dark:bg-purple-950/30">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 dark:text-white text-sm sm:text-base">
                كود QR للطالب
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {student.full_name} · <span className="font-mono font-bold">#{student.student_code}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
          {/* QR Card Image Preview */}
          <div className="flex flex-col items-center justify-center">
            {generating || !cardDataUrl ? (
              <div className="w-64 h-80 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-xs font-bold text-slate-500">
                جاري توليد بطاقة الـ QR...
              </div>
            ) : (
              <div className="rounded-2xl overflow-hidden border-2 border-teal-600/30 shadow-md bg-white max-w-[270px]">
                <img
                  src={cardDataUrl}
                  alt={`QR Code للطالب ${student.full_name} رقم ${student.student_code}`}
                  className="w-full h-auto block"
                />
              </div>
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 text-center">
              هذا الـ QR يعبر مباشرة عن كود الطالب رقم{' '}
              <strong className="font-mono text-teal-700 dark:text-teal-400">
                {student.student_code}
              </strong>{' '}
              ويمكن مسحه بكاميرا الحضور.
            </p>
          </div>

          {/* Recipient WhatsApp Phone Selection */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-200">
              <Phone className="w-3.5 h-3.5 text-emerald-600" />
              <span>رقم الواتساب المستلم لصورة الـ QR:</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {student.student_phone && (
                <button
                  type="button"
                  onClick={() => setSelectedTarget('student')}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                    selectedTarget === 'student'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  الطالب ({student.student_phone})
                </button>
              )}
              {student.parent_whatsapp && (
                <button
                  type="button"
                  onClick={() => setSelectedTarget('parent')}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                    selectedTarget === 'parent'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  ولي الأمر ({student.parent_whatsapp})
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedTarget('custom')}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                  selectedTarget === 'custom'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                إدخال رقم يدوي
              </button>
            </div>

            {selectedTarget === 'custom' && (
              <input
                inputMode="tel"
                autoComplete="tel"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                type="tel"
                dir="ltr"
                value={customPhone}
                onChange={(e) => setCustomPhone(e.target.value)}
                placeholder="مثال: 01012345678"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            )}
          </div>

          {/* Inline Status Message */}
          {statusMsg && (
            <div
              className={`p-3 rounded-xl border text-xs font-bold flex items-start gap-2 ${
                statusMsg.type === 'error'
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                  : statusMsg.type === 'info'
                  ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              {statusMsg.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={!cardDataUrl || generating}
              onClick={handleSendWhatsAppQr}
              className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm shadow-sm active:scale-95 transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <MessageSquare className="w-4 h-4" />
              <Share2 className="w-4 h-4" />
              <span>إرسال صورة QR واتساب للطالب</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!cardDataUrl || generating}
                onClick={handleCopyQrImage}
                className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                {copiedImage ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>نسخ صورة QR</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!cardDataUrl || generating}
                onClick={handleDownloadQrImage}
                className="py-2.5 px-3 rounded-xl bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-bold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>تحميل الصورة PNG</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
