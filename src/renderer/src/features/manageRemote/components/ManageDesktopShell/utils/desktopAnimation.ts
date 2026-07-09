import { useMemo } from 'react';

/**
 * 桌面各模块的进入/退出动画配置钩子
 * 提供菜单栏、窗口、Dock 三组 spring 动画参数
 */
export const useDesktopAnimations = () => {
  // info 顶部菜单栏淡入下移动画
  const topFade = useMemo(
    () => ({
      initial: { opacity: 0, y: -6 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: -6 },
      transition: { type: 'spring' as const, stiffness: 260, damping: 22 },
    }),
    [],
  );

  // info 窗口缩放淡入动画
  const winFade = useMemo(
    () => ({
      initial: { opacity: 0, scale: 0.98 },
      animate: { opacity: 1, scale: 1 },
      exit: { opacity: 0, scale: 0.98 },
      transition: { type: 'spring' as const, stiffness: 240, damping: 24 },
    }),
    [],
  );

  // info Dock 栏上移淡入动画
  const dockFade = useMemo(
    () => ({
      initial: { opacity: 0, y: 6 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: 6 },
      transition: { type: 'spring' as const, stiffness: 260, damping: 22 },
    }),
    [],
  );

  return { topFade, winFade, dockFade };
};
