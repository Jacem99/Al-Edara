import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  CreditCard,
  FileText,
  MessageSquare,
  Building2,
  Calendar,
  Settings,
  User,
  BookOpen,
  Shield,
  ArrowLeftRight,
  FileSpreadsheet,
  Volume2,
  FolderCheck,
  Info,
} from 'lucide-react';
import { isTabPermitted } from '../constants/permissions';

interface MoreMenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTab: (tab: string) => void;
  currentTab: string;
  activePermissions: string[] | null;
  activeDepartmentLabel: string;
  onSwitchDepartment: () => void;
}

export const MoreMenuDrawer: React.FC<MoreMenuDrawerProps> = ({
  isOpen,
  onClose,
  onSelectTab,
  currentTab,
  activePermissions,
  activeDepartmentLabel,
  onSwitchDepartment,
}) => {
  const menuItems = [
    {
      id: 'teacher-profile',
      title: 'بيانات المستر',
      description: 'الاسم، رقم الهاتف والواتساب، إعدادات الحساب',
      icon: User,
      color: 'text-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-300',
    },
    {
      id: 'staff-team',
      title: 'فريق العمل والصلاحيات',
      description: 'تسجيل فرق العمل والأقسام وتحديد صلاحيات كل قسم',
      icon: Shield,
      color: 'text-cyan-700 bg-cyan-50 dark:bg-cyan-950/50 dark:text-cyan-300',
    },
    {
      id: 'subjects',
      title: 'تسجيل المواد الدراسية',
      description: 'إضافة وتعديل المواد وربطها بالمجموعات',
      icon: BookOpen,
      color: 'text-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 dark:text-indigo-300',
    },
    {
      id: 'payments',
      title: 'الماليات والفواتير',
      description: 'سداد الاشتراكات، الإيصالات، وتقارير الإيرادات',
      icon: CreditCard,
      color: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300',
    },
    {
      id: 'report',
      title: 'تقرير الطالب الشامل',
      description: 'تقرير شهري مطبوع للحضور والامتحانات والمصروفات',
      icon: FileText,
      color: 'text-blue-700 bg-blue-50 dark:bg-blue-950/50 dark:text-blue-300',
    },
    {
      id: 'whatsapp',
      title: 'رسائل الواتساب والجروبات',
      description: 'إشعار الغياب، الحضور، الإرسال للجروبات عبر الرابط',
      icon: MessageSquare,
      color: 'text-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-300',
    },
    {
      id: 'centers',
      title: 'المراكز والمجموعات',
      description: 'إدارة السناتر، المجموعات الدراسية والأسعار',
      icon: Building2,
      color: 'text-purple-700 bg-purple-50 dark:bg-purple-950/50 dark:text-purple-300',
    },
    {
      id: 'schedule',
      title: 'الجدول الأسبوعي',
      description: 'مواعيد الحصص وتوزيع المجموعات على الأيام',
      icon: Calendar,
      color: 'text-amber-700 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-300',
    },
    {
      id: 'files',
      title: 'الملفات',
      description: 'طباعة وتصدير كل بيانات الأقسام (PDF / Excel)',
      icon: FileSpreadsheet,
      color: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300',
    },
    {
      id: 'sounds',
      title: 'الأصوات والتنبيهات',
      description: 'تخصيص أصوات الدفع، التصدير، الحفظ، والرسائل التلقائية',
      icon: Volume2,
      color: 'text-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-300',
    },
    {
      id: 'storage-location',
      title: 'مكان التخزين الدائم',
      description: 'مجلد البرنامج (Al-Edara) ومعرفة مسار حفظ كل البيانات',
      icon: FolderCheck,
      color: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300',
    },
    {
      id: 'backup',
      title: 'النسخ الاحتياطي والإعدادات',
      description: 'تصدير واستيراد SQLite .db وحماية البيانات',
      icon: Settings,
      color: 'text-slate-700 bg-slate-100 dark:bg-slate-800 dark:text-slate-200',
    },
    {
      id: 'about',
      title: 'About',
      description: 'MK HOUSE | Technology Solutions',
      icon: Info,
      color: 'text-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-300',
    },
  ].filter((item) => isTabPermitted(item.id, activePermissions));

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.02 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 lg:hidden"
        >
          <motion.div
            initial={{ y: '25%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '25%', opacity: 0 }}
            transition={{ duration: 0.025, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-white dark:bg-slate-900 rounded-t-3xl p-5 shadow-2xl border-t border-slate-200 dark:border-slate-800"
          >
            {/* Drag handle */}
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />

            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  قائمة الخدمات والأقسام
                </h3>
                <p className="text-[11px] text-teal-700 dark:text-teal-400 font-semibold mt-0.5">
                  القسم النشط: {activeDepartmentLabel}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSwitchDepartment();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 text-xs font-bold border border-teal-200 dark:border-teal-800"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>تبديل القسم</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4 max-h-[65vh] overflow-y-auto">
              {menuItems.map((item) => {
                const Icon = item.icon;
                const active = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      onClose();
                    }}
                    className={`flex items-center gap-3.5 p-3 rounded-2xl border text-right transition-all min-h-[52px] active:scale-[0.98] ${
                      active
                        ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.color}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span className="font-extrabold tracking-widest text-slate-400 dark:text-slate-500">MK HOUSE</span>
              <span className="font-semibold text-slate-700 dark:text-slate-300">الإصدار 1.0</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
