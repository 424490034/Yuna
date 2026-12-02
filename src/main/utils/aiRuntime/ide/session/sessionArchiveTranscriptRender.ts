/**
 * archive 转录预算渲染
 *
 * 口径：
 * - detail 决定每类记录保留多少；auto 按预算从全文逐级降到单行摘要；
 * - 预算不足时由裁剪层从中间丢弃，保留最近轮次与首尾结构；
 * - 输出始终带标题与详情行，最终字符数不超过预算。
 */

import { buildTranscriptBlocks } from './sessionArchiveTranscriptBlocks';
import { dropToFit, clampToBudget } from './sessionArchiveTranscriptDrop';
import {
  TRANSCRIPT_KINDS,
  type ArchiveTranscriptDetails,
  type TranscriptDetailRequest,
  type TranscriptTurn,
} from './sessionArchiveTranscriptTypes';

/** auto 从详到简的阶梯 */
const AUTO_LADDER: readonly ArchiveTranscriptDetails[] = [
  { user: 'full', assistant: 'full', thinking: 'full', call: 'full', result: 'full' },
  { user: 'normal', assistant: 'normal', thinking: 'normal', call: 'normal', result: 'brief' },
  { user: 'normal', assistant: 'normal', thinking: 'brief', call: 'normal', result: 'omit' },
  { user: 'normal', assistant: 'brief', thinking: 'brief', call: 'brief', result: 'omit' },
  { user: 'brief', assistant: 'brief', thinking: 'omit', call: 'brief', result: 'omit' },
];

/** 渲染入参 */
export interface RenderArchiveTranscriptInput {
  /** 已选中的轮次 */
  turns: readonly TranscriptTurn[];
  /** 会话标题 */
  title: string;
  /** 展示级别 */
  detail: TranscriptDetailRequest;
  /** 字符预算 */
  budget: number;
  /** 是否截断（未读到文件头） */
  truncated: boolean;
}

/** 渲染结果 */
export interface RenderArchiveTranscriptResult {
  /** 渲染文本 */
  text: string;
  /** 实际展示级别 */
  detail: ArchiveTranscriptDetails;
  /** 中段省略记录数 */
  omitted: number;
  /** 渲染记录数 */
  records: number;
  /** 视图轮次数 */
  turns: number;
}

/** 请求级别合并到阶梯（未指定类由 auto 决定） */
function ladderOf(request: TranscriptDetailRequest): ArchiveTranscriptDetails[] {
  const pinned: Partial<ArchiveTranscriptDetails> = {};
  if (typeof request === 'string') {
    if (request !== 'auto') {
      for (const kind of TRANSCRIPT_KINDS) {
        pinned[kind] = request;
      }
    }
  } else {
    for (const kind of TRANSCRIPT_KINDS) {
      const level = request[kind];
      if (level !== undefined && level !== 'auto') {
        pinned[kind] = level;
      }
    }
  }
  const ladder: ArchiveTranscriptDetails[] = [];
  for (const rung of AUTO_LADDER) {
    const detail = { ...rung, ...pinned };
    const previous = ladder.at(-1);
    if (!previous || TRANSCRIPT_KINDS.some((kind) => previous[kind] !== detail[kind])) {
      ladder.push(detail);
    }
  }
  return ladder;
}

/** 标题行 */
function headingOf(title: string, turns: readonly TranscriptTurn[], truncated: boolean): string {
  const cleanTitle = title || '（无标题）';
  const numbers = turns.map((turn) => turn.number);
  let scope: string;
  if (numbers.every((number) => number < 0)) {
    scope = turns.length === 1 ? '最近 1 轮' : `最近 ${turns.length} 轮`;
  } else if (numbers.length === 1) {
    scope = `第 ${numbers[0]} 轮`;
  } else {
    scope = `第 ${numbers[0]}–${numbers[numbers.length - 1]} 轮`;
  }
  return `会话转录 · ${cleanTitle} · ${scope}${truncated ? '（文件末尾）' : ''}`;
}

/** 详情行 */
function captionOf(detail: ArchiveTranscriptDetails, omitted: number, budget: number): string {
  const levels = TRANSCRIPT_KINDS.map((kind) => `${kind} ${detail[kind]}`).join(', ');
  if (omitted === 0) {
    return `Detail: ${levels}`;
  }
  return `Detail: ${levels} · ${omitted} 条记录被省略以适配 ${budget} 字符`;
}

/** 统计记录数 */
function countRecords(turns: readonly TranscriptTurn[]): number {
  let records = 0;
  for (const turn of turns) {
    for (const item of turn.items) {
      records += item.kind === 'call' && item.result ? 2 : 1;
    }
  }
  return records;
}

/**
 * 渲染预算转录
 *
 * @param input 已选轮次、标题、级别与预算
 * @returns 文本与实际级别
 */
export function renderArchiveTranscript(input: RenderArchiveTranscriptInput): RenderArchiveTranscriptResult {
  const records = countRecords(input.turns);
  const ladder = ladderOf(input.detail);
  if (input.turns.length === 0) {
    const detail = ladder[0];
    const text = clampToBudget(`${input.title || '（无标题）'}：没有可显示的轮次。`, input.budget);
    return { text, detail, omitted: 0, records: 0, turns: 0 };
  }
  const heading = headingOf(input.title, input.turns, input.truncated);
  for (let index = 0; index < ladder.length; index += 1) {
    const detail = ladder[index];
    const captionReserve = captionOf(detail, records, input.budget);
    const room = input.budget - heading.length - captionReserve.length - 2;
    const blocks = buildTranscriptBlocks(input.turns, detail);
    const size = blocks.reduce((total, block) => total + block.text.length + 1, 0);
    if (index < ladder.length - 1 && size > room) {
      continue;
    }
    let roomForBlocks = room;
    let dropped = dropToFit(blocks, roomForBlocks, 48);
    let text = [heading, captionOf(detail, dropped.omitted, input.budget), ...dropped.lines].join('\n');
    // info 若有界裁剪后仍超预算，继续收缩块空间再丢中段，避免直接切尾丢失最近回复
    for (let guard = 0; text.length > input.budget && guard < 8; guard += 1) {
      roomForBlocks -= text.length - input.budget + 16;
      if (roomForBlocks < 32) {
        break;
      }
      dropped = dropToFit(blocks, roomForBlocks, 48);
      text = [heading, captionOf(detail, dropped.omitted, input.budget), ...dropped.lines].join('\n');
    }
    return {
      text: clampToBudget(text, input.budget),
      detail,
      omitted: dropped.omitted,
      records,
      turns: input.turns.length,
    };
  }
  const detail = ladder[ladder.length - 1];
  return {
    text: clampToBudget([heading, captionOf(detail, records, input.budget)].join('\n'), input.budget),
    detail,
    omitted: records,
    records,
    turns: input.turns.length,
  };
}
