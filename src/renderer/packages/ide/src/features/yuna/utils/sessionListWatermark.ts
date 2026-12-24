/**
 * 会话列表水位线纯逻辑：默认基线、关注状态自动露出与分批展开。
 */

import type { ThreadInfo } from '../../../../../agent-chat/src/types/threadTypes';

/** 每个项目默认展示的普通会话数。 */
export const SESSION_WATERMARK_BASE = 5;

/** 关注状态自动露出的最大行数。 */
export const SESSION_WATERMARK_AUTO_MAX = 50;

/** 按水位线切出的可见行与剩余隐藏数。 */
export interface SessionWatermarkSlice<T> {
  /** 当前可见行。 */
  readonly rows: readonly T[];
  /** 仍被水位线隐藏的行数。 */
  readonly hiddenCount: number;
}

/**
 * 计算当前关注状态要求露出的最低水位线。
 * @param rows 过滤后的会话序列
 * @param currentId 当前会话 id
 * @param attentionIds 正在运行、未读或等待处理的会话 id
 * @returns 最后一个关注行在前 50 条中的位置；没有关注行时为 0
 */
export function requiredSessionWatermark(
  rows: readonly Pick<ThreadInfo, 'id'>[],
  currentId: string | null,
  attentionIds: ReadonlySet<string>,
): number {
  /** 关注行中位置最靠后的序号（从 1 开始） */
  let required = 0;
  /** 只自动关注前 50 条，更靠后的会话需要用户展开 */
  const limit = Math.min(rows.length, SESSION_WATERMARK_AUTO_MAX);
  for (let index = 0; index < limit; index += 1) {
    /** 当前遍历的会话 id */
    const id = rows[index]!.id;
    if (id === currentId || attentionIds.has(id)) {
      required = index + 1;
    }
  }
  return required;
}

/**
 * 计算项目在当前关注状态下的自动基线，并保证默认至少显示 5 条。
 * @param rows 过滤后的会话序列
 * @param currentId 当前会话 id
 * @param attentionIds 需要自动露出的会话 id
 * @returns 自动基线水位线
 */
export function baselineSessionWatermark(
  rows: readonly Pick<ThreadInfo, 'id'>[],
  currentId: string | null,
  attentionIds: ReadonlySet<string>,
): number {
  return Math.max(
    SESSION_WATERMARK_BASE,
    requiredSessionWatermark(rows, currentId, attentionIds),
  );
}

/**
 * 按水位线截取会话行。
 * @param rows 完整可见序列
 * @param watermark 当前水位线；Infinity 表示全部显示
 * @returns 可见行与隐藏数
 */
export function sliceSessionRowsByWatermark<T>(
  rows: readonly T[],
  watermark: number,
): SessionWatermarkSlice<T> {
  if (!Number.isFinite(watermark)) {
    return { rows, hiddenCount: 0 };
  }
  /** 归一后的可见行数 */
  const count = Math.max(0, Math.min(rows.length, Math.floor(watermark)));
  const visible = count === rows.length ? rows : rows.slice(0, count);
  return { rows: visible, hiddenCount: rows.length - visible.length };
}

/**
 * 计算点击一次“展开其余”后的水位线。
 * @param watermark 当前水位线
 * @param hiddenCount 当前仍隐藏的数量
 * @returns 下一水位线；剩余不超过一批时返回 Infinity
 */
export function nextSessionWatermark(watermark: number, hiddenCount: number): number {
  return hiddenCount <= SESSION_WATERMARK_BASE
    ? Number.POSITIVE_INFINITY
    : watermark + SESSION_WATERMARK_BASE;
}
