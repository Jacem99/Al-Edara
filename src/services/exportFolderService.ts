import {
  triggerBlobDownload,
  sanitizeFileNamePart,
  generatePdfBlobFromHtml,
  printHtmlDocument,
} from './pdfService';
import { sound } from './soundService';
import { isCapacitorNativeApp, saveExportedBlobNatively } from './nativeStorage';
import { showAppAlert } from './appDialogService';

const DB_NAME = 'al_edara_fs_prefs';
const STORE_NAME = 'handles';
const DIR_KEY = 'export_directory_handle';

export interface ExportFolderState {
  supported: boolean;
  folderName: string | null;
  hasNativeHandle: boolean;
  pickerFeedback: {
    message: string;
    blockedByIframe?: boolean;
  } | null;
}

type Listener = (state: ExportFolderState) => void;

let cachedDirHandle: FileSystemDirectoryHandle | null = null;
let idbLoadedOnce = false;
let lastPickerFeedback: { message: string; blockedByIframe?: boolean } | null = null;
const listeners = new Set<Listener>();

export function isNativeDirectoryPickerSupported(): boolean {
  if (isCapacitorNativeApp()) return false;
  return (
    typeof window !== 'undefined' &&
    typeof (window as any).showDirectoryPicker === 'function'
  );
}

export function isNativeSaveFilePickerSupported(): boolean {
  if (isCapacitorNativeApp()) return false;
  return (
    typeof window !== 'undefined' &&
    typeof (window as any).showSaveFilePicker === 'function'
  );
}

export function isRunningInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function getExportFolderState(): ExportFolderState {
  return {
    supported: isNativeDirectoryPickerSupported(),
    folderName: cachedDirHandle?.name || null,
    hasNativeHandle: Boolean(cachedDirHandle),
    pickerFeedback: lastPickerFeedback,
  };
}

export function subscribeExportFolder(cb: Listener): () => void {
  listeners.add(cb);
  cb(getExportFolderState());
  return () => {
    listeners.delete(cb);
  };
}

function notifyListeners() {
  const snapshot = getExportFolderState();
  listeners.forEach((cb) => cb(snapshot));
}

function openPrefsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function persistDirHandle(handle: FileSystemDirectoryHandle | null): Promise<void> {
  try {
    const db = await openPrefsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (handle) {
        store.put(handle, DIR_KEY);
      } else {
        store.delete(DIR_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IndexedDB errors
  }
}

export async function loadPersistedDirHandle(): Promise<FileSystemDirectoryHandle | null> {
  if (cachedDirHandle) return cachedDirHandle;
  if (idbLoadedOnce) return null;
  if (!isNativeDirectoryPickerSupported()) {
    idbLoadedOnce = true;
    return null;
  }

  try {
    const db = await openPrefsDb();
    const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DIR_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    idbLoadedOnce = true;

    if (handle) {
      cachedDirHandle = handle;
      notifyListeners();
    }
    return handle;
  } catch {
    idbLoadedOnce = true;
    return null;
  }
}

async function verifyHandlePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    const anyHandle = handle as any;
    if (typeof anyHandle.queryPermission === 'function') {
      const status = await anyHandle.queryPermission({ mode: 'readwrite' });
      if (status === 'granted') return true;
      if (typeof anyHandle.requestPermission === 'function') {
        const reqStatus = await anyHandle.requestPermission({ mode: 'readwrite' });
        return reqStatus === 'granted';
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export type PickFolderResult =
  | { status: 'ok'; handle: FileSystemDirectoryHandle; folderName: string }
  | { status: 'cancelled' }
  | { status: 'blocked_iframe'; reason: string }
  | { status: 'unsupported'; reason: string };

/**
 * Opens the native OS device file/folder picker directly so the user
 * selects a folder on their device for saving exported files.
 */
export async function pickExportDirectory(): Promise<PickFolderResult> {
  if (!isNativeDirectoryPickerSupported()) {
    const reason = 'هذا المتصفح لا يدعم فتح مدير ملفات الجهاز لاختيار مجلد الحفظ مباشرة.';
    lastPickerFeedback = { message: reason, blockedByIframe: false };
    notifyListeners();
    return {
      status: 'unsupported',
      reason,
    };
  }

  try {
    const handle: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({
      mode: 'readwrite',
    });
    cachedDirHandle = handle;
    idbLoadedOnce = true;
    lastPickerFeedback = null;
    await persistDirHandle(handle);
    notifyListeners();
    return { status: 'ok', handle, folderName: handle.name };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    if (isRunningInIframe() || err?.name === 'SecurityError') {
      const reason =
        'وضع المعاينة الحالي يمنع المتصفح من فتح ملفات الجهاز مباشرة. افتح التطبيق في نافذة مستقلة لاختيار المجلد من جهازك مباشرة.';
      lastPickerFeedback = { message: reason, blockedByIframe: true };
      notifyListeners();
      return {
        status: 'blocked_iframe',
        reason,
      };
    }
    const reason = err?.message || 'تعذر فتح نافذة اختيار مجلد من الجهاز.';
    lastPickerFeedback = { message: reason, blockedByIframe: false };
    notifyListeners();
    return {
      status: 'unsupported',
      reason,
    };
  }
}

export async function clearSelectedExportDirectory(): Promise<void> {
  cachedDirHandle = null;
  lastPickerFeedback = null;
  await persistDirHandle(null);
  notifyListeners();
}

export async function setExportDirectoryHandle(
  handle: FileSystemDirectoryHandle
): Promise<void> {
  cachedDirHandle = handle;
  idbLoadedOnce = true;
  lastPickerFeedback = null;
  await persistDirHandle(handle);
  notifyListeners();
}

export async function ensureExportDirectory(
  forcePrompt: boolean = false
): Promise<PickFolderResult> {
  if (!forcePrompt) {
    const existing = await loadPersistedDirHandle();
    if (existing) {
      const ok = await verifyHandlePermission(existing);
      if (ok) {
        return { status: 'ok', handle: existing, folderName: existing.name };
      }
    }
  }
  return pickExportDirectory();
}

export type PickSaveFileResult =
  | { status: 'ok'; handle: FileSystemFileHandle; fileName: string }
  | { status: 'cancelled' }
  | { status: 'blocked_iframe'; reason: string }
  | { status: 'unsupported'; reason: string };

function getPickerTypesForFileName(filename: string): any[] | undefined {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    return [
      {
        description: 'Excel Workbook (.xlsx)',
        accept: {
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
        },
      },
    ];
  }
  if (lower.endsWith('.pdf')) {
    return [
      {
        description: 'PDF Document (.pdf)',
        accept: {
          'application/pdf': ['.pdf'],
        },
      },
    ];
  }
  if (lower.endsWith('.db') || lower.endsWith('.sqlite')) {
    return [
      {
        description: 'SQLite Database (.db)',
        accept: {
          'application/x-sqlite3': ['.db', '.sqlite'],
        },
      },
    ];
  }
  if (lower.endsWith('.json')) {
    return [
      {
        description: 'JSON Archive (.json)',
        accept: {
          'application/json': ['.json'],
        },
      },
    ];
  }
  return undefined;
}

/**
 * Opens the native OS file save dialog directly so the user
 * picks the exact destination folder and file name on their personal device.
 */
export async function pickSaveFileDestination(
  suggestedFileName: string
): Promise<PickSaveFileResult> {
  if (!isNativeSaveFilePickerSupported()) {
    return {
      status: 'unsupported',
      reason: 'هذا المتصفح لا يدعم فتح مدير ملفات الجهاز لاختيار مكان الحفظ مباشرة.',
    };
  }

  const cleanName = sanitizeFileNamePart(suggestedFileName) || 'export';
  const types = getPickerTypesForFileName(cleanName);

  try {
    const handle: FileSystemFileHandle = await (window as any).showSaveFilePicker({
      suggestedName: cleanName,
      ...(types ? { types } : {}),
    });
    return { status: 'ok', handle, fileName: handle.name || cleanName };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    if (isRunningInIframe() || err?.name === 'SecurityError') {
      return {
        status: 'blocked_iframe',
        reason:
          'وضع المعاينة الحالي يمنع المتصفح من فتح ملفات الجهاز مباشرة. افتح التطبيق في نافذة مستقلة لاختيار مكان الحفظ من جهازك مباشرة.',
      };
    }
    return {
      status: 'unsupported',
      reason: err?.message || 'تعذر فتح نافذة حفظ الملف من الجهاز.',
    };
  }
}

export type ExportTargetResult =
  | { status: 'file_handle'; handle: FileSystemFileHandle; fileName: string }
  | { status: 'directory'; handle: FileSystemDirectoryHandle; folderName: string }
  | { status: 'download_fallback'; reason: string; blockedByIframe?: boolean }
  | { status: 'cancelled' };

/**
 * Resolves the destination device file/directory before exporting.
 * Opens the native OS device file or folder picker when requested or when no handle is active yet.
 */
export async function prepareExportTarget(options?: {
  forcePrompt?: boolean;
  suggestedFileName?: string;
  isBatch?: boolean;
  preferFileSavePicker?: boolean;
}): Promise<ExportTargetResult> {
  if (isCapacitorNativeApp()) {
    return {
      status: 'download_fallback',
      reason: 'سيتم حفظ الملف مباشرة في مجلد الإدارة داخل المستندات ومشاركته عبر نظام Android.',
      blockedByIframe: false,
    };
  }

  if (options?.preferFileSavePicker && !options?.isBatch && isNativeSaveFilePickerSupported()) {
    const fileRes = await pickSaveFileDestination(options.suggestedFileName || 'export');
    if (fileRes.status === 'ok') {
      return {
        status: 'file_handle',
        handle: fileRes.handle,
        fileName: fileRes.fileName,
      };
    }
    if (fileRes.status === 'cancelled') {
      return { status: 'cancelled' };
    }
    if (fileRes.status === 'blocked_iframe') {
      return {
        status: 'download_fallback',
        reason: fileRes.reason,
        blockedByIframe: true,
      };
    }
  }

  const res = await ensureExportDirectory(Boolean(options?.forcePrompt));

  if (res.status === 'ok') {
    return {
      status: 'directory',
      handle: res.handle,
      folderName: res.folderName,
    };
  }

  if (res.status === 'cancelled') {
    return { status: 'cancelled' };
  }

  return {
    status: 'download_fallback',
    reason: res.reason,
    blockedByIframe: res.status === 'blocked_iframe',
  };
}

export async function writeBlobToDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  filename: string,
  blob: Blob
): Promise<void> {
  const safeName = sanitizeFileNamePart(filename) || 'file';
  const fileHandle = await dirHandle.getFileHandle(safeName, { create: true });
  const writable = await (fileHandle as any).createWritable();
  await writable.write(blob);
  await writable.close();
}

export interface SaveFileResult {
  saved: boolean;
  cancelled?: boolean;
  isExternal?: boolean;
  mode: 'file_handle' | 'directory' | 'download';
  folderName?: string;
  fileName?: string;
}

/**
 * Saves an exported file directly into the user-selected device file or folder.
 * Falls back to browser download only if native picker access is unavailable/blocked.
 */
export async function saveExportedFile(
  blob: Blob,
  filename: string,
  options?: {
    forcePromptFolder?: boolean;
    preferFileSavePicker?: boolean;
    target?: ExportTargetResult;
  }
): Promise<SaveFileResult> {
  const cleanFileName = sanitizeFileNamePart(filename) || 'export';

  const target =
    options?.target ||
    (await prepareExportTarget({
      forcePrompt: options?.forcePromptFolder,
      preferFileSavePicker: options?.preferFileSavePicker,
      suggestedFileName: cleanFileName,
      isBatch: false,
    }));

  if (target.status === 'cancelled') {
    return { saved: false, cancelled: true, mode: 'directory' };
  }

  const playSoundForSavedFile = (name: string) => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.db') || lower.endsWith('.sqlite') || lower.endsWith('.json')) {
      return; // BackupSettingsView plays 'backup' sound explicitly
    }
    if (lower.endsWith('.pdf') || lower.endsWith('.xlsx')) {
      sound.playEvent('export');
    } else {
      sound.playEvent('save_files');
    }
  };

  if (target.status === 'file_handle') {
    const writable = await (target.handle as any).createWritable();
    await writable.write(blob);
    await writable.close();
    playSoundForSavedFile(target.fileName || cleanFileName);
    return {
      saved: true,
      mode: 'file_handle',
      fileName: target.fileName,
    };
  }

  if (target.status === 'directory') {
    await writeBlobToDirectoryHandle(target.handle, cleanFileName, blob);
    playSoundForSavedFile(cleanFileName);
    return {
      saved: true,
      mode: 'directory',
      folderName: target.folderName,
    };
  }

  if (isCapacitorNativeApp()) {
    const shareAfterSave = options?.target?.status !== 'download_fallback' || !cleanFileName.toLowerCase().endsWith('.json');
    const nativeRes = await saveExportedBlobNatively(blob, cleanFileName, {
      shareAfterSave,
    });
    playSoundForSavedFile(cleanFileName);
    return {
      saved: nativeRes.saved,
      isExternal: nativeRes.isExternal,
      mode: 'directory',
      folderName: nativeRes.folderLabel,
      fileName: cleanFileName,
    };
  }

  triggerBlobDownload(blob, cleanFileName);
  playSoundForSavedFile(cleanFileName);
  return {
    saved: true,
    mode: 'download',
  };
}

/**
 * Generates a PDF file from HTML and saves it directly inside the user-selected folder.
 */
export async function exportHtmlAsPdfToFolder(
  title: string,
  htmlContent: string,
  customFileName?: string
): Promise<SaveFileResult> {
  const filename = customFileName || `${sanitizeFileNamePart(title) || 'document'}.pdf`;
  const target = await prepareExportTarget({
    forcePrompt: true,
    suggestedFileName: filename,
  });
  if (target.status === 'cancelled') {
    return { saved: false, cancelled: true, mode: 'directory' };
  }

  try {
    const blob = await generatePdfBlobFromHtml(title, htmlContent);
    return await saveExportedFile(blob, filename, { target });
  } catch (err) {
    console.error('PDF generation failed:', err);
    if (isCapacitorNativeApp()) {
      await showAppAlert(
        'تعذر إنشاء ملف PDF على هذا الجهاز. يرجى المحاولة مرة أخرى.',
        { title: 'خطأ في تصدير PDF', variant: 'error' }
      );
      return { saved: false, mode: 'directory' };
    }
    printHtmlDocument(title, htmlContent);
    return { saved: true, mode: 'download' };
  }
}
