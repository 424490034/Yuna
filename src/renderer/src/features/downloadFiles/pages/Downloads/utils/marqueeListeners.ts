import type React from 'react';
import type {
  MarqueeDragState,
  MarqueeSelectionHandlers,
} from './marquee';

/** 文档级监听所需引用 */
export interface MarqueeListenerTargets {
  /** 当前拖动上下文 */
  dragRef: React.RefObject<MarqueeDragState | null>;
  /** 是否抑制拖动后的误触点击 */
  suppressClickRef: React.RefObject<boolean>;
  /** 拖动阶段回调 */
  handlersRef: React.RefObject<MarqueeSelectionHandlers>;
}

/**
 * 注册框选所需的文档级监听
 * 覆盖拖动、松开、Escape 取消、文本选择与误触点击抑制
 * @param targets 监听所需引用
 * @returns 注销函数
 */
export const registerMarqueeListeners = ({
  dragRef,
  suppressClickRef,
  handlersRef,
}: MarqueeListenerTargets): (() => void) => {
  // 拖动中持续更新矩形与选择
  const handleMove = (event: MouseEvent) => {
    handlersRef.current.applySelection(event);
  };
  // 松开时提交当前选择并抑制误触点击
  const handleUp = () => {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    if (drag.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
    handlersRef.current.finishDrag();
  };
  // Escape 取消并恢复拖动前选择
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !dragRef.current) {
      return;
    }
    event.preventDefault();
    handlersRef.current.cancelDrag();
  };
  // 拖动期间禁止浏览器原生文本选择
  const handleSelectStart = (event: Event) => {
    if (dragRef.current) {
      event.preventDefault();
    }
  };
  // 吞掉框选结束时产生的点击，避免误触行操作
  const handleClickCapture = (event: MouseEvent) => {
    if (!suppressClickRef.current) {
      return;
    }
    suppressClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  document.addEventListener('mousemove', handleMove);
  document.addEventListener('mouseup', handleUp);
  document.addEventListener('keydown', handleKeyDown);
  document.addEventListener('selectstart', handleSelectStart);
  document.addEventListener('click', handleClickCapture, true);

  return () => {
    document.removeEventListener('mousemove', handleMove);
    document.removeEventListener('mouseup', handleUp);
    document.removeEventListener('keydown', handleKeyDown);
    document.removeEventListener('selectstart', handleSelectStart);
    document.removeEventListener('click', handleClickCapture, true);
  };
};
