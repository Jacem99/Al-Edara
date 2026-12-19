import React, { useEffect, useState } from 'react';
import {
  Volume2,
  VolumeX,
  Play,
  RotateCcw,
  Check,
  AlertTriangle,
  AlertCircle,
  CreditCard,
  FileSpreadsheet,
  FolderCheck,
  DatabaseBackup,
  MessageSquare,
  Send,
  UserCheck,
  UserPlus,
  Archive,
  Award,
  Printer,
  QrCode,
  Settings,
  Trash2,
} from 'lucide-react';
import { SoundEventKey, SoundPreferences, SoundPresetId, TeacherSettings } from '../types';
import { updateTeacherSettings } from '../services/dataService';
import {
  DEFAULT_SOUND_PREFERENCES,
  SOUND_EVENT_DEFINITIONS,
  SOUND_PRESET_OPTIONS,
  parseSoundPreferences,
  sound,
} from '../services/soundService';
import { ModernSelect } from './common/ModernSelect';

interface SoundSettingsViewProps {
  teacher: TeacherSettings;
  onSettingsUpdated: () => void;
}

const EVENT_ICON_MAP: Record<SoundEventKey, React.ComponentType<{ className?: string }>> = {
  attendance: UserCheck,
  absence: AlertCircle,
  barcode_error: QrCode,
  payment: CreditCard,
  whatsapp_send: Send,
  auto_message_done: MessageSquare,
  exam_grade: Award,
  export: FileSpreadsheet,
  print: Printer,
  save_files: FolderCheck,
  backup: DatabaseBackup,
  student_add_edit: UserPlus,
  student_archive: Archive,
  settings_save: Settings,
  delete_alert: Trash2,
};

export const SoundSettingsView: React.FC<SoundSettingsViewProps> = ({
  teacher,
  onSettingsUpdated,
}) => {
  const [prefs, setPrefs] = useState<SoundPreferences>(() =>
    parseSoundPreferences(teacher.sound_preferences)
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    const parsed = parseSoundPreferences(teacher.sound_preferences);
    setPrefs(parsed);
    sound.setPreferences(parsed);
  }, [teacher.sound_preferences]);

  const showNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setNotice({ text, type });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const persistPreferences = async (nextPrefs: SoundPreferences, feedbackText: string) => {
    const previous = prefs;
    setPrefs(nextPrefs);
    sound.setPreferences(nextPrefs);
    try {
      setSaving(true);
      await updateTeacherSettings({
        sound_preferences: JSON.stringify(nextPrefs),
      });
      onSettingsUpdated();
      showNotice(feedbackText, 'success');
    } catch (err: any) {
      setPrefs(previous);
      sound.setPreferences(previous);
      showNotice('تعذر حفظ إعدادات الصوت: ' + (err?.message || 'حاول ثانية'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMaster = async () => {
    const nextEnabled = !prefs.enabled;
    const nextPrefs: SoundPreferences = {
      ...prefs,
      enabled: nextEnabled,
    };
    if (nextEnabled) {
      sound.playPreset('soft_pop', true);
    }
    await persistPreferences(
      nextPrefs,
      nextEnabled
        ? 'تم تفعيل أصوات البرنامج وحفظها دائماً على جهازك'
        : 'تم كتم جميع أصوات البرنامج وحفظ الإعداد دائماً'
    );
  };

  const handleSelectEventSound = async (eventKey: SoundEventKey, presetId: SoundPresetId) => {
    const eventMeta = SOUND_EVENT_DEFINITIONS.find((e) => e.key === eventKey);
    const presetMeta = SOUND_PRESET_OPTIONS.find((p) => p.id === presetId);
    if (presetId !== 'mute') {
      sound.playPreset(presetId, true);
    }
    const nextPrefs: SoundPreferences = {
      ...prefs,
      events: {
        ...prefs.events,
        [eventKey]: presetId,
      },
    };
    await persistPreferences(
      nextPrefs,
      `تم تسجيل "${presetMeta?.label || ''}" لـ ${eventMeta?.label || 'العملية'} دائماً على جهازك`
    );
  };

  const handleResetDefaults = async () => {
    const nextPrefs: SoundPreferences = {
      enabled: true,
      events: { ...DEFAULT_SOUND_PREFERENCES.events },
    };
    sound.playPreset('chime_up', true);
    await persistPreferences(nextPrefs, 'تمت استعادة الأصوات الافتراضية وحفظها دائماً على الجهاز');
  };

  const selectOptions = SOUND_PRESET_OPTIONS.map((p) => ({
    value: p.id,
    label: p.label,
    sublabel: p.description,
    group: p.group,
  }));

  return (
    <div className="space-y-6 max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 text-right" dir="rtl">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            {prefs.enabled ? <Volume2 className="w-6 h-6" /> : <VolumeX className="w-6 h-6" />}
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            الأصوات وتنبيهات البرنامج
          </h1>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-nowrap items-center gap-2.5 shrink-0 w-full lg:w-auto">
          <button
            type="button"
            disabled={saving}
            onClick={handleToggleMaster}
            className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-xl font-bold text-xs transition active:scale-95 whitespace-nowrap ${
              prefs.enabled
                ? 'bg-teal-700 hover:bg-teal-800 text-white shadow-sm'
                : 'bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200'
            }`}
          >
            {prefs.enabled ? <Volume2 className="w-4 h-4 shrink-0" /> : <VolumeX className="w-4 h-4 shrink-0" />}
            <span>{prefs.enabled ? 'الأصوات مفعلة' : 'الأصوات مكتومة'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleResetDefaults}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition active:scale-95 whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>
      </div>

      {/* Sound Events Grid */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            تخصيص صوت كل عملية في البرنامج
          </h2>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            يتم الحفظ التلقائي والتجربة الفورية بمجرد الاختيار
          </span>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {SOUND_EVENT_DEFINITIONS.map((ev) => {
            const Icon = EVENT_ICON_MAP[ev.key];
            const currentPreset = prefs.events[ev.key] || ev.defaultPreset;
            const isMuted = currentPreset === 'mute';

            return (
              <div
                key={ev.key}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {ev.label}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {ev.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 w-full lg:w-auto lg:min-w-[340px] shrink-0">
                  <ModernSelect
                    title={ev.label}
                    value={currentPreset}
                    onChange={(val) => handleSelectEventSound(ev.key, val as SoundPresetId)}
                    options={selectOptions}
                    searchable={false}
                    keepOpenOnSelect={true}
                    className="flex-1 min-w-0"
                    triggerClassName="bg-slate-50 dark:bg-slate-800"
                  />

                  <button
                    type="button"
                    disabled={isMuted}
                    onClick={() => sound.playPreset(currentPreset, true)}
                    title={isMuted ? 'تم اختيار صامت لهذه العملية' : 'تشغيل وتجربة الصوت'}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/70 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 font-bold text-xs transition active:scale-95 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>تجربة</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Notice Toast */}
      {notice && (
        <div
          className={`fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[70] max-w-md w-[calc(100%-2rem)] sm:w-auto px-4 py-3 rounded-2xl shadow-2xl border flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-200 ${
            notice.type === 'error'
              ? 'bg-red-900 text-white border-red-700/60'
              : 'bg-emerald-900 text-white border-emerald-700/60'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-red-300 shrink-0" />
          ) : (
            <Check className="w-4 h-4 text-emerald-400 stroke-[3] shrink-0" />
          )}
          <span className="leading-relaxed">{notice.text}</span>
        </div>
      )}
    </div>
  );
};
