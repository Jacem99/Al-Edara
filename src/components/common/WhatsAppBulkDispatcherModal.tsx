import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Send,
  X,
  Play,
  RotateCcw,
  CheckCircle2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Check,
  FastForward,
  Users,
  Hand,
  Zap,
  AlertCircle,
  Loader2,
  FileText,
  Share2,
} from 'lucide-react';
import {
  getStaffMembers,
  logWhatsAppMessage,
  toEnglishDigits,
} from '../../services/dataService';
import { StaffMember } from '../../types';
import {
  SenderDepartmentInfo,
  applySenderDepartmentSignature,
  buildDepartmentClosing,
  formatDepartmentLabel,
  getEffectiveSenderDepartment,
} from '../../services/senderDepartmentService';
import { sound } from '../../services/soundService';
import { isCapacitorNativeApp } from '../../services/nativeStorage';
import { openWhatsAppDirectSafe } from '../../services/nativeExternalLauncher';
import { ModernSelect } from './ModernSelect';

export interface DispatchQueueItem {
  id: string | number;
  recipientName: string;
  studentCode?: number | string;
  phone: string;
  message: string;
  status: 'pending' | 'opened' | 'confirmed';
  groupId?: number;
  groupName?: string;
  todayStatusLabel?: string;
}

export interface PreparedPdfPayload {
  file: File;
  fileName: string;
  savedFolderName?: string | null;
}

interface WhatsAppBulkDispatcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  messageType: 'attendance' | 'absence' | 'bulk' | 'report';
  items: DispatchQueueItem[];
  allGroupsItems?: DispatchQueueItem[];
  availableGroups?: { id: number; name: string }[];
  onItemsUpdate?: (updated: DispatchQueueItem[]) => void;
  initialSender?: SenderDepartmentInfo | null;
  onDispatchPreparePdf?: (item: DispatchQueueItem) => Promise<PreparedPdfPayload | null>;
}

export const WhatsAppBulkDispatcherModal: React.FC<WhatsAppBulkDispatcherModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  messageType,
  items: initialItems,
  allGroupsItems,
  availableGroups,
  onItemsUpdate,
  initialSender,
  onDispatchPreparePdf,
}) => {
  // Mode selection gate: ask user whether to send manually (all groups / specific group) or automatically
  const [dispatchMode, setDispatchMode] = useState<'choose' | 'auto' | 'manual'>('choose');
  const [manualGroupFilter, setManualGroupFilter] = useState<string>('all');
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [preparingItemId, setPreparingItemId] = useState<string | number | null>(null);
  const preparedPdfCacheRef = useRef<Map<string | number, PreparedPdfPayload>>(new Map());
  const canShareNativeFiles = useMemo(() => {
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  }, []);

  // Active / Selected Sender Department
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [selectedSenderKey, setSelectedSenderKey] = useState<string>('auto_current');

  const selectedSenderObj = useMemo<SenderDepartmentInfo | null>(() => {
    const active = getEffectiveSenderDepartment();
    if (selectedSenderKey === 'auto_current') {
      return active;
    }
    if (selectedSenderKey === 'admin_default') {
      return active?.isAdmin
        ? active
        : { isAdmin: true, departmentName: 'الإدارة الرئيسية', memberName: 'الإدارة' };
    }
    const idNum = Number(selectedSenderKey.replace('staff_', ''));
    const matched = staffList.find((s) => s.id === idNum);
    if (matched) {
      return {
        isAdmin: false,
        departmentName: matched.department,
        memberName: matched.member_name,
        phone: matched.phone,
      };
    }
    return active;
  }, [selectedSenderKey, staffList]);

  const applySenderToItems = useCallback(
    (list: DispatchQueueItem[], sender: SenderDepartmentInfo | null) =>
      list.map((item) => ({
        ...item,
        message: applySenderDepartmentSignature(item.message, sender),
      })),
    []
  );

  const [queue, setQueue] = useState<DispatchQueueItem[]>(initialItems);
  const queueRef = useRef<DispatchQueueItem[]>(initialItems);

  const initialManualList = useMemo(
    () => (allGroupsItems && allGroupsItems.length > 0 ? allGroupsItems : initialItems),
    [allGroupsItems, initialItems]
  );
  const [manualQueue, setManualQueue] = useState<DispatchQueueItem[]>(initialManualList);
  const manualQueueRef = useRef<DispatchQueueItem[]>(initialManualList);

  const [expandedIndex, setExpandedIndex] = useState<string | number | null>(null);

  // Sequential dispatch state (no countdown timer)
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [justReturned, setJustReturned] = useState<boolean>(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);

  const currentIndexRef = useRef<number>(-1);
  const isRunningRef = useRef<boolean>(false);
  const leftToWhatsAppRef = useRef<boolean>(false);
  const waWindowRef = useRef<Window | null>(null);
  const prevIsOpenRef = useRef<boolean>(false);

  // Reset state whenever modal opens & load staff departments
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setDispatchMode('choose');
      setManualGroupFilter('all');
      setBannerNotice(null);
      setPdfNotice(null);
      setPreparingItemId(null);
      preparedPdfCacheRef.current.clear();
      setExpandedIndex(null);
      setIsCompleted(false);
      setIsRunning(false);
      setJustReturned(false);
      setCurrentIndex(-1);
      currentIndexRef.current = -1;
      isRunningRef.current = false;
      leftToWhatsAppRef.current = false;

      const currentSession = getEffectiveSenderDepartment();
      getStaffMembers()
        .then((list) => {
          setStaffList(list);
          let initialKey = 'auto_current';
          if (initialSender && !initialSender.isAdmin) {
            const matched = list.find((s) => s.department === initialSender.departmentName);
            initialKey = matched ? `staff_${matched.id}` : 'auto_current';
          } else if (initialSender && initialSender.isAdmin) {
            initialKey = 'admin_default';
          } else if (currentSession && !currentSession.isAdmin) {
            const found = list.find((s) => s.department === currentSession.departmentName);
            initialKey = found ? `staff_${found.id}` : 'auto_current';
          } else if (list.length > 0) {
            initialKey = `staff_${list[0].id}`;
          }
          setSelectedSenderKey(initialKey);

          const resolvedSender: SenderDepartmentInfo | null =
            initialKey === 'admin_default'
              ? { isAdmin: true, departmentName: 'الإدارة الرئيسية', memberName: 'الإدارة' }
              : initialKey.startsWith('staff_')
              ? (() => {
                  const found = list.find((s) => `staff_${s.id}` === initialKey);
                  return found
                    ? {
                        isAdmin: false,
                        departmentName: found.department,
                        memberName: found.member_name,
                        phone: found.phone,
                      }
                    : currentSession;
                })()
              : initialSender || currentSession;

          const signedInitial = applySenderToItems(initialItems, resolvedSender);
          const mBase =
            allGroupsItems && allGroupsItems.length > 0 ? allGroupsItems : initialItems;
          const signedManual = applySenderToItems(mBase, resolvedSender);

          setQueue(signedInitial);
          queueRef.current = signedInitial;
          setManualQueue(signedManual);
          manualQueueRef.current = signedManual;
        })
        .catch(() => {
          setStaffList([]);
          setQueue(initialItems);
          queueRef.current = initialItems;
          const mBase =
            allGroupsItems && allGroupsItems.length > 0 ? allGroupsItems : initialItems;
          setManualQueue(mBase);
          manualQueueRef.current = mBase;
        });
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, initialItems, allGroupsItems, applySenderToItems, initialSender]);

  // Re-sign queued messages whenever the user changes the sending department
  const handleChangeSenderDepartment = (newKey: string) => {
    setSelectedSenderKey(newKey);
    const active = getEffectiveSenderDepartment();
    let nextSender: SenderDepartmentInfo | null = active;
    if (newKey === 'admin_default') {
      nextSender = active?.isAdmin
        ? active
        : { isAdmin: true, departmentName: 'الإدارة الرئيسية', memberName: 'الإدارة' };
    } else if (newKey.startsWith('staff_')) {
      const idNum = Number(newKey.replace('staff_', ''));
      const found = staffList.find((s) => s.id === idNum);
      if (found) {
        nextSender = {
          isAdmin: false,
          departmentName: found.department,
          memberName: found.member_name,
          phone: found.phone,
        };
      }
    }

    const updatedQueue = applySenderToItems(queueRef.current, nextSender);
    queueRef.current = updatedQueue;
    setQueue(updatedQueue);

    const updatedManual = applySenderToItems(manualQueueRef.current, nextSender);
    manualQueueRef.current = updatedManual;
    setManualQueue(updatedManual);
  };

  // Reset return flag on unmount
  useEffect(() => {
    return () => {
      leftToWhatsAppRef.current = false;
    };
  }, []);

  const notifyParent = useCallback((updatedItems: DispatchQueueItem[]) => {
    if (onItemsUpdate) {
      setTimeout(() => {
        onItemsUpdate(updatedItems);
      }, 0);
    }
  }, [onItemsUpdate]);

  // Build unique group options for manual mode dropdown
  const groupOptions = useMemo(() => {
    const map = new Map<number, { id: number; name: string; count: number }>();
    if (availableGroups) {
      availableGroups.forEach((g) => {
        map.set(g.id, { id: g.id, name: g.name, count: 0 });
      });
    }
    manualQueue.forEach((item) => {
      if (item.groupId) {
        const existing = map.get(item.groupId);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(item.groupId, {
            id: item.groupId,
            name: item.groupName || `مجموعة #${item.groupId}`,
            count: 1,
          });
        }
      }
    });
    return Array.from(map.values());
  }, [availableGroups, manualQueue]);

  // Filtered students list for Manual Mode ("كل المجموعات" or ONLY selected group)
  const displayedManualItems = useMemo(() => {
    if (manualGroupFilter === 'all') {
      return manualQueue;
    }
    const targetGid = Number(manualGroupFilter);
    return manualQueue.filter((item) => item.groupId === targetGid);
  }, [manualQueue, manualGroupFilter]);

  const openWhatsAppTarget = useCallback(
    async (phone: string, text: string, allowReuseFallback: boolean = true): Promise<boolean> => {
      if (isCapacitorNativeApp()) {
        return openWhatsAppDirectSafe(phone, text);
      }

      let cleanPhone = toEnglishDigits(phone).replace(/[^0-9]/g, '');
      if (cleanPhone.startsWith('01')) {
        cleanPhone = '20' + cleanPhone.substring(1);
      }
      const encodedText = encodeURIComponent(text);
      const waUrl = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`;
      const targetName = 'wa_auto_dispatcher_tab';

      // 1. If we already hold an open Window reference,
      // navigate it directly without invoking a blocked popup.
      if (waWindowRef.current && !waWindowRef.current.closed) {
        try {
          waWindowRef.current.location.href = waUrl;
          waWindowRef.current.focus?.();
          return true;
        } catch {
          // Fall through to window.open
        }
      }

      // 2. Open via window.open and keep the returned Window handle
      try {
        const win = window.open(waUrl, targetName);
        if (win) {
          waWindowRef.current = win;
          try {
            win.focus?.();
          } catch {
            // Ignore cross-origin focus restrictions
          }
          return true;
        }
      } catch {
        // Blocked or error
      }

      // 3. Fallback: reuse existing window handle if popup creation was blocked
      if (allowReuseFallback && waWindowRef.current && !waWindowRef.current.closed) {
        try {
          waWindowRef.current.location.href = waUrl;
          waWindowRef.current.focus?.();
          return true;
        } catch {
          // Ignore
        }
      }

      return false;
    },
    []
  );

  const prepareAndCachePdf = useCallback(
    async (item: DispatchQueueItem): Promise<PreparedPdfPayload | null> => {
      if (!onDispatchPreparePdf) return null;
      const cached = preparedPdfCacheRef.current.get(item.id);
      if (cached) {
        return cached;
      }
      const res = await onDispatchPreparePdf(item);
      if (res) {
        preparedPdfCacheRef.current.set(item.id, res);
      }
      return res;
    },
    [onDispatchPreparePdf]
  );

  // Dispatch single item in Auto queue
  const dispatchSingleItem = useCallback(
    async (index: number): Promise<boolean> => {
      if (index < 0 || index >= queueRef.current.length) return false;
      const item = queueRef.current[index];
      let messageToSend = item.message;
      let freshBlankWin: Window | null = null;

      if (onDispatchPreparePdf) {
        // Claim/open tab synchronously on user gesture before awaiting async PDF generation (Web only)
        if (!isCapacitorNativeApp() && (!waWindowRef.current || waWindowRef.current.closed)) {
          try {
            freshBlankWin = window.open('about:blank', 'wa_auto_dispatcher_tab');
            if (freshBlankWin) {
              waWindowRef.current = freshBlankWin;
            }
          } catch {
            // Ignore popup restriction here; handled below
          }
        }

        try {
          setPreparingItemId(item.id);
          const pdfRes = await prepareAndCachePdf(item);
          if (pdfRes) {
            messageToSend = `${item.message}\n\n📎 مرفق تقرير الطالب PDF: ${pdfRes.fileName}`;
            setPdfNotice(
              pdfRes.savedFolderName
                ? `تم حفظ "${pdfRes.fileName}" في مجلد "${pdfRes.savedFolderName}" وفتح شات ولي الأمر.`
                : `تم تجهيز وتنزيل "${pdfRes.fileName}" وفتح شات ولي الأمر.`
            );
          }
        } finally {
          setPreparingItemId(null);
        }
      }

      const opened = await openWhatsAppTarget(item.phone, messageToSend, true);
      if (!opened) {
        if (freshBlankWin && !freshBlankWin.closed) {
          try {
            freshBlankWin.close();
          } catch {
            // Ignore
          }
        }
        return false;
      }

      leftToWhatsAppRef.current = true;
      setJustReturned(false);

      const updated = queueRef.current.map((q, i) =>
        i === index ? { ...q, status: 'opened' as const } : q
      );
      queueRef.current = updated;
      setQueue(updated);
      notifyParent(updated);

      // Log asynchronously without delaying UI transition
      logWhatsAppMessage({
        recipient_name: item.recipientName,
        phone_number: item.phone,
        message_type: messageType,
        message_content: messageToSend,
        status: 'opened_in_whatsapp',
      }).catch((err) => console.warn('WhatsApp log failed:', err));

      return true;
    },
    [messageType, notifyParent, onDispatchPreparePdf, openWhatsAppTarget, prepareAndCachePdf]
  );

  // Dispatch single item in Manual queue
  const dispatchManualItem = async (itemId: string | number) => {
    const item = manualQueueRef.current.find((m) => m.id === itemId);
    if (!item) return;

    let messageToSend = item.message;
    let freshBlankWin: Window | null = null;

    if (onDispatchPreparePdf) {
      if (!isCapacitorNativeApp() && (!waWindowRef.current || waWindowRef.current.closed)) {
        try {
          freshBlankWin = window.open('about:blank', 'wa_auto_dispatcher_tab');
          if (freshBlankWin) {
            waWindowRef.current = freshBlankWin;
          }
        } catch {
          // Ignore
        }
      }

      try {
        setPreparingItemId(item.id);
        const pdfRes = await prepareAndCachePdf(item);
        if (pdfRes) {
          messageToSend = `${item.message}\n\n📎 مرفق تقرير الطالب PDF: ${pdfRes.fileName}`;
          setPdfNotice(
            pdfRes.savedFolderName
              ? `تم حفظ "${pdfRes.fileName}" في مجلد "${pdfRes.savedFolderName}" وفتح شات ولي الأمر.`
              : `تم تجهيز وتنزيل "${pdfRes.fileName}" وفتح شات ولي الأمر.`
          );
        }
      } finally {
        setPreparingItemId(null);
      }
    }

    const opened = await openWhatsAppTarget(item.phone, messageToSend, true);
    if (!opened && freshBlankWin && !freshBlankWin.closed) {
      try {
        freshBlankWin.close();
      } catch {
        // Ignore
      }
    }

    await logWhatsAppMessage({
      recipient_name: item.recipientName,
      phone_number: item.phone,
      message_type: messageType,
      message_content: messageToSend,
      status: 'opened_in_whatsapp',
    });

    sound.playEvent('whatsapp_send');

    const updatedManual = manualQueueRef.current.map((m) =>
      m.id === itemId ? { ...m, status: 'opened' as const } : m
    );
    manualQueueRef.current = updatedManual;
    setManualQueue(updatedManual);
  };

  // Optional native OS file share for PDF reports (e.g. Android Share Sheet directly into WhatsApp)
  const handleNativeSharePdfItem = async (item: DispatchQueueItem, isAutoQueue: boolean) => {
    if (!onDispatchPreparePdf) return;
    try {
      setPreparingItemId(item.id);
      const pdfRes = await prepareAndCachePdf(item);
      if (!pdfRes) return;

      if (
        typeof navigator.share === 'function' &&
        (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [pdfRes.file] }))
      ) {
        await navigator.share({
          files: [pdfRes.file],
          title: pdfRes.fileName,
          text: item.message,
        });
        sound.playEvent('whatsapp_send');
        setPdfNotice(`تمت مشاركة ملف "${pdfRes.fileName}" بنجاح.`);

        await logWhatsAppMessage({
          recipient_name: item.recipientName,
          phone_number: item.phone,
          message_type: messageType,
          message_content: `${item.message}\n[مشاركة ملف PDF: ${pdfRes.fileName}]`,
          status: 'opened_in_whatsapp',
        });

        if (isAutoQueue) {
          const updated = queueRef.current.map((q) =>
            q.id === item.id ? { ...q, status: 'opened' as const } : q
          );
          queueRef.current = updated;
          setQueue(updated);
          notifyParent(updated);
        } else {
          const updatedManual = manualQueueRef.current.map((m) =>
            m.id === item.id ? { ...m, status: 'opened' as const } : m
          );
          manualQueueRef.current = updatedManual;
          setManualQueue(updatedManual);
        }
      } else {
        setPdfNotice(`تم تجهيز وحفظ ملف "${pdfRes.fileName}" على جهازك لإرفاقه بالمحادثة.`);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Native PDF share fallback:', err);
      }
    } finally {
      setPreparingItemId(null);
    }
  };

  const handleToggleConfirmManual = async (itemId: string | number) => {
    const item = manualQueueRef.current.find((m) => m.id === itemId);
    if (!item) return;
    const newStatus: 'opened' | 'confirmed' = item.status === 'confirmed' ? 'opened' : 'confirmed';

    await logWhatsAppMessage({
      recipient_name: item.recipientName,
      phone_number: item.phone,
      message_type: messageType,
      message_content: item.message,
      status: newStatus === 'confirmed' ? 'confirmed_sent' : 'opened_in_whatsapp',
    });

    const updatedManual: DispatchQueueItem[] = manualQueueRef.current.map((m) =>
      m.id === itemId ? { ...m, status: newStatus } : m
    );
    manualQueueRef.current = updatedManual;
    setManualQueue(updatedManual);
  };

  const getNextPendingIndex = useCallback((fromIndex: number, currentQueue: DispatchQueueItem[]) => {
    for (let i = fromIndex; i < currentQueue.length; i++) {
      if (currentQueue[i].status === 'pending') {
        return i;
      }
    }
    return -1;
  }, []);

  // Detect return from WhatsApp so the prepared next-chat card highlights immediately
  useEffect(() => {
    const handleReturnFromWhatsApp = () => {
      if (!isOpen || dispatchMode !== 'auto' || !isRunningRef.current) {
        return;
      }
      if (leftToWhatsAppRef.current) {
        leftToWhatsAppRef.current = false;
        setJustReturned(true);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleReturnFromWhatsApp();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleReturnFromWhatsApp);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleReturnFromWhatsApp);
    };
  }, [dispatchMode, isOpen]);

  const dispatchIndexAndPrepareNext = useCallback(
    async (indexToOpen: number) => {
      setBannerNotice(null);
      const opened = await dispatchSingleItem(indexToOpen);

      if (!opened) {
        setBannerNotice(
          'حظر المتصفح فتح نافذة واتساب. يرجى السماح بالنوافذ المنبثقة لهذا الموقع ثم الضغط على الزر مرة أخرى.'
        );
        return;
      }

      const upcomingIdx = getNextPendingIndex(indexToOpen + 1, queueRef.current);
      if (upcomingIdx === -1) {
        isRunningRef.current = false;
        currentIndexRef.current = -1;
        leftToWhatsAppRef.current = false;
        setIsRunning(false);
        setIsCompleted(true);
        setCurrentIndex(-1);
        setJustReturned(false);
        sound.playEvent('auto_message_done');
      } else {
        sound.playEvent('whatsapp_send');
        isRunningRef.current = true;
        currentIndexRef.current = upcomingIdx;
        setIsRunning(true);
        setIsCompleted(false);
        setCurrentIndex(upcomingIdx);
      }
    },
    [dispatchSingleItem, getNextPendingIndex]
  );

  const handleStartAutomation = async () => {
    setBannerNotice(null);
    const firstIdx = getNextPendingIndex(0, queueRef.current);
    if (firstIdx === -1) {
      setBannerNotice('تم فتح أو إرسال جميع الرسائل في القائمة بالفعل.');
      return;
    }

    await dispatchIndexAndPrepareNext(firstIdx);
  };

  const handleSendPreparedNext = useCallback(async () => {
    const idx = currentIndexRef.current;
    if (idx < 0 || idx >= queueRef.current.length) return;
    await dispatchIndexAndPrepareNext(idx);
  }, [dispatchIndexAndPrepareNext]);

  const handleSkipCurrent = useCallback(() => {
    const idx = currentIndexRef.current;
    if (idx < 0) return;
    const nextAfter = getNextPendingIndex(idx + 1, queueRef.current);
    if (nextAfter !== -1) {
      currentIndexRef.current = nextAfter;
      setCurrentIndex(nextAfter);
      setJustReturned(false);
      setBannerNotice(null);
    } else {
      isRunningRef.current = false;
      currentIndexRef.current = -1;
      leftToWhatsAppRef.current = false;
      setIsRunning(false);
      setCurrentIndex(-1);
      setJustReturned(false);
      setBannerNotice('تم الوصول إلى نهاية القائمة.');
    }
  }, [getNextPendingIndex]);

  const handleStop = () => {
    leftToWhatsAppRef.current = false;
    isRunningRef.current = false;
    currentIndexRef.current = -1;
    setIsRunning(false);
    setCurrentIndex(-1);
    setJustReturned(false);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen || !isRunning || dispatchMode !== 'auto') return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;

      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        handleSendPreparedNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isRunning, dispatchMode, handleSendPreparedNext]);

  const handleToggleConfirm = async (index: number) => {
    const item = queueRef.current[index];
    const newStatus: 'opened' | 'confirmed' = item.status === 'confirmed' ? 'opened' : 'confirmed';

    await logWhatsAppMessage({
      recipient_name: item.recipientName,
      phone_number: item.phone,
      message_type: messageType,
      message_content: item.message,
      status: newStatus === 'confirmed' ? 'confirmed_sent' : 'opened_in_whatsapp',
    });

    const updated: DispatchQueueItem[] = queueRef.current.map((q, i) =>
      i === index ? { ...q, status: newStatus } : q
    );
    queueRef.current = updated;
    setQueue(updated);
    notifyParent(updated);
  };

  if (!isOpen) return null;

  const activeList = dispatchMode === 'manual' ? displayedManualItems : queue;
  const openedCount = activeList.filter((i) => i.status === 'opened' || i.status === 'confirmed').length;
  const totalCount = activeList.length;
  const currentItem = currentIndex >= 0 ? queue[currentIndex] : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-none">
      <div
        className={`relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full ${
          dispatchMode === 'choose' ? 'max-w-sm' : 'max-w-2xl'
        } my-auto max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-right`}
      >
        
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/40">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
              <Send className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                {title}
              </h3>
              {dispatchMode !== 'choose' && (
                <p className="text-xs text-slate-500 font-medium">
                  {dispatchMode === 'manual'
                    ? `وضع الإرسال اليدوي · المعروض: ${totalCount} طالب · تم إنجاز: ${openedCount}`
                    : `${subtitle || `إجمالي الرسائل: ${totalCount} مستلم`} · تم إنجاز: ${openedCount} من ${totalCount}`}
                  {selectedSenderObj && !selectedSenderObj.isAdmin
                    ? ` · المرسل: ${formatDepartmentLabel(selectedSenderObj.departmentName)}`
                    : ''}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              handleStop();
              onClose();
            }}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* STEP 1: SENDER DEPARTMENT & DISPATCH MODE */}
        {dispatchMode === 'choose' && (
          <div className="p-4 space-y-3.5">
            {staffList.length > 0 && (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-200">
                  <Users className="w-3.5 h-3.5 text-teal-600" />
                  <span>القسم المرسل للرسائل (يُكتب في نهاية كل رسالة):</span>
                </label>
                <ModernSelect
                  title="القسم المرسل للرسائل"
                  value={selectedSenderKey}
                  onChange={(val) => handleChangeSenderDepartment(val)}
                  triggerClassName="border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-900 font-extrabold"
                  options={[
                    ...staffList.map((member) => ({
                      value: `staff_${member.id}`,
                      label: `${formatDepartmentLabel(member.department)} (${member.member_name})`,
                    })),
                    ...(getEffectiveSenderDepartment()?.isAdmin
                      ? [{ value: 'admin_default', label: 'الإدارة الرئيسية (المستر)' }]
                      : []),
                  ]}
                />
                {selectedSenderObj && !selectedSenderObj.isAdmin && (
                  <p className="text-[11px] font-bold text-teal-700 dark:text-teal-400 leading-relaxed">
                    التوقيع المعتمد: {buildDepartmentClosing(selectedSenderObj)}
                    {selectedSenderObj.phone?.trim()
                      ? ` · لأي استفسار تواصل مع الرقم : ${selectedSenderObj.phone.trim()}`
                      : ''}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setDispatchMode('manual');
                  setManualGroupFilter('all');
                }}
                className="flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-2xl border-2 border-teal-200 dark:border-teal-800 bg-teal-50/60 dark:bg-teal-950/30 hover:border-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-center transition active:scale-[0.98]"
              >
                <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-sm">
                  <Hand className="w-4 h-4" />
                </div>
                <span className="text-sm font-black text-slate-900 dark:text-white">
                  إرسال يدوي
                </span>
              </button>

              <button
                type="button"
                disabled={queue.length === 0}
                onClick={() => setDispatchMode('auto')}
                className="flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-2xl border-2 border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 hover:border-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 disabled:opacity-40 disabled:cursor-not-allowed text-center transition active:scale-[0.98]"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
                  <Zap className="w-4 h-4" />
                </div>
                <span className="text-sm font-black text-slate-900 dark:text-white">
                  إرسال تلقائي
                </span>
              </button>
            </div>
          </div>
        )}

        {/* MANUAL DISPATCH VIEW */}
        {dispatchMode === 'manual' && (
          <>
            {/* Group Selection Dropdown Box */}
            <div className="shrink-0 p-4 bg-slate-50/90 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <ModernSelect
                title="تحديد المجموعة للإرسال اليدوي"
                value={manualGroupFilter}
                onChange={(val) => setManualGroupFilter(val)}
                triggerClassName="border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-900 py-2.5 font-extrabold"
                options={[
                  {
                    value: 'all',
                    label: `إرسال يدوي لكل المجموعات (${manualQueue.length} طالب)`,
                  },
                  ...groupOptions.map((grp) => ({
                    value: String(grp.id),
                    label: `${grp.name} (${grp.count} طالب)`,
                  })),
                ]}
              />

              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                <span>
                  {manualGroupFilter === 'all'
                    ? `يتم الآن عرض جميع الطلبة عبر كل المجموعات (${displayedManualItems.length} طالب)`
                    : `يتم الآن عرض طلاب المجموعة المحددة فقط (${displayedManualItems.length} طالب)`}
                </span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  تم فتح/إرسال: {openedCount}
                </span>
              </div>

              {onDispatchPreparePdf && pdfNotice && (
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-[11px] font-bold flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                    <span>{pdfNotice}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setPdfNotice(null)}
                    className="text-[10px] underline shrink-0"
                  >
                    إخفاء
                  </button>
                </div>
              )}
            </div>

            {/* Manual Students List */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-2.5">
              {displayedManualItems.length === 0 ? (
                <div className="p-8 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500">
                  لا يوجد طلاب بأرقام واتساب مسجلة في هذه المجموعة حالياً.
                </div>
              ) : (
                displayedManualItems.map((item) => {
                  const isOpened = item.status === 'opened';
                  const isConfirmed = item.status === 'confirmed';
                  const isExpanded = expandedIndex === item.id;

                  return (
                    <div
                      key={`${item.groupId || 'g'}-${item.id}`}
                      className={`p-3.5 rounded-2xl border transition ${
                        isConfirmed
                          ? 'border-teal-200 dark:border-teal-900 bg-teal-50/30 dark:bg-teal-950/20'
                          : isOpened
                          ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/30 dark:bg-emerald-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold text-slate-900 dark:text-white truncate">
                              {item.recipientName}
                            </span>
                            {item.studentCode && (
                              <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                                #{item.studentCode}
                              </span>
                            )}
                            {item.groupName && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                                {item.groupName}
                              </span>
                            )}
                            {item.todayStatusLabel && (
                              <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-[10px] font-bold">
                                {item.todayStatusLabel}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3 mt-1">
                            <span className="text-[11px] text-slate-400 font-mono" dir="ltr">
                              {item.phone}
                            </span>
                            <button
                              type="button"
                              onClick={() => setExpandedIndex(isExpanded ? null : item.id)}
                              className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                            >
                              <span>عرض نص الرسالة</span>
                              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-1.5">
                          {onDispatchPreparePdf && canShareNativeFiles && (
                            <button
                              type="button"
                              disabled={preparingItemId === item.id}
                              onClick={() => handleNativeSharePdfItem(item, false)}
                              title="مشاركة ملف التقرير PDF مباشرة"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-bold text-sky-800 bg-sky-100 hover:bg-sky-200 dark:bg-sky-950 dark:text-sky-300 disabled:opacity-50 transition"
                            >
                              {preparingItemId === item.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Share2 className="w-3 h-3" />
                              )}
                              <span className="hidden sm:inline">مشاركة PDF</span>
                            </button>
                          )}

                          {isConfirmed ? (
                            <button
                              type="button"
                              onClick={() => handleToggleConfirmManual(item.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 dark:bg-emerald-900/60 dark:text-emerald-200 px-2.5 py-1.5 rounded-xl hover:bg-emerald-200 transition"
                            >
                              <Check className="w-3 h-3 stroke-[3]" />
                              <span>تم الإرسال</span>
                            </button>
                          ) : isOpened ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={preparingItemId === item.id}
                                onClick={() => dispatchManualItem(item.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 disabled:opacity-50 transition"
                              >
                                {preparingItemId === item.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <ExternalLink className="w-3 h-3" />
                                )}
                                <span>إعادة فتح</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleConfirmManual(item.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold transition"
                              >
                                تأكيد
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={preparingItemId === item.id}
                              onClick={() => dispatchManualItem(item.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 transition active:scale-95"
                            >
                              {preparingItemId === item.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Send className="w-3 h-3" />
                              )}
                              <span>
                                {preparingItemId === item.id
                                  ? 'تجهيز PDF...'
                                  : onDispatchPreparePdf
                                  ? 'إرسال PDF يدوياً'
                                  : 'إرسال يدوي'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300 font-mono whitespace-pre-wrap">
                          {item.message}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* AUTO DISPATCH VIEW */}
        {dispatchMode === 'auto' && (
          <>
            {bannerNotice && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2 text-amber-900 dark:text-amber-200 text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{bannerNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setBannerNotice(null)}
                  className="text-[11px] underline"
                >
                  إغلاق
                </button>
              </div>
            )}

            {onDispatchPreparePdf && pdfNotice && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2 text-emerald-900 dark:text-emerald-200 text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  <FileText className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{pdfNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setPdfNotice(null)}
                  className="text-[11px] underline shrink-0"
                >
                  إخفاء
                </button>
              </div>
            )}

            {/* Completed Banner */}
            {isCompleted && (
              <div className="p-3.5 bg-emerald-100 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-3 text-emerald-900 dark:text-emerald-200 text-xs font-bold animate-in fade-in">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>تم الانتهاء بنجاح من فتح ونقل كافة الرسائل للمستلمين!</span>
                </div>
                <button
                  onClick={() => setIsCompleted(false)}
                  className="text-[11px] underline hover:no-underline text-emerald-800 dark:text-emerald-300"
                >
                  إخفاء الإشعار
                </button>
              </div>
            )}

            {/* Sequential Dispatch Controls */}
            <div className="p-4 bg-slate-50/90 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 space-y-3">
              {!isRunning ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={preparingItemId !== null}
                    onClick={handleStartAutomation}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-xs sm:text-sm font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm disabled:opacity-60 transition active:scale-95"
                  >
                    {preparingItemId !== null ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-white" />
                    )}
                    <span>
                      {preparingItemId !== null
                        ? 'جاري تجهيز التقرير PDF...'
                        : openedCount > 0
                        ? `متابعة الإرسال للشات التالي (${totalCount - openedCount} متبقي)`
                        : `بدء الإرسال وفتح الشات الأول (${totalCount - openedCount} متبقي)`}
                    </span>
                  </button>

                  {openedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const reset = queueRef.current.map((q) => ({ ...q, status: 'pending' as const }));
                        queueRef.current = reset;
                        setQueue(reset);
                        notifyParent(reset);
                        setIsCompleted(false);
                        setBannerNotice(null);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة تعيين القائمة</span>
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className={`p-3.5 rounded-2xl border space-y-3 transition ${
                    justReturned
                      ? 'bg-emerald-100/90 dark:bg-emerald-950/70 border-emerald-500 ring-2 ring-emerald-500/40'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {justReturned
                            ? 'مرحباً بعودتك! الشات التالي مجهز وجاهز للإرسال الآن:'
                            : 'الشات التالي مجهز وجاهز فور عودتك من واتساب:'}
                        </span>
                      </div>
                      {currentItem && (
                        <>
                          <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                            {currentItem.recipientName}{' '}
                            {currentItem.studentCode ? (
                              <span className="text-xs font-bold text-teal-700 dark:text-teal-400">
                                #{currentItem.studentCode}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2">
                            <span className="font-mono" dir="ltr">
                              {currentItem.phone}
                            </span>
                            <span>•</span>
                            <span>
                              الشات {currentIndex + 1} من {totalCount}
                            </span>
                          </div>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={handleStop}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-red-700 bg-red-100 hover:bg-red-200 transition"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>إنهاء</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={preparingItemId !== null}
                      onClick={handleSendPreparedNext}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-black text-white bg-emerald-600 hover:bg-emerald-700 shadow-md disabled:opacity-60 transition active:scale-[0.98]"
                    >
                      {preparingItemId !== null ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      <span>
                        {preparingItemId !== null
                          ? 'جاري تجهيز ملف PDF...'
                          : `إرسال الشات التالي الآن${
                              currentItem ? `: ${currentItem.recipientName}` : ''
                            }`}
                      </span>
                    </button>

                    {onDispatchPreparePdf && canShareNativeFiles && currentItem && (
                      <button
                        type="button"
                        disabled={preparingItemId !== null}
                        onClick={() => handleNativeSharePdfItem(currentItem, true)}
                        className="inline-flex items-center gap-1 px-3 py-3 rounded-xl text-xs font-bold text-sky-800 bg-sky-100 hover:bg-sky-200 dark:bg-sky-950 dark:text-sky-200 disabled:opacity-50 transition"
                        title="مشاركة ملف PDF عبر نافذة المشاركة"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>مشاركة PDF</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleSkipCurrent}
                      className="inline-flex items-center gap-1 px-3 py-3 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                      title="تخطي هذا المستلم وتجهيز الذي يليه"
                    >
                      <FastForward className="w-3.5 h-3.5" />
                      <span>تخطي</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Auto Recipients List */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-2.5">
              {queue.map((item, idx) => {
                const isCurrent = isRunning && currentIndex === idx;
                const isOpened = item.status === 'opened';
                const isConfirmed = item.status === 'confirmed';
                const isExpanded = expandedIndex === idx;

                return (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-2xl border transition ${
                      isCurrent
                        ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/40 ring-2 ring-emerald-500/30'
                        : isConfirmed
                        ? 'border-teal-200 dark:border-teal-900 bg-teal-50/30 dark:bg-teal-950/20'
                        : isOpened
                        ? 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900 dark:text-white truncate">
                            {item.recipientName}
                          </span>
                          {item.studentCode && (
                            <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                              #{item.studentCode}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400 font-mono" dir="ltr">
                            ({item.phone})
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setExpandedIndex(isExpanded ? null : idx)}
                          className="mt-1 flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        >
                          <span>نص الرسالة المجهزة</span>
                          {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      </div>

                      <div className="shrink-0 flex items-center gap-1.5">
                        {isConfirmed ? (
                          <button
                            type="button"
                            onClick={() => handleToggleConfirm(idx)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 dark:bg-emerald-900/60 dark:text-emerald-200 px-2.5 py-1.5 rounded-xl hover:bg-emerald-200 transition"
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                            <span>تم التأكيد</span>
                          </button>
                        ) : isOpened ? (
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-1 rounded-lg">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>تم الفتح بالشات</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleConfirm(idx)}
                              className="px-2.5 py-1.5 rounded-xl bg-teal-100 hover:bg-teal-200 dark:bg-teal-900/50 text-teal-800 dark:text-teal-200 text-[11px] font-bold transition"
                            >
                              تأكيد
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={preparingItemId === item.id}
                            onClick={() => {
                              if (isRunning && idx === currentIndex) {
                                dispatchIndexAndPrepareNext(idx);
                              } else {
                                dispatchSingleItem(idx);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 transition active:scale-95"
                          >
                            {preparingItemId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Send className="w-3 h-3" />
                            )}
                            <span>{preparingItemId === item.id ? 'تجهيز PDF...' : 'فتح الشات'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300 font-mono whitespace-pre-wrap">
                        {item.message}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Sticky Footer (shown only inside manual/auto views) */}
        {dispatchMode !== 'choose' && (
          <div className="shrink-0 sticky bottom-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shadow-sm text-xs">
            <span className="text-slate-500">
              {dispatchMode === 'manual'
                ? 'اختر المجموعة من القائمة أعلاه أو أرسل يدوياً لكل المجموعات.'
                : isRunning
                ? 'أرسل الرسالة في واتساب ثم ارجع هنا لتجد الشات التالي مجهزاً للإرسال فوراً.'
                : 'اضغط "بدء الإرسال وفتح الشات الأول" وسيتم تجهيز كل شات تالٍ تلقائياً عند عودتك.'}
            </span>
            <button
              type="button"
              onClick={() => {
                handleStop();
                onClose();
              }}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              إغلاق النافذة
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
