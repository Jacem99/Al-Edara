import { TeacherSettings } from '../types';

export type MessageTemplateKey =
  | 'whatsapp_attendance_template'
  | 'whatsapp_absence_template'
  | 'whatsapp_excellence_template'
  | 'whatsapp_missing_tools_template'
  | 'whatsapp_complaint_template'
  | 'whatsapp_compensation_template'
  | 'whatsapp_exam_uncompleted_template'
  | 'whatsapp_exam_grade_template'
  | 'whatsapp_high_score_template'
  | 'whatsapp_exam_codes_file_template'
  | 'whatsapp_payment_template'
  | 'whatsapp_unpaid_months_template'
  | 'whatsapp_report_template'
  | 'whatsapp_general_template'
  | 'whatsapp_group_template'
  | 'whatsapp_qr_template'
  | 'whatsapp_student_chat_template'
  | 'whatsapp_center_quick_template'
  | 'whatsapp_center_direct_template'
  | 'whatsapp_staff_chat_template';

export const LEGACY_DEFAULT_ATTENDANCE_TEMPLATE =
  'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nنحيطكم علماً بأن الطالب قد حضر حصة مادة {SUBJECT_NAME} اليوم {DATE} في تمام الساعة {ATTENDANCE_TIME}.\nحالة الواجب: {HOMEWORK_STATUS}\nملاحظات المدرس: {TEACHER_NOTES}\nمع تحيات: {TEACHER_NAME}';

export const DEFAULT_MESSAGE_TEMPLATES: Record<MessageTemplateKey, string> = {
  whatsapp_attendance_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nنحيطكم علماً بأن الطالب قد حضر حصة مادة {SUBJECT_NAME} اليوم {DATE} في تمام الساعة {ATTENDANCE_TIME}.\n{ATTENDANCE_DETAILS}\nمع تحيات: {TEACHER_NAME}',
  whatsapp_absence_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nنحيطكم علماً بغياب الطالب/ة اليوم {DATE} عن حصة {GROUP_NAME} بـ {CENTER_NAME}.\nيرجى التواصل لتعويض الحصة ومتابعة الدروس.\nمع تحيات: {TEACHER_NAME}',
  whatsapp_excellence_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nيسعدنا إبلاغكم بأن الطالب قد تميز وتألق في حصة اليوم {DATE} بمادة {SUBJECT_NAME} في مجموعة {GROUP_NAME}، وقدم تفاعلاً ومشاركة ممتازة ونموذجية استحق عليها التقدير 🌟👏.\nمع تحيات مستر: {TEACHER_NAME}\n📱 {TEACHER_PHONE}',
  whatsapp_missing_tools_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nنحيطكم علماً بأن الطالب/ة لم يأتِ بأدواته الدراسية كاملة خلال حصة اليوم {DATE} بمادة {SUBJECT_NAME} في مجموعة {GROUP_NAME}، يرجى المتابعة والتأكد من إحضار كافة الأدوات المطلوبة في الحصص القادمة حرصاً على استفادته الكاملة.\nمع تحيات مستر: {TEACHER_NAME}\n📱 {TEACHER_PHONE}',
  whatsapp_complaint_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nنحيطكم علماً بأن الطالب لم يكن في كامل تركيزه خلال حصة اليوم {DATE} بمادة {SUBJECT_NAME} في مجموعة {GROUP_NAME}، وحين تم اختباره شفوياً فيما تم شرحه من المستر فشل في الاختبار ولم يتمكن من الإجابة، وقد تم تنبيه الطالب لأكثر من مرة خلال الحصة للتركيز والالتزام. يرجى المتابعة والحرص معه في المنزل.\nمع تحيات مستر: {TEACHER_NAME}\n📱 {TEACHER_PHONE}',
  whatsapp_compensation_template:
    'السلام عليكم ورحمة الله وبركاته،\nمعكم مستر {TEACHER_NAME} - مادة ({SUBJECT_NAME}).\n\nنود إحاطتكم علماً بأن الطالب/ة: *{STUDENT_NAME}*\nلم يكمل حصص مجموعته المطلوبة ({REQUIRED_SESSIONS} حصص أسبوعياً) حتى الآن — حضر ({ATTENDED_SESSIONS}) حصة ومتبقي ({MISSING_SESSIONS}).\n\nيرجى حضور الطالب للتعويض في أي مجموعة مناسبة هذا الأسبوع حرصاً على عدم تسجيل الغياب وتراكم المنهج.\n\n📱 للتواصل مع المستر: {TEACHER_PHONE}',
  whatsapp_exam_uncompleted_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nنحيطكم علماً بأن الطالب لم يؤدِ امتحان (الأسبوع {WEEK_NUMBER}) لشهر ({MONTH}) بمادة {SUBJECT_NAME} لمجموعة ({GROUP_NAME})، يرجى إرسال الطالب لإكمال امتحان الأسبوع المحدد حرصاً على متابعة مستواه الدراسي وعدم تراكم التقييمات.\nمع تحيات مستر: {TEACHER_NAME}\n📱 للتواصل: {TEACHER_PHONE}',
  whatsapp_exam_grade_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nدرجة الطالب في {EXAM_NAME} (الأسبوع {WEEK_NUMBER}) لشهر ({MONTH}) بمادة {SUBJECT_NAME}:\nالدرجة: {SCORE} من {MAX_SCORE} ({PERCENTAGE}%).\nمع تحيات مستر: {TEACHER_NAME}\n📱 للتواصل: {TEACHER_PHONE}',
  whatsapp_high_score_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\n🌟 ألف مبروك! نهنئكم بحصول الطالب/ة على درجة عالية ومشرفة في {EXAM_NAME} (الأسبوع {WEEK_NUMBER}) لشهر ({MONTH}) بمادة {SUBJECT_NAME} لمجموعة ({GROUP_NAME}).\nالدرجة المحققة: {SCORE} من {MAX_SCORE} ({PERCENTAGE}%).\nنتمنى له دوام التفوق والنجاح 👏.\nمع تحيات مستر: {TEACHER_NAME}\n📱 للتواصل: {TEACHER_PHONE}',
  whatsapp_exam_codes_file_template:
    '📊 كشف درجات امتحان: {EXAM_NAME} (بالكود فقط)\n👥 المجموعة: {GROUP_NAME}\n📅 التاريخ: {EXAM_DATE} | النهاية العظمى: {MAX_SCORE} درجة\n🔒 تم إخفاء الأسماء وعرض الأكواد فقط حفاظاً على الخصوصية.\n👨‍🏫 {TEACHER_NAME} ({SUBJECT_NAME})',
  whatsapp_payment_template:
    'السلام عليكم ولي أمر الطالب {STUDENT_NAME}\nنحيطكم علماً باستلام مبلغ {AMOUNT} {CURRENCY} مقابل ({PERIOD}).\nرقم الإيصال: {INVOICE_NUMBER}\nالتاريخ: {DATE}\nمع تحيات: {TEACHER_NAME}',
  whatsapp_unpaid_months_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\nنحيطكم علماً بأن الطالب/ة عليه شهور ومستحقات مالية متبقية لم يتم سدادها حتى الآن عن: ({UNPAID_MONTHS}) بمادة {SUBJECT_NAME} لمجموعة ({GROUP_NAME} - {CENTER_NAME}).\nعدد الشهور المتبقية: {UNPAID_COUNT} | المبلغ المتبقي التقديري: {REMAINING_AMOUNT} {CURRENCY}.\nيرجى المبادرة بسداد المستحقات المتبقية في أقرب وقت ممكن.\nمع تحيات مستر: {TEACHER_NAME}\n📱 للتواصل: {TEACHER_PHONE}',
  whatsapp_report_template:
    'تقرير المتابعة الشامل للطالب/ة: {STUDENT_NAME}\nالمجموعة: {GROUP_NAME} ({CENTER_NAME})\nعن شهر: {MONTH}\nعدد أيام الحضور: {ATTENDANCE_DAYS} | الغياب: {ABSENCE_DAYS}\nمتوسط درجات الامتحانات: {AVERAGE_GRADE}%\nإجمالي المدفوعات: {TOTAL_PAYMENTS} {CURRENCY}\nمع تحيات: {TEACHER_NAME}',
  whatsapp_general_template:
    'السلام عليكم ولي أمر الطالب/ة: {STUDENT_NAME}\n{MESSAGE_CONTENT}\nمع تحيات: {TEACHER_NAME}',
  whatsapp_group_template:
    '📢 إعلان هام لطلاب مجموعة: {GROUP_NAME}\n📚 مادة: {SUBJECT_NAME} | 📅 التاريخ: {DATE}\n\n{MESSAGE_CONTENT}\n\nمع تحيات مستر: {TEACHER_NAME}\n📱 للتواصل: {TEACHER_PHONE}',
  whatsapp_qr_template:
    'السلام عليكم، مرفق كود الحضور (QR Code) الخاص بالطالب: {STUDENT_NAME}\nكود الطالب: #{STUDENT_CODE}\nالمجموعة: {GROUP_NAME} ({CENTER_NAME})\nمع تحيات: {TEACHER_NAME}',
  whatsapp_student_chat_template:
    'السلام عليكم ولي أمر الطالب {STUDENT_NAME}\nمع تحيات: {TEACHER_NAME}',
  whatsapp_center_quick_template:
    'السلام عليكم ورحمة الله وبركاته،\nمعكم مستر {TEACHER_NAME} - سنتر ({CENTER_NAME}).\n\nنود إحاطتكم علماً بخصوص:\n\n---\n📞 رقم هاتف وواتساب المستر المعتمد للسنتر: {TEACHER_PHONE}',
  whatsapp_center_direct_template:
    'السلام عليكم، تحياتي من سنتر {CENTER_NAME} - مستر {TEACHER_NAME}',
  whatsapp_staff_chat_template:
    'أهلاً {MEMBER_NAME} ({STAFF_DEPARTMENT}) - معكم مستر {TEACHER_NAME}',
};

export interface MessageTemplateMeta {
  key: MessageTemplateKey;
  label: string;
  locationHint: string;
  category: 'attendance' | 'exams_payments' | 'broadcasts' | 'quick_actions';
  variables: string[];
  accentClass?: string;
}

export const MESSAGE_TEMPLATE_DEFINITIONS: MessageTemplateMeta[] = [
  {
    key: 'whatsapp_attendance_template',
    label: 'قالب رسالة حضور الطالب',
    locationHint: 'يُستخدم في دفتر التحضير ومركز رسائل الواتساب عند إرسال إشعار الحضور',
    category: 'attendance',
    variables: [
      '{STUDENT_NAME}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{SUBJECT_NAME}',
      '{DATE}',
      '{ATTENDANCE_TIME}',
      '{ATTENDANCE_DETAILS}',
      '{HOMEWORK_STATUS}',
      '{TEACHER_NOTES}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_absence_template',
    label: 'قالب رسالة غياب الطالب',
    locationHint: 'يُستخدم في دفتر التحضير ومركز رسائل الواتساب عند إرسال إشعار الغياب',
    category: 'attendance',
    variables: [
      '{STUDENT_NAME}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{SUBJECT_NAME}',
      '{DATE}',
      '{TEACHER_NOTES}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_excellence_template',
    label: 'قالب رسالة تميز الطالب (تفاعل ومشاركة ممتازة)',
    locationHint: 'يُستخدم عند الضغط على زر التميز داخل دفتر الحضور',
    category: 'attendance',
    variables: [
      '{STUDENT_NAME}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{SUBJECT_NAME}',
      '{DATE}',
      '{ATTENDANCE_TIME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_missing_tools_template',
    label: 'قالب رسالة نقص أدوات الطالب',
    locationHint: 'يُستخدم عند الضغط على زر (نقص أدوات) بجانب التميز داخل دفتر الحضور',
    category: 'attendance',
    variables: [
      '{STUDENT_NAME}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{SUBJECT_NAME}',
      '{DATE}',
      '{ATTENDANCE_TIME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_complaint_template',
    label: 'قالب رسالة شكوى وتنبيه (عدم تركيز أو عدم اجتياز الاختبار الشفوي)',
    locationHint: 'يُستخدم عند الضغط على زر التنبيه/الشكوى داخل دفتر الحضور',
    category: 'attendance',
    variables: [
      '{STUDENT_NAME}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{SUBJECT_NAME}',
      '{DATE}',
      '{ATTENDANCE_TIME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_compensation_template',
    label: 'قالب تنبيه تعويض الحصص الأسبوعية الناقصة',
    locationHint: 'يُستخدم عند تنبيه ولي الأمر لتعويض حصص الطالب المتبقية خلال الأسبوع',
    category: 'attendance',
    variables: [
      '{STUDENT_NAME}',
      '{SUBJECT_NAME}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{REQUIRED_SESSIONS}',
      '{ATTENDED_SESSIONS}',
      '{MISSING_SESSIONS}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_exam_uncompleted_template',
    label: 'قالب تنبيه عدم أداء الامتحان الأسبوعي',
    locationHint: 'يُستخدم في صفحة الامتحانات والدرجات (فردي وجماعي لمن لم يؤدوا الامتحان)',
    category: 'exams_payments',
    variables: [
      '{STUDENT_NAME}',
      '{EXAM_NAME}',
      '{WEEK_NUMBER}',
      '{MONTH}',
      '{SUBJECT_NAME}',
      '{GROUP_NAME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_exam_grade_template',
    label: 'قالب إرسال درجة الامتحان للطالب',
    locationHint: 'يُستخدم عند إرسال درجة الطالب من صفحة الامتحانات والدرجات',
    category: 'exams_payments',
    variables: [
      '{STUDENT_NAME}',
      '{EXAM_NAME}',
      '{WEEK_NUMBER}',
      '{MONTH}',
      '{SUBJECT_NAME}',
      '{GROUP_NAME}',
      '{SCORE}',
      '{MAX_SCORE}',
      '{PERCENTAGE}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_high_score_template',
    label: 'قالب تهنئة الطلبة الحاصلين على درجة عالية',
    locationHint: 'يُستخدم في صفحة الامتحانات والدرجات عند إرسال تهنئة للطلبة الحاصلين على الدرجة المحددة عبر الواتساب',
    category: 'exams_payments',
    variables: [
      '{STUDENT_NAME}',
      '{EXAM_NAME}',
      '{WEEK_NUMBER}',
      '{MONTH}',
      '{SUBJECT_NAME}',
      '{GROUP_NAME}',
      '{SCORE}',
      '{MAX_SCORE}',
      '{PERCENTAGE}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_exam_codes_file_template',
    label: 'قالب رسالة إرسال ملف الدرجات بالكود للواتساب',
    locationHint: 'يُستخدم في صفحة الامتحانات والدرجات عند إرسال الملف المصدّر بالكود (لوحة الشرف) للواتساب',
    category: 'exams_payments',
    variables: [
      '{EXAM_NAME}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{EXAM_DATE}',
      '{MAX_SCORE}',
      '{WEEK_NUMBER}',
      '{MONTH}',
      '{SUBJECT_NAME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_payment_template',
    label: 'قالب رسالة إيصال السداد المالي',
    locationHint: 'يُستخدم عند مشاركة إيصال الدفع عبر الواتساب من صفحة المدفوعات والفواتير',
    category: 'exams_payments',
    variables: [
      '{STUDENT_NAME}',
      '{AMOUNT}',
      '{CURRENCY}',
      '{PERIOD}',
      '{INVOICE_NUMBER}',
      '{DATE}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_unpaid_months_template',
    label: 'طلبة عليها فلوس متبقية',
    locationHint: 'يُستخدم في صفحة الماليات وإيصالات السداد عند الضغط على زر (طلبة عليها شهور متبقية) وإرسال تنبيه عبر الواتساب',
    category: 'exams_payments',
    variables: [
      '{STUDENT_NAME}',
      '{STUDENT_CODE}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{SUBJECT_NAME}',
      '{UNPAID_MONTHS}',
      '{UNPAID_COUNT}',
      '{REMAINING_AMOUNT}',
      '{CURRENCY}',
      '{DATE}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_report_template',
    label: 'قالب تقرير المتابعة الشهري الشامل',
    locationHint: 'يُستخدم عند إرسال ملخص تقرير الطالب الشهري من صفحة التقارير',
    category: 'exams_payments',
    variables: [
      '{STUDENT_NAME}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{SUBJECT_NAME}',
      '{MONTH}',
      '{ATTENDANCE_DAYS}',
      '{ABSENCE_DAYS}',
      '{AVERAGE_GRADE}',
      '{TOTAL_PAYMENTS}',
      '{CURRENCY}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_group_template',
    label: 'قالب رسالة جروبات الواتساب (عبر الروابط)',
    locationHint: 'يُستخدم في تبويب إرسال للجروبات (روابط) داخل مركز الواتساب',
    category: 'broadcasts',
    variables: [
      '{GROUP_NAME}',
      '{MESSAGE_CONTENT}',
      '{GROUP_LINK}',
      '{SUBJECT_NAME}',
      '{DATE}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_general_template',
    label: 'قالب الإعلانات الجماعية لأولياء الأمور',
    locationHint: 'يُستخدم في تبويب إعلانات جماعية داخل مركز الواتساب',
    category: 'broadcasts',
    variables: [
      '{STUDENT_NAME}',
      '{MESSAGE_CONTENT}',
      '{SUBJECT_NAME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_qr_template',
    label: 'قالب رسالة بطاقة QR Code للطالب',
    locationHint: 'يُستخدم عند إرسال بطاقة كود QR للطالب أو ولي الأمر عبر الواتساب',
    category: 'quick_actions',
    variables: [
      '{STUDENT_NAME}',
      '{STUDENT_CODE}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_student_chat_template',
    label: 'قالب بدء المحادثة السريعة من صفحة الطلاب',
    locationHint: 'يُستخدم عند الضغط على أيقونة الواتساب بجانب اسم الطالب في سجل الطلاب',
    category: 'quick_actions',
    variables: [
      '{STUDENT_NAME}',
      '{STUDENT_CODE}',
      '{GROUP_NAME}',
      '{CENTER_NAME}',
      '{SUBJECT_NAME}',
      '{TEACHER_NAME}',
      '{TEACHER_PHONE}',
      '{DEPARTMENT_NAME}',
    ],
  },
  {
    key: 'whatsapp_center_quick_template',
    label: 'قالب الرسالة السريعة من بطاقة السنتر بالرئيسية',
    locationHint: 'يُستخدم لتعبئة نص الرسالة عند فتح نافذة التواصل السريع لسنتر من الصفحة الرئيسية',
    category: 'quick_actions',
    variables: ['{CENTER_NAME}', '{TEACHER_NAME}', '{TEACHER_PHONE}', '{DEPARTMENT_NAME}'],
  },
  {
    key: 'whatsapp_center_direct_template',
    label: 'قالب التواصل المباشر من صفحة المراكز والمجموعات',
    locationHint: 'يُستخدم عند الضغط على زر واتساب السنتر في صفحة المراكز والمجموعات',
    category: 'quick_actions',
    variables: ['{CENTER_NAME}', '{TEACHER_NAME}', '{TEACHER_PHONE}', '{DEPARTMENT_NAME}'],
  },
  {
    key: 'whatsapp_staff_chat_template',
    label: 'قالب مراسلة عضو فريق العمل',
    locationHint: 'يُستخدم عند الضغط على مراسلة واتساب بجانب أحد أعضاء فريق العمل',
    category: 'quick_actions',
    variables: ['{MEMBER_NAME}', '{STAFF_DEPARTMENT}', '{TEACHER_NAME}', '{TEACHER_PHONE}'],
  },
];

export function normalizeAttendanceTemplate(template?: string | null): string {
  if (!template || !template.trim()) {
    return DEFAULT_MESSAGE_TEMPLATES.whatsapp_attendance_template;
  }
  const normalized = template.replace(/\r\n/g, '\n').trim();
  if (normalized === LEGACY_DEFAULT_ATTENDANCE_TEMPLATE) {
    return DEFAULT_MESSAGE_TEMPLATES.whatsapp_attendance_template;
  }
  // If user kept the standard two-line homework/notes block inside an edited template,
  // upgrade just that block to the structured bullet format without touching custom wording.
  const upgraded = normalized.replace(
    /حالة الواجب:\s*\{HOMEWORK_STATUS\}\s*\n\s*ملاحظات المدرس:\s*\{TEACHER_NOTES\}/g,
    '{ATTENDANCE_DETAILS}'
  );
  return upgraded;
}

export function getTemplateOrDefault(
  teacher: Partial<TeacherSettings> | null | undefined,
  key: MessageTemplateKey
): string {
  const raw = teacher?.[key];
  if (key === 'whatsapp_attendance_template') {
    return normalizeAttendanceTemplate(raw);
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    return raw;
  }
  return DEFAULT_MESSAGE_TEMPLATES[key];
}
