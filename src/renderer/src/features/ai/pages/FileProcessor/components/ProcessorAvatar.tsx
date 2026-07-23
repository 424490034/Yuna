// info 处理器头像组件
// info 显示处理器图标，支持大小和状态指示
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';

const AvatarWrapper = styled.div<{ $size?: number; $available?: boolean }>`
  width: ${(props) => props.$size ?? 40}px;
  height: ${(props) => props.$size ?? 40}px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${(props) => (props.$size ?? 40) * 0.45}px;
  background: ${(props) =>
    props.$available === false ? Color.BackgroundTransparent : Color.BackgroundSecondary};
  opacity: ${(props) => (props.$available === false ? 0.5 : 1)};
  flex-shrink: 0;
  user-select: none;
`;

interface ProcessorAvatarProps {
  icon: string;
  size?: number;
  available?: boolean;
}

export const ProcessorAvatar: React.FC<ProcessorAvatarProps> = React.memo(
  ({ icon, size, available }) => {
    return (
      <AvatarWrapper $size={size} $available={available}>
        {icon}
      </AvatarWrapper>
    );
  },
);

ProcessorAvatar.displayName = 'ProcessorAvatar';