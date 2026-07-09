// info 进度条组件 — 展示 span 在根 trace 中的相对位置和耗时占比
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';

export interface ProgressBarProps {
  // info 进度条起点（百分比，0-100）
  start: number;
  // info 进度条长度（百分比，0-100）
  progress: number;
  // info 进度条高度（像素）
  height?: number;
}

const Track = styled.div<{ $height: number }>`
  margin-top: 8px;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  background: ${Color.BorderColorTwo};
  border-radius: ${(props) => props.$height}px;
`;

const Fill = styled.div<{ $height: number; $start: number; $progress: number }>`
  background: ${Color.Success};
  transition: width 0.3s ease-in-out;
  width: ${(props) => props.$progress}%;
  height: ${(props) => props.$height}px;
  border-radius: ${(props) => props.$height}px;
  margin-left: ${(props) => props.$start}%;
`;

// info 进度条 — 受控展示 start% 位置起、progress% 长度的填充条
export const ProgressBar: React.FC<ProgressBarProps> = ({ start = 0, progress, height = 6 }) => {
  const displayProgress = Math.min(100, Math.max(0, progress));

  return (
    <Track $height={height}>
      <Fill $height={height} $start={start} $progress={displayProgress} />
    </Track>
  );
};

export default ProgressBar;
