export type SoundEventKey =
  | 'attendance'
  | 'absence'
  | 'barcode_error'
  | 'payment'
  | 'whatsapp_send'
  | 'auto_message_done'
  | 'exam_grade'
  | 'export'
  | 'print'
  | 'save_files'
  | 'backup'
  | 'student_add_edit'
  | 'student_archive'
  | 'settings_save'
  | 'delete_alert';

export type SoundPresetId =
  | 'chime_up'
  | 'cash_register'
  | 'coin_cascade'
  | 'camera_shutter'
  | 'receipt_printer'
  | 'crystal_bell'
  | 'brass_fanfare'
  | 'success_fanfare'
  | 'harp_gliss'
  | 'piano_chord'
  | 'music_box'
  | 'kalimba_thumb'
  | 'organ_chord'
  | 'violin_pizzicato'
  | 'wind_chime'
  | 'church_bell'
  | 'doorbell_dingdong'
  | 'airport_chime'
  | 'marimba_wood'
  | 'drum_kick_snare'
  | 'wood_blocks'
  | 'bass_slap'
  | 'magic_sparkle'
  | 'power_chord'
  | 'stage_clear'
  | 'water_drop'
  | 'bubble_pop'
  | 'barcode_beep'
  | 'typewriter_click'
  | 'arcade_levelup'
  | 'laser_zap'
  | 'radar_ping'
  | 'whistle_up'
  | 'classic_phone'
  | 'morse_ok'
  | 'spring_boing'
  | 'sci_fi_warp'
  | 'soft_pop'
  | 'digital_pulse'
  | 'double_beep'
  | 'deep_gong'
  | 'soft_descend'
  | 'mute';

export interface SoundPreferences {
  enabled: boolean;
  events: Record<SoundEventKey, SoundPresetId>;
}

export interface TeacherSettings {
  id: number;
  teacher_name: string;
  subject_name: string;
  phone: string;
  app_password?: string;
  invoice_footer: string;
  whatsapp_attendance_template: string;
  whatsapp_absence_template: string;
  whatsapp_general_template: string;
  whatsapp_report_template: string;
  whatsapp_excellence_template?: string;
  whatsapp_missing_tools_template?: string;
  whatsapp_complaint_template?: string;
  whatsapp_group_template?: string;
  whatsapp_compensation_template?: string;
  whatsapp_exam_uncompleted_template?: string;
  whatsapp_exam_grade_template?: string;
  whatsapp_high_score_template?: string;
  whatsapp_exam_codes_file_template?: string;
  whatsapp_payment_template?: string;
  whatsapp_unpaid_months_template?: string;
  whatsapp_qr_template?: string;
  whatsapp_student_chat_template?: string;
  whatsapp_center_quick_template?: string;
  whatsapp_center_direct_template?: string;
  whatsapp_staff_chat_template?: string;
  sound_preferences?: string;
  currency_symbol: string;
  updated_at: string;
}

export interface StaffMember {
  id: number;
  department: string;
  member_name: string;
  phone: string;
  password?: string | null;
  permissions: string[];
  notes?: string;
  is_active: number;
  created_at: string;
}

export interface WhatsAppGroupLink {
  id: number;
  group_name: string;
  group_link: string;
  educational_group_id?: number | null;
  notes?: string;
  created_at: string;
}

export interface CustomMessageTemplate {
  id: number;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface SubjectItem {
  id: number;
  name: string;
  stage?: string;
  notes?: string;
  created_at: string;
}

export interface EducationalCenter {
  id: number;
  name: string;
  location: string;
  teacher_name?: string;
  teacher_phone?: string;
  assistant_name?: string;
  notes?: string;
  created_at: string;
  is_active: number;
  student_count?: number;
  group_count?: number;
}

export interface DayScheduleTime {
  start_time: string; // "16:00"
  end_time: string; // "18:00"
}

export interface EducationalGroup {
  id: number;
  center_id: number;
  center_name?: string;
  name: string;
  stage: string; // المرحلة التعليمية: الابتدائية، الإعدادية، الثانوية
  grade: string; // الصف الدراسي: الصف الأول الثانوي...
  subject: string;
  lesson_days: string[]; // ['الأحد', 'الثلاثاء']
  day_schedules?: Record<string, DayScheduleTime>; // موعد منفصل لكل يوم
  weekly_days_count?: number; // عدد أيام المجموعة خلال الأسبوع (1-7)
  hours_count?: number; // عدد ساعات المجموعة (1-12)
  start_time: string; // "16:00"
  end_time: string; // "18:00"
  price_per_lesson: number;
  monthly_price: number;
  whatsapp_group_link?: string | null;
  notes?: string;
  created_at: string;
  is_active: number;
  student_count?: number;
}

export interface Student {
  id: number;
  student_code: number;
  full_name: string;
  group_id: number;
  center_id: number;
  group_name?: string;
  center_name?: string;
  group_subject?: string;
  group_weekly_days_count?: number;
  subject?: string;
  stage: string;
  grade: string;
  parent_whatsapp: string;
  student_phone?: string;
  registration_date: string;
  has_sibling?: number; // 1 = yes, 0 = no
  discount_type?: 'none' | 'sibling' | 'special' | 'percentage' | 'fixed';
  discount_value?: number; // discount amount or percentage
  notes?: string;
  is_archived: number;
  created_at: string;
}

export interface AttendanceRecord {
  id: number;
  student_id: number;
  student_name?: string;
  student_code?: number;
  group_id: number;
  group_name?: string;
  group_subject?: string;
  center_id: number;
  center_name?: string;
  lesson_date: string; // YYYY-MM-DD
  status: 'present' | 'absent';
  attendance_time?: string; // HH:mm:ss
  homework_status: 'completed' | 'not_completed' | 'partial' | 'none';
  teacher_notes?: string;
  session_number?: number | null;
  late_minutes?: number | null;
  created_at: string;
  updated_at?: string;
}

export interface PaymentRecord {
  id: number;
  invoice_number: string;
  student_id: number;
  student_name?: string;
  student_code?: number;
  group_id: number;
  group_name?: string;
  center_id: number;
  center_name?: string;
  payment_type: 'lesson' | 'monthly' | 'booklet' | 'other';
  amount: number;
  payment_date: string; // YYYY-MM-DD
  payment_time: string; // HH:mm:ss
  associated_period: string; // e.g. "شهر نوفمبر 2026"
  notes?: string;
  created_at: string;
}

export interface Exam {
  id: number;
  center_id: number;
  center_name?: string;
  group_id: number;
  group_name?: string;
  exam_name: string;
  month: string; // YYYY-MM
  week_number: number; // 1 to 5
  exam_date: string; // YYYY-MM-DD
  max_score: number;
  is_no_exam: number; // 1 if no exam
  created_at: string;
  graded_count?: number;
  total_students?: number;
  average_score?: number;
}

export interface ExamGrade {
  id: number;
  exam_id: number;
  student_id: number;
  student_name?: string;
  student_code?: number;
  score: number | null;
  is_absent: number;
  notes?: string;
  created_at: string;
}

export interface WhatsAppLog {
  id: number;
  recipient_name: string;
  phone_number: string;
  message_type: 'attendance' | 'absence' | 'bulk' | 'financial' | 'report' | 'group_link';
  message_content: string;
  status: 'prepared' | 'opened_in_whatsapp' | 'confirmed_sent';
  created_at: string;
}

export interface BackupMetadata {
  id: number;
  backup_name: string;
  file_size: number;
  record_count: number;
  created_at: string;
  status: string;
}

export interface DashboardStats {
  totalStudents: number;
  presentToday: number;
  absentToday: number;
  dailyRevenue: number;
  monthlyRevenue: number;
  totalGroups: number;
  totalCenters: number;
  todayLessons: {
    group: EducationalGroup;
    centerName: string;
    studentCount: number;
    attendanceTaken: boolean;
  }[];
  recentPayments: PaymentRecord[];
  recentAttendance: AttendanceRecord[];
}
