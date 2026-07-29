import { CSSProperties, RefObject, useMemo, useState } from 'react';
import type { Easing } from 'framer-motion';
import { MenuBarPosition } from '../../consts/menuBar';
import { useDockMetrics } from '../../providers';

type MenuBarPopupLayout = {
  overlayClassName: string;
  popupClassName: string;
  popupStyle: CSSProperties;
  initial: { opacity: number; scale: number; x?: number; y?: number };
  animate: { opacity: number; scale: number; x?: number; y?: number };
  exit: { opacity: number; scale: number; x?: number; y?: number };
  transition: { duration: number; ease: Easing };
  updateAnchorRect: () => void;
};

const MENU_BAR_SIDE_OFFSET = 88;
const POPUP_SIDE_GAP = 16;
const POPUP_BOTTOM_GAP = 40;

export const useMenuBarPopupLayout = (
  position: MenuBarPosition,
  anchorRef?: RefObject<HTMLElement | null>,
): MenuBarPopupLayout => {
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const { bottom: taskbarBottom } = useDockMetrics();

  return useMemo(() => {
    const updateAnchorRect = () => {
      setAnchorRect(anchorRef?.current?.getBoundingClientRect() ?? null);
    };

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