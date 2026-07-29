import { CSSProperties, RefObject, useMemo, useState } from 'react';
import { MenuBarPosition } from '../../../consts/menuBar';
import { useDockMetrics } from '../../../providers';

// info 菜单栏弹出层布局类型
type MenuBarPopupLayout = {
  overlayClassName: string;
  popupClassName: string;
  popupStyle: CSSProperties;
  initial: { opacity: number; scale: number; x?: number; y?: number };
  animate: { opacity: number; scale: number; x?: number; y?: number };
  exit: { opacity: number; scale: number; x?: number; y?: number };
  transition: { duration: number; ease: readonly [number, number, number, number] };
  updateAnchorRect: () => void;
};

// info 菜单栏侧边偏移量
const MENU_BAR_SIDE_OFFSET = 88;
// info 弹出层侧边间距
const POPUP_SIDE_GAP = 16;
// info 弹出层底部间距
const POPUP_BOTTOM_GAP = 40;

// info 菜单栏弹出层布局计算钩子
export const useMenuBarPopupLayout = (
  position: MenuBarPosition,
  anchorRef?: RefObject<HTMLElement | null>,
): MenuBarPopupLayout => {
  // info 锚点元素位置信息
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  // info Dock 底部偏移量
  const { bottom: taskbarBottom } = useDockMetrics();

  return useMemo(() => {
    // info 更新锚点元素位置
    const updateAnchorRect = () => {
      setAnchorRect(anchorRef?.current?.getBoundingClientRect() ?? null);
    };

    // info 左侧菜单栏布局
    if (position === MenuBarPosition.Left) {
      const isNearBottom = (anchorRect?.top ?? 0) > window.innerHeight / 2;
      return {
        overlayClassName: 'fixed inset-0 z-[70]',
        popupClassName: 'fixed z-[80]',
        popupStyle: {
          left: MENU_BAR_SIDE_OFFSET,
          ...(isNearBottom
            ? { bottom: POPUP_BOTTOM_GAP + taskbarBottom }
            : { top: anchorRect?.top ?? POPUP_BOTTOM_GAP }),
        },
        initial: { opacity: 0, scale: 0.9, x: -10 },
        animate: { opacity: 1, scale: 1, x: 0 },
        exit: { opacity: 0, scale: 0.9, x: -10 },
        transition: {
          duration: 0.2,
          ease: [0.32, 0.72, 0, 1] as const,
        },
        updateAnchorRect,
      };
    }

    // info 右侧菜单栏布局
    if (position === MenuBarPosition.Right) {
      const isNearBottom = (anchorRect?.top ?? 0) > window.innerHeight / 2;
      return {
        overlayClassName: 'fixed inset-0 z-[70]',
        popupClassName: 'fixed z-[80]',
        popupStyle: {
          right: MENU_BAR_SIDE_OFFSET,
          ...(isNearBottom
            ? { bottom: POPUP_BOTTOM_GAP + taskbarBottom }
            : { top: anchorRect?.top ?? POPUP_BOTTOM_GAP }),
        },
        initial: { opacity: 0, scale: 0.9, x: 10 },
        animate: { opacity: 1, scale: 1, x: 0 },
        exit: { opacity: 0, scale: 0.9, x: 10 },
        transition: {
          duration: 0.2,
          ease: [0.32, 0.72, 0, 1] as const,
        },
        updateAnchorRect,
      };
    }

    // info 底部菜单栏布局
    if (position === MenuBarPosition.Bottom) {
      return {
        overlayClassName: 'fixed inset-0 z-[70]',
        popupClassName: 'fixed z-[80]',
        popupStyle: {
          right: POPUP_SIDE_GAP,
          bottom: 32 + POPUP_SIDE_GAP + taskbarBottom,
        },
        initial: { opacity: 0, scale: 0.9, y: 10 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 0.9, y: 10 },
        transition: {
          duration: 0.2,
          ease: [0.32, 0.72, 0, 1] as const,
        },
        updateAnchorRect,
      };
    }

    // info 顶部菜单栏布局（默认）
    return {
      overlayClassName: 'fixed inset-0 z-[70]',
      popupClassName: 'fixed z-[80]',
      popupStyle: {
        top: 32 + POPUP_SIDE_GAP,
        right: POPUP_SIDE_GAP,
      },
      initial: { opacity: 0, scale: 0.9, y: -10 },
      animate: { opacity: 1, scale: 1, y: 0 },
      exit: { opacity: 0, scale: 0.9, y: -10 },
      transition: {
        duration: 0.2,
        ease: [0.32, 0.72, 0, 1] as const,
      },
      updateAnchorRect,
    };
  }, [anchorRef, anchorRect, position, taskbarBottom]);
};
