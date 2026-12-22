import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const NATIVE_DB_DIR = 'al_edara_db';
const NATIVE_DB_FILE = `${NATIVE_DB_DIR}/al_edara_main.db`;
const NATIVE_DB_TEMP_FILE = `${NATIVE_DB_DIR}/al_edara_main.db.tmp`;
const NATIVE_DB_BAK_FILE = `${NATIVE_DB_DIR}/al_edara_main.bak.db`;
const NATIVE_DB_PRERESTORE_FILE = `${NATIVE_DB_DIR}/al_edara_pre_restore.bak.db`;
const NATIVE_DB_META_FILE = `${NATIVE_DB_DIR}/al_edara_meta.json`;
const NATIVE_SECTIONS_DIR = `${NATIVE_DB_DIR}/بيانات_الأقسام`;
export const NATIVE_SHARED_FOLDER_NAME = 'الإدارة';
const NATIVE_EXPORTS_SUBDIR = NATIVE_SHARED_FOLDER_NAME;
const NATIVE_LEGACY_EXPORTS_SUBDIR = 'Al-Edara (الإدارة)/التقارير_والملفات';
const NATIVE_BACKUP_PREV_SUFFIX = '.prev.db';
const NATIVE_ACCESS_PROBE_FILE = '.aledara_probe';

export function isCapacitorNativeApp(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getCapacitorPlatformName(): string {
  try {
    return Capacitor.getPlatform();
  } catch {
    return 'web';
  }
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',').pop() || '' : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isValidSqliteHeader(bytes: Uint8Array | null | undefined): bytes is Uint8Array {
  if (!bytes || bytes.length < 16) return false;
  return String.fromCharCode(...bytes.subarray(0, 15)) === 'SQLite format 3';
}

function computeBytesChecksum(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ b, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

async function ensureNativeDir(path: string, directory: Directory = Directory.Data): Promise<void> {
  try {
    await Filesystem.mkdir({
      path,
      directory,
      recursive: true,
    });
  } catch {
    // Directory already exists or parent exists
  }
}

async function safeDeleteFile(path: string, directory: Directory = Directory.Data): Promise<void> {
  try {
    await Filesystem.deleteFile({ path, directory });
  } catch {
    // File does not exist
  }
}

async function fileExistsInData(path: string): Promise<boolean> {
  try {
    const st = await Filesystem.stat({ path, directory: Directory.Data });
    return Number(st.size || 0) > 0;
  } catch {
    return false;
  }
}

export async function hasExistingNativeDatabaseFiles(): Promise<boolean> {
  if (!isCapacitorNativeApp()) return false;
  const checks = await Promise.all([
    fileExistsInData(NATIVE_DB_FILE),
    fileExistsInData(NATIVE_DB_BAK_FILE),
    fileExistsInData(NATIVE_DB_PRERESTORE_FILE),
  ]);
  return checks.some(Boolean);
}

export async function loadBinaryFromNativeStorage(): Promise<{
  bytes: Uint8Array;
  updatedAt: number;
  sourcePath: string;
} | null> {
  if (!isCapacitorNativeApp()) return null;

  let metaUpdatedAt = 0;
  try {
    const metaRes = await Filesystem.readFile({
      path: NATIVE_DB_META_FILE,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    if (typeof metaRes.data === 'string') {
      const parsed = JSON.parse(metaRes.data);
      metaUpdatedAt = Number(parsed?.updatedAt || 0);
    }
  } catch {
    // Ignore missing meta
  }

  for (const candidatePath of [NATIVE_DB_FILE, NATIVE_DB_BAK_FILE, NATIVE_DB_PRERESTORE_FILE]) {
    try {
      const fileRes = await Filesystem.readFile({
        path: candidatePath,
        directory: Directory.Data,
      });
      if (typeof fileRes.data === 'string' && fileRes.data.length > 0) {
        const bytes = base64ToUint8Array(fileRes.data);
        if (isValidSqliteHeader(bytes)) {
          let updatedAt = metaUpdatedAt;
          if (!updatedAt || candidatePath !== NATIVE_DB_FILE) {
            try {
              const stat = await Filesystem.stat({
                path: candidatePath,
                directory: Directory.Data,
              });
              updatedAt = Number(stat.mtime || metaUpdatedAt || Date.now());
            } catch {
              updatedAt = metaUpdatedAt || Date.now();
            }
          }
          return {
            bytes,
            updatedAt,
            sourcePath: candidatePath,
          };
        }
      }
    } catch {
      // Try next backup candidate
    }
  }

  return null;
}

export async function saveBinaryToNativeStorage(
  data: Uint8Array,
  updatedAt: number = Date.now()
): Promise<boolean> {
  if (!isCapacitorNativeApp()) return false;
  if (!isValidSqliteHeader(data)) return false;

  try {
    await ensureNativeDir(NATIVE_DB_DIR, Directory.Data);
    const b64 = uint8ArrayToBase64(data);
    const expectedChecksum = computeBytesChecksum(data);

    // 1. Write to temporary file and verify read-back byte length + SQLite header
    await safeDeleteFile(NATIVE_DB_TEMP_FILE, Directory.Data);
    await Filesystem.writeFile({
      path: NATIVE_DB_TEMP_FILE,
      data: b64,
      directory: Directory.Data,
      recursive: true,
    });

    const tmpRead = await Filesystem.readFile({
      path: NATIVE_DB_TEMP_FILE,
      directory: Directory.Data,
    });
    if (typeof tmpRead.data !== 'string' || tmpRead.data.length === 0) {
      throw new Error('تعذر التحقق من ملف قاعدة البيانات المؤقت على Android.');
    }
    const verifiedTmpBytes = base64ToUint8Array(tmpRead.data);
    if (
      verifiedTmpBytes.length !== data.length ||
      !isValidSqliteHeader(verifiedTmpBytes) ||
      computeBytesChecksum(verifiedTmpBytes) !== expectedChecksum
    ) {
      throw new Error('فشل التحقق من سلامة ملف قاعدة البيانات قبل الاستبدال.');
    }

    // 2. Preserve previous valid primary database into .bak.db before replacing primary
    try {
      const prevRes = await Filesystem.readFile({
        path: NATIVE_DB_FILE,
        directory: Directory.Data,
      });
      if (typeof prevRes.data === 'string' && prevRes.data.length > 0) {
        const prevBytes = base64ToUint8Array(prevRes.data);
        if (isValidSqliteHeader(prevBytes)) {
          await Filesystem.writeFile({
            path: NATIVE_DB_BAK_FILE,
            data: prevRes.data,
            directory: Directory.Data,
            recursive: true,
          });
        }
      }
    } catch {
      // No existing primary file yet
    }

    // 3. Replace primary file safely (remove existing target first so rename never fails across Android OEMs)
    await safeDeleteFile(NATIVE_DB_FILE, Directory.Data);
    await Filesystem.rename({
      from: NATIVE_DB_TEMP_FILE,
      to: NATIVE_DB_FILE,
      directory: Directory.Data,
      toDirectory: Directory.Data,
    });

    // 4. Confirm final file size matches written payload
    const finalStat = await Filesystem.stat({
      path: NATIVE_DB_FILE,
      directory: Directory.Data,
    });
    if (Number(finalStat.size || 0) !== data.length) {
      throw new Error('حجم ملف قاعدة البيانات النهائي لا يطابق البيانات المحفوظة.');
    }

    // 5. Write verified metadata
    await Filesystem.writeFile({
      path: NATIVE_DB_META_FILE,
      data: JSON.stringify({
        updatedAt,
        savedAtIso: new Date(updatedAt).toISOString(),
        sizeBytes: data.length,
        checksum: expectedChecksum,
        platform: getCapacitorPlatformName(),
      }),
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    });

    return true;
  } catch (err) {
    console.error('Native Android Filesystem DB persist failed:', err);
    return false;
  }
}

export async function saveNativePreRestoreSafetyBackup(data: Uint8Array): Promise<boolean> {
  if (!isCapacitorNativeApp() || !isValidSqliteHeader(data)) return false;
  try {
    await ensureNativeDir(NATIVE_DB_DIR, Directory.Data);
    const expectedChecksum = computeBytesChecksum(data);
    await Filesystem.writeFile({
      path: NATIVE_DB_PRERESTORE_FILE,
      data: uint8ArrayToBase64(data),
      directory: Directory.Data,
      recursive: true,
    });
    const readBack = await Filesystem.readFile({
      path: NATIVE_DB_PRERESTORE_FILE,
      directory: Directory.Data,
    });
    if (typeof readBack.data !== 'string' || !readBack.data) {
      return false;
    }
    const verified = base64ToUint8Array(readBack.data);
    return (
      verified.length === data.length &&
      isValidSqliteHeader(verified) &&
      computeBytesChecksum(verified) === expectedChecksum
    );
  } catch {
    return false;
  }
}

export async function loadNativePreRestoreSafetyBackup(): Promise<Uint8Array | null> {
  if (!isCapacitorNativeApp()) return null;
  try {
    const res = await Filesystem.readFile({
      path: NATIVE_DB_PRERESTORE_FILE,
      directory: Directory.Data,
    });
    if (typeof res.data !== 'string' || !res.data) return null;
    const bytes = base64ToUint8Array(res.data);
    return isValidSqliteHeader(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

export async function writeSectionFilesToNativeStorage(
  files: Array<{ fileName: string; contentJson: string }>
): Promise<boolean> {
  if (!isCapacitorNativeApp() || files.length === 0) return false;
  try {
    await ensureNativeDir(NATIVE_SECTIONS_DIR, Directory.Data);
    for (const file of files) {
      await Filesystem.writeFile({
        path: `${NATIVE_SECTIONS_DIR}/${file.fileName}`,
        data: file.contentJson,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    }
    return true;
  } catch (err) {
    console.warn('Native Android section files write skipped:', err);
    return false;
  }
}

export async function listNativeStorageSectionFiles(): Promise<Set<string>> {
  const names = new Set<string>();
  if (!isCapacitorNativeApp()) return names;
  try {
    const res = await Filesystem.readdir({
      path: NATIVE_SECTIONS_DIR,
      directory: Directory.Data,
    });
    for (const entry of res.files || []) {
      const name = typeof entry === 'string' ? entry : entry.name;
      if (name) names.add(name);
    }
  } catch {
    // Directory may not exist yet
  }
  return names;
}

export async function getNativeStorageStatusInfo(): Promise<{
  isNative: boolean;
  platform: string;
  exists: boolean;
  filePath: string;
  sizeBytes?: number;
  updatedAtIso?: string | null;
}> {
  if (!isCapacitorNativeApp()) {
    return {
      isNative: false,
      platform: 'web',
      exists: false,
      filePath: '',
    };
  }

  let sizeBytes: number | undefined;
  let updatedAtIso: string | null = null;
  let exists = false;
  let uri = NATIVE_DB_FILE;

  try {
    const stat = await Filesystem.stat({
      path: NATIVE_DB_FILE,
      directory: Directory.Data,
    });
    exists = true;
    sizeBytes = stat.size;
    uri = stat.uri || NATIVE_DB_FILE;
    if (stat.mtime) {
      updatedAtIso = new Date(stat.mtime).toISOString();
    }
  } catch {
    // Try meta fallback
  }

  try {
    const metaRes = await Filesystem.readFile({
      path: NATIVE_DB_META_FILE,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    if (typeof metaRes.data === 'string') {
      const meta = JSON.parse(metaRes.data);
      if (meta?.savedAtIso) updatedAtIso = meta.savedAtIso;
      if (!sizeBytes && meta?.sizeBytes) sizeBytes = Number(meta.sizeBytes);
    }
  } catch {
    // Ignore
  }

  return {
    isNative: true,
    platform: getCapacitorPlatformName(),
    exists,
    filePath: uri,
    sizeBytes,
    updatedAtIso,
  };
}

export interface SharedFolderInitResult {
  available: boolean;
  isExternal: boolean;
  folderName: string;
  pathLabel: string;
  uri: string | null;
  reason: string | null;
}

export interface DiscoveredExternalBackup {
  fileName: string;
  relativePath: string;
  folderLabel: string;
  sizeBytes: number;
  mtime: number;
  bytes: Uint8Array;
}

export interface ExternalBackupDiscoveryResult {
  accessible: boolean;
  candidates: DiscoveredExternalBackup[];
  note: string | null;
}

/**
 * Attempts to automatically create and verify write access to the shared external
 * "Documents/الإدارة" folder on Android without requesting broad storage permissions.
 * Never claims availability if the OS denies creating or writing inside it.
 */
export async function ensureNativeSharedBackupFolder(): Promise<SharedFolderInitResult> {
  if (!isCapacitorNativeApp()) {
    return {
      available: false,
      isExternal: false,
      folderName: NATIVE_SHARED_FOLDER_NAME,
      pathLabel: 'التخزين المحلي للمتصفح',
      uri: null,
      reason: 'هذه الوظيفة خاصة بتطبيق Android.',
    };
  }

  try {
    await Filesystem.mkdir({
      path: NATIVE_SHARED_FOLDER_NAME,
      directory: Directory.Documents,
      recursive: true,
    });
  } catch {
    // Directory may already exist; verify below via probe write
  }

  const probePath = `${NATIVE_SHARED_FOLDER_NAME}/${NATIVE_ACCESS_PROBE_FILE}`;
  try {
    await Filesystem.writeFile({
      path: probePath,
      data: 'ok',
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    const stat = await Filesystem.stat({
      path: NATIVE_SHARED_FOLDER_NAME,
      directory: Directory.Documents,
    });
    await safeDeleteFile(probePath, Directory.Documents);

    return {
      available: true,
      isExternal: true,
      folderName: NATIVE_SHARED_FOLDER_NAME,
      pathLabel: `Documents/${NATIVE_SHARED_FOLDER_NAME}`,
      uri: stat.uri || null,
      reason: null,
    };
  } catch (err: any) {
    await safeDeleteFile(probePath, Directory.Documents);
    return {
      available: false,
      isExternal: false,
      folderName: NATIVE_SHARED_FOLDER_NAME,
      pathLabel: 'غير متاح حالياً (التخزين الداخلي فقط)',
      uri: null,
      reason:
        err?.message ||
        'لم يسمح نظام Android بالكتابة التلقائية داخل مجلد Documents/الإدارة حالياً.',
    };
  }
}

/**
 * Writes a full SQLite backup file safely to shared "Documents/الإدارة" using a
 * temp-write -> read-back checksum verification -> preserve previous valid backup -> rename flow.
 * Never overwrites the last good backup with a corrupt or partial file.
 */
export async function saveBackupToSharedFolderNatively(
  bytes: Uint8Array,
  filename: string,
  options?: { shareAfterSave?: boolean }
): Promise<{
  savedExternally: boolean;
  savedInternally: boolean;
  uri?: string;
  path: string;
  folderLabel: string;
  error?: string;
}> {
  if (!isValidSqliteHeader(bytes)) {
    throw new Error('ملف النسخة الاحتياطية غير صالح (ترويسة SQLite format 3 غير موجودة).');
  }

  const safeName = (filename || 'Al-Edara-Full-Backup.db').replace(/[\\/:*?"<>|]/g, '_').trim();
  const b64 = uint8ArrayToBase64(bytes);
  const expectedChecksum = computeBytesChecksum(bytes);

  const writeVerifiedToDirectory = async (
    dir: Directory,
    folderPath: string
  ): Promise<{ uri?: string; fullPath: string }> => {
    const targetPath = `${folderPath}/${safeName}`;
    const tempPath = `${folderPath}/${safeName}.tmp`;
    const prevBase = safeName.replace(/\.(db|sqlite)$/i, '');
    const prevPath = `${folderPath}/${prevBase}${NATIVE_BACKUP_PREV_SUFFIX}`;

    await ensureNativeDir(folderPath, dir);
    await safeDeleteFile(tempPath, dir);

    await Filesystem.writeFile({
      path: tempPath,
      data: b64,
      directory: dir,
      recursive: true,
    });

    // Verify temp file bytes before touching previous good backup
    const verifyRes = await Filesystem.readFile({ path: tempPath, directory: dir });
    if (typeof verifyRes.data !== 'string' || verifyRes.data.length === 0) {
      await safeDeleteFile(tempPath, dir);
      throw new Error('تعذر إعادة قراءة النسخة الاحتياطية المؤقتة للتحقق منها.');
    }
    const verifyBytes = base64ToUint8Array(verifyRes.data);
    if (
      verifyBytes.length !== bytes.length ||
      !isValidSqliteHeader(verifyBytes) ||
      computeBytesChecksum(verifyBytes) !== expectedChecksum
    ) {
      await safeDeleteFile(tempPath, dir);
      throw new Error('فشل التحقق من سلامة وبصمة ملف النسخة الاحتياطية قبل الاستبدال.');
    }

    // Transient swap guard: preserve previous valid backup during rename only,
    // restore it automatically on failure, and remove it once the new file is verified
    // so only ONE rotating backup file remains at rest.
    let hasPrevGuard = false;
    try {
      const existing = await Filesystem.readFile({ path: targetPath, directory: dir });
      if (typeof existing.data === 'string' && existing.data.length > 0) {
        const existingBytes = base64ToUint8Array(existing.data);
        if (isValidSqliteHeader(existingBytes)) {
          await safeDeleteFile(prevPath, dir);
          await Filesystem.writeFile({
            path: prevPath,
            data: existing.data,
            directory: dir,
            recursive: true,
          });
          hasPrevGuard = true;
        }
      }
    } catch {
      // No previous backup exists yet
    }

    try {
      await safeDeleteFile(targetPath, dir);
      await Filesystem.rename({
        from: tempPath,
        to: targetPath,
        directory: dir,
        toDirectory: dir,
      });

      const stat = await Filesystem.stat({ path: targetPath, directory: dir });
      if (Number(stat.size || 0) !== bytes.length) {
        throw new Error('حجم ملف النسخة الاحتياطية النهائي لا يطابق الحجم المتوقع.');
      }

      if (hasPrevGuard) {
        await safeDeleteFile(prevPath, dir);
      }

      return { uri: stat.uri, fullPath: targetPath };
    } catch (swapErr) {
      await safeDeleteFile(tempPath, dir);
      if (hasPrevGuard) {
        try {
          await safeDeleteFile(targetPath, dir);
          await Filesystem.rename({
            from: prevPath,
            to: targetPath,
            directory: dir,
            toDirectory: dir,
          });
        } catch {
          // Leave prevPath in place as recovery fallback if rollback rename fails
        }
      }
      throw swapErr;
    }
  };

  let savedExternally = false;
  let savedInternally = false;
  let uri: string | undefined;
  let resultPath = `${NATIVE_SHARED_FOLDER_NAME}/${safeName}`;
  let folderLabel = `Documents/${NATIVE_SHARED_FOLDER_NAME}`;
  let externalError: string | undefined;

  try {
    const extRes = await writeVerifiedToDirectory(Directory.Documents, NATIVE_SHARED_FOLDER_NAME);
    savedExternally = true;
    uri = extRes.uri;
    resultPath = extRes.fullPath;
  } catch (err: any) {
    externalError =
      err?.message ||
      'تعذر الحفظ في المجلد الخارجي Documents/الإدارة بسبب قيود صلاحيات Android.';
    try {
      const intRes = await writeVerifiedToDirectory(Directory.Data, `${NATIVE_DB_DIR}/exports`);
      savedInternally = true;
      uri = intRes.uri;
      resultPath = intRes.fullPath;
      folderLabel = 'المساحة الداخلية للتطبيق (النسخ الخارجي غير متاح حالياً)';
    } catch (intErr: any) {
      throw new Error(
        `فشل حفظ النسخة الاحتياطية خارجياً وداخلياً: ${intErr?.message || externalError}`
      );
    }
  }

  if (options?.shareAfterSave !== false) {
    try {
      const cachePath = `exports/${safeName}`;
      await ensureNativeDir('exports', Directory.Cache);
      const cacheRes = await Filesystem.writeFile({
        path: cachePath,
        data: b64,
        directory: Directory.Cache,
        recursive: true,
      });
      const canShare = await Share.canShare();
      if (canShare.value && cacheRes.uri) {
        await Share.share({
          title: safeName,
          files: [cacheRes.uri],
          dialogTitle: `مشاركة أو حفظ ${safeName}`,
        });
      }
    } catch (shareErr) {
      console.warn('Native share sheet skipped/cancelled:', shareErr);
    }
  }

  return {
    savedExternally,
    savedInternally,
    uri,
    path: resultPath,
    folderLabel,
    error: externalError,
  };
}

/**
 * Read-only scan of shared "Documents/الإدارة" and legacy "Documents/Al-Edara (الإدارة)/التقارير_والملفات"
 * to discover existing SQLite backup files after a reinstall.
 * Never deletes or modifies discovered files.
 */
export async function discoverExternalBackupsNatively(): Promise<ExternalBackupDiscoveryResult> {
  if (!isCapacitorNativeApp()) {
    return { accessible: false, candidates: [], note: null };
  }

  const dirsToScan = [
    { path: NATIVE_SHARED_FOLDER_NAME, label: `Documents/${NATIVE_SHARED_FOLDER_NAME}` },
    {
      path: NATIVE_LEGACY_EXPORTS_SUBDIR,
      label: `Documents/${NATIVE_LEGACY_EXPORTS_SUBDIR}`,
    },
  ];

  let anyAccessible = false;
  const candidates: DiscoveredExternalBackup[] = [];

  for (const dirInfo of dirsToScan) {
    try {
      const res = await Filesystem.readdir({
        path: dirInfo.path,
        directory: Directory.Documents,
      });
      anyAccessible = true;

      for (const entry of res.files || []) {
        const name = typeof entry === 'string' ? entry : entry.name;
        if (!name) continue;
        const lower = name.toLowerCase();
        if (
          (!lower.endsWith('.db') && !lower.endsWith('.sqlite')) ||
          lower.endsWith('.tmp') ||
          name === NATIVE_ACCESS_PROBE_FILE
        ) {
          continue;
        }
        const fullRelPath = `${dirInfo.path}/${name}`;
        try {
          const fileRes = await Filesystem.readFile({
            path: fullRelPath,
            directory: Directory.Documents,
          });
          if (typeof fileRes.data !== 'string' || fileRes.data.length === 0) continue;
          const bytes = base64ToUint8Array(fileRes.data);
          if (!isValidSqliteHeader(bytes)) continue;
          let mtime = 0;
          try {
            const st = await Filesystem.stat({
              path: fullRelPath,
              directory: Directory.Documents,
            });
            mtime = Number(st.mtime || 0);
          } catch {
            mtime = 0;
          }
          candidates.push({
            fileName: name,
            relativePath: fullRelPath,
            folderLabel: dirInfo.label,
            sizeBytes: bytes.length,
            mtime,
            bytes,
          });
        } catch {
          // Scoped Storage may deny reading a file created by a prior uninstalled app UID
        }
      }
    } catch {
      // Directory missing or unreadable
    }
  }

  candidates.sort((a, b) => b.mtime - a.mtime);

  return {
    accessible: anyAccessible,
    candidates,
    note: anyAccessible
      ? candidates.length === 0
        ? 'لم يتم العثور على نسخ احتياطية قابلة للقراءة تلقائياً داخل مجلد Documents/الإدارة.'
        : null
      : 'قد يمنع نظام Android (Scoped Storage) قراءة الملفات القديمة تلقائياً بعد إعادة التثبيت؛ يمكنك اختيار الملف يدوياً من مدير الملفات.',
  };
}

export async function saveExportedBlobNatively(
  blob: Blob,
  filename: string,
  options?: { shareAfterSave?: boolean }
): Promise<{ saved: boolean; isExternal: boolean; uri?: string; path: string; folderLabel: string }> {
  const safeName = (filename || 'export').replace(/[\\/:*?"<>|]/g, '_').trim() || 'export';
  const arrayBuf = await blob.arrayBuffer();
  const b64 = uint8ArrayToBase64(new Uint8Array(arrayBuf));

  let savedUri: string | undefined;
  let targetPath = `${NATIVE_EXPORTS_SUBDIR}/${safeName}`;
  let isExternal = false;
  let folderLabel = `Documents/${NATIVE_SHARED_FOLDER_NAME}`;

  try {
    await ensureNativeDir(NATIVE_EXPORTS_SUBDIR, Directory.Documents);
    const res = await Filesystem.writeFile({
      path: targetPath,
      data: b64,
      directory: Directory.Documents,
      recursive: true,
    });
    savedUri = res.uri;
    isExternal = true;
  } catch {
    targetPath = `${NATIVE_DB_DIR}/exports/${safeName}`;
    await ensureNativeDir(`${NATIVE_DB_DIR}/exports`, Directory.Data);
    const res = await Filesystem.writeFile({
      path: targetPath,
      data: b64,
      directory: Directory.Data,
      recursive: true,
    });
    savedUri = res.uri;
    isExternal = false;
    folderLabel = 'المساحة الداخلية للتطبيق (التخزين الخارجي غير متاح)';
  }

  if (options?.shareAfterSave !== false) {
    try {
      const cachePath = `exports/${safeName}`;
      await ensureNativeDir('exports', Directory.Cache);
      const cacheRes = await Filesystem.writeFile({
        path: cachePath,
        data: b64,
        directory: Directory.Cache,
        recursive: true,
      });
      const canShare = await Share.canShare();
      if (canShare.value && cacheRes.uri) {
        await Share.share({
          title: safeName,
          files: [cacheRes.uri],
          dialogTitle: `مشاركة أو حفظ ${safeName}`,
        });
      }
    } catch (shareErr) {
      console.warn('Native share sheet skipped/cancelled:', shareErr);
    }
  }

  return {
    saved: true,
    isExternal,
    uri: savedUri,
    path: targetPath,
    folderLabel,
  };
}

// =========================================================================
// Phase B: Non-Destructive Legacy Database Discovery & Migration Staging
// =========================================================================

const NATIVE_MIGRATION_STAGE_SUBDIR = `${NATIVE_DB_DIR}/_migration_stage`;
const NATIVE_MIGRATED_MARKER_FILE = `${NATIVE_DB_DIR}/al_edara_native_migrated.json`;

export type LegacyDbSourceId =
  | 'native_main'
  | 'native_bak'
  | 'native_prerestore'
  | 'indexeddb_main'
  | 'indexeddb_autobackup';

export interface LegacyDatabaseCandidate {
  sourceId: LegacyDbSourceId;
  label: string;
  bytes: Uint8Array;
  checksum: string;
}

export interface LegacyNativeDiscoveryResult {
  hasAnyFiles: boolean;
  candidates: LegacyDatabaseCandidate[];
  malformedPaths: string[];
}

export interface NativeMigrationMarker {
  version: number;
  completedAtIso: string;
  sourceId: LegacyDbSourceId | 'fresh_install' | 'existing_native_db';
  sourceChecksum: string | null;
  targetDatabase: string;
  verifiedCounts: Record<string, number>;
}

export async function inspectLegacyNativeDatabaseCandidates(): Promise<LegacyNativeDiscoveryResult> {
  if (!isCapacitorNativeApp()) {
    return { hasAnyFiles: false, candidates: [], malformedPaths: [] };
  }

  const sources: Array<{ sourceId: LegacyDbSourceId; path: string }> = [
    { sourceId: 'native_main', path: NATIVE_DB_FILE },
    { sourceId: 'native_bak', path: NATIVE_DB_BAK_FILE },
    { sourceId: 'native_prerestore', path: NATIVE_DB_PRERESTORE_FILE },
  ];

  let hasAnyFiles = false;
  const candidates: LegacyDatabaseCandidate[] = [];
  const malformedPaths: string[] = [];

  for (const src of sources) {
    const exists = await fileExistsInData(src.path);
    if (!exists) continue;
    hasAnyFiles = true;

    try {
      const res = await Filesystem.readFile({
        path: src.path,
        directory: Directory.Data,
      });
      if (typeof res.data !== 'string' || res.data.length === 0) {
        malformedPaths.push(src.path);
        continue;
      }
      const bytes = base64ToUint8Array(res.data);
      if (!isValidSqliteHeader(bytes)) {
        malformedPaths.push(src.path);
        continue;
      }
      candidates.push({
        sourceId: src.sourceId,
        label: src.path,
        bytes,
        checksum: computeBytesChecksum(bytes),
      });
    } catch {
      malformedPaths.push(src.path);
    }
  }

  return { hasAnyFiles, candidates, malformedPaths };
}

export async function stageLegacyDatabaseForPluginCopy(
  bytes: Uint8Array,
  fileName: string
): Promise<{ pluginFolderPath: string; fileName: string; checksum: string }> {
  if (!isCapacitorNativeApp()) {
    throw new Error('ترحيل قاعدة البيانات عبر Filesystem غير متاح خارج بيئة Android الأصلية.');
  }
  if (!isValidSqliteHeader(bytes)) {
    throw new Error('الملف المرشح للترحيل لا يحمل ترويسة SQLite format 3 صالحة.');
  }

  const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const stagePath = `${NATIVE_MIGRATION_STAGE_SUBDIR}/${safeFileName}`;
  const expectedChecksum = computeBytesChecksum(bytes);
  const b64 = uint8ArrayToBase64(bytes);

  await ensureNativeDir(NATIVE_MIGRATION_STAGE_SUBDIR, Directory.Data);
  await safeDeleteFile(stagePath, Directory.Data);

  await Filesystem.writeFile({
    path: stagePath,
    data: b64,
    directory: Directory.Data,
    recursive: true,
  });

  const verifyRead = await Filesystem.readFile({
    path: stagePath,
    directory: Directory.Data,
  });
  if (typeof verifyRead.data !== 'string' || verifyRead.data.length === 0) {
    throw new Error('تعذر قراءة ملف الترحيل المؤقت للتحقق منه قبل النسخ.');
  }
  const verifyBytes = base64ToUint8Array(verifyRead.data);
  if (
    verifyBytes.length !== bytes.length ||
    !isValidSqliteHeader(verifyBytes) ||
    computeBytesChecksum(verifyBytes) !== expectedChecksum
  ) {
    throw new Error('فشل التحقق من مطابقة البصمة والحجم لملف الترحيل المؤقت.');
  }

  return {
    pluginFolderPath: `files/${NATIVE_MIGRATION_STAGE_SUBDIR}`,
    fileName: safeFileName,
    checksum: expectedChecksum,
  };
}

export async function cleanupLegacyMigrationStagingFiles(): Promise<void> {
  if (!isCapacitorNativeApp()) return;
  try {
    await Filesystem.rmdir({
      path: NATIVE_MIGRATION_STAGE_SUBDIR,
      directory: Directory.Data,
      recursive: true,
    });
  } catch {
    // Staging directory may not exist
  }
}

export async function readNativeMigrationMarker(): Promise<NativeMigrationMarker | null> {
  if (!isCapacitorNativeApp()) return null;
  try {
    const res = await Filesystem.readFile({
      path: NATIVE_MIGRATED_MARKER_FILE,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    if (typeof res.data !== 'string' || !res.data.trim()) return null;
    return JSON.parse(res.data) as NativeMigrationMarker;
  } catch {
    return null;
  }
}

export async function writeNativeMigrationMarker(marker: NativeMigrationMarker): Promise<void> {
  if (!isCapacitorNativeApp()) return;
  await ensureNativeDir(NATIVE_DB_DIR, Directory.Data);
  await Filesystem.writeFile({
    path: NATIVE_MIGRATED_MARKER_FILE,
    data: JSON.stringify(marker, null, 2),
    directory: Directory.Data,
    encoding: Encoding.UTF8,
    recursive: true,
  });
}

export async function prepareNativeSnapshotFileTarget(
  fileName: string = '_backup_snapshot.db'
): Promise<{ relativePath: string; fsPath: string }> {
  if (!isCapacitorNativeApp()) {
    throw new Error('تحضير مسار لقطة SQLite الأصلية متاح فقط على نظام Android.');
  }
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const relativePath = `${NATIVE_DB_DIR}/${safeName}`;
  await ensureNativeDir(NATIVE_DB_DIR, Directory.Data);
  await safeDeleteFile(relativePath, Directory.Data);

  const uriRes = await Filesystem.getUri({
    path: relativePath,
    directory: Directory.Data,
  });
  const rawUri = String(uriRes?.uri || '');
  const fsPath = decodeURIComponent(rawUri.replace(/^file:\/\//i, ''));
  if (!fsPath) {
    throw new Error('تعذر الحصول على المسار الفعلي لملف النسخة الاحتياطية على Android.');
  }
  return { relativePath, fsPath };
}

export async function readNativeDataFileBytes(relativePath: string): Promise<Uint8Array> {
  if (!isCapacitorNativeApp()) {
    throw new Error('قراءة ملفات البيانات الأصلية متاحة فقط على نظام Android.');
  }
  const res = await Filesystem.readFile({
    path: relativePath,
    directory: Directory.Data,
  });
  if (typeof res.data !== 'string' || res.data.length === 0) {
    throw new Error(`الملف الأصلي "${relativePath}" فارغ أو تعذرت قراءته.`);
  }
  return base64ToUint8Array(res.data);
}

export async function deleteNativeDataFile(relativePath: string): Promise<void> {
  if (!isCapacitorNativeApp()) return;
  await safeDeleteFile(relativePath, Directory.Data);
}

/**
 * Stages a verified SQLite snapshot binary into app-private `files/al_edara_db/`
 * so native Android SAF plugin (`BackupSchedulerPlugin.writeStagedBackupToSafFolder`)
 * can stream it safely without passing large base64 payloads across the bridge.
 */
export async function stageBinaryForSafPlugin(
  bytes: Uint8Array,
  fileName: string = '_saf_backup_stage.db'
): Promise<{ relativePath: string; checksum: string }> {
  if (!isCapacitorNativeApp()) {
    throw new Error('تجهيز ملف النسخة الاحتياطية المؤقت متاح فقط على نظام Android.');
  }
  if (!isValidSqliteHeader(bytes)) {
    throw new Error('البيانات المجهزة ليست ملف قاعدة بيانات SQLite صالح.');
  }
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const relativePath = `${NATIVE_DB_DIR}/${safeName}`;
  await ensureNativeDir(NATIVE_DB_DIR, Directory.Data);
  await safeDeleteFile(relativePath, Directory.Data);
  await Filesystem.writeFile({
    path: relativePath,
    data: uint8ArrayToBase64(bytes),
    directory: Directory.Data,
    recursive: true,
  });
  return {
    relativePath,
    checksum: computeBytesChecksum(bytes),
  };
}

export function getNativeSectionsDirLabel(): string {
  return NATIVE_SECTIONS_DIR;
}
