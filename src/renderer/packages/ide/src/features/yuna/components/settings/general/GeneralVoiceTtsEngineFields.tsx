/**
 * 通用面板「语音朗读」引擎字段组：合成引擎 + 随引擎切换的音色/模型
 * 读写链：本组件 → 父组件 settings:set → /ide/settings/rpc → ide-yuna-settings voice 域
 */

import { useCallback, useMemo } from 'react';
import {
  EDGE_TTS_VOICES,
  normalizeEdgeVoice,
  normalizeVoiceTtsEngine,
  type VoiceTtsEngine,
  type VoiceTtsSettings,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import { GeneralVoiceLocalModelFields } from './GeneralVoiceLocalModelFields';
import { FieldRow, FieldLabel, FieldHint } from './generalVoiceSection.styles';

interface GeneralVoiceTtsEngineFieldsProps {
  /** 当前语音合成设置 */
  settings: VoiceTtsSettings;
  /** 字段补丁回调（由父组件合并落盘） */
  onPatch: (patch: Partial<VoiceTtsSettings>) => void;
}

/**
 * 语音合成引擎字段组
 */
export function GeneralVoiceTtsEngineFields({
  settings,
  onPatch,
}: GeneralVoiceTtsEngineFieldsProps) {
  const { t } = useI18n();

  /** 引擎下拉选项 */
  const engineOptions = useMemo(
    () => [
      { value: 'system', label: t('settings.general.voiceEngineSystem') },
      { value: 'edge', label: t('settings.general.voiceEngineEdge') },
      { value: 'local', label: t('settings.general.voiceEngineLocal') },
    ],
    [t],
  );

  /** Edge 音色下拉选项 */
  const edgeVoiceOptions = useMemo(
    () => EDGE_TTS_VOICES.map((item) => ({ value: item.value, label: item.label })),
    [],
  );

  /** 切换合成引擎 */
  const handleEngineChange = useCallback(
    (value: string) => {
      const ttsEngine: VoiceTtsEngine = normalizeVoiceTtsEngine(value);
      onPatch({ ttsEngine });
    },
    [onPatch],
  );

  /** 切换 Edge 音色 */
  const handleEdgeVoiceChange = useCallback(
    (value: string) => {
      onPatch({ edgeVoice: normalizeEdgeVoice(value) });
    },
    [onPatch],
  );

  return (
    <>
      <FieldRow>
        <FieldLabel htmlFor="ref-settings-tts-engine">
          {t('settings.general.voiceEngine')}
        </FieldLabel>
        <VoidSelect
          id="ref-settings-tts-engine"
          ariaLabel={t('settings.general.voiceEngine')}
          value={settings.ttsEngine}
          onChange={handleEngineChange}
          options={engineOptions}
        />
        <FieldHint>{t('settings.general.voiceEngineHint')}</FieldHint>
      </FieldRow>

      {settings.ttsEngine === 'edge' ? (
        <FieldRow>
          <FieldLabel htmlFor="ref-settings-tts-edge-voice">
            {t('settings.general.voiceEdgeVoice')}
          </FieldLabel>
          <VoidSelect
            id="ref-settings-tts-edge-voice"
            ariaLabel={t('settings.general.voiceEdgeVoice')}
            value={settings.edgeVoice}
            onChange={handleEdgeVoiceChange}
            options={edgeVoiceOptions}
          />
          <FieldHint>{t('settings.general.voiceEdgeVoiceHint')}</FieldHint>
        </FieldRow>
      ) : null}

      {settings.ttsEngine === 'local' ? (
        <GeneralVoiceLocalModelFields settings={settings} onPatch={onPatch} />
      ) : null}
    </>
  );
}
