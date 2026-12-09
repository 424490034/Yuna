import { CSSProperties, RefObject, useMemo, useState } from 'react';
import type { Transition } from 'framer-motion';
import { MenuBarPosition } from '../../consts/menuBar';
import { MENU_BAR_HORIZONTAL_HEIGHT } from '../../consts/layout';
import { useDockMetrics } from '../../providers';

type MenuBarPopupLayout = {
  overlayClassName: string;
  popupClassName: string;
  popupStyle: CSSProperties;
  initial: { opacity: number; scale: number; x?: number; y?: number };
  animate: { opacity: number; scale: number; x?: number; y?: number };
  exit: { opacity: number; scale: number; x?: number; y?: number };
  transition: Transition;
  updateAnchorRect: () => void;
};

const MENU_BAR_SIDE_OFFSET = 88;
const POPUP_SIDE_GAP = 16;
const POPUP_BOTTOM_GAP = 40;

/**
 * WacOS Tahoe `panel_in` / `panel_out`（anim.rs:140-161）：
 * 入场 fade ease_out 80ms + scale out_expo 300ms（0.98→1）；
 * 出场 120ms（1→0.98）。
 */
const PANEL_INITIAL = { opacity: 0, scale: 0.98 };
const PANEL_ANIMATE = { opacity: 1, scale: 1 };
const PANEL_EXIT = { opacity: 0, scale: 0.98 };
const PANEL_TRANSITION: Transition = {
  opacity: { duration: 0.08, ease: [0, 0, 0.58, 1] as const },
  scale: { duration: 0.3, ease: [0.16, 1, 0.3, 1] as const },
};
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
        initial: { ...PANEL_INITIAL, x: -10 },
        animate: { ...PANEL_ANIMATE, x: 0 },
        exit: { ...PANEL_EXIT, x: -10 },
        transition: PANEL_TRANSITION,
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
        initial: { ...PANEL_INITIAL, x: 10 },
        animate: { ...PANEL_ANIMATE, x: 0 },
        exit: { ...PANEL_EXIT, x: 10 },
        transition: PANEL_TRANSITION,
        updateAnchorRect,
      };
    }

    if (position === MenuBarPosition.Bottom) {
      return {
        overlayClassName: 'fixed inset-0 z-[70]',
        popupClassName: 'fixed z-[80]',
        popupStyle: {
          right: POPUP_SIDE_GAP,
          bottom: MENU_BAR_HORIZONTAL_HEIGHT + POPUP_SIDE_GAP + taskbarBottom,
        },
        initial: { ...PANEL_INITIAL, y: 10 },
        animate: { ...PANEL_ANIMATE, y: 0 },
        exit: { ...PANEL_EXIT, y: 10 },
        transition: PANEL_TRANSITION,
        updateAnchorRect,
      };
    }

    // info 顶部菜单栏布局（默认）
    return {
      overlayClassName: 'fixed inset-0 z-[70]',
      popupClassName: 'fixed z-[80]',
      popupStyle: {
        top: MENU_BAR_HORIZONTAL_HEIGHT + POPUP_SIDE_GAP,
        right: POPUP_SIDE_GAP,
      },
      initial: { ...PANEL_INITIAL, y: -10 },
      animate: { ...PANEL_ANIMATE, y: 0 },
      exit: { ...PANEL_EXIT, y: -10 },
      transition: PANEL_TRANSITION as MenuBarPopupLayout['transition'],
      updateAnchorRect,
    };
  }, [anchorRef, anchorRect, position, taskbarBottom]);
};