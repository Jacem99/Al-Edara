/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Native Android SQLite adapter for Al-Edara built on @capacitor-community/sqlite@8.1.1.
 * Implements DatabaseAdapter from src/db/types.ts with:
 * - Strict single-level transaction mapping (passing transaction: false inside active transactions)
 * - query()-based PRAGMA activation & verification (foreign_keys, WAL, synchronous, busy_timeout)
 * - Non-destructive, staged one-time legacy data migration with Fail-Closed guards
 */

import {
  CapacitorSQLite,
  SQLiteConnection,
  type ISQLiteConnection,
  type ISQLiteDBConnection,
  type capSQLiteSet,
} from '@capacitor-community/sqlite';
import {
  cleanupLegacyMigrationStagingFiles,
  deleteNativeDataFile,
  inspectLegacyNativeDatabaseCandidates,
  isCapacitorNativeApp,
  prepareNativeSnapshotFileTarget,
  readNativeDataFileBytes,
  readNativeMigrationMarker,
  saveNativePreRestoreSafetyBackup,
  stageLegacyDatabaseForPluginCopy,
  writeNativeMigrationMarker,
  type LegacyDatabaseCandidate,
  type LegacyDbSourceId,
  type LegacyNativeDiscoveryResult,
  type NativeMigrationMarker,
} from '../services/nativeStorage';
import { applyStructuredMigrations, CURRENT_SCHEMA_VERSION } from './migrations';
import {
  VERIFIED_COUNT_TABLES_LIST,
  type RestoreLegacyHrPolicy,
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
  validateOpenDatabaseSchema,
  verifyBackupChecksum,
  type BackupChecksumStatus,
} from './backupSchemaValidator';
import type {
  AdapterWriteOptions,
  DatabaseAdapter,
  DbExecutor,
  SqlParam,
  SqlRunResult,
  SqlStatementBatchItem,
  TransactionRunner,
} from './types';

export const NATIVE_SQLITE_DB_NAME = 'al_edara_main';
const NATIVE_SQLITE_STAGE_DB_NAME = 'al_edara_migration_stage';
const NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME = 'al_edara_restore_verify';
const DEFAULT_BUSY_TIMEOUT_MS = 5000;

const LEGACY_IDB_NAME = 'al_edara_offline_db';
const LEGACY_IDB_VERSION = 1;
const LEGACY_IDB_STORE = 'sqlite_storage';
const LEGACY_IDB_KEY_MAIN = 'main_sqlite_binary';
const LEGACY_IDB_KEY_AUTOBACKUP = 'pre_restore_safety_backup';

const CORE_REQUIRED_TABLES = ['teachers_settings', 'students'] as const;
const VERIFIED_COUNT_TABLES = VERIFIED_COUNT_TABLES_LIST;

export interface LegacyIndexedDbDiscoveryResult {
  hasIndexedDbData: boolean;
  candidates: LegacyDatabaseCandidate[];
  malformedKeys: string[];
}

export interface NativeMigrationBridge {
  isNativePlatform(): boolean;
  inspectLegacyNative(): Promise<LegacyNativeDiscoveryResult>;
  inspectLegacyIndexedDb(): Promise<LegacyIndexedDbDiscoveryResult>;
  stageLegacyBytes(
    bytes: Uint8Array,
    fileName: string
  ): Promise<{ pluginFolderPath: string; fileName: string; checksum: string }>;
  cleanupStaging(): Promise<void>;
  readMarker(): Promise<NativeMigrationMarker | null>;
  writeMarker(marker: NativeMigrationMarker): Promise<void>;
  prepareSnapshotTarget?(fileName: string): Promise<{ relativePath: string; fsPath: string }>;
  readDataFileBytes?(relativePath: string): Promise<Uint8Array>;
  deleteDataFile?(relativePath: string): Promise<void>;
  savePreRestoreSafetyBackup?(bytes: Uint8Array): Promise<boolean>;
}

export interface NativeSqliteAdapterOptions {
  dbName?: string;
  busyTimeoutMs?: number;
  sqliteConnection?: ISQLiteConnection;
  migrationBridge?: NativeMigrationBridge;
}

export interface LegacyMigrationReport {
  status: 'already_exists' | 'fresh_install' | 'migrated';
  sourceId: LegacyDbSourceId | 'fresh_install' | 'existing_native_db';
  verifiedCounts: Record<string, number>;
}

export interface WalCheckpointResult {
  busy: number;
  log: number;
  checkpointed: number;
}

function isValidSqliteHeaderBytes(bytes: Uint8Array | null | undefined): bytes is Uint8Array {
  if (!bytes || bytes.length < 16) return false;
  return String.fromCharCode(...bytes.subarray(0, 15)) === 'SQLite format 3';
}

function computeFnvChecksum(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ b, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

export function normalizeNativeSqlParams(params?: SqlParam[]): any[] {
  if (!params || params.length === 0) {
    return [];
  }
  return params.map((param) => {
    if (param === undefined || param === null) {
      return null;
    }
    if (typeof param === 'boolean') {
      return param ? 1 : 0;
    }
    if (param instanceof Uint8Array) {
      // Matches UtilsSQLite.objectJSArrayToArrayList Buffer convention in @capacitor-community/sqlite@8.1.1
      return { type: 'Buffer', data: Array.from(param) };
    }
    return param;
  });
}

function normalizeScriptForPlugin(sql: string): string {
  return sql.replace(/\r\n/g, '\n').trim();
}

function extractFirstRowValue(rows: Record<string, any>[]): any {
  if (!rows || rows.length === 0 || !rows[0] || typeof rows[0] !== 'object') {
    return undefined;
  }
  const values = Object.values(rows[0]);
  return values.length > 0 ? values[0] : undefined;
}

function toSafeUint8Array(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return null;
}

export async function readLegacyIndexedDbCandidates(): Promise<LegacyIndexedDbDiscoveryResult> {
  if (typeof indexedDB === 'undefined') {
    return { hasIndexedDbData: false, candidates: [], malformedKeys: [] };
  }

  try {
    if (typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      const exists = dbs.some((d) => d.name === LEGACY_IDB_NAME);
      if (!exists) {
        return { hasIndexedDbData: false, candidates: [], malformedKeys: [] };
      }
    }
  } catch {
    // Fallback to guarded open below
  }

  let db: IDBDatabase | null = null;
  try {
    db = await new Promise<IDBDatabase | null>((resolve, reject) => {
      const req = indexedDB.open(LEGACY_IDB_NAME, LEGACY_IDB_VERSION);
      let abortedMissingStore = false;

      req.onupgradeneeded = (event) => {
        const upgradeDb = (event.target as IDBOpenDBRequest).result;
        if (!upgradeDb.objectStoreNames.contains(LEGACY_IDB_STORE)) {
          abortedMissingStore = true;
          req.transaction?.abort();
        }
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        if (abortedMissingStore) {
          resolve(null);
          return;
        }
        reject(req.error || new Error('تعذر فتح IndexedDB القديم أثناء الفحص.'));
      };
    });

    if (!db || !db.objectStoreNames.contains(LEGACY_IDB_STORE)) {
      return { hasIndexedDbData: false, candidates: [], malformedKeys: [] };
    }

    const readKey = (key: string): Promise<unknown> =>
      new Promise((resolve, reject) => {
        const tx = db!.transaction(LEGACY_IDB_STORE, 'readonly');
        const store = tx.objectStore(LEGACY_IDB_STORE);
        const getReq = store.get(key);
        getReq.onsuccess = () => resolve(getReq.result ?? null);
        getReq.onerror = () => reject(getReq.error || new Error(`فشل قراءة ${key} من IndexedDB.`));
      });

    const entries: Array<{ sourceId: LegacyDbSourceId; key: string }> = [
      { sourceId: 'indexeddb_main', key: LEGACY_IDB_KEY_MAIN },
      { sourceId: 'indexeddb_autobackup', key: LEGACY_IDB_KEY_AUTOBACKUP },
    ];

    let hasIndexedDbData = false;
    const candidates: LegacyDatabaseCandidate[] = [];
    const malformedKeys: string[] = [];

    for (const entry of entries) {
      const raw = await readKey(entry.key);
      if (raw === null || raw === undefined) continue;
      hasIndexedDbData = true;
      const bytes = toSafeUint8Array(raw);
      if (!isValidSqliteHeaderBytes(bytes)) {
        malformedKeys.push(entry.key);
        continue;
      }
      candidates.push({
        sourceId: entry.sourceId,
        label: `indexeddb://${LEGACY_IDB_NAME}/${LEGACY_IDB_STORE}/${entry.key}`,
        bytes,
        checksum: computeFnvChecksum(bytes),
      });
    }

    return { hasIndexedDbData, candidates, malformedKeys };
  } catch (err: any) {
    return {
      hasIndexedDbData: false,
      candidates: [],
      malformedKeys: [`indexeddb_error:${err?.message || 'unknown'}`],
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close error
    }
  }
}

const defaultMigrationBridge: NativeMigrationBridge = {
  isNativePlatform: isCapacitorNativeApp,
  inspectLegacyNative: inspectLegacyNativeDatabaseCandidates,
  inspectLegacyIndexedDb: readLegacyIndexedDbCandidates,
  stageLegacyBytes: stageLegacyDatabaseForPluginCopy,
  cleanupStaging: cleanupLegacyMigrationStagingFiles,
  readMarker: readNativeMigrationMarker,
  writeMarker: writeNativeMigrationMarker,
  prepareSnapshotTarget: prepareNativeSnapshotFileTarget,
  readDataFileBytes: readNativeDataFileBytes,
  deleteDataFile: deleteNativeDataFile,
  savePreRestoreSafetyBackup: saveNativePreRestoreSafetyBackup,
};

export class NativeSqliteAdapter implements DatabaseAdapter {
  readonly adapterName = 'capacitor-sqlite-native';
  readonly isNative = true;

  private readonly dbName: string;
  private readonly busyTimeoutMs: number;
  private readonly sqlite: ISQLiteConnection;
  private readonly bridge: NativeMigrationBridge;

  private db: ISQLiteDBConnection | null = null;
  private opened = false;
  private openInFlight: Promise<void> | null = null;
  private lastMigrationReport: LegacyMigrationReport | null = null;
  private activeWriteCount = 0;
  private idleWaiters: Array<() => void> = [];

  constructor(options: NativeSqliteAdapterOptions = {}) {
    this.dbName = options.dbName ?? NATIVE_SQLITE_DB_NAME;
    this.busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS;
    this.sqlite = options.sqliteConnection ?? new SQLiteConnection(CapacitorSQLite);
    this.bridge = options.migrationBridge ?? defaultMigrationBridge;
  }

  getDatabaseName(): string {
    return this.dbName;
  }

  getLastMigrationReport(): LegacyMigrationReport | null {
    return this.lastMigrationReport;
  }

  isOpen(): boolean {
    return this.opened && this.db !== null;
  }

  private requireDb(): ISQLiteDBConnection {
    if (!this.opened || !this.db) {
      throw new Error(`Native SQLite database "${this.dbName}" is not open.`);
    }
    return this.db;
  }

  private async openOrRetrieveNamedConnection(name: string): Promise<ISQLiteDBConnection> {
    const existing = await this.sqlite.isConnection(name, false);
    const conn = existing?.result
      ? await this.sqlite.retrieveConnection(name, false)
      : await this.sqlite.createConnection(name, false, 'no-encryption', 1, false);
    await conn.open();
    return conn;
  }

  private async safeCloseNamedConnection(
    name: string,
    conn: ISQLiteDBConnection | null
  ): Promise<void> {
    if (conn) {
      try {
        const isOpenRes = await conn.isDBOpen();
        if (isOpenRes?.result) {
          await conn.close();
        }
      } catch {
        // Ignore cleanup close error
      }
    }
    try {
      const hasConn = await this.sqlite.isConnection(name, false);
      if (hasConn?.result) {
        await this.sqlite.closeConnection(name, false);
      }
    } catch {
      // Ignore cleanup connection registry error
    }
  }

  private async safeDeleteNamedDatabase(name: string): Promise<void> {
    let tempConn: ISQLiteDBConnection | null = null;
    try {
      const hasConn = await this.sqlite.isConnection(name, false);
      if (hasConn?.result) {
        tempConn = await this.sqlite.retrieveConnection(name, false);
      } else {
        const existsRes = await this.sqlite.isDatabase(name);
        if (!existsRes?.result) return;
        tempConn = await this.sqlite.createConnection(name, false, 'no-encryption', 1, false);
      }
      await tempConn.delete();
    } catch {
      // Best-effort cleanup for staging or failed partial target only
    } finally {
      await this.safeCloseNamedConnection(name, tempConn);
    }
  }

  private async configureAndVerifyPragmas(conn: ISQLiteDBConnection): Promise<void> {
    // Use db.query() for all PRAGMAs (never execute()) so result rows never fail execSQL()
    await conn.query('PRAGMA foreign_keys = ON;', []);
    const fkRes = await conn.query('PRAGMA foreign_keys;', []);
    const fkVal = Number(extractFirstRowValue(fkRes?.values ?? []));
    if (fkVal !== 1) {
      throw new Error(`فشل تفعيل قيود المفاتيح الأجنبية (PRAGMA foreign_keys=${fkVal}).`);
    }

    const walRes = await conn.query('PRAGMA journal_mode = WAL;', []);
    let journalMode = String(extractFirstRowValue(walRes?.values ?? []) ?? '').toLowerCase();
    if (journalMode !== 'wal') {
      const checkWalRes = await conn.query('PRAGMA journal_mode;', []);
      journalMode = String(extractFirstRowValue(checkWalRes?.values ?? []) ?? '').toLowerCase();
    }
    if (journalMode !== 'wal') {
      throw new Error(`فشل تفعيل وضع WAL لقاعدة البيانات الأصلية (journal_mode="${journalMode}").`);
    }

    await conn.query('PRAGMA synchronous = NORMAL;', []);
    const syncRes = await conn.query('PRAGMA synchronous;', []);
    const syncVal = Number(extractFirstRowValue(syncRes?.values ?? []));
    if (!Number.isFinite(syncVal) || (syncVal !== 1 && syncVal !== 2)) {
      throw new Error(`تعذر التحقق من PRAGMA synchronous (القيمة: ${syncVal}).`);
    }

    const timeoutSql = `PRAGMA busy_timeout = ${Math.max(1000, Math.floor(this.busyTimeoutMs))};`;
    const timeoutRes = await conn.query(timeoutSql, []);
    let timeoutVal = Number(extractFirstRowValue(timeoutRes?.values ?? []));
    if (!Number.isFinite(timeoutVal) || timeoutVal < 1000) {
      const checkTimeout = await conn.query('PRAGMA busy_timeout;', []);
      timeoutVal = Number(extractFirstRowValue(checkTimeout?.values ?? []));
    }
    if (!Number.isFinite(timeoutVal) || timeoutVal < 1000) {
      throw new Error(`فشل تفعيل PRAGMA busy_timeout (القيمة: ${timeoutVal}).`);
    }
  }

  private async verifyIntegrityCheck(conn: ISQLiteDBConnection, contextLabel: string): Promise<void> {
    const res = await conn.query('PRAGMA integrity_check;', []);
    const value = extractFirstRowValue(res?.values ?? []);
    if (String(value ?? '').toLowerCase() !== 'ok') {
      throw new Error(
        `فشل فحص سلامة SQLite (${contextLabel}): النتيجة "${String(value ?? 'غير معروفة')}".`
      );
    }
  }

  private async verifySchemaAndReadCounts(
    conn: ISQLiteDBConnection,
    contextLabel: string
  ): Promise<Record<string, number>> {
    const tablesRes = await conn.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';",
      []
    );
    const tableNames = new Set<string>(
      (tablesRes?.values ?? [])
        .map((row: Record<string, any>) => String(row?.name ?? '').trim())
        .filter(Boolean)
    );

    for (const requiredTable of CORE_REQUIRED_TABLES) {
      if (!tableNames.has(requiredTable)) {
        throw new Error(
          `قاعدة البيانات (${contextLabel}) تفتقد الجدول الأساسي "${requiredTable}"؛ تم رفض الترحيل لحماية البيانات.`
        );
      }
    }

    const counts: Record<string, number> = {};
    for (const tbl of VERIFIED_COUNT_TABLES) {
      if (!tableNames.has(tbl)) continue;
      const countRes = await conn.query(`SELECT COUNT(*) AS cnt FROM "${tbl}";`, []);
      const countVal = Number(extractFirstRowValue(countRes?.values ?? []));
      if (!Number.isFinite(countVal) || countVal < 0) {
        throw new Error(`تعذر قراءة عدد السجلات في الجدول "${tbl}" (${contextLabel}).`);
      }
      counts[tbl] = countVal;
    }
    return counts;
  }

  private async validateCandidateInStaging(candidate: LegacyDatabaseCandidate): Promise<{
    expectedCounts: Record<string, number>;
  }> {
    let stageConn: ISQLiteDBConnection | null = null;
    try {
      await this.safeDeleteNamedDatabase(NATIVE_SQLITE_STAGE_DB_NAME);
      const staged = await this.bridge.stageLegacyBytes(
        candidate.bytes,
        `${NATIVE_SQLITE_STAGE_DB_NAME}.db`
      );
      await this.sqlite.addSQLiteSuffix(staged.pluginFolderPath, [staged.fileName]);

      stageConn = await this.openOrRetrieveNamedConnection(NATIVE_SQLITE_STAGE_DB_NAME);
      await this.verifyIntegrityCheck(stageConn, candidate.label);
      const expectedCounts = await this.verifySchemaAndReadCounts(stageConn, candidate.label);
      return { expectedCounts };
    } finally {
      await this.safeCloseNamedConnection(NATIVE_SQLITE_STAGE_DB_NAME, stageConn);
      await this.safeDeleteNamedDatabase(NATIVE_SQLITE_STAGE_DB_NAME);
      await this.bridge.cleanupStaging();
    }
  }

  private async verifyTargetCountsMatch(
    expectedCounts: Record<string, number>,
    actualCounts: Record<string, number>,
    sourceLabel: string
  ): Promise<void> {
    for (const [tableName, expectedCount] of Object.entries(expectedCounts)) {
      const actualCount = actualCounts[tableName];
      if (actualCount !== expectedCount) {
        throw new Error(
          `عدم تطابق عدد السجلات بعد الترحيل من ${sourceLabel} في الجدول "${tableName}": المتوقع ${expectedCount} والفعلي ${actualCount ?? 'مفقود'}.`
        );
      }
    }
  }

  private async ensureLegacyDataMigratedIfNeeded(): Promise<LegacyMigrationReport> {
    const existingTargetRes = await this.sqlite.isDatabase(this.dbName);
    if (existingTargetRes?.result) {
      return {
        status: 'already_exists',
        sourceId: 'existing_native_db',
        verifiedCounts: {},
      };
    }

    const [nativeDiscovery, idbDiscovery, existingMarker] = await Promise.all([
      this.bridge.inspectLegacyNative(),
      this.bridge.inspectLegacyIndexedDb(),
      this.bridge.readMarker().catch(() => null),
    ]);

    const allCandidates: LegacyDatabaseCandidate[] = [
      ...nativeDiscovery.candidates,
      ...idbDiscovery.candidates,
    ];
    const hasDetectedLegacyArtifacts =
      nativeDiscovery.hasAnyFiles ||
      nativeDiscovery.malformedPaths.length > 0 ||
      idbDiscovery.hasIndexedDbData ||
      idbDiscovery.malformedKeys.length > 0;

    if (!hasDetectedLegacyArtifacts && allCandidates.length === 0) {
      if (existingMarker && existingMarker.sourceId !== 'fresh_install') {
        throw new Error(
          `قاعدة البيانات الأصلية "${this.dbName}" غير موجودة رغم وجود سجل ترحيل سابق من "${existingMarker.sourceId}". تم إيقاف التشغيل منعًا لإنشاء قاعدة فارغة فوق بيانات سابقة مفقودة.`
        );
      }
      return {
        status: 'fresh_install',
        sourceId: 'fresh_install',
        verifiedCounts: {},
      };
    }

    if (allCandidates.length === 0) {
      const details = [...nativeDiscovery.malformedPaths, ...idbDiscovery.malformedKeys].join(', ');
      throw new Error(
        `تم العثور على ملفات/بيانات سابقة لكنها غير صالحة أو تالفة (${details || 'مصدر غير مقروء'}). تم إيقاف الترحيل ولن يتم إنشاء قاعدة فارغة.`
      );
    }

    const validationFailures: string[] = [];
    for (const candidate of allCandidates) {
      try {
        const { expectedCounts } = await this.validateCandidateInStaging(candidate);

        // Re-check right before copy to guarantee we never overwrite an existing healthy DB
        const targetAppeared = await this.sqlite.isDatabase(this.dbName);
        if (targetAppeared?.result) {
          return {
            status: 'already_exists',
            sourceId: 'existing_native_db',
            verifiedCounts: {},
          };
        }

        const targetFileName = `${this.dbName}.db`;
        const stagedTarget = await this.bridge.stageLegacyBytes(candidate.bytes, targetFileName);
        await this.sqlite.addSQLiteSuffix(stagedTarget.pluginFolderPath, [stagedTarget.fileName]);

        let verifyConn: ISQLiteDBConnection | null = null;
        try {
          verifyConn = await this.openOrRetrieveNamedConnection(this.dbName);
          await this.verifyIntegrityCheck(verifyConn, `القاعدة المنقولة (${candidate.label})`);
          const actualCounts = await this.verifySchemaAndReadCounts(
            verifyConn,
            `القاعدة المنقولة (${candidate.label})`
          );
          await this.verifyTargetCountsMatch(expectedCounts, actualCounts, candidate.label);

          await this.safeCloseNamedConnection(this.dbName, verifyConn);
          verifyConn = null;

          try {
            await this.bridge.writeMarker({
              version: 1,
              completedAtIso: new Date().toISOString(),
              sourceId: candidate.sourceId,
              sourceChecksum: candidate.checksum,
              targetDatabase: `${this.dbName}SQLite.db`,
              verifiedCounts: actualCounts,
            });
          } catch (markerErr) {
            console.warn('Could not write native migration marker file:', markerErr);
          }

          return {
            status: 'migrated',
            sourceId: candidate.sourceId,
            verifiedCounts: actualCounts,
          };
        } catch (postCopyErr: any) {
          await this.safeCloseNamedConnection(this.dbName, verifyConn);
          verifyConn = null;
          await this.safeDeleteNamedDatabase(this.dbName);
          throw postCopyErr;
        } finally {
          await this.bridge.cleanupStaging();
        }
      } catch (err: any) {
        validationFailures.push(`${candidate.label}: ${err?.message || 'فشل غير معروف'}`);
      }
    }

    throw new Error(
      `فشل ترحيل بيانات المستخدم السابقة بأمان من جميع المصادر المتاحة، وتم إيقاف التشغيل منعًا لفقدان أو تصفير البيانات:\n- ${validationFailures.join('\n- ')}`
    );
  }

  async open(): Promise<void> {
    if (this.opened && this.db) {
      return;
    }
    if (this.openInFlight) {
      return this.openInFlight;
    }

    this.openInFlight = (async () => {
      if (!this.bridge.isNativePlatform()) {
        throw new Error('NativeSqliteAdapter مخصص لبيئة Capacitor Android الأصلية فقط.');
      }

      let conn: ISQLiteDBConnection | null = null;
      try {
        // Recover any interrupted restore swap BEFORE touching or opening the live database.
        // Fail closed on ANY recovery failure or thrown error — NEVER use fragile text matching.
        const {
          recoverInterruptedNativeRestore,
          cleanupNativeOrphanStagingFiles,
        } = await import('../services/backupSchedulerService');
        const recovery = await recoverInterruptedNativeRestore();
        if (recovery.recoveryNeeded && !recovery.recovered) {
          this.opened = false;
          this.db = null;
          const recoveryErr = new Error(
            recovery.error ||
              'فشل التحقق من حالة استعادة سابقة أو استرداد قاعدة البيانات؛ تم إيقاف الفتح حمايةً للبيانات.'
          ) as Error & { code?: string };
          recoveryErr.code = recovery.errorCode || recovery.actionTaken || 'RECOVERY_FAILED';
          throw recoveryErr;
        }
        // Best-effort cleanup of orphan staging artifacts ONLY after recovery succeeded cleanly.
        await cleanupNativeOrphanStagingFiles();
        const migrationReport = await this.ensureLegacyDataMigratedIfNeeded();
        conn = await this.openOrRetrieveNamedConnection(this.dbName);
        await this.configureAndVerifyPragmas(conn);
        await this.verifyIntegrityCheck(conn, this.dbName);

        let verifiedCounts = migrationReport.verifiedCounts;
        if (migrationReport.status === 'already_exists') {
          const existingTablesRes = await conn.query(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';",
            []
          );
          const existingTableCount = (existingTablesRes?.values ?? []).length;

          if (existingTableCount === 0) {
            const [nativeLegacy, idbLegacy, marker] = await Promise.all([
              this.bridge.inspectLegacyNative(),
              this.bridge.inspectLegacyIndexedDb(),
              this.bridge.readMarker().catch(() => null),
            ]);
            const hasLegacyArtifacts =
              nativeLegacy.hasAnyFiles ||
              nativeLegacy.malformedPaths.length > 0 ||
              idbLegacy.hasIndexedDbData ||
              idbLegacy.malformedKeys.length > 0;
            if (hasLegacyArtifacts || (marker && marker.sourceId !== 'fresh_install')) {
              throw new Error(
                `تم رصد قاعدة بيانات أصلية فارغة الجداول "${this.dbName}" مع وجود بيانات سابقة لم تُرحّل. تم إيقاف الفتح لحماية البيانات ومنع الكتابة فوقها.`
              );
            }
          } else {
            verifiedCounts = await this.verifySchemaAndReadCounts(conn, this.dbName);
          }
        }

        this.db = conn;
        this.opened = true;
        this.lastMigrationReport = {
          ...migrationReport,
          verifiedCounts,
        };
      } catch (err) {
        this.db = null;
        this.opened = false;
        await this.safeCloseNamedConnection(this.dbName, conn);
        throw err;
      } finally {
        this.openInFlight = null;
      }
    })();

    return this.openInFlight;
  }

  async close(): Promise<void> {
    if (!this.db && !this.opened) {
      return;
    }

    if (await this.isInTransaction()) {
      throw new Error(
        `لا يمكن إغلاق قاعدة البيانات "${this.dbName}" أثناء وجود معاملة نشطة لم تُحفظ أو تُتراجع بعد.`
      );
    }

    const currentDb = this.db;
    let closeError: unknown = null;

    try {
      if (currentDb) {
        const openRes = await currentDb.isDBOpen();
        if (openRes?.result) {
          await currentDb.close();
        }
      }
    } catch (err) {
      closeError = err;
    }

    try {
      const hasConn = await this.sqlite.isConnection(this.dbName, false);
      if (hasConn?.result) {
        await this.sqlite.closeConnection(this.dbName, false);
      }
    } catch (err) {
      if (!closeError) closeError = err;
    }

    this.db = null;
    this.opened = false;

    if (closeError) {
      throw closeError;
    }
  }

  private async trackWrite<T>(fn: () => Promise<T>): Promise<T> {
    this.activeWriteCount += 1;
    try {
      return await fn();
    } finally {
      this.activeWriteCount = Math.max(0, this.activeWriteCount - 1);
      if (this.activeWriteCount === 0 && this.idleWaiters.length > 0) {
        const waiters = this.idleWaiters.splice(0, this.idleWaiters.length);
        for (const resolve of waiters) {
          resolve();
        }
      }
    }
  }

  async waitForIdleWrites(timeoutMs: number = 8000): Promise<void> {
    if (this.activeWriteCount === 0) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.idleWaiters.indexOf(onIdle);
        if (idx >= 0) this.idleWaiters.splice(idx, 1);
        reject(new Error('انتهت مهلة انتظار اكتمال عمليات الكتابة النشطة على SQLite الأصلية.'));
      }, timeoutMs);
      const onIdle = () => {
        clearTimeout(timer);
        resolve();
      };
      this.idleWaiters.push(onIdle);
    });
  }

  async checkpointWal(
    mode: 'PASSIVE' | 'FULL' | 'RESTART' | 'TRUNCATE' = 'TRUNCATE'
  ): Promise<WalCheckpointResult> {
    const db = this.requireDb();
    await this.waitForIdleWrites();
    if (await this.isInTransaction()) {
      throw new Error('لا يمكن تنفيذ WAL checkpoint أثناء وجود معاملة نشطة لم تُغلق بعد.');
    }
    const res = await db.query(`PRAGMA wal_checkpoint(${mode});`, []);
    const row = Array.isArray(res?.values) && res.values.length > 0 ? res.values[0] : {};
    const vals = Object.values(row || {});
    return {
      busy: Number((row as any)?.busy ?? vals[0] ?? 0) || 0,
      log: Number((row as any)?.log ?? vals[1] ?? 0) || 0,
      checkpointed: Number((row as any)?.checkpointed ?? vals[2] ?? 0) || 0,
    };
  }

  async getNativeDatabaseByteSize(): Promise<number> {
    const db = this.requireDb();
    const [countRes, sizeRes] = await Promise.all([
      db.query('PRAGMA page_count;', []),
      db.query('PRAGMA page_size;', []),
    ]);
    const pageCount = Number(extractFirstRowValue(countRes?.values ?? []) ?? 0);
    const pageSize = Number(extractFirstRowValue(sizeRes?.values ?? []) ?? 4096);
    if (Number.isFinite(pageCount) && Number.isFinite(pageSize) && pageCount > 0 && pageSize > 0) {
      return pageCount * pageSize;
    }
    return 0;
  }

  private async checkpointConnectionStrict(
    conn: ISQLiteDBConnection,
    contextLabel: string,
    maxAttempts: number = 3
  ): Promise<WalCheckpointResult> {
    let lastResult: WalCheckpointResult = { busy: 1, log: 0, checkpointed: 0 };
    for (let attempt = 1; attempt <= Math.max(1, maxAttempts); attempt++) {
      const res = await conn.query('PRAGMA wal_checkpoint(TRUNCATE);', []);
      const row = Array.isArray(res?.values) && res.values.length > 0 ? res.values[0] : {};
      const vals = Object.values(row || {});
      lastResult = {
        busy: Number((row as any)?.busy ?? vals[0] ?? 0) || 0,
        log: Number((row as any)?.log ?? vals[1] ?? 0) || 0,
        checkpointed: Number((row as any)?.checkpointed ?? vals[2] ?? 0) || 0,
      };
      if (lastResult.busy === 0) {
        return lastResult;
      }
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
      }
    }
    throw new Error(
      `تعذر تفريغ معاملات WAL بالكامل قبل ${contextLabel} (busy=${lastResult.busy})؛ تم إيقاف العملية لحماية البيانات المؤكدة.`
    );
  }

  private async exportSnapshotFromConnection(
    conn: ISQLiteDBConnection,
    snapshotFileName: string
  ): Promise<Uint8Array> {
    await this.checkpointConnectionStrict(conn, 'تصدير نسخة الأمان/اللقطة', 3);
    if (!this.bridge.prepareSnapshotTarget || !this.bridge.readDataFileBytes) {
      throw new Error('تجهيز لقطة قاعدة البيانات الأصلية غير متاح في بيئة التشغيل الحالية.');
    }
    const target = await this.bridge.prepareSnapshotTarget(snapshotFileName);
    try {
      const escapedFsPath = target.fsPath.replace(/'/g, "''");
      await conn.query(`VACUUM INTO '${escapedFsPath}';`, []);
      const bytes = await this.bridge.readDataFileBytes(target.relativePath);
      if (!isValidSqliteHeaderBytes(bytes)) {
        throw new Error('اللقطة المُصدّرة من قاعدة البيانات الأصلية لا تحمل ترويسة SQLite صالحة.');
      }
      return bytes;
    } finally {
      await this.bridge.deleteDataFile?.(target.relativePath).catch(() => {});
    }
  }

  async exportNativeSqliteSnapshot(): Promise<Uint8Array> {
    const db = this.requireDb();
    await this.waitForIdleWrites();
    if (await this.isInTransaction()) {
      throw new Error('لا يمكن تصدير لقطة من SQLite الأصلية أثناء وجود معاملة نشطة.');
    }
    return this.exportSnapshotFromConnection(db, `_export_snapshot_${Date.now()}.db`);
  }

  private buildConnectionRunner(conn: ISQLiteDBConnection): {
    directExecutor: DbExecutor;
    runInTx: <T>(fn: (tx: TransactionRunner) => Promise<T>) => Promise<T>;
  } {
    const runSingle = async (
      sql: string,
      params: SqlParam[],
      inTx: boolean
    ): Promise<SqlRunResult> => {
      const res = await conn.run(sql, normalizeNativeSqlParams(params), !inTx, 'no');
      return {
        lastInsertRowId: Number(res?.changes?.lastId ?? 0) || 0,
        changes: Number(res?.changes?.changes ?? 0) || 0,
      };
    };

    const runBatch = async (
      statements: SqlStatementBatchItem[],
      inTx: boolean
    ): Promise<SqlRunResult> => {
      if (statements.length === 0) return { lastInsertRowId: 0, changes: 0 };
      const set: capSQLiteSet[] = statements.map((item) => ({
        statement: item.sql,
        values: normalizeNativeSqlParams(item.params),
      }));
      const res = await conn.executeSet(set, !inTx, 'no');
      return {
        lastInsertRowId: Number(res?.changes?.lastId ?? 0) || 0,
        changes: Number(res?.changes?.changes ?? 0) || 0,
      };
    };

    const directExecutor: DbExecutor = {
      query: async <T = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
        const res = await conn.query(sql, normalizeNativeSqlParams(params));
        return Array.isArray(res?.values) ? (res.values as T[]) : [];
      },
      queryOne: async <T = Record<string, any>>(sql: string, params: SqlParam[] = []) => {
        const res = await conn.query(sql, normalizeNativeSqlParams(params));
        const rows = Array.isArray(res?.values) ? (res.values as T[]) : [];
        return rows.length > 0 ? rows[0] : null;
      },
      run: (sql: string, params: SqlParam[] = []) => runSingle(sql, params, false),
      executeBatch: (statements: SqlStatementBatchItem[]) => runBatch(statements, false),
      executeScript: async (sql: string) => {
        const norm = normalizeScriptForPlugin(sql);
        if (norm) await conn.execute(norm, true);
      },
    };

    const runInTx = async <T>(fn: (tx: TransactionRunner) => Promise<T>): Promise<T> => {
      await conn.beginTransaction();
      const tx: TransactionRunner = {
        isTransaction: true,
        query: directExecutor.query,
        queryOne: directExecutor.queryOne,
        run: (sql: string, params: SqlParam[] = []) => runSingle(sql, params, true),
        executeBatch: (statements: SqlStatementBatchItem[]) => runBatch(statements, true),
        executeScript: async (sql: string) => {
          const norm = normalizeScriptForPlugin(sql);
          if (norm) await conn.execute(norm, false);
        },
      };
      try {
        const result = await fn(tx);
        await conn.commitTransaction();
        return result;
      } catch (err) {
        try {
          const active = await conn.isTransactionActive();
          if (active?.result) await conn.rollbackTransaction();
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    };

    return { directExecutor, runInTx };
  }

  async captureActiveHrSnapshot(): Promise<HrTablesSnapshot> {
    const db = this.requireDb();
    const { directExecutor } = this.buildConnectionRunner(db);
    return captureHrTablesSnapshot(directExecutor);
  }

  /**
   * Read-only verification of an exported/candidate SQLite backup file inside an
   * isolated staging database (checks header, integrity_check, foreign_key_check,
   * schema_migrations version, and all table counts) without touching the active DB.
   */
  async verifyBackupBytesInStaging(
    candidateBytes: Uint8Array,
    requiredTables: readonly string[],
    expectedChecksum?: string | null
  ): Promise<{
    schemaVersion: number;
    tableCounts: Record<string, number>;
    totalRecords: number;
    verifiedTablesCount: number;
    isLegacyPreV3: boolean;
    checksum: string;
    checksumStatus: BackupChecksumStatus;
    warnings: string[];
  }> {
    if (!isValidSqliteHeaderBytes(candidateBytes)) {
      throw new Error('الملف المحدد ليس ملف قاعدة بيانات SQLite صالح (ترويسة غير صحيحة).');
    }
    const checksumRes = verifyBackupChecksum(candidateBytes, expectedChecksum);

    let verifyConn: ISQLiteDBConnection | null = null;
    try {
      await this.safeDeleteNamedDatabase(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
      const staged = await this.bridge.stageLegacyBytes(
        candidateBytes,
        `${NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME}.db`
      );
      await this.sqlite.addSQLiteSuffix(staged.pluginFolderPath, [staged.fileName]);

      verifyConn = await this.openOrRetrieveNamedConnection(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
      await this.verifyIntegrityCheck(verifyConn, 'فحص ملف النسخة الاحتياطية');

      const { directExecutor } = this.buildConnectionRunner(verifyConn);
      const schemaReport = await validateOpenDatabaseSchema(
        directExecutor,
        'فحص ملف النسخة الاحتياطية'
      );

      await verifyConn.query('PRAGMA foreign_keys = ON;', []);
      await assertForeignKeyIntegrity(directExecutor, 'فحص ملف النسخة الاحتياطية');

      const tableCounts: Record<string, number> = {};
      let totalRecords = 0;
      let verifiedTablesCount = 0;
      for (const tbl of requiredTables) {
        if (!schemaReport.tableSet.has(tbl)) {
          tableCounts[tbl] = 0;
          continue;
        }
        verifiedTablesCount += 1;
        const cr = await directExecutor.queryOne<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM "${tbl}"`
        );
        const cnt = Number(cr?.cnt ?? 0) || 0;
        tableCounts[tbl] = cnt;
        totalRecords += cnt;
      }

      const warnings = [...schemaReport.warnings];
      if (checksumRes.warning) warnings.push(checksumRes.warning);

      return {
        schemaVersion: schemaReport.schemaVersion,
        tableCounts,
        totalRecords,
        verifiedTablesCount,
        isLegacyPreV3: schemaReport.isLegacyPreV3,
        checksum: checksumRes.checksum,
        checksumStatus: checksumRes.checksumStatus,
        warnings,
      };
    } finally {
      await this.safeCloseNamedConnection(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME, verifyConn);
      await this.safeDeleteNamedDatabase(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
      await this.bridge.cleanupStaging();
    }
  }

  private async validateAndPrepareRestoreBytesInStaging(
    candidateBytes: Uint8Array,
    contextLabel: string,
    options?: {
      preservedHrSnapshot?: HrTablesSnapshot;
      legacyHrPolicy?: RestoreLegacyHrPolicy;
      expectedChecksum?: string | null;
    }
  ): Promise<{
    validatedBytes: Uint8Array;
    expectedCounts: Record<string, number>;
    isLegacyPreV3Backup: boolean;
    preservedHrTables: boolean;
    preservedHrRecordCount: number;
    checksum: string;
    checksumStatus: BackupChecksumStatus;
  }> {
    if (!isValidSqliteHeaderBytes(candidateBytes)) {
      throw new Error('الملف المحدد للاستعادة ليس ملف قاعدة بيانات SQLite صالح.');
    }
    const checksumRes = verifyBackupChecksum(candidateBytes, options?.expectedChecksum);

    let verifyConn: ISQLiteDBConnection | null = null;
    try {
      await this.safeDeleteNamedDatabase(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
      const staged = await this.bridge.stageLegacyBytes(
        candidateBytes,
        `${NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME}.db`
      );
      await this.sqlite.addSQLiteSuffix(staged.pluginFolderPath, [staged.fileName]);

      verifyConn = await this.openOrRetrieveNamedConnection(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
      await this.verifyIntegrityCheck(verifyConn, contextLabel);

      const { directExecutor, runInTx } = this.buildConnectionRunner(verifyConn);
      const preSchemaReport = await validateOpenDatabaseSchema(directExecutor, contextLabel);
      const isLegacyPreV3Backup = preSchemaReport.isLegacyPreV3;

      await applyStructuredMigrations(runInTx, directExecutor);

      let preservedHrTables = false;
      let preservedHrRecordCount = 0;
      const legacyHrPolicy = options?.legacyHrPolicy ?? 'preserve_existing';
      if (
        isLegacyPreV3Backup &&
        legacyHrPolicy === 'preserve_existing' &&
        options?.preservedHrSnapshot &&
        hasAnyRowsInSnapshot(options.preservedHrSnapshot)
      ) {
        const mergeRes = await runInTx((tx) =>
          mergePreservedHrSnapshotInTx(tx, options.preservedHrSnapshot!)
        );
        preservedHrTables = mergeRes.mergedCount > 0;
        preservedHrRecordCount = mergeRes.mergedCount;
      }

      await verifyConn.query('PRAGMA foreign_keys = ON;', []);
      await this.verifyIntegrityCheck(verifyConn, `${contextLabel} (post-migration)`);
      await validateOpenDatabaseSchema(directExecutor, `${contextLabel} (post-migration)`);
      await assertForeignKeyIntegrity(directExecutor, `${contextLabel} (post-migration)`);
      const expectedCounts = await this.verifySchemaAndReadCounts(
        verifyConn,
        `${contextLabel} (post-migration)`
      );
      const validatedBytes = await this.exportSnapshotFromConnection(
        verifyConn,
        `_restore_verified_${Date.now()}.db`
      );
      return {
        validatedBytes,
        expectedCounts,
        isLegacyPreV3Backup,
        preservedHrTables,
        preservedHrRecordCount,
        checksum: checksumRes.checksum,
        checksumStatus: checksumRes.checksumStatus,
      };
    } finally {
      await this.safeCloseNamedConnection(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME, verifyConn);
      await this.safeDeleteNamedDatabase(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
      await this.bridge.cleanupStaging();
    }
  }

  /**
   * Executes a zero-Base64 atomic native restore directly from a verified file staged
   * on disk by `BackupSchedulerPlugin.stageAndInspectSafBackup`.
   * Keeps `.prev_guard` + WAL/SHM + `restore_journal.json` until `finalizeCommittedRestore`
   * runs AFTER preferences and schedule settings are reapplied successfully.
   */
  async restoreFromNativeStagedFile(
    stagedRelativePath: string,
    options?: {
      contextLabel?: string;
      expectedChecksum?: string | null;
      preservedHrSnapshot?: HrTablesSnapshot;
      legacyHrPolicy?: RestoreLegacyHrPolicy;
      reapplyLocalPrefs?: () => Promise<void>;
    }
  ): Promise<{
    studentCount: number;
    verifiedCounts: Record<string, number>;
    isLegacyPreV3Backup: boolean;
    preservedHrTables: boolean;
    preservedHrRecordCount: number;
    checksum?: string;
    checksumStatus?: BackupChecksumStatus;
  }> {
    await this.waitForIdleWrites();
    if (await this.isInTransaction()) {
      throw new Error('لا يمكن استبدال قاعدة البيانات أثناء وجود معاملة نشطة.');
    }

    const {
      acquireNativeRestoreLock,
      releaseNativeRestoreLock,
      executeNativeAtomicRestoreSwap,
      commitNativeAtomicRestore,
      rollbackNativeAtomicRestore,
    } = await import('../services/backupSchedulerService');

    const lockRes = await acquireNativeRestoreLock();
    if (!lockRes.acquired || !lockRes.ownerToken) {
      throw new Error(
        lockRes.error || 'توجد عملية نسخ احتياطي أخرى قيد التنفيذ حالياً؛ يرجى الانتظار والمحاولة مجدداً.'
      );
    }
    const ownerToken = lockRes.ownerToken;
    const contextLabel = options?.contextLabel || 'ملف SAF الاحتياطي';
    let swapped = false;
    let lockFinalized = false;

    try {
      // Strictly flush WAL (require busy === 0) & close live connection before native swap
      if (this.opened && this.db) {
        await this.checkpointConnectionStrict(this.db, 'الاستبدال الذري من مجلد SAF', 3);
        await this.safeCloseNamedConnection(this.dbName, this.db);
        this.db = null;
        this.opened = false;
      }

      const swapRes = await executeNativeAtomicRestoreSwap({
        stagedRelativePath,
        expectedChecksum: options?.expectedChecksum ?? null,
        ownerToken,
      });
      if (!swapRes.success) {
        if (swapRes.recoveryFailed) {
          throw new Error(
            `${swapRes.error || 'فشل الاستبدال الذري.'} — تعذر الاسترداد التلقائي: ${swapRes.recoveryError || 'يرجى إعادة تشغيل التطبيق بعد فحص نسخة الأمان.'}`
          );
        }
        throw new Error(swapRes.error || 'فشل الاستبدال الذري لقاعدة البيانات.');
      }
      swapped = true;

      // Reopen via @capacitor-community/sqlite, configure PRAGMAs, run migrations & full verification
      const nextConn = await this.openOrRetrieveNamedConnection(this.dbName);
      this.db = nextConn;
      this.opened = true;
      await this.configureAndVerifyPragmas(nextConn);
      await this.verifyIntegrityCheck(nextConn, `${this.dbName} (${contextLabel})`);

      const { directExecutor, runInTx } = this.buildConnectionRunner(nextConn);
      await validateOpenDatabaseSchema(directExecutor, `${this.dbName} (${contextLabel})`);
      await applyStructuredMigrations(runInTx, directExecutor);

      const isLegacyPreV3Backup = Boolean(swapRes.isLegacyPreV3);
      let preservedHrTables = false;
      let preservedHrRecordCount = 0;
      const legacyHrPolicy = options?.legacyHrPolicy ?? 'preserve_existing';
      if (
        isLegacyPreV3Backup &&
        legacyHrPolicy === 'preserve_existing' &&
        options?.preservedHrSnapshot &&
        hasAnyRowsInSnapshot(options.preservedHrSnapshot)
      ) {
        const mergeRes = await runInTx((tx) =>
          mergePreservedHrSnapshotInTx(tx, options.preservedHrSnapshot!)
        );
        preservedHrTables = mergeRes.mergedCount > 0;
        preservedHrRecordCount = mergeRes.mergedCount;
      }

      // Re-apply preserved local storage & schedule preferences (throws on error -> triggers rollback!)
      if (options?.reapplyLocalPrefs) {
        await options.reapplyLocalPrefs();
      }

      await this.verifyIntegrityCheck(nextConn, `${this.dbName} (${contextLabel} final)`);
      await validateOpenDatabaseSchema(directExecutor, `${this.dbName} (${contextLabel} final)`);
      await assertForeignKeyIntegrity(directExecutor, `${this.dbName} (${contextLabel} final)`);
      const actualCounts = await this.verifySchemaAndReadCounts(nextConn, this.dbName);
      await this.checkpointConnectionStrict(nextConn, 'تثبيت الاستعادة', 3);

      const commitRes = await commitNativeAtomicRestore(ownerToken);
      if (!commitRes.committed) {
        throw new Error(commitRes.error || 'فشل تثبيت الاستعادة بعد التحقق النهائي.');
      }
      lockFinalized = true;

      this.lastMigrationReport = {
        status: 'already_exists',
        sourceId: 'existing_native_db',
        verifiedCounts: actualCounts,
      };
      try {
        await this.bridge.writeMarker({
          version: 1,
          completedAtIso: new Date().toISOString(),
          sourceId: 'existing_native_db',
          sourceChecksum: swapRes.checksum ?? null,
          targetDatabase: `${this.dbName}SQLite.db`,
          verifiedCounts: actualCounts,
        });
      } catch (markerErr) {
        console.warn('Could not update native migration marker after SAF restore:', markerErr);
      }

      return {
        studentCount: actualCounts.students ?? 0,
        verifiedCounts: actualCounts,
        isLegacyPreV3Backup,
        preservedHrTables,
        preservedHrRecordCount,
        checksum: swapRes.checksum,
        checksumStatus: swapRes.checksumStatus ?? (options?.expectedChecksum ? 'verified' : 'unavailable'),
      };
    } catch (restoreErr: any) {
      // Close any partially reopened connection before rolling back via native prev_guard
      if (this.db || this.opened) {
        await this.safeCloseNamedConnection(this.dbName, this.db);
        this.db = null;
        this.opened = false;
      }

      let rollbackOk = !swapped;
      let rollbackErrDetail = '';
      if (swapped) {
        try {
          const rbRes = await rollbackNativeAtomicRestore(ownerToken);
          lockFinalized = true; // Native rollback releases the lock only when ownerToken matches
          rollbackOk = Boolean(rbRes?.rolledBack);
          if (!rollbackOk) {
            rollbackErrDetail = rbRes?.error || 'لم يتم تأكيد التراجع إلى النسخة السابقة (.prev_guard).';
          }
        } catch (rbErr: any) {
          rollbackOk = false;
          rollbackErrDetail = rbErr?.message || 'حدث استثناء أثناء التراجع إلى النسخة السابقة.';
        }
      }

      if (!lockFinalized) {
        const relRes = await releaseNativeRestoreLock(ownerToken);
        if (!relRes.released) {
          console.error('Could not release native restore lock:', relRes.error);
        }
      }

      if (!rollbackOk) {
        // DO NOT reopen the live DB if rollback failed — keep adapter closed & journal intact!
        this.db = null;
        this.opened = false;
        throw new Error(
          `فشلت الاستعادة كما فشل التراجع التلقائي إلى النسخة السابقة: ${rollbackErrDetail || 'خطأ غير معروف'}. تم إبقاء قاعدة البيانات مغلقة مع الاحتفاظ بسجل الاستعادة وملفات الحماية. (${restoreErr?.message || ''})`
        );
      }

      // Only attempt reopening live DB after rollback succeeded (or swap never happened)
      try {
        const recoveredConn = await this.openOrRetrieveNamedConnection(this.dbName);
        await this.configureAndVerifyPragmas(recoveredConn);
        this.db = recoveredConn;
        this.opened = true;
      } catch (reopenErr: any) {
        this.db = null;
        this.opened = false;
        console.error('CRITICAL: Failed reopening previous DB after failed SAF restore:', reopenErr);
        throw new Error(
          `فشلت الاستعادة وتعذر إعادة فتح قاعدة البيانات السابقة: ${reopenErr?.message || 'خطأ غير معروف'} (${restoreErr?.message || ''})`
        );
      }
      throw restoreErr;
    }
  }

  /**
   * Direct zero-JS-RAM rollback from persistent native safety file (`al_edara_pre_restore.bak.db`).
   */
  async restoreFromNativeSafetyFileDirect(): Promise<{
    studentCount: number;
    verifiedCounts: Record<string, number>;
    checksum?: string;
  }> {
    await this.waitForIdleWrites();
    if (await this.isInTransaction()) {
      throw new Error('لا يمكن استعادة نسخة الأمان أثناء وجود معاملة نشطة.');
    }

    const {
      acquireNativeRestoreLock,
      releaseNativeRestoreLock,
      restoreFromNativePreRestoreSafetyFile,
      commitNativeAtomicRestore,
      rollbackNativeAtomicRestore,
    } = await import('../services/backupSchedulerService');

    const lockRes = await acquireNativeRestoreLock();
    if (!lockRes.acquired || !lockRes.ownerToken) {
      throw new Error(
        lockRes.error || 'توجد عملية نسخ احتياطي أخرى قيد التنفيذ حالياً؛ يرجى الانتظار.'
      );
    }
    const ownerToken = lockRes.ownerToken;
    let swapped = false;
    let lockFinalized = false;

    try {
      if (this.opened && this.db) {
        await this.checkpointConnectionStrict(this.db, 'استعادة نسخة الأمان المحلية', 3);
        await this.safeCloseNamedConnection(this.dbName, this.db);
        this.db = null;
        this.opened = false;
      }

      const swapRes = await restoreFromNativePreRestoreSafetyFile({ ownerToken });
      if (!swapRes.success) {
        throw new Error(swapRes.error || 'فشل استعادة نسخة الأمان المحلية مباشرة.');
      }
      swapped = true;

      const nextConn = await this.openOrRetrieveNamedConnection(this.dbName);
      this.db = nextConn;
      this.opened = true;
      await this.configureAndVerifyPragmas(nextConn);
      await this.verifyIntegrityCheck(nextConn, `${this.dbName} (safety rollback)`);
      const { directExecutor } = this.buildConnectionRunner(nextConn);
      await validateOpenDatabaseSchema(directExecutor, `${this.dbName} (safety rollback)`);
      await assertForeignKeyIntegrity(directExecutor, `${this.dbName} (safety rollback)`);
      const actualCounts = await this.verifySchemaAndReadCounts(nextConn, this.dbName);
      await this.checkpointConnectionStrict(nextConn, 'تثبيت استعادة نسخة الأمان', 3);

      const commitRes = await commitNativeAtomicRestore(ownerToken);
      if (!commitRes.committed) {
        throw new Error(commitRes.error || 'فشل تثبيت استعادة نسخة الأمان.');
      }
      lockFinalized = true;

      return {
        studentCount: actualCounts.students ?? 0,
        verifiedCounts: actualCounts,
        checksum: swapRes.checksum,
      };
    } catch (err: any) {
      if (this.db || this.opened) {
        await this.safeCloseNamedConnection(this.dbName, this.db);
        this.db = null;
        this.opened = false;
      }
      let rollbackOk = !swapped;
      let rbError = '';
      if (swapped) {
        try {
          const rbRes = await rollbackNativeAtomicRestore(ownerToken);
          lockFinalized = true;
          rollbackOk = Boolean(rbRes?.rolledBack);
          if (!rollbackOk) {
            rbError = rbRes?.error || 'فشل التراجع عن استعادة نسخة الأمان.';
          }
        } catch (rbErr: any) {
          rollbackOk = false;
          rbError = rbErr?.message || 'استثناء أثناء التراجع.';
        }
      }
      if (!lockFinalized) {
        await releaseNativeRestoreLock(ownerToken);
      }
      if (!rollbackOk) {
        this.db = null;
        this.opened = false;
        throw new Error(
          `فشلت استعادة نسخة الأمان كما فشل التراجع التلقائي: ${rbError} (${err?.message || ''})`
        );
      }
      try {
        const recoveredConn = await this.openOrRetrieveNamedConnection(this.dbName);
        await this.configureAndVerifyPragmas(recoveredConn);
        this.db = recoveredConn;
        this.opened = true;
      } catch (reopenErr: any) {
        this.db = null;
        this.opened = false;
        throw new Error(
          `فشلت استعادة نسخة الأمان وتعذر إعادة فتح القاعدة السابقة: ${reopenErr?.message || ''}`
        );
      }
      throw err;
    }
  }

  async atomicReplaceNativeDatabase(
    candidateBytes: Uint8Array,
    options?: {
      savePreRestoreBackup?: boolean;
      contextLabel?: string;
      preservedHrSnapshot?: HrTablesSnapshot;
      legacyHrPolicy?: RestoreLegacyHrPolicy;
      expectedChecksum?: string | null;
      reapplyLocalPrefs?: () => Promise<void>;
    }
  ): Promise<{
    studentCount: number;
    verifiedCounts: Record<string, number>;
    isLegacyPreV3Backup: boolean;
    preservedHrTables: boolean;
    preservedHrRecordCount: number;
    checksum?: string;
    checksumStatus?: BackupChecksumStatus;
  }> {
    await this.waitForIdleWrites();
    if (await this.isInTransaction()) {
      throw new Error('لا يمكن استبدال قاعدة البيانات أثناء وجود معاملة نشطة.');
    }

    const {
      acquireNativeRestoreLock,
      releaseNativeRestoreLock,
      executeNativeAtomicRestoreSwap,
      commitNativeAtomicRestore,
      rollbackNativeAtomicRestore,
    } = await import('../services/backupSchedulerService');
    const { stageBinaryForSafPlugin, deleteNativeDataFile } = await import(
      '../services/nativeStorage'
    );

    const lockRes = await acquireNativeRestoreLock();
    if (!lockRes.acquired || !lockRes.ownerToken) {
      throw new Error(
        lockRes.error || 'توجد عملية نسخ احتياطي أخرى قيد التنفيذ حالياً؛ يرجى الانتظار والمحاولة مجدداً.'
      );
    }
    const ownerToken = lockRes.ownerToken;
    const contextLabel = options?.contextLabel || 'ملف الاستعادة';
    let stagedPath: string | null = null;
    let swapped = false;
    let lockFinalized = false;

    try {
      const {
        validatedBytes,
        expectedCounts,
        isLegacyPreV3Backup,
        preservedHrTables,
        preservedHrRecordCount,
        checksum,
        checksumStatus,
      } = await this.validateAndPrepareRestoreBytesInStaging(candidateBytes, contextLabel, {
        preservedHrSnapshot: options?.preservedHrSnapshot,
        legacyHrPolicy: options?.legacyHrPolicy,
        expectedChecksum: options?.expectedChecksum,
      });

      // Export & save verified pre-restore safety backup before closing live connection
      if (this.opened && this.db) {
        await this.checkpointConnectionStrict(this.db, 'أخذ نسخة الأمان قبل الاستبدال', 3);
        const previousBytesSnapshot = await this.exportSnapshotFromConnection(
          this.db,
          `_prerestore_safety_${Date.now()}.db`
        );
        if (options?.savePreRestoreBackup !== false && this.bridge.savePreRestoreSafetyBackup) {
          const saved = await this.bridge.savePreRestoreSafetyBackup(previousBytesSnapshot);
          if (!saved) {
            throw new Error('تعذر حفظ نسخة الأمان التلقائية والتحقق منها قبل الاستبدال؛ تم إيقاف الاستعادة حمايةً للبيانات.');
          }
        }
        await this.checkpointConnectionStrict(this.db, 'إغلاق القاعدة قبل الاستبدال', 3);
        await this.safeCloseNamedConnection(this.dbName, this.db);
        this.db = null;
        this.opened = false;
      }

      // Stage validated bytes on disk and perform NON-DELETING journaled native swap
      const staged = await stageBinaryForSafPlugin(validatedBytes, '_native_restore_stage.db');
      stagedPath = staged.relativePath;

      const swapRes = await executeNativeAtomicRestoreSwap({
        stagedRelativePath: staged.relativePath,
        expectedChecksum: staged.checksum,
        ownerToken,
      });
      if (!swapRes.success) {
        if (swapRes.recoveryFailed) {
          throw new Error(
            `${swapRes.error || 'فشل الاستبدال الذري.'} — تعذر الاسترداد التلقائي: ${swapRes.recoveryError || 'يرجى فحص نسخة الأمان قبل إعادة الفتح.'}`
          );
        }
        throw new Error(swapRes.error || 'فشل الاستبدال الذري لقاعدة البيانات.');
      }
      swapped = true;

      const nextConn = await this.openOrRetrieveNamedConnection(this.dbName);
      this.db = nextConn;
      this.opened = true;
      await this.configureAndVerifyPragmas(nextConn);
      await this.verifyIntegrityCheck(nextConn, `${this.dbName} (${contextLabel})`);
      const { directExecutor } = this.buildConnectionRunner(nextConn);
      await validateOpenDatabaseSchema(directExecutor, `${this.dbName} (${contextLabel})`);
      await assertForeignKeyIntegrity(directExecutor, `${this.dbName} (${contextLabel})`);

      if (options?.reapplyLocalPrefs) {
        await options.reapplyLocalPrefs();
      }

      const actualCounts = await this.verifySchemaAndReadCounts(nextConn, this.dbName);
      await this.verifyTargetCountsMatch(expectedCounts, actualCounts, contextLabel);
      await this.checkpointConnectionStrict(nextConn, 'تثبيت الاستبدال', 3);

      const commitRes = await commitNativeAtomicRestore(ownerToken);
      if (!commitRes.committed) {
        throw new Error(commitRes.error || 'فشل تثبيت الاستعادة بعد التحقق النهائي.');
      }
      lockFinalized = true;

      this.lastMigrationReport = {
        status: 'already_exists',
        sourceId: 'existing_native_db',
        verifiedCounts: actualCounts,
      };

      try {
        await this.bridge.writeMarker({
          version: 1,
          completedAtIso: new Date().toISOString(),
          sourceId: 'existing_native_db',
          sourceChecksum: computeFnvChecksum(validatedBytes),
          targetDatabase: `${this.dbName}SQLite.db`,
          verifiedCounts: actualCounts,
        });
      } catch (markerErr) {
        console.warn('Could not update native migration marker after restore:', markerErr);
      }

      return {
        studentCount: actualCounts.students ?? 0,
        verifiedCounts: actualCounts,
        isLegacyPreV3Backup,
        preservedHrTables,
        preservedHrRecordCount,
        checksum,
        checksumStatus,
      };
    } catch (replaceErr: any) {
      if (this.db || this.opened) {
        await this.safeCloseNamedConnection(this.dbName, this.db);
        this.db = null;
        this.opened = false;
      }

      let rollbackOk = !swapped;
      let rollbackErrDetail = '';
      if (swapped) {
        try {
          const rbRes = await rollbackNativeAtomicRestore(ownerToken);
          lockFinalized = true;
          rollbackOk = Boolean(rbRes?.rolledBack);
          if (!rollbackOk) {
            rollbackErrDetail = rbRes?.error || 'لم يتم تأكيد التراجع إلى النسخة السابقة (.prev_guard).';
          }
        } catch (rbErr: any) {
          rollbackOk = false;
          rollbackErrDetail = rbErr?.message || 'حدث استثناء أثناء التراجع إلى النسخة السابقة.';
        }
      }

      if (!rollbackOk) {
        this.db = null;
        this.opened = false;
        throw new Error(
          `فشلت الاستعادة كما فشل التراجع التلقائي إلى النسخة السابقة: ${rollbackErrDetail || 'خطأ غير معروف'}. تم إبقاء قاعدة البيانات مغلقة مع الاحتفاظ بسجل الاستعادة وملفات الحماية. (${replaceErr?.message || ''})`
        );
      }

      try {
        const recoveredConn = await this.openOrRetrieveNamedConnection(this.dbName);
        await this.configureAndVerifyPragmas(recoveredConn);
        this.db = recoveredConn;
        this.opened = true;
      } catch (recoveryErr: any) {
        this.db = null;
        this.opened = false;
        console.error('CRITICAL: Failed recovering previous DB after failed restore:', recoveryErr);
        throw new Error(
          `فشلت الاستعادة وتعذر إعادة فتح قاعدة البيانات السابقة: ${recoveryErr?.message || 'خطأ غير معروف'} (${replaceErr?.message || ''})`
        );
      }
      throw replaceErr;
    } finally {
      if (stagedPath) {
        await deleteNativeDataFile(stagedPath).catch(() => {});
      }
      if (!lockFinalized) {
        const relRes = await releaseNativeRestoreLock(ownerToken);
        if (!relRes.released) {
          console.error('Could not release native restore lock:', relRes.error);
        }
      }
    }
  }

  async atomicRestoreFromTablesSnapshot(
    tables: Record<string, any[]>,
    options?: {
      schemaVersion?: unknown;
      preservedHrSnapshot?: HrTablesSnapshot;
      legacyHrPolicy?: RestoreLegacyHrPolicy;
      reapplyLocalPrefs?: () => Promise<void>;
    }
  ): Promise<{
    studentCount: number;
    verifiedCounts: Record<string, number>;
    isLegacyPreV3Backup: boolean;
    preservedHrTables: boolean;
    preservedHrRecordCount: number;
  }> {
    let buildConn: ISQLiteDBConnection | null = null;
    let builtBytes: Uint8Array;
    const isLegacyPreV3Backup = isLegacyPreV3JsonTables(tables, options?.schemaVersion);
    const legacyHrPolicy = options?.legacyHrPolicy ?? 'preserve_existing';
    let preservedHrTables = false;
    let preservedHrRecordCount = 0;

    try {
      await this.safeDeleteNamedDatabase(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
      buildConn = await this.openOrRetrieveNamedConnection(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
      const { directExecutor, runInTx } = this.buildConnectionRunner(buildConn);
      await applyStructuredMigrations(runInTx, directExecutor);

      await buildConn.query('PRAGMA foreign_keys = OFF;', []);
      let insertedCounts: Record<string, number> = {};
      await runInTx(async (tx) => {
        insertedCounts = await insertAllowlistedTablesInTx(tx, tables);
        if (
          isLegacyPreV3Backup &&
          legacyHrPolicy === 'preserve_existing' &&
          options?.preservedHrSnapshot &&
          hasAnyRowsInSnapshot(options.preservedHrSnapshot)
        ) {
          const mergeRes = await mergePreservedHrSnapshotInTx(tx, options.preservedHrSnapshot);
          preservedHrTables = mergeRes.mergedCount > 0;
          preservedHrRecordCount = mergeRes.mergedCount;
        }
      });
      await buildConn.query('PRAGMA foreign_keys = ON;', []);
      await this.verifyIntegrityCheck(buildConn, 'JSON tables snapshot');
      await assertForeignKeyIntegrity(directExecutor, 'JSON tables snapshot');
      const actualBuildCounts = await this.verifySchemaAndReadCounts(buildConn, 'JSON tables snapshot');
      await this.verifyTargetCountsMatch(insertedCounts, actualBuildCounts, 'JSON tables snapshot');
      builtBytes = await this.exportSnapshotFromConnection(
        buildConn,
        `_restore_tables_${Date.now()}.db`
      );
    } finally {
      await this.safeCloseNamedConnection(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME, buildConn);
      await this.safeDeleteNamedDatabase(NATIVE_SQLITE_RESTORE_VERIFY_DB_NAME);
    }

    const replaceRes = await this.atomicReplaceNativeDatabase(builtBytes, {
      savePreRestoreBackup: true,
      contextLabel: 'نسخة JSON الاحتياطية',
      reapplyLocalPrefs: options?.reapplyLocalPrefs,
    });

    return {
      ...replaceRes,
      isLegacyPreV3Backup,
      preservedHrTables,
      preservedHrRecordCount,
    };
  }

  async query<T = Record<string, any>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const db = this.requireDb();
    const res = await db.query(sql, normalizeNativeSqlParams(params));
    return Array.isArray(res?.values) ? (res.values as T[]) : [];
  }

  async run(
    sql: string,
    params: SqlParam[] = [],
    options?: AdapterWriteOptions
  ): Promise<SqlRunResult> {
    return this.trackWrite(async () => {
      const db = this.requireDb();
      const inActiveTx = await this.isInTransaction();

      if (options?.inActiveTransaction) {
        if (!inActiveTx) {
          throw new Error(
            'تم استدعاء run() مع inActiveTransaction=true رغم عدم وجود معاملة نشطة في SQLite الأصلية.'
          );
        }
      } else if (inActiveTx) {
        throw new Error(
          'لا يمكن تنفيذ run() بمعاملة داخلية مستقلة أثناء وجود معاملة نشطة؛ استخدم tx.run() داخل dbTransaction().'
        );
      }

      const useNativeInternalTx = options?.inActiveTransaction ? false : true;
      const res = await db.run(
        sql,
        normalizeNativeSqlParams(params),
        useNativeInternalTx,
        'no'
      );

      const changesCount = Number(res?.changes?.changes ?? 0);
      const lastId = Number(res?.changes?.lastId ?? 0);
      return {
        lastInsertRowId: Number.isFinite(lastId) && lastId > 0 ? lastId : 0,
        changes: Number.isFinite(changesCount) && changesCount >= 0 ? changesCount : 0,
      };
    });
  }

  async executeBatch(
    statements: SqlStatementBatchItem[],
    options?: AdapterWriteOptions
  ): Promise<SqlRunResult> {
    return this.trackWrite(async () => {
      const db = this.requireDb();
      if (statements.length === 0) {
        return { lastInsertRowId: 0, changes: 0 };
      }

      const inActiveTx = await this.isInTransaction();
      if (options?.inActiveTransaction) {
        if (!inActiveTx) {
          throw new Error(
            'تم استدعاء executeBatch() مع inActiveTransaction=true رغم عدم وجود معاملة نشطة في SQLite الأصلية.'
          );
        }
      } else if (inActiveTx) {
        throw new Error(
          'لا يمكن تنفيذ executeBatch() بمعاملة داخلية مستقلة أثناء وجود معاملة نشطة؛ استخدم tx.executeBatch() داخل dbTransaction().'
        );
      }

      const set: capSQLiteSet[] = statements.map((item) => ({
        statement: item.sql,
        values: normalizeNativeSqlParams(item.params),
      }));

      const useNativeInternalTx = options?.inActiveTransaction ? false : true;
      const res = await db.executeSet(set, useNativeInternalTx, 'no');

      const changesCount = Number(res?.changes?.changes ?? 0);
      const lastId = Number(res?.changes?.lastId ?? 0);
      return {
        lastInsertRowId: Number.isFinite(lastId) && lastId > 0 ? lastId : 0,
        changes: Number.isFinite(changesCount) && changesCount >= 0 ? changesCount : 0,
      };
    });
  }

  async executeScript(sql: string, options?: AdapterWriteOptions): Promise<void> {
    return this.trackWrite(async () => {
      const db = this.requireDb();
      const normalizedSql = normalizeScriptForPlugin(sql);
      if (!normalizedSql) {
        return;
      }

      const inActiveTx = await this.isInTransaction();
      if (options?.inActiveTransaction) {
        if (!inActiveTx) {
          throw new Error(
            'تم استدعاء executeScript() مع inActiveTransaction=true رغم عدم وجود معاملة نشطة في SQLite الأصلية.'
          );
        }
      } else if (inActiveTx) {
        throw new Error(
          'لا يمكن تنفيذ executeScript() بمعاملة داخلية مستقلة أثناء وجود معاملة نشطة؛ استخدم tx.executeScript().'
        );
      }

      const useNativeInternalTx = options?.inActiveTransaction ? false : true;
      await db.execute(normalizedSql, useNativeInternalTx);
    });
  }

  async beginTransaction(): Promise<void> {
    return this.trackWrite(async () => {
      const db = this.requireDb();
      if (await this.isInTransaction()) {
        throw new Error('المعاملة نشطة بالفعل؛ يُحظر بدء معاملة متداخلة.');
      }
      await db.beginTransaction();
      if (!(await this.isInTransaction())) {
        throw new Error('فشل التحقق من دخول SQLite الأصلية في حالة معاملة نشطة بعد beginTransaction().');
      }
    });
  }

  async commitTransaction(): Promise<void> {
    return this.trackWrite(async () => {
      const db = this.requireDb();
      if (!(await this.isInTransaction())) {
        throw new Error('لا توجد معاملة نشطة لإتمام commitTransaction().');
      }
      await db.commitTransaction();
      if (await this.isInTransaction()) {
        throw new Error('ظلت المعاملة نشطة بشكل غير متوقع بعد commitTransaction().');
      }
    });
  }

  async rollbackTransaction(): Promise<void> {
    return this.trackWrite(async () => {
      const db = this.requireDb();
      if (!(await this.isInTransaction())) {
        return;
      }
      await db.rollbackTransaction();
      if (await this.isInTransaction()) {
        throw new Error('ظلت المعاملة نشطة بشكل غير متوقع بعد rollbackTransaction().');
      }
    });
  }

  async isInTransaction(): Promise<boolean> {
    if (!this.opened || !this.db) {
      return false;
    }
    const res = await this.db.isTransactionActive();
    return Boolean(res?.result);
  }
}

export function createNativeSqliteAdapter(
  options: NativeSqliteAdapterOptions = {}
): NativeSqliteAdapter {
  return new NativeSqliteAdapter(options);
}
