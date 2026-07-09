/**
 * Dayjs 类型桥接
 * 解决项目中多个 dayjs 类型定义路径冲突的问题
 */

import type { Dayjs } from 'dayjs';

/**
 * 统一的 Dayjs 类型导出
 * 用于解决 release/app/node_modules 和 node_modules 之间的类型冲突
 */
export type UnifiedDayjs = Dayjs;

/**
 * 日历模式类型
 */
export type CalendarMode = 'month' | 'year';

/**
 * 日历面板变化回调类型
 */
export type CalendarPanelChangeHandler = (
  date: UnifiedDayjs,
  mode: CalendarMode,
) => void;

/**
 * 日历选择回调类型
 */
export type CalendarSelectHandler = (
  date: UnifiedDayjs,
  selectInfo: { source: 'date' | 'month' | 'year' | 'customize' },
) => void;

/**
 * 日历单元格渲染信息
 */
export interface CalendarCellRenderInfo {
  type: 'date' | 'month';
  originNode: React.ReactNode;
  today?: UnifiedDayjs;
  range?: 'start' | 'end';
  subType?: 'start' | 'end' | 'pass' | 'current';
  current?: UnifiedDayjs;
}

/**
 * 日历单元格渲染回调类型
 */
export type CalendarCellRenderHandler = (
  date: UnifiedDayjs,
  info: CalendarCellRenderInfo,
) => React.ReactNode;
