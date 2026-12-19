export type AppPermissionKey =
  | 'dashboard'
  | 'attendance'
  | 'students'
  | 'exams'
  | 'payments'
  | 'report'
  | 'whatsapp'
  | 'centers'
  | 'schedule'
  | 'teacher-profile'
  | 'staff-team'
  | 'files'
  | 'sounds'
  | 'storage-location'
  | 'backup';

export interface PermissionDefinition {
  key: AppPermissionKey;
  label: string;
  description: string;
}

export const APP_PERMISSIONS: PermissionDefinition[] = [
  {
    key: 'dashboard',
    label: 'الصفحة الرئيسية والإحصائيات',
    description: 'عرض الملخص اليومي والبحث السريع',
  },
  {
    key: 'attendance',
    label: 'تسجيل الحضور والغياب',
    description: 'تحضير الحصص وتقييم الواجب وإرسال إشعارات الحصة',
  },
  {
    key: 'students',
    label: 'شؤون الطلاب',
    description: 'إضافة وتعديل وحذف ونقل الطلاب',
  },
  {
    key: 'exams',
    label: 'الامتحانات والدرجات',
    description: 'إنشاء الامتحانات ورصد الدرجات ومتابعة المتغيبين',
  },
  {
    key: 'payments',
    label: 'الماليات والفواتير',
    description: 'تسجيل المدفوعات وطباعة الإيصالات ومراجعة الإيرادات',
  },
  {
    key: 'report',
    label: 'تقرير الطالب الشامل',
    description: 'استعراض وطباعة وإرسال تقارير المتابعة الشهرية',
  },
  {
    key: 'whatsapp',
    label: 'رسائل الواتساب والجروبات',
    description: 'إرسال رسائل أولياء الأمور وجروبات الواتساب وتعديل القوالب',
  },
  {
    key: 'centers',
    label: 'المراكز والمجموعات والمواد',
    description: 'إدارة السناتر والمجموعات والمواد الدراسية',
  },
  {
    key: 'schedule',
    label: 'الجدول الأسبوعي',
    description: 'عرض مواعيد الحصص الأسبوعية',
  },
  {
    key: 'teacher-profile',
    label: 'بيانات المستر والإعدادات',
    description: 'تعديل اسم ورقم المستر وكلمة مرور التطبيق',
  },
  {
    key: 'staff-team',
    label: 'فريق العمل والصلاحيات',
    description: 'تسجيل فرق العمل وتحديد صلاحيات كل قسم',
  },
  {
    key: 'files',
    label: 'الملفات والطباعة والتصدير',
    description: 'طباعة وتصدير بيانات كل أقسام البرنامج PDF أو Excel',
  },
  {
    key: 'sounds',
    label: 'الأصوات وتنبيهات البرنامج',
    description: 'تخصيص أصوات الدفع والتصدير وحفظ الملفات والنسخ الاحتياطي والرسائل',
  },
  {
    key: 'storage-location',
    label: 'مكان التخزين الدائم ومجلد البرنامج',
    description: 'معرفة أماكن حفظ كل البيانات على الجهاز وربط مجلد Al-Edara',
  },
  {
    key: 'backup',
    label: 'النسخ الاحتياطي وملفات الجهاز',
    description: 'تصدير واستيراد قاعدة البيانات وربط ملف الجهاز',
  },
];

export const ALL_PERMISSION_KEYS: AppPermissionKey[] = APP_PERMISSIONS.map((p) => p.key);

export function isTabPermitted(tab: string, permissions: string[] | null): boolean {
  if (tab === 'about') return true;
  if (!permissions) return true; // null means full Admin access
  // 'subjects' shares permission with 'centers'
  const requiredKey = tab === 'subjects' ? 'centers' : tab;
  return permissions.includes(requiredKey);
}
