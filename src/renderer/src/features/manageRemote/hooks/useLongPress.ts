import { useRef, useCallback } from 'react';
import type { TouchEvent } from 'react';

// info 长按触发延迟（毫秒）
const LONG_PRESS_DELAY_MS = 500;

// info 手指最大移动距离（像素），超过则取消长按
const LONG_PRESS_MAX_MOVE_PX = 10;

/**
 * 长按手势处理结果
 */
export interface LongPressHandlers {
  /** info 触摸开始事件处理 */
  onTouchStart: (e: TouchEvent) => void;
  /** info 触摸移动事件处理 */
  onTouchMove: (e: TouchEvent) => void;
  /** info 触摸结束事件处理 */
  onTouchEnd: () => void;
}

/**
 * 移动端长按手势钩子
 * 在指定延迟后触发回调，手指移动超过阈值或抬起则取消
 *
 * @param callback 长按触发时的回调，接收触摸坐标
 */
export const useLongPress = (
  callback: (x: number, y: number) => void,
): LongPressHandlers => {
  // info 定时器引用
  const timerRef = useRef<number | null>(null);
  // info 起始触摸坐标
  const startPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // info 清除定时器
  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // info 触摸开始：记录起始坐标并启动定时器
  const onTouchStart = useCallback(
    (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;

      startPosRef.current = { x: touch.clientX, y: touch.clientY };

      timerRef.current = window.setTimeout(() => {
        callback(
          startPosRef.current.x,
          startPosRef.current.y,
        );
      }, LONG_PRESS_DELAY_MS);
    },
    [callback],
  );

  // info 触摸移动：超过阈值则取消长按
  const onTouchMove = useCallback(
    (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch || timerRef.current === null) return;

      const dx = Math.abs(touch.clientX - startPosRef.current.x);
      const dy = Math.abs(touch.clientY - startPosRef.current.y);

      if (dx > LONG_PRESS_MAX_MOVE_PX || dy > LONG_PRESS_MAX_MOVE_PX) {
        clearTimer();
      }
    },
    [clearTimer],
  );

  // info 触摸结束：清除定时器
  const onTouchEnd = useCallback(() => {
    clearTimer();
  }, [clearTimer]);

  return { onTouchStart, onTouchMove, onTouchEnd };
};
