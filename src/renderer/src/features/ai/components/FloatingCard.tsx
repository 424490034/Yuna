// info 浮动卡片组件
// info 在 GlassCard 基础上添加入场与 hover 悬浮动画
import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { GlassCard } from './GlassCard';

// info 浮动卡片 Props 接口
interface FloatingCardProps {
  // info 子元素
  children: React.ReactNode;
  // info 自定义类名
  className?: string;
  // info 自定义样式
  style?: React.CSSProperties;
  // info 是否禁用入场与 hover 动效
  disableAnimation?: boolean;
  // info 是否禁用 hover 上浮效果
  disableHover?: boolean;
  // info 点击事件回调
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}

// info 减少动画模式下的卡片变体
const reducedCardVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.2 } },
};

// info 标准卡片变体
// info 配合 AnimatedList 实现 stagger 入场动画
const cardVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.25, ease: 'easeOut' },
  },
};

// info 可运动的玻璃卡片
// info 封装 framer-motion 动效
const MotionGlassCard = motion(GlassCard);

// info 浮动卡片组件
export const FloatingCard: React.FC<FloatingCardProps> = ({
  children,
  className,
  style,
  disableAnimation = false,
  disableHover = false,
  onClick,
}) => {
  // info 检测用户是否开启减少动画偏好
  const shouldReduceMotion = useReducedMotion();
  const isMotionDisabled = disableAnimation || shouldReduceMotion;

  return (
    <MotionGlassCard
      className={className}
      style={style}
      disableHover={disableHover}
      onClick={onClick}
      variants={isMotionDisabled ? reducedCardVariants : cardVariants}
      whileHover={
        isMotionDisabled || disableHover
          ? undefined
          : { y: -4, boxShadow: '0 16px 40px rgba(0, 0, 0, 0.1)' }
      }
    >
      {children}
    </MotionGlassCard>
  );
};

export default FloatingCard;
