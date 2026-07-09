import { Transition, Variants } from 'framer-motion';

// info 内部窗口基础弹簧动效
export const InternalWindowSpringTransition: Transition = {
  type: 'spring',
  stiffness: 240,
  damping: 26,
  mass: 0.82,
};

// info 内部窗口轻量淡入动效
export const InternalWindowFadeTransition: Transition = {
  duration: 0.18,
  ease: [0.22, 1, 0.36, 1],
};

// info 减弱动效时的过渡配置（模块级常量，避免每次返回新对象）
const ReducedMotionTransition: Transition = { duration: 0 };

// info 内部窗口页面进入动效
export const InternalWindowSurfaceVariants: Variants = {
  initial: {
    opacity: 0,
    y: 8,
    scale: 0.985,
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
  },
  exit: {
    opacity: 0,
    y: 6,
    scale: 0.99,
  },
};

// info 获取内部窗口过渡配置
export const getInternalWindowTransition = (shouldReduceMotion?: boolean): Transition => {
  if (shouldReduceMotion) return ReducedMotionTransition;

  return InternalWindowSpringTransition;
};
