import React, { useState, useEffect } from 'react';
import { X, Send, Users, Crown, Phone, CheckSquare, Square, MessageSquare } from 'lucide-react';
import { StaffMember, TeacherSettings } from '../../types';
import { getStaffMembers } from '../../services/dataService';
import { openWhatsAppDirectSafe } from '../../services/nativeExternalLauncher';
import {
  SenderDepartmentInfo,
  applySenderDepartmentSignature,
  formatDepartmentLabel,
  registerWhatsAppPickerHandler,
  setPinnedAdminOverrideSender,
} from '../../services/senderDepartmentService';

interface WhatsAppSenderPickerModalProps {
  teacher: TeacherSettings;
}

interface PendingWhatsAppRequest {
  phone: string;
  message: string;
  targetWindowName: string;
}

export const WhatsAppSenderPickerModal: React.FC<WhatsAppSenderPickerModalProps> = ({
  teacher,
}) => {
  const [pendingRequest, setPendingRequest] = useState<PendingWhatsAppRequest | null>(null);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [selectedSender, setSelectedSender] = useState<SenderDepartmentInfo | null>(null);
  const [pinForSession, setPinForSession] = useState<boolean>(false);

  useEffect(() => {
    registerWhatsAppPickerHandler((req) => {
      setPendingRequest(req);
      setPinForSession(false);
      getStaffMembers()
        .then((list) => {
          setStaffList(list);
          if (list.length > 0) {
            setSelectedSender({
              isAdmin: false,
              departmentName: list[0].department,
              memberName: list[0].member_name,
              phone: list[0].phone,
            });
          } else {
            setSelectedSender({
              isAdmin: true,
              departmentName: 'الإدارة الرئيسية',
              memberName: teacher.teacher_name,
              phone: teacher.phone,
            });
          }
        })
        .catch(() => {
          setStaffList([]);
        });
    });

    return () => {
      registerWhatsAppPickerHandler(null);
    };
  }, [teacher.teacher_name, teacher.phone]);

  if (!pendingRequest) return null;

  const previewMessage = selectedSender
    ? applySenderDepartmentSignature(pendingRequest.message, selectedSender)
    : pendingRequest.message;

  const handleConfirmSend = (senderToUse: SenderDepartmentInfo) => {
    const signedMessage = applySenderDepartmentSignature(pendingRequest.message, senderToUse);
    if (pinForSession && !senderToUse.isAdmin) {
      setPinnedAdminOverrideSender(senderToUse);
    }
    const req = pendingRequest;
    setPendingRequest(null);
    void openWhatsAppDirectSafe(req.phone, signedMessage, req.targetWindowName);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto"
      dir="rtl"
    >
      <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-right my-6">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-teal-50/70 dark:bg-teal-950/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                تحديد قسم فريق العمل المرسل للرسالة
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                اختر القسم ليتم توقيع نهاية الرسالة باسمه قبل الفتح في واتساب
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPendingRequest(null)}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
              أقسام فرق العمل المسجلة:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
              {staffList.map((member) => {
                const isSelected =
                  selectedSender &&
                  !selectedSender.isAdmin &&
                  selectedSender.departmentName === member.department;
                const deptObj: SenderDepartmentInfo = {
                  isAdmin: false,
                  departmentName: member.department,
                  memberName: member.member_name,
                  phone: member.phone,
                };
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setSelectedSender(deptObj)}
                    onDoubleClick={() => handleConfirmSend(deptObj)}
                    className={`p-3 rounded-2xl border text-right transition flex flex-col gap-1 ${
                      isSelected
                        ? 'border-teal-600 bg-teal-50/80 dark:bg-teal-950/50 ring-2 ring-teal-500/30'
                        : 'border-slate-200 dark:border-slate-700 hover:border-teal-400 bg-slate-50/60 dark:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {formatDepartmentLabel(member.department)}
                      </span>
                      <Users className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">{member.member_name}</span>
                      {member.phone && (
                        <span className="inline-flex items-center gap-0.5 font-mono" dir="ltr">
                          <Phone className="w-2.5 h-2.5" />
                          {member.phone}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              {/* Explicit Admin option */}
              <button
                type="button"
                onClick={() =>
                  setSelectedSender({
                    isAdmin: true,
                    departmentName: 'الإدارة الرئيسية',
                    memberName: teacher.teacher_name,
                    phone: teacher.phone,
                  })
                }
                className={`p-3 rounded-2xl border text-right transition flex flex-col gap-1 ${
                  selectedSender?.isAdmin
                    ? 'border-amber-500 bg-amber-50/80 dark:bg-amber-950/40 ring-2 ring-amber-400/30'
                    : 'border-slate-200 dark:border-slate-700 hover:border-amber-400 bg-slate-50/60 dark:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    الإدارة (المستر)
                  </span>
                  <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {teacher.teacher_name}
                </span>
              </button>
            </div>
          </div>

          {/* Live Preview of Message with Signature */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400">
              <MessageSquare className="w-3.5 h-3.5 text-teal-600" />
              <span>معاينة نص الرسالة النهائي:</span>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
              {previewMessage}
            </div>
          </div>

          {/* Pin option */}
          {selectedSender && !selectedSender.isAdmin && (
            <button
              type="button"
              onClick={() => setPinForSession((v) => !v)}
              className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-teal-700 transition"
            >
              {pinForSession ? (
                <CheckSquare className="w-4 h-4 text-teal-600" />
              ) : (
                <Square className="w-4 h-4 text-slate-400" />
              )}
              <span>تثبيت ({formatDepartmentLabel(selectedSender.departmentName)}) للرسائل التالية في هذه الجلسة</span>
            </button>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setPendingRequest(null)}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={!selectedSender}
            onClick={() => selectedSender && handleConfirmSend(selectedSender)}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-xs shadow-sm transition active:scale-95"
          >
            <Send className="w-4 h-4" />
            <span>إرسال عبر واتساب</span>
          </button>
        </div>
      </div>
    </div>
  );
};
