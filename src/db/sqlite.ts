/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Al-Edara (الإدارة) - Real Persistent SQLite Engine with Multi-Layer File Storage
 * 1. Host Disk File (/api/storage/db -> ./data/al_edara_database.db)
 * 2. Linked User Device File (File System Access API - FileSystemFileHandle)
 * 3. Origin Private File System (OPFS real browser file) + Persistent Storage API
 * 4. IndexedDB Binary Storage + pagehide/beforeunload beacon flush
 */

// @ts-ignore
import initSqlJs from 'sql.js/dist/sql-wasm-inline.js';
import type { Database, SqlValue, SqlJsStatic } from 'sql.js';
import { DEFAULT_MESSAGE_TEMPLATES } from '../constants/messageTemplates';
import {
  databaseManager,
  dbQuery as clientDbQuery,
  dbQueryOne as clientDbQueryOne,
  dbRun as clientDbRun,
  dbExecuteBatch as clientDbExecuteBatch,
  dbTransaction as clientDbTransaction,
} from './databaseClient';
import { applyStructuredMigrations, CURRENT_SCHEMA_VERSION } from './migrations';
import {
  ALL_BACKUP_TABLES,
  HR_PAYROLL_TABLES,
  type RestoreBackupOptions,
  type RestoreBackupResult,
} from './schemaConstants';
import {
  assertForeignKeyIntegrity,
  captureHrTablesSnapshot,
  hasAnyRowsInSnapshot,
  insertAllowlistedTablesInTx,
  isLegacyPreV3BinarySchema,
  isLegacyPreV3JsonTables,
  mergePreservedHrSnapshotInTx,
  type HrTablesSnapshot,
} from './backupHelpers';
import {
  isValidSqliteMagicHeader,
  validateOpenDatabaseSchema,
  verifyBackupChecksum,
} from './backupSchemaValidator';
import {
  NATIVE_SQLITE_DB_NAME,
  NativeSqliteAdapter,
  createNativeSqliteAdapter,
} from './nativeSqliteAdapter';
import type {
  AdapterWriteOptions,
  DatabaseAdapter,
  DbExecutor,
  SqlParam,
  SqlRunResult,
  SqlStatementBatchItem,
  TransactionRunner,
} from './types';
import {
  getNativeSectionsDirLabel,
  isCapacitorNativeApp,
  loadBinaryFromNativeStorage,
  saveBinaryToNativeStorage,
  writeSectionFilesToNativeStorage,
  listNativeStorageSectionFiles,
  getNativeStorageStatusInfo,
  hasExistingNativeDatabaseFiles,
  saveNativePreRestoreSafetyBackup,
  loadNativePreRestoreSafetyBackup,
} from '../services/nativeStorage';

const IDB_NAME = 'al_edara_offline_db';
const IDB_VERSION = 1;
const IDB_STORE = 'sqlite_storage';
const IDB_KEY_MAIN = 'main_sqlite_binary';
const IDB_KEY_AUTOBACKUP = 'pre_restore_safety_backup';
const IDB_KEY_META = 'storage_meta';
const IDB_KEY_DEVICE_FILE_HANDLE = 'linked_device_file_handle';
const IDB_KEY_DEVICE_FOLDER_HANDLE = 'linked_app_folder_handle';
export const APP_FOLDER_NAME = 'Al-Edara (الإدارة)';
export const APP_FOLDER_DB_FILENAME = 'Al_Edara_Database.db';
export const APP_SECTIONS_SUBFOLDER = 'بيانات_الأقسام';
export const APP_EXPORT_SUBFOLDER = 'التقارير_والملفات';
const OPFS_FILENAME = 'al_edara_main.db';
const SYNC_CHANNEL_NAME = 'al_edara_db_sync';
const SYNC_STORAGE_PING_KEY = 'al_edara_db_sync_ping';
const TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

let sqlEngine: SqlJsStatic | null = null;
let sqlDatabase: Database | null = null;
let initPromise: Promise<Database> | null = null;
let persistChain: Promise<void> = Promise.resolve();
let mirrorSyncChain: Promise<void> = Promise.resolve();
let mirrorDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let latestMirrorBinary: Uint8Array | null = null;
let hasPendingMirrorSync = false;
let lastSelfMirrorWriteAt = 0;
let dbWriteQueue: Promise<void> = Promise.resolve();
let syncPromise: Promise<boolean> | null = null;
let flushTimeout: ReturnType<typeof setTimeout> | null = null;
let hasPendingChanges = false;
let lifecycleListenersRegistered = false;
let lastKnownDeviceFileName: string | null = null;
let lastKnownAppFolderName: string | null = null;
let lastSavedIso: string | null = null;
let localDbUpdatedAt = 0;
let broadcastChannel: BroadcastChannel | null = null;
let idbPromise: Promise<IDBDatabase> | null = null;

const lastOpfsSectionSignatures = new Map<string, string>();
const lastAppFolderSectionSignatures = new Map<string, string>();
const lastServerSectionSignatures = new Map<string, string>();
const lastNativeSectionSignatures = new Map<string, string>();

function withDbLock<T>(task: () => Promise<T>): Promise<T> {
  const next = dbWriteQueue.then(task, task);
  dbWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function notifyOtherTabsOfDbUpdate(updatedAt: number) {
  const payload = { type: 'db_updated', updatedAt, sourceTabId: TAB_ID };
  try {
    broadcastChannel?.postMessage(payload);
  } catch (_) {}
  try {
    localStorage.setItem(SYNC_STORAGE_PING_KEY, JSON.stringify(payload));
  } catch (_) {}
}

export async function getSqlEngine(): Promise<SqlJsStatic> {
  if (isCapacitorNativeApp()) {
    throw new Error('محرك sql.js محظور على نظام Android؛ يعمل التطبيق عبر SQLite الأصلية فقط.');
  }
  if (sqlEngine) return sqlEngine;
  // @ts-ignore
  sqlEngine = await initSqlJs();
  return sqlEngine!;
}

// =========================================================================
// IndexedDB Helpers (Cached Connection for Fast Permanent Storage)
// =========================================================================
function openIDB(): Promise<IDBDatabase> {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        idbPromise = null;
      };
      db.onclose = () => {
        idbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      idbPromise = null;
      reject(request.error);
    };
  });
  return idbPromise;
}

async function getFromIDB<T = any>(key: string): Promise<T | null> {
  try {
    const idb = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('Could not read key from IndexedDB:', key, err);
    return null;
  }
}

async function putInIDB(key: string, value: any): Promise<boolean> {
  try {
    const idb = await openIDB();
    return await new Promise<boolean>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    });
  } catch (err) {
    console.error('Failed writing key to IndexedDB:', key, err);
    return false;
  }
}

async function deleteFromIDB(key: string): Promise<void> {
  try {
    const idb = await openIDB();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.error('Failed deleting key from IndexedDB:', key, err);
  }
}

const LS_FALLBACK_DB_KEY = 'al_edara_db_emergency_b64';
const LS_FALLBACK_TS_KEY = 'al_edara_db_emergency_ts';
let browserPersistedGranted = false;

export function isLocalHostDiskEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  if (isCapacitorNativeApp()) return false;
  const host = (window.location.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function isValidSqliteBytes(bytes: Uint8Array | null | undefined): bytes is Uint8Array {
  if (!bytes || bytes.length < 16) return false;
  return String.fromCharCode(...bytes.subarray(0, 15)) === 'SQLite format 3';
}

function saveEmergencyMirrorToLocalStorage(data: Uint8Array, updatedAt: number): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return false;
  // localStorage has ~5MB quota; guard at ~2.8MB binary (~3.7MB base64)
  if (data.length > 2.8 * 1024 * 1024) return false;
  try {
    let binaryStr = '';
    const chunkSize = 8192;
    for (let i = 0; i < data.length; i += chunkSize) {
      const chunk = data.subarray(i, i + chunkSize);
      binaryStr += String.fromCharCode.apply(null, chunk as unknown as number[]);
    }
    const b64 = btoa(binaryStr);
    window.localStorage.setItem(LS_FALLBACK_DB_KEY, b64);
    window.localStorage.setItem(LS_FALLBACK_TS_KEY, String(updatedAt));
    return true;
  } catch {
    return false;
  }
}

function clearEmergencyMirrorFromLocalStorage(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      window.localStorage.removeItem(LS_FALLBACK_DB_KEY);
      window.localStorage.removeItem(LS_FALLBACK_TS_KEY);
    }
  } catch {}
}

function loadEmergencyMirrorFromLocalStorage(): { bytes: Uint8Array; updatedAt: number } | null {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null;
    const b64 = window.localStorage.getItem(LS_FALLBACK_DB_KEY);
    if (!b64) return null;
    const binaryStr = atob(b64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    if (!isValidSqliteBytes(bytes)) return null;
    const updatedAt = Number(window.localStorage.getItem(LS_FALLBACK_TS_KEY) || 1);
    return { bytes, updatedAt };
  } catch {
    return null;
  }
}

async function loadBinaryFromIDB(key: string = IDB_KEY_MAIN): Promise<Uint8Array | null> {
  const res = await getFromIDB<any>(key);
  let bytes: Uint8Array | null = null;
  if (res instanceof Uint8Array) bytes = res;
  else if (res && res.buffer) bytes = new Uint8Array(res);
  return isValidSqliteBytes(bytes) ? bytes : null;
}

async function saveBinaryToIDB(
  data: Uint8Array,
  key: string = IDB_KEY_MAIN,
  updatedAtOverride?: number
): Promise<boolean> {
  try {
    const idb = await openIDB();
    const updatedAt = updatedAtOverride || Date.now();
    return await new Promise<boolean>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(new Uint8Array(data), key);
      if (key === IDB_KEY_MAIN) {
        store.put({ updatedAt, sourceTabId: TAB_ID }, IDB_KEY_META);
      }
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB commit aborted'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB commit failed'));
    });
  } catch (err) {
    console.error('Failed committing binary to IndexedDB:', key, err);
    return false;
  }
}

// =========================================================================
// OPFS (Origin Private File System) Helpers
// =========================================================================
async function requestBrowserPersistentStorage(): Promise<boolean> {
  if (browserPersistedGranted) return true;
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      const alreadyPersisted = await navigator.storage.persisted();
      if (alreadyPersisted) {
        browserPersistedGranted = true;
        return true;
      }
      if (typeof navigator.storage.persist === 'function') {
        const granted = await navigator.storage.persist();
        if (granted) browserPersistedGranted = true;
        return granted;
      }
    }
  } catch (_) {}
  return false;
}

async function saveBinaryToOPFS(data: Uint8Array): Promise<boolean> {
  try {
    if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') return false;
    const root = await navigator.storage.getDirectory();
    const fileHandle = await root.getFileHandle(OPFS_FILENAME, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(new Uint8Array(data));
    await writable.close();
    return true;
  } catch (err) {
    console.warn('OPFS save skipped:', err);
    return false;
  }
}

async function loadBinaryFromOPFS(): Promise<{ bytes: Uint8Array; updatedAt: number } | null> {
  try {
    if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') return null;
    const root = await navigator.storage.getDirectory();
    const fileHandle = await root.getFileHandle(OPFS_FILENAME, { create: false });
    const file = await fileHandle.getFile();
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!isValidSqliteBytes(bytes)) return null;
    return { bytes, updatedAt: file.lastModified || 0 };
  } catch {
    return null;
  }
}

// =========================================================================
// Device File & Unified Program Folder Handle (File System Access API)
// =========================================================================
export function isDeviceFileAccessSupported(): boolean {
  if (isCapacitorNativeApp()) return false;
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window && 'showOpenFilePicker' in window;
}

export function isDeviceDirectoryAccessSupported(): boolean {
  if (isCapacitorNativeApp()) return false;
  return typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';
}

async function getSavedDeviceFileHandle(): Promise<any | null> {
  try {
    const handle = await getFromIDB<any>(IDB_KEY_DEVICE_FILE_HANDLE);
    if (handle && handle.name) {
      lastKnownDeviceFileName = handle.name;
    }
    return handle || null;
  } catch {
    return null;
  }
}

export async function getSavedAppFolderHandle(): Promise<any | null> {
  try {
    const handle = await getFromIDB<any>(IDB_KEY_DEVICE_FOLDER_HANDLE);
    if (handle && handle.name) {
      lastKnownAppFolderName = handle.name;
    }
    return handle || null;
  } catch {
    return null;
  }
}

async function writeToLinkedAppFolder(data: Uint8Array): Promise<boolean> {
  try {
    const folderHandle = await getSavedAppFolderHandle();
    if (!folderHandle) return false;
    const perm = await folderHandle.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') return false;
    const fileHandle = await folderHandle.getFileHandle(APP_FOLDER_DB_FILENAME, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(new Uint8Array(data));
    await writable.close();
    return true;
  } catch (err) {
    console.warn('App folder auto-write skipped:', err);
    return false;
  }
}

async function loadBinaryFromLinkedAppFolder(): Promise<{ bytes: Uint8Array; updatedAt: number } | null> {
  try {
    const folderHandle = await getSavedAppFolderHandle();
    if (!folderHandle) return null;
    const perm = await folderHandle.queryPermission?.({ mode: 'read' });
    if (perm !== 'granted') return null;
    const fileHandle = await folderHandle.getFileHandle(APP_FOLDER_DB_FILENAME, { create: false });
    const file = await fileHandle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < 16) return null;
    const header = String.fromCharCode(...bytes.subarray(0, 15));
    if (header !== 'SQLite format 3') return null;
    return { bytes, updatedAt: file.lastModified || 0 };
  } catch {
    return null;
  }
}

async function writeToSingleDeviceFile(data: Uint8Array): Promise<boolean> {
  try {
    const handle = await getSavedDeviceFileHandle();
    if (!handle) return false;
    const perm = await handle.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') return false;
    const writable = await handle.createWritable();
    await writable.write(new Uint8Array(data));
    await writable.close();
    return true;
  } catch (err) {
    console.warn('Device file auto-write skipped:', err);
    return false;
  }
}

async function loadBinaryFromSingleDeviceFile(): Promise<{ bytes: Uint8Array; updatedAt: number } | null> {
  try {
    const handle = await getSavedDeviceFileHandle();
    if (!handle) return null;
    const perm = await handle.queryPermission?.({ mode: 'read' });
    if (perm !== 'granted') return null;
    const file = await handle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isValidSqliteBytes(bytes)) return null;
    return { bytes, updatedAt: file.lastModified || 0 };
  } catch {
    return null;
  }
}

async function writeToLinkedDeviceFile(data: Uint8Array): Promise<boolean> {
  const [folderRes, fileRes] = await Promise.allSettled([
    writeToLinkedAppFolder(data),
    writeToSingleDeviceFile(data),
  ]);
  return (
    (folderRes.status === 'fulfilled' && folderRes.value) ||
    (fileRes.status === 'fulfilled' && fileRes.value)
  );
}

async function loadBinaryFromLinkedDeviceFile(): Promise<{ bytes: Uint8Array; updatedAt: number } | null> {
  const [folderRes, fileRes] = await Promise.all([
    loadBinaryFromLinkedAppFolder(),
    loadBinaryFromSingleDeviceFile(),
  ]);
  if (folderRes && fileRes) {
    return folderRes.updatedAt >= fileRes.updatedAt ? folderRes : fileRes;
  }
  return folderRes || fileRes || null;
}

export interface LinkAppFolderResult {
  folderName: string;
  dbFileName: string;
  exportSubfolderHandle: FileSystemDirectoryHandle | null;
  existingDbFound: boolean;
  existingSizeBytes?: number;
  existingLastModifiedIso?: string;
}

/**
 * Opens or creates a folder named after the program ("Al-Edara (الإدارة)") on the user's device,
 * routes all SQLite persistence to Al_Edara_Database.db inside it, and prepares the exports subfolder.
 */
export async function linkAppStorageFolder(): Promise<LinkAppFolderResult> {
  if (isCapacitorNativeApp()) {
    throw new Error(
      'يتم الحفظ تلقائياً وبشكل دائم داخل قاعدة بيانات SQLite الأصلية لتطبيق Android دون الحاجة لربط مجلد متصفح.'
    );
  }
  if (!isDeviceDirectoryAccessSupported()) {
    throw new Error(
      'المتصفح الحالي لا يدعم اختيار مجلد مباشر من الجهاز. استخدم متصفح Chrome أو Edge الحديث على الحاسوب أو الأندرويد.'
    );
  }

  let pickedHandle: any;
  try {
    pickedHandle = await (window as any).showDirectoryPicker({
      id: 'al-edara-storage',
      mode: 'readwrite',
    });
  } catch (err: any) {
    if (err?.name === 'SecurityError') {
      throw new Error(
        'وضع المعاينة الحالي يمنع فتح مجلدات الجهاز مباشرة. افتح التطبيق في نافذة أو تبويب مستقل لإنشاء وربط مجلد البرنامج.'
      );
    }
    throw err;
  }

  const perm = await pickedHandle.requestPermission?.({ mode: 'readwrite' });
  if (perm !== 'granted') {
    throw new Error('لم يتم منح صلاحية القراءة والكتابة للمجلد المختار.');
  }

  let appDir = pickedHandle;
  if (pickedHandle.name !== APP_FOLDER_NAME && pickedHandle.name !== 'Al-Edara') {
    appDir = await pickedHandle.getDirectoryHandle(APP_FOLDER_NAME, { create: true });
  }

  let exportSubfolderHandle: FileSystemDirectoryHandle | null = null;
  try {
    exportSubfolderHandle = await appDir.getDirectoryHandle(APP_EXPORT_SUBFOLDER, { create: true });
  } catch {
    exportSubfolderHandle = appDir;
  }

  try {
    await appDir.getDirectoryHandle(APP_SECTIONS_SUBFOLDER, { create: true });
  } catch {}

  await putInIDB(IDB_KEY_DEVICE_FOLDER_HANDLE, appDir);
  lastKnownAppFolderName = appDir.name;

  // Check if a valid database already exists inside the app folder before writing
  let existingDbFound = false;
  let existingSizeBytes: number | undefined;
  let existingLastModifiedIso: string | undefined;
  try {
    const existingHandle = await appDir.getFileHandle(APP_FOLDER_DB_FILENAME, { create: false });
    const existingFile = await existingHandle.getFile();
    const existingBytes = new Uint8Array(await existingFile.arrayBuffer());
    if (existingBytes.length >= 16) {
      const header = String.fromCharCode(...existingBytes.subarray(0, 15));
      if (header === 'SQLite format 3') {
        existingDbFound = true;
        existingSizeBytes = existingBytes.length;
        existingLastModifiedIso = existingFile.lastModified
          ? new Date(existingFile.lastModified).toISOString()
          : undefined;
      }
    }
  } catch {
    existingDbFound = false;
  }

  if (!existingDbFound) {
    const db = await getDatabase();
    if (!db) {
      throw new Error('تعذر تصدير قاعدة بيانات الويب.');
    }
    const binary = db.export();
    await writeToLinkedAppFolder(binary);
    await persistAllSectionFiles(db, true);
    localDbUpdatedAt = Math.max(localDbUpdatedAt, Date.now());
    lastSavedIso = new Date(localDbUpdatedAt).toISOString();
  }

  return {
    folderName: appDir.name,
    dbFileName: APP_FOLDER_DB_FILENAME,
    exportSubfolderHandle,
    existingDbFound,
    existingSizeBytes,
    existingLastModifiedIso,
  };
}

export async function commitCurrentDbToAppFolder(): Promise<void> {
  if (isCapacitorNativeApp()) {
    throw new Error('هذه الوظيفة مخصصة لمتصفح الويب فقط؛ يعمل تطبيق Android على SQLite الأصلية.');
  }
  const appDir = await getSavedAppFolderHandle();
  if (!appDir) {
    throw new Error('لا يوجد مجلد برنامج مرتبط حالياً.');
  }
  const perm = await appDir.requestPermission?.({ mode: 'readwrite' });
  if (perm !== 'granted') {
    throw new Error('لم يتم منح صلاحية الكتابة داخل مجلد البرنامج.');
  }

  // Preserve safety copy inside folder if an earlier valid DB existed
  try {
    const existingHandle = await appDir.getFileHandle(APP_FOLDER_DB_FILENAME, { create: false });
    const existingFile = await existingHandle.getFile();
    const existingBytes = new Uint8Array(await existingFile.arrayBuffer());
    if (existingBytes.length >= 16) {
      const bakHandle = await appDir.getFileHandle('Al_Edara_Database.bak.db', { create: true });
      const bakWritable = await bakHandle.createWritable();
      await bakWritable.write(existingBytes);
      await bakWritable.close();
    }
  } catch {}

  const db = await getDatabase();
  if (!db) {
    throw new Error('تعذر تصدير قاعدة بيانات الويب.');
  }
  const ok = await writeToLinkedAppFolder(db.export());
  if (!ok) {
    throw new Error('تعذر الكتابة داخل ملف قاعدة البيانات في المجلد.');
  }
  await persistAllSectionFiles(db, true);
  localDbUpdatedAt = Math.max(localDbUpdatedAt, Date.now());
  lastSavedIso = new Date(localDbUpdatedAt).toISOString();
}

export async function restoreDbFromLinkedAppFolder(): Promise<{
  success: boolean;
  message: string;
  recordCount: number;
}> {
  if (isCapacitorNativeApp()) {
    throw new Error('هذه الوظيفة مخصصة لمتصفح الويب فقط.');
  }
  const folderResult = await loadBinaryFromLinkedAppFolder();
  if (!folderResult) {
    throw new Error('تعذر قراءة ملف قاعدة البيانات من مجلد البرنامج.');
  }
  return restoreCompleteBackup(folderResult.bytes);
}

export async function getAppExportSubfolderHandleIfGranted(): Promise<FileSystemDirectoryHandle | null> {
  if (isCapacitorNativeApp()) return null;
  try {
    const folderHandle = await getSavedAppFolderHandle();
    if (!folderHandle) return null;
    const perm = await folderHandle.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') return null;
    return await folderHandle.getDirectoryHandle(APP_EXPORT_SUBFOLDER, { create: true });
  } catch {
    return null;
  }
}

export async function requestAppFolderPermission(): Promise<boolean> {
  if (isCapacitorNativeApp()) return false;
  const folderHandle = await getSavedAppFolderHandle();
  if (!folderHandle) return false;
  try {
    const perm = await folderHandle.requestPermission?.({ mode: 'readwrite' });
    if (perm === 'granted') {
      try {
        const existingHandle = await folderHandle.getFileHandle(APP_FOLDER_DB_FILENAME, { create: false });
        const existingFile = await existingHandle.getFile();
        const existingBytes = new Uint8Array(await existingFile.arrayBuffer());
        if (isValidSqliteBytes(existingBytes)) {
          const bakHandle = await folderHandle.getFileHandle('Al_Edara_Database.bak.db', { create: true });
          const bakWritable = await bakHandle.createWritable();
          await bakWritable.write(existingBytes);
          await bakWritable.close();
        }
      } catch {}

      const db = await getDatabase();
      if (!db) return false;
      await writeToLinkedAppFolder(db.export());
      await persistAllSectionFiles(db, true);
      return true;
    }
  } catch (e) {
    console.warn('App folder permission request rejected:', e);
  }
  return false;
}

export async function unlinkAppStorageFolder(): Promise<void> {
  lastKnownAppFolderName = null;
  await deleteFromIDB(IDB_KEY_DEVICE_FOLDER_HANDLE);
}

export async function linkNewDeviceFile(): Promise<{ fileName: string }> {
  if (isCapacitorNativeApp()) {
    throw new Error('هذه الوظيفة مخصصة لمتصفح الويب فقط؛ يعمل تطبيق Android على SQLite الأصلية.');
  }
  if (!isDeviceFileAccessSupported()) {
    throw new Error('المتصفح الحالي لا يدعم الوصول المباشر لملفات الجهاز (يمكنك استخدام زر التصدير اليدوي أو متصفح Chrome/Edge الحديث).');
  }

  let handle: any;
  try {
    const picker = (window as any).showSaveFilePicker;
    handle = await picker({
      suggestedName: 'Al_Edara_Database.db',
      types: [
        {
          description: 'SQLite Database File (.db)',
          accept: { 'application/x-sqlite3': ['.db', '.sqlite'] },
        },
      ],
    });
  } catch (err: any) {
    if (err?.name === 'SecurityError') {
      throw new Error('وضع المعاينة الحالي يمنع ربط ملف مباشر من الجهاز. افتح البرنامج في نافذة/تبويب مستقل للربط المباشر.');
    }
    throw err;
  }

  await putInIDB(IDB_KEY_DEVICE_FILE_HANDLE, handle);
  lastKnownDeviceFileName = handle.name;

  const db = await getDatabase();
  if (!db) {
    throw new Error('تعذر تصدير قاعدة بيانات الويب.');
  }
  const binary = db.export();
  const writable = await handle.createWritable();
  await writable.write(new Uint8Array(binary));
  await writable.close();

  return { fileName: handle.name };
}

export async function linkExistingDeviceFile(loadIntoApp: boolean = true): Promise<{ fileName: string; loadedFromDisk: boolean }> {
  if (isCapacitorNativeApp()) {
    throw new Error('هذه الوظيفة مخصصة لمتصفح الويب فقط.');
  }
  if (!isDeviceFileAccessSupported()) {
    throw new Error('المتصفح الحالي لا يدعم الوصول المباشر لملفات الجهاز.');
  }

  let handle: any;
  try {
    const picker = (window as any).showOpenFilePicker;
    const picked = await picker({
      multiple: false,
      types: [
        {
          description: 'SQLite Database File (.db)',
          accept: { 'application/x-sqlite3': ['.db', '.sqlite'] },
        },
      ],
    });
    handle = picked?.[0];
  } catch (err: any) {
    if (err?.name === 'SecurityError') {
      throw new Error('وضع المعاينة الحالي يمنع فتح ملف مباشر من الجهاز. افتح البرنامج في نافذة/تبويب مستقل للربط المباشر.');
    }
    throw err;
  }

  const perm = await handle.requestPermission?.({ mode: 'readwrite' });
  if (perm !== 'granted') {
    throw new Error('لم يتم منح صلاحية القراءة والكتابة للملف المختار.');
  }

  await putInIDB(IDB_KEY_DEVICE_FILE_HANDLE, handle);
  lastKnownDeviceFileName = handle.name;

  let loadedFromDisk = false;
  if (loadIntoApp) {
    const file = await handle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length >= 16) {
      const header = String.fromCharCode(...bytes.subarray(0, 15));
      if (header === 'SQLite format 3') {
        await restoreCompleteBackup(bytes);
        loadedFromDisk = true;
      }
    }
  }

  if (!loadedFromDisk) {
    const db = await getDatabase();
    if (!db) {
      throw new Error('تعذر تصدير قاعدة بيانات الويب.');
    }
    await writeToLinkedDeviceFile(db.export());
  }

  return { fileName: handle.name, loadedFromDisk };
}

export async function requestDeviceFilePermission(): Promise<boolean> {
  if (isCapacitorNativeApp()) return false;
  const handle = await getSavedDeviceFileHandle();
  if (!handle) return false;
  try {
    const perm = await handle.requestPermission?.({ mode: 'readwrite' });
    if (perm === 'granted' && sqlDatabase) {
      await writeToLinkedDeviceFile(sqlDatabase.export());
      return true;
    }
  } catch (e) {
    console.warn('Permission request rejected:', e);
  }
  return false;
}

export async function unlinkDeviceFile(): Promise<void> {
  lastKnownDeviceFileName = null;
  await deleteFromIDB(IDB_KEY_DEVICE_FILE_HANDLE);
}

// =========================================================================
// Local Host Disk File Persistence (/api/storage/db) - localhost only
// =========================================================================
async function loadBinaryFromServerDisk(): Promise<{ bytes: Uint8Array; updatedAt: number } | null> {
  if (!isLocalHostDiskEnvironment()) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch('/api/storage/db', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const updatedHeader = res.headers.get('X-Db-Updated-At');
    const updatedAt = updatedHeader ? Number(updatedHeader) : 0;
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!isValidSqliteBytes(bytes)) return null;
    return { bytes, updatedAt };
  } catch {
    return null;
  }
}

async function saveBinaryToServerDisk(data: Uint8Array): Promise<boolean> {
  if (!isLocalHostDiskEnvironment()) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const copy = new Uint8Array(data);
    const res = await fetch('/api/storage/db', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: copy.buffer,
      keepalive: true,
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

// =========================================================================
// Unified Multi-Layer Permanent Personal-Device Persistence Engine
// =========================================================================
interface PersistOptions {
  knownUpdatedAt?: number;
  silentSync?: boolean;
  awaitAllMirrors?: boolean;
}

function enqueueBackgroundMirrorSync(binary: Uint8Array, immediate: boolean = false): Promise<void> {
  latestMirrorBinary = binary;
  hasPendingMirrorSync = true;

  const runMirrorFlush = () => {
    const targetBinary = latestMirrorBinary;
    if (!targetBinary) {
      hasPendingMirrorSync = false;
      return Promise.resolve();
    }
    mirrorSyncChain = mirrorSyncChain
      .catch(() => {})
      .then(async () => {
        await Promise.allSettled([
          saveBinaryToOPFS(targetBinary),
          writeToLinkedDeviceFile(targetBinary),
          saveBinaryToServerDisk(targetBinary),
        ]);
        lastSelfMirrorWriteAt = Date.now();
        if (sqlDatabase) {
          await persistAllSectionFiles(sqlDatabase, false);
        }
        if (latestMirrorBinary === targetBinary) {
          hasPendingMirrorSync = false;
        }
      });
    return mirrorSyncChain;
  };

  if (mirrorDebounceTimer) {
    clearTimeout(mirrorDebounceTimer);
    mirrorDebounceTimer = null;
  }

  if (immediate) {
    return runMirrorFlush();
  }

  mirrorDebounceTimer = setTimeout(() => {
    mirrorDebounceTimer = null;
    void runMirrorFlush();
  }, 350);

  return Promise.resolve();
}

async function persistBinaryEverywhere(
  binary: Uint8Array,
  options?: PersistOptions
): Promise<void> {
  const commitTimestamp = options?.knownUpdatedAt || Date.now();
  const isNative = isCapacitorNativeApp();

  if (!isNative && !browserPersistedGranted) {
    void requestBrowserPersistentStorage();
  }

  // On Android/Capacitor APK, commit synchronously to native private internal app storage alongside IndexedDB
  const [idbOk, nativeOk] = await Promise.all([
    saveBinaryToIDB(binary, IDB_KEY_MAIN, commitTimestamp),
    isNative ? saveBinaryToNativeStorage(binary, commitTimestamp) : Promise.resolve(false),
  ]);

  if ((isNative ? nativeOk : idbOk) && !options?.awaitAllMirrors) {
    clearEmergencyMirrorFromLocalStorage();
    hasPendingChanges = false;
    localDbUpdatedAt = Math.max(localDbUpdatedAt, commitTimestamp);
    lastSavedIso = new Date(localDbUpdatedAt).toISOString();

    if (!options?.silentSync) {
      notifyOtherTabsOfDbUpdate(localDbUpdatedAt);
    }

    // Coalesced background mirror to OPFS, Linked Device Folder/File, and changed section JSON files
    void enqueueBackgroundMirrorSync(binary, false);
    return;
  }

  // Full synchronous multi-layer flush (when explicitly requested or if primary commit failed)
  if (mirrorDebounceTimer) {
    clearTimeout(mirrorDebounceTimer);
    mirrorDebounceTimer = null;
  }

  const sectionSyncPromise = sqlDatabase
    ? persistAllSectionFiles(sqlDatabase, Boolean(options?.awaitAllMirrors))
    : Promise.resolve();

  const [opfsRes, linkedRes] = await Promise.allSettled([
    saveBinaryToOPFS(binary),
    writeToLinkedDeviceFile(binary),
    saveBinaryToServerDisk(binary),
    sectionSyncPromise,
  ]);

  const opfsOk = opfsRes.status === 'fulfilled' && opfsRes.value;
  const linkedOk = linkedRes.status === 'fulfilled' && linkedRes.value;
  if (opfsOk || linkedOk) {
    lastSelfMirrorWriteAt = Date.now();
  }

  let emergencySaved = false;
  if (nativeOk || idbOk || opfsOk) {
    clearEmergencyMirrorFromLocalStorage();
  } else if (!isNative) {
    // Web Preview last-resort fallback only; never used on Android Native SQLite
    emergencySaved = saveEmergencyMirrorToLocalStorage(binary, commitTimestamp);
  }

  const anyPersonalDeviceSucceeded = nativeOk || idbOk || opfsOk || linkedOk || emergencySaved;

  if (!anyPersonalDeviceSucceeded) {
    hasPendingChanges = true;
    throw new Error('تعذر حفظ قاعدة البيانات بشكل دائم على جهازك الشخصي.');
  }

  hasPendingChanges = false;
  hasPendingMirrorSync = false;
  localDbUpdatedAt = Math.max(localDbUpdatedAt, commitTimestamp);
  lastSavedIso = new Date(localDbUpdatedAt).toISOString();

  if (!options?.silentSync) {
    notifyOtherTabsOfDbUpdate(localDbUpdatedAt);
  }
}

function enqueuePersist(binary: Uint8Array, options?: PersistOptions): Promise<void> {
  persistChain = persistChain
    .catch(() => {})
    .then(() => persistBinaryEverywhere(binary, options));
  return persistChain;
}

export async function syncDatabaseFromStorageIfNewer(): Promise<boolean> {
  if (isCapacitorNativeApp()) return false;
  if (typeof window === 'undefined' || !sqlDatabase || hasPendingChanges || hasPendingMirrorSync) return false;
  if (syncPromise) return syncPromise;

  syncPromise = withDbLock(async () => {
    try {
      if (!sqlDatabase || hasPendingChanges || hasPendingMirrorSync) return false;

      const isLocalHost = isLocalHostDiskEnvironment();
      const [idbMeta, opfsResult, linkedFileResult, serverStatusRes] = await Promise.all([
        getFromIDB<{ updatedAt?: number; sourceTabId?: string }>(IDB_KEY_META),
        loadBinaryFromOPFS(),
        loadBinaryFromLinkedDeviceFile(),
        isLocalHost
          ? fetch('/api/storage/status', { cache: 'no-store' })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const serverUpdatedAt = isLocalHost ? Number(serverStatusRes?.updatedAt || 0) : 0;
      const idbUpdatedAt = Number(idbMeta?.updatedAt || 0);
      const rawOpfsUpdatedAt = Number(opfsResult?.updatedAt || 0);
      const rawLinkedUpdatedAt = Number(linkedFileResult?.updatedAt || 0);
      const opfsUpdatedAt = rawOpfsUpdatedAt <= lastSelfMirrorWriteAt + 2000 ? 0 : rawOpfsUpdatedAt;
      const linkedUpdatedAt = rawLinkedUpdatedAt <= lastSelfMirrorWriteAt + 2000 ? 0 : rawLinkedUpdatedAt;

      const newestExternalAt = Math.max(
        idbMeta?.sourceTabId !== TAB_ID ? idbUpdatedAt : 0,
        serverUpdatedAt,
        opfsUpdatedAt,
        linkedUpdatedAt
      );

      // Ignore tiny filesystem timestamp jitter (< 1500ms) unless explicit IDB cross-tab write happened
      const hasExplicitIdbUpdate =
        Boolean(idbMeta?.sourceTabId && idbMeta.sourceTabId !== TAB_ID && idbUpdatedAt > localDbUpdatedAt);
      const hasNewerFileUpdate = newestExternalAt > localDbUpdatedAt + 1500;

      if (!hasExplicitIdbUpdate && !hasNewerFileUpdate) {
        return false;
      }

      const [idbBinary, serverResult] = await Promise.all([
        loadBinaryFromIDB(IDB_KEY_MAIN),
        isLocalHost && serverUpdatedAt > localDbUpdatedAt + 1500
          ? loadBinaryFromServerDisk()
          : Promise.resolve(null),
      ]);

      type Candidate = { bytes: Uint8Array; updatedAt: number; source: string };
      const candidates: Candidate[] = [];
      if (linkedFileResult && linkedFileResult.bytes.length >= 16 && linkedUpdatedAt > 0) {
        candidates.push({ bytes: linkedFileResult.bytes, updatedAt: linkedUpdatedAt, source: 'linked-device-file' });
      }
      if (idbBinary && idbBinary.length >= 16) {
        candidates.push({ bytes: idbBinary, updatedAt: idbUpdatedAt || 1, source: 'idb' });
      }
      if (opfsResult && opfsResult.bytes.length >= 16 && opfsUpdatedAt > 0) {
        candidates.push({ bytes: opfsResult.bytes, updatedAt: opfsUpdatedAt, source: 'opfs' });
      }
      if (serverResult && serverResult.bytes.length >= 16) {
        candidates.push({ bytes: serverResult.bytes, updatedAt: serverResult.updatedAt || 1, source: 'server-disk' });
      }

      candidates.sort((a, b) => b.updatedAt - a.updatedAt);
      const SQL = await getSqlEngine();

      for (const candidate of candidates) {
        if (candidate.updatedAt <= localDbUpdatedAt) continue;
        try {
          const nextDb = new SQL.Database(candidate.bytes);
          const integrity = nextDb.exec('PRAGMA integrity_check;');
          if (integrity && integrity[0]?.values[0]?.[0] === 'ok') {
            await runMigrationsOnDatabase(nextDb);
            const prevDb = sqlDatabase;
            sqlDatabase = nextDb;
            prevDb?.close();
            localDbUpdatedAt = candidate.updatedAt;
            lastSavedIso = new Date(localDbUpdatedAt).toISOString();
            window.dispatchEvent(
              new CustomEvent('al-edara-db-synced', {
                detail: { updatedAt: localDbUpdatedAt, source: candidate.source },
              })
            );
            return true;
          }
          nextDb.close();
        } catch (err) {
          console.warn(`Failed syncing DB from ${candidate.source}:`, err);
        }
      }

      return false;
    } catch (err) {
      console.warn('Cross-tab DB sync check skipped:', err);
      return false;
    }
  }).finally(() => {
    syncPromise = null;
  });

  return syncPromise;
}

function registerLifecycleFlushHandlers() {
  if (isCapacitorNativeApp() || lifecycleListenersRegistered || typeof window === 'undefined') return;
  lifecycleListenersRegistered = true;

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      broadcastChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      broadcastChannel.addEventListener('message', (event) => {
        const msg = event.data;
        if (
          msg?.type === 'db_updated' &&
          msg.sourceTabId !== TAB_ID &&
          Number(msg.updatedAt || 0) > localDbUpdatedAt
        ) {
          void syncDatabaseFromStorageIfNewer();
        }
      });
    } catch (_) {
      broadcastChannel = null;
    }
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== SYNC_STORAGE_PING_KEY || !event.newValue) return;
    try {
      const msg = JSON.parse(event.newValue);
      if (
        msg?.sourceTabId !== TAB_ID &&
        Number(msg.updatedAt || 0) > localDbUpdatedAt
      ) {
        void syncDatabaseFromStorageIfNewer();
      }
    } catch (_) {}
  });

  const flushSyncWithBeacon = () => {
    // Only flush if this tab actually has unsaved pending changes or un-flushed secondary mirrors
    if (!sqlDatabase || (!hasPendingChanges && !hasPendingMirrorSync)) return;
    if (flushTimeout) {
      clearTimeout(flushTimeout);
      flushTimeout = null;
    }
    try {
      const binary = hasPendingChanges ? sqlDatabase.export() : (latestMirrorBinary || sqlDatabase.export());
      if (isLocalHostDiskEnvironment() && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([new Uint8Array(binary)], { type: 'application/octet-stream' });
        navigator.sendBeacon('/api/storage/db', blob);
      }
      if (hasPendingChanges) {
        void enqueuePersist(binary, { awaitAllMirrors: true });
      } else if (hasPendingMirrorSync) {
        void enqueueBackgroundMirrorSync(binary, true);
      }
    } catch (_) {}
  };

  window.addEventListener('pagehide', flushSyncWithBeacon);
  window.addEventListener('beforeunload', flushSyncWithBeacon);
  window.addEventListener('focus', () => {
    void syncDatabaseFromStorageIfNewer();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushSyncWithBeacon();
    } else if (document.visibilityState === 'visible') {
      void syncDatabaseFromStorageIfNewer();
    }
  });
}

// Immediate + serialized persist trigger (Web Preview only; Android writes directly to native SQLite)
export function scheduleDatabasePersist() {
  if (isCapacitorNativeApp()) {
    return;
  }
  hasPendingChanges = true;
  if (flushTimeout) clearTimeout(flushTimeout);
  flushTimeout = setTimeout(() => {
    flushTimeout = null;
    if (sqlDatabase) {
      try {
        const binary = sqlDatabase.export();
        void enqueuePersist(binary);
      } catch (e) {
        console.error('Error during auto-exporting SQLite database:', e);
      }
    }
  }, 50);
}

// Force immediate flush across storage layers (WAL checkpoint on Android; multi-layer persist on Web)
export async function forcePersistDatabase(): Promise<void> {
  return withDbLock(async () => {
    if (isCapacitorNativeApp()) {
      const adapter = getNativeSqliteAdapter();
      if (!adapter.isOpen()) {
        return;
      }
      await adapter.waitForIdleWrites();
      if (await adapter.isInTransaction()) {
        throw new Error('توجد معاملة نشطة لم تكتمل بعد؛ تعذر تنفيذ WAL checkpoint.');
      }
      await adapter.checkpointWal('TRUNCATE');
      localDbUpdatedAt = Math.max(localDbUpdatedAt, Date.now());
      lastSavedIso = new Date(localDbUpdatedAt).toISOString();
      await persistAllSectionFiles(undefined, false);
      return;
    }

    const db = await getDatabase();
    if (!db) {
      throw new Error('قاعدة بيانات الويب غير مهيأة.');
    }
    if (flushTimeout) {
      clearTimeout(flushTimeout);
      flushTimeout = null;
    }
    const binary = db.export();
    await enqueuePersist(binary, { awaitAllMirrors: true });
  });
}

export interface PermanentStorageStatus {
  browserPersisted: boolean;
  opfsAvailable: boolean;
  lastSavedIso?: string | null;
  nativeAndroid?: {
    isNative: boolean;
    platform: string;
    exists: boolean;
    filePath: string;
    sizeBytes?: number;
    updatedAtIso?: string | null;
  };
  serverFile: {
    reachable: boolean;
    exists: boolean;
    filePath?: string;
    sizeBytes?: number;
    updatedAtIso?: string;
  };
  linkedDeviceFile: {
    supported: boolean;
    linked: boolean;
    fileName?: string | null;
    permission?: string;
  };
  linkedAppFolder: {
    supported: boolean;
    linked: boolean;
    folderName?: string | null;
    dbFileName: string;
    permission?: string;
    fileSizeBytes?: number;
    lastModifiedIso?: string | null;
  };
}

export async function getPermanentStorageStatus(): Promise<PermanentStorageStatus> {
  const isNative = isCapacitorNativeApp();
  if (isNative) {
    const [nativeStorageInfo, preRestoreSafety] = await Promise.all([
      getNativeStorageStatusInfo().catch(() => ({
        isNative: true,
        platform: 'android',
        exists: false,
        filePath: `databases/${NATIVE_SQLITE_DB_NAME}SQLite.db`,
        sizeBytes: undefined as number | undefined,
        updatedAtIso: null as string | null,
      })),
      loadNativePreRestoreSafetyBackup().catch(() => null),
    ]);

    const adapter = getNativeSqliteAdapter();
    const isAdapterOpen = adapter.isOpen() && nativeMigrationsCompleted;
    let liveSizeBytes: number | undefined = nativeStorageInfo.sizeBytes;
    if (isAdapterOpen) {
      try {
        liveSizeBytes = await adapter.getNativeDatabaseByteSize();
      } catch {
        // fallback to reported file size if available
      }
    }

    const savedIso = lastSavedIso || nativeStorageInfo.updatedAtIso || null;

    return {
      browserPersisted: true,
      opfsAvailable: false,
      lastSavedIso: savedIso,
      nativeAndroid: {
        isNative: true,
        platform: nativeStorageInfo.platform || 'android',
        exists: isAdapterOpen || nativeStorageInfo.exists,
        filePath: `databases/${NATIVE_SQLITE_DB_NAME}SQLite.db (WAL Mode)${
          preRestoreSafety ? ' + نسخة أمان قبل الاستعادة' : ''
        }`,
        sizeBytes: liveSizeBytes,
        updatedAtIso: savedIso,
      },
      serverFile: { reachable: false, exists: false },
      linkedDeviceFile: {
        supported: false,
        linked: false,
        fileName: null,
        permission: 'none',
      },
      linkedAppFolder: {
        supported: false,
        linked: false,
        folderName: null,
        dbFileName: APP_FOLDER_DB_FILENAME,
        permission: 'none',
        fileSizeBytes: undefined,
        lastModifiedIso: null,
      },
    };
  }

  let browserPersisted = false;
  try {
    browserPersisted = await requestBrowserPersistentStorage();
  } catch {}

  const nativeAndroid = await getNativeStorageStatusInfo();
  const opfsAvailable = Boolean(navigator.storage && typeof navigator.storage.getDirectory === 'function');

  let serverFile: PermanentStorageStatus['serverFile'] = { reachable: false, exists: false };
  if (isLocalHostDiskEnvironment()) {
    try {
      const res = await fetch('/api/storage/status', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        serverFile = {
          reachable: true,
          exists: !!data.exists,
          filePath: data.filePath,
          sizeBytes: data.sizeBytes,
          updatedAtIso: data.updatedAtIso,
        };
      }
    } catch {}
  }

  const handle = await getSavedDeviceFileHandle();
  let perm = 'none';
  if (handle?.queryPermission) {
    try {
      perm = await handle.queryPermission({ mode: 'readwrite' });
    } catch {}
  }

  const folderHandle = await getSavedAppFolderHandle();
  let folderPerm = 'none';
  let folderDbSizeBytes: number | undefined;
  let folderDbModifiedIso: string | null = null;
  if (folderHandle?.queryPermission) {
    try {
      folderPerm = await folderHandle.queryPermission({ mode: 'readwrite' });
      if (folderPerm === 'granted') {
        try {
          const fh = await folderHandle.getFileHandle(APP_FOLDER_DB_FILENAME, { create: false });
          const f = await fh.getFile();
          folderDbSizeBytes = f.size;
          folderDbModifiedIso = f.lastModified ? new Date(f.lastModified).toISOString() : null;
        } catch {}
      }
    } catch {}
  }

  let savedIso = lastSavedIso || nativeAndroid.updatedAtIso || null;
  if (!savedIso) {
    try {
      const meta = await getFromIDB<{ updatedAt?: number }>(IDB_KEY_META);
      if (meta?.updatedAt) {
        savedIso = new Date(meta.updatedAt).toISOString();
      }
    } catch {}
  }

  return {
    browserPersisted,
    opfsAvailable,
    lastSavedIso: savedIso,
    nativeAndroid,
    serverFile,
    linkedDeviceFile: {
      supported: isDeviceFileAccessSupported(),
      linked: !!handle,
      fileName: handle?.name || lastKnownDeviceFileName,
      permission: perm,
    },
    linkedAppFolder: {
      supported: isDeviceDirectoryAccessSupported(),
      linked: !!folderHandle,
      folderName: folderHandle?.name || lastKnownAppFolderName,
      dbFileName: APP_FOLDER_DB_FILENAME,
      permission: folderPerm,
      fileSizeBytes: folderDbSizeBytes,
      lastModifiedIso: folderDbModifiedIso,
    },
  };
}

export interface SectionStorageFileInfo {
  id: string;
  sectionTitle: string;
  sectionDescription: string;
  fileName: string;
  sqliteTables: string;
  recordCount: number;
  sizeBytes: number;
  syncedToAppFolder: boolean;
  syncedToHostDisk: boolean;
  syncedToOpfs: boolean;
  contentJson: string;
}

function selectRowsSync(db: Database, sql: string): Record<string, any>[] {
  try {
    const stmt = db.prepare(sql);
    const rows: Record<string, any>[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as Record<string, any>);
    }
    stmt.free();
    return rows;
  } catch {
    return [];
  }
}

interface SectionBuildResult {
  id: string;
  sectionTitle: string;
  sectionDescription: string;
  fileName: string;
  sqliteTables: string;
  recordCount: number;
  contentJson: string;
  sizeBytes: number;
  signature: string;
}

function fastStringHash(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

interface SectionSnapshotTables {
  students: Record<string, any>[];
  attendance: Record<string, any>[];
  payments: Record<string, any>[];
  exams: Record<string, any>[];
  examGrades: Record<string, any>[];
  centers: Record<string, any>[];
  groups: Record<string, any>[];
  subjects: Record<string, any>[];
  staff: Record<string, any>[];
  teacherSettingsRows: Record<string, any>[];
  waGroupLinks: Record<string, any>[];
  customTemplates: Record<string, any>[];
  waLogs: Record<string, any>[];
  backupHistory: Record<string, any>[];
  departments: Record<string, any>[];
  staffEmployees: Record<string, any>[];
  departmentMemberships: Record<string, any>[];
  employeeSalaryHistory: Record<string, any>[];
  employeeAttendanceRecords: Record<string, any>[];
  employeeAttendanceAuditLogs: Record<string, any>[];
  employeePayrollRecords: Record<string, any>[];
  employeePayrollAdjustments: Record<string, any>[];
  hrHolidays: Record<string, any>[];
  hrLeaveRecords: Record<string, any>[];
  hrAuditLogs: Record<string, any>[];
}

function buildSectionSnapshotsFromTables(tables: SectionSnapshotTables): SectionBuildResult[] {
  const exportedAt = new Date().toISOString();
  const {
    students,
    attendance,
    payments,
    exams,
    examGrades,
    centers,
    groups,
    subjects,
    staff,
    teacherSettingsRows,
    waGroupLinks,
    customTemplates,
    waLogs,
    backupHistory,
    departments,
    staffEmployees,
    departmentMemberships,
    employeeSalaryHistory,
    employeeAttendanceRecords,
    employeeAttendanceAuditLogs,
    employeePayrollRecords,
    employeePayrollAdjustments,
    hrHolidays,
    hrLeaveRecords,
    hrAuditLogs,
  } = tables;
  const teacherRow = teacherSettingsRows[0] || {};

  const pack = (
    id: string,
    sectionTitle: string,
    sectionDescription: string,
    fileName: string,
    sqliteTables: string,
    recordCount: number,
    payload: any,
    signaturePayload?: any
  ): SectionBuildResult => {
    const payloadJson = JSON.stringify(signaturePayload ?? payload);
    const signature = `${recordCount}:${payloadJson.length}:${fastStringHash(payloadJson)}`;
    const contentJson = JSON.stringify(
      {
        app: APP_FOLDER_NAME,
        section: id,
        sectionTitle,
        exportedAt,
        recordCount,
        data: payload,
      },
      null,
      2
    );
    return {
      id,
      sectionTitle,
      sectionDescription,
      fileName,
      sqliteTables,
      recordCount,
      contentJson,
      sizeBytes: textEncoder ? textEncoder.encode(contentJson).length : contentJson.length,
      signature,
    };
  };

  // Precompute consolidated per-student summary in O(N) linear passes
  const attendanceStatsByStudent = new Map<number, { present: number; absent: number }>();
  for (const a of attendance) {
    const sid = Number(a.student_id);
    let entry = attendanceStatsByStudent.get(sid);
    if (!entry) {
      entry = { present: 0, absent: 0 };
      attendanceStatsByStudent.set(sid, entry);
    }
    if (a.status === 'present') entry.present++;
    else if (a.status === 'absent') entry.absent++;
  }

  const paymentStatsByStudent = new Map<number, { total: number; count: number }>();
  let totalRevenue = 0;
  for (const p of payments) {
    const amt = Number(p.amount || 0);
    totalRevenue += amt;
    const sid = Number(p.student_id);
    let entry = paymentStatsByStudent.get(sid);
    if (!entry) {
      entry = { total: 0, count: 0 };
      paymentStatsByStudent.set(sid, entry);
    }
    entry.total += amt;
    entry.count++;
  }

  const gradedExamsByStudent = new Map<number, number>();
  for (const g of examGrades) {
    if (!g.is_absent && g.score !== null) {
      const sid = Number(g.student_id);
      gradedExamsByStudent.set(sid, (gradedExamsByStudent.get(sid) || 0) + 1);
    }
  }

  let activeStudentsCount = 0;
  let archivedStudentsCount = 0;
  const reportSummaries = students.map((st) => {
    if (st.is_archived) archivedStudentsCount++;
    else activeStudentsCount++;
    const att = attendanceStatsByStudent.get(Number(st.id));
    const pay = paymentStatsByStudent.get(Number(st.id));
    return {
      student_id: st.id,
      student_code: st.student_code,
      full_name: st.full_name,
      present_count: att?.present || 0,
      absent_count: att?.absent || 0,
      total_paid: pay?.total || 0,
      payments_count: pay?.count || 0,
      graded_exams_count: gradedExamsByStudent.get(Number(st.id)) || 0,
    };
  });

  // Precompute weekly schedule map per group
  const scheduleEntries = groups.map((g) => {
    let lessonDays: string[] = [];
    let daySchedules: Record<string, any> = {};
    try {
      lessonDays = JSON.parse(g.lesson_days || '[]');
    } catch {}
    try {
      daySchedules = g.day_schedules ? JSON.parse(g.day_schedules) : {};
    } catch {}
    return {
      group_id: g.id,
      group_name: g.name,
      center_id: g.center_id,
      subject: g.subject,
      lesson_days: lessonDays,
      day_schedules: daySchedules,
      default_start_time: g.start_time,
      default_end_time: g.end_time,
      is_active: g.is_active,
    };
  });

  const whatsappTemplatesSnapshot = {
    whatsapp_attendance_template:
      teacherRow.whatsapp_attendance_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_attendance_template,
    whatsapp_absence_template:
      teacherRow.whatsapp_absence_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_absence_template,
    whatsapp_general_template:
      teacherRow.whatsapp_general_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_general_template,
    whatsapp_report_template:
      teacherRow.whatsapp_report_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_report_template,
    whatsapp_excellence_template:
      teacherRow.whatsapp_excellence_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_excellence_template,
    whatsapp_complaint_template:
      teacherRow.whatsapp_complaint_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_complaint_template,
    whatsapp_group_template:
      teacherRow.whatsapp_group_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_group_template,
    whatsapp_compensation_template:
      teacherRow.whatsapp_compensation_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_compensation_template,
    whatsapp_exam_uncompleted_template:
      teacherRow.whatsapp_exam_uncompleted_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_uncompleted_template,
    whatsapp_exam_grade_template:
      teacherRow.whatsapp_exam_grade_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_grade_template,
    whatsapp_high_score_template:
      teacherRow.whatsapp_high_score_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_high_score_template,
    whatsapp_exam_codes_file_template:
      teacherRow.whatsapp_exam_codes_file_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_exam_codes_file_template,
    whatsapp_payment_template:
      teacherRow.whatsapp_payment_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_payment_template,
    whatsapp_unpaid_months_template:
      teacherRow.whatsapp_unpaid_months_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_unpaid_months_template,
    whatsapp_qr_template:
      teacherRow.whatsapp_qr_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_qr_template,
    whatsapp_student_chat_template:
      teacherRow.whatsapp_student_chat_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_student_chat_template,
    whatsapp_center_quick_template:
      teacherRow.whatsapp_center_quick_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_center_quick_template,
    whatsapp_center_direct_template:
      teacherRow.whatsapp_center_direct_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_center_direct_template,
    whatsapp_staff_chat_template:
      teacherRow.whatsapp_staff_chat_template || DEFAULT_MESSAGE_TEMPLATES.whatsapp_staff_chat_template,
  };

  let parsedSoundPrefs: any = null;
  try {
    parsedSoundPrefs = teacherRow.sound_preferences
      ? JSON.parse(teacherRow.sound_preferences)
      : null;
  } catch {
    parsedSoundPrefs = null;
  }

  return [
    pack(
      'dashboard',
      'الصفحة الرئيسية والإحصائيات',
      'ملخص الأعداد اليومية، النشطين، الإيرادات، والامتحانات',
      '01_الصفحة_الرئيسية_والملخص.json',
      'students, centers, groups, payments, attendance, exams',
      students.length + centers.length + groups.length,
      {
        activeStudents: activeStudentsCount,
        archivedStudents: archivedStudentsCount,
        centersCount: centers.length,
        groupsCount: groups.length,
        attendanceRecordsCount: attendance.length,
        paymentsCount: payments.length,
        totalRevenue,
        examsCount: exams.length,
      }
    ),
    pack(
      'students',
      'شؤون الطلاب والأرشفة',
      'بيانات الطلاب النشطين والمؤرشفين وأكوادهم والخصومات',
      '02_شؤون_الطلاب_والأرشفة.json',
      'students',
      students.length,
      students
    ),
    pack(
      'attendance',
      'تسجيل الحضور والغياب',
      'سجلات الحضور والغياب والواجب وملاحظات الحصص والباركود',
      '03_الحضور_والغياب.json',
      'attendance_records',
      attendance.length,
      attendance
    ),
    pack(
      'payments',
      'الماليات والفواتير',
      'سجلات الاشتراكات والحصص والمذكرات وأرقام الفواتير',
      '04_الماليات_والفواتير.json',
      'payments',
      payments.length,
      payments
    ),
    pack(
      'exams',
      'الامتحانات والدرجات',
      'قائمة الاختبارات والامتحانات ورصد درجات الطلاب',
      '05_الامتحانات_والدرجات.json',
      'exams, exam_grades',
      exams.length + examGrades.length,
      { exams, exam_grades: examGrades }
    ),
    pack(
      'report',
      'تقرير الطالب الشامل',
      'ملخص تقارير المتابعة الشهرية لكل طالب (حضور، درجات، مدفوعات)',
      '06_تقرير_الطالب_الشامل.json',
      'students + attendance + payments + exam_grades',
      reportSummaries.length,
      reportSummaries
    ),
    pack(
      'centers',
      'المراكز والمجموعات',
      'السناتر التعليمية والمجموعات الدراسية وأسعار الحصص والشهور',
      '07_المراكز_والمجموعات.json',
      'educational_centers, educational_groups',
      centers.length + groups.length,
      { centers, groups }
    ),
    pack(
      'schedule',
      'الجدول الأسبوعي',
      'مواعيد الحصص وتوزيع المجموعات على أيام الأسبوع السبعة',
      '08_الجدول_الأسبوعي.json',
      'educational_groups (lesson_days, day_schedules)',
      scheduleEntries.length,
      scheduleEntries
    ),
    pack(
      'subjects',
      'تسجيل المواد الدراسية',
      'قائمة المواد الدراسية المسجلة والمراحل المرتبطة بها',
      '09_المواد_الدراسية.json',
      'subjects',
      subjects.length,
      subjects
    ),
    pack(
      'whatsapp',
      'رسائل وقوالب الواتساب',
      'كافة قوالب الواتساب، القوالب المخصصة، روابط الجروبات، وسجل الإرسال',
      '10_رسائل_وقوالب_الواتساب.json',
      'whatsapp_group_links, custom_message_templates, whatsapp_logs, teachers_settings',
      Object.keys(whatsappTemplatesSnapshot).length +
        customTemplates.length +
        waGroupLinks.length +
        waLogs.length,
      {
        templates: whatsappTemplatesSnapshot,
        custom_templates: customTemplates,
        group_links: waGroupLinks,
        logs: waLogs,
      }
    ),
    pack(
      'teacher-profile',
      'بيانات المستر والفواتير',
      'اسم المعلم، المادة، الهاتف، كلمة المرور، العملة، وتذييل الفواتير',
      '11_بيانات_المستر_والفواتير.json',
      'teachers_settings',
      teacherSettingsRows.length,
      {
        teacher_name: teacherRow.teacher_name,
        subject_name: teacherRow.subject_name,
        phone: teacherRow.phone,
        has_app_password: Boolean(teacherRow.app_password),
        invoice_footer: teacherRow.invoice_footer,
        currency_symbol: teacherRow.currency_symbol,
        updated_at: teacherRow.updated_at,
      }
    ),
    pack(
      'staff-team',
      'فريق العمل والصلاحيات',
      'أقسام فريق العمل وأعضاؤها وصلاحيات الوصول لكل قسم',
      '12_فريق_العمل_والصلاحيات.json',
      'staff_team',
      staff.length,
      staff.map(({ password, ...safeRow }) => ({
        ...safeRow,
        has_password: Boolean(password && String(password).trim()),
      }))
    ),
    pack(
      'sounds',
      'الأصوات وتنبيهات البرنامج',
      'إعدادات الصوت وتخصيص النغمات لكل عملية (15 عملية)',
      '13_الأصوات_والتنبيهات.json',
      'teachers_settings (sound_preferences)',
      parsedSoundPrefs?.events ? Object.keys(parsedSoundPrefs.events).length : 15,
      parsedSoundPrefs || { enabled: true, events: {} }
    ),
    pack(
      'files-backup',
      'الملفات والنسخ الاحتياطي',
      'سجل النسخ الاحتياطية والمحفوظات المصدّرة وإعدادات مجلد التقارير',
      '14_الملفات_والنسخ_الاحتياطي.json',
      'backup_history + ' + APP_EXPORT_SUBFOLDER,
      backupHistory.length,
      {
        backup_history: backupHistory,
        export_subfolder: APP_EXPORT_SUBFOLDER,
      }
    ),
    pack(
      'system-storage',
      'إعدادات النظام ومكان التخزين',
      'مسارات الحفظ الدائمة، وضع المظهر، وبيانات التطبيق العامة',
      '15_بيانات_النظام_والتخزين.json',
      'storage_meta + system_preferences',
      1,
      {
        app: APP_FOLDER_NAME,
        mainDatabaseFile: APP_FOLDER_DB_FILENAME,
        sectionsFolder: APP_SECTIONS_SUBFOLDER,
        exportsFolder: APP_EXPORT_SUBFOLDER,
        theme:
          typeof window !== 'undefined'
            ? localStorage.getItem('al_edara_theme') || 'light'
            : 'light',
        lastSavedAt: exportedAt,
      },
      {
        app: APP_FOLDER_NAME,
        mainDatabaseFile: APP_FOLDER_DB_FILENAME,
        sectionsFolder: APP_SECTIONS_SUBFOLDER,
        exportsFolder: APP_EXPORT_SUBFOLDER,
        theme:
          typeof window !== 'undefined'
            ? localStorage.getItem('al_edara_theme') || 'light'
            : 'light',
      }
    ),
    pack(
      'hr-departments-payroll',
      'الأقسام والموظفين والحضور والرواتب',
      'أقسام العمل، ملفات الموظفين، العضويات، تاريخ الرواتب، حضور الموظفين، سجل التدقيق، مسيرات الرواتب والتعديلات، العطلات، الإجازات، وسجل تدقيق الموارد البشرية',
      '16_الأقسام_والموظفين_والرواتب.json',
      HR_PAYROLL_TABLES.join(', '),
      departments.length +
        staffEmployees.length +
        departmentMemberships.length +
        employeeSalaryHistory.length +
        employeeAttendanceRecords.length +
        employeeAttendanceAuditLogs.length +
        employeePayrollRecords.length +
        employeePayrollAdjustments.length +
        hrHolidays.length +
        hrLeaveRecords.length +
        hrAuditLogs.length,
      {
        departments,
        staff_employees: staffEmployees,
        department_memberships: departmentMemberships,
        employee_salary_history: employeeSalaryHistory,
        employee_attendance_records: employeeAttendanceRecords,
        employee_attendance_audit_logs: employeeAttendanceAuditLogs,
        employee_payroll_records: employeePayrollRecords,
        employee_payroll_adjustments: employeePayrollAdjustments,
        hr_holidays: hrHolidays,
        hr_leave_records: hrLeaveRecords,
        hr_audit_logs: hrAuditLogs,
      }
    ),
  ];
}

function buildAllSectionSnapshots(db: Database): SectionBuildResult[] {
  return buildSectionSnapshotsFromTables({
    students: selectRowsSync(db, 'SELECT * FROM students ORDER BY id ASC'),
    attendance: selectRowsSync(db, 'SELECT * FROM attendance_records ORDER BY id ASC'),
    payments: selectRowsSync(db, 'SELECT * FROM payments ORDER BY id ASC'),
    exams: selectRowsSync(db, 'SELECT * FROM exams ORDER BY id ASC'),
    examGrades: selectRowsSync(db, 'SELECT * FROM exam_grades ORDER BY id ASC'),
    centers: selectRowsSync(db, 'SELECT * FROM educational_centers ORDER BY id ASC'),
    groups: selectRowsSync(db, 'SELECT * FROM educational_groups ORDER BY id ASC'),
    subjects: selectRowsSync(db, 'SELECT * FROM subjects ORDER BY id ASC'),
    staff: selectRowsSync(db, 'SELECT * FROM staff_team ORDER BY id ASC'),
    teacherSettingsRows: selectRowsSync(db, 'SELECT * FROM teachers_settings WHERE id = 1'),
    waGroupLinks: selectRowsSync(db, 'SELECT * FROM whatsapp_group_links ORDER BY id ASC'),
    customTemplates: selectRowsSync(db, 'SELECT * FROM custom_message_templates ORDER BY id ASC'),
    waLogs: selectRowsSync(db, 'SELECT * FROM whatsapp_logs ORDER BY id ASC'),
    backupHistory: selectRowsSync(db, 'SELECT * FROM backup_history ORDER BY id ASC'),
    departments: selectRowsSync(db, 'SELECT * FROM departments ORDER BY id ASC'),
    staffEmployees: selectRowsSync(db, 'SELECT * FROM staff_employees ORDER BY id ASC'),
    departmentMemberships: selectRowsSync(db, 'SELECT * FROM department_memberships ORDER BY id ASC'),
    employeeSalaryHistory: selectRowsSync(db, 'SELECT * FROM employee_salary_history ORDER BY id ASC'),
    employeeAttendanceRecords: selectRowsSync(db, 'SELECT * FROM employee_attendance_records ORDER BY id ASC'),
    employeeAttendanceAuditLogs: selectRowsSync(db, 'SELECT * FROM employee_attendance_audit_logs ORDER BY id ASC'),
    employeePayrollRecords: selectRowsSync(db, 'SELECT * FROM employee_payroll_records ORDER BY id ASC'),
    employeePayrollAdjustments: selectRowsSync(db, 'SELECT * FROM employee_payroll_adjustments ORDER BY id ASC'),
    hrHolidays: selectRowsSync(db, 'SELECT * FROM hr_holidays ORDER BY id ASC'),
    hrLeaveRecords: selectRowsSync(db, 'SELECT * FROM hr_leave_records ORDER BY id ASC'),
    hrAuditLogs: selectRowsSync(db, 'SELECT * FROM hr_audit_logs ORDER BY id ASC'),
  });
}

async function buildAllSectionSnapshotsAsync(): Promise<SectionBuildResult[]> {
  const safeQuery = async (sql: string): Promise<Record<string, any>[]> => {
    try {
      return await dbQuery<Record<string, any>>(sql);
    } catch {
      return [];
    }
  };
  const [
    students,
    attendance,
    payments,
    exams,
    examGrades,
    centers,
    groups,
    subjects,
    staff,
    teacherSettingsRows,
    waGroupLinks,
    customTemplates,
    waLogs,
    backupHistory,
    departments,
    staffEmployees,
    departmentMemberships,
    employeeSalaryHistory,
    employeeAttendanceRecords,
    employeeAttendanceAuditLogs,
    employeePayrollRecords,
    employeePayrollAdjustments,
    hrHolidays,
    hrLeaveRecords,
    hrAuditLogs,
  ] = await Promise.all([
    safeQuery('SELECT * FROM students ORDER BY id ASC'),
    safeQuery('SELECT * FROM attendance_records ORDER BY id ASC'),
    safeQuery('SELECT * FROM payments ORDER BY id ASC'),
    safeQuery('SELECT * FROM exams ORDER BY id ASC'),
    safeQuery('SELECT * FROM exam_grades ORDER BY id ASC'),
    safeQuery('SELECT * FROM educational_centers ORDER BY id ASC'),
    safeQuery('SELECT * FROM educational_groups ORDER BY id ASC'),
    safeQuery('SELECT * FROM subjects ORDER BY id ASC'),
    safeQuery('SELECT * FROM staff_team ORDER BY id ASC'),
    safeQuery('SELECT * FROM teachers_settings WHERE id = 1'),
    safeQuery('SELECT * FROM whatsapp_group_links ORDER BY id ASC'),
    safeQuery('SELECT * FROM custom_message_templates ORDER BY id ASC'),
    safeQuery('SELECT * FROM whatsapp_logs ORDER BY id ASC'),
    safeQuery('SELECT * FROM backup_history ORDER BY id ASC'),
    safeQuery('SELECT * FROM departments ORDER BY id ASC'),
    safeQuery('SELECT * FROM staff_employees ORDER BY id ASC'),
    safeQuery('SELECT * FROM department_memberships ORDER BY id ASC'),
    safeQuery('SELECT * FROM employee_salary_history ORDER BY id ASC'),
    safeQuery('SELECT * FROM employee_attendance_records ORDER BY id ASC'),
    safeQuery('SELECT * FROM employee_attendance_audit_logs ORDER BY id ASC'),
    safeQuery('SELECT * FROM employee_payroll_records ORDER BY id ASC'),
    safeQuery('SELECT * FROM employee_payroll_adjustments ORDER BY id ASC'),
    safeQuery('SELECT * FROM hr_holidays ORDER BY id ASC'),
    safeQuery('SELECT * FROM hr_leave_records ORDER BY id ASC'),
    safeQuery('SELECT * FROM hr_audit_logs ORDER BY id ASC'),
  ]);

  return buildSectionSnapshotsFromTables({
    students,
    attendance,
    payments,
    exams,
    examGrades,
    centers,
    groups,
    subjects,
    staff,
    teacherSettingsRows,
    waGroupLinks,
    customTemplates,
    waLogs,
    backupHistory,
    departments,
    staffEmployees,
    departmentMemberships,
    employeeSalaryHistory,
    employeeAttendanceRecords,
    employeeAttendanceAuditLogs,
    employeePayrollRecords,
    employeePayrollAdjustments,
    hrHolidays,
    hrLeaveRecords,
    hrAuditLogs,
  });
}

async function writeChangedSectionBatch(
  dirHandle: any,
  files: SectionBuildResult[],
  signatureCache: Map<string, string>,
  forceAll: boolean
): Promise<boolean> {
  const dirtyFiles = forceAll
    ? files
    : files.filter((f) => signatureCache.get(f.id) !== f.signature);
  if (dirtyFiles.length === 0) return true;

  const batchSize = 4;
  for (let i = 0; i < dirtyFiles.length; i += batchSize) {
    const batch = dirtyFiles.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (f) => {
        const fh = await dirHandle.getFileHandle(f.fileName, { create: true });
        const writable = await fh.createWritable();
        await writable.write(f.contentJson);
        await writable.close();
        signatureCache.set(f.id, f.signature);
      })
    );
  }
  return true;
}

async function writeSectionFilesToAppFolder(
  files: SectionBuildResult[],
  forceAll: boolean = false
): Promise<boolean> {
  try {
    const appDir = await getSavedAppFolderHandle();
    if (!appDir) return false;
    const perm = await appDir.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') return false;
    const sectionsDir = await appDir.getDirectoryHandle(APP_SECTIONS_SUBFOLDER, { create: true });
    return await writeChangedSectionBatch(
      sectionsDir,
      files,
      lastAppFolderSectionSignatures,
      forceAll
    );
  } catch (err) {
    console.warn('App folder section files write skipped:', err);
    return false;
  }
}

async function writeSectionFilesToOPFS(
  files: SectionBuildResult[],
  forceAll: boolean = false
): Promise<boolean> {
  try {
    if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') return false;
    const root = await navigator.storage.getDirectory();
    const sectionsDir = await root.getDirectoryHandle(APP_SECTIONS_SUBFOLDER, { create: true });
    return await writeChangedSectionBatch(
      sectionsDir,
      files,
      lastOpfsSectionSignatures,
      forceAll
    );
  } catch (err) {
    console.warn('OPFS section files write skipped:', err);
    return false;
  }
}

async function writeSectionFilesToServerDisk(
  files: SectionBuildResult[],
  forceAll: boolean = false
): Promise<boolean> {
  if (!isLocalHostDiskEnvironment()) return false;
  const dirtyFiles = forceAll
    ? files
    : files.filter((f) => lastServerSectionSignatures.get(f.id) !== f.signature);
  if (dirtyFiles.length === 0) return true;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch('/api/storage/sections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        files: dirtyFiles.map((f) => ({ fileName: f.fileName, content: f.contentJson })),
      }),
      keepalive: true,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      for (const f of dirtyFiles) {
        lastServerSectionSignatures.set(f.id, f.signature);
      }
    }
    return res.ok;
  } catch {
    return false;
  }
}

async function writeSectionFilesToNativeAppStorage(
  files: SectionBuildResult[],
  forceAll: boolean = false
): Promise<boolean> {
  if (!isCapacitorNativeApp()) return false;
  const dirtyFiles = forceAll
    ? files
    : files.filter((f) => lastNativeSectionSignatures.get(f.id) !== f.signature);
  if (dirtyFiles.length === 0) return true;
  const ok = await writeSectionFilesToNativeStorage(
    dirtyFiles.map((f) => ({ fileName: f.fileName, contentJson: f.contentJson }))
  );
  if (ok) {
    for (const f of dirtyFiles) {
      lastNativeSectionSignatures.set(f.id, f.signature);
    }
  }
  return ok;
}

export async function persistAllSectionFiles(
  dbInstance?: Database | null,
  forceAll: boolean = false
): Promise<void> {
  try {
    if (isCapacitorNativeApp()) {
      await getDatabase();
      const files = await buildAllSectionSnapshotsAsync();
      await writeSectionFilesToNativeAppStorage(files, forceAll);
      return;
    }
    const db = dbInstance || (await getDatabase());
    if (!db) return;
    const files = buildAllSectionSnapshots(db);
    await Promise.allSettled([
      writeSectionFilesToAppFolder(files, forceAll),
      writeSectionFilesToOPFS(files, forceAll),
      writeSectionFilesToServerDisk(files, forceAll),
    ]);
  } catch (err) {
    console.warn('Per-section files sync warning:', err);
  }
}

export interface StorageAuditSummary {
  checkedAtIso: string;
  sessionStorageItemsCount: number;
  allDataPermanent: boolean;
  indexedDbActive: boolean;
  indexedDbBytes: number;
  opfsBytes: number;
  storageUsageBytes?: number;
  storageQuotaBytes?: number;
  hostSectionsDirPath?: string;
  sectionFiles: SectionStorageFileInfo[];
  storageStatus: PermanentStorageStatus;
  integrity: {
    ok: boolean;
    statusText: string;
    sizeBytes: number;
    studentCount: number;
    centerCount: number;
    groupCount: number;
    paymentCount: number;
    attendanceCount: number;
    examCount: number;
  };
}

async function listPresentFileNamesInOpfsSections(): Promise<Set<string>> {
  const names = new Set<string>();
  try {
    if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') return names;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(APP_SECTIONS_SUBFOLDER, { create: false });
    for await (const [name] of (dir as any).entries()) {
      names.add(name);
    }
  } catch {}
  return names;
}

async function listPresentFileNamesInAppFolderSections(): Promise<Set<string>> {
  const names = new Set<string>();
  try {
    const appDir = await getSavedAppFolderHandle();
    if (!appDir) return names;
    const perm = await appDir.queryPermission?.({ mode: 'read' });
    if (perm !== 'granted') return names;
    const dir = await appDir.getDirectoryHandle(APP_SECTIONS_SUBFOLDER, { create: false });
    for await (const [name] of (dir as any).entries()) {
      names.add(name);
    }
  } catch {}
  return names;
}

export async function getStorageAuditSummary(): Promise<StorageAuditSummary> {
  if (isCapacitorNativeApp()) {
    await getDatabase();
    const snapshots = await buildAllSectionSnapshotsAsync();
    await persistAllSectionFiles(undefined, true);

    const [storageStatus, integrity, nativeSectionNames] = await Promise.all([
      getPermanentStorageStatus(),
      getDatabaseIntegrityStatus(),
      listNativeStorageSectionFiles(),
    ]);

    const sectionFiles: SectionStorageFileInfo[] = snapshots.map((s) => ({
      ...s,
      syncedToAppFolder: nativeSectionNames.has(s.fileName),
      syncedToHostDisk: false,
      syncedToOpfs: false,
    }));

    const sessionStorageItemsCount =
      typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined'
        ? window.sessionStorage.length
        : 0;

    return {
      checkedAtIso: new Date().toISOString(),
      sessionStorageItemsCount,
      allDataPermanent: Boolean(
        storageStatus.nativeAndroid?.exists && integrity.ok && sessionStorageItemsCount === 0
      ),
      indexedDbActive: false,
      indexedDbBytes: 0,
      opfsBytes: 0,
      hostSectionsDirPath: getNativeSectionsDirLabel(),
      sectionFiles,
      storageStatus,
      integrity,
    };
  }

  const db = await getDatabase();
  if (!db) {
    throw new Error('قاعدة بيانات الويب غير مهيأة.');
  }
  const snapshots = buildAllSectionSnapshots(db);

  // Ensure OPFS, local host disk (if localhost), and granted app folder have the latest per-section files on audit
  await persistAllSectionFiles(db, true);

  const isLocalHost = isLocalHostDiskEnvironment();
  const [storageStatus, integrity, idbBytes, opfsResult, estimate, opfsSectionNames, appFolderSectionNames, nativeSectionNames, serverSectionsRes] =
    await Promise.all([
      getPermanentStorageStatus(),
      getDatabaseIntegrityStatus(),
      loadBinaryFromIDB(IDB_KEY_MAIN).catch(() => null),
      loadBinaryFromOPFS().catch(() => null),
      navigator.storage?.estimate ? navigator.storage.estimate().catch(() => null) : Promise.resolve(null),
      listPresentFileNamesInOpfsSections(),
      listPresentFileNamesInAppFolderSections(),
      listNativeStorageSectionFiles(),
      isLocalHost
        ? fetch('/api/storage/sections', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
    ]);

  const serverSectionNames = new Set<string>(
    Array.isArray(serverSectionsRes?.files)
      ? serverSectionsRes.files.map((f: any) => String(f.fileName || ''))
      : []
  );

  const sectionFiles: SectionStorageFileInfo[] = snapshots.map((s) => ({
    ...s,
    syncedToAppFolder: appFolderSectionNames.has(s.fileName) || nativeSectionNames.has(s.fileName),
    syncedToHostDisk: serverSectionNames.has(s.fileName),
    syncedToOpfs: opfsSectionNames.has(s.fileName),
  }));

  const sessionStorageItemsCount =
    typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined'
      ? window.sessionStorage.length
      : 0;

  const hasPersonalDeviceStorage = Boolean(
    storageStatus.nativeAndroid?.exists ||
      (idbBytes && idbBytes.length > 0) ||
      (opfsResult?.bytes && opfsResult.bytes.length > 0) ||
      (storageStatus.linkedAppFolder.linked && storageStatus.linkedAppFolder.permission === 'granted')
  );

  return {
    checkedAtIso: new Date().toISOString(),
    sessionStorageItemsCount,
    allDataPermanent: Boolean(hasPersonalDeviceStorage && integrity.ok && sessionStorageItemsCount === 0),
    indexedDbActive: Boolean(idbBytes && idbBytes.length > 0),
    indexedDbBytes: idbBytes?.length || 0,
    opfsBytes: opfsResult?.bytes?.length || 0,
    storageUsageBytes: typeof estimate?.usage === 'number' ? estimate.usage : undefined,
    storageQuotaBytes: typeof estimate?.quota === 'number' ? estimate.quota : undefined,
    hostSectionsDirPath: serverSectionsRes?.dirPath,
    sectionFiles,
    storageStatus,
    integrity,
  };
}

// Production initialization uses structured schema migrations in src/db/migrations.ts
// which create tables/indexes and only operational default teachers_settings (id = 1)
// without inserting demo students, centers, groups, attendance, payments, or exams.

function normalizeSqlParams(params: SqlParam[] = []): SqlValue[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p as SqlValue;
  });
}

function createSqlJsAdapter(
  getDb: () => Database | null,
  onOpenDb: () => Promise<Database>,
  onMutationPersist: (db: Database) => Promise<void>
): DatabaseAdapter {
  let inTx = false;

  const requireDb = (): Database => {
    const db = getDb();
    if (!db) {
      throw new Error('SQLite database is not initialized.');
    }
    return db;
  };

  return {
    adapterName: 'sqljs-bridge',
    isNative: false,

    async open(): Promise<void> {
      await onOpenDb();
    },

    async close(): Promise<void> {
      const db = getDb();
      if (db) {
        db.close();
        sqlDatabase = null;
      }
      inTx = false;
    },

    isOpen(): boolean {
      return getDb() !== null;
    },

    async query<T = Record<string, any>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      const db = requireDb();
      const stmt = db.prepare(sql);
      try {
        const normalized = normalizeSqlParams(params);
        if (normalized.length > 0) {
          stmt.bind(normalized);
        }
        const results: T[] = [];
        while (stmt.step()) {
          results.push(stmt.getAsObject() as unknown as T);
        }
        return results;
      } finally {
        stmt.free();
      }
    },

    async run(
      sql: string,
      params: SqlParam[] = [],
      options?: AdapterWriteOptions
    ): Promise<SqlRunResult> {
      const db = requireDb();
      const managedTx = !options?.inActiveTransaction && !inTx;
      if (managedTx) {
        db.run('BEGIN TRANSACTION;');
        inTx = true;
      }

      try {
        const stmt = db.prepare(sql);
        try {
          stmt.run(normalizeSqlParams(params));
        } finally {
          stmt.free();
        }

        const idResult = db.exec('SELECT last_insert_rowid() AS id, changes() AS changes;');
        let lastInsertRowId = 0;
        let changes = 0;
        if (idResult.length > 0 && idResult[0].values.length > 0) {
          lastInsertRowId = Number(idResult[0].values[0][0]) || 0;
          changes = Number(idResult[0].values[0][1]) || 0;
        }

        if (managedTx) {
          db.run('COMMIT;');
          inTx = false;
        }
        return { lastInsertRowId, changes };
      } catch (err) {
        if (managedTx && inTx) {
          try {
            db.run('ROLLBACK;');
          } catch {
            // ignore rollback error
          }
          inTx = false;
        }
        throw err;
      }
    },

    async executeBatch(
      statements: SqlStatementBatchItem[],
      options?: AdapterWriteOptions
    ): Promise<SqlRunResult> {
      const db = requireDb();
      if (statements.length === 0) {
        return { lastInsertRowId: 0, changes: 0 };
      }

      const managedTx = !options?.inActiveTransaction && !inTx;
      if (managedTx) {
        db.run('BEGIN TRANSACTION;');
        inTx = true;
      }

      let totalChanges = 0;
      let lastInsertRowId = 0;

      try {
        for (const item of statements) {
          const stmt = db.prepare(item.sql);
          try {
            stmt.run(normalizeSqlParams(item.params || []));
          } finally {
            stmt.free();
          }
          const idResult = db.exec('SELECT last_insert_rowid() AS id, changes() AS changes;');
          if (idResult.length > 0 && idResult[0].values.length > 0) {
            lastInsertRowId = Number(idResult[0].values[0][0]) || lastInsertRowId;
            totalChanges += Number(idResult[0].values[0][1]) || 0;
          }
        }

        if (managedTx) {
          db.run('COMMIT;');
          inTx = false;
        }
        return { lastInsertRowId, changes: totalChanges };
      } catch (err) {
        if (managedTx && inTx) {
          try {
            db.run('ROLLBACK;');
          } catch {
            // ignore rollback error
          }
          inTx = false;
        }
        throw err;
      }
    },

    async executeScript(sql: string, options?: AdapterWriteOptions): Promise<void> {
      const db = requireDb();
      const managedTx = !options?.inActiveTransaction && !inTx;
      if (managedTx) {
        db.run('BEGIN TRANSACTION;');
        inTx = true;
      }
      try {
        db.exec(sql);
        if (managedTx) {
          db.run('COMMIT;');
          inTx = false;
        }
      } catch (err) {
        if (managedTx && inTx) {
          try {
            db.run('ROLLBACK;');
          } catch {
            // ignore rollback error
          }
          inTx = false;
        }
        throw err;
      }
    },

    async beginTransaction(): Promise<void> {
      const db = requireDb();
      if (inTx) {
        throw new Error('Already in transaction');
      }
      db.run('BEGIN TRANSACTION;');
      inTx = true;
    },

    async commitTransaction(): Promise<void> {
      const db = requireDb();
      if (!inTx) {
        throw new Error('No active transaction');
      }
      try {
        db.run('COMMIT;');
      } finally {
        inTx = false;
      }
    },

    async rollbackTransaction(): Promise<void> {
      const db = requireDb();
      if (!inTx) return;
      try {
        db.run('ROLLBACK;');
      } finally {
        inTx = false;
      }
    },

    async isInTransaction(): Promise<boolean> {
      return inTx;
    },

    async afterMutation(): Promise<void> {
      const db = getDb();
      if (db) {
        await onMutationPersist(db);
      }
    },

    async exportBinary(): Promise<Uint8Array> {
      return requireDb().export();
    },
  };
}

async function runMigrationsOnDatabase(db: Database): Promise<boolean> {
  try {
    db.run('PRAGMA foreign_keys = ON;');
  } catch {
    // ignore pragma setup error
  }

  let localAdapterRef: Database = db;
  const localAdapter = createSqlJsAdapter(
    () => localAdapterRef,
    async () => localAdapterRef,
    async () => undefined
  );

  const directExecutor = {
    query: <T = Record<string, any>>(sql: string, params: SqlParam[] = []) =>
      localAdapter.query<T>(sql, params),
    queryOne: async <T = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
      const rows = await localAdapter.query<T>(sql, params);
      return rows.length > 0 ? rows[0] : null;
    },
    run: (sql: string, params: SqlParam[] = []) =>
      localAdapter.run(sql, params, { inActiveTransaction: false }),
    executeBatch: (statements: SqlStatementBatchItem[]) =>
      localAdapter.executeBatch(statements, { inActiveTransaction: false }),
    executeScript: (sql: string) =>
      localAdapter.executeScript(sql, { inActiveTransaction: false }),
  };

  const runInTx = async <T>(fn: (tx: TransactionRunner) => Promise<T>): Promise<T> => {
    await localAdapter.beginTransaction();
    const tx: TransactionRunner = {
      isTransaction: true,
      query: <R = Record<string, any>>(sql: string, params: SqlParam[] = []) =>
        localAdapter.query<R>(sql, params),
      queryOne: async <R = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
        const rows = await localAdapter.query<R>(sql, params);
        return rows.length > 0 ? rows[0] : null;
      },
      run: (sql: string, params: SqlParam[] = []) =>
        localAdapter.run(sql, params, { inActiveTransaction: true }),
      executeBatch: (statements: SqlStatementBatchItem[]) =>
        localAdapter.executeBatch(statements, { inActiveTransaction: true }),
      executeScript: (sql: string) =>
        localAdapter.executeScript(sql, { inActiveTransaction: true }),
    };
    try {
      const res = await fn(tx);
      await localAdapter.commitTransaction();
      return res;
    } catch (err) {
      await localAdapter.rollbackTransaction();
      throw err;
    }
  };

  const migrationResult = await applyStructuredMigrations(runInTx, directExecutor);

  try {
    db.run('PRAGMA foreign_keys = ON;');
  } catch {
    // ignore pragma setup error
  }

  return migrationResult.mutated;
}

async function openAndMigrateSqlJsDatabase(): Promise<Database> {
  if (isCapacitorNativeApp()) {
    throw new Error('محرك sql.js محظور على نظام Android؛ يعمل التطبيق عبر SQLite الأصلية فقط.');
  }
  if (sqlDatabase) return sqlDatabase;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      registerLifecycleFlushHandlers();
      await requestBrowserPersistentStorage();

      const SQL = await getSqlEngine();

      const [nativeResult, idbBinary, idbMeta, opfsResult, serverResult, linkedFileResult] =
        await Promise.all([
          loadBinaryFromNativeStorage(),
          loadBinaryFromIDB(IDB_KEY_MAIN),
          getFromIDB<{ updatedAt?: number }>(IDB_KEY_META),
          loadBinaryFromOPFS(),
          loadBinaryFromServerDisk(),
          loadBinaryFromLinkedDeviceFile(),
        ]);
      const localStorageMirror = loadEmergencyMirrorFromLocalStorage();

      type Candidate = { bytes: Uint8Array; updatedAt: number; source: string };
      const candidates: Candidate[] = [];

      if (nativeResult && nativeResult.bytes.length >= 16) {
        candidates.push({
          bytes: nativeResult.bytes,
          updatedAt: nativeResult.updatedAt || 1,
          source: 'native-android',
        });
      }
      if (linkedFileResult && linkedFileResult.bytes.length >= 16) {
        candidates.push({
          bytes: linkedFileResult.bytes,
          updatedAt: linkedFileResult.updatedAt || 1,
          source: 'linked-device-file',
        });
      }
      if (opfsResult && opfsResult.bytes.length >= 16) {
        candidates.push({
          bytes: opfsResult.bytes,
          updatedAt: opfsResult.updatedAt || 1,
          source: 'opfs',
        });
      }
      if (idbBinary && idbBinary.length >= 16) {
        candidates.push({
          bytes: idbBinary,
          updatedAt: idbMeta?.updatedAt || 1,
          source: 'idb',
        });
      }
      const hasHealthyPrimaryWebCandidate = Boolean(
        (nativeResult && nativeResult.bytes.length >= 16) ||
        (linkedFileResult && linkedFileResult.bytes.length >= 16) ||
        (opfsResult && opfsResult.bytes.length >= 16) ||
        (idbBinary && idbBinary.length >= 16)
      );
      const idbHasRealTimestamp = Number(idbMeta?.updatedAt || 0) > 1000000000000;
      const emergencyMirrorIsNewerThanKnownIdb =
        localStorageMirror &&
        idbHasRealTimestamp &&
        localStorageMirror.updatedAt > Number(idbMeta?.updatedAt || 0);

      if (
        localStorageMirror &&
        localStorageMirror.bytes.length >= 16 &&
        (!hasHealthyPrimaryWebCandidate || emergencyMirrorIsNewerThanKnownIdb)
      ) {
        candidates.push({
          bytes: localStorageMirror.bytes,
          updatedAt: localStorageMirror.updatedAt || 1,
          source: 'localstorage-fallback',
        });
      }
      if (isLocalHostDiskEnvironment() && serverResult && serverResult.bytes.length >= 16) {
        candidates.push({
          bytes: serverResult.bytes,
          updatedAt: serverResult.updatedAt || 1,
          source: 'server-disk',
        });
      }

      candidates.sort((a, b) => b.updatedAt - a.updatedAt);

      let db: Database | null = null;
      let loadedCandidate: Candidate | null = null;
      let migrationsMutated = false;

      for (const candidate of candidates) {
        try {
          const testDb = new SQL.Database(candidate.bytes);
          const integrity = testDb.exec('PRAGMA integrity_check;');
          if (integrity && integrity[0]?.values[0]?.[0] === 'ok') {
            migrationsMutated = await runMigrationsOnDatabase(testDb);
            db = testDb;
            loadedCandidate = candidate;
            break;
          }
          testDb.close();
        } catch (err) {
          console.warn(`Candidate DB from ${candidate.source} failed to open, trying next:`, err);
        }
      }

      const isFreshDb = !db;
      if (!db) {
        // STRICT SAFETY GUARD: NEVER inject demo/fresh DB over any existing corrupted/unreadable DB!
        const hasAnyExistingDb =
          candidates.length > 0 ||
          (isCapacitorNativeApp() && (await hasExistingNativeDatabaseFiles()));
        if (hasAnyExistingDb) {
          throw new Error(
            'تم العثور على قاعدة بيانات موجودة مسبقاً على الجهاز، لكن تعذر فتحها أو التحقق من سلامتها. تم إيقاف التهيئة التلقائية لمنع استبدال بياناتك أو إعادة حقن بيانات افتراضية.'
          );
        }

        // Clean first-launch database initialization (operational defaults only, zero demo students/payments)
        db = new SQL.Database();
        migrationsMutated = await runMigrationsOnDatabase(db);
      }

      sqlDatabase = db;

      const exported = db.export();
      if (isFreshDb || migrationsMutated) {
        await enqueuePersist(exported, { silentSync: isFreshDb });
      } else if (loadedCandidate) {
        const refTs = loadedCandidate.updatedAt || Date.now();
        localDbUpdatedAt = Math.max(localDbUpdatedAt, refTs);
        lastSavedIso = new Date(localDbUpdatedAt).toISOString();

        if (isCapacitorNativeApp() && (!nativeResult || nativeResult.updatedAt < refTs - 1500)) {
          await saveBinaryToNativeStorage(exported, refTs);
        }
        if (!idbBinary || (idbMeta?.updatedAt || 0) < refTs - 1500) {
          await saveBinaryToIDB(exported, IDB_KEY_MAIN, refTs);
        }
        const needOpfsBackfill = !opfsResult || opfsResult.updatedAt < refTs - 2000;
        const needServerBackfill =
          isLocalHostDiskEnvironment() && (!serverResult || serverResult.updatedAt < refTs - 2000);
        const needLinkedBackfill = !linkedFileResult || linkedFileResult.updatedAt < refTs - 2000;
        if (needOpfsBackfill || needServerBackfill || needLinkedBackfill) {
          void enqueueBackgroundMirrorSync(exported, false);
        }
      }

      return db;
    } catch (err) {
      initPromise = null;
      console.error('CRITICAL: Failed to initialize SQLite database:', err);
      throw err;
    }
  })();

  return initPromise;
}

const sqlJsAdapter = createSqlJsAdapter(
  () => sqlDatabase,
  openAndMigrateSqlJsDatabase,
  async (db) => {
    if (flushTimeout) {
      clearTimeout(flushTimeout);
      flushTimeout = null;
    }
    await enqueuePersist(db.export());
  }
);

let nativeAdapterInstance: NativeSqliteAdapter | null = null;
let nativeManagedAdapterInstance: DatabaseAdapter | null = null;
let nativeMigrationsCompleted = false;
let nativeMigrationInFlight: Promise<void> | null = null;

function getNativeSqliteAdapter(): NativeSqliteAdapter {
  if (!nativeAdapterInstance) {
    nativeAdapterInstance = createNativeSqliteAdapter({ dbName: NATIVE_SQLITE_DB_NAME });
  }
  return nativeAdapterInstance;
}

async function runStructuredMigrationsOnNativeAdapter(
  adapter: NativeSqliteAdapter
): Promise<void> {
  if (nativeMigrationsCompleted) {
    return;
  }
  if (nativeMigrationInFlight) {
    return nativeMigrationInFlight;
  }

  nativeMigrationInFlight = (async () => {
    const directExecutor: DbExecutor = {
      query: <T = Record<string, any>>(sql: string, params: SqlParam[] = []) =>
        adapter.query<T>(sql, params),
      queryOne: async <T = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
        const rows = await adapter.query<T>(sql, params);
        return rows.length > 0 ? rows[0] : null;
      },
      run: (sql: string, params: SqlParam[] = []) =>
        adapter.run(sql, params, { inActiveTransaction: false }),
      executeBatch: (statements: SqlStatementBatchItem[]) =>
        adapter.executeBatch(statements, { inActiveTransaction: false }),
      executeScript: (sql: string) =>
        adapter.executeScript(sql, { inActiveTransaction: false }),
    };

    const runInTx = async <T>(fn: (tx: TransactionRunner) => Promise<T>): Promise<T> => {
      await adapter.beginTransaction();
      const tx: TransactionRunner = {
        isTransaction: true,
        query: <R = Record<string, any>>(sql: string, params: SqlParam[] = []) =>
          adapter.query<R>(sql, params),
        queryOne: async <R = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
          const rows = await adapter.query<R>(sql, params);
          return rows.length > 0 ? rows[0] : null;
        },
        run: (sql: string, params: SqlParam[] = []) =>
          adapter.run(sql, params, { inActiveTransaction: true }),
        executeBatch: (statements: SqlStatementBatchItem[]) =>
          adapter.executeBatch(statements, { inActiveTransaction: true }),
        executeScript: (sql: string) =>
          adapter.executeScript(sql, { inActiveTransaction: true }),
      };

      try {
        const res = await fn(tx);
        await adapter.commitTransaction();
        return res;
      } catch (err) {
        try {
          if (await adapter.isInTransaction()) {
            await adapter.rollbackTransaction();
          }
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    };

    const result = await applyStructuredMigrations(runInTx, directExecutor);
    nativeMigrationsCompleted = true;
    localDbUpdatedAt = Math.max(localDbUpdatedAt, Date.now());
    if (result.mutated || !lastSavedIso) {
      lastSavedIso = new Date(localDbUpdatedAt).toISOString();
    }
  })();

  try {
    await nativeMigrationInFlight;
  } finally {
    nativeMigrationInFlight = null;
  }
}

function getNativeManagedAdapter(): DatabaseAdapter {
  if (nativeManagedAdapterInstance) {
    return nativeManagedAdapterInstance;
  }
  const native = getNativeSqliteAdapter();

  nativeManagedAdapterInstance = {
    adapterName: native.adapterName,
    isNative: true,

    async open(): Promise<void> {
      try {
        await native.open();
        await runStructuredMigrationsOnNativeAdapter(native);
      } catch (err) {
        nativeMigrationsCompleted = false;
        await native.close().catch(() => {});
        throw err;
      }
    },

    async close(): Promise<void> {
      nativeMigrationsCompleted = false;
      await native.close();
    },

    isOpen(): boolean {
      return native.isOpen() && nativeMigrationsCompleted;
    },

    query: <T = Record<string, any>>(sql: string, params: SqlParam[] = []) =>
      native.query<T>(sql, params),

    run: (sql: string, params: SqlParam[] = [], options?: AdapterWriteOptions) =>
      native.run(sql, params, options),

    executeBatch: (statements: SqlStatementBatchItem[], options?: AdapterWriteOptions) =>
      native.executeBatch(statements, options),

    executeScript: (sql: string, options?: AdapterWriteOptions) =>
      native.executeScript(sql, options),

    beginTransaction: () => native.beginTransaction(),
    commitTransaction: () => native.commitTransaction(),
    rollbackTransaction: () => native.rollbackTransaction(),
    isInTransaction: () => native.isInTransaction(),

    async afterMutation(): Promise<void> {
      localDbUpdatedAt = Math.max(localDbUpdatedAt, Date.now());
      lastSavedIso = new Date(localDbUpdatedAt).toISOString();
    },

    exportBinary(): Promise<Uint8Array> {
      return native.exportNativeSqliteSnapshot();
    },
  };

  return nativeManagedAdapterInstance;
}

databaseManager.registerAdapterFactory(() => {
  if (isCapacitorNativeApp()) {
    return getNativeManagedAdapter();
  }
  return sqlJsAdapter;
});

/**
 * Initializes the SQLite database through the singleton DatabaseManager.
 * Returns null on Capacitor Android native runtime (queries flow through DatabaseManager + NativeSqliteAdapter),
 * and returns the sql.js Database instance on Web Preview.
 */
export async function getDatabase(): Promise<Database | null> {
  await databaseManager.ensureInitialized();
  if (isCapacitorNativeApp()) {
    return null;
  }
  if (!sqlDatabase) {
    throw new Error('Database failed to initialize.');
  }
  return sqlDatabase;
}

export const dbQuery = clientDbQuery;
export const dbQueryOne = clientDbQueryOne;
export const dbRun = clientDbRun;
export const dbExecuteBatch = clientDbExecuteBatch;
export const dbTransaction = clientDbTransaction;

/**
 * Exports real SQLite binary (.db / .sqlite)
 */
export async function exportSqliteBinary(): Promise<Uint8Array> {
  if (isCapacitorNativeApp()) {
    await getDatabase();
    return getNativeSqliteAdapter().exportNativeSqliteSnapshot();
  }
  const db = await getDatabase();
  if (!db) {
    throw new Error('قاعدة بيانات الويب غير مهيأة.');
  }
  return db.export();
}

/**
 * Verifies a candidate SQLite binary file inside Native Android isolated staging
 * without touching the active database. Throws if corrupt, foreign, or future-schema.
 */
export async function verifyNativeBackupBytes(
  candidateBytes: Uint8Array,
  requiredTables: readonly string[] = ALL_BACKUP_TABLES,
  expectedChecksum?: string | null
): Promise<{
  schemaVersion: number;
  tableCounts: Record<string, number>;
  totalRecords: number;
  verifiedTablesCount: number;
  isLegacyPreV3: boolean;
  checksum: string;
  checksumStatus: 'verified' | 'unavailable' | 'mismatch';
  warnings: string[];
}> {
  if (!isCapacitorNativeApp()) {
    throw new Error('فحص Staging الأصلي مخصص لبيئة Android Native فقط.');
  }
  await getDatabase();
  return getNativeSqliteAdapter().verifyBackupBytesInStaging(
    candidateBytes,
    requiredTables,
    expectedChecksum
  );
}

/**
 * Exports complete JSON backup with metadata, tables (core + HR/Payroll), and optional password hash
 */
export async function exportCompleteBackupArchive(password?: string): Promise<string> {
  await getDatabase();

  const tables = ALL_BACKUP_TABLES;

  const tableData: Record<string, any[]> = {};
  let totalRecords = 0;

  for (const table of tables) {
    const rows = await dbQuery(`SELECT * FROM "${table}"`);
    tableData[table] = rows;
    totalRecords += rows.length;
  }

  const rawBytes = await exportSqliteBinary();
  let binaryBase64 = '';
  const chunkSize = 8192;
  for (let i = 0; i < rawBytes.length; i += chunkSize) {
    const chunk = rawBytes.subarray(i, i + chunkSize);
    binaryBase64 += String.fromCharCode.apply(null, chunk as unknown as number[]);
  }
  const base64Str = btoa(binaryBase64);

  const backupPayload = {
    app: 'Al-Edara (الإدارة)',
    version: '1.0.0',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    hrTablesIncluded: true,
    timestamp: new Date().toISOString(),
    recordCount: totalRecords,
    hasPassword: !!password,
    passwordHash: password ? btoa(password + '_al_edara_salt') : null,
    sqliteBase64: base64Str,
    tables: tableData,
  };

  const backupName = `نسخة_الإدارة_${new Date().toISOString().slice(0, 10)}.db`;
  await dbRun(
    `INSERT INTO backup_history (backup_name, file_size, record_count, created_at, status)
     VALUES (?, ?, ?, datetime('now', 'localtime'), 'مكتمل بنجاح')`,
    [backupName, rawBytes.length, totalRecords]
  );

  return JSON.stringify(backupPayload, null, 2);
}

function createLocalSqlJsExecutor(db: Database) {
  const localAdapter = createSqlJsAdapter(
    () => db,
    async () => db,
    async () => undefined
  );
  const directExecutor: DbExecutor = {
    query: <T = Record<string, any>>(sql: string, params: SqlParam[] = []) =>
      localAdapter.query<T>(sql, params),
    queryOne: async <T = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
      const rows = await localAdapter.query<T>(sql, params);
      return rows.length > 0 ? rows[0] : null;
    },
    run: (sql: string, params: SqlParam[] = []) =>
      localAdapter.run(sql, params, { inActiveTransaction: false }),
    executeBatch: (statements: SqlStatementBatchItem[]) =>
      localAdapter.executeBatch(statements, { inActiveTransaction: false }),
    executeScript: (sql: string) =>
      localAdapter.executeScript(sql, { inActiveTransaction: false }),
  };

  const runInTx = async <T>(fn: (tx: TransactionRunner) => Promise<T>): Promise<T> => {
    await localAdapter.beginTransaction();
    const tx: TransactionRunner = {
      isTransaction: true,
      query: <R = Record<string, any>>(sql: string, params: SqlParam[] = []) =>
        localAdapter.query<R>(sql, params),
      queryOne: async <R = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
        const rows = await localAdapter.query<R>(sql, params);
        return rows.length > 0 ? rows[0] : null;
      },
      run: (sql: string, params: SqlParam[] = []) =>
        localAdapter.run(sql, params, { inActiveTransaction: true }),
      executeBatch: (statements: SqlStatementBatchItem[]) =>
        localAdapter.executeBatch(statements, { inActiveTransaction: true }),
      executeScript: (sql: string) =>
        localAdapter.executeScript(sql, { inActiveTransaction: true }),
    };
    try {
      const res = await fn(tx);
      await localAdapter.commitTransaction();
      return res;
    } catch (err) {
      await localAdapter.rollbackTransaction();
      throw err;
    }
  };

  return { directExecutor, runInTx };
}

async function detectPreV3BinaryOnSqlJs(db: Database): Promise<boolean> {
  const { directExecutor } = createLocalSqlJsExecutor(db);
  const tableRows = await directExecutor.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  const tableSet = new Set(tableRows.map((r) => String(r.name)));
  const versionsSet = new Set<number>();
  if (tableSet.has('schema_migrations')) {
    const versionRows = await directExecutor.query<{ version: number }>(
      'SELECT version FROM schema_migrations;'
    );
    for (const vr of versionRows) {
      const v = Number(vr.version);
      if (Number.isFinite(v) && v > 0) versionsSet.add(v);
    }
  }
  return isLegacyPreV3BinarySchema(tableSet, versionsSet);
}

/**
 * Restores a verified SQLite backup staged directly on disk by the native Android SAF plugin
 * (`BackupSchedulerPlugin.stageAndInspectSafBackup`) without loading the database into JS RAM or Base64.
 */
export async function restoreFromStagedSafFile(
  stagedRelativePath: string,
  options?: RestoreBackupOptions
): Promise<RestoreBackupResult> {
  if (!isCapacitorNativeApp()) {
    throw new Error('استعادة ملف SAF المؤقت متاحة على تطبيق Android فقط.');
  }
  const legacyHrPolicy = options?.legacyHrPolicy ?? 'preserve_existing';

  return withDbLock(async () => {
    await getDatabase();
    const nativeAdapter = getNativeSqliteAdapter();
    const preservedHrSnapshot: HrTablesSnapshot | undefined =
      legacyHrPolicy === 'preserve_existing'
        ? await nativeAdapter.captureActiveHrSnapshot()
        : undefined;
    const preservedStoragePrefs = await dbQueryOne<Record<string, any>>(
      'SELECT * FROM app_storage_preferences WHERE id = 1'
    );
    const preservedScheduleSettings = await dbQueryOne<Record<string, any>>(
      'SELECT * FROM backup_schedule_settings WHERE id = 1'
    );

    const reapplyLocalPrefsStrict = async () => {
      if (preservedStoragePrefs) {
        await dbRun(
          `INSERT OR REPLACE INTO app_storage_preferences (
            id, setup_completed, storage_mode, backup_folder_label, backup_folder_uri,
            last_backup_at, last_backup_size, last_backup_name, setup_completed_at,
            backup_folder_verified, backup_folder_permission_ok,
            backup_folder_last_checked_at, backup_folder_error, updated_at
          ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
          [
            Number(preservedStoragePrefs.setup_completed ?? 0),
            String(preservedStoragePrefs.storage_mode || 'internal'),
            preservedStoragePrefs.backup_folder_label ?? null,
            preservedStoragePrefs.backup_folder_uri ?? null,
            preservedStoragePrefs.last_backup_at ?? null,
            preservedStoragePrefs.last_backup_size ?? null,
            preservedStoragePrefs.last_backup_name ?? null,
            preservedStoragePrefs.setup_completed_at ?? null,
            Number(preservedStoragePrefs.backup_folder_verified ?? 0) === 1 ? 1 : 0,
            Number(preservedStoragePrefs.backup_folder_permission_ok ?? 0) === 1 ? 1 : 0,
            preservedStoragePrefs.backup_folder_last_checked_at ?? null,
            preservedStoragePrefs.backup_folder_error ?? null,
          ]
        );
      }
      if (preservedScheduleSettings) {
        await dbRun(
          `INSERT OR REPLACE INTO backup_schedule_settings (
            id, enabled, frequency, last_backup_at, next_backup_at,
            last_backup_status, last_backup_error, backup_schema_version, updated_at
          ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
          [
            Number(preservedScheduleSettings.enabled ?? 0) === 1 ? 1 : 0,
            String(preservedScheduleSettings.frequency || 'disabled'),
            preservedScheduleSettings.last_backup_at ?? null,
            preservedScheduleSettings.next_backup_at ?? null,
            preservedScheduleSettings.last_backup_status ?? null,
            preservedScheduleSettings.last_backup_error ?? null,
            preservedScheduleSettings.backup_schema_version ?? null,
          ]
        );
      }
    };

    const res = await nativeAdapter.restoreFromNativeStagedFile(stagedRelativePath, {
      contextLabel: 'نسخة مجلد SAF الاحتياطية',
      expectedChecksum: options?.expectedChecksum ?? null,
      preservedHrSnapshot,
      legacyHrPolicy,
      reapplyLocalPrefs: reapplyLocalPrefsStrict,
    });

    nativeMigrationsCompleted = true;
    lastNativeSectionSignatures.clear();
    localDbUpdatedAt = Date.now();
    lastSavedIso = new Date(localDbUpdatedAt).toISOString();
    const postCommitWarnings: string[] = [];
    try {
      await persistAllSectionFiles(undefined, true);
    } catch (mirrorErr: any) {
      postCommitWarnings.push(
        `نجحت استعادة قاعدة البيانات الأساسية، لكن تعذر تحديث بعض ملفات النسخ الثانوية (${mirrorErr?.message || 'خطأ غير معروف'}).`
      );
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('al-edara-db-synced', {
          detail: { updatedAt: localDbUpdatedAt, source: 'restore-saf' },
        })
      );
    }

    const baseMessage = res.preservedHrTables
      ? `تمت استعادة النسخة من مجلد النسخ الاحتياطي بنجاح مع الحفاظ على بيانات الأقسام والرواتب الحالية (${res.preservedHrRecordCount} سجل).`
      : 'تمت استعادة قاعدة البيانات الكاملة من مجلد النسخ الاحتياطي بنجاح تام بعد التحقق من سلامتها.';
    return {
      success: true,
      message: postCommitWarnings.length > 0 ? `${baseMessage} (${postCommitWarnings[0]})` : baseMessage,
      recordCount: res.studentCount,
      preservedHrTables: res.preservedHrTables,
      preservedHrRecordCount: res.preservedHrRecordCount,
      isLegacyPreV3Backup: res.isLegacyPreV3Backup,
      checksumStatus: res.checksumStatus ?? (options?.expectedChecksum ? 'verified' : 'unavailable'),
      checksum: res.checksum,
      warnings: postCommitWarnings.length > 0 ? postCommitWarnings : undefined,
    };
  });
}

/**
 * Restores a SQLite database from either raw Uint8Array (.db) or JSON backup.
 * Defaults to legacyHrPolicy: 'preserve_existing' so restoring pre-v3 backups
 * never silently wipes existing HR/Payroll data.
 */
export async function restoreCompleteBackup(
  fileContent: Uint8Array | string,
  providedPassword?: string,
  options?: RestoreBackupOptions
): Promise<RestoreBackupResult> {
  const legacyHrPolicy = options?.legacyHrPolicy ?? 'preserve_existing';

  return withDbLock(async () => {
    if (isCapacitorNativeApp()) {
      await getDatabase();
      const nativeAdapter = getNativeSqliteAdapter();
      const preservedHrSnapshot: HrTablesSnapshot | undefined =
        legacyHrPolicy === 'preserve_existing'
          ? await nativeAdapter.captureActiveHrSnapshot()
          : undefined;
      const preservedStoragePrefs = await dbQueryOne<Record<string, any>>(
        'SELECT * FROM app_storage_preferences WHERE id = 1'
      );
      const preservedScheduleSettings = await dbQueryOne<Record<string, any>>(
        'SELECT * FROM backup_schedule_settings WHERE id = 1'
      );

      const restoreLocalStoragePrefsOnNative = async () => {
        if (preservedStoragePrefs) {
          await dbRun(
            `INSERT OR REPLACE INTO app_storage_preferences (
              id, setup_completed, storage_mode, backup_folder_label, backup_folder_uri,
              last_backup_at, last_backup_size, last_backup_name, setup_completed_at,
              backup_folder_verified, backup_folder_permission_ok,
              backup_folder_last_checked_at, backup_folder_error, updated_at
            ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
            [
              Number(preservedStoragePrefs.setup_completed ?? 0),
              String(preservedStoragePrefs.storage_mode || 'internal'),
              preservedStoragePrefs.backup_folder_label ?? null,
              preservedStoragePrefs.backup_folder_uri ?? null,
              preservedStoragePrefs.last_backup_at ?? null,
              preservedStoragePrefs.last_backup_size ?? null,
              preservedStoragePrefs.last_backup_name ?? null,
              preservedStoragePrefs.setup_completed_at ?? null,
              Number(preservedStoragePrefs.backup_folder_verified ?? 0) === 1 ? 1 : 0,
              Number(preservedStoragePrefs.backup_folder_permission_ok ?? 0) === 1 ? 1 : 0,
              preservedStoragePrefs.backup_folder_last_checked_at ?? null,
              preservedStoragePrefs.backup_folder_error ?? null,
            ]
          );
        }
        if (preservedScheduleSettings) {
          await dbRun(
            `INSERT OR REPLACE INTO backup_schedule_settings (
              id, enabled, frequency, last_backup_at, next_backup_at,
              last_backup_status, last_backup_error, backup_schema_version, updated_at
            ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
            [
              Number(preservedScheduleSettings.enabled ?? 0) === 1 ? 1 : 0,
              String(preservedScheduleSettings.frequency || 'disabled'),
              preservedScheduleSettings.last_backup_at ?? null,
              preservedScheduleSettings.next_backup_at ?? null,
              preservedScheduleSettings.last_backup_status ?? null,
              preservedScheduleSettings.last_backup_error ?? null,
              preservedScheduleSettings.backup_schema_version ?? null,
            ]
          );
        }
      };

      if (fileContent instanceof Uint8Array) {
        const res = await nativeAdapter.atomicReplaceNativeDatabase(fileContent, {
          savePreRestoreBackup: true,
          contextLabel: 'ملف قاعدة بيانات SQLite (.db)',
          preservedHrSnapshot,
          legacyHrPolicy,
          expectedChecksum: options?.expectedChecksum ?? null,
          reapplyLocalPrefs: restoreLocalStoragePrefsOnNative,
        });
        nativeMigrationsCompleted = true;
        lastNativeSectionSignatures.clear();
        localDbUpdatedAt = Date.now();
        lastSavedIso = new Date(localDbUpdatedAt).toISOString();
        const postCommitWarnings: string[] = [];
        try {
          await persistAllSectionFiles(undefined, true);
        } catch (mirrorErr: any) {
          postCommitWarnings.push(
            `نجحت استعادة قاعدة البيانات الأساسية، لكن تعذر تحديث بعض ملفات النسخ الثانوية (${mirrorErr?.message || 'خطأ غير معروف'}).`
          );
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('al-edara-db-synced', {
              detail: { updatedAt: localDbUpdatedAt, source: 'restore-binary' },
            })
          );
        }
        const baseMessage = res.preservedHrTables
          ? `تم استعادة قاعدة بيانات SQLite الأصلية بنجاح مع الحفاظ على بيانات الأقسام والرواتب الحالية (${res.preservedHrRecordCount} سجل).`
          : 'تم استعادة قاعدة بيانات SQLite الأصلية بنجاح تام، وحفظها بشكل دائم على الجهاز.';
        return {
          success: true,
          message: postCommitWarnings.length > 0 ? `${baseMessage} (${postCommitWarnings[0]})` : baseMessage,
          recordCount: res.studentCount,
          preservedHrTables: res.preservedHrTables,
          preservedHrRecordCount: res.preservedHrRecordCount,
          isLegacyPreV3Backup: res.isLegacyPreV3Backup,
          checksumStatus: res.checksumStatus,
          checksum: res.checksum,
          warnings: postCommitWarnings.length > 0 ? postCommitWarnings : undefined,
        };
      }

      const payload = JSON.parse(fileContent);
      if (!payload.app || !String(payload.app).includes('Al-Edara')) {
        throw new Error('الملف غير متوافق مع نظام الإدارة');
      }
      if (payload.hasPassword) {
        const expectedHash = btoa((providedPassword || '') + '_al_edara_salt');
        if (payload.passwordHash !== expectedHash) {
          throw new Error('كلمة مرور النسخة الاحتياطية غير صحيحة');
        }
      }

      if (
        typeof payload.schemaVersion === 'number' &&
        Number.isFinite(payload.schemaVersion) &&
        payload.schemaVersion > CURRENT_SCHEMA_VERSION
      ) {
        throw new Error(
          `هذا الملف من إصدار أحدث للتطبيق (الإصدار ${payload.schemaVersion})؛ يرجى تحديث التطبيق قبل استعادة النسخة.`
        );
      }

      let restoredStats: {
        studentCount: number;
        verifiedCounts: Record<string, number>;
        isLegacyPreV3Backup: boolean;
        preservedHrTables: boolean;
        preservedHrRecordCount: number;
        checksum?: string;
        checksumStatus?: 'verified' | 'unavailable' | 'mismatch';
      };
      if (payload.sqliteBase64) {
        const binaryStr = atob(payload.sqliteBase64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        restoredStats = await nativeAdapter.atomicReplaceNativeDatabase(bytes, {
          savePreRestoreBackup: true,
          contextLabel: 'أرشيف JSON المضمن',
          preservedHrSnapshot,
          legacyHrPolicy,
          expectedChecksum: options?.expectedChecksum ?? null,
          reapplyLocalPrefs: restoreLocalStoragePrefsOnNative,
        });
      } else if (payload.tables && typeof payload.tables === 'object') {
        restoredStats = await nativeAdapter.atomicRestoreFromTablesSnapshot(payload.tables, {
          schemaVersion: payload.schemaVersion,
          preservedHrSnapshot,
          legacyHrPolicy,
          reapplyLocalPrefs: restoreLocalStoragePrefsOnNative,
        });
      } else {
        throw new Error('محتوى النسخة الاحتياطية فارغ أو تالف');
      }

      nativeMigrationsCompleted = true;
      lastNativeSectionSignatures.clear();
      localDbUpdatedAt = Date.now();
      lastSavedIso = new Date(localDbUpdatedAt).toISOString();
      const postCommitWarnings: string[] = [];
      try {
        await persistAllSectionFiles(undefined, true);
      } catch (mirrorErr: any) {
        postCommitWarnings.push(
          `نجحت استعادة قاعدة البيانات الأساسية، لكن تعذر تحديث بعض ملفات النسخ الثانوية (${mirrorErr?.message || 'خطأ غير معروف'}).`
        );
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('al-edara-db-synced', {
            detail: { updatedAt: localDbUpdatedAt, source: 'restore-json' },
          })
        );
      }

      const baseMessage = restoredStats.preservedHrTables
        ? `تم استعادة جميع البيانات في قاعدة SQLite الأصلية مع الحفاظ على بيانات الأقسام والرواتب الحالية (${restoredStats.preservedHrRecordCount} سجل).`
        : 'تم استعادة جميع البيانات في قاعدة SQLite الأصلية بنجاح تام.';
      return {
        success: true,
        message: postCommitWarnings.length > 0 ? `${baseMessage} (${postCommitWarnings[0]})` : baseMessage,
        recordCount: payload.recordCount || restoredStats.studentCount,
        preservedHrTables: restoredStats.preservedHrTables,
        preservedHrRecordCount: restoredStats.preservedHrRecordCount,
        isLegacyPreV3Backup: restoredStats.isLegacyPreV3Backup,
        checksumStatus: restoredStats.checksumStatus,
        checksum: restoredStats.checksum,
        warnings: postCommitWarnings.length > 0 ? postCommitWarnings : undefined,
      };
    }

    const currentDb = await getDatabase();
    if (!currentDb) {
      throw new Error('قاعدة بيانات الويب غير مهيأة.');
    }

    let preservedHrSnapshot: HrTablesSnapshot | undefined;
    if (legacyHrPolicy === 'preserve_existing') {
      const { directExecutor: activeExecutor } = createLocalSqlJsExecutor(currentDb);
      preservedHrSnapshot = await captureHrTablesSnapshot(activeExecutor);
    }

    const { directExecutor: activePrefExecutor } = createLocalSqlJsExecutor(currentDb);
    const preservedStoragePrefs = await activePrefExecutor.queryOne<Record<string, any>>(
      'SELECT * FROM app_storage_preferences WHERE id = 1'
    );
    const preservedScheduleSettings = await activePrefExecutor.queryOne<Record<string, any>>(
      'SELECT * FROM backup_schedule_settings WHERE id = 1'
    );

    const reapplyWebStoragePrefs = (targetDb: Database) => {
      if (preservedStoragePrefs) {
        targetDb.run(
          `INSERT OR REPLACE INTO app_storage_preferences (
            id, setup_completed, storage_mode, backup_folder_label, backup_folder_uri,
            last_backup_at, last_backup_size, last_backup_name, setup_completed_at,
            backup_folder_verified, backup_folder_permission_ok,
            backup_folder_last_checked_at, backup_folder_error, updated_at
          ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
          [
            Number(preservedStoragePrefs.setup_completed ?? 0),
            String(preservedStoragePrefs.storage_mode || 'internal'),
            preservedStoragePrefs.backup_folder_label ?? null,
            preservedStoragePrefs.backup_folder_uri ?? null,
            preservedStoragePrefs.last_backup_at ?? null,
            preservedStoragePrefs.last_backup_size ?? null,
            preservedStoragePrefs.last_backup_name ?? null,
            preservedStoragePrefs.setup_completed_at ?? null,
            Number(preservedStoragePrefs.backup_folder_verified ?? 0) === 1 ? 1 : 0,
            Number(preservedStoragePrefs.backup_folder_permission_ok ?? 0) === 1 ? 1 : 0,
            preservedStoragePrefs.backup_folder_last_checked_at ?? null,
            preservedStoragePrefs.backup_folder_error ?? null,
          ]
        );
      }
      if (preservedScheduleSettings) {
        targetDb.run(
          `INSERT OR REPLACE INTO backup_schedule_settings (
            id, enabled, frequency, last_backup_at, next_backup_at,
            last_backup_status, last_backup_error, backup_schema_version, updated_at
          ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
          [
            Number(preservedScheduleSettings.enabled ?? 0) === 1 ? 1 : 0,
            String(preservedScheduleSettings.frequency || 'disabled'),
            preservedScheduleSettings.last_backup_at ?? null,
            preservedScheduleSettings.next_backup_at ?? null,
            preservedScheduleSettings.last_backup_status ?? null,
            preservedScheduleSettings.last_backup_error ?? null,
            preservedScheduleSettings.backup_schema_version ?? null,
          ]
        );
      }
    };

    const previousBytes = currentDb.export();
    try {
      await saveBinaryToIDB(previousBytes, IDB_KEY_AUTOBACKUP);
    } catch (err: any) {
      throw new Error(
        `تعذر حفظ نسخة الأمان التلقائية في IndexedDB قبل الاستعادة (${err?.message || 'خطأ غير معروف'})؛ تم إيقاف الاستعادة حمايةً للبيانات.`
      );
    }

    const SQL = await getSqlEngine();

    if (fileContent instanceof Uint8Array) {
      let testDb: Database | null = null;
      try {
        if (!isValidSqliteMagicHeader(fileContent)) {
          throw new Error('الملف المحدد ليس ملف قاعدة بيانات SQLite صالح (ترويسة SQLite format 3 غير صحيحة).');
        }
        const checksumCheck = verifyBackupChecksum(fileContent, options?.expectedChecksum);

        testDb = new SQL.Database(fileContent);
        const integrity = testDb.exec('PRAGMA integrity_check;');
        if (!integrity.length || String(integrity[0].values[0][0] ?? '').toLowerCase() !== 'ok') {
          throw new Error('فحص سلامة قاعدة البيانات أظهر أخطاء أو تلف في الملف');
        }

        const { directExecutor: preExecutor, runInTx: preRunInTx } = createLocalSqlJsExecutor(testDb);
        const preSchemaReport = await validateOpenDatabaseSchema(preExecutor, 'ملف الاستعادة');
        const isLegacyPreV3Backup = preSchemaReport.isLegacyPreV3;

        await applyStructuredMigrations(preRunInTx, preExecutor);
        reapplyWebStoragePrefs(testDb);

        let preservedHrTables = false;
        let preservedHrRecordCount = 0;
        if (
          isLegacyPreV3Backup &&
          legacyHrPolicy === 'preserve_existing' &&
          preservedHrSnapshot &&
          hasAnyRowsInSnapshot(preservedHrSnapshot)
        ) {
          const mergeRes = await preRunInTx((tx) =>
            mergePreservedHrSnapshotInTx(tx, preservedHrSnapshot!)
          );
          preservedHrTables = mergeRes.mergedCount > 0;
          preservedHrRecordCount = mergeRes.mergedCount;
        }

        await validateOpenDatabaseSchema(preExecutor, 'ملف الاستعادة (بعد الترحيل)');
        await assertForeignKeyIntegrity(preExecutor, 'restore binary');

        const countResult = testDb.exec('SELECT count(*) FROM students;');
        const studentCount = countResult.length > 0 ? Number(countResult[0].values[0][0]) : 0;

        const finalizedDb = testDb;
        testDb = null;
        const previousDbRef = sqlDatabase;
        sqlDatabase = finalizedDb;
        try {
          await enqueuePersist(finalizedDb.export(), { awaitAllMirrors: true });
          if (previousDbRef) {
            previousDbRef.close();
          }
        } catch (persistErr) {
          try {
            finalizedDb.close();
          } catch {
            // ignore close error
          }
          sqlDatabase = previousDbRef || new SQL.Database(previousBytes);
          throw persistErr;
        }

        lastOpfsSectionSignatures.clear();
        lastAppFolderSectionSignatures.clear();
        lastServerSectionSignatures.clear();
        lastNativeSectionSignatures.clear();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('al-edara-db-synced', {
              detail: { updatedAt: localDbUpdatedAt, source: 'restore-binary' },
            })
          );
        }

        return {
          success: true,
          message: preservedHrTables
            ? `تم استعادة قاعدة بيانات SQLite بنجاح مع الحفاظ على بيانات الأقسام والرواتب الحالية (${preservedHrRecordCount} سجل).`
            : 'تم استعادة قاعدة بيانات SQLite بنجاح تام، وحفظها بشكل دائم على ملفات الجهاز.',
          recordCount: studentCount,
          preservedHrTables,
          preservedHrRecordCount,
          isLegacyPreV3Backup,
          checksumStatus: checksumCheck.checksumStatus,
          checksum: checksumCheck.checksum,
        };
      } catch (e: any) {
        if (testDb) {
          try {
            testDb.close();
          } catch {
            // ignore close error
          }
        }
        console.error('Restore binary error:', e);
        throw new Error(e.message || 'فشل استعادة ملف قاعدة البيانات');
      }
    }

    let restoredDb: Database | null = null;
    try {
      const payload = JSON.parse(fileContent);
      if (!payload.app || !payload.app.includes('Al-Edara')) {
        throw new Error('الملف غير متوافق مع نظام الإدارة');
      }

      if (payload.hasPassword) {
        const expectedHash = btoa((providedPassword || '') + '_al_edara_salt');
        if (payload.passwordHash !== expectedHash) {
          throw new Error('كلمة مرور النسخة الاحتياطية غير صحيحة');
        }
      }

      if (
        typeof payload.schemaVersion === 'number' &&
        Number.isFinite(payload.schemaVersion) &&
        payload.schemaVersion > CURRENT_SCHEMA_VERSION
      ) {
        throw new Error(
          `هذا الملف من إصدار أحدث للتطبيق (الإصدار ${payload.schemaVersion})؛ يرجى تحديث التطبيق قبل استعادة النسخة.`
        );
      }

      let isLegacyPreV3Backup = false;
      let preservedHrTables = false;
      let preservedHrRecordCount = 0;

      if (payload.sqliteBase64) {
        const binaryStr = atob(payload.sqliteBase64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        if (!isValidSqliteMagicHeader(bytes)) {
          throw new Error('بيانات sqliteBase64 المضمنة في ملف JSON ليست قاعدة بيانات SQLite صالحة.');
        }
        verifyBackupChecksum(bytes, options?.expectedChecksum);

        restoredDb = new SQL.Database(bytes);
        const preInteg = restoredDb.exec('PRAGMA integrity_check;');
        if (!preInteg.length || String(preInteg[0].values[0][0] ?? '').toLowerCase() !== 'ok') {
          throw new Error('بيانات sqliteBase64 المضمنة تالفة وفشلت فحص integrity_check قبل الترحيل.');
        }

        const { directExecutor: preJsonExec, runInTx: preJsonTx } = createLocalSqlJsExecutor(restoredDb);
        const preSchemaReport = await validateOpenDatabaseSchema(preJsonExec, 'أرشيف JSON المضمن');
        isLegacyPreV3Backup = preSchemaReport.isLegacyPreV3;

        await applyStructuredMigrations(preJsonTx, preJsonExec);
        if (
          isLegacyPreV3Backup &&
          legacyHrPolicy === 'preserve_existing' &&
          preservedHrSnapshot &&
          hasAnyRowsInSnapshot(preservedHrSnapshot)
        ) {
          const mergeRes = await preJsonTx((tx) =>
            mergePreservedHrSnapshotInTx(tx, preservedHrSnapshot!)
          );
          preservedHrTables = mergeRes.mergedCount > 0;
          preservedHrRecordCount = mergeRes.mergedCount;
        }
        await validateOpenDatabaseSchema(preJsonExec, 'أرشيف JSON المضمن (بعد الترحيل)');
      } else if (payload.tables && typeof payload.tables === 'object') {
        restoredDb = new SQL.Database();
        await runMigrationsOnDatabase(restoredDb);
        isLegacyPreV3Backup = isLegacyPreV3JsonTables(payload.tables, payload.schemaVersion);

        const { directExecutor: restoredExecutor, runInTx } = createLocalSqlJsExecutor(restoredDb);
        restoredDb.run('PRAGMA foreign_keys = OFF;');
        let insertedCounts: Record<string, number> = {};
        await runInTx(async (tx) => {
          insertedCounts = await insertAllowlistedTablesInTx(tx, payload.tables);
          if (
            isLegacyPreV3Backup &&
            legacyHrPolicy === 'preserve_existing' &&
            preservedHrSnapshot &&
            hasAnyRowsInSnapshot(preservedHrSnapshot)
          ) {
            const mergeRes = await mergePreservedHrSnapshotInTx(tx, preservedHrSnapshot);
            preservedHrTables = mergeRes.mergedCount > 0;
            preservedHrRecordCount = mergeRes.mergedCount;
          }
        });
        restoredDb.run('PRAGMA foreign_keys = ON;');

        // Verify inserted row counts match expectation
        for (const [tbl, expectedCnt] of Object.entries(insertedCounts)) {
          const actualRow = await restoredExecutor.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM "${tbl}"`
          );
          const actualCnt = Number(actualRow?.cnt ?? -1);
          if (actualCnt !== expectedCnt) {
            throw new Error(
              `عدم تطابق عدد السجلات المستعادة في الجدول "${tbl}": المتوقع ${expectedCnt} والفعلي ${actualCnt}.`
            );
          }
        }
      } else {
        throw new Error('محتوى النسخة الاحتياطية فارغ أو تالف');
      }

      const integrity = restoredDb.exec('PRAGMA integrity_check;');
      if (!integrity.length || integrity[0].values[0][0] !== 'ok') {
        throw new Error('فحص سلامة قاعدة البيانات بعد الاستعادة لم ينجح');
      }

      const { directExecutor: restoredExecutor } = createLocalSqlJsExecutor(restoredDb);
      await assertForeignKeyIntegrity(restoredExecutor, 'restore json');

      reapplyWebStoragePrefs(restoredDb);
      const finalizedDb = restoredDb;
      restoredDb = null;
      const previousDbRef = sqlDatabase;
      sqlDatabase = finalizedDb;
      try {
        await enqueuePersist(finalizedDb.export(), { awaitAllMirrors: true });
        if (previousDbRef) {
          previousDbRef.close();
        }
      } catch (persistErr) {
        try {
          finalizedDb.close();
        } catch {
          // ignore close error
        }
        sqlDatabase = previousDbRef || new SQL.Database(previousBytes);
        throw persistErr;
      }
      lastOpfsSectionSignatures.clear();
      lastAppFolderSectionSignatures.clear();
      lastServerSectionSignatures.clear();
      lastNativeSectionSignatures.clear();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('al-edara-db-synced', {
            detail: { updatedAt: localDbUpdatedAt, source: 'restore-json' },
          })
        );
      }

      return {
        success: true,
        message: preservedHrTables
          ? `تم استعادة جميع البيانات بنجاح مع الحفاظ على بيانات الأقسام والرواتب الحالية (${preservedHrRecordCount} سجل).`
          : 'تم استعادة جميع البيانات بنجاح تام وحفظها بشكل دائم.',
        recordCount: payload.recordCount || 0,
        preservedHrTables,
        preservedHrRecordCount,
        isLegacyPreV3Backup,
      };
    } catch (e: any) {
      if (restoredDb) {
        try {
          restoredDb.close();
        } catch {
          // ignore close error
        }
      }
      console.error('Restore JSON error:', e);
      throw new Error(e.message || 'فشل استعادة النسخة الاحتياطية');
    }
  });
}

/**
 * Restores the pre-restore safety rollback database
 */
export async function rollbackToSafetyBackup(): Promise<boolean> {
  return withDbLock(async () => {
    if (isCapacitorNativeApp()) {
      const nativeAdapter = getNativeSqliteAdapter();
      await nativeAdapter.restoreFromNativeSafetyFileDirect();
      nativeMigrationsCompleted = true;
      lastNativeSectionSignatures.clear();
      localDbUpdatedAt = Date.now();
      lastSavedIso = new Date(localDbUpdatedAt).toISOString();
      try {
        await persistAllSectionFiles(undefined, true);
      } catch (mirrorErr) {
        console.warn('Secondary mirror refresh failed after committed safety rollback:', mirrorErr);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('al-edara-db-synced', {
            detail: { updatedAt: localDbUpdatedAt, source: 'rollback' },
          })
        );
      }
      return true;
    }

    const safetyBinary =
      (await loadBinaryFromIDB(IDB_KEY_AUTOBACKUP)) ||
      (await loadNativePreRestoreSafetyBackup());
    if (!safetyBinary) return false;

    const SQL = await getSqlEngine();
    if (!isValidSqliteMagicHeader(safetyBinary)) {
      throw new Error('نسخة الأمان السابقة تالفة (ترويسة SQLite غير صالحة)؛ تم الإبقاء على قاعدة البيانات الحالية.');
    }

    const db = new SQL.Database(safetyBinary);
    try {
      const integ = db.exec('PRAGMA integrity_check;');
      if (!integ.length || String(integ[0].values[0][0] ?? '').toLowerCase() !== 'ok') {
        throw new Error('نسخة الأمان السابقة تالفة وفشلت فحص integrity_check؛ لم تُستبدل البيانات الحالية.');
      }
      const { directExecutor: rbExec, runInTx: rbTx } = createLocalSqlJsExecutor(db);
      await validateOpenDatabaseSchema(rbExec, 'نسخة الأمان السابقة');
      await applyStructuredMigrations(rbTx, rbExec);
      await assertForeignKeyIntegrity(rbExec, 'نسخة الأمان السابقة');
    } catch (verifyErr) {
      try {
        db.close();
      } catch {
        // ignore close error
      }
      throw verifyErr;
    }

    const prevDbRef = sqlDatabase;
    sqlDatabase = db;
    try {
      await enqueuePersist(db.export(), { awaitAllMirrors: true });
      if (prevDbRef) {
        prevDbRef.close();
      }
    } catch (persistErr) {
      try {
        db.close();
      } catch {
        // ignore close error
      }
      sqlDatabase = prevDbRef;
      throw persistErr;
    }
    lastOpfsSectionSignatures.clear();
    lastAppFolderSectionSignatures.clear();
    lastServerSectionSignatures.clear();
    lastNativeSectionSignatures.clear();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('al-edara-db-synced', {
          detail: { updatedAt: localDbUpdatedAt, source: 'rollback' },
        })
      );
    }
    return true;
  });
}

/**
 * Checks database integrity and returns stats
 */
export async function getDatabaseIntegrityStatus(): Promise<{
  ok: boolean;
  statusText: string;
  sizeBytes: number;
  studentCount: number;
  centerCount: number;
  groupCount: number;
  paymentCount: number;
  attendanceCount: number;
  examCount: number;
  foreignKeysEnabled: boolean;
  foreignKeyViolations: number;
  journalMode: string;
  schemaVersion: number;
  expectedSchemaVersion: number;
  missingTables: string[];
}> {
  const requiredTables = [
    ...ALL_BACKUP_TABLES,
    'schema_migrations',
    'app_storage_preferences',
    'backup_schedule_settings',
  ];

  if (isCapacitorNativeApp()) {
    await getDatabase();
    const nativeAdapter = getNativeSqliteAdapter();
    const [
      integrityRows,
      fkResRows,
      fkCheckRows,
      journalRows,
      tablesRows,
      schemaVerRow,
      sizeBytes,
      studentsRow,
      centersRow,
      groupsRow,
      paymentsRow,
      attendanceRow,
      examsRow,
    ] = await Promise.all([
      dbQuery<Record<string, any>>('PRAGMA integrity_check;'),
      dbQuery<Record<string, any>>('PRAGMA foreign_keys;'),
      dbQuery<Record<string, any>>('PRAGMA foreign_key_check;'),
      dbQuery<Record<string, any>>('PRAGMA journal_mode;'),
      dbQuery<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
      ),
      dbQueryOne<{ max_ver: number }>('SELECT MAX(version) AS max_ver FROM schema_migrations').catch(
        () => null
      ),
      nativeAdapter.getNativeDatabaseByteSize(),
      dbQueryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM students'),
      dbQueryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM educational_centers'),
      dbQueryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM educational_groups'),
      dbQueryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM payments'),
      dbQueryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM attendance_records'),
      dbQueryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM exams'),
    ]);

    const rawIntegrity = integrityRows[0] ? String(Object.values(integrityRows[0])[0] ?? '') : '';
    const integrityOk = rawIntegrity.toLowerCase() === 'ok';
    const foreignKeysEnabled =
      fkResRows[0] ? Number(Object.values(fkResRows[0])[0] ?? 0) === 1 : false;
    const foreignKeyViolations = fkCheckRows.length;
    const journalMode = journalRows[0]
      ? String(Object.values(journalRows[0])[0] ?? '').toLowerCase()
      : 'unknown';
    const existingSet = new Set(tablesRows.map((r) => String(r.name)));
    const missingTables = requiredTables.filter((t) => !existingSet.has(t));
    const schemaVersion = Number(schemaVerRow?.max_ver ?? 0) || 0;
    const isOk =
      integrityOk && foreignKeysEnabled && foreignKeyViolations === 0 && missingTables.length === 0;

    return {
      ok: isOk,
      statusText: isOk
        ? `قاعدة بيانات SQLite الأصلية سليمة 100% (وضع ${journalMode.toUpperCase()}، المخطط v${schemaVersion})`
        : `تحذير: فحص السلامة أظهر ملاحظات (سلامة: ${rawIntegrity || 'خطأ'}، مخالفات علاقات: ${foreignKeyViolations}، جداول ناقصة: ${missingTables.length})`,
      sizeBytes,
      studentCount: Number(studentsRow?.cnt ?? 0) || 0,
      centerCount: Number(centersRow?.cnt ?? 0) || 0,
      groupCount: Number(groupsRow?.cnt ?? 0) || 0,
      paymentCount: Number(paymentsRow?.cnt ?? 0) || 0,
      attendanceCount: Number(attendanceRow?.cnt ?? 0) || 0,
      examCount: Number(examsRow?.cnt ?? 0) || 0,
      foreignKeysEnabled,
      foreignKeyViolations,
      journalMode,
      schemaVersion,
      expectedSchemaVersion: CURRENT_SCHEMA_VERSION,
      missingTables,
    };
  }

  const db = await getDatabase();
  if (!db) {
    throw new Error('قاعدة بيانات الويب غير مهيأة.');
  }
  const integrity = db.exec('PRAGMA integrity_check;');
  const integrityOk = integrity.length > 0 && integrity[0].values[0][0] === 'ok';
  const fkRes = db.exec('PRAGMA foreign_keys;');
  const foreignKeysEnabled = fkRes.length > 0 && Number(fkRes[0].values[0][0]) === 1;
  const fkCheck = db.exec('PRAGMA foreign_key_check;');
  const foreignKeyViolations = fkCheck.length > 0 ? fkCheck[0].values.length : 0;
  const jmRes = db.exec('PRAGMA journal_mode;');
  const journalMode = jmRes.length > 0 ? String(jmRes[0].values[0][0] ?? '').toLowerCase() : 'memory';
  const tablesRes = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  const existingSet = new Set(
    tablesRes.length > 0 ? tablesRes[0].values.map((v) => String(v[0])) : []
  );
  const missingTables = requiredTables.filter((t) => !existingSet.has(t));
  let schemaVersion = 0;
  if (existingSet.has('schema_migrations')) {
    const sv = db.exec('SELECT MAX(version) FROM schema_migrations;');
    schemaVersion = sv.length > 0 ? Number(sv[0].values[0][0] ?? 0) || 0 : 0;
  }

  const isOk =
    integrityOk && foreignKeysEnabled && foreignKeyViolations === 0 && missingTables.length === 0;

  const exportBytes = db.export();

  const getCount = (tbl: string) => {
    try {
      const res = db.exec(`SELECT count(*) FROM ${tbl};`);
      return res.length > 0 ? Number(res[0].values[0][0]) : 0;
    } catch {
      return 0;
    }
  };

  return {
    ok: isOk,
    statusText: isOk
      ? `قاعدة البيانات سليمة 100% ومحفوظة بشكل دائم (المخطط v${schemaVersion})`
      : `تحذير: تم رصد ملاحظة في السلامة (مخالفات علاقات: ${foreignKeyViolations}، جداول ناقصة: ${missingTables.length})`,
    sizeBytes: exportBytes.length,
    studentCount: getCount('students'),
    centerCount: getCount('educational_centers'),
    groupCount: getCount('educational_groups'),
    paymentCount: getCount('payments'),
    attendanceCount: getCount('attendance_records'),
    examCount: getCount('exams'),
    foreignKeysEnabled,
    foreignKeyViolations,
    journalMode,
    schemaVersion,
    expectedSchemaVersion: CURRENT_SCHEMA_VERSION,
    missingTables,
  };
}

/**
 * Disabled in production to protect real user records from accidental wipe or demo injection.
 */
export async function resetDatabaseToDefault(): Promise<void> {
  throw new Error(
    'تم تعطيل إعادة ضبط قاعدة البيانات لحماية سجلات المستخدم الفعلية ومنع مسح البيانات أو إدخال بيانات تجريبية.'
  );
}
