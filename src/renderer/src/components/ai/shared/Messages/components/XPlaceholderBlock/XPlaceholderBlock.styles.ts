// info XPlaceholderBlock 样式定义 - 使用 styled-components 实现占位块和 shimmer 骨架屏动画

import styled, { keyframes } from 'styled-components';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

/** shimmer 渐变动画 - 背景位置从左到右移动，模拟加载流光 */
const shimmerAnimation = keyframes`
  0% {
    background-position: -200% 0;
  }
  100% {
    background-position: 200% 0;
  }
`;

/** 占位容器 - flex 列布局，居中对齐 */
export const PlaceholderContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 0;
  width: 100%;
`;

/** 状态行 - 水平排列图标、标签和计时器 */
export const StatusRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 状态图标容器 - 旋转动画 */
export const StatusIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: ${FontSize.Medium};
  color: ${Color.Primary};
`;

/** 状态标签文本 */
export const StatusLabel = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

/** 计时器文本 */
export const Timer = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin-left: 4px;
`;

/** 状态描述文本 */
export const StatusDescription = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.5;
`;

/** 骨架屏容器 - 多条 shimmer 条垂直排列 */
export const ShimmerContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
`;

/** shimmer 骨架屏条 - 渐变动画模拟文本加载 */
export const ShimmerBar = styled.div<{ $width: string }>`
  height: 12px;
  width: ${(props) => props.$width};
  border-radius: 4px;
  background: linear-gradient(
    90deg,
    ${Color.BackgroundSecondary} 25%,
    ${Color.BorderPrimary} 50%,
    ${Color.BackgroundSecondary} 75%
  );
  background-size: 200% 100%;
  animation: ${shimmerAnimation} 1.5s infinite linear;
`;
