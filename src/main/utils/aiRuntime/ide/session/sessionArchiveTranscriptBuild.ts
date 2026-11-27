/**
 * archive 转录轮次装配
 *
 * 口径：
 * - 用户消息开启一轮；正向扫描编号从 1 起，反向截断用负数倒数（-1 为最后一轮）；
 * - 工具调用与结果按 toolCallId 配对，结果缺失时保留独立结果行；
 * - turns 选择按编号闭区间，负数倒数。
 */

import { transcriptItemsOf } from './sessionArchiveTranscriptProject';
import type { SessionEntry } from './sessionEntriesCore';
import type {
  TranscriptItem,
  TranscriptTurn,
  TranscriptTurns,
} from './sessionArchiveTranscriptTypes';

/** 正向装配轮次（编号 1 起，首个用户消息之前为 0） */
function groupForward(items: readonly TranscriptItem[]): TranscriptTurn[] {
  const turns: TranscriptTurn[] = [];
  let current: TranscriptTurn = { number: 0, items: [] };
  let number = 0;
  for (const item of items) {
    if (item.kind === 'user') {
      if (current.items.length > 0) turns.push(current);
      number += 1;
      current = { number, items: [item] };
      continue;
    }
    current.items.push(item);
  }
  if (current.items.length > 0) turns.push(current);
  return turns;
}

/** 反向装配轮次（输入为最新在前；截断时轮次编号用负数倒数） */
function groupReverse(items: readonly TranscriptItem[], truncated: boolean): TranscriptTurn[] {
  const completed: TranscriptTurn[] = [];
  let body: TranscriptItem[] = [];
  for (const item of items) {
    if (item.kind === 'user') {
      completed.push({ number: 0, items: [item, ...body.reverse()] });
      body = [];
      continue;
    }
    body.push(item);
  }
  if (!truncated && body.length > 0) {
    completed.push({ number: 0, items: body.reverse() });
  }
  completed.reverse();
  if (truncated) {
    const count = completed.length;
    for (let index = 0; index < count; index += 1) {
      completed[index] = { ...completed[index], number: index - count };
    }
    return completed;
  }
  let number = 0;
  for (const turn of completed) {
    if (turn.items[0]?.kind === 'user') {
      number += 1;
      turn.number = number;
    }
  }
  return completed;
}

/** 配对轮内工具调用与结果 */
function pairResults(turns: readonly TranscriptTurn[]): void {
  for (const turn of turns) {
    const calls = new Map<string, TranscriptItem>();
    const kept: TranscriptItem[] = [];
    for (const item of turn.items) {
      if (item.kind === 'call' && item.toolCallId) {
        calls.set(item.toolCallId, item);
        kept.push(item);
        continue;
      }
      if (item.kind === 'result' && item.toolCallId) {
        const call = calls.get(item.toolCallId);
        if (call && !call.result) {
          call.result = { text: item.text, isError: item.isError === true, at: item.at };
          continue;
        }
      }
      kept.push(item);
    }
    turn.items = kept;
  }
}

/** 装配轮次（direction 为 forward 时输入按时间正序，reverse 时按时间倒序） */
export function buildTranscriptTurns(input: {
  entries: readonly SessionEntry[];
  direction: 'forward' | 'reverse';
  truncated: boolean;
}): TranscriptTurn[] {
  const items: TranscriptItem[] = [];
  for (const entry of input.entries) {
    const projected = transcriptItemsOf(entry);
    // info 反向扫描时条目内部也按时间倒序，先翻转为最新在前
    if (input.direction === 'reverse') {
      projected.reverse();
    }
    items.push(...projected);
  }
  const turns = input.direction === 'forward' ? groupForward(items) : groupReverse(items, input.truncated);
  pairResults(turns);
  return turns;
}

/** 按 turns 选择轮次（负数倒数，区间按编号闭区间） */
export function selectTranscriptTurns(
  turns: readonly TranscriptTurn[],
  selection: TranscriptTurns | undefined,
): TranscriptTurn[] {
  if (selection === undefined) {
    return [...turns];
  }
  const from = typeof selection === 'number' ? selection : selection[0];
  const to = typeof selection === 'number' ? selection : selection[1];
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  return turns.filter((turn) => turn.number >= low && turn.number <= high);
}
