/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Al-Edara Offline Sound Service
 * Synthesized using standard Web Audio API (Zero external assets, 100% offline)
 * Preferences are stored permanently in SQLite (teachers_settings.sound_preferences).
 */

import { SoundEventKey, SoundPreferences, SoundPresetId, TeacherSettings } from '../types';

export interface SoundPresetOption {
  id: SoundPresetId;
  label: string;
  description: string;
  group: string;
}

export interface SoundEventDefinition {
  key: SoundEventKey;
  label: string;
  description: string;
  defaultPreset: SoundPresetId;
}

export const SOUND_PRESET_OPTIONS: SoundPresetOption[] = [
  // 1. مالية وتجارية وباركود
  {
    id: 'cash_register',
    label: 'رنة الكاشير (فتح الدرج + جرس)',
    description: 'تكة درج النقود مع رنة جرس معدنية مزدوجة',
    group: 'أصوات مالية ومسح سريع',
  },
  {
    id: 'coin_cascade',
    label: 'رنة عملات معدنية متتالية',
    description: 'سلسلة 5 رنات معدنية سريعة متصاعدة',
    group: 'أصوات مالية ومسح سريع',
  },
  {
    id: 'barcode_beep',
    label: 'صافرة جهاز الباركود الحقيقي',
    description: 'بيب حاد وسريع يشبه قارئ الباركود الليزري',
    group: 'أصوات مالية ومسح سريع',
  },
  {
    id: 'typewriter_click',
    label: 'تكة زر ميكانيكية حادة',
    description: 'نقرة ميكانيكية قصيرة وواضحة للضغط والتأكيد',
    group: 'أصوات مالية ومسح سريع',
  },
  {
    id: 'camera_shutter',
    label: 'صوت غالق الكاميرا (لقطة)',
    description: 'نقرة ميكانيكية مزدوجة تشبه التقاط صورة بالكاميرا',
    group: 'أصوات مالية ومسح سريع',
  },
  {
    id: 'receipt_printer',
    label: 'صوت طابعة الفواتير السريع',
    description: 'نبضات طباعة حرارية سريعة ومتتالية لإصدار الإيصال',
    group: 'أصوات مالية ومسح سريع',
  },

  // 2. نغمات موسيقية وأجراس
  {
    id: 'piano_chord',
    label: 'وتر بيانو دافئ وممتد',
    description: 'عزف متناغم لـ 5 نغمات بيانو دافئة معاً',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'harp_gliss',
    label: 'تدرج قيثارة سحري (7 نغمات)',
    description: 'تمرير سريع وناعم على أوتار القيثارة',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'music_box',
    label: 'صندوق الموسيقى الكلاسيكي',
    description: 'نغمات ناعمة ورقيقة تشبه صندوق الموسيقى المعدني',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'kalimba_thumb',
    label: 'آلة كاليمبا (نغمات خشبية دافئة)',
    description: 'عزف لطيف وهادئ بأوتار الكاليمبا الإفريقية',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'organ_chord',
    label: 'وتر أورغ فخم وممتد',
    description: 'صوت أورغ كلاسيكي غني ومتعدد الطبقات',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'violin_pizzicato',
    label: 'نقر أوتار الكمان (بيتزيكاتو)',
    description: 'ضربات وترية قصيرة وسريعة بأسلوب الأوركسترا',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'wind_chime',
    label: 'أجراس الرياح الزجاجية',
    description: 'تتابع أجراس كريستالية خفيفة متلألئة في الهواء',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'airport_chime',
    label: 'نغمة إعلان المطار (4 نغمات)',
    description: 'نغمة كلاسيكية متزنة لإشعارات الانتهاء والتنبيه',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'doorbell_dingdong',
    label: 'جرس الباب الكلاسيكي (دينج دونج)',
    description: 'رنتان متباينتان واضحتان بطنين دافئ طويل',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'church_bell',
    label: 'جرس برونزي عميق وطويل',
    description: 'دقة جرس معدني ثقيل برنين قوي ومهيب',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'marimba_wood',
    label: 'نقرة خشبية (ماريمبا دافئة)',
    description: 'صوت طرق خشبي مجوّف دافئ وسريع',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'crystal_bell',
    label: 'جرس الكريستال اللامع',
    description: 'رنة جرس زجاجية عالية الطبقات مع صدى طويل',
    group: 'آلات موسيقية وأجراس',
  },
  {
    id: 'deep_gong',
    label: 'صنج نحاسي عميق (جونج)',
    description: 'نغمة ختام فخمة وعميقة برنين طويل وهادئ',
    group: 'آلات موسيقية وأجراس',
  },

  // 3. إيقاعات وضربات إيقاعية
  {
    id: 'drum_kick_snare',
    label: 'إيقاع طبلة وسنير (بوم - تش)',
    description: 'ضربة باس قوية يتبعها إيقاع سنير واضح وسريع',
    group: 'إيقاعات وضربات موسيقية',
  },
  {
    id: 'wood_blocks',
    label: 'كتل خشبية إيقاعية (توك - تيك)',
    description: 'نقرتان خشبيتان بإيقاع حاد ومميز جداً',
    group: 'إيقاعات وضربات موسيقية',
  },
  {
    id: 'bass_slap',
    label: 'ضربة جيتار باس (فانك)',
    description: 'نغمة باس إيقاعية عميقة وحماسية',
    group: 'إيقاعات وضربات موسيقية',
  },

  // 4. نغمات إنجاز واحتفال
  {
    id: 'brass_fanfare',
    label: 'بوق انتصار نحاسي (فانفير)',
    description: 'نغمة بوق حماسية واضحة ومميزة للإنجازات الكبرى',
    group: 'نغمات الإنجاز والنجاح',
  },
  {
    id: 'stage_clear',
    label: 'نغمة التتويج وإنهاء المرحلة',
    description: 'مقطوعة احتفالية من 6 نغمات حماسية متتابعة',
    group: 'نغمات الإنجاز والنجاح',
  },
  {
    id: 'magic_sparkle',
    label: 'بريق سحري متلألئ',
    description: 'شلال سريع من 8 نغمات عالية متلألئة ومبهجة',
    group: 'نغمات الإنجاز والنجاح',
  },
  {
    id: 'power_chord',
    label: 'ضربة جيتار روك حماسية',
    description: 'وتر قوي بطابع الروك لإظهار القوة والإنجاز',
    group: 'نغمات الإنجاز والنجاح',
  },
  {
    id: 'arcade_levelup',
    label: 'نغمة ألعاب 8-Bit كلاسيكية',
    description: 'نغمة ريترو إلكترونية مرحة لصعود المستوى',
    group: 'نغمات الإنجاز والنجاح',
  },
  {
    id: 'success_fanfare',
    label: 'نغمة إتمام رباعية مشرقة',
    description: 'تتابع رباعي سريع ومبهج لنجاح النسخ والحفظ',
    group: 'نغمات الإنجاز والنجاح',
  },
  {
    id: 'chime_up',
    label: 'سلم ثلاثي صاعد ناعم',
    description: 'ثلاث نغمات صاعدة متوازنة ومريحة للأذن',
    group: 'نغمات الإنجاز والنجاح',
  },

  // 5. مؤثرات صوتية وتنبيهات
  {
    id: 'classic_phone',
    label: 'رنين هاتف مكتبي كلاسيكي',
    description: 'رنتا جرس سريع لافت للانتباه مثل الهاتف القديم',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'morse_ok',
    label: 'إشارة مورس اللاسلكية (OK)',
    description: 'نبضات تلغراف لاسلكية قصيرة ومنظمة',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'spring_boing',
    label: 'نغمة زنبرك مرحة (بوينج)',
    description: 'صوت ارتداد زنبركي مرن ومرح',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'sci_fi_warp',
    label: 'بوابة فضاء مستقبلية',
    description: 'مؤثر صوتي متموج بطابع الخيال العلمي',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'water_drop',
    label: 'قطرة ماء مع صدى',
    description: 'صوت سقوط قطرة ماء حقيقية مع ارتداد خفيف',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'bubble_pop',
    label: 'فقاعات هواء متتالية',
    description: 'ثلاث فقاعات هواء مرحة ومتصاعدة',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'radar_ping',
    label: 'إشارة سونار / رادار غواصة',
    description: 'نبضة رادار دقيقة مع صدى بعيد مميز',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'whistle_up',
    label: 'صفارة انزلاق صاعدة',
    description: 'صوت صفارة ينزلق بسلاسة من الأسفل للأعلى',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'laser_zap',
    label: 'نبضة ليزر إلكترونية سريعة',
    description: 'مؤثر مستقبلي سريع وواضح من الأعلى للأسفل',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'double_beep',
    label: 'تنبيه رقمي مزدوج حازم',
    description: 'صافرتان إلكترونيتان واضحتان للفت الانتباه',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'digital_pulse',
    label: 'ضربة باس + نقرة تأكيد',
    description: 'دمج صوت عميق منخفض مع نقرة تأكيد ذكية',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'soft_pop',
    label: 'نقرة فقاعة خفيفة جداً',
    description: 'صوت خفيف وسريع لا يسبب إزعاجاً',
    group: 'مؤثرات صوتية وتنبيهات',
  },
  {
    id: 'soft_descend',
    label: 'هبوط عميق للحذف والتنبيه',
    description: 'صوت باس هابط واضح عند الحذف أو الخطأ',
    group: 'مؤثرات صوتية وتنبيهات',
  },

  // 6. كتم
  {
    id: 'mute',
    label: 'صامت (بدون صوت)',
    description: 'كتم الصوت لهذه العملية فقط',
    group: 'بدون صوت',
  },
];

export const SOUND_EVENT_DEFINITIONS: SoundEventDefinition[] = [
  {
    key: 'attendance',
    label: 'صوت تسجيل الحضور والباركود',
    description: 'يعمل عند تحضير الطالب بالضغط أو بمسح الكود بالكاميرا أو القارئ أو التعويض',
    defaultPreset: 'barcode_beep',
  },
  {
    key: 'absence',
    label: 'صوت تسجيل الغياب',
    description: 'يعمل عند تسجيل غياب طالب أو تغييب غير المكتملين أو غياب الحصة الأسبوعية',
    defaultPreset: 'double_beep',
  },
  {
    key: 'barcode_error',
    label: 'صوت خطأ الباركود / كود غير مسجل',
    description: 'يعمل عند مسح كود غير صالح أو البحث عن طالب غير موجود أثناء التحضير',
    defaultPreset: 'laser_zap',
  },
  {
    key: 'payment',
    label: 'صوت الدفع والتحصيل',
    description: 'يعمل فور تسجيل دفعة مالية جديدة أو إصدار إيصال سداد',
    defaultPreset: 'cash_register',
  },
  {
    key: 'whatsapp_send',
    label: 'صوت إرسال رسالة واتساب',
    description: 'يعمل عند فتح أو إرسال رسالة واتساب للطالب أو ولي الأمر',
    defaultPreset: 'bubble_pop',
  },
  {
    key: 'auto_message_done',
    label: 'صوت انتهاء الرسالة التلقائية',
    description: 'يعمل عند إتمام إرسال قائمة رسائل الواتساب التلقائية بالكامل',
    defaultPreset: 'deep_gong',
  },
  {
    key: 'exam_grade',
    label: 'صوت الامتحانات ورصد الدرجات',
    description: 'يعمل عند إنشاء أو تعديل امتحان أو حفظ وتعديل درجات الطلاب',
    defaultPreset: 'chime_up',
  },
  {
    key: 'export',
    label: 'صوت التصدير (PDF / Excel)',
    description: 'يعمل عند اكتمال تصدير كشوف أو تقارير PDF و Excel',
    defaultPreset: 'airport_chime',
  },
  {
    key: 'print',
    label: 'صوت الطباعة الفورية',
    description: 'يعمل عند إرسال إيصال أو تقرير أو كشف درجات للطباعة',
    defaultPreset: 'receipt_printer',
  },
  {
    key: 'save_files',
    label: 'صوت حفظ الملفات على الجهاز',
    description: 'يعمل عند حفظ بطاقات QR أو ملفات على مجلد الجهاز أو ربط ملف الجهاز',
    defaultPreset: 'water_drop',
  },
  {
    key: 'backup',
    label: 'صوت النسخ الاحتياطي والاستعادة',
    description: 'يعمل عند تصدير نسخة احتياطية .db أو .json أو الاستعادة والمزامنة الدائمة',
    defaultPreset: 'brass_fanfare',
  },
  {
    key: 'student_add_edit',
    label: 'صوت إضافة وتعديل واستيراد الطلاب',
    description: 'يعمل عند إضافة طالب جديد أو تعديل بياناته أو نقله أو استيراد ملف طلاب',
    defaultPreset: 'piano_chord',
  },
  {
    key: 'student_archive',
    label: 'صوت أرشفة واستعادة الطلاب',
    description: 'يعمل عند نقل الطالب إلى الأرشيف أو استعادته للنشاط مرة أخرى',
    defaultPreset: 'typewriter_click',
  },
  {
    key: 'settings_save',
    label: 'صوت حفظ الإعدادات والأقسام',
    description: 'يعمل عند حفظ بيانات المستر، القوالب، المجموعات، السناتر، فريق العمل، أو فتح القسم',
    defaultPreset: 'soft_pop',
  },
  {
    key: 'delete_alert',
    label: 'صوت الحذف والتنبيه',
    description: 'يعمل عند حذف طالب، إيصال، امتحان، مجموعة، سجل حضور، أو ظهور تنبيه خطأ',
    defaultPreset: 'soft_descend',
  },
];

export const DEFAULT_SOUND_PREFERENCES: SoundPreferences = {
  enabled: true,
  events: {
    attendance: 'barcode_beep',
    absence: 'double_beep',
    barcode_error: 'laser_zap',
    payment: 'cash_register',
    whatsapp_send: 'bubble_pop',
    auto_message_done: 'deep_gong',
    exam_grade: 'chime_up',
    export: 'airport_chime',
    print: 'receipt_printer',
    save_files: 'water_drop',
    backup: 'brass_fanfare',
    student_add_edit: 'piano_chord',
    student_archive: 'typewriter_click',
    settings_save: 'soft_pop',
    delete_alert: 'soft_descend',
  },
};

const VALID_PRESETS = new Set<SoundPresetId>(SOUND_PRESET_OPTIONS.map((p) => p.id));

export function parseSoundPreferences(raw?: string | null): SoundPreferences {
  const baseEvents = { ...DEFAULT_SOUND_PREFERENCES.events };
  if (!raw || typeof raw !== 'string' || raw.trim() === '') {
    return { enabled: true, events: baseEvents };
  }
  try {
    const parsed = JSON.parse(raw);
    const enabled = typeof parsed?.enabled === 'boolean' ? parsed.enabled : true;
    const rawEvents = parsed?.events && typeof parsed.events === 'object' ? parsed.events : {};
    (Object.keys(baseEvents) as SoundEventKey[]).forEach((key) => {
      const candidate = rawEvents[key] as SoundPresetId | undefined;
      if (candidate && VALID_PRESETS.has(candidate)) {
        baseEvents[key] = candidate;
      }
    });
    return { enabled, events: baseEvents };
  } catch {
    return { enabled: true, events: baseEvents };
  }
}

interface SynthStep {
  freq: number;
  endFreq?: number;
  delay: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  filterFreq?: number;
  filterEndFreq?: number;
  detune?: number;
}

class SoundService {
  private ctx: AudioContext | null = null;
  private activeVoiceGroup: GainNode | null = null;
  private preferences: SoundPreferences = {
    enabled: DEFAULT_SOUND_PREFERENCES.enabled,
    events: { ...DEFAULT_SOUND_PREFERENCES.events },
  };

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private getFreshVoiceBus(cutPrevious: boolean): { ctx: AudioContext; bus: GainNode } | null {
    const ctx = this.getAudioContext();
    if (!ctx) return null;
    if (cutPrevious && this.activeVoiceGroup) {
      try {
        const now = ctx.currentTime;
        this.activeVoiceGroup.gain.cancelScheduledValues(now);
        this.activeVoiceGroup.gain.setValueAtTime(this.activeVoiceGroup.gain.value, now);
        this.activeVoiceGroup.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
      } catch {
        // ignore cleanup errors
      }
    }
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1.0, ctx.currentTime);
    bus.connect(ctx.destination);
    if (cutPrevious) {
      this.activeVoiceGroup = bus;
    }
    return { ctx, bus };
  }

  setPreferences(prefs: SoundPreferences): void {
    this.preferences = {
      enabled: Boolean(prefs.enabled),
      events: {
        ...DEFAULT_SOUND_PREFERENCES.events,
        ...(prefs.events || {}),
      },
    };
  }

  getPreferences(): SoundPreferences {
    return {
      enabled: this.preferences.enabled,
      events: { ...this.preferences.events },
    };
  }

  syncFromTeacher(teacher: Pick<TeacherSettings, 'sound_preferences'> | null | undefined): void {
    this.setPreferences(parseSoundPreferences(teacher?.sound_preferences));
  }

  private scheduleSynth(
    steps: SynthStep[],
    noiseBursts: {
      delay: number;
      duration: number;
      filterFreq: number;
      q?: number;
      gain?: number;
      filterType?: BiquadFilterType;
    }[] = [],
    cutPrevious = false
  ): void {
    const setup = this.getFreshVoiceBus(cutPrevious);
    if (!setup) return;
    const { ctx, bus } = setup;
    const now = ctx.currentTime;

    steps.forEach((step) => {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      const startAt = now + step.delay;
      const peakGain = step.gain ?? 0.2;
      const attack = step.attack ?? 0.012;

      osc.type = step.type ?? 'sine';
      osc.frequency.setValueAtTime(Math.max(20, step.freq), startAt);
      if (step.detune) {
        osc.detune.setValueAtTime(step.detune, startAt);
      }
      if (step.endFreq) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(20, step.endFreq),
          startAt + step.duration
        );
      }

      gainNode.gain.setValueAtTime(0.0001, startAt);
      gainNode.gain.linearRampToValueAtTime(peakGain, startAt + Math.min(attack, step.duration * 0.4));
      gainNode.gain.exponentialRampToValueAtTime(0.0001, startAt + step.duration);

      if (step.filterFreq) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(step.filterFreq, startAt);
        if (step.filterEndFreq) {
          filter.frequency.exponentialRampToValueAtTime(
            Math.max(60, step.filterEndFreq),
            startAt + step.duration
          );
        }
        osc.connect(filter);
        filter.connect(gainNode);
      } else {
        osc.connect(gainNode);
      }

      gainNode.connect(bus);
      osc.start(startAt);
      osc.stop(startAt + step.duration + 0.04);
    });

    noiseBursts.forEach((burst) => {
      const sampleCount = Math.max(128, Math.floor(ctx.sampleRate * burst.duration));
      const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = burst.filterType ?? 'bandpass';
      filter.frequency.setValueAtTime(burst.filterFreq, now + burst.delay);
      filter.Q.setValueAtTime(burst.q ?? 2.0, now + burst.delay);

      const gainNode = ctx.createGain();
      const startAt = now + burst.delay;
      gainNode.gain.setValueAtTime(burst.gain ?? 0.25, startAt);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, startAt + burst.duration);

      src.connect(filter);
      filter.connect(gainNode);
      gainNode.connect(bus);
      src.start(startAt);
      src.stop(startAt + burst.duration + 0.02);
    });
  }

  playPreset(presetId: SoundPresetId, bypassMuteAll = false): void {
    if (!bypassMuteAll && !this.preferences.enabled) return;
    if (presetId === 'mute') return;

    const cutPrevious = bypassMuteAll;

    switch (presetId) {
      case 'cash_register':
        // Mechanical drawer snap + crisp twin metallic register bell
        this.scheduleSynth(
          [
            { freq: 185, endFreq: 95, delay: 0, duration: 0.07, type: 'triangle', gain: 0.26, attack: 0.004 },
            { freq: 1975.5, delay: 0.075, duration: 0.22, type: 'sine', gain: 0.22, attack: 0.004 },
            { freq: 3951.0, delay: 0.075, duration: 0.14, type: 'sine', gain: 0.08, attack: 0.004 },
            { freq: 2637.0, delay: 0.16, duration: 0.55, type: 'sine', gain: 0.24, attack: 0.004 },
            { freq: 5274.0, delay: 0.16, duration: 0.3, type: 'sine', gain: 0.07, attack: 0.004 },
          ],
          [{ delay: 0, duration: 0.045, filterFreq: 3200, q: 1.4, gain: 0.3 }],
          cutPrevious
        );
        break;

      case 'coin_cascade':
        // Fast bouncing coin shower (5 bright sparkling hits)
        this.scheduleSynth(
          [
            { freq: 1174.7, delay: 0, duration: 0.11, type: 'triangle', gain: 0.19, attack: 0.003 },
            { freq: 1480.0, delay: 0.055, duration: 0.11, type: 'triangle', gain: 0.2, attack: 0.003 },
            { freq: 1760.0, delay: 0.11, duration: 0.12, type: 'triangle', gain: 0.21, attack: 0.003 },
            { freq: 2217.5, delay: 0.16, duration: 0.15, type: 'sine', gain: 0.22, attack: 0.003 },
            { freq: 2960.0, delay: 0.21, duration: 0.34, type: 'sine', gain: 0.2, attack: 0.003 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'barcode_beep':
        // Razor-sharp authentic handheld laser barcode scanner beep
        this.scheduleSynth(
          [
            { freq: 2450, delay: 0, duration: 0.085, type: 'square', gain: 0.14, attack: 0.002, filterFreq: 4200 },
            { freq: 2450, delay: 0, duration: 0.085, type: 'sine', gain: 0.16, attack: 0.002 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'typewriter_click':
        // Crisp tactile mechanical switch click + subtle pop
        this.scheduleSynth(
          [
            { freq: 580, endFreq: 210, delay: 0, duration: 0.035, type: 'triangle', gain: 0.28, attack: 0.002 },
            { freq: 1150, endFreq: 860, delay: 0.05, duration: 0.045, type: 'sine', gain: 0.18, attack: 0.002 },
          ],
          [
            { delay: 0, duration: 0.025, filterFreq: 4500, q: 1.8, gain: 0.38 },
            { delay: 0.05, duration: 0.02, filterFreq: 5500, q: 2.2, gain: 0.24 },
          ],
          cutPrevious
        );
        break;

      case 'piano_chord':
        // Lush warm major-9th electric piano chord
        this.scheduleSynth(
          [
            { freq: 261.63, delay: 0, duration: 0.78, type: 'triangle', gain: 0.16, filterFreq: 1350, filterEndFreq: 420 },
            { freq: 329.63, delay: 0.015, duration: 0.75, type: 'triangle', gain: 0.13, filterFreq: 1350, filterEndFreq: 420 },
            { freq: 392.0, delay: 0.03, duration: 0.72, type: 'sine', gain: 0.13 },
            { freq: 493.88, delay: 0.045, duration: 0.68, type: 'sine', gain: 0.11 },
            { freq: 587.33, delay: 0.06, duration: 0.65, type: 'sine', gain: 0.1 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'harp_gliss':
        // Flowing 7-note ascending harp sweep
        this.scheduleSynth(
          [
            { freq: 523.25, delay: 0, duration: 0.28, type: 'triangle', gain: 0.14, filterFreq: 2200 },
            { freq: 587.33, delay: 0.045, duration: 0.28, type: 'triangle', gain: 0.14, filterFreq: 2200 },
            { freq: 659.25, delay: 0.09, duration: 0.3, type: 'triangle', gain: 0.15, filterFreq: 2400 },
            { freq: 783.99, delay: 0.135, duration: 0.32, type: 'triangle', gain: 0.15, filterFreq: 2600 },
            { freq: 880.0, delay: 0.18, duration: 0.34, type: 'sine', gain: 0.16 },
            { freq: 1046.5, delay: 0.225, duration: 0.38, type: 'sine', gain: 0.17 },
            { freq: 1318.5, delay: 0.27, duration: 0.48, type: 'sine', gain: 0.18 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'airport_chime':
        // Iconic warm 4-note station / airport announcement chime
        this.scheduleSynth(
          [
            { freq: 392.0, delay: 0, duration: 0.45, type: 'sine', gain: 0.2, filterFreq: 1600 },
            { freq: 493.88, delay: 0.17, duration: 0.45, type: 'sine', gain: 0.2, filterFreq: 1800 },
            { freq: 587.33, delay: 0.34, duration: 0.45, type: 'sine', gain: 0.2, filterFreq: 2000 },
            { freq: 739.99, delay: 0.51, duration: 0.72, type: 'triangle', gain: 0.18, filterFreq: 1900 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'doorbell_dingdong':
        // Classic two-tone warm doorbell (Ding-Dong)
        this.scheduleSynth(
          [
            { freq: 659.25, delay: 0, duration: 0.52, type: 'triangle', gain: 0.22, attack: 0.005, filterFreq: 1800 },
            { freq: 1318.5, delay: 0, duration: 0.24, type: 'sine', gain: 0.09, attack: 0.005 },
            { freq: 523.25, delay: 0.26, duration: 0.75, type: 'triangle', gain: 0.24, attack: 0.005, filterFreq: 1500 },
            { freq: 1046.5, delay: 0.26, duration: 0.35, type: 'sine', gain: 0.09, attack: 0.005 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'marimba_wood':
        // Warm percussive wooden marimba double knock
        this.scheduleSynth(
          [
            { freq: 349.23, delay: 0, duration: 0.14, type: 'sine', gain: 0.28, attack: 0.003 },
            { freq: 698.46, delay: 0, duration: 0.06, type: 'triangle', gain: 0.12, attack: 0.002 },
            { freq: 440.0, delay: 0.1, duration: 0.14, type: 'sine', gain: 0.26, attack: 0.003 },
            { freq: 523.25, delay: 0.2, duration: 0.22, type: 'sine', gain: 0.28, attack: 0.003 },
          ],
          [{ delay: 0, duration: 0.015, filterFreq: 1400, q: 2.5, gain: 0.22 }],
          cutPrevious
        );
        break;

      case 'crystal_bell':
        // High shimmering glass crystal bell with rich harmonic ring
        this.scheduleSynth(
          [
            { freq: 1046.5, delay: 0, duration: 0.85, type: 'sine', gain: 0.2, attack: 0.004 },
            { freq: 2093.0, delay: 0, duration: 0.65, type: 'sine', gain: 0.1, attack: 0.004 },
            { freq: 3135.9, delay: 0.01, duration: 0.4, type: 'sine', gain: 0.05, attack: 0.004 },
            { freq: 1567.98, delay: 0.12, duration: 0.85, type: 'sine', gain: 0.18, attack: 0.004 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'deep_gong':
        // Deep resonant temple / meditation gong
        this.scheduleSynth(
          [
            { freq: 110.0, delay: 0, duration: 1.35, type: 'sine', gain: 0.3, attack: 0.025 },
            { freq: 164.81, delay: 0, duration: 1.2, type: 'triangle', gain: 0.16, attack: 0.02, filterFreq: 600 },
            { freq: 220.0, delay: 0, duration: 1.0, type: 'sine', gain: 0.14, detune: 8, attack: 0.02 },
            { freq: 311.13, delay: 0.01, duration: 0.75, type: 'sine', gain: 0.08, detune: -12, attack: 0.02 },
          ],
          [{ delay: 0, duration: 0.08, filterFreq: 450, q: 1.2, gain: 0.2 }],
          cutPrevious
        );
        break;

      case 'brass_fanfare':
        // Bold warm brass trumpet fanfare cadence
        this.scheduleSynth(
          [
            { freq: 261.63, delay: 0, duration: 0.13, type: 'sawtooth', gain: 0.14, filterFreq: 1450, filterEndFreq: 750 },
            { freq: 261.63, delay: 0.14, duration: 0.13, type: 'sawtooth', gain: 0.14, filterFreq: 1450, filterEndFreq: 750 },
            { freq: 392.0, delay: 0.28, duration: 0.16, type: 'sawtooth', gain: 0.16, filterFreq: 1800, filterEndFreq: 900 },
            { freq: 523.25, delay: 0.46, duration: 0.55, type: 'sawtooth', gain: 0.18, filterFreq: 2200, filterEndFreq: 950 },
            { freq: 261.63, delay: 0.46, duration: 0.55, type: 'triangle', gain: 0.14 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'arcade_levelup':
        // Retro 8-bit video game square-wave level up
        this.scheduleSynth(
          [
            { freq: 523.25, delay: 0, duration: 0.08, type: 'square', gain: 0.1, attack: 0.002, filterFreq: 3000 },
            { freq: 659.25, delay: 0.08, duration: 0.08, type: 'square', gain: 0.1, attack: 0.002, filterFreq: 3000 },
            { freq: 783.99, delay: 0.16, duration: 0.08, type: 'square', gain: 0.1, attack: 0.002, filterFreq: 3000 },
            { freq: 987.77, delay: 0.24, duration: 0.08, type: 'square', gain: 0.1, attack: 0.002, filterFreq: 3000 },
            { freq: 1046.5, delay: 0.32, duration: 0.32, type: 'square', gain: 0.12, attack: 0.002, filterFreq: 3200 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'success_fanfare':
        // Crisp joyful 4-note major flourish
        this.scheduleSynth(
          [
            { freq: 349.23, delay: 0, duration: 0.15, type: 'triangle', gain: 0.18 },
            { freq: 440.0, delay: 0.085, duration: 0.15, type: 'triangle', gain: 0.18 },
            { freq: 523.25, delay: 0.17, duration: 0.17, type: 'triangle', gain: 0.19 },
            { freq: 698.46, delay: 0.255, duration: 0.42, type: 'sine', gain: 0.22 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'chime_up':
        // Pleasant ascending 3-tone chime (D5, F#5, A5)
        this.scheduleSynth(
          [
            { freq: 587.33, delay: 0, duration: 0.22, type: 'sine', gain: 0.18 },
            { freq: 739.99, delay: 0.09, duration: 0.22, type: 'sine', gain: 0.18 },
            { freq: 880.0, delay: 0.18, duration: 0.3, type: 'sine', gain: 0.2 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'water_drop':
        // Liquid droplet upward pitch bend + soft echo drop
        this.scheduleSynth(
          [
            { freq: 310, endFreq: 990, delay: 0, duration: 0.12, type: 'sine', gain: 0.25, attack: 0.004 },
            { freq: 450, endFreq: 1180, delay: 0.15, duration: 0.1, type: 'sine', gain: 0.14, attack: 0.004 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'bubble_pop':
        // Playful triple bouncy bubble pops
        this.scheduleSynth(
          [
            { freq: 210, endFreq: 560, delay: 0, duration: 0.08, type: 'sine', gain: 0.23, attack: 0.003 },
            { freq: 310, endFreq: 740, delay: 0.09, duration: 0.08, type: 'sine', gain: 0.23, attack: 0.003 },
            { freq: 430, endFreq: 980, delay: 0.18, duration: 0.1, type: 'sine', gain: 0.24, attack: 0.003 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'radar_ping':
        // Submarine sonar ping + faint distant echo
        this.scheduleSynth(
          [
            { freq: 680, delay: 0, duration: 0.85, type: 'sine', gain: 0.22, attack: 0.003 },
            { freq: 680, delay: 0.42, duration: 0.55, type: 'sine', gain: 0.07, attack: 0.005 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'whistle_up':
        // Smooth continuous upward slide whistle
        this.scheduleSynth(
          [
            { freq: 370, endFreq: 1520, delay: 0, duration: 0.28, type: 'sine', gain: 0.2, attack: 0.015 },
          ],
          [{ delay: 0, duration: 0.12, filterFreq: 2200, q: 4, gain: 0.05 }],
          cutPrevious
        );
        break;

      case 'laser_zap':
        // Fast futuristic downward sawtooth zap
        this.scheduleSynth(
          [
            { freq: 1650, endFreq: 190, delay: 0, duration: 0.19, type: 'sawtooth', gain: 0.15, attack: 0.003, filterFreq: 3400, filterEndFreq: 400 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'double_beep':
        // Strong high-contrast dual alert beep
        this.scheduleSynth(
          [
            { freq: 1080, delay: 0, duration: 0.1, type: 'triangle', gain: 0.2, attack: 0.003 },
            { freq: 1080, delay: 0.14, duration: 0.14, type: 'triangle', gain: 0.22, attack: 0.003 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'digital_pulse':
        // Low sub thump + crisp high confirmation dot
        this.scheduleSynth(
          [
            { freq: 150, endFreq: 75, delay: 0, duration: 0.11, type: 'sine', gain: 0.3, attack: 0.003 },
            { freq: 880, delay: 0.07, duration: 0.18, type: 'sine', gain: 0.18, attack: 0.004 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'soft_pop':
        // Ultra-light gentle single pop
        this.scheduleSynth(
          [
            { freq: 520, endFreq: 780, delay: 0, duration: 0.085, type: 'sine', gain: 0.18, attack: 0.004 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'soft_descend':
        // Heavy muted bass drop for delete/alert
        this.scheduleSynth(
          [
            { freq: 270, endFreq: 72, delay: 0, duration: 0.28, type: 'sawtooth', gain: 0.22, attack: 0.005, filterFreq: 680, filterEndFreq: 180 },
            { freq: 180, endFreq: 60, delay: 0.02, duration: 0.28, type: 'sine', gain: 0.24, attack: 0.005 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'camera_shutter':
        // Crisp 2-stage mechanical camera shutter click-clack
        this.scheduleSynth(
          [
            { freq: 920, endFreq: 320, delay: 0, duration: 0.025, type: 'triangle', gain: 0.22, attack: 0.001 },
            { freq: 1240, endFreq: 420, delay: 0.06, duration: 0.03, type: 'triangle', gain: 0.24, attack: 0.001 },
          ],
          [
            { delay: 0, duration: 0.022, filterFreq: 5200, q: 1.5, gain: 0.42 },
            { delay: 0.055, duration: 0.028, filterFreq: 3800, q: 1.8, gain: 0.46 },
          ],
          cutPrevious
        );
        break;

      case 'receipt_printer':
        // Rapid thermal printer micro-ticks + finish chime
        this.scheduleSynth(
          [
            { freq: 1450, delay: 0.3, duration: 0.14, type: 'sine', gain: 0.16, attack: 0.003 },
          ],
          [
            { delay: 0, duration: 0.018, filterFreq: 4800, q: 2.4, gain: 0.28 },
            { delay: 0.045, duration: 0.018, filterFreq: 5100, q: 2.4, gain: 0.28 },
            { delay: 0.09, duration: 0.018, filterFreq: 4700, q: 2.4, gain: 0.28 },
            { delay: 0.135, duration: 0.018, filterFreq: 5200, q: 2.4, gain: 0.28 },
            { delay: 0.18, duration: 0.018, filterFreq: 4900, q: 2.4, gain: 0.28 },
            { delay: 0.225, duration: 0.018, filterFreq: 5300, q: 2.4, gain: 0.28 },
          ],
          cutPrevious
        );
        break;

      case 'music_box':
        // Delicate metallic music box 6-note melody
        this.scheduleSynth(
          [
            { freq: 1318.5, delay: 0, duration: 0.26, type: 'sine', gain: 0.18, attack: 0.002 },
            { freq: 1244.5, delay: 0.11, duration: 0.24, type: 'sine', gain: 0.16, attack: 0.002 },
            { freq: 1318.5, delay: 0.22, duration: 0.24, type: 'sine', gain: 0.17, attack: 0.002 },
            { freq: 987.8, delay: 0.33, duration: 0.26, type: 'sine', gain: 0.16, attack: 0.002 },
            { freq: 1174.7, delay: 0.44, duration: 0.26, type: 'sine', gain: 0.17, attack: 0.002 },
            { freq: 1046.5, delay: 0.55, duration: 0.55, type: 'sine', gain: 0.19, attack: 0.002 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'kalimba_thumb':
        // Warm hollow kalimba tines with soft wood attack
        this.scheduleSynth(
          [
            { freq: 523.25, delay: 0, duration: 0.34, type: 'sine', gain: 0.24, attack: 0.004 },
            { freq: 1046.5, delay: 0, duration: 0.1, type: 'triangle', gain: 0.08, attack: 0.002 },
            { freq: 783.99, delay: 0.12, duration: 0.34, type: 'sine', gain: 0.22, attack: 0.004 },
            { freq: 659.25, delay: 0.24, duration: 0.34, type: 'sine', gain: 0.22, attack: 0.004 },
            { freq: 880.0, delay: 0.36, duration: 0.48, type: 'sine', gain: 0.24, attack: 0.004 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'organ_chord':
        // Full multi-octave sustained church/electronic organ chord
        this.scheduleSynth(
          [
            { freq: 130.81, delay: 0, duration: 0.8, type: 'sawtooth', gain: 0.11, attack: 0.03, filterFreq: 900 },
            { freq: 261.63, delay: 0, duration: 0.8, type: 'square', gain: 0.07, attack: 0.03, filterFreq: 1100 },
            { freq: 329.63, delay: 0, duration: 0.8, type: 'triangle', gain: 0.13, attack: 0.03 },
            { freq: 392.0, delay: 0, duration: 0.8, type: 'sine', gain: 0.14, attack: 0.03 },
            { freq: 523.25, delay: 0, duration: 0.8, type: 'sine', gain: 0.12, attack: 0.03 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'violin_pizzicato':
        // Orchestra string plucks ascending triad
        this.scheduleSynth(
          [
            { freq: 196.0, delay: 0, duration: 0.16, type: 'sawtooth', gain: 0.18, attack: 0.003, filterFreq: 1900, filterEndFreq: 450 },
            { freq: 293.66, delay: 0.11, duration: 0.16, type: 'sawtooth', gain: 0.18, attack: 0.003, filterFreq: 2100, filterEndFreq: 500 },
            { freq: 392.0, delay: 0.22, duration: 0.26, type: 'sawtooth', gain: 0.2, attack: 0.003, filterFreq: 2400, filterEndFreq: 550 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'wind_chime':
        // Shimmering delicate glass wind chimes cascading rapidly
        this.scheduleSynth(
          [
            { freq: 1760.0, delay: 0, duration: 0.55, type: 'sine', gain: 0.11, attack: 0.004 },
            { freq: 1975.5, delay: 0.06, duration: 0.55, type: 'sine', gain: 0.12, attack: 0.004 },
            { freq: 2349.3, delay: 0.11, duration: 0.6, type: 'sine', gain: 0.12, attack: 0.004 },
            { freq: 2960.0, delay: 0.17, duration: 0.65, type: 'sine', gain: 0.13, attack: 0.004 },
            { freq: 2637.0, delay: 0.24, duration: 0.65, type: 'sine', gain: 0.12, attack: 0.004 },
            { freq: 3520.0, delay: 0.3, duration: 0.75, type: 'sine', gain: 0.11, attack: 0.004 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'church_bell':
        // Heavy deep bronze bell toll
        this.scheduleSynth(
          [
            { freq: 220.0, delay: 0, duration: 1.5, type: 'sine', gain: 0.28, attack: 0.005 },
            { freq: 440.0, delay: 0, duration: 1.3, type: 'triangle', gain: 0.15, attack: 0.005, filterFreq: 1100 },
            { freq: 528.0, delay: 0, duration: 1.0, type: 'sine', gain: 0.11, detune: 14, attack: 0.005 },
            { freq: 880.0, delay: 0, duration: 0.65, type: 'sine', gain: 0.07, attack: 0.004 },
          ],
          [{ delay: 0, duration: 0.04, filterFreq: 1800, q: 1.2, gain: 0.22 }],
          cutPrevious
        );
        break;

      case 'drum_kick_snare':
        // Punchy bass drum kick followed by snappy snare
        this.scheduleSynth(
          [
            { freq: 155, endFreq: 42, delay: 0, duration: 0.16, type: 'sine', gain: 0.42, attack: 0.002 },
            { freq: 210, endFreq: 95, delay: 0.18, duration: 0.09, type: 'triangle', gain: 0.25, attack: 0.002 },
            { freq: 155, endFreq: 42, delay: 0.34, duration: 0.18, type: 'sine', gain: 0.4, attack: 0.002 },
          ],
          [
            { delay: 0.18, duration: 0.12, filterFreq: 2600, q: 0.8, gain: 0.42, filterType: 'highpass' },
          ],
          cutPrevious
        );
        break;

      case 'wood_blocks':
        // Distinct hollow two-pitch percussion wood blocks
        this.scheduleSynth(
          [
            { freq: 590, endFreq: 540, delay: 0, duration: 0.07, type: 'sine', gain: 0.34, attack: 0.002 },
            { freq: 890, endFreq: 830, delay: 0.13, duration: 0.07, type: 'sine', gain: 0.34, attack: 0.002 },
          ],
          [
            { delay: 0, duration: 0.015, filterFreq: 1900, q: 3.0, gain: 0.25 },
            { delay: 0.13, duration: 0.015, filterFreq: 2400, q: 3.0, gain: 0.25 },
          ],
          cutPrevious
        );
        break;

      case 'bass_slap':
        // Funky energetic bass guitar slap riff
        this.scheduleSynth(
          [
            { freq: 98.0, delay: 0, duration: 0.15, type: 'sawtooth', gain: 0.25, attack: 0.003, filterFreq: 1600, filterEndFreq: 280 },
            { freq: 130.81, delay: 0.13, duration: 0.13, type: 'sawtooth', gain: 0.24, attack: 0.003, filterFreq: 1900, filterEndFreq: 320 },
            { freq: 196.0, delay: 0.25, duration: 0.28, type: 'sawtooth', gain: 0.26, attack: 0.003, filterFreq: 2200, filterEndFreq: 360 },
          ],
          [{ delay: 0, duration: 0.02, filterFreq: 3000, q: 1.5, gain: 0.25 }],
          cutPrevious
        );
        break;

      case 'magic_sparkle':
        // Rapid sparkling 8-note fairy cascade
        this.scheduleSynth(
          [
            { freq: 783.99, delay: 0, duration: 0.22, type: 'sine', gain: 0.14, attack: 0.003 },
            { freq: 987.77, delay: 0.04, duration: 0.22, type: 'sine', gain: 0.14, attack: 0.003 },
            { freq: 1174.66, delay: 0.08, duration: 0.24, type: 'sine', gain: 0.15, attack: 0.003 },
            { freq: 1567.98, delay: 0.12, duration: 0.26, type: 'sine', gain: 0.15, attack: 0.003 },
            { freq: 1975.53, delay: 0.16, duration: 0.28, type: 'sine', gain: 0.16, attack: 0.003 },
            { freq: 2349.32, delay: 0.2, duration: 0.32, type: 'sine', gain: 0.16, attack: 0.003 },
            { freq: 3135.96, delay: 0.24, duration: 0.45, type: 'sine', gain: 0.17, attack: 0.003 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'power_chord':
        // Bold electric rock power chord (E3 + B3 + E4)
        this.scheduleSynth(
          [
            { freq: 164.81, delay: 0, duration: 0.62, type: 'sawtooth', gain: 0.18, attack: 0.005, filterFreq: 2200, filterEndFreq: 680 },
            { freq: 246.94, delay: 0, duration: 0.62, type: 'sawtooth', gain: 0.14, attack: 0.005, filterFreq: 2200, filterEndFreq: 680 },
            { freq: 329.63, delay: 0, duration: 0.62, type: 'square', gain: 0.09, attack: 0.005, filterFreq: 1800, filterEndFreq: 550 },
          ],
          [{ delay: 0, duration: 0.03, filterFreq: 3500, q: 1.0, gain: 0.22 }],
          cutPrevious
        );
        break;

      case 'stage_clear':
        // Heroic 6-note victory cadence
        this.scheduleSynth(
          [
            { freq: 392.0, delay: 0, duration: 0.11, type: 'triangle', gain: 0.19 },
            { freq: 523.25, delay: 0.1, duration: 0.11, type: 'triangle', gain: 0.19 },
            { freq: 659.25, delay: 0.2, duration: 0.11, type: 'triangle', gain: 0.2 },
            { freq: 783.99, delay: 0.3, duration: 0.16, type: 'triangle', gain: 0.22 },
            { freq: 659.25, delay: 0.45, duration: 0.13, type: 'triangle', gain: 0.2 },
            { freq: 1046.5, delay: 0.58, duration: 0.52, type: 'sine', gain: 0.24 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'classic_phone':
        // Authentic twin ring-ring trill bell
        this.scheduleSynth(
          [
            { freq: 1120, delay: 0, duration: 0.045, type: 'triangle', gain: 0.2, attack: 0.002 },
            { freq: 1380, delay: 0.045, duration: 0.045, type: 'triangle', gain: 0.2, attack: 0.002 },
            { freq: 1120, delay: 0.09, duration: 0.045, type: 'triangle', gain: 0.2, attack: 0.002 },
            { freq: 1380, delay: 0.135, duration: 0.045, type: 'triangle', gain: 0.2, attack: 0.002 },
            { freq: 1120, delay: 0.28, duration: 0.045, type: 'triangle', gain: 0.2, attack: 0.002 },
            { freq: 1380, delay: 0.325, duration: 0.045, type: 'triangle', gain: 0.2, attack: 0.002 },
            { freq: 1120, delay: 0.37, duration: 0.045, type: 'triangle', gain: 0.2, attack: 0.002 },
            { freq: 1380, delay: 0.415, duration: 0.045, type: 'triangle', gain: 0.2, attack: 0.002 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'morse_ok':
        // Radio telegraph Morse code "OK" (--- -.-)
        this.scheduleSynth(
          [
            { freq: 780, delay: 0, duration: 0.09, type: 'sine', gain: 0.18, attack: 0.003 },
            { freq: 780, delay: 0.12, duration: 0.09, type: 'sine', gain: 0.18, attack: 0.003 },
            { freq: 780, delay: 0.24, duration: 0.09, type: 'sine', gain: 0.18, attack: 0.003 },
            { freq: 780, delay: 0.39, duration: 0.045, type: 'sine', gain: 0.18, attack: 0.003 },
            { freq: 780, delay: 0.46, duration: 0.11, type: 'sine', gain: 0.2, attack: 0.003 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'spring_boing':
        // Playful cartoon bouncing spring wobble
        this.scheduleSynth(
          [
            { freq: 170, endFreq: 560, delay: 0, duration: 0.13, type: 'triangle', gain: 0.24, attack: 0.004 },
            { freq: 560, endFreq: 240, delay: 0.12, duration: 0.11, type: 'triangle', gain: 0.21, attack: 0.003 },
            { freq: 240, endFreq: 450, delay: 0.22, duration: 0.12, type: 'sine', gain: 0.18, attack: 0.003 },
          ],
          [],
          cutPrevious
        );
        break;

      case 'sci_fi_warp':
        // Futuristic dual-oscillator harmonic warp sweep
        this.scheduleSynth(
          [
            { freq: 220, endFreq: 960, delay: 0, duration: 0.32, type: 'sawtooth', gain: 0.14, attack: 0.02, filterFreq: 450, filterEndFreq: 2800 },
            { freq: 330, endFreq: 1440, delay: 0.02, duration: 0.32, type: 'sine', gain: 0.14, attack: 0.02 },
          ],
          [],
          cutPrevious
        );
        break;
    }
  }

  playEvent(eventKey: SoundEventKey): void {
    if (!this.preferences.enabled) return;
    const preset =
      this.preferences.events[eventKey] || DEFAULT_SOUND_PREFERENCES.events[eventKey];
    this.playPreset(preset, false);
  }

  playAddSound(): void {
    this.playEvent('settings_save');
  }

  playDeleteSound(): void {
    this.playEvent('delete_alert');
  }

  playSuccessSound(): void {
    this.playEvent('settings_save');
  }
}

export const sound = new SoundService();
