// info 语音模型选择控件
// info 展示档位/模型选项、体积与多语标记
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Select, Tag } from 'antd';
import {
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
  type LocalSttTier,
  type LocalTtsModelId,
} from '../../../../../../../shared/ide/localVoiceModels';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

const SelectorRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
`;

const SelectorLabel = styled.span`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  white-space: nowrap;
`;

const StyledSelect = styled(Select)`
  min-width: 220px;
`;

const MetaRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

/** STT 选择属性 */
interface SttSelectorProps {
  /** 当前档位 */
  value: LocalSttTier;
  /** 档位变更 */
  onChange: (value: LocalSttTier) => void;
  /** 是否禁用 */
  disabled?: boolean;
}

export const SttSelector: React.FC<SttSelectorProps> = ({ value, onChange, disabled }) => {
  const options = useMemo(
    () =>
      Object.values(LOCAL_STT_MODELS).map((spec) => ({
        value: spec.tier,
        label: `${spec.label} · ~${spec.approxSizeMb} MB${spec.multilingual ? ' · 多语' : ''}`,
      })),
    [],
  );
  const spec = LOCAL_STT_MODELS[value];

  return (
    <>
      <SelectorRow>
        <SelectorLabel>识别档位</SelectorLabel>
        <StyledSelect
          value={value}
          options={options}
          disabled={disabled}
          onChange={(next) => onChange(next as LocalSttTier)}
        />
      </SelectorRow>
      <MetaRow>
        <span>~{spec.approxSizeMb} MB</span>
        {spec.multilingual && <Tag color="blue">多语</Tag>}
        <span>{spec.description}</span>
      </MetaRow>
    </>
  );
};

/** TTS 选择属性 */
interface TtsSelectorProps {
  /** 当前模型 */
  value: LocalTtsModelId;
  /** 模型变更 */
  onChange: (value: LocalTtsModelId) => void;
  /** 是否禁用 */
  disabled?: boolean;
}

export const TtsSelector: React.FC<TtsSelectorProps> = ({ value, onChange, disabled }) => {
  const options = useMemo(
    () =>
      Object.values(LOCAL_TTS_MODELS).map((spec) => ({
        value: spec.id,
        label: `${spec.label} · ~${spec.approxSizeMb} MB`,
      })),
    [],
  );
  const spec = LOCAL_TTS_MODELS[value];

  return (
    <>
      <SelectorRow>
        <SelectorLabel>合成模型</SelectorLabel>
        <StyledSelect
          value={value}
          options={options}
          disabled={disabled}
          onChange={(next) => onChange(next as LocalTtsModelId)}
        />
      </SelectorRow>
      <MetaRow>
        <span>~{spec.approxSizeMb} MB</span>
        <span>{spec.description}</span>
      </MetaRow>
    </>
  );
};
