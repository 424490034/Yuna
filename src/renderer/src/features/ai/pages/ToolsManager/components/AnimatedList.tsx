import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import styled from 'styled-components';

/**
 * 动画列表Props接口
 */
interface AnimatedListProps {
  /** 子元素 */
  children: React.ReactNode;
  /** 自定义类名 */
  className?: string;
  /** 子元素间stagger延迟（秒） */
  staggerDelay?: number;
  /** 容器入场前延迟（秒） */
  delayChildren?: number;
}

/**
 * 减少动画模式下的容器变体
 */
const reducedContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.2 },
  },
};

/**
 * 动画列表根节点
 */
const ListRoot = styled(motion.div)``;

/**
 * 动画列表容器
 * 为子元素提供stagger入场动画
 */
export const AnimatedList: React.FC<AnimatedListProps> = ({
  children,
  className,
  staggerDelay = 0.03,
  delayChildren = 0.05,
}) => {
  // 检测用户是否开启减少动画偏好
  const shouldReduceMotion = useReducedMotion();

  // 根据动画偏好选择变体
  const variants = shouldReduceMotion
    ? reducedContainerVariants
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: {
            staggerChildren: staggerDelay,
            delayChildren,
          },
        },
      };

  return (
    <ListRoot className={className} variants={variants} initial="hidden" animate="visible">
      {children}
    </ListRoot>
  );
};

export default AnimatedList;
