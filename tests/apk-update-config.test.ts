/**
 * Automated contract tests for Al-Edara permanent in-place APK update compatibility.
 * Strictly read-only against project config files — NEVER touches user data or real DBs.
 *
 * Execute via: npx tsx tests/apk-update-config.test.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkFiles(dirRel: string, out: string[] = []): string[] {
  const full = path.join(ROOT, dirRel);
  if (!fs.existsSync(full)) return out;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const rel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      walkFiles(rel, out);
    } else {
      out.push(rel);
    }
  }
  return out;
}

function run() {
  let passed = 0;
  const check = (name: string, fn: () => void) => {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  };

  const gradle = read('android/app/build.gradle');
  const capConfig = read('capacitor.config.ts');
  const gitignore = read('.gitignore');
  const workflow = read('.github/workflows/android-debug-apk.yml');
  const workerJava = read('android/app/src/main/java/com/aledara/teachermanager/PeriodicBackupWorker.java');
  const pluginJava = read('android/app/src/main/java/com/aledara/teachermanager/BackupSchedulerPlugin.java');
  const nativeAdapter = read('src/db/nativeSqliteAdapter.ts');
  const migrationsTs = read('src/db/migrations.ts');

  check('applicationId stays pinned to com.aledara.teachermanager in Gradle and Capacitor', () => {
    assert.match(gradle, /applicationId\s+"com\.aledara\.teachermanager"/);
    assert.match(gradle, /namespace\s*=\s*"com\.aledara\.teachermanager"/);
    assert.match(capConfig, /appId:\s*'com\.aledara\.teachermanager'/);
  });

  check('Gradle enforces fixed debug signing & valid Android versionCode range when REQUIRE_FIXED_SIGNING=true', () => {
    assert.match(gradle, /REQUIRE_FIXED_SIGNING/);
    assert.match(gradle, /APP_VERSION_CODE/);
    assert.match(gradle, /APP_VERSION_NAME/);
    assert.match(gradle, /BigInteger\.valueOf\(2100000000L\)/);
    assert.match(gradle, /ALEDARA_DEBUG_KEYSTORE_PATH/);
    assert.match(gradle, /ALEDARA_DEBUG_STORE_PASSWORD/);
    assert.match(gradle, /ALEDARA_DEBUG_KEY_ALIAS/);
    assert.match(gradle, /ALEDARA_DEBUG_KEY_PASSWORD/);
    assert.match(gradle, /signingConfig\s+signingConfigs\.debug/);
    assert.doesNotMatch(gradle, /^\s*versionCode\s+1\s*$/m);
  });

  check('.gitignore blocks keystores and signing property files', () => {
    for (const pattern of ['*.jks', '*.keystore', '*.p12', '*.pfx', 'keystore.properties', '*.apk', '*.aab']) {
      assert.ok(gitignore.split(/\r?\n/).includes(pattern), `Missing .gitignore pattern: ${pattern}`);
    }
  });

  check('No bundled SQLite DBs or keystores exist in repo assets or public/', () => {
    const assetFiles = [...walkFiles('android/app/src/main/assets'), ...walkFiles('public')];
    const forbidden = assetFiles.filter((f) => /\.(db|sqlite|sqlite3|bak|jks|keystore|p12|pfx)$/i.test(f));
    assert.deepEqual(forbidden, [], `Forbidden bundled files found: ${forbidden.join(', ')}`);

    const rootAndAndroid = [...walkFiles('android'), ...fs.readdirSync(ROOT).filter((n) => !fs.statSync(path.join(ROOT, n)).isDirectory())];
    const leakedKeys = rootAndAndroid.filter((f) => /\.(jks|keystore|p12|pfx)$|keystore\.properties$/i.test(f));
    assert.deepEqual(leakedKeys, [], `Keystore or signing properties found in workspace: ${leakedKeys.join(', ')}`);
  });

  check('GitHub Actions workflow enforces signing secrets, monotonic versionCode, single-signer apksigner check, and cleanup', () => {
    assert.match(workflow, /REQUIRE_FIXED_SIGNING:\s*'true'/);
    assert.match(workflow, /ALEDARA_DEBUG_KEYSTORE_BASE64/);
    assert.match(workflow, /ALEDARA_DEBUG_CERT_SHA256/);
    assert.match(workflow, /aapt2/);
    assert.match(workflow, /dump badging/);
    assert.match(workflow, /apksigner/);
    assert.match(workflow, /verify --verbose --print-certs/);
    assert.match(workflow, /SIGNER_COUNT.*-ne 1/);
    assert.match(workflow, /ACTUAL_VERSION_NAME.*!=.*EXPECTED_VERSION_NAME/);
    assert.match(workflow, /MIN_PREVIOUS_VERSION_CODE/);
    assert.match(workflow, /testDebugUnitTest/);
    assert.match(workflow, /sqljs-upgrade-migration\.test\.ts/);
    assert.match(workflow, /apk-update-config\.test\.ts/);
    assert.match(workflow, /if:\s*always\(\)[\s\S]*rm -f "\$RUNNER_TEMP\/aledara-debug\.keystore"/);
    assert.doesNotMatch(workflow, /continue-on-error:\s*true/);
    assert.doesNotMatch(workflow, /deploy|google-play|upload-to-play/i);
  });

  check('WorkManager job names, dedup policies, DB name, and SAF backup filename stay stable', () => {
    assert.match(workerJava, /UNIQUE_WORK_NAME\s*=\s*"aledara_periodic_backup_work"/);
    assert.match(workerJava, /UNIQUE_MISSED_WORK_NAME\s*=\s*"aledara_missed_backup_once"/);
    assert.match(workerJava, /DB_FILE_NAME\s*=\s*"al_edara_mainSQLite\.db"/);
    assert.match(workerJava, /BACKUP_FILE_NAME\s*=\s*"Al-Edara-Full-Backup\.db"/);
    assert.match(nativeAdapter, /NATIVE_SQLITE_DB_NAME\s*=\s*'al_edara_main'/);
    assert.match(pluginJava, /enqueueUniquePeriodicWork/);
    assert.match(pluginJava, /ExistingPeriodicWorkPolicy\.UPDATE/);
    assert.match(pluginJava, /ExistingPeriodicWorkPolicy\.KEEP/);
    assert.match(pluginJava, /enqueueUniqueWork/);
    assert.match(pluginJava, /ExistingWorkPolicy\.KEEP/);
    assert.match(migrationsTs, /if\s*\(fromVersion\s*>\s*CURRENT_SCHEMA_VERSION\)/);
  });

  check('No temporary in-app signature diagnostic plugin or screen was added', () => {
    const javaFiles = walkFiles('android/app/src/main/java');
    const srcFiles = walkFiles('src');
    const badJava = javaFiles.filter((f) => /SignatureInfo|SigCheck/i.test(f));
    const badSrc = srcFiles.filter((f) => /SignatureInfo|SigCheck/i.test(f));
    assert.deepEqual(badJava, []);
    assert.deepEqual(badSrc, []);
    assert.doesNotMatch(pluginJava, /getInstalledAppSignatureInfo|GET_SIGNING_CERTIFICATES/);
  });

  console.log(`\nALL ${passed} APK update & configuration contract tests PASSED.`);
}

run();
