import { registerPlugin } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { isCapacitorNativeApp } from './nativeStorage';
import { showAppAlert, showAppConfirm, showAppToast } from './appDialogService';
import {
  SenderDepartmentInfo,
  applySenderDepartmentSignature,
  getEffectiveSenderDepartment,
  getWhatsAppPickerHandler,
} from './senderDepartmentService';
import { getStaffMembers, toEnglishDigits } from './dataService';
import { sound } from './soundService';

export interface NativeLaunchResult {
  launched: boolean;
  app?: 'whatsapp' | 'whatsapp_business' | 'browser';
  reason?: string;
}

interface NativeExternalLauncherPluginInterface {
  isWhatsAppInstalled(): Promise<{ installed: boolean; standard: boolean; business: boolean }>;
  openWhatsApp(options: {
    phone?: string;
    text?: string;
    groupUrl?: string;
  }): Promise<NativeLaunchResult>;
  openExternalUrl(options: { url: string }): Promise<NativeLaunchResult>;
  openAppSettings(): Promise<{ launched: boolean }>;
}

const NativeExternalLauncher = registerPlugin<NativeExternalLauncherPluginInterface>(
  'NativeExternalLauncher'
);

export function normalizeWhatsAppPhone(phone: string): string {
  let cleanPhone = toEnglishDigits(phone || '').replace(/[^0-9]/g, '');
  if (cleanPhone.startsWith('01')) {
    cleanPhone = '20' + cleanPhone.substring(1);
  }
  return cleanPhone;
}

async function handleMissingWhatsAppFallback(text?: string, url?: string): Promise<void> {
  const canShareText = Boolean(text?.trim() || url?.trim());
  if (!canShareText) {
    await showAppAlert(
      'تطبيق واتساب غير مثبت على هذا الجهاز. يرجى تثبيت واتساب أو واتساب أعمال والمحاولة مجدداً.',
      { title: 'تعذر فتح واتساب', variant: 'warning' }
    );
    return;
  }

  const shouldShare = await showAppConfirm(
    'تطبيق واتساب غير مثبت على هذا الجهاز. هل ترغب في مشاركة الرسالة عبر قائمة المشاركة في الهاتف؟',
    {
      title: 'واتساب غير مثبت',
      variant: 'warning',
      confirmText: 'مشاركة الرسالة',
      cancelText: 'إغلاق',
    }
  );
  if (shouldShare) {
    try {
      await Share.share({
        text: text || url || '',
        url: url && !text ? url : undefined,
        dialogTitle: 'مشاركة الرسالة',
      });
    } catch {
      // User dismissed share sheet
    }
  }
}

export async function openWhatsAppDirectSafe(
  phone: string,
  text: string,
  targetWindowName: string = '_blank'
): Promise<boolean> {
  const cleanPhone = normalizeWhatsAppPhone(phone);
  if (!cleanPhone) {
    await showAppAlert('لا يوجد رقم هاتف/واتساب مسجل لهذا الطالب للإرسال.', {
      title: 'رقم واتساب غير متوفر',
      variant: 'warning',
    });
    return false;
  }

  if (isCapacitorNativeApp()) {
    try {
      const res = await NativeExternalLauncher.openWhatsApp({
        phone: cleanPhone,
        text,
      });
      if (res?.launched) {
        sound.playEvent('whatsapp_send');
        return true;
      }
      await handleMissingWhatsAppFallback(text);
      return false;
    } catch {
      await handleMissingWhatsAppFallback(text);
      return false;
    }
  }

  const encodedText = encodeURIComponent(text);
  const url = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`;
  try {
    const win = window.open(url, targetWindowName);
    sound.playEvent('whatsapp_send');
    return Boolean(win);
  } catch {
    return false;
  }
}

export function openWhatsAppDeepLinkSafe(
  phone: string,
  text: string,
  targetWindowName: string = '_blank',
  options?: {
    skipDepartmentPicker?: boolean;
    senderOverride?: SenderDepartmentInfo | null;
  }
): void {
  const cleanPhone = normalizeWhatsAppPhone(phone);
  if (!cleanPhone) {
    void showAppAlert('لا يوجد رقم هاتف/واتساب مسجل لهذا الطالب للإرسال.', {
      title: 'رقم واتساب غير متوفر',
      variant: 'warning',
    });
    return;
  }

  const effectiveSender =
    options?.senderOverride !== undefined
      ? options.senderOverride
      : getEffectiveSenderDepartment();

  if (effectiveSender && !effectiveSender.isAdmin) {
    const signedText = applySenderDepartmentSignature(text, effectiveSender);
    void openWhatsAppDirectSafe(cleanPhone, signedText, targetWindowName);
    return;
  }

  if (!options?.skipDepartmentPicker) {
    const pickerHandler = getWhatsAppPickerHandler();
    if (pickerHandler) {
      void getStaffMembers()
        .then((staffList) => {
          if (staffList.length > 0) {
            pickerHandler({
              phone: cleanPhone,
              message: text,
              targetWindowName,
            });
          } else {
            void openWhatsAppDirectSafe(cleanPhone, text, targetWindowName);
          }
        })
        .catch(() => {
          void openWhatsAppDirectSafe(cleanPhone, text, targetWindowName);
        });
      return;
    }
  }

  void openWhatsAppDirectSafe(cleanPhone, text, targetWindowName);
}

export async function openWhatsAppShareTextSafe(text: string): Promise<boolean> {
  if (isCapacitorNativeApp()) {
    try {
      const res = await NativeExternalLauncher.openWhatsApp({ text });
      if (res?.launched) {
        sound.playEvent('whatsapp_send');
        return true;
      }
      await handleMissingWhatsAppFallback(text);
      return false;
    } catch {
      await handleMissingWhatsAppFallback(text);
      return false;
    }
  }

  const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
  try {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    sound.playEvent('whatsapp_send');
    return Boolean(win);
  } catch {
    return false;
  }
}

export async function openWhatsAppGroupSafe(
  groupUrl: string,
  fallbackText?: string
): Promise<boolean> {
  if (isCapacitorNativeApp()) {
    try {
      const res = await NativeExternalLauncher.openWhatsApp({ groupUrl });
      if (res?.launched) {
        sound.playEvent('whatsapp_send');
        return true;
      }
      await handleMissingWhatsAppFallback(fallbackText, groupUrl);
      return false;
    } catch {
      await handleMissingWhatsAppFallback(fallbackText, groupUrl);
      return false;
    }
  }

  try {
    const opened = window.open(groupUrl, 'wa_group_dispatcher_tab');
    if (opened) {
      sound.playEvent('whatsapp_send');
      return true;
    }
  } catch {
    // Fall through to anchor fallback
  }

  const a = document.createElement('a');
  a.href = groupUrl;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  sound.playEvent('whatsapp_send');
  return true;
}

export async function openExternalUrlSafe(url: string): Promise<boolean> {
  if (isCapacitorNativeApp()) {
    try {
      const res = await NativeExternalLauncher.openExternalUrl({ url });
      if (!res?.launched) {
        showAppToast('تعذر فتح الرابط على هذا الجهاز.', 'warning');
      }
      return Boolean(res?.launched);
    } catch {
      showAppToast('تعذر فتح الرابط على هذا الجهاز.', 'warning');
      return false;
    }
  }

  try {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

export async function openNativeAppSettings(): Promise<boolean> {
  if (!isCapacitorNativeApp()) return false;
  try {
    const res = await NativeExternalLauncher.openAppSettings();
    return Boolean(res?.launched);
  } catch {
    return false;
  }
}
