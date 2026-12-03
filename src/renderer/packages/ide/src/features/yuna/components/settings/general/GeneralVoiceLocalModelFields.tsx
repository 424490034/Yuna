/**
 * 通用面板「语音朗读」本地模型字段组：展示当前本地模型并跳转管理页。
 * 本地模型的下载、导入与切换统一在「本地模型」页完成，避免运行时页重复选择。
 */

import { useCallback, useMemo } from 'react';
import { Button } from 'antd';
import { LOCAL_TTS_MODELS } from '../../../../../../../../../shared/ide/localVoiceModels';
import type { VoiceTtsSettings } from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { useI18n } from '../../../i18n';
import { KokoroVoiceField } from './KokoroVoiceField';
import { FieldRow, FieldLabel, FieldHint, ActionsRow } from './generalVoiceSection.styles';

interface GeneralVoiceLocalModelFieldsProps {
  /** 当前语音合成设置 */
  settings: VoiceTtsSettings;
  /** 字段补丁回调（仅本页保留的运行时参数，如 Kokoro 音色） */
  onPatch: (patch: Partial<VoiceTtsSettings>) => void;
}

/**
 * 本地合成模型字段组
 */
export function GeneralVoiceLocalModelFields({
  settings,
  onPatch,
}: GeneralVoiceLocalModelFieldsProps) {
  const { t } = useI18n();

  /** 当前本地模型展示名 */
  const modelLabel = useMemo(
    () => LOCAL_TTS_MODELS[settings.localTtsModel]?.label ?? settings.localTtsModel,
    [settings.localTtsModel],
  );

  /** 跳转本地模型管理页 */
  const openLocalModels = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'localModels' } }),
    );
  }, []);

  return (
    <>
      <FieldRow>
        <FieldLabel>{t('settings.general.voiceLocalModel')}</FieldLabel>
        <FieldHint>
          {t('settings.general.voiceLocalModelCurrent', { model: modelLabel })}
        </FieldHint>
        <FieldHint>{t('settings.general.voiceLocalModelManageHint')}</FieldHint>
        <ActionsRow>
          <Button size="small" className="ref-settings-inline-btn" onClick={openLocalModels}>
            {t('settings.localModels.manageButton')}
          </Button>
        </ActionsRow>
      </FieldRow>

      {settings.localTtsModel === 'kokoro' ? (
        <KokoroVoiceField
          id="ref-settings-tts-kokoro-voice"
          value={settings.localTtsVoice}
          onChange={(voice) => onPatch({ localTtsVoice: voice })}
        />
      ) : null}
    </>
  );
}
