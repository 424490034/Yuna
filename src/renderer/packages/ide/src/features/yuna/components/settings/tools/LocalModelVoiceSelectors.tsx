// info 语音模型选择控件
// info 展示识别档位与合成模型选项、体积、多语标记和说明

import { useMemo } from 'react';
import { Select } from 'antd';
import type { TFunction } from '../../../i18n/types';
import {
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
  type LocalSttTier,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import type { TtsModelChoice } from '../../../utils/ttsEngineSettings';

/** STT 档位选择属性 */
interface SttSelectorProps {
  /** 当前档位 */
  value: LocalSttTier;
  /** 是否禁用 */
  disabled?: boolean;
  /** 翻译函数 */
  t: TFunction;
  /** 档位变更 */
  onChange: (value: LocalSttTier) => void;
}

/** STT 档位选择 */
export function LocalModelSttSelector(props: SttSelectorProps) {
  const { value, disabled, t, onChange } = props;
  const options = useMemo(
    () =>
      Object.values(LOCAL_STT_MODELS).map((spec) => ({
        value: spec.tier,
        label: `${spec.label} · ~${spec.approxSizeMb} MB${
          spec.multilingual ? ` · ${t('settings.localModels.stt.multilingual')}` : ''
        }`,
      })),
    [t],
  );
  const spec = LOCAL_STT_MODELS[value];
  const description = t(`settings.localModels.stt.spec.${spec.tier}.desc`);

  return (
    <>
      <div className="ref-local-model-selector">
        <span className="ref-local-model-selector-label">
          {t('settings.localModels.stt.tierLabel')}
        </span>
        <Select
          value={value}
          options={options}
          disabled={disabled}
          aria-label={t('settings.localModels.stt.tierLabel')}
          onChange={(next) => onChange(next as LocalSttTier)}
        />
      </div>
      <div className="ref-local-model-selector-meta">
        <span>{t('settings.localModels.sizeMb', { size: spec.approxSizeMb })}</span>
        {spec.multilingual ? (
          <span className="ref-local-model-tag">
            {t('settings.localModels.stt.multilingual')}
          </span>
        ) : null}
        <span>{description}</span>
      </div>
    </>
  );
}

/** TTS 模型选择属性 */
interface TtsSelectorProps {
  /** 当前模型（本地模型或 Edge 在线） */
  value: TtsModelChoice;
  /** GPT-SoVITS 引擎是否已安装 */
  gptSovitsInstalled: boolean;
  /** 是否禁用 */
  disabled?: boolean;
  /** 翻译函数 */
  t: TFunction;
  /** 模型变更 */
  onChange: (value: TtsModelChoice) => void;
}

/** TTS 模型选择 */
export function LocalModelTtsSelector(props: TtsSelectorProps) {
  const { value, gptSovitsInstalled, disabled, t, onChange } = props;
  const options = useMemo(
    () => [
      ...Object.values(LOCAL_TTS_MODELS).map((spec) => ({
        value: spec.id,
        label: `${spec.label} · ~${spec.approxSizeMb} MB${
          spec.id === 'gptsovits' && !gptSovitsInstalled
            ? t('settings.localModels.gptNotInstalledSuffix')
            : ''
        }`,
        disabled: spec.id === 'gptsovits' && !gptSovitsInstalled,
      })),
      { value: 'edge', label: t('settings.localModels.tts.edgeModel') },
    ],
    [gptSovitsInstalled, t],
  );
  /** Edge 在线模型无本地规格 */
  const spec = value === 'edge' ? null : LOCAL_TTS_MODELS[value];
  const description =
    value === 'edge'
      ? t('settings.localModels.tts.spec.edge.desc')
      : t(`settings.localModels.tts.spec.${value}.desc`);

  return (
    <>
      <div className="ref-local-model-selector">
        <span className="ref-local-model-selector-label">
          {t('settings.localModels.tts.modelLabel')}
        </span>
        <Select
          value={value}
          options={options}
          disabled={disabled}
          aria-label={t('settings.localModels.tts.modelLabel')}
          onChange={(next) => onChange(next as TtsModelChoice)}
        />
      </div>
      <div className="ref-local-model-selector-meta">
        <span>
          {spec
            ? t('settings.localModels.sizeMb', { size: spec.approxSizeMb })
            : t('settings.localModels.tts.edgeSize')}
        </span>
        <span>{description}</span>
      </div>
    </>
  );
}
