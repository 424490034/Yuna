import React from 'react';
import styled from 'styled-components';
import { FileSelectInput } from '../../../../components/Form';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

export type MediaPanelProps = {
  mediaPath?: string;
  onMediaPathChange: (value?: string) => void;
  onCastSingle: (mediaPath: string) => Promise<void>;
  disabled?: boolean;
  loading?: boolean;
};

export const MediaPanel: React.FC<MediaPanelProps> = ({
  mediaPath,
  onMediaPathChange,
  onCastSingle,
  disabled,
  loading,
}) => {
  return (
    <Panel>
      <PanelHeader>
        <Title>单视频投送</Title>
        <ActionButton
          onClick={() => mediaPath && void onCastSingle(mediaPath)}
          disabled={disabled || !mediaPath || !!loading}
        >
          开始投送
        </ActionButton>
      </PanelHeader>
      <PanelBody>
        <FileSelectInput
          placeholder="选择本地视频文件"
          value={mediaPath}
          onChange={onMediaPathChange}
          accept="mp4,avi,mkv,webm"
          disabled={disabled}
        />
        <Hint>先选择设备，再选择本地视频文件并投送。</Hint>
      </PanelBody>
    </Panel>
  );
};

const Panel = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px;
  border-radius: 20px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderPrimary};
  box-shadow: 0 12px 28px rgba(44, 104, 255, 0.08);
`;

const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

const Title = styled.h3`
  margin: 0;
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Bold};
  font-family: ${FontFamily.system};
  color: ${Color.TextColor};
`;

const ActionButton = styled.button`
  border: none;
  background: ${Color.ActionsColor};
  color: ${Color.White};
  border-radius: 999px;
  padding: 9px 16px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  cursor: pointer;

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
`;

const PanelBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const Hint = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  line-height: 1.6;
`;
