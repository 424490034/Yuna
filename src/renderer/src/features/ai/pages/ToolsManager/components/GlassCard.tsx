import React from 'react';
import styled from 'styled-components';

import { Color } from '../../../../../styles/Color';

/**
 * 玻璃卡片Props接口
 */
interface GlassCardProps {
  /** 子元素 */
  children: React.ReactNode;
  /** 自定义类名 */
  className?: string;
  /** 是否禁用hover动效 */
  disableHover?: boolean;
  /** 点击事件回调 */
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}

/**
 * 玻璃态卡片根节点
 * 使用backdrop-filter实现毛玻璃效果
 */
const GlassCardRoot = styled.div<{ $disableHover?: boolean }>`
  background: ${Color.GlassBackground};
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid ${Color.GlassBorder};
  border-radius: 16px;
  box-shadow: 0 8px 32px ${Color.CardShadow};
  transition: box-shadow 0.25s ease, border-color 0.25s ease, transform 0.25s ease;

  ${({ $disableHover }) =>
    !$disableHover &&
    `
    &:hover {
      box-shadow: 0 12px 40px ${Color.CardHoverShadow};
      border-color: ${Color.BorderPrimary};
    }
  `}
`;

/**
 * 玻璃拟态卡片容器
 * 提供半透明背景、毛玻璃、柔和阴影与圆角
 */
export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  className,
  disableHover = false,
  onClick,
}) => (
  <GlassCardRoot className={className} $disableHover={disableHover} onClick={onClick}>
    {children}
  </GlassCardRoot>
);

export default GlassCard;
