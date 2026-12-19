import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Edit2,
  Trash2,
  Phone,
  MessageSquare,
  Shield,
  Check,
  X,
  Search,
  CheckSquare,
  Square,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Crown,
  KeyRound,
} from 'lucide-react';
import { StaffMember, TeacherSettings } from '../types';
import {
  getStaffMembers,
  createStaffMember,
  updateStaffMember,
  deleteStaffMember,
  updateTeacherSettings,
  prepareWhatsAppMessage,
} from '../services/dataService';
import { openWhatsAppDeepLinkSafe } from '../services/nativeExternalLauncher';
import { APP_PERMISSIONS, ALL_PERMISSION_KEYS } from '../constants/permissions';
import { sound } from '../services/soundService';
import { getTemplateOrDefault } from '../constants/messageTemplates';

interface StaffTeamViewProps {
  teacher: TeacherSettings;
  onSettingsUpdated?: () => void;
}

export const StaffTeamView: React.FC<StaffTeamViewProps> = ({ teacher, onSettingsUpdated }) => {
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Admin Password state
  const [adminPasswordInput, setAdminPasswordInput] = useState(teacher.app_password || '');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [savingAdminPassword, setSavingAdminPassword] = useState(false);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [departmentInput, setDepartmentInput] = useState('');
  const [memberNameInput, setMemberNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showStaffPassword, setShowStaffPassword] = useState(false);
  const [notesInput, setNotesInput] = useState('');
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([
    'attendance',
    'students',
  ]);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Delete confirmation modal
  const [memberToDelete, setMemberToDelete] = useState<StaffMember | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  useEffect(() => {
    setAdminPasswordInput(teacher.app_password || '');
  }, [teacher.app_password]);

  const showNotice = (msg: string) => {
    setNoticeMessage(msg);
    setTimeout(() => setNoticeMessage(null), 3500);
  };

  const loadStaff = async () => {
    try {
      setLoading(true);
      const list = await getStaffMembers();
      setStaffList(list);
    } catch (err) {
      console.error('Failed to load staff members:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStaff();
  }, []);

  useEffect(() => {
    if (isModalOpen || memberToDelete) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isModalOpen, memberToDelete]);

  const handleSaveAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingAdminPassword(true);
      const cleaned = adminPasswordInput.trim();
      await updateTeacherSettings({
        app_password: cleaned || '',
      });
      sound.playSuccessSound();
      if (cleaned) {
        showNotice('تم حفظ كلمة مرور دخول الأدمن بنجاح');
      } else {
        showNotice('تم إزالة كلمة مرور دخول الأدمن');
      }
      onSettingsUpdated?.();
    } catch (err: any) {
      showNotice('تعذر حفظ كلمة مرور الأدمن: ' + (err?.message || 'حاول ثانية'));
    } finally {
      setSavingAdminPassword(false);
    }
  };

  const handleOpenAdd = () => {
    setEditingMember(null);
    setDepartmentInput('');
    setMemberNameInput('');
    setPhoneInput('');
    setPasswordInput('');
    setShowStaffPassword(false);
    setNotesInput('');
    setSelectedPermissions(['attendance', 'students']);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (member: StaffMember) => {
    setEditingMember(member);
    setDepartmentInput(member.department);
    setMemberNameInput(member.member_name);
    setPhoneInput(member.phone);
    setPasswordInput(member.password || '');
    setShowStaffPassword(false);
    setNotesInput(member.notes || '');
    setSelectedPermissions(Array.isArray(member.permissions) ? member.permissions : []);
    setFormError(null);
    setIsModalOpen(true);
  };

  const togglePermission = (key: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!departmentInput.trim()) {
      setFormError('يرجى كتابة اسم فريق العمل / القسم.');
      return;
    }
    if (!memberNameInput.trim()) {
      setFormError('يرجى كتابة اسم المسؤول أو عضو الفريق.');
      return;
    }
    if (!phoneInput.trim()) {
      setFormError('يرجى كتابة رقم الهاتف والواتساب.');
      return;
    }
    if (selectedPermissions.length === 0) {
      setFormError('يرجى تحديد صلاحية واحدة على الأقل لهذا الفريق.');
      return;
    }

    try {
      setIsSaving(true);
      if (editingMember) {
        await updateStaffMember(editingMember.id, {
          department: departmentInput.trim(),
          member_name: memberNameInput.trim(),
          phone: phoneInput.trim(),
          password: passwordInput.trim(),
          permissions: selectedPermissions,
          notes: notesInput.trim(),
        });
        sound.playSuccessSound();
        showNotice(`تم تحديث بيانات وكلمة مرور قسم "${departmentInput.trim()}" بنجاح`);
      } else {
        await createStaffMember({
          department: departmentInput.trim(),
          member_name: memberNameInput.trim(),
          phone: phoneInput.trim(),
          password: passwordInput.trim(),
          permissions: selectedPermissions,
          notes: notesInput.trim(),
        });
        sound.playAddSound();
        showNotice(`تم تسجيل فريق العمل "${departmentInput.trim()}" بنجاح`);
      }
      setIsModalOpen(false);
      setEditingMember(null);
      await loadStaff();
    } catch (err: any) {
      setFormError('حدث خطأ أثناء الحفظ: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!memberToDelete) return;
    try {
      await deleteStaffMember(memberToDelete.id);
      sound.playDeleteSound();
      showNotice(`تم حذف فريق العمل "${memberToDelete.department}"`);
      setMemberToDelete(null);
      await loadStaff();
    } catch (err: any) {
      showNotice('تعذر حذف فريق العمل: ' + (err?.message || 'حاول ثانية'));
    }
  };

  const permissionLabelMap = new Map(APP_PERMISSIONS.map((p) => [p.key, p.label]));

  const filteredStaff = staffList.filter((m) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      m.department.toLowerCase().includes(q) ||
      m.member_name.toLowerCase().includes(q) ||
      m.phone.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield className="w-6 h-6 text-teal-700" />
            <span>فريق العمل والصلاحيات وكلمات المرور</span>
          </h1>
        </div>

        <button
          type="button"
          onClick={handleOpenAdd}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm transition active:scale-95 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة فريق عمل جديد</span>
        </button>
      </div>

      {/* Admin Dedicated Password Card */}
      <form
        onSubmit={handleSaveAdminPassword}
        className="bg-gradient-to-l from-amber-50/90 via-white to-white dark:from-amber-950/30 dark:via-slate-900 dark:to-slate-900 rounded-3xl border border-amber-200/80 dark:border-amber-800/50 p-5 shadow-sm"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-400/90 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  كلمة مرور دخول الأدمن (المستر: {teacher.teacher_name})
                </h2>
                {teacher.app_password?.trim() ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-700">
                    <Lock className="w-3 h-3" />
                    <span>مفعّلة</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                    <Unlock className="w-3 h-3" />
                    <span>غير محددة</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:min-w-[360px]">
            <div className="relative flex-1">
              <KeyRound className="w-4 h-4 absolute right-3 top-2.5 text-amber-600 pointer-events-none" />
              <input
                type={showAdminPassword ? 'text' : 'password'}
                dir="ltr"
                value={adminPasswordInput}
                onChange={(e) => setAdminPasswordInput(e.target.value)}
                placeholder="اكتب باسورد الأدمن..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pr-9 pl-9 py-2 text-xs font-bold text-left text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowAdminPassword((v) => !v)}
                className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                title={showAdminPassword ? 'إخفاء' : 'إظهار'}
              >
                {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={savingAdminPassword}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs shadow-sm transition active:scale-95 whitespace-nowrap disabled:opacity-50"
            >
              {savingAdminPassword ? 'جاري الحفظ...' : 'حفظ باسورد الأدمن'}
            </button>
          </div>
        </div>
      </form>

      {/* Search Bar & Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم القسم، اسم المسؤول، أو رقم الهاتف..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pr-10 pl-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-none"
          />
        </div>
        <div className="text-xs font-bold text-slate-500 tabular-nums">
          إجمالي الأقسام المسجلة: {staffList.length}
        </div>
      </div>

      {/* Staff Cards Grid */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-12 text-center text-xs text-slate-500">
          جاري تحميل فرق العمل...
        </div>
      ) : filteredStaff.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 mx-auto flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            لا توجد فرق عمل مسجلة حتى الآن
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            اضغط على "إضافة فريق عمل جديد" لكتابة اسم القسم يدوياً وتحديد الصلاحيات المتاحة له عند فتح البرنامج.
          </p>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل أول فريق عمل</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredStaff.map((member) => {
            const perms = Array.isArray(member.permissions) ? member.permissions : [];
            return (
              <div
                key={member.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col justify-between hover:border-teal-500 transition"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-block px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/60">
                          {member.department}
                        </span>
                        {member.password && member.password.trim() !== '' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
                            <Lock className="w-2.5 h-2.5" />
                            <span>محمي بباسورد</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            <Unlock className="w-2.5 h-2.5" />
                            <span>بدون باسورد</span>
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-2">
                        {member.member_name}
                      </h3>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 font-mono mt-1" dir="ltr">
                        <Phone className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{member.phone}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(member)}
                        className="p-1.5 text-slate-400 hover:text-teal-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        title="تعديل الفريق والصلاحيات"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMemberToDelete(member)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                        title="حذف الفريق"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Granted Permissions List */}
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-[11px] font-bold text-slate-500 mb-2 flex items-center justify-between">
                      <span>الصلاحيات المتاحة على البرنامج:</span>
                      <span className="tabular-nums text-teal-700 dark:text-teal-400">
                        {perms.length} / {APP_PERMISSIONS.length}
                      </span>
                    </div>

                    {perms.length === 0 ? (
                      <span className="text-[11px] text-amber-600 font-semibold">
                        لم يتم تحديد صلاحيات لهذا الفريق
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {perms.map((pKey) => (
                          <span
                            key={pKey}
                            className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                          >
                            {permissionLabelMap.get(pKey as any) || pKey}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {member.notes && (
                    <p className="mt-3 text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                      {member.notes}
                    </p>
                  )}
                </div>

                {/* Actions Footer */}
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const msg = prepareWhatsAppMessage(
                        getTemplateOrDefault(teacher, 'whatsapp_staff_chat_template'),
                        {
                          MEMBER_NAME: member.member_name,
                          STAFF_DEPARTMENT: member.department,
                          TEACHER_NAME: teacher.teacher_name,
                          TEACHER_PHONE: teacher.phone,
                        },
                        null
                      );
                      openWhatsAppDeepLinkSafe(
                        member.phone,
                        msg,
                        '_blank',
                        { skipDepartmentPicker: true }
                      );
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-xs border border-emerald-200 dark:border-emerald-800 transition active:scale-95"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                    <span>مراسلة واتساب</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenEdit(member)}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition"
                  >
                    تعديل الصلاحيات
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Add / Edit Staff Team Member */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto overscroll-none">
          <div className="w-full max-w-2xl rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 relative max-h-[92vh] flex flex-col my-auto overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="p-5 pb-3 shrink-0 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 flex items-center justify-center">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {editingMember ? `تعديل قسم (${editingMember.department})` : 'تسجيل فريق عمل وقسم جديد'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    يكتب الأدمن اسم فريق العمل يدوياً ويحدد الصلاحيات المتاحة له على البرنامج
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <form
              id="staff-team-form"
              onSubmit={handleSaveMember}
              className="p-5 flex-1 overflow-y-auto overscroll-contain space-y-4 text-right"
            >
              {formError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              {/* Free-text team / department name typed by Admin (NO preset suggestions) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اسم فريق العمل / القسم (يتم كتابته من قِبل الأدمن): *
                </label>
                <input
                  type="text"
                  required
                  value={departmentInput}
                  onChange={(e) => setDepartmentInput(e.target.value)}
                  placeholder="اكتب اسم فريق العمل أو القسم..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    اسم المسؤول / عضو الفريق: *
                  </label>
                  <input
                    type="text"
                    required
                    value={memberNameInput}
                    onChange={(e) => setMemberNameInput(e.target.value)}
                    placeholder="اكتب اسم المسؤول..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رقم الهاتف والواتساب: *
                  </label>
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="01012345678"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-mono text-left text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-none"
                  />
                </div>
              </div>

              {/* Dedicated Password for this Department */}
              <div className="p-3.5 rounded-2xl bg-teal-50/60 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/60 space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-extrabold text-teal-900 dark:text-teal-200">
                  <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>باسورد الدخول الخاص بهذا القسم:</span>
                </label>
                <div className="relative">
                  <input
                    type={showStaffPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="اكتب كلمة المرور الخاصة بهذا القسم عند الدخول..."
                    className="w-full rounded-xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 pr-3.5 pl-10 py-2.5 text-xs font-bold text-left text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowStaffPassword((v) => !v)}
                    className="absolute left-3 top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    title={showStaffPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showStaffPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  عند فتح البرنامج واختيار هذا القسم، سيطلب النظام إدخال هذا الباسورد قبل الدخول (اتركه فارغاً إذا أردت الدخول بدون باسورد).
                </p>
              </div>

              {/* Permissions Checklist */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                      الصلاحيات التي يمكن لهذا الفريق العمل عليها: *
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      لن تظهر للفريق إلا الأقسام المحددة أدناه عند اختيار اسمه في بداية فتح البرنامج
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedPermissions([...ALL_PERMISSION_KEYS])}
                      className="px-2.5 py-1 rounded-lg bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 text-[11px] font-bold hover:bg-teal-200 transition"
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPermissions([])}
                      className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold hover:bg-slate-300 transition"
                    >
                      إلغاء الكل
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {APP_PERMISSIONS.map((perm) => {
                    const checked = selectedPermissions.includes(perm.key);
                    return (
                      <button
                        key={perm.key}
                        type="button"
                        onClick={() => togglePermission(perm.key)}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-right transition ${
                          checked
                            ? 'bg-teal-50/80 dark:bg-teal-950/40 border-teal-500 text-slate-900 dark:text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                        }`}
                      >
                        <div className="mt-0.5 shrink-0 text-teal-700 dark:text-teal-400">
                          {checked ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold">{perm.label}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                            {perm.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ملاحظات (اختياري):
                </label>
                <textarea
                  rows={2}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="أي ملاحظات أو مهام إضافية تخص هذا الفريق..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white resize-none outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </form>

            {/* Sticky Footer */}
            <div className="p-4 shrink-0 bg-white/95 dark:bg-slate-900/95 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="submit"
                form="staff-team-form"
                disabled={isSaving}
                className="px-6 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs shadow-md transition active:scale-95 flex items-center gap-1.5 disabled:opacity-50"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                <span>{isSaving ? 'جاري الحفظ...' : editingMember ? 'حفظ التعديلات' : 'تسجيل الفريق والصلاحيات'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete Staff Member */}
      {memberToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-right animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-2.5 text-red-600">
              <div className="w-10 h-10 rounded-2xl bg-red-100 dark:bg-red-950/60 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  تأكيد حذف فريق العمل
                </h3>
                <p className="text-[11px] text-slate-500">
                  سيتم إزالة هذا القسم وصلاحياته من قائمة الدخول
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              هل تريد حذف قسم{' '}
              <strong className="text-slate-900 dark:text-white">"{memberToDelete.department}"</strong>{' '}
              (المسؤول: {memberToDelete.member_name})؟
            </p>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-sm transition"
              >
                تأكيد الحذف
              </button>
              <button
                type="button"
                onClick={() => setMemberToDelete(null)}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {noticeMessage && (
        <div className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-emerald-900 text-white px-5 py-3 rounded-2xl shadow-2xl border border-emerald-700/60 flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-200">
          <Check className="w-4 h-4 text-emerald-400 stroke-[3]" />
          <span>{noticeMessage}</span>
        </div>
      )}
    </div>
  );
};
