// info 玻璃拟态卡片组件
// info 提供半透明背景、毛玻璃、柔和阴影与圆角
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';

// info 玻璃卡片 Props 接口
interface GlassCardProps {
  // info 子元素
  children: React.ReactNode;
  // info 自定义类名
  className?: string;
  // info 自定义样式
  style?: React.CSSProperties;
  // info 是否禁用 hover 动效
  disableHover?: boolean;
  // info 点击事件回调
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}

// info 玻璃态卡片根节点
// info 使用 backdrop-filter 实现毛玻璃效果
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

// info 玻璃拟态卡片容器
// info 必须使用 forwardRef，因为 FloatingCard 通过 motion(GlassCard) 包装，
// info framer-motion 需要 ref 来附加动画事件监听器
export const GlassCard = React.forwardRef<HTMLDivElement, GlassCardProps>(
  ({ children, className, style, disableHover = false, onClick }, ref) => (
    <GlassCardRoot
      ref={ref}
      className={className}
      style={style}
      $disableHover={disableHover}
      onClick={onClick}
    >
      {children}
    </GlassCardRoot>
  ),
);
GlassCard.displayName = 'GlassCard';

export default GlassCard;
