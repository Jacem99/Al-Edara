export type AppDialogVariant = 'info' | 'success' | 'warning' | 'error';

export interface ActiveAlertState {
  id: number;
  kind: 'alert';
  title: string;
  message: string;
  variant: AppDialogVariant;
  confirmText: string;
  resolve: () => void;
}

export interface ActiveConfirmState {
  id: number;
  kind: 'confirm';
  title: string;
  message: string;
  variant: AppDialogVariant;
  confirmText: string;
  cancelText: string;
  resolve: (confirmed: boolean) => void;
}

export type ActiveDialogState = ActiveAlertState | ActiveConfirmState;

export interface ToastItem {
  id: number;
  message: string;
  variant: AppDialogVariant;
}

type DialogListener = (dialog: ActiveDialogState | null) => void;
type ToastListener = (toasts: ToastItem[]) => void;

let nextId = 1;
const dialogQueue: ActiveDialogState[] = [];
let currentDialog: ActiveDialogState | null = null;
const dialogListeners = new Set<DialogListener>();

let activeToasts: ToastItem[] = [];
const toastListeners = new Set<ToastListener>();

function emitDialog() {
  dialogListeners.forEach((cb) => cb(currentDialog));
}

function advanceQueue() {
  if (!currentDialog && dialogQueue.length > 0) {
    currentDialog = dialogQueue.shift() || null;
    emitDialog();
  }
}

function emitToasts() {
  const snapshot = [...activeToasts];
  toastListeners.forEach((cb) => cb(snapshot));
}

export function subscribeAppDialog(cb: DialogListener): () => void {
  dialogListeners.add(cb);
  cb(currentDialog);
  return () => {
    dialogListeners.delete(cb);
  };
}

export function subscribeAppToasts(cb: ToastListener): () => void {
  toastListeners.add(cb);
  cb([...activeToasts]);
  return () => {
    toastListeners.delete(cb);
  };
}

export function dismissCurrentDialog(confirmed: boolean = false): void {
  const active = currentDialog;
  if (!active) return;
  currentDialog = null;
  if (active.kind === 'confirm') {
    active.resolve(confirmed);
  } else {
    active.resolve();
  }
  emitDialog();
  advanceQueue();
}

export function dismissToast(id: number): void {
  activeToasts = activeToasts.filter((t) => t.id !== id);
  emitToasts();
}

function inferVariant(message: string): AppDialogVariant {
  const lower = (message || '').toLowerCase();
  if (
    lower.includes('خطأ') ||
    lower.includes('تعذر') ||
    lower.includes('فشل') ||
    lower.includes('لا يمكن') ||
    lower.includes('غير موجود') ||
    lower.includes('error')
  ) {
    return 'error';
  }
  if (lower.includes('يرجى') || lower.includes('لا يوجد') || lower.includes('تنبيه')) {
    return 'warning';
  }
  if (lower.includes('بنجاح') || lower.includes('تم ')) {
    return 'success';
  }
  return 'info';
}

export function showAppAlert(
  message: string,
  options?: {
    title?: string;
    variant?: AppDialogVariant;
    confirmText?: string;
  }
): Promise<void> {
  const variant = options?.variant || inferVariant(message);
  const title =
    options?.title ||
    (variant === 'error'
      ? 'تنبيه خطأ'
      : variant === 'warning'
        ? 'تنبيه'
        : variant === 'success'
          ? 'تم بنجاح'
          : 'إشعار');

  if (dialogListeners.size === 0) {
    console.warn(`[AppAlert] ${title}: ${message}`);
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    dialogQueue.push({
      id: nextId++,
      kind: 'alert',
      title,
      message,
      variant,
      confirmText: options?.confirmText || 'حسناً',
      resolve,
    });
    advanceQueue();
  });
}

export function showAppConfirm(
  message: string,
  options?: {
    title?: string;
    variant?: AppDialogVariant;
    confirmText?: string;
    cancelText?: string;
  }
): Promise<boolean> {
  if (dialogListeners.size === 0) {
    console.warn(`[AppConfirm skipped - no host] ${message}`);
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    dialogQueue.push({
      id: nextId++,
      kind: 'confirm',
      title: options?.title || 'تأكيد الإجراء',
      message,
      variant: options?.variant || 'warning',
      confirmText: options?.confirmText || 'تأكيد',
      cancelText: options?.cancelText || 'إلغاء',
      resolve,
    });
    advanceQueue();
  });
}

export function showAppToast(
  message: string,
  variant: AppDialogVariant = 'info',
  durationMs: number = 3500
): void {
  const id = nextId++;
  activeToasts = [...activeToasts.slice(-3), { id, message, variant }];
  emitToasts();
  if (durationMs > 0) {
    setTimeout(() => dismissToast(id), durationMs);
  }
}
