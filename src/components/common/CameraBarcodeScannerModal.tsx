import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  X,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Volume2,
  Users,
  Zap,
  ZapOff,
  Upload,
  Lock,
  Image as ImageIcon,
  ShieldCheck,
  Focus,
  Settings,
} from 'lucide-react';
import {
  Html5Qrcode,
  Html5QrcodeScannerState,
  Html5QrcodeSupportedFormats,
} from 'html5-qrcode';
import { Student } from '../../types';
import {
  recordSingleAttendance,
  getExistingAttendanceRecord,
  getWeeklyProgressForStudents,
  formatEnglishTime,
} from '../../services/dataService';
import { sound } from '../../services/soundService';
import { isCapacitorNativeApp } from '../../services/nativeStorage';
import { openNativeAppSettings } from '../../services/nativeExternalLauncher';
import { NumericInput } from './NumericInput';
import { ModernSelect } from './ModernSelect';
import { canShowWordRecitation } from '../../constants/subjects';
import {
  DEFAULT_ATTENDANCE_FLAGS,
  composeAttendanceNotes,
} from '../../constants/attendanceNotes';

const FRONT_CAMERA_KEYWORDS = ['front', 'user', 'selfie', 'facetime', 'أمامية', 'امامية', 'سيلفي'];
const REAR_CAMERA_KEYWORDS = ['back', 'rear', 'environment', 'خلفية', 'خلفيه'];

function isFrontCameraLabel(label?: string | null): boolean {
  if (!label) return false;
  const lower = label.toLowerCase();
  if (REAR_CAMERA_KEYWORDS.some((kw) => lower.includes(kw))) return false;
  return FRONT_CAMERA_KEYWORDS.some((kw) => lower.includes(kw));
}

function detectIsFrontCamera(
  activeScanner?: Html5Qrcode | null,
  availableCameras?: { id: string; label: string }[],
  fallbackCameraId?: string
): boolean {
  try {
    const settings = activeScanner?.getRunningTrackSettings?.();
    if (settings?.facingMode === 'user') return true;
    if (settings?.facingMode === 'environment') return false;

    const deviceId = settings?.deviceId || fallbackCameraId || '';
    if (deviceId && availableCameras?.length) {
      const matched = availableCameras.find((cam) => cam.id === deviceId);
      if (matched) return isFrontCameraLabel(matched.label);
    }
  } catch {
    // Default safely to non-mirrored if camera metadata cannot be read
  }

  try {
    const videoEl = document.querySelector(
      '#reader-camera-barcode-stream video'
    ) as HTMLVideoElement | null;
    const stream = videoEl?.srcObject as MediaStream | null;
    const trackLabel = stream?.getVideoTracks?.()[0]?.label;
    if (trackLabel) return isFrontCameraLabel(trackLabel);
  } catch {
    // Ignore track inspection failures
  }

  return false;
}

interface CameraBarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  groupId: number;
  groupName: string;
  groupSubject?: string;
  centerId: number;
  centerName?: string;
  lessonDate: string;
  studentsInGroup: Student[];
  allActiveStudents?: Student[];
  onAttendanceUpdated: () => void;
}

interface CameraVerificationState {
  status: 'idle' | 'verifying' | 'verified' | 'warning';
  resolution?: string;
  fps?: string;
  hasAutofocus: boolean;
  hasTorch: boolean;
  message: string;
}

export const CameraBarcodeScannerModal: React.FC<CameraBarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  groupId,
  groupName,
  groupSubject,
  centerId,
  centerName,
  lessonDate,
  studentsInGroup,
  allActiveStudents,
  onAttendanceUpdated,
}) => {
  const [cameraActive, setCameraActive] = useState(false);
  const [isFrontCamera, setIsFrontCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isPermissionDenied, setIsPermissionDenied] = useState(false);
  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [verification, setVerification] = useState<CameraVerificationState>({
    status: 'idle',
    hasAutofocus: false,
    hasTorch: false,
    message: 'جاهز لبدء المسح',
  });

  // Manual code entry fallback inside modal
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [isScanningFile, setIsScanningFile] = useState(false);

  const [lastScannedResult, setLastScannedResult] = useState<{
    success: boolean;
    studentName?: string;
    studentCode?: number;
    message: string;
    time: string;
  } | null>(null);

  const [sessionScannedCount, setSessionScannedCount] = useState(0);
  const [sessionHistory, setSessionHistory] = useState<
    { code: number; name: string; time: string }[]
  >([]);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isMountedRef = useRef(true);
  const launchSeqRef = useRef(0);
  const transitionChainRef = useRef<Promise<void>>(Promise.resolve());
  const isProcessingScanRef = useRef(false);
  const lastScannedCodeRef = useRef<{ code: string; timestamp: number }>({
    code: '',
    timestamp: 0,
  });

  const READER_ELEMENT_ID = 'reader-camera-barcode-stream';
  const FILE_READER_ELEMENT_ID = 'reader-barcode-file-temp';
  const PREFERRED_CAMERA_KEY = 'al_edara_preferred_camera_id';
  const handleCodeDetectedRef = useRef<(rawCode: string) => void>(() => {});

  const enqueueScannerOp = (op: () => Promise<void>): Promise<void> => {
    const next = transitionChainRef.current.then(op, op);
    transitionChainRef.current = next.catch(() => {});
    return next;
  };

  const stopScannerImmediate = async () => {
    setTorchOn(false);
    const current = scannerRef.current;
    scannerRef.current = null;
    if (current) {
      try {
        if (current.isScanning) {
          await current.stop();
        }
      } catch (e) {
        console.warn('Error stopping scanner instance:', e);
      }
      try {
        current.clear();
      } catch {
        // Ignore clear errors if DOM already unmounted
      }
    }
    if (isMountedRef.current) {
      setCameraActive(false);
      setIsFrontCamera(false);
    }
  };

  const stopScanner = () => enqueueScannerOp(stopScannerImmediate);

  const enumerateVideoInputsSafely = async (activeScanner?: Html5Qrcode | null) => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices
        .filter((d) => d.kind === 'videoinput' && d.deviceId)
        .map((d, idx) => ({
          id: d.deviceId,
          label: d.label || `كاميرا ${idx + 1}`,
        }));

      if (!isMountedRef.current || videoInputs.length === 0) return;
      setCameras(videoInputs);

      let activeDeviceId = '';
      try {
        const settings = activeScanner?.getRunningTrackSettings?.();
        if (settings?.deviceId) activeDeviceId = settings.deviceId;
      } catch {
        // Ignore settings read failure
      }

      if (activeDeviceId && videoInputs.some((d) => d.id === activeDeviceId)) {
        setSelectedCameraId(activeDeviceId);
        setIsFrontCamera(detectIsFrontCamera(activeScanner, videoInputs, activeDeviceId));
      } else {
        const backCam = videoInputs.find((d) => {
          const lbl = d.label.toLowerCase();
          return (
            lbl.includes('back') ||
            lbl.includes('rear') ||
            lbl.includes('environment') ||
            lbl.includes('خلفية')
          );
        });
        const pickedId = backCam ? backCam.id : videoInputs[0].id;
        setSelectedCameraId(pickedId);
        setIsFrontCamera(detectIsFrontCamera(activeScanner, videoInputs, pickedId));
      }
    } catch {
      // Ignore enumerateDevices errors
    }
  };

  const ensureVideoStreamPlaying = async (qrScanner: Html5Qrcode) => {
    try {
      if (qrScanner.getState() === Html5QrcodeScannerState.PAUSED) {
        qrScanner.resume();
      }
    } catch {
      // Ignore resume error if state is transitioning
    }

    const videoEl = document.querySelector(
      `#${READER_ELEMENT_ID} video`
    ) as HTMLVideoElement | null;
    if (videoEl) {
      videoEl.autoplay = true;
      videoEl.playsInline = true;
      videoEl.muted = true;
      videoEl.setAttribute('autoplay', 'true');
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('muted', 'true');
      if (videoEl.paused) {
        try {
          await videoEl.play();
        } catch {
          // Ignore autoplay restriction error if already handled
        }
      }
    }
    return videoEl;
  };

  const verifyAndStabilizeCamera = async (qrScanner: Html5Qrcode, seq: number) => {
    if (!isMountedRef.current || launchSeqRef.current !== seq) return;

    setVerification({
      status: 'verifying',
      hasAutofocus: false,
      hasTorch: false,
      message: 'جاري تشغيل البث المباشر والتحقق من التركيز...',
    });

    let hasAutofocus = false;
    let hasTorch = false;
    let settingsResolution = '';
    let settingsFps = '';

    // Ensure video element starts playing immediately without stalling in paused state
    await ensureVideoStreamPlaying(qrScanner);

    try {
      const capabilities = qrScanner.getRunningTrackCameraCapabilities();
      if (capabilities?.torchFeature()?.isSupported()) {
        hasTorch = true;
      }

      const rawCaps = qrScanner.getRunningTrackCapabilities() as MediaTrackCapabilities & {
        focusMode?: string[];
      };
      const rawSettings = qrScanner.getRunningTrackSettings() as MediaTrackSettings & {
        focusMode?: string;
      };

      if (Array.isArray(rawCaps?.focusMode) && rawCaps.focusMode.includes('continuous')) {
        hasAutofocus = true;
        // Only apply continuous focus if the device didn't already default to it,
        // avoiding an unnecessary sensor pipeline reset that can stall Android video frames.
        if (rawSettings?.focusMode && rawSettings.focusMode !== 'continuous') {
          try {
            await qrScanner.applyVideoConstraints({
              advanced: [{ focusMode: 'continuous' }],
            } as unknown as MediaTrackConstraints);
          } catch {
            // Device does not allow runtime focusMode override
          }
        }
      }
    } catch {
      // Capabilities API not exposed on this browser
    }

    // Wait up to 1.8s (checking every 80ms) for live non-zero frames and auto-resume if paused
    let videoWidth = 0;
    let videoHeight = 0;
    for (let attempt = 0; attempt < 22; attempt++) {
      if (!isMountedRef.current || launchSeqRef.current !== seq) return;
      const videoEl = await ensureVideoStreamPlaying(qrScanner);
      if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
        videoWidth = videoEl.videoWidth;
        videoHeight = videoEl.videoHeight;
        break;
      }
      await new Promise((r) => window.setTimeout(r, 80));
    }

    try {
      const trackSettings = qrScanner.getRunningTrackSettings();
      if (!videoWidth && trackSettings?.width) videoWidth = trackSettings.width;
      if (!videoHeight && trackSettings?.height) videoHeight = trackSettings.height;
      if (videoWidth && videoHeight) {
        settingsResolution = `${videoWidth}×${videoHeight}`;
      }
      if (trackSettings?.frameRate) {
        settingsFps = `${Math.round(trackSettings.frameRate)} إطار/ث`;
      }
    } catch {
      // Ignore settings read failure
    }

    if (!isMountedRef.current || launchSeqRef.current !== seq) return;

    if (videoWidth > 0 && videoHeight > 0) {
      setVerification({
        status: 'verified',
        resolution: settingsResolution,
        fps: settingsFps,
        hasAutofocus,
        hasTorch,
        message: [
          'تم التحقق من الكاميرا ✓',
          settingsResolution ? `الدقة ${settingsResolution}` : '',
          hasAutofocus ? 'تركيز تلقائي مستقر' : 'بث مباشر جاهز',
        ]
          .filter(Boolean)
          .join(' · '),
      });
    } else {
      setVerification({
        status: 'warning',
        hasAutofocus,
        hasTorch,
        message: 'الكاميرا متصلة — اضغط تثبيت الفوكس إذا لم تظهر الصورة.',
      });
    }
  };

  const launchCamera = (cameraIdOrFacing: string | { facingMode: string }) => {
    const seq = ++launchSeqRef.current;

    return enqueueScannerOp(async () => {
      if (!isMountedRef.current || launchSeqRef.current !== seq) return;

      setIsStartingCamera(true);
      setCameraError(null);
      setIsPermissionDenied(false);
      await stopScannerImmediate();

      if (!isMountedRef.current || launchSeqRef.current !== seq) return;

      const readerNode = document.getElementById(READER_ELEMENT_ID);
      if (!readerNode) return;

      const buildScannerAndStart = async (target: string | { facingMode: string }) => {
        const qrScanner = new Html5Qrcode(READER_ELEMENT_ID, {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.DATA_MATRIX,
          ],
          useBarCodeDetectorIfSupported: true,
          verbose: false,
        });

        scannerRef.current = qrScanner;

        const videoConstraints: MediaTrackConstraints =
          typeof target === 'string'
            ? {
                deviceId: { exact: target },
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 24, max: 30 },
              }
            : {
                facingMode: { ideal: target.facingMode || 'environment' },
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 24, max: 30 },
              };

        await qrScanner.start(
          typeof target === 'string'
            ? target
            : { facingMode: target.facingMode || 'environment' },
          {
            fps: 15,
            disableFlip: true,
            videoConstraints,
          },
          (decodedText) => {
            handleCodeDetectedRef.current(decodedText);
          },
          () => {
            // Silent non-match frame callback
          }
        );

        return qrScanner;
      };

      try {
        let qrScanner: Html5Qrcode;
        try {
          qrScanner = await buildScannerAndStart(cameraIdOrFacing);
        } catch (firstErr) {
          // If a saved deviceId became invalid, immediately fall back to rear facingMode
          if (typeof cameraIdOrFacing === 'string') {
            try {
              localStorage.removeItem(PREFERRED_CAMERA_KEY);
            } catch {
              // Ignore storage error
            }
            await stopScannerImmediate();
            if (!isMountedRef.current || launchSeqRef.current !== seq) return;
            qrScanner = await buildScannerAndStart({ facingMode: 'environment' });
          } else {
            throw firstErr;
          }
        }

        if (!isMountedRef.current || launchSeqRef.current !== seq) {
          await stopScannerImmediate();
          return;
        }

        setCameraActive(true);
        setIsFrontCamera(
          detectIsFrontCamera(
            qrScanner,
            cameras,
            typeof cameraIdOrFacing === 'string' ? cameraIdOrFacing : undefined
          )
        );
        setCameraError(null);
        setIsPermissionDenied(false);

        // Stabilize video element playback & autofocus without calling Html5Qrcode.getCameras()
        // (which would open a second competing getUserMedia stream and stall Android cameras).
        void verifyAndStabilizeCamera(qrScanner, seq);
        void enumerateVideoInputsSafely(qrScanner);
      } catch (e: any) {
        if (!isMountedRef.current || launchSeqRef.current !== seq) return;
        console.warn('Camera launch warning:', e?.message || e);
        const errMsg = e?.message || String(e);
        const isDenied =
          e?.name === 'NotAllowedError' ||
          errMsg.toLowerCase().includes('permission') ||
          errMsg.toLowerCase().includes('denied');

        setIsPermissionDenied(isDenied);
        setCameraError(
          isDenied
            ? isCapacitorNativeApp()
              ? 'تم رفض إذن الكاميرا للتطبيق. يمكنك فتح إعدادات التطبيق لتفعيل إذن الكاميرا.'
              : 'تم رفض إذن الوصول للكاميرا من المتصفح (Permission Denied).'
            : e?.message || 'فشل تشغيل بث الكاميرا. يمكنك استخدام مسح الصورة أو الإدخال اليدوي.'
        );
        setCameraActive(false);
        setVerification({
          status: 'warning',
          hasAutofocus: false,
          hasTorch: false,
          message: 'تعذر التحقق من الكاميرا',
        });
      } finally {
        if (isMountedRef.current && launchSeqRef.current === seq) {
          setIsStartingCamera(false);
        }
      }
    });
  };

  // Initialize camera and scanner immediately when modal opens
  useEffect(() => {
    isMountedRef.current = true;
    if (!isOpen) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setIsPermissionDenied(false);
      setCameraError(
        'المتصفح الحالي لا يدعم الوصول المباشر للكاميرا. يرجى استخدام متصفح حديث أو خيار رفع صورة الباركود أدناه.'
      );
      setIsStartingCamera(false);
      return;
    }

    let savedCameraId = '';
    try {
      savedCameraId = localStorage.getItem(PREFERRED_CAMERA_KEY) || '';
    } catch {
      savedCameraId = '';
    }

    // Launch immediately in a single getUserMedia call (no pre-scan getCameras() delay)
    void launchCamera(savedCameraId || { facingMode: 'environment' });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && scannerRef.current) {
        void ensureVideoStreamPlaying(scannerRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      isMountedRef.current = false;
      launchSeqRef.current++;
      void stopScanner();
    };
  }, [isOpen]);

  // Switch camera (front / back)
  const handleSwitchCamera = async (newCamId: string) => {
    setSelectedCameraId(newCamId);
    try {
      localStorage.setItem(PREFERRED_CAMERA_KEY, newCamId);
    } catch {
      // Ignore storage error
    }
    await launchCamera(newCamId);
  };

  // Refocus / stabilize active camera
  const handleRefocusCamera = async () => {
    const current = scannerRef.current;
    if (current && current.isScanning) {
      await ensureVideoStreamPlaying(current);
      try {
        await current.applyVideoConstraints({
          advanced: [{ focusMode: 'continuous' }],
        } as unknown as MediaTrackConstraints);
        await verifyAndStabilizeCamera(current, launchSeqRef.current);
        return;
      } catch {
        // Fallback to clean restart
      }
    }
    await handleRetryPermission();
  };

  // Toggle flashlight / torch if device supports it
  const handleToggleTorch = async () => {
    const current = scannerRef.current;
    if (!current || !current.isScanning) return;
    const nextState = !torchOn;
    try {
      const torchFeature = current.getRunningTrackCameraCapabilities().torchFeature();
      if (torchFeature.isSupported()) {
        await torchFeature.apply(nextState);
        setTorchOn(nextState);
      }
    } catch (err) {
      console.warn('Could not toggle flashlight:', err);
    }
  };

  // Retry permission request
  const handleRetryPermission = async () => {
    setCameraError(null);
    setIsPermissionDenied(false);
    if (selectedCameraId) {
      await launchCamera(selectedCameraId);
    } else {
      await launchCamera({ facingMode: 'environment' });
    }
  };

  // Scan from photo / image file
  const handleFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    let fileScanner: Html5Qrcode | null = null;
    try {
      setIsScanningFile(true);
      fileScanner = new Html5Qrcode(FILE_READER_ELEMENT_ID, {
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });
      const decodedText = await fileScanner.scanFile(file, false);
      await handleCodeDetected(decodedText);
    } catch {
      sound.playEvent('barcode_error');
      setLastScannedResult({
        success: false,
        message: 'لم يتم العثور على باركود أو رمز QR واضح في الصورة. يرجى تجربة صورة أوضح.',
        time: formatEnglishTime(new Date()),
      });
    } finally {
      if (fileScanner) {
        try {
          fileScanner.clear();
        } catch {
          // Ignore clear error
        }
      }
      setIsScanningFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Handle scanned barcode/QR or manual code
  const handleCodeDetected = async (rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;

    // Prevent concurrent frame handling collisions
    if (isProcessingScanRef.current) return;

    // Debounce duplicate scans within 2.5 seconds
    const now = Date.now();
    if (
      lastScannedCodeRef.current.code === trimmed &&
      now - lastScannedCodeRef.current.timestamp < 2500
    ) {
      return;
    }

    isProcessingScanRef.current = true;
    lastScannedCodeRef.current = { code: trimmed, timestamp: now };

    try {
      // Extract student number from raw string (e.g., "#101" -> 101, "ST-101" -> 101, or plain number)
      const matchDigits = trimmed.match(/\d+/);
      if (!matchDigits) {
        sound.playEvent('barcode_error');
        setLastScannedResult({
          success: false,
          message: `رمز غير صالح: (${trimmed}) لم يتم العثور على أرقام كود الطالب`,
          time: formatEnglishTime(new Date()),
        });
        return;
      }

      const studentCodeNum = parseInt(matchDigits[0], 10);

      // Find student across ALL active students (allow cross-group makeup attendance regardless of primary group)
      const lookupPool =
        allActiveStudents && allActiveStudents.length > 0 ? allActiveStudents : studentsInGroup;
      const matchedStudent = lookupPool.find((s) => s.student_code === studentCodeNum);

      const currentTime = formatEnglishTime(new Date());

      if (matchedStudent) {
        const isMakeupOtherGroup = matchedStudent.group_id !== groupId;
        const allowRecitationNote = canShowWordRecitation(
          groupSubject,
          matchedStudent.group_subject
        );
        const customSegments: string[] = [];
        if (isMakeupOtherGroup) {
          customSegments.push(
            `حضور تعويض من مجموعة: ${matchedStudent.group_name || 'مجموعة أخرى'}`
          );
        }
        const defaultTeacherNotes = composeAttendanceNotes(
          { ...DEFAULT_ATTENDANCE_FLAGS, customSegments },
          { includeRecitation: allowRecitationNote }
        );
        try {
          const existingRecord = await getExistingAttendanceRecord(
            matchedStudent.id,
            groupId,
            lessonDate
          );
          const preservedNotes =
            existingRecord?.status === 'present' && existingRecord.teacher_notes?.trim()
              ? existingRecord.teacher_notes
              : defaultTeacherNotes;
          const preservedHomework =
            existingRecord?.status === 'present' && existingRecord.homework_status
              ? existingRecord.homework_status
              : 'completed';
          await recordSingleAttendance({
            student_id: matchedStudent.id,
            group_id: groupId,
            center_id: centerId,
            lesson_date: lessonDate,
            status: 'present',
            attendance_time: currentTime,
            homework_status: preservedHomework,
            teacher_notes: preservedNotes,
          });

          const progressMap = await getWeeklyProgressForStudents(
            [matchedStudent.id],
            lessonDate,
            groupId
          );
          const weekInfo = progressMap[matchedStudent.id];
          const quotaText = weekInfo
            ? weekInfo.isWeekCompleted
              ? ` | الحصص: ${weekInfo.attendedCount}/${weekInfo.requiredSessions} (مكتمل الأسبوع ✓)`
              : ` | الحصص: ${weekInfo.attendedCount}/${weekInfo.requiredSessions} (متبقي ${weekInfo.remainingSessions})`
            : '';

          sound.playEvent('attendance');
          setSessionScannedCount((c) => c + 1);
          setSessionHistory((prev) => [
            {
              code: matchedStudent.student_code,
              name: isMakeupOtherGroup
                ? `${matchedStudent.full_name} (تعويض من ${matchedStudent.group_name || 'أخرى'})${quotaText}`
                : `${matchedStudent.full_name}${quotaText}`,
              time: currentTime,
            },
            ...prev.slice(0, 9),
          ]);

          setLastScannedResult({
            success: true,
            studentName: matchedStudent.full_name,
            studentCode: matchedStudent.student_code,
            message: isMakeupOtherGroup
              ? `تم تحضير الطالب هنا كتعويض (مجموعته: ${matchedStudent.group_name || 'أخرى'})${quotaText}`
              : `تم تسجيل حضور الطالب بنجاح${quotaText}`,
            time: currentTime,
          });

          onAttendanceUpdated();
        } catch (err: any) {
          sound.playEvent('barcode_error');
          setLastScannedResult({
            success: false,
            message: `خطأ في تسجيل الحضور: ${err.message}`,
            time: currentTime,
          });
        }
      } else {
        sound.playEvent('barcode_error');
        setLastScannedResult({
          success: false,
          studentCode: studentCodeNum,
          message: `كود الطالب #${studentCodeNum} غير مسجل في أي مجموعة نشطة!`,
          time: currentTime,
        });
      }
    } finally {
      isProcessingScanRef.current = false;
    }
  };

  handleCodeDetectedRef.current = (rawCode: string) => {
    void handleCodeDetected(rawCode);
  };

  const handleManualCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCodeInput.trim()) return;
    void handleCodeDetected(manualCodeInput);
    setManualCodeInput('');
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto animate-in fade-in duration-75">
      {/* Hidden container for file-based barcode scanning */}
      <div id={FILE_READER_ELEMENT_ID} className="hidden" />

      <div className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-6 flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-teal-50/50 dark:bg-teal-950/30">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-teal-700 text-white flex items-center justify-center shadow-md">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                <span>تحضير بالكاميرا والباركود</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-extrabold">
                  {cameraActive ? 'بث مباشر مستقر' : 'ماسح البطاقات'}
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {groupName} · {centerName || 'السنتر'} · حصة تاريخ {lessonDate}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void stopScanner();
              onClose();
            }}
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 text-right">
          {/* Camera Selection & Stability Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs">
            {cameras.length > 1 ? (
              <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                <span className="font-bold text-slate-600 dark:text-slate-300 shrink-0">
                  الكاميرا:
                </span>
                <ModernSelect
                  className="flex-1 min-w-0"
                  title="اختيار الكاميرا"
                  value={selectedCameraId}
                  onChange={(val) => handleSwitchCamera(val)}
                  triggerClassName="bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 py-1.5"
                  options={cameras.map((c, i) => ({
                    value: c.id,
                    label: c.label || `كاميرا ${i + 1}`,
                  }))}
                />
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <ShieldCheck
                  className={`w-4 h-4 shrink-0 ${
                    verification.status === 'verified'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : verification.status === 'warning'
                      ? 'text-amber-500'
                      : 'text-teal-600'
                  }`}
                />
                <span>{verification.message}</span>
              </div>
            )}

            <div className="flex items-center gap-1.5 shrink-0">
              {verification.hasTorch && cameraActive && (
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition active:scale-95 ${
                    torchOn
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                  title="تشغيل أو إطفاء فلاش الكاميرا"
                >
                  {torchOn ? <Zap className="w-3.5 h-3.5" /> : <ZapOff className="w-3.5 h-3.5" />}
                  <span>الفلاش</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleRefocusCamera}
                disabled={isStartingCamera}
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-teal-500 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1 transition active:scale-95 disabled:opacity-50"
                title="إعادة تثبيت الصورة وضبط التركيز التلقائي"
              >
                <Focus className="w-3.5 h-3.5 text-teal-600" />
                <span>تثبيت الفوكس</span>
              </button>
            </div>
          </div>

          {cameras.length > 1 && (
            <div
              className={`px-3 py-2 rounded-xl border text-[11px] font-bold flex items-center gap-2 ${
                verification.status === 'verified'
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : verification.status === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                  : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{verification.message}</span>
            </div>
          )}

          {/* Camera Viewport Area */}
          <div className="relative rounded-3xl overflow-hidden bg-black aspect-square max-w-[320px] w-full mx-auto border-4 border-teal-500/60 shadow-inner flex items-center justify-center">
            {/* Target element for html5-qrcode */}
            <div
              id={READER_ELEMENT_ID}
              className={`w-full h-full [&_video]:!w-full [&_video]:!h-full [&_video]:object-cover ${
                isFrontCamera ? 'camera-preview-mirrored' : ''
              }`}
            />

            {/* Glowing Laser Scanner Overlay */}
            {cameraActive && (
              <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-6">
                <div className="flex justify-between">
                  <div className="w-8 h-8 border-t-4 border-r-4 border-teal-400 rounded-tr-lg" />
                  <div className="w-8 h-8 border-t-4 border-l-4 border-teal-400 rounded-tl-lg" />
                </div>

                {/* Smooth GPU Animated Scan Beam */}
                <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_14px_#10b981] animate-scan-beam" />

                <div className="flex justify-between">
                  <div className="w-8 h-8 border-b-4 border-r-4 border-teal-400 rounded-br-lg" />
                  <div className="w-8 h-8 border-b-4 border-l-4 border-teal-400 rounded-bl-lg" />
                </div>
              </div>
            )}

            {/* Starting camera spinner */}
            {isStartingCamera && !cameraActive && !cameraError && (
              <div className="absolute inset-0 bg-slate-950/85 text-white flex flex-col items-center justify-center gap-2 p-4 z-10">
                <RefreshCw className="w-8 h-8 text-teal-400 animate-spin" />
                <span className="text-xs font-bold text-slate-200">
                  جاري تشغيل وتثبيت الكاميرا...
                </span>
              </div>
            )}

            {/* Error or Permission Denied View */}
            {cameraError && (
              <div className="absolute inset-0 bg-slate-950/95 text-white p-5 flex flex-col items-center justify-center text-center space-y-3 z-10">
                {isPermissionDenied ? (
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                    <Lock className="w-6 h-6" />
                  </div>
                ) : (
                  <AlertCircle className="w-10 h-10 text-red-400" />
                )}

                <div className="space-y-1">
                  <p className="text-xs font-extrabold text-white">
                    {isPermissionDenied
                      ? isCapacitorNativeApp()
                        ? 'إذن الكاميرا غير مفعّل للتطبيق'
                        : 'إذن الكاميرا محظور من المتصفح'
                      : 'تعذر تشغيل بث الكاميرا'}
                  </p>
                  <p className="text-[11px] text-slate-300 leading-relaxed px-2">
                    {isPermissionDenied
                      ? isCapacitorNativeApp()
                        ? 'لتفعيل المسح المباشر، افتح إعدادات التطبيق ومنح إذن الكاميرا ثم أعد المحاولة، أو اختر صورة الباركود أدناه.'
                        : 'للسماح: اضغط على أيقونة القفل أو الكاميرا بجوار رابط الموقع في شريط المتصفح، واختر (السماح بالكاميرا Allow)، ثم اضغط الزر أدناه.'
                      : cameraError}
                  </p>
                </div>

                <div className="flex flex-col gap-2 w-full px-4">
                  <button
                    type="button"
                    onClick={handleRetryPermission}
                    className="w-full py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold rounded-xl transition shadow-xs flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة طلب الإذن وتشغيل الكاميرا</span>
                  </button>

                  {isPermissionDenied && isCapacitorNativeApp() && (
                    <button
                      type="button"
                      onClick={() => void openNativeAppSettings()}
                      className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold rounded-xl transition shadow-xs flex items-center justify-center gap-1.5"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>فتح إعدادات التطبيق لتفعيل الكاميرا</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-teal-300 text-xs font-bold rounded-xl border border-slate-700 transition flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>اختيار صورة باركود من الجهاز</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Quick Fallback Bar: Image Upload & Manual Code */}
          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-3 border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
              <span>بدائل المسح بدون كاميرا البث المباشر:</span>
              <span className="text-[10px] text-teal-600 dark:text-teal-400">متاحة دائماً</span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileScan}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isScanningFile}
                className="flex-1 py-2 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:border-teal-500 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-95"
              >
                <ImageIcon className="w-4 h-4 text-teal-600" />
                <span>{isScanningFile ? 'جاري قراءة الصورة...' : 'رفع صورة باركود من الجهاز'}</span>
              </button>

              <form onSubmit={handleManualCodeSubmit} className="flex-1 flex gap-1.5">
                <NumericInput
                  value={manualCodeInput}
                  onValueChange={(val) => setManualCodeInput(val)}
                  restoreOnEmptyBlur={false}
                  placeholder="أو اكتب كود الطالب..."
                  className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold transition shrink-0"
                >
                  تحضير
                </button>
              </form>
            </div>
          </div>

          {/* Real-time Scan Result Banner */}
          {lastScannedResult && (
            <div
              className={`p-4 rounded-2xl border transition-all animate-in fade-in zoom-in-95 duration-150 ${
                lastScannedResult.success
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
              }`}
            >
              <div className="flex items-center gap-3">
                {lastScannedResult.success ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0" />
                )}
                <div className="flex-1">
                  {lastScannedResult.studentName ? (
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-sm">
                          {lastScannedResult.studentName}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-md bg-emerald-200 dark:bg-emerald-900 text-emerald-900 dark:text-emerald-100 font-extrabold">
                          #{lastScannedResult.studentCode}
                        </span>
                      </div>
                      <p className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold mt-0.5">
                        {lastScannedResult.message} ({lastScannedResult.time})
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="text-xs font-bold">{lastScannedResult.message}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Session Statistics & Quick History */}
          <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-3.5 border border-slate-200 dark:border-slate-700/60 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span className="font-bold text-slate-700 dark:text-slate-300">
                إجمالي الطلاب الحاضرين بهذه الجلسة:
              </span>
            </div>
            <span className="text-sm font-black text-teal-700 dark:text-teal-300 bg-white dark:bg-slate-900 px-3 py-1 rounded-xl shadow-xs border border-teal-200 dark:border-teal-800 tabular-nums">
              {sessionScannedCount} طالب
            </span>
          </div>

          {/* Recent Scanned Students list */}
          {sessionHistory.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-bold text-slate-500 flex items-center justify-between">
                <span>آخر الطلاب الذين تم تحضيرهم بالماسح:</span>
                <span>تحديث فوري</span>
              </div>
              <div className="max-h-28 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                {sessionHistory.map((item, idx) => (
                  <div key={idx} className="p-2 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-teal-700 dark:text-teal-400">
                        #{item.code}
                      </span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {item.name}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono">
                      {item.time}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-bold">
            <Volume2 className="w-4 h-4 text-teal-600" />
            <span>نغمة صوتية فورية عند نجاح التحضير</span>
          </div>

          <button
            type="button"
            onClick={() => {
              void stopScanner();
              onClose();
            }}
            className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition shadow-sm active:scale-95"
          >
            إتمام وإغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
