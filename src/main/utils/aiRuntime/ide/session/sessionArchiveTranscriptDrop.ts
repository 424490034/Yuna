/**
 * archive 转录预算裁剪
 *
 * 口径：
 * - 预算不足时从对话中部向两端丢弃，用户提示晚于代理工作丢弃；
 * - 每段连续丢弃折叠为一行标记，保留最近轮次与首尾结构；
 * - 最终文本硬约束到预算字符数，避免超限。
 */

import type { TranscriptBlock } from './sessionArchiveTranscriptTypes';

/** 用户提示保留偏置：同等距离时优先保留用户块 */
const PROMPT_KEEP_BIAS = 0.25;

/** 记录数后缀 */
function recordCount(count: number): string {
  return `${count} 条记录`;
}

/** 缺口标记文本 */
function gapMarker(records: number, first?: number, last?: number): string {
  const turns = first === undefined
    ? ''
    : first === last
      ? `，轮次 ${first}`
      : `，轮次 ${first}–${last}`;
  return `[… 省略 ${recordCount(records)}${turns}]`;
}

/**
 * 丢弃块直至适配房间，并折叠缺口标记
 *
 * @param blocks 块列表
 * @param room 可用字符数（不含标题与详情行）
 * @param markerChars 单个缺口标记的最大字符数
 * @returns 行列表与实际省略的记录数
 */
export function dropToFit(
  blocks: readonly TranscriptBlock[],
  room: number,
  markerChars: number,
): { lines: string[]; omitted: number } {
  const count = blocks.length;
  let size = 0;
  for (const block of blocks) {
    size += block.text.length + 1;
  }
  const dropped = new Uint8Array(count);
  let omitted = 0;
  if (size > room) {
    const middle = (count - 1) / 2;
    const distance = (index: number): number =>
      Math.abs(index - middle) / Math.max(1, count) + (blocks[index].prompt === undefined ? 0 : PROMPT_KEEP_BIAS);
    // info 固定保留首 2 与末 4 块，确保最近回复不被中段裁剪误删
    const pinned = new Set<number>();
    for (let index = 0; index < Math.min(2, count); index += 1) {
      pinned.add(index);
    }
    for (let index = Math.max(0, count - 4); index < count; index += 1) {
      pinned.add(index);
    }
    const order = Array.from(blocks.keys())
      .filter((index) => !pinned.has(index))
      .sort((left, right) => distance(left) - distance(right));
    let gaps = 0;
    for (const index of order) {
      if (size + gaps * markerChars <= room) break;
      dropped[index] = 1;
      size -= blocks[index].text.length + 1;
      omitted += blocks[index].records;
      gaps += 1 - Number(dropped[index - 1] === 1) - Number(dropped[index + 1] === 1);
    }
  }
  const lines: string[] = [];
  for (let index = 0; index < count;) {
    if (dropped[index] === 0) {
      lines.push(blocks[index].text);
      index += 1;
      continue;
    }
    let records = 0;
    let first: number | undefined;
    let last: number | undefined;
    while (index < count && dropped[index] === 1) {
      records += blocks[index].records;
      const prompt = blocks[index].prompt;
      if (prompt !== undefined) {
        first ??= prompt;
        last = prompt;
      }
      index += 1;
    }
    lines.push(gapMarker(records, first, last));
  }
  return { lines, omitted };
}

/** 将文本硬约束到预算内（极端小预算的兜底） */
export function clampToBudget(text: string, budget: number): string {
  if (!Number.isFinite(budget) || text.length <= budget) {
    return text;
  }
  if (budget <= 1) {
    return text.slice(0, Math.max(0, budget));
  }
  return `${text.slice(0, budget - 1)}…`;
}
