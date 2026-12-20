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
  | 'department_attendance_payroll'
  | 'hr_manage_departments'
  | 'hr_manage_employees'
  | 'hr_record_attendance'
  | 'hr_edit_attendance'
  | 'hr_view_payroll'
  | 'hr_edit_payroll'
  | 'hr_approve_payroll'
  | 'hr_mark_payroll_paid'
  | 'hr_view_financial_reports'
  | 'files'
  | 'sounds'
  | 'storage-location'
  | 'backup';

export interface PermissionDefinition {
  key: AppPermissionKey;
  label: string;
  description: string;
  sensitiveHr?: boolean;
}

export const HR_GRANULAR_PERMISSION_KEYS: readonly AppPermissionKey[] = [
  'hr_manage_departments',
  'hr_manage_employees',
  'hr_record_attendance',
  'hr_edit_attendance',
  'hr_view_payroll',
  'hr_edit_payroll',
  'hr_approve_payroll',
  'hr_mark_payroll_paid',
  'hr_view_financial_reports',
] as const;

export const ALL_HR_SENSITIVE_PERMISSION_KEYS: readonly AppPermissionKey[] = [
  'department_attendance_payroll',
  ...HR_GRANULAR_PERMISSION_KEYS,
] as const;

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
    key: 'department_attendance_payroll',
    label: 'إدارة الأقسام والموظفين (صلاحية كاملة)',
    description: 'صلاحية شاملة للأقسام والموظفين والحضور والرواتب والتقارير المالية — لا تُمنح تلقائيًا',
    sensitiveHr: true,
  },
  {
    key: 'hr_manage_departments',
    label: 'إدارة أقسام العمل وإعداداتها',
    description: 'إنشاء وتعديل وتعطيل الأقسام ومواعيد العمل وسياسات التأخير',
    sensitiveHr: true,
  },
  {
    key: 'hr_manage_employees',
    label: 'إدارة الموظفين والنقل',
    description: 'إضافة وتعديل ونقل وتعطيل الموظفين وعرض ملفاتهم',
    sensitiveHr: true,
  },
  {
    key: 'hr_record_attendance',
    label: 'تسجيل حضور الموظفين والإجازات',
    description: 'تسجيل الحضور والانصراف والغياب والإجازات اليومية',
    sensitiveHr: true,
  },
  {
    key: 'hr_edit_attendance',
    label: 'تعديل حضور الموظفين والعطلات',
    description: 'تصحيح سجلات الحضور مع التدقيق وإدارة العطلات الرسمية',
    sensitiveHr: true,
  },
  {
    key: 'hr_view_payroll',
    label: 'عرض رواتب الموظفين',
    description: 'الاطلاع على الرواتب الشهرية وسجل الرواتب دون تعديل',
    sensitiveHr: true,
  },
  {
    key: 'hr_edit_payroll',
    label: 'تعديل الرواتب والتسويات',
    description: 'تغيير راتب موظف وإنشاء مسودات الرواتب وإضافة تسويات موثقة',
    sensitiveHr: true,
  },
  {
    key: 'hr_approve_payroll',
    label: 'اعتماد الرواتب الشهرية',
    description: 'تحويل مسودات الرواتب إلى حالة معتمد (Approved)',
    sensitiveHr: true,
  },
  {
    key: 'hr_mark_payroll_paid',
    label: 'تسجيل دفع الرواتب',
    description: 'تسجيل صرف الرواتب المعتمدة وتحويلها إلى مدفوع (Paid)',
    sensitiveHr: true,
  },
  {
    key: 'hr_view_financial_reports',
    label: 'عرض التقارير المالية للموظفين',
    description: 'الاطلاع على الإجماليات المالية وطباعة/تصدير تقارير الرواتب',
    sensitiveHr: true,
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

/**
 * Keys assigned by the "تحديد الكل" button in StaffTeamView.
 * Explicitly excludes all HR & payroll permissions so they are never granted accidentally.
 */
export const STANDARD_NON_HR_PERMISSION_KEYS: AppPermissionKey[] = APP_PERMISSIONS
  .filter((p) => !p.sensitiveHr)
  .map((p) => p.key);

const HR_SENSITIVE_KEY_SET: ReadonlySet<string> = new Set(ALL_HR_SENSITIVE_PERMISSION_KEYS);

export function hasAnyHrModulePermission(permissions: readonly string[] | null): boolean {
  if (permissions === null) return true; // Admin
  return permissions.some((key) => HR_SENSITIVE_KEY_SET.has(key));
}

export function isTabPermitted(tab: string, permissions: string[] | null): boolean {
  if (tab === 'staff-team') return false;
  if (tab === 'about') return true;
  if (!permissions) return true; // null means full Admin access
  if (tab === 'hr-departments' || tab === 'department_attendance_payroll') {
    return hasAnyHrModulePermission(permissions);
  }
  // 'subjects' shares permission with 'centers'
  const requiredKey = tab === 'subjects' ? 'centers' : tab;
  return permissions.includes(requiredKey);
}
