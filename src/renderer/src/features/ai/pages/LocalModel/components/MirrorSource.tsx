// info 模型下载源设置
// info 空值表示官方 HuggingFace，可填写兼容镜像地址
import React from 'react';
import styled from 'styled-components';
import { Button, Input } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

const MirrorSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px 32px 0;
  flex-shrink: 0;
`;

const MirrorLabel = styled.span`
  color: ${Color.TextColor};
  font-size: ${FontSize.Medium};
`;

const MirrorRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

const StyledInput = styled(Input)`
  flex: 1;
`;

const MirrorHint = styled.span`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

/** 下载源设置属性 */
interface MirrorSourceProps {
  /** 当前输入值 */
  value: string;
  /** 输入变更 */
  onChange: (value: string) => void;
  /** 保存 */
  onSave: () => void;
  /** 保存中 */
  saving: boolean;
}

export const MirrorSource: React.FC<MirrorSourceProps> = ({
  value,
  onChange,
  onSave,
  saving,
}) => (
  <MirrorSection>
    <MirrorLabel>模型下载源</MirrorLabel>
    <MirrorRow>
      <StyledInput
        value={value}
        placeholder="https://huggingface.co（留空使用官方源）"
        onChange={(event) => onChange(event.target.value)}
        allowClear
      />
      <Button type="primary" loading={saving} onClick={onSave}>
        保存
      </Button>
    </MirrorRow>
    <MirrorHint>可填写 HuggingFace 兼容镜像，例如 https://hf-mirror.com</MirrorHint>
  </MirrorSection>
);
