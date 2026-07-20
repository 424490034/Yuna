import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

import { GlassCard } from './GlassCard';

/**
 * 浮动卡片Props接口
 */
interface FloatingCardProps {
  /** 子元素 */
  children: React.ReactNode;
  /** 自定义类名 */
  className?: string;
  /** 是否禁用入场与hover动效 */
  disableAnimation?: boolean;
  /** 是否禁用hover上浮效果 */
  disableHover?: boolean;
  /** 点击事件回调 */
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}

/**
 * 减少动画模式下的卡片变体
 */
const reducedCardVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.2 } },
};

/**
 * 标准卡片变体
 * 配合 AnimatedList 实现 stagger 入场动画
 */
const cardVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.25, ease: 'easeOut' },
  },
};

/**
 * 可运动的玻璃卡片
 * 封装framer-motion动效
 */
const MotionGlassCard = motion(GlassCard);

/**
 * 浮动卡片组件
 * 在GlassCard基础上添加入场与hover悬浮动画
 */
export const FloatingCard: React.FC<FloatingCardProps> = ({
  children,
  className,
  disableAnimation = false,
  disableHover = false,
  onClick,
}) => {
  // 检测用户是否开启减少动画偏好
  const shouldReduceMotion = useReducedMotion();
  const isMotionDisabled = disableAnimation || shouldReduceMotion;

  return (
    <MotionGlassCard
      className={className}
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
