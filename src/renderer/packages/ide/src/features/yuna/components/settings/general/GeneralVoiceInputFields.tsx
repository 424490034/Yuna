/**
 * 通用面板「语音输入」字段组：开关 + 识别引擎 + 本地模型档位 + 识别语言
 * 读写链：本组件 → yunaShell settings:get/set → /ide/settings/rpc → ide-yuna-settings
 * 引擎/档位/语言落在 voice 域；开关与语言同步写 stt 域，保持既有语音输入链路兼容。
 */
import { useCallback, useEffect, useState } from 'react';
import { Button } from 'antd';
import {
  DEFAULT_STT_SETTINGS,
  normalizeSttSettings,
  type SttSettings,
} from '../../../../../../../../../shared/ide/sttSettings';
import {
  DEFAULT_VOICE_STT_SETTINGS,
  normalizeVoiceSttLanguage,
  normalizeVoiceSttSettings,
  type VoiceSttEngine,
  type VoiceSttSettings,
} from '../../../../../../../../../shared/ide/voiceSttSettings';
import { LOCAL_STT_MODELS } from '../../../../../../../../../shared/ide/localVoiceModels';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import {
  Section,
  SectionTitle,
  CardDesc,
  FieldRow,
  FieldLabel,
  FieldHint,
  ActionsRow,
} from './generalVoiceSection.styles';
import { VoiceSubmitTriggerField } from './VoiceSubmitTriggerField';
import { DshSttModelField } from './DshSttModelField';
/** settings:get 响应中与本字段组相关的形状 */
type SettingsSnapshot = {
  stt?: unknown;
  voice?: unknown;
} & Record<string, unknown>;
/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

interface GeneralVoiceInputFieldsProps {
  /** 渲染进程 shell（null 时不落盘，仅本地编辑） */
  shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 「语音输入」字段组
 */
export function GeneralVoiceInputFields({ shell }: GeneralVoiceInputFieldsProps) {
  const { t } = useI18n();
  const [stt, setStt] = useState<SttSettings>(DEFAULT_STT_SETTINGS);
  const [voice, setVoice] = useState<VoiceSttSettings>(DEFAULT_VOICE_STT_SETTINGS);
  const [loadFailed, setLoadFailed] = useState(false);

  // info 挂载时经 settings:get 读取 stt/voice 域回显
  useEffect(() => {
    let cancelled = false;
    if (!shell) {
      return undefined;
    }
    shell
      .invoke('settings:get')
      .then((snapshot) => {
        if (cancelled) {
          return;
        }
        const snap = snapshot as SettingsSnapshot | undefined;
        const nextStt = normalizeSttSettings(snap?.stt);
        const nextVoice = normalizeVoiceSttSettings(snap?.voice);
        // info voice.sttLanguage 未写入时沿用既有 stt.language，避免老用户语言设置丢失
        const voiceLanguageSet =
          isRecord(snap?.voice) && typeof snap.voice.sttLanguage === 'string';
        setStt(nextStt);
        setVoice(
          voiceLanguageSet ? nextVoice : { ...nextVoice, sttLanguage: nextStt.language },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shell]);

  /** 写回 stt 域（开关与语言） */
  const persistStt = useCallback(
    (next: SttSettings) => {
      setStt(next);
      if (!shell) {
        return;
      }
      void shell
        .invoke('settings:set', { stt: { enabled: next.enabled, language: next.language } })
        .catch(() => undefined);
    },
    [shell],
  );

  /** 写回 voice 域（引擎/档位/语言） */
  const persistVoice = useCallback(
    (next: VoiceSttSettings) => {
      setVoice(next);
      if (!shell) {
        return;
      }
      void shell
        .invoke('settings:set', {
          voice: {
            sttEngine: next.sttEngine,
            sttLocalModel: next.sttLocalModel,
            sttLanguage: next.sttLanguage,
          },
        })
        .catch(() => undefined);
    },
    [shell],
  );

  /** 切换语音输入开关 */
  const handleToggle = useCallback(() => {
    persistStt({ ...stt, enabled: stt.enabled !== true });
  }, [stt, persistStt]);

  /** 切换识别引擎 */
  const handleEngineChange = useCallback(
    (value: string) => {
      const sttEngine: VoiceSttEngine =
        value === 'cloud' || value === 'dsh' ? value : 'local';
      persistVoice({ ...voice, sttEngine });
    },
    [voice, persistVoice],
  );

  /** 跳转本地模型管理页 */
  const openLocalModels = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'localModels' } }),
    );
  }, []);

  /** 切换识别语言（同步 voice 与 stt 域） */
  const handleLanguageChange = useCallback(
    (value: string) => {
      const sttLanguage = normalizeVoiceSttLanguage(value);
      const next = { ...voice, sttLanguage };
      setVoice(next);
      setStt((prev) => ({ ...prev, language: sttLanguage }));
      if (!shell) {
        return;
      }
      void shell
        .invoke('settings:set', {
          voice: { sttLanguage },
          stt: { language: sttLanguage },
        })
        .catch(() => undefined);
    },
    [shell, voice],
  );

  return (
    <Section className="ref-voice-section ref-voice-section--stt">
      <SectionTitle>{t('settings.general.voiceInputTitle')}</SectionTitle>
      <CardDesc>{t('settings.general.voiceInputLead')}</CardDesc>

      <FieldRow>
        <ActionsRow>
          <FieldLabel htmlFor="ref-settings-stt-enabled">
            {t('settings.general.voiceInputToggle')}
          </FieldLabel>
          <button
            id="ref-settings-stt-enabled"
            type="button"
            className={`ref-settings-toggle ${stt.enabled ? 'is-on' : ''}`}
            role="switch"
            aria-checked={stt.enabled}
            aria-label={t('settings.general.voiceInputToggle')}
            onClick={handleToggle}
          >
            <span className="ref-settings-toggle-knob" />
          </button>
        </ActionsRow>
        <FieldHint>{t('settings.general.voiceInputToggleHint')}</FieldHint>
      </FieldRow>

      <FieldRow>
        <FieldLabel htmlFor="ref-settings-stt-engine">
          {t('settings.general.voiceInputEngine')}
        </FieldLabel>
        <VoidSelect
          id="ref-settings-stt-engine"
          ariaLabel={t('settings.general.voiceInputEngine')}
          value={voice.sttEngine}
          onChange={handleEngineChange}
          options={[
            { value: 'local', label: t('settings.general.voiceInputEngineLocal') },
            { value: 'cloud', label: t('settings.general.voiceInputEngineCloud') },
            { value: 'dsh', label: t('settings.general.voiceInputEngineDsh') },
          ]}
        />
        <FieldHint>{t('settings.general.voiceInputEngineHint')}</FieldHint>
      </FieldRow>

      {voice.sttEngine === 'dsh' ? (
        <DshSttModelField shell={shell} />
      ) : null}

      <FieldRow>
        <FieldLabel>{t('settings.general.voiceInputModel')}</FieldLabel>
        <FieldHint>
          {t('settings.general.voiceInputModelCurrent', {
            model: LOCAL_STT_MODELS[voice.sttLocalModel].label,
          })}
        </FieldHint>
        {voice.sttEngine === 'local' ? (
          <FieldHint>{t('settings.general.voiceInputModelManageHint')}</FieldHint>
        ) : null}
        <ActionsRow>
          <Button size="small" className="ref-settings-inline-btn" onClick={openLocalModels}>
            {t('settings.localModels.manageButton')}
          </Button>
        </ActionsRow>
      </FieldRow>

      <FieldRow>
        <FieldLabel htmlFor="ref-settings-stt-language">
          {t('settings.general.voiceInputLanguage')}
        </FieldLabel>
        <VoidSelect
          id="ref-settings-stt-language"
          ariaLabel={t('settings.general.voiceInputLanguage')}
          value={voice.sttLanguage}
          onChange={handleLanguageChange}
          options={[
            { value: 'auto', label: t('settings.general.voiceInputLanguageAuto') },
            { value: 'zh', label: t('settings.general.voiceInputLanguageZh') },
            { value: 'en', label: t('settings.general.voiceInputLanguageEn') },
          ]}
        />
        <FieldHint>{t('settings.general.voiceInputLanguageHint')}</FieldHint>
      </FieldRow>

      <VoiceSubmitTriggerField shell={shell} />

      {loadFailed ? <FieldHint>{t('settings.general.voiceLoadFailed')}</FieldHint> : null}
    </Section>
  );
}
