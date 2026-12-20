import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  FileText,
  FileUp,
  Copy,
  Check,
  ShieldCheck,
  AlertCircle,
  CheckCircle,
  Share2,
} from 'lucide-react';
import { logWhatsAppMessage } from '../../services/dataService';
import { saveExportedFile } from '../../services/exportFolderService';
import { sound } from '../../services/soundService';

export type WhatsAppGroupFileSourceType = 'codes_only_pdf' | 'device_file';

interface WhatsAppGroupFileModalProps {
  isOpen: boolean;
  file: File | null;
  sourceType: WhatsAppGroupFileSourceType;
  educationalGroupName?: string;
  examName?: string;
  defaultCaption: string;
  onChangeFile?: (newFile: File) => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

async function copyTextSilently(text: string): Promise<boolean> {
  if (!text.trim()) return false;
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
}

export const WhatsAppGroupFileModal: React.FC<WhatsAppGroupFileModalProps> = ({
  isOpen,
  file,
  sourceType,
  educationalGroupName,
  examName,
  defaultCaption,
  onChangeFile,
  onClose,
}) => {
  const [caption, setCaption] = useState(defaultCaption);
  const [isSharing, setIsSharing] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const repickInputRef = useRef<HTMLInputElement | null>(null);

  const canUseNativeFileShare = useMemo(() => {
    if (!file || typeof navigator === 'undefined') return false;
    try {
      return (
        typeof navigator.share === 'function' &&
        (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }))
      );
    } catch {
      return typeof navigator.share === 'function';
    }
  }, [file]);

  useEffect(() => {
    if (!isOpen) return;
    setCaption(defaultCaption);
    setStatusNotice(null);
    setCopiedCaption(false);
  }, [isOpen, defaultCaption]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen || !file) return null;

  const targetGroupLabel = educationalGroupName ? `جروب ${educationalGroupName}` : 'جروب واتساب';

  const handleCopyCaptionOnly = async () => {
    const ok = await copyTextSilently(caption);
    if (ok) {
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 2500);
    }
  };

  const handleShareFileAndMessage = async () => {
    if (!file) return;
    setStatusNotice(null);
    setIsSharing(true);

    try {
      if (canUseNativeFileShare) {
        let copiedBeforeShare = false;
        try {
          if (caption.trim() && navigator.clipboard?.writeText) {
            navigator.clipboard
              .writeText(caption)
              .then(() => {
                copiedBeforeShare = true;
              })
              .catch(() => {});
          }

          await navigator.share({
            files: [file],
            title: file.name,
            text: caption,
          });

          if (!copiedBeforeShare) {
            copiedBeforeShare = await copyTextSilently(caption);
          }

          sound.playEvent('whatsapp_send');
          await logWhatsAppMessage({
            recipient_name: targetGroupLabel,
            phone_number: 'مشاركة مباشرة عبر واتساب',
            message_type: 'group_link',
            message_content: `إرسال ملف (${file.name}) لـ (${targetGroupLabel}) — ${caption}`,
            status: 'opened_in_whatsapp',
          });

          setStatusNotice({
            type: 'success',
            text: `تم إدراج الملف "${file.name}" في واتساب${copiedBeforeShare ? ' ونسخ الرسالة في الحافظة' : ''} — أرسل الملف ثم الصق الرسالة إذا لم تُدرج تلقائياً أسفله.`,
          });
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') {
            return;
          }
          // Fall through to local copy/save fallback if Web Share is blocked in preview/desktop
        }
      }

      // Fallback if browser/desktop blocks native file sharing
      const copied = await copyTextSilently(caption);
      if (sourceType === 'codes_only_pdf') {
        const saveResult = await saveExportedFile(file, file.name);
        if (saveResult.cancelled) return;
      }

      sound.playEvent('whatsapp_send');
      await logWhatsAppMessage({
        recipient_name: targetGroupLabel,
        phone_number: 'مشاركة مباشرة عبر واتساب',
        message_type: 'group_link',
        message_content: `تجهيز ملف (${file.name}) لـ (${targetGroupLabel}) — ${caption}`,
        status: 'opened_in_whatsapp',
      });

      setStatusNotice({
        type: 'info',
        text:
          sourceType === 'codes_only_pdf'
            ? `المتصفح الحالي لا يدعم فتح نافذة مشاركة الملفات مباشرة — تم حفظ الملف على جهازك${copied ? ' ونسخ الرسالة' : ''} لإرساله يدوياً في واتساب.`
            : `المتصفح الحالي لا يدعم فتح نافذة مشاركة الملفات مباشرة${copied ? ' — تم نسخ الرسالة في الحافظة' : ''}، افتح التطبيق في متصفح الهاتف المستقل أو أرفق الملف "${file.name}" يدوياً في واتساب.`,
      });
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4 text-right"
      dir="rtl"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl w-full max-w-xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-emerald-50/60 dark:bg-emerald-950/20">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              {sourceType === 'codes_only_pdf' ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <FileUp className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                {sourceType === 'codes_only_pdf'
                  ? 'إرسال الملف المصدّر بالكود لجروب واتساب'
                  : 'إرسال ملف من الجهاز لجروب واتساب'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {examName ? `الامتحان: ${examName}` : ''}
                {examName && educationalGroupName ? ' · ' : ''}
                {educationalGroupName ? `المجموعة: ${educationalGroupName}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-white/70 dark:hover:bg-slate-800 transition shrink-0"
            title="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Selected File Summary Card */}
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  {sourceType === 'codes_only_pdf'
                    ? 'كشف درجات بالكود فقط (لوحة الشرف)'
                    : 'ملف مختار من الجهاز الشخصي'}
                </div>
                <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  {file.name}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  الحجم: {formatBytes(file.size)}
                </div>
              </div>
            </div>

            {sourceType === 'device_file' && onChangeFile && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <input
                  ref={repickInputRef}
                  type="file"
                  accept=".pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.doc,.docx,.txt,*/*"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    e.target.value = '';
                    if (picked) {
                      onChangeFile(picked);
                      setStatusNotice(null);
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => repickInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>تغيير الملف</span>
                </button>
              </div>
            )}
          </div>

          {/* Caption / Message Text */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                نص الرسالة المرافقة للملف
              </label>
              <button
                type="button"
                onClick={handleCopyCaptionOnly}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-600 transition"
              >
                {copiedCaption ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-600">تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ النص</span>
                  </>
                )}
              </button>
            </div>
            <textarea
              inputMode="text"
              autoComplete="on"
              autoCorrect="on"
              autoCapitalize="sentences"
              spellCheck={true}
              rows={5}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 leading-relaxed"
            />
          </div>

          {/* Inline Status Feedback */}
          {statusNotice && (
            <div
              className={`p-3 rounded-2xl border text-xs font-bold flex items-start gap-2 ${
                statusNotice.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : statusNotice.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
              }`}
            >
              {statusNotice.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{statusNotice.text}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShareFileAndMessage}
              disabled={isSharing}
              className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white font-extrabold text-xs shadow-sm transition active:scale-95 flex items-center justify-center gap-2"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {isSharing ? 'جاري إدراج الملف والرسالة...' : 'إدراج الملف والرسالة'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
