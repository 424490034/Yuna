// src/main/utils/nodeServer/server/channels/qq/onebot/onebotHistorySearch.ts
// info OneBot 历史检索：按天倒序读取归档，关键词不区分大小写返回命中摘要

import * as fs from 'node:fs/promises';
import path from 'node:path';

import { formatHistoryDay, historyDirOf } from './onebotHistoryStore';

// info 检索默认天数
export const ONEBOT_HISTORY_SEARCH_DAYS = 7;

// info 检索默认条数
export const ONEBOT_HISTORY_SEARCH_LIMIT = 20;

// info 命中片段最大字数
const SNIPPET_MAX_CHARS = 80;

// info 命中前保留的上下文字数
const SNIPPET_LEAD_CHARS = 20;

// info /找 命令前缀
export const HISTORY_FIND_COMMAND = '/找';

// info 检索未开启提示
export const HISTORY_SEARCH_DISABLED_TEXT = '历史检索未开启';

// info 无命中提示
export const HISTORY_SEARCH_EMPTY_TEXT = '没有找到相关记录。';

// info 检索参数
export interface HistorySearchParams {
  // info 渠道账号
  accountId: string;
  // info 会话过滤（缺省不限）
  chatId?: string;
  // info 搜索关键词
  keyword: string;
  // info 回溯天数（缺省 7）
  days?: number;
  // info 最大返回条数（缺省 20）
  limit?: number;
  // info 当前时间（缺省 Date.now）
  now?: number;
  // info 归档根目录（缺省取 userData，测试可注入）
  rootDir?: string;
}

// info 命中记录
export interface OneBotHistoryHit {
  // info 消息时间戳（毫秒）
  ts: number;
  // info 会话标识
  chatId: string;
  // info 发送者显示名
  senderName: string;
  // info 命中片段
  text: string;
}

// info 归档文件行结构（读取侧容错）
interface ArchiveLine {
  // info 时间戳
  ts?: unknown;
  // info 会话标识
  chatId?: unknown;
  // info 发送者显示名
  senderName?: unknown;
  // info 消息文本
  text?: unknown;
}

// info 构造命中片段：超过 80 字时围绕关键词截取
export function buildHistorySnippet(text: string, keyword: string): string {
  if (text.length <= SNIPPET_MAX_CHARS) {
    return text;
  }
  const index = text.toLowerCase().indexOf(keyword.toLowerCase());
  const start = Math.max(
    0,
    Math.min(
      index >= 0 ? index - SNIPPET_LEAD_CHARS : 0,
      text.length - SNIPPET_MAX_CHARS,
    ),
  );
  const body = text.slice(start, start + SNIPPET_MAX_CHARS);
  const prefix = start > 0 ? '…' : '';
  const suffix = start + SNIPPET_MAX_CHARS < text.length ? '…' : '';
  return `${prefix}${body}${suffix}`;
}

// info 解析 /找 命令关键词，非命令或无关键词返回 null
export function parseHistoryFindKeyword(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith(HISTORY_FIND_COMMAND)) {
    return null;
  }
  const keyword = trimmed.slice(HISTORY_FIND_COMMAND.length).trim();
  return keyword || null;
}

// info 命中时间格式化为本地 MM-DD HH:mm
function formatHitTime(ts: number): string {
  const date = new Date(ts);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

// info 构造 /找 回复文案
export function formatHistorySearchReply(params: {
  // info 检索开关
  enabled: boolean;
  // info 命中记录
  hits: OneBotHistoryHit[];
}): string {
  if (!params.enabled) {
    return HISTORY_SEARCH_DISABLED_TEXT;
  }
  if (params.hits.length === 0) {
    return HISTORY_SEARCH_EMPTY_TEXT;
  }
  const lines = [`找到 ${params.hits.length} 条相关记录：`];
  params.hits.forEach((hit, index) => {
    const sender = hit.senderName || '未知';
    lines.push(`${index + 1}. [${formatHitTime(hit.ts)}] ${sender}：${hit.text}`);
  });
  return lines.join('\n');
}

// info 读取目录内某天的归档文件名（基础文件在前，滚动文件序号降序）
async function listDayFiles(dir: string, day: string): Promise<string[]> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const files: Array<{ name: string; index: number }> = [];
  for (const name of names) {
    const match = name.match(/^(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.jsonl$/);
    if (!match || match[1] !== day) {
      continue;
    }
    files.push({ name, index: match[2] ? Number(match[2]) : 0 });
  }
  return files
    .sort((left, right) => right.index - left.index)
    .map((item) => path.join(dir, item.name));
}

// info 从单文件倒序扫描命中行
async function scanFile(
  file: string,
  params: { chatId?: string; keyword: string; limit: number },
): Promise<OneBotHistoryHit[]> {
  let content: string;
  try {
    content = await fs.readFile(file, 'utf-8');
  } catch {
    return [];
  }
  const lines = content.split('\n');
  const hits: OneBotHistoryHit[] = [];
  for (let index = lines.length - 1; index >= 0 && hits.length < params.limit; index -= 1) {
    const line = lines[index].trim();
    if (!line) {
      continue;
    }
    let parsed: ArchiveLine;
    try {
      parsed = JSON.parse(line) as ArchiveLine;
    } catch {
      continue;
    }
    if (typeof parsed.ts !== 'number' || typeof parsed.text !== 'string') {
      continue;
    }
    if (typeof parsed.chatId !== 'string' || typeof parsed.senderName !== 'string') {
      continue;
    }
    if (params.chatId && parsed.chatId !== params.chatId) {
      continue;
    }
    if (!parsed.text.toLowerCase().includes(params.keyword.toLowerCase())) {
      continue;
    }
    hits.push({
      ts: parsed.ts,
      chatId: parsed.chatId,
      senderName: parsed.senderName,
      text: buildHistorySnippet(parsed.text, params.keyword),
    });
  }
  return hits;
}

// info 检索历史：按天倒序读取，命中片段截断 80 字
export async function searchHistory(params: HistorySearchParams): Promise<OneBotHistoryHit[]> {
  const keyword = params.keyword.trim();
  const limit = Math.max(0, Math.floor(params.limit ?? ONEBOT_HISTORY_SEARCH_LIMIT));
  const days = Math.max(1, Math.floor(params.days ?? ONEBOT_HISTORY_SEARCH_DAYS));
  if (!keyword || limit === 0) {
    return [];
  }
  const dir = historyDirOf(params.accountId, params.rootDir);
  const now = params.now ?? Date.now();
  const hits: OneBotHistoryHit[] = [];
  for (let offset = 0; offset < days && hits.length < limit; offset += 1) {
    const dayDate = new Date(now);
    dayDate.setDate(dayDate.getDate() - offset);
    const day = formatHistoryDay(dayDate.getTime());
    const files = await listDayFiles(dir, day);
    for (const file of files) {
      if (hits.length >= limit) {
        break;
      }
      const remaining = limit - hits.length;
      const fileHits = await scanFile(file, {
        ...(params.chatId ? { chatId: params.chatId } : {}),
        keyword,
        limit: remaining,
      });
      hits.push(...fileHits);
    }
  }
  return hits.slice(0, limit);
}
