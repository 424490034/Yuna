// info 基础显隐动画组件
// info 基于 framer-motion 实现，对外 API 与原 react-transition-group 版本保持兼容
import React, { ReactNode, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import styled from 'styled-components';

// info 动画容器（撑满父级）
const FullFill = styled(motion.div)`
  width: 100%;
  height: 100%;
`;

// info 方向对应的动画变体
// info ease 使用 as const 断言以满足 framer-motion 的 Easing 类型约束
const buildVariants = (timeout: number) => ({
  // info 左侧切入（默认）
  left: {
    initial: { opacity: 0, x: -20 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: 20 },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
  // info 右侧切入
  right: {
    initial: { opacity: 0, x: 20 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: -20 },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
  // info 顶部切入
  top: {
    initial: { opacity: 0, y: -20 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 20 },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
  // info 底部切入
  bottom: {
    initial: { opacity: 0, y: 20 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -20 },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
});

// info 支持的切换方向
type TransitionModel = 'top' | 'left' | 'right' | 'bottom';

// info BasicsCSSTransition 组件 Props
type BasicsCSSTransitionProps = {
  // info 是否显示
  show: boolean;
  // info 子元素
  children: ReactNode;
  // info 退出后是否卸载（原 unmountOnExit，新版恒为 true）
  unmountOnExit?: boolean;
  // info 是否在首次挂载时也播放入场动画
  appear?: boolean;
  // info 切换方向
  model?: TransitionModel;
  // info 动画时长（毫秒）
  timeout?: number;
};

// info 基础显隐动画组件
// info show 为 true 时入场，false 时退场
export const BasicsCSSTransition = ({
  show,
  children,
  appear = false,
  model = 'left',
  timeout = 200,
}: BasicsCSSTransitionProps) => {
  // info 根据方向与时长构建变体
  const variant = useMemo(() => {
    return buildVariants(timeout)[model];
  }, [model, timeout]);

  return (
    <AnimatePresence initial={appear}>
      {show && (
        <FullFill
          initial={variant.initial}
          animate={variant.animate}
          exit={variant.exit}
          transition={variant.transition}
        >
          {children}
        </FullFill>
      )}
    </AnimatePresence>
  );
};
