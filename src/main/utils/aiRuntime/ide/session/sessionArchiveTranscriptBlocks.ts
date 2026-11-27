/**
 * archive 转录块渲染
 *
 * 口径：
 * - 按 detail 把用户、助手、思考、调用与结果渲染成块；
 * - 文本类 brief/normal 从中间截断并压成单行，full 保留全文；
 * - 工具调用与结果共用一块，结果级别单独控制。
 */

import type {
  ArchiveTranscriptDetails,
  TranscriptBlock,
  TranscriptCallResult,
  TranscriptDetail,
  TranscriptItem,
  TranscriptTurn,
} from './sessionArchiveTranscriptTypes';

/** brief 保留字符数 */
const BRIEF_CHARS = 200;

/** normal 保留字符数 */
const NORMAL_CHARS = 1000;

/** 去除 ANSI 控制序列 */
function stripAnsi(text: string): string {
  let out = '';
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) !== 0x1b) {
      out += text[index];
      continue;
    }
    const end = text.indexOf('m', index + 1);
    if (end < 0) {
      break;
    }
    index = end;
  }
  return out;
}

/** 安全序列化 */
function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/** 从中间截断并压成单行 */
function cutMiddle(text: string, max: number): string {
  const flat = stripAnsi(text).replace(/\s+/g, ' ').trim();
  if (flat.length <= max) {
    return flat;
  }
  if (max <= 1) {
    return flat.slice(0, Math.max(0, max));
  }
  const head = Math.floor((max - 1) / 2);
  const tail = max - 1 - head;
  return `${flat.slice(0, head)}…${flat.slice(flat.length - tail)}`;
}

/** 续行缩进 */
function indent(text: string): string {
  return text.replace(/\n/g, '\n  ');
}

/** 字符数紧凑表示 */
function formatSize(value: number): string {
  if (value < 1000) {
    return String(value);
  }
  if (value < 1_000_000) {
    return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)}K`;
  }
  return `${(value / 1_000_000).toFixed(1)}M`;
}

/** 调用结果摘要 */
function outcomeOf(result: TranscriptCallResult | undefined): string {
  if (!result) {
    return '…';
  }
  return `${result.isError ? '✗' : '✓'}${formatSize(result.text.length)}`;
}

/** 调用主参数（常用键优先，其余给紧凑 JSON） */
function primaryArgOf(item: TranscriptItem): string {
  const args = item.args;
  if (typeof args === 'string') {
    return cutMiddle(args, 80);
  }
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    const record = args as Record<string, unknown>;
    for (const key of ['path', 'file_path', 'pattern', 'query', 'command', 'url', 'name', 'glob']) {
      const value = record[key];
      if (typeof value === 'string' && value) {
        return cutMiddle(value, 80);
      }
    }
    return cutMiddle(safeJson(args), 80);
  }
  return item.hasArgs ? '{}' : '';
}

/** 调用入参全文 */
function argsTextOf(item: TranscriptItem): string {
  if (!item.hasArgs) {
    return '{}';
  }
  return typeof item.args === 'string' ? item.args : safeJson(item.args);
}

/** 文本类记录正文 */
function textBody(item: TranscriptItem, level: TranscriptDetail): string {
  if (level === 'full') {
    return indent(item.text);
  }
  if (level === 'normal') {
    return indent(cutMiddle(item.text, NORMAL_CHARS));
  }
  return cutMiddle(item.text, BRIEF_CHARS);
}

/** 用户提示块（omit 时保留轮次头） */
function promptBlock(turn: TranscriptTurn, item: TranscriptItem, level: TranscriptDetail): TranscriptBlock {
  const head = `#${turn.number}`;
  if (level === 'omit') {
    return { text: head, records: 1, prompt: turn.number };
  }
  const body = level === 'full' ? `\n  ${indent(item.text)}` : ` ${textBody(item, level)}`;
  return { text: `${head} · user:${body}`, records: 1, prompt: turn.number };
}

/** 工具调用块 */
function callBlock(item: TranscriptItem, detail: ArchiveTranscriptDetails): TranscriptBlock | null {
  const result = item.result;
  if (detail.call === 'omit' && (!result || detail.result === 'omit')) {
    return null;
  }
  const tool = item.tool ?? 'tool';
  let text: string;
  if (detail.call === 'normal') {
    text = `call ${tool}: ${primaryArgOf(item)} · ${outcomeOf(result)}`;
  } else if (detail.call === 'full') {
    text = `call ${tool} ${outcomeOf(result)}: ${argsTextOf(item)}`;
  } else {
    text = `call ${tool} ${outcomeOf(result)}`;
  }
  if (result && detail.result !== 'omit') {
    const label = result.isError ? 'result ✗' : 'result ✓';
    if (detail.result === 'full') {
      text += `\n${label}:\n  ${indent(result.text)}`;
    } else if (detail.result === 'normal') {
      text += `\n${label}:\n  ${indent(cutMiddle(result.text, NORMAL_CHARS))}`;
    } else {
      text += `\n${label}: ${cutMiddle(result.text, BRIEF_CHARS)}`;
    }
  }
  return { text, records: 1 + (result ? 1 : 0) };
}

/** 独立结果块 */
function resultBlock(item: TranscriptItem, level: TranscriptDetail): TranscriptBlock | null {
  if (level === 'omit') {
    return null;
  }
  const label = item.isError ? 'result ✗' : 'result ✓';
  if (level === 'full') {
    return { text: `${label}:\n  ${indent(item.text)}`, records: 1 };
  }
  if (level === 'normal') {
    return { text: `${label}:\n  ${indent(cutMiddle(item.text, NORMAL_CHARS))}`, records: 1 };
  }
  return { text: `${label}: ${cutMiddle(item.text, BRIEF_CHARS)}`, records: 1 };
}

/** 单条记录块 */
export function transcriptBlockOf(
  turn: TranscriptTurn,
  item: TranscriptItem,
  detail: ArchiveTranscriptDetails,
): TranscriptBlock | null {
  if (item.kind === 'user') {
    return promptBlock(turn, item, detail.user);
  }
  if (item.kind === 'assistant' || item.kind === 'thinking') {
    const level = detail[item.kind];
    if (level === 'omit') {
      return null;
    }
    const body = level === 'full' ? `\n  ${textBody(item, level)}` : ` ${textBody(item, level)}`;
    return { text: `${item.kind}:${body}`, records: 1 };
  }
  if (item.kind === 'call') {
    return callBlock(item, detail);
  }
  if (item.kind === 'result') {
    return resultBlock(item, detail.result);
  }
  if (!item.text.trim()) {
    return null;
  }
  const label = item.note ? `[${item.note}] ` : '';
  return { text: `${label}${cutMiddle(item.text, BRIEF_CHARS)}`, records: 1 };
}

/** 生成块列表 */
export function buildTranscriptBlocks(
  turns: readonly TranscriptTurn[],
  detail: ArchiveTranscriptDetails,
): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = [];
  for (const turn of turns) {
    for (const item of turn.items) {
      const block = transcriptBlockOf(turn, item, detail);
      if (block) {
        blocks.push(block);
      }
    }
  }
  return blocks;
}
