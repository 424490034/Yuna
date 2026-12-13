/**
 * sessionGraphNavigation — 分支树选中项定位与移动纯函数。
 */

import type { SessionGraphRow } from './sessionGraphLayout';

/**
 * 解析初始选中行：优先定位指定消息，否则落到当前分支最新可回退行。
 * @param rows 布局行
 * @param messageId 指定消息 id（可缺省）
 * @returns 行下标；无可用行返回 -1
 */
export function resolveInitialRowIndex(rows: readonly SessionGraphRow[], messageId?: string): number {
  if (messageId) {
    const matched = rows.findIndex((row) => row.id === messageId);
    if (matched >= 0) {
      return matched;
    }
  }
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.rewindable && row.active) {
      return index;
    }
  }
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    if (rows[index]!.rewindable) {
      return index;
    }
  }
  return -1;
}

/**
 * 在可回退行之间移动选中项。
 * @param rows 布局行
 * @param current 当前行下标
 * @param delta 移动方向（-1 / 1）
 * @returns 新行下标；无目标时返回当前值
 */
export function moveSelectableRow(
  rows: readonly SessionGraphRow[],
  current: number,
  delta: -1 | 1,
): number {
  for (let index = current + delta; index >= 0 && index < rows.length; index += delta) {
    if (rows[index]!.rewindable) {
      return index;
    }
  }
  return current;
}

/**
 * 跳到上一个 / 下一个用户轮次（优先活动分支）。
 * @param rows 布局行
 * @param current 当前行下标
 * @param delta 移动方向
 * @returns 新行下标；无目标时返回当前值
 */
export function moveUserTurnRow(
  rows: readonly SessionGraphRow[],
  current: number,
  delta: -1 | 1,
): number {
  for (let index = current + delta; index >= 0 && index < rows.length; index += delta) {
    const row = rows[index]!;
    if (row.active && row.rewindable && row.node.role === 'user') {
      return index;
    }
  }
  for (let index = current + delta; index >= 0 && index < rows.length; index += delta) {
    const row = rows[index]!;
    if (row.rewindable && row.node.role === 'user') {
      return index;
    }
  }
  return current;
}
