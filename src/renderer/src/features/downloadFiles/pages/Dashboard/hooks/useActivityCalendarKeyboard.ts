import React, { useCallback } from 'react';
import type { ActivityCalendarCell } from '../utils/activityCalendar';

/** 键盘步进映射 */
const KEY_DELTA: Record<string, number> = {
  ArrowLeft: -7,
  ArrowRight: 7,
  ArrowUp: -1,
  ArrowDown: 1,
};

/** 日历键盘入参 */
export interface UseActivityCalendarKeyboardInput {
  /** 日期单元 */
  calendar: ActivityCalendarCell[];
  /** 选中日期 */
  selectedKey: string;
  /** 选择日期 */
  onSelect: (dateKey: string) => void;
  /** 日历容器引用 */
  containerRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * 活动日历键盘导航
 * 支持方向键切换日期与 Enter/Space 确认选中
 * @param input 键盘入参
 * @returns 键盘事件处理函数
 */
export const useActivityCalendarKeyboard = ({
  calendar,
  selectedKey,
  onSelect,
  containerRef,
}: UseActivityCalendarKeyboardInput) =>
  useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      // 确认键选中焦点日期
      if (event.key === 'Enter' || event.key === ' ') {
        const targetKey = (event.target as HTMLElement).dataset.dateKey;
        if (targetKey) {
          event.preventDefault();
          onSelect(targetKey);
        }
        return;
      }
      const delta = KEY_DELTA[event.key];
      if (delta === undefined) {
        return;
      }
      event.preventDefault();
      const currentIndex = calendar.findIndex(
        (cell) => cell.dateKey === selectedKey,
      );
      const baseIndex = currentIndex >= 0 ? currentIndex : calendar.length - 1;
      const nextIndex = Math.min(
        calendar.length - 1,
        Math.max(0, baseIndex + delta),
      );
      const target = calendar[nextIndex];
      if (!target) {
        return;
      }
      onSelect(target.dateKey);
      containerRef.current
        ?.querySelector<HTMLButtonElement>(
          `[data-date-key="${target.dateKey}"]`,
        )
        ?.focus();
    },
    [calendar, containerRef, onSelect, selectedKey],
  );
