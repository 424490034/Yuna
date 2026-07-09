import { memo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 拖拽上传遮罩组件参数
export type DropLayerProps = {
  // info 是否显示拖拽悬停态
  visible: boolean;
  // info 是否正在上传
  uploading: boolean;
  // info 上传进度（0-100）
  progress: number;
};

// info 拖拽上传遮罩层（拖拽悬停时提示、上传中展示进度）
export const DropLayer = memo(function DropLayer({
  visible,
  uploading,
  progress,
}: DropLayerProps) {
  // info 既未拖拽也未上传时不渲染
  if (!visible && !uploading) return null;

  return (
    <Layer $uploading={uploading}>
      {uploading ? (
        <ProgressWrap>
          <ProgressTitle>正在上传文件... {progress}%</ProgressTitle>
          <ProgressTrack>
            <ProgressFill $progress={progress} />
          </ProgressTrack>
        </ProgressWrap>
      ) : (
        <HintWrap>
          <HintIcon>↓</HintIcon>
          <HintText>松开鼠标以上传文件到当前目录</HintText>
        </HintWrap>
      )}
    </Layer>
  );
});

// info 遮罩层容器
const Layer = styled.div<{ $uploading: boolean }>`
  position: absolute;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: ${({ $uploading }) => ($uploading ? 'none' : 'auto')};
  background: ${({ $uploading }) =>
    $uploading
      ? 'rgba(0, 0, 0, 0.25)'
      : 'rgba(44, 104, 255, 0.12)'};
  border: ${({ $uploading }) =>
    $uploading ? 'none' : `3px dashed ${Color.Primary}`};
  border-radius: 16px;
  backdrop-filter: blur(2px);
`;

// info 拖拽提示容器
const HintWrap = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: ${Color.Primary};
`;

// info 拖拽提示图标
const HintIcon = styled.div`
  font-size: 48px;
  font-weight: ${FontWeight.Bold};
  line-height: 1;
`;

// info 拖拽提示文案
const HintText = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
`;

// info 上传进度容器
const ProgressWrap = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 28px 48px;
  border-radius: 18px;
  background: ${Color.White};
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.2);
`;

// info 上传进度标题
const ProgressTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

// info 上传进度轨道
const ProgressTrack = styled.div`
  width: 240px;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
  background: ${Color.BorderColor};
`;

// info 上传进度填充条
const ProgressFill = styled.div<{ $progress: number }>`
  height: 100%;
  border-radius: 4px;
  background: ${Color.Primary};
  transition: width 0.2s ease;
  width: ${({ $progress }) => `${Math.min(Math.max($progress, 0), 100)}%`};
`;
