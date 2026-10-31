/**
 * 通用面板「语音输入」字段组：开关 + 识别语言（持久化域：stt）。
 *
 * 读写链：本组件 → yunaShell settings:get/set → /ide/settings/rpc → ide-yuna-settings stt 域。
 */

import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_STT_SETTINGS,
  normalizeSttLanguage,
  normalizeSttSettings,
  type SttSettings,
} from '../../../../../../../../../shared/ide/sttSettings';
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

/** settings:get 响应中与本字段组相关的形状 */
type SettingsSnapshot = {
  stt?: unknown;
} & Record<string, unknown>;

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
  const [loadFailed, setLoadFailed] = useState(false);

  // info 挂载时经 settings:get 读取 stt 域回显
  useEffect(() => {
    let cancelled = false;
    if (!shell) {
      return undefined;
    }
    shell
      .invoke('settings:get')
      .then((snapshot) => {
        if (!cancelled) {
          setStt(normalizeSttSettings((snapshot as SettingsSnapshot | undefined)?.stt));
        }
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

  /** 写回 stt 域（settings:set 二级合并只携带变更字段） */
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

  /** 切换语音输入开关 */
  const handleToggle = useCallback(() => {
    persistStt({ ...stt, enabled: stt.enabled !== true });
  }, [stt, persistStt]);

  /** 切换识别语言 */
  const handleLanguageChange = useCallback(
    (value: string) => {
      persistStt({ ...stt, language: normalizeSttLanguage(value) });
    },
    [stt, persistStt],
  );

  return (
    <Section>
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
        <FieldLabel htmlFor="ref-settings-stt-language">
          {t('settings.general.voiceInputLanguage')}
        </FieldLabel>
        <VoidSelect
          id="ref-settings-stt-language"
          ariaLabel={t('settings.general.voiceInputLanguage')}
          value={stt.language}
          onChange={handleLanguageChange}
          options={[
            { value: 'auto', label: t('settings.general.voiceInputLanguageAuto') },
            { value: 'zh', label: t('settings.general.voiceInputLanguageZh') },
            { value: 'en', label: t('settings.general.voiceInputLanguageEn') },
          ]}
        />
        <FieldHint>{t('settings.general.voiceInputLanguageHint')}</FieldHint>
      </FieldRow>

      {loadFailed ? <FieldHint>{t('settings.general.voiceLoadFailed')}</FieldHint> : null}
    </Section>
  );
}
