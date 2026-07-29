// info 通用切换动画组件
// info 基于 framer-motion 实现，对外 API 与原 react-transition-group 版本保持兼容
import React, { ReactNode, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import styled from 'styled-components';

// info 动画容器（绝对定位撑满父级，切换时新旧叠加，形成交叉淡入淡出）
const FullFill = styled(motion.div)`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
`;

// info 外层相对定位容器，为 FullFill 的绝对定位提供基准
const Stage = styled.div`
  position: relative;
  width: 100%;
  height: 100%;
`;

// info 切换方向对应的动画变体
// info 位移使用百分比，与原 CSS transformX/Y(50%) 行为一致
// info ease 使用 as const 断言以满足 framer-motion 的 Easing 类型约束
const buildVariants = (timeout: number) => ({
  // info 从右侧滑入（旧向左退出）— 对应原 global-fade-* 的默认效果
  left: {
    initial: { opacity: 0, x: '50%' },
    animate: { opacity: 1, x: '0%' },
    exit: { opacity: 0, x: '-50%' },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
  // info 从左侧滑入（旧向右退出）
  right: {
    initial: { opacity: 0, x: '-50%' },
    animate: { opacity: 1, x: '0%' },
    exit: { opacity: 0, x: '50%' },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
  // info 从下侧滑入（旧向上退出）— 对应原 global-fade-top-*
  top: {
    initial: { opacity: 0, y: '50%' },
    animate: { opacity: 1, y: '0%' },
    exit: { opacity: 0, y: '-50%' },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
  // info 从上侧滑入（旧向下退出）— 对应原 global-fade-bottom-*
  bottom: {
    initial: { opacity: 0, y: '-50%' },
    animate: { opacity: 1, y: '0%' },
    exit: { opacity: 0, y: '50%' },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
  // info 纯透明度切换
  opacity: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: timeout / 1000, ease: 'easeOut' as const },
  },
});

// info 支持的切换方向
type SwitchModel = 'top' | 'left' | 'right' | 'bottom' | 'opacity';

// info SwitchTransition 组件 Props
type SwitchTransitionProps<T> = {
  // info 子元素
  children: ReactNode | ReactNode[];
  // info 当前状态唯一标识，变化时触发切换动画
  statusKey: T;
  // info 是否在首次挂载时也播放入场动画
  appear?: boolean;
  // info 切换方向
  model?: SwitchModel;
  // info 动画时长（毫秒）
  timeout?: number;
};

// info 通用切换动画组件
// info statusKey 变化时，旧内容滑出、新内容滑入（交叉淡入淡出）
export function SwitchTransition<T>({
  children,
  statusKey,
  appear = false,
  model = 'left',
  timeout = 200,
}: SwitchTransitionProps<T>) {
  // info 根据方向与时长构建变体
  const variant = useMemo(() => {
    return buildVariants(timeout)[model];
  }, [model, timeout]);

  // info mode="sync" 让新旧元素同时存在，形成交叉淡入淡出
  return (
    <Stage>
      <AnimatePresence mode="sync" initial={appear}>
        <FullFill
          key={String(statusKey)}
          initial={appear ? variant.initial : false}
          animate={variant.animate}
          exit={variant.exit}
          transition={variant.transition}
        >
          {children}
        </FullFill>
      </AnimatePresence>
    </Stage>
  );
}
