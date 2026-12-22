/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Al-Edara (الإدارة) - Complete Offline Teacher Management System
 * Standalone, 100% Offline SQLite Architecture
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AlertTriangle,
  ShieldAlert,
  ArrowLeftRight,
  LogOut,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { App as CapApp } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { TeacherSettings } from './types';
import {
  forcePersistDatabase,
  getAppExportSubfolderHandleIfGranted,
} from './db/sqlite';
import { isCapacitorNativeApp } from './services/nativeStorage';
import { getTeacherSettings, getStaffMembers } from './services/dataService';
import { isTabPermitted } from './constants/permissions';
import { Navbar } from './components/Navbar';
import { BottomTabBar } from './components/BottomTabBar';
import { MoreMenuDrawer } from './components/MoreMenuDrawer';
import { DashboardView } from './components/DashboardView';
import { AttendanceView } from './components/AttendanceView';
import { StudentsView } from './components/StudentsView';
import { CentersGroupsView } from './components/CentersGroupsView';
import { PaymentsInvoicesView } from './components/PaymentsInvoicesView';
import { ExamsGradesView } from './components/ExamsGradesView';
import { StudentReportView } from './components/StudentReportView';
import { WhatsAppCenterView } from './components/WhatsAppCenterView';
import { ScheduleView } from './components/ScheduleView';
import { BackupSettingsView } from './components/BackupSettingsView';
import { TeacherProfileView } from './components/TeacherProfileView';
import { HrDepartmentsModuleView } from './components/hr/HrDepartmentsModuleView';
import { FilesArchiveView } from './components/FilesArchiveView';
import { SoundSettingsView } from './components/SoundSettingsView';
import { AboutView } from './components/AboutView';
import {
  evaluateStartupBackupGate,
  formatStorageBytes,
  getStoragePreferences,
  initializeAutomaticStorage,
  resolveRuntimePlatformMode,
  restoreVerifiedFullDatabaseBackup,
  saveStoragePreferences,
  type DiscoveredRestoreCandidate,
  type RuntimePlatformMode,
  type SafGateState,
  type StoragePreferences,
} from './services/storageManagerService';
import {
  checkAndTriggerMissedBackupIfDue,
  checkSafBackupFolderAccess,
  syncNativeBackupScheduleOnStartup,
} from './services/backupSchedulerService';
import { MandatoryBackupFolderGate } from './components/MandatoryBackupFolderGate';
import {
  DepartmentGateModal,
  ActiveDepartmentSession,
} from './components/DepartmentGateModal';
import { WatermarkOverlay } from './components/common/WatermarkOverlay';
import { WhatsAppSenderPickerModal } from './components/common/WhatsAppSenderPickerModal';
import { AppDialogHost } from './components/common/AppDialogHost';
import { setActiveSessionSender } from './services/senderDepartmentService';
import {
  loadPersistedDirHandle,
  setExportDirectoryHandle,
} from './services/exportFolderService';
import { sound } from './services/soundService';

const ORDERED_TABS = [
  'dashboard',
  'attendance',
  'students',
  'exams',
  'payments',
  'report',
  'whatsapp',
  'centers',
  'schedule',
  'teacher-profile',
  'hr-departments',
  'files',
  'sounds',
  'backup',
  'about',
];

interface NavHistoryEntry {
  tab: string;
  context: any;
}

export default function App() {
  const [startupPhase, setStartupPhase] = useState<'initializing' | 'error' | 'ready'>('initializing');
  const [platformMode, setPlatformMode] = useState<RuntimePlatformMode>(() =>
    resolveRuntimePlatformMode(isCapacitorNativeApp())
  );
  const [safGateState, setSafGateState] = useState<SafGateState>('pending');
  const [safPermissionWasLost, setSafPermissionWasLost] = useState(false);
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [discoveredBackup, setDiscoveredBackup] = useState<DiscoveredRestoreCandidate | null>(null);
  const [restoringDiscovered, setRestoringDiscovered] = useState(false);
  const [discoveredRestoreError, setDiscoveredRestoreError] = useState<string | null>(null);
  const [safPrefs, setSafPrefs] = useState<StoragePreferences | null>(null);
  const [teacher, setTeacher] = useState<TeacherSettings | null>(null);

  // Startup Department / Role Session Gate (Asked every time app opens)
  const [activeSession, setActiveSession] = useState<ActiveDepartmentSession | null>(null);

  // App Navigation
  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  const [navigationContext, setNavigationContext] = useState<any>(null);
  const [isMoreDrawerOpen, setIsMoreDrawerOpen] = useState(false);

  // Hardware/Browser Back Button Stack & Double-Back-to-Exit Bottom Toast
  const [showBackExitToast, setShowBackExitToast] = useState(false);
  const navStackRef = useRef<NavHistoryEntry[]>([{ tab: 'dashboard', context: null }]);
  const historyPrimedRef = useRef(false);
  const pushedDepthRef = useRef(0);
  const ignoringPopRef = useRef(false);
  const backToastTimerRef = useRef<number | null>(null);
  const isMoreDrawerOpenRef = useRef(false);
  const showBackExitToastRef = useRef(false);
  const resumeSafCheckInFlightRef = useRef(false);

  // Direct modal trigger
  const [isAddStudentOpen, setIsAddStudentOpen] = useState(false);

  // Incremented when another browser tab/window updates the local SQLite database
  const [dbSyncVersion, setDbSyncVersion] = useState(0);

  // Online / Offline State (Offline first, online only for whatsapp)
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Dark Mode
  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem('al_edara_theme') === 'dark';
  });

  // Sync refs for popstate listener
  useEffect(() => {
    isMoreDrawerOpenRef.current = isMoreDrawerOpen;
  }, [isMoreDrawerOpen]);

  useEffect(() => {
    showBackExitToastRef.current = showBackExitToast;
  }, [showBackExitToast]);

  useEffect(() => {
    return () => {
      if (backToastTimerRef.current !== null) {
        window.clearTimeout(backToastTimerRef.current);
      }
    };
  }, []);

  // Toggle Dark Theme + Sync Android StatusBar
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('al_edara_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('al_edara_theme', 'light');
    }

    if (isCapacitorNativeApp()) {
      void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      void StatusBar.setBackgroundColor({
        color: isDark ? '#0f172a' : '#0f766e',
      }).catch(() => {});
    }
  }, [isDark]);

  // Online / Offline listeners (Browser + Native Android Network Plugin)
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let netListenerPromise: Promise<{ remove: () => Promise<void> }> | null = null;
    if (isCapacitorNativeApp()) {
      void Network.getStatus()
        .then((status) => setIsOnline(status.connected))
        .catch(() => {});
      netListenerPromise = Network.addListener('networkStatusChange', (status) => {
        setIsOnline(status.connected);
      });
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (netListenerPromise) {
        void netListenerPromise.then((h) => h.remove()).catch(() => {});
      }
    };
  }, []);

  // Deterministic startup sequence:
  // 1. Verify SQLite database integrity FIRST (fail-closed on error)
  // 2. Explicitly detect runtime platform (`android_native` vs `web_preview`)
  // 3. On Android Native, verify SAF `content://` URI permission before marking ready
  // 4. Only reveal MandatoryBackupFolderGate / discoveredBackup / DepartmentGate / Home after phase === 'ready'
  const initApp = async () => {
    try {
      setStartupPhase('initializing');
      setSafGateState('pending');
      setDbReady(false);
      setDbError(null);

      const autoInit = await initializeAutomaticStorage();
      const [settings, , persistedExportDir] = await Promise.all([
        getTeacherSettings(),
        getStaffMembers().catch(() => []),
        loadPersistedDirHandle().catch(() => null),
      ]);
      if (!persistedExportDir) {
        const subHandle = await getAppExportSubfolderHandleIfGranted().catch(() => null);
        if (subHandle) {
          await setExportDirectoryHandle(subHandle).catch(() => {});
        }
      }
      setTeacher(settings);
      sound.syncFromTeacher(settings);
      setPlatformMode(autoInit.platformMode);
      setSafPrefs(autoInit.preferences);
      setSafGateState(autoInit.safGateState);
      setSafPermissionWasLost(autoInit.permissionWasLost);
      setDiscoveredBackup(autoInit.discoveredBackup);
      setDiscoveredRestoreError(null);
      setDbReady(true);
      setStartupPhase('ready');

      if (autoInit.platformMode === 'android_native') {
        void syncNativeBackupScheduleOnStartup();
        if (autoInit.safGateState === 'verified') {
          void checkAndTriggerMissedBackupIfDue();
        }
        void SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => {});
      }
    } catch (err: any) {
      console.error('Database initialization failed:', err);
      setDbReady(false);
      setStartupPhase('error');
      setDbError(err?.message || 'فشل تشغيل محرك قاعدة بيانات SQLite المحلي');
      if (isCapacitorNativeApp()) {
        void SplashScreen.hide({ fadeOutDuration: 150 }).catch(() => {});
      }
    }
  };

  useEffect(() => {
    initApp();
  }, []);

  // Native Android app lifecycle: flush SQLite on background, re-verify SAF & catch up missed backups on resume
  useEffect(() => {
    if (!isCapacitorNativeApp()) return;
    const stateListener = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        void forcePersistDatabase().catch(() => {});
        return;
      }
      if (resumeSafCheckInFlightRef.current) return;
      resumeSafCheckInFlightRef.current = true;
      void (async () => {
        try {
          const prefs = await getStoragePreferences();
          if (!prefs.backupFolderUri || !prefs.backupFolderUri.startsWith('content://')) {
            const evalMissing = evaluateStartupBackupGate({
              isNative: true,
              backupFolderUri: null,
              probeAccessible: false,
            });
            setSafPrefs(prefs);
            setSafPermissionWasLost(evalMissing.permissionWasLost);
            setSafGateState(evalMissing.safGateState);
            return;
          }
          const access = await checkSafBackupFolderAccess(prefs.backupFolderUri);
          const evalRes = evaluateStartupBackupGate({
            isNative: true,
            backupFolderUri: prefs.backupFolderUri,
            probeAccessible: access.accessible,
            probeError: access.error,
          });
          const updated = await saveStoragePreferences({
            setupCompleted: !evalRes.requiresSafFolderSelection,
            storageMode: evalRes.requiresSafFolderSelection
              ? 'internal'
              : 'internal_with_backup_folder',
            backupFolderPermissionOk: !evalRes.requiresSafFolderSelection,
            backupFolderVerified: !evalRes.requiresSafFolderSelection,
            backupFolderLabel: access.label || prefs.backupFolderLabel,
            backupFolderLastCheckedAt: new Date().toISOString(),
            backupFolderError: evalRes.requiresSafFolderSelection ? evalRes.reason : null,
          });
          setSafPrefs(updated);
          setSafPermissionWasLost(evalRes.permissionWasLost);
          setSafGateState(evalRes.safGateState);
          if (evalRes.safGateState === 'verified') {
            void checkAndTriggerMissedBackupIfDue();
          }
        } catch (err: any) {
          // Fail safe toward returning to the gate without touching or resetting the main DB.
          setSafPermissionWasLost(true);
          setSafGateState('required');
          setSafPrefs((prev) =>
            prev
              ? {
                  ...prev,
                  backupFolderPermissionOk: false,
                  backupFolderError:
                    err?.message || 'تعذر إعادة التحقق من صلاحية مجلد النسخ الاحتياطي.',
                }
              : prev
          );
        } finally {
          resumeSafCheckInFlightRef.current = false;
        }
      })();
    });
    return () => {
      void stateListener.then((h) => h.remove()).catch(() => {});
    };
  }, []);

  // Keep UI and cached teacher/staff state synchronized if another tab writes to permanent DB
  useEffect(() => {
    const handleExternalDbSync = async () => {
      try {
        const [settings] = await Promise.all([
          getTeacherSettings(),
          getStaffMembers().catch(() => []),
        ]);
        setTeacher(settings);
        sound.syncFromTeacher(settings);
        setDbSyncVersion((v) => v + 1);
      } catch (err) {
        console.warn('Could not refresh UI after cross-tab DB sync:', err);
      }
    };

    window.addEventListener('al-edara-db-synced', handleExternalDbSync);
    return () => {
      window.removeEventListener('al-edara-db-synced', handleExternalDbSync);
    };
  }, []);

  // Sync active department session for all outgoing WhatsApp message signatures
  useEffect(() => {
    if (!activeSession) {
      setActiveSessionSender(null);
      return;
    }
    setActiveSessionSender({
      isAdmin: activeSession.isAdmin,
      departmentName: activeSession.departmentName,
      memberName: activeSession.memberName,
      phone: activeSession.isAdmin ? teacher?.phone : activeSession.phone,
    });
  }, [activeSession, teacher]);

  const activePermissions = activeSession ? activeSession.permissions : null;

  const getRootTab = useCallback(
    (perms: string[] | null = activePermissions): string => {
      if (isTabPermitted('dashboard', perms)) return 'dashboard';
      return ORDERED_TABS.find((t) => isTabPermitted(t, perms)) || 'dashboard';
    },
    [activePermissions]
  );

  const clearBackExitToast = useCallback(() => {
    if (backToastTimerRef.current !== null) {
      window.clearTimeout(backToastTimerRef.current);
      backToastTimerRef.current = null;
    }
    setShowBackExitToast(false);
  }, []);

  const triggerBackExitToast = useCallback(
    (rootTab: string) => {
      if (backToastTimerRef.current !== null) {
        window.clearTimeout(backToastTimerRef.current);
      }
      setShowBackExitToast(true);
      backToastTimerRef.current = window.setTimeout(() => {
        backToastTimerRef.current = null;
        setShowBackExitToast(false);
        if (pushedDepthRef.current === 0) {
          try {
            window.history.pushState(
              { alEdaraHome: true, tab: rootTab, depth: 0 },
              ''
            );
            pushedDepthRef.current = 1;
          } catch {
            // Ignore
          }
        }
      }, 2200);
    },
    []
  );

  const isAndroidSafBlocked =
    platformMode === 'android_native' && safGateState !== 'verified';

  // Prime browser history with a base sentinel entry + home entry once session begins
  useEffect(() => {
    if (startupPhase !== 'ready' || !dbReady || isAndroidSafBlocked || !activeSession) return;

    const rootTab = getRootTab(activeSession.permissions);
    if (!historyPrimedRef.current) {
      historyPrimedRef.current = true;
      navStackRef.current = [{ tab: currentTab || rootTab, context: navigationContext || null }];
      try {
        window.history.replaceState({ alEdaraBase: true }, '');
        window.history.pushState(
          { alEdaraHome: true, tab: currentTab || rootTab, depth: 0 },
          ''
        );
        pushedDepthRef.current = 1;
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    }
  }, [startupPhase, dbReady, isAndroidSafBlocked, activeSession, currentTab, navigationContext, getRootTab]);

  // Intercept mobile / browser Back button: step back through app screens,
  // and on Home use two Back presses with a bottom toast to exit completely.
  useEffect(() => {
    const handlePopState = () => {
      if (startupPhase !== 'ready' || !dbReady || isAndroidSafBlocked || !activeSession) return;

      if (ignoringPopRef.current) {
        ignoringPopRef.current = false;
        return;
      }

      pushedDepthRef.current = Math.max(0, pushedDepthRef.current - 1);

      // If More drawer is open, close it first and stay on current screen
      if (isMoreDrawerOpenRef.current) {
        setIsMoreDrawerOpen(false);
        try {
          window.history.pushState(
            { alEdaraNav: true, depth: navStackRef.current.length - 1 },
            ''
          );
          pushedDepthRef.current += 1;
        } catch {
          // Ignore
        }
        return;
      }

      // Step back one screen inside Al-Edara if navigation stack has history
      if (navStackRef.current.length > 1) {
        clearBackExitToast();
        navStackRef.current.pop();
        const prevEntry = navStackRef.current[navStackRef.current.length - 1];
        setIsAddStudentOpen(false);
        setCurrentTab(prevEntry.tab);
        setNavigationContext(prevEntry.context);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      // If toast is already active, allow natural exit on this second Back press
      if (showBackExitToastRef.current) {
        clearBackExitToast();
        return;
      }

      // First Back press on Home: sit at root base entry and show bottom toast
      const rootTab = getRootTab(activeSession.permissions);
      triggerBackExitToast(rootTab);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [startupPhase, dbReady, isAndroidSafBlocked, activeSession, clearBackExitToast, getRootTab, triggerBackExitToast]);

  // Native Android Hardware Back Button handling via Capacitor App Plugin
  useEffect(() => {
    if (!isCapacitorNativeApp()) return;

    const backListener = CapApp.addListener('backButton', () => {
      // Never allow hardware Back button to dismiss/bypass the mandatory SAF gate
      if (startupPhase !== 'ready' || !dbReady || isAndroidSafBlocked || !activeSession) {
        if (isMoreDrawerOpenRef.current) {
          setIsMoreDrawerOpen(false);
        }
        if (showBackExitToastRef.current) {
          clearBackExitToast();
          void forcePersistDatabase().finally(() => {
            void CapApp.exitApp();
          });
          return;
        }
        triggerBackExitToast('dashboard');
        return;
      }

      if (isMoreDrawerOpenRef.current) {
        setIsMoreDrawerOpen(false);
        return;
      }

      if (navStackRef.current.length > 1) {
        clearBackExitToast();
        navStackRef.current.pop();
        const prevEntry = navStackRef.current[navStackRef.current.length - 1];
        setIsAddStudentOpen(false);
        setCurrentTab(prevEntry.tab);
        setNavigationContext(prevEntry.context);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (showBackExitToastRef.current) {
        clearBackExitToast();
        void forcePersistDatabase().finally(() => {
          void CapApp.exitApp();
        });
        return;
      }

      const rootTab = getRootTab(activeSession.permissions);
      triggerBackExitToast(rootTab);
    });

    return () => {
      void backListener.then((h) => h.remove()).catch(() => {});
    };
  }, [startupPhase, dbReady, isAndroidSafBlocked, activeSession, clearBackExitToast, getRootTab, triggerBackExitToast]);

  // Handle Department Selection at startup or switch
  const handleSelectSession = (session: ActiveDepartmentSession) => {
    setActiveSession(session);
    clearBackExitToast();
    const rootTab = getRootTab(session.permissions);
    const nextTab = isTabPermitted(currentTab, session.permissions) ? currentTab : rootTab;
    setCurrentTab(nextTab);
    setNavigationContext(null);
    navStackRef.current = [{ tab: nextTab, context: null }];
    if (historyPrimedRef.current) {
      try {
        if (pushedDepthRef.current === 0) {
          window.history.pushState({ alEdaraHome: true, tab: nextTab, depth: 0 }, '');
          pushedDepthRef.current = 1;
        } else if (pushedDepthRef.current > 1) {
          ignoringPopRef.current = true;
          const delta = pushedDepthRef.current - 1;
          pushedDepthRef.current = 1;
          window.history.go(-delta);
        } else {
          window.history.replaceState({ alEdaraHome: true, tab: nextTab, depth: 0 }, '');
        }
      } catch {
        // Ignore
      }
    }
  };

  // Navigation helper guarded by activePermissions + synchronized with phone Back button history
  const handleNavigate = (tab: string, context?: any) => {
    if (!isTabPermitted(tab, activePermissions)) return;
    clearBackExitToast();
    const normalizedCtx = context || null;
    const isSameLocation =
      tab === currentTab &&
      JSON.stringify(normalizedCtx) === JSON.stringify(navigationContext || null);
    if (isSameLocation) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const rootTab = getRootTab();
    if (tab === rootTab && !normalizedCtx) {
      // Returning to Home aligns browser history directly above alEdaraBase
      navStackRef.current = [{ tab: rootTab, context: null }];
      try {
        if (pushedDepthRef.current === 0) {
          window.history.pushState({ alEdaraHome: true, tab: rootTab, depth: 0 }, '');
          pushedDepthRef.current = 1;
        } else if (pushedDepthRef.current > 1) {
          ignoringPopRef.current = true;
          const delta = pushedDepthRef.current - 1;
          pushedDepthRef.current = 1;
          window.history.go(-delta);
        } else {
          window.history.replaceState({ alEdaraHome: true, tab: rootTab, depth: 0 }, '');
        }
      } catch {
        // Ignore
      }
    } else {
      navStackRef.current.push({ tab, context: normalizedCtx });
      try {
        if (pushedDepthRef.current === 0) {
          window.history.pushState({ alEdaraHome: true, tab: rootTab, depth: 0 }, '');
          pushedDepthRef.current = 1;
        }
        window.history.pushState(
          { alEdaraNav: true, tab, depth: navStackRef.current.length - 1 },
          ''
        );
        pushedDepthRef.current += 1;
      } catch {
        // Ignore
      }
    }

    setCurrentTab(tab);
    setNavigationContext(normalizedCtx);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Reload settings and staff cache
  const handleSettingsUpdated = async () => {
    const [s] = await Promise.all([
      getTeacherSettings(),
      getStaffMembers().catch(() => []),
    ]);
    setTeacher(s);
    sound.syncFromTeacher(s);
  };

  // 1. Database Fatal Error Screen (Fail-Closed: blocks writes and protects existing data)
  if (startupPhase === 'error' || dbError) {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-200" dir="rtl">
        <div className="w-16 h-16 rounded-2xl bg-red-950/80 border border-red-700 text-red-400 flex items-center justify-center mb-4">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold">تعذر تشغيل قاعدة البيانات المحلية</h2>
        <p className="text-xs text-red-300 max-w-md mt-2 leading-relaxed">{dbError}</p>
        <p className="text-[11px] text-slate-400 max-w-md mt-2 leading-relaxed">
          تم إيقاف كافة عمليات الكتابة تلقائياً لمنع إنشاء قاعدة فارغة أو الكتابة فوق بياناتك المحفوظة حتى تُحل المشكلة.
        </p>
        <button
          onClick={initApp}
          className="mt-6 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-md transition active:scale-95"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  // 2. Loading Splash Screen (prevents any flash/race before DB + platform + SAF checks finish)
  if (startupPhase !== 'ready' || !dbReady || safGateState === 'pending') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-6 text-center select-none animate-in fade-in duration-300" dir="rtl">
        <div className="w-20 h-20 rounded-3xl bg-teal-700/80 border border-teal-500/40 flex items-center justify-center shadow-2xl mb-5 animate-pulse">
          <svg className="w-10 h-10 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
            <path d="M6 12v5c3 3 9 3 12 0v-5" />
          </svg>
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight">
          Al-Edara (الإدارة)
        </h1>
        <p className="text-teal-300 text-xs mt-1 font-semibold">
          نظام إدارة المعلمين الشامل - بدون إنترنت 100%
        </p>

        <div className="mt-8 flex items-center gap-2 text-xs text-slate-400 font-mono">
          <span className="w-2 h-2 rounded-full bg-teal-400 animate-ping" />
          <span>جاري تهيئة محرك SQLite المحلي واسترجاع السجلات...</span>
        </div>
      </div>
    );
  }

  // 3. Mandatory Android SAF Backup Folder Setup Gate
  // Strictly BEFORE discoveredBackup prompt, DepartmentGateModal, and Home.
  if (isAndroidSafBlocked) {
    return (
      <MotionConfig reducedMotion="user">
        <MandatoryBackupFolderGate
          permissionWasLost={safPermissionWasLost || Boolean(safPrefs?.backupFolderUri)}
          previousFolderLabel={safPrefs?.backupFolderLabel}
          initialError={safPrefs?.backupFolderError}
          onFolderVerified={(updatedPrefs) => {
            const hasVerifiedSafUri = Boolean(
              platformMode === 'android_native' &&
                updatedPrefs.backupFolderUri &&
                updatedPrefs.backupFolderUri.startsWith('content://') &&
                updatedPrefs.backupFolderPermissionOk &&
                updatedPrefs.backupFolderVerified
            );
            setSafPrefs(updatedPrefs);
            if (!hasVerifiedSafUri) {
              setSafPermissionWasLost(true);
              setSafGateState('required');
              return;
            }
            setSafPermissionWasLost(false);
            setSafGateState('verified');
            void syncNativeBackupScheduleOnStartup();
            void checkAndTriggerMissedBackupIfDue();
          }}
        />
      </MotionConfig>
    );
  }

  // 4. Optional non-blocking reinstall backup restore prompt (only when fresh install finds a valid backup)
  const handleConfirmDiscoveredRestore = async () => {
    if (!discoveredBackup) return;
    try {
      setRestoringDiscovered(true);
      setDiscoveredRestoreError(null);
      await restoreVerifiedFullDatabaseBackup(discoveredBackup.bytes);
      const refreshedTeacher = await getTeacherSettings();
      setTeacher(refreshedTeacher);
      sound.syncFromTeacher(refreshedTeacher);
      sound.playEvent('backup');
      setDiscoveredBackup(null);
      setDbSyncVersion((v) => v + 1);
    } catch (err: any) {
      setDiscoveredRestoreError(
        err?.message || 'تعذر استعادة النسخة الاحتياطية. بقيت قاعدة البيانات الحالية والملف الأصلي كما هما.'
      );
    } finally {
      setRestoringDiscovered(false);
    }
  };

  if (discoveredBackup && dbReady) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          dir="rtl"
          className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-slate-700 p-6 shadow-2xl space-y-4 text-right">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-teal-600/20 border border-teal-500/40 text-teal-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-white">
                  تم العثور على نسخة احتياطية سابقة
                </h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  اكتشف التطبيق نسخة احتياطية صالحة في مجلد <strong>{discoveredBackup.folderLabel}</strong>. هل ترغب في استعادة بياناتك السابقة الآن؟
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700 text-xs space-y-1 leading-relaxed">
              <div>
                <span className="text-slate-400">الملف: </span>
                <strong className="text-white font-mono">{discoveredBackup.fileName}</strong>
              </div>
              <div>
                <span className="text-slate-400">الحجم: </span>
                <strong className="text-teal-300 font-mono">
                  {formatStorageBytes(discoveredBackup.sizeBytes)}
                </strong>
              </div>
              <div className="text-slate-300">{discoveredBackup.inspection.summaryText}</div>
              <div className="text-[11px] text-slate-400 pt-1">
                لن يتم حذف ملف النسخة الاحتياطية الأصلي بعد الاستعادة.
              </div>
            </div>

            {discoveredRestoreError && (
              <div className="p-3 rounded-xl bg-red-950/70 border border-red-700 text-red-200 text-xs font-bold">
                {discoveredRestoreError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={restoringDiscovered}
                onClick={handleConfirmDiscoveredRestore}
                className="flex-1 py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-extrabold transition disabled:opacity-60"
              >
                {restoringDiscovered ? 'جاري التحقق والاستعادة...' : 'نعم، استعادة بياناتي السابقة'}
              </button>
              <button
                type="button"
                disabled={restoringDiscovered}
                onClick={() => setDiscoveredBackup(null)}
                className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold transition"
              >
                المتابعة كتثبيت جديد
              </button>
            </div>
          </div>
        </div>
      </MotionConfig>
    );
  }

  // Startup Department Selector Gate (always asked when opening the app)
  if (!activeSession && teacher) {
    return (
      <MotionConfig reducedMotion="user">
        <motion.div
          initial={{ opacity: 0.7 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.015 }}
          className="min-h-screen flex flex-col bg-slate-950"
        >
          <div className="flex-1">
            <DepartmentGateModal
              teacher={teacher}
              onSelectSession={handleSelectSession}
            />
          </div>
          <WatermarkOverlay />
        </motion.div>
      </MotionConfig>
    );
  }

  const currentTabAllowed = isTabPermitted(currentTab, activePermissions);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-['Cairo',system-ui,sans-serif] transition-colors">
        {/* Top Bar Navigation */}
        <Navbar
          currentTab={currentTab}
          onSelectTab={handleNavigate}
          isDark={isDark}
          onToggleDark={() => setIsDark(!isDark)}
          isOnline={isOnline}
          activePermissions={activePermissions}
          activeDepartmentLabel={activeSession?.departmentName || 'الأدمن'}
          onSwitchDepartment={() => setActiveSession(null)}
        />

        {/* Main Content Pages with Fast Snappy Page Transitions */}
        <main key={dbSyncVersion} className="flex-1 overflow-x-hidden">
          <motion.div
            key={`${currentTab}-${dbSyncVersion}`}
            initial={{ opacity: 0.8 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.018, ease: 'linear' }}
          >
              {!currentTabAllowed && (
                <div className="max-w-lg mx-auto my-12 p-6 rounded-3xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 shadow-lg text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-600 mx-auto flex items-center justify-center">
                    <ShieldAlert className="w-6 h-6" />
                  </div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    هذا القسم غير متاح لصلاحيات ({activeSession?.departmentName})
                  </h2>
                  <p className="text-xs text-slate-500">
                    يمكنك استخدام الأقسام المتاحة في القائمة أو تبديل القسم الحالي.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSession(null)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    <span>تبديل القسم</span>
                  </button>
                </div>
              )}

              {currentTabAllowed && currentTab === 'dashboard' && teacher && (
                <DashboardView
                  teacher={teacher}
                  activePermissions={activePermissions}
                  onNavigate={handleNavigate}
                  onSettingsUpdated={handleSettingsUpdated}
                  onOpenAddStudent={() => {
                    if (!isTabPermitted('students', activePermissions)) return;
                    handleNavigate('students');
                    setIsAddStudentOpen(true);
                  }}
                />
              )}

              {currentTabAllowed && currentTab === 'attendance' && teacher && (
                <AttendanceView
                  teacher={teacher}
                  initialGroupId={navigationContext?.groupId}
                />
              )}

              {currentTabAllowed && currentTab === 'students' && teacher && (
                <StudentsView
                  teacher={teacher}
                  initialSearch={navigationContext?.search}
                  isAddModalOpenInitially={isAddStudentOpen}
                  onCloseInitialAdd={() => setIsAddStudentOpen(false)}
                  onNavigateToReport={(studentId) => {
                    if (!isTabPermitted('report', activePermissions)) return;
                    handleNavigate('report', { studentId });
                  }}
                />
              )}

              {currentTabAllowed && currentTab === 'exams' && teacher && (
                <ExamsGradesView teacher={teacher} />
              )}

              {currentTabAllowed && currentTab === 'payments' && teacher && (
                <PaymentsInvoicesView teacher={teacher} />
              )}

              {currentTabAllowed && currentTab === 'report' && teacher && (
                <StudentReportView
                  teacher={teacher}
                  initialStudentId={navigationContext?.studentId}
                />
              )}

              {currentTabAllowed && currentTab === 'whatsapp' && teacher && (
                <WhatsAppCenterView
                  teacher={teacher}
                  onSettingsUpdated={handleSettingsUpdated}
                  initialSubTab={navigationContext?.subTab}
                />
              )}

              {currentTabAllowed && currentTab === 'teacher-profile' && teacher && (
                <TeacherProfileView
                  teacher={teacher}
                  onSettingsUpdated={handleSettingsUpdated}
                  onNavigate={handleNavigate}
                />
              )}

              {currentTabAllowed && currentTab === 'hr-departments' && teacher && (
                <HrDepartmentsModuleView
                  teacher={teacher}
                  activeSession={activeSession}
                  onSettingsUpdated={handleSettingsUpdated}
                />
              )}

              {currentTabAllowed && currentTab === 'files' && teacher && (
                <FilesArchiveView teacher={teacher} />
              )}

              {currentTabAllowed && currentTab === 'subjects' && teacher && (
                <CentersGroupsView
                  teacher={teacher}
                  initialTab="subjects"
                  onSettingsUpdated={handleSettingsUpdated}
                  onNavigateToGroupAttendance={(groupId) => {
                    if (!isTabPermitted('attendance', activePermissions)) return;
                    handleNavigate('attendance', { groupId });
                  }}
                />
              )}

              {currentTabAllowed && currentTab === 'centers' && teacher && (
                <CentersGroupsView
                  teacher={teacher}
                  initialTab={navigationContext?.tab || 'groups'}
                  onSettingsUpdated={handleSettingsUpdated}
                  onNavigateToGroupAttendance={(groupId) => {
                    if (!isTabPermitted('attendance', activePermissions)) return;
                    handleNavigate('attendance', { groupId });
                  }}
                />
              )}

              {currentTabAllowed && currentTab === 'schedule' && teacher && (
                <ScheduleView
                  teacher={teacher}
                  onNavigateToAttendance={
                    isTabPermitted('attendance', activePermissions)
                      ? (groupId) => {
                          handleNavigate('attendance', { groupId });
                        }
                      : undefined
                  }
                />
              )}

              {currentTabAllowed && currentTab === 'sounds' && teacher && (
                <SoundSettingsView
                  teacher={teacher}
                  onSettingsUpdated={handleSettingsUpdated}
                />
              )}

              {currentTabAllowed && (currentTab === 'backup' || currentTab === 'storage-location') && teacher && (
                <BackupSettingsView
                  teacher={teacher}
                  onSettingsUpdated={handleSettingsUpdated}
                  onBackupFolderChanged={(updatedPrefs) => {
                    setSafPrefs(updatedPrefs);
                    if (platformMode === 'android_native') {
                      const hasValid = Boolean(
                        updatedPrefs.backupFolderUri &&
                          updatedPrefs.backupFolderUri.startsWith('content://') &&
                          updatedPrefs.backupFolderPermissionOk &&
                          updatedPrefs.backupFolderVerified
                      );
                      setSafPermissionWasLost(!hasValid && Boolean(updatedPrefs.backupFolderUri));
                      setSafGateState(hasValid ? 'verified' : 'required');
                    }
                  }}
                />
              )}

              {currentTabAllowed && currentTab === 'about' && <AboutView />}
          </motion.div>
        </main>

        {/* Single bottom watermark below all lists and page content */}
        <WatermarkOverlay />

        {/* Mobile Fixed Bottom Tab Bar */}
        <BottomTabBar
          currentTab={currentTab}
          onSelectTab={handleNavigate}
          onOpenMoreMenu={() => setIsMoreDrawerOpen(true)}
          activePermissions={activePermissions}
        />

        {/* Mobile "More" Drawer */}
        <MoreMenuDrawer
          isOpen={isMoreDrawerOpen}
          onClose={() => setIsMoreDrawerOpen(false)}
          onSelectTab={handleNavigate}
          currentTab={currentTab}
          activePermissions={activePermissions}
          activeDepartmentLabel={activeSession?.departmentName || 'الأدمن'}
          onSwitchDepartment={() => setActiveSession(null)}
        />

        {/* Global Sender Department Picker Modal for Admin WhatsApp sends */}
        {teacher && <WhatsAppSenderPickerModal teacher={teacher} />}

        {/* Global In-App Alert / Confirm / Toast Host */}
        <AppDialogHost />

        {/* Bottom Popup Toast for Double-Back-to-Exit on Home */}
        <AnimatePresence>
          {showBackExitToast && (
            <motion.div
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.96 }}
              transition={{ duration: 0.12, ease: 'easeOut' }}
              className="fixed bottom-20 sm:bottom-8 inset-x-0 z-[80] flex justify-center px-4 pointer-events-none"
              dir="rtl"
            >
              <div className="inline-flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 text-white border border-teal-500/40 shadow-2xl text-xs sm:text-sm font-extrabold">
                <LogOut className="w-4 h-4 text-teal-400 shrink-0" />
                <span>اضغط مرة أخرى للخروج من البرنامج</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
