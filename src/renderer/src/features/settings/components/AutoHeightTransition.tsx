import React, { ReactNode, useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import styled from 'styled-components';

// 自适应高度过渡属性
interface AutoHeightTransitionProps {
  // 是否展开内容
  show: boolean;
  // 展开区域内容
  children: ReactNode;
  // 动画时长（毫秒）
  timeout?: number;
  // 首次挂载时是否播放入场动画
  appear?: boolean;
}

// 折叠容器：按内容真实高度撑开，避免占满父级高度
const CollapseWrapper = styled(motion.div)`
  overflow: hidden;
`;

// 设置页内联展开动画：支持高度自适应过渡
export const AutoHeightTransition: React.FC<AutoHeightTransitionProps> = ({
  show,
  children,
  timeout = 200,
  appear = false,
}) => {
  // 系统开启减少动态效果时禁用位移与高度动画
  const shouldReduceMotion = useReducedMotion();

  // 当前动画时长（毫秒）
  const duration = shouldReduceMotion ? 0 : timeout;

  // 折叠状态变体
  const hiddenState = useMemo(
    () => ({
      height: 0,
      opacity: 0,
      transition: { duration: duration / 1000, ease: 'easeOut' as const },
    }),
    [duration],
  );

  // 展开状态变体
  const visibleState = useMemo(
    () => ({
      height: 'auto',
      opacity: 1,
      transition: { duration: duration / 1000, ease: 'easeOut' as const },
    }),
    [duration],
  );

  return (
    <AnimatePresence initial={appear}>
      {show && (
        <CollapseWrapper
          key="content"
          initial={hiddenState}
          animate={visibleState}
          exit={hiddenState}
        >
          {children}
        </CollapseWrapper>
      )}
    </AnimatePresence>
  );
};

export default AutoHeightTransition;
