import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { DLNAScreenMode } from '../../types';

export type CastModePanelProps = {
  castMode: DLNAScreenMode;
  disabled?: boolean;
  onSelectMode: (mode: DLNAScreenMode) => void;
};

const modeOptions: Array<{ key: DLNAScreenMode; label: string; desc: string }> = [
  { key: 'collection', label: '视频集投送', desc: '先选视频集，再投送到当前设备' },
  { key: 'single', label: '单视频投送', desc: '选择一个视频，直接投送到当前设备' },
  { key: 'control', label: '播放控制', desc: '控制播放、暂停、切换和音量' },
];

export const CastModePanel: React.FC<CastModePanelProps> = ({
  castMode,
  disabled,
  onSelectMode,
}) => {
  return (
    <Wrapper>
      {modeOptions.map((item) => (
        <ModeCard
          key={item.key}
          selected={castMode === item.key}
          disabled={disabled}
          onClick={() => onSelectMode(item.key)}
        >
          <ModeTitle>{item.label}</ModeTitle>
          <ModeDesc>{item.desc}</ModeDesc>
        </ModeCard>
      ))}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 768px) {
    grid-template-columns: 1fr;
  }
`;

const ModeCard = styled.button<{ selected?: boolean; disabled?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-align: left;
  border-radius: 18px;
  padding: 16px;
  border: 1px solid ${(props) => (props.selected ? Color.Primary : Color.BorderPrimary)};
  background: ${(props) => (props.selected ? Color.BackgroundBlue : Color.White)};
  opacity: ${(props) => (props.disabled ? 0.55 : 1)};
  cursor: ${(props) => (props.disabled ? 'not-allowed' : 'pointer')};
  transition: transform 0.2s ease, box-shadow 0.2s ease;

  &:hover {
    transform: ${(props) => (props.disabled ? 'none' : 'translateY(-1px)')};
    box-shadow: ${(props) => (props.disabled ? 'none' : '0 10px 20px rgba(44, 104, 255, 0.08)')};
  }
`;

const ModeTitle = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
`;

const ModeDesc = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.6;
`;
