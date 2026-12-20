import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Crown,
  ChevronLeft,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  ArrowRight,
  KeyRound,
  AlertCircle,
} from 'lucide-react';
import { TeacherSettings } from '../types';
import type { StartupDepartmentGateEntry } from '../types/hr';
import {
  getStartupDepartmentGateEntries,
  upgradeLegacyStaffPassword,
} from '../services/hrService';
import { updateTeacherSettings } from '../services/dataService';
import { hasConfiguredPassword, verifyPassword } from '../services/passwordService';
import { sound } from '../services/soundService';

export interface ActiveDepartmentSession {
  isAdmin: boolean;
  departmentName: string;
  memberName: string;
  permissions: string[] | null; // null => full admin access
  phone?: string;
  staffTeamId?: number;
}

interface DepartmentGateModalProps {
  teacher: TeacherSettings;
  onSelectSession: (session: ActiveDepartmentSession) => void;
}

type PendingAuthTarget =
  | {
      kind: 'admin';
      title: string;
      subtitle: string;
      expectedPassword: string;
      session: ActiveDepartmentSession;
    }
  | {
      kind: 'staff';
      title: string;
      subtitle: string;
      expectedPassword: string;
      staffTeamId?: number | null;
      session: ActiveDepartmentSession;
    };

export const DepartmentGateModal: React.FC<DepartmentGateModalProps> = ({
  teacher,
  onSelectSession,
}) => {
  const [entries, setEntries] = useState<StartupDepartmentGateEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Role-specific password challenge
  const [pendingTarget, setPendingTarget] = useState<PendingAuthTarget | null>(null);
  const [enteredPassword, setEnteredPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const list = await getStartupDepartmentGateEntries();
        setEntries(list);
      } catch (err) {
        console.error('Failed to load departments for gate:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const adminHasPassword = hasConfiguredPassword(teacher.app_password);

  const handleChooseAdmin = () => {
    const session: ActiveDepartmentSession = {
      isAdmin: true,
      departmentName: 'الأدمن (المستر)',
      memberName: teacher.teacher_name || 'المستر',
      permissions: null,
      phone: teacher.phone,
    };

    if (adminHasPassword) {
      setPendingTarget({
        kind: 'admin',
        title: `دخول الإدارة الرئيسية — الأدمن (${teacher.teacher_name})`,
        subtitle: 'يرجى إدخال كلمة المرور الخاصة بحساب الأدمن للمتابعة',
        expectedPassword: teacher.app_password!.trim(),
        session,
      });
      setEnteredPassword('');
      setShowPassword(false);
      setPasswordError(null);
      return;
    }

    onSelectSession(session);
  };

  const handleChooseDepartment = (entry: StartupDepartmentGateEntry) => {
    const perms = Array.isArray(entry.permissions) ? entry.permissions : [];
    const session: ActiveDepartmentSession = {
      isAdmin: false,
      departmentName: entry.departmentName,
      memberName: entry.memberName || entry.departmentName,
      permissions: perms,
      phone: entry.phone,
      staffTeamId: entry.staffTeamId ?? undefined,
    };

    const deptPass = entry.password?.trim() || '';
    if (deptPass !== '') {
      setPendingTarget({
        kind: 'staff',
        title: `دخول قسم: ${entry.departmentName}`,
        subtitle: 'يرجى إدخال كلمة المرور الموحدة الخاصة بهذا القسم للمتابعة',
        expectedPassword: deptPass,
        staffTeamId: entry.staffTeamId,
        session,
      });
      setEnteredPassword('');
      setShowPassword(false);
      setPasswordError(null);
      return;
    }

    onSelectSession(session);
  };

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTarget || verifying) return;

    const candidate = enteredPassword.trim();
    if (!candidate) {
      setPasswordError('يرجى إدخال كلمة المرور أولاً.');
      return;
    }

    try {
      setVerifying(true);
      setPasswordError(null);
      const { valid, needsRehash } = await verifyPassword(candidate, pendingTarget.expectedPassword);
      if (!valid) {
        setPasswordError('كلمة المرور غير صحيحة، يرجى التأكد والمحاولة مرة أخرى.');
        return;
      }

      // Seamlessly upgrade legacy plaintext passwords to salted PBKDF2 hashes after successful sign-in.
      if (needsRehash) {
        try {
          if (pendingTarget.kind === 'admin') {
            await updateTeacherSettings({ app_password: candidate });
          } else if (pendingTarget.staffTeamId) {
            await upgradeLegacyStaffPassword(pendingTarget.staffTeamId, candidate);
          }
        } catch (upgradeErr) {
          console.warn('Password hash upgrade deferred:', upgradeErr);
        }
      }

      sound.playSuccessSound();
      const verifiedSession = pendingTarget.session;
      setPendingTarget(null);
      setEnteredPassword('');
      setPasswordError(null);
      onSelectSession(verifiedSession);
    } catch (err: any) {
      setPasswordError(err?.message || 'تعذر التحقق من كلمة المرور.');
    } finally {
      setVerifying(false);
    }
  };

  // Password Challenge View for Selected Role/Department
  if (pendingTarget) {
    const isAdminTarget = pendingTarget.kind === 'admin';
    return (
      <div
        className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-4 sm:p-6 text-right"
        dir="rtl"
      >
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-start gap-3.5 pb-4 border-b border-slate-800">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-md ${
                isAdminTarget
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-teal-900/90 border border-teal-500/40 text-teal-300'
              }`}
            >
              {isAdminTarget ? <Crown className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold text-white leading-snug">
                {pendingTarget.title}
              </h2>
              <p className="text-xs text-slate-400 mt-1">{pendingTarget.subtitle}</p>
            </div>
          </div>

          <form onSubmit={handleVerifyPassword} className="space-y-4">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-300 mb-2">
                <KeyRound className="w-4 h-4 text-teal-400" />
                <span>
                  {isAdminTarget ? 'باسورد الأدمن الخاص:' : 'الباسورد الخاص بالقسم:'}
                </span>
              </label>
              <div className="relative">
                <input
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  dir="ltr"
                  value={enteredPassword}
                  onChange={(e) => {
                    setEnteredPassword(e.target.value);
                    setPasswordError(null);
                  }}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 text-white text-center tracking-widest text-base font-bold py-3 px-11 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute left-3 top-3.5 text-slate-400 hover:text-white transition"
                  title={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {passwordError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-700/70 text-xs font-bold text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                <span>{passwordError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="submit"
                disabled={verifying}
                className={`flex-1 py-3 px-4 rounded-xl font-extrabold text-xs shadow-md transition active:scale-95 disabled:opacity-60 flex items-center justify-center gap-1.5 ${
                  isAdminTarget
                    ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                    : 'bg-teal-600 hover:bg-teal-500 text-white'
                }`}
              >
                <Lock className="w-4 h-4" />
                <span>{verifying ? 'جاري التحقق...' : 'تأكيد والدخول للبرنامج'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPendingTarget(null);
                  setEnteredPassword('');
                  setPasswordError(null);
                }}
                className="py-3 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 font-bold text-xs transition flex items-center justify-center gap-1.5"
              >
                <ArrowRight className="w-4 h-4" />
                <span>رجوع للأقسام</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-4 sm:p-6 text-right"
      dir="rtl"
    >
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Header */}
        <div className="flex items-start gap-4 pb-5 border-b border-slate-800">
          <div className="w-12 h-12 rounded-2xl bg-teal-900/80 border border-teal-600/40 text-teal-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">
              أهلاً بك في نظام الإدارة — أنت تبع أي قسم؟
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              يرجى اختيار القسم التابع له وإدخال كلمة المرور الخاصة به لفتح الصلاحيات المتاحة
            </p>
          </div>
        </div>

        {/* Admin / Master Full Access Option */}
        <div className="space-y-3">
          <div className="text-xs font-bold text-slate-400">دخول الإدارة الرئيسية:</div>
          <button
            type="button"
            onClick={handleChooseAdmin}
            className="w-full p-4 rounded-2xl bg-gradient-to-l from-teal-900/70 to-slate-800/90 hover:from-teal-800/80 hover:to-slate-800 border border-teal-500/40 hover:border-teal-400 text-right transition flex items-center justify-between gap-4 group"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-md">
                <Crown className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm sm:text-base font-extrabold text-white">
                    الأدمن / المستر ({teacher.teacher_name})
                  </span>
                  {adminHasPassword ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-400/20 text-amber-300 border border-amber-400/40">
                      <Lock className="w-2.5 h-2.5" />
                      <span>باسورد خاص</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
                      <Unlock className="w-2.5 h-2.5" />
                      <span>بدون باسورد</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
            <ChevronLeft className="w-5 h-5 text-teal-300 group-hover:-translate-x-1 transition-transform shrink-0" />
          </button>
        </div>

        {/* Registered Departments */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">
              الأقسام المسجلة ({entries.length}):
            </span>
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-400">
              جاري تحميل الأقسام المسجلة...
            </div>
          ) : entries.length === 0 ? (
            <div className="p-4 rounded-2xl bg-slate-800/60 border border-slate-700/60 text-xs text-slate-300 leading-relaxed">
              لا توجد أقسام مسجلة بعد. يمكن للأدمن الدخول أولاً ثم إضافة الأقسام وتحديد مواعيد العمل وكلمة المرور والصلاحيات من قسم{' '}
              <strong className="text-teal-300">"إدارة الأقسام والموظفين"</strong>.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-0.5">
              {entries.map((entry) => {
                const hasPass = Boolean(entry.password && entry.password.trim() !== '');
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => handleChooseDepartment(entry)}
                    className="p-4 rounded-2xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-teal-500 text-right transition flex items-center justify-between gap-3 group"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm sm:text-base font-extrabold text-white truncate">
                          {entry.departmentName}
                        </span>
                        {hasPass ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-700/60 shrink-0">
                            <Lock className="w-2.5 h-2.5" />
                            <span>محمي</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-900 text-slate-400 border border-slate-700 shrink-0">
                            <Unlock className="w-2.5 h-2.5" />
                            <span>مفتوح</span>
                          </span>
                        )}
                      </div>
                      {entry.kind === 'department' ? (
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {entry.activeEmployeeCount} موظف نشط
                        </div>
                      ) : (
                        <div className="text-[11px] text-amber-300/80 truncate">
                          حساب سابق: {entry.memberName}
                        </div>
                      )}
                    </div>
                    <ChevronLeft className="w-4 h-4 text-slate-400 group-hover:text-teal-300 group-hover:-translate-x-0.5 transition shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

