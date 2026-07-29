// info 动画列表组件
// info 为子元素提供 stagger 入场动画
import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import styled from 'styled-components';

// info 动画列表 Props 接口
interface AnimatedListProps<T = unknown> {
  // info 自定义类名
  className?: string;
  // info 子元素（与 items 二选一）
  children?: React.ReactNode;
  // info 数据列表（与 children 二选一）
  items?: T[];
  // info 渲染单项的回调
  renderItem?: (item: T, index: number) => React.ReactNode;
  // info 提取唯一 key 的回调
  keyExtractor?: (item: T) => string;
  // info 子元素间 stagger 延迟（秒）
  staggerDelay?: number;
  // info 容器入场前延迟（秒）
  delayChildren?: number;
}

// info 减少动画模式下的容器变体
const reducedContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.2 },
  },
};

// info 动画列表根节点
const ListRoot = styled(motion.div)``;

// info 动画列表容器
export const AnimatedList = <T,>({
  className,
  children,
  items,
  renderItem,
  keyExtractor,
  staggerDelay = 0.03,
  delayChildren = 0.05,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}: AnimatedListProps<T>): React.ReactElement<any> => {
  // info 检测用户是否开启减少动画偏好
  const shouldReduceMotion = useReducedMotion();

  // info 根据动画偏好选择变体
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

  // info 渲染内容：优先使用 items + renderItem，否则使用 children
  const content =
    items && renderItem
      ? items.map((item, index) => (
          <React.Fragment key={keyExtractor ? keyExtractor(item) : index}>
            {renderItem(item, index)}
          </React.Fragment>
        ))
      : children;

  return (
    <ListRoot className={className} variants={variants} initial="hidden" animate="visible">
      {content}
    </ListRoot>
  );
};

export default AnimatedList;
