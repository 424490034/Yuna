/**
 * archive 会话检索核心
 *
 * 口径：
 * - 先增量同步索引，再按标题与转录命中合并结果，按最近活动倒序；
 * - 每条命中带标题与最新若干条消息片段（snippet），并附可读文本渲染；
 * - 工作区可限定范围，旧会话经索引迁移后同样可检索。
 */

import * as path from 'node:path';

import { wordQuery, type SessionWordQuery } from './sessionSearchQueryCore';
import {
  defaultTranscriptIndexDbPath,
  inspectTranscriptIndex,
  listIndexedSessions,
  queryTranscriptMessages,
  queryTranscriptSessionIds,
  syncTranscriptIndex,
} from './sessionTranscriptIndexCore';
import type { IndexedTranscriptFile } from './sessionTranscriptIndexTypes';

/** 命中来源 */
export type ArchiveMatchSource = 'title' | 'user' | 'assistant';

/** 会话内的一条命中文本 */
export interface ArchiveSearchMatch {
  /** 来源：标题 / 用户消息 / 助手消息 */
  source: ArchiveMatchSource;
  /** 标题全文；消息为命中附近片段 */
  text: string;
  /** 消息时间（毫秒）；标题为 null */
  at: number | null;
}

/** 命中的会话 */
export interface ArchiveSearchHit {
  /** 线程 id */
  threadId: string;
  /** 会话文件路径 */
  file: string;
  /** 工作区键 */
  workspaceKey: string;
  /** 会话标题 */
  title: string;
  /** 创建时间 */
  createdAt: number;
  /** 最近修改时间 */
  updatedAt: number;
  /** 消息记录数 */
  messages: number;
  /** 命中的标题与消息 */
  matches: ArchiveSearchMatch[];
}

/** 检索结果 */
export interface ArchiveSearchResult {
  /** 命中会话 */
  records: ArchiveSearchHit[];
  /** 可读文本渲染 */
  text: string;
  /** 索引是否已追平磁盘（busy/unavailable 时为 false） */
  caughtUp: boolean;
  /** 是否因 FTS5 不可用而降级为 LIKE 检索 */
  degraded?: boolean;
}

/** 检索入参 */
export interface ArchiveSearchInput {
  /** 检索词 */
  query: string;
  /** 会话存储根 */
  sessionsRoot: string;
  /** 索引库路径；缺省按会话根推导 */
  dbPath?: string;
  /** 限定工作区键 */
  workspaceKey?: string;
  /** 返回会话数上限，默认 20 */
  limit?: number;
  /** 每会话最多消息命中数，默认 5 */
  perSessionMessages?: number;
}

/** 默认返回会话数 */
const DEFAULT_LIMIT = 20;

/** 默认每会话消息命中数 */
const DEFAULT_PER_SESSION_MESSAGES = 5;

/** 片段命中前后保留字符数 */
const SNIPPET_CONTEXT = 100;

/** 文本渲染中每会话展示的消息命中数 */
const RENDERED_MATCH_LINES = 3;

/** 判定是否为低位代理字符 */
function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** 按命中位置截取片段（surrogate 边界不截断） */
function buildSnippet(text: string, words: SessionWordQuery): string {
  const hit = words.locate(text) ?? { start: 0, end: 0 };
  let start = Math.max(0, hit.start - SNIPPET_CONTEXT);
  let end = Math.min(text.length, hit.end + SNIPPET_CONTEXT);
  if (start > 0 && isLowSurrogate(text.charCodeAt(start))) {
    start -= 1;
  }
  if (end < text.length && isLowSurrogate(text.charCodeAt(end))) {
    end += 1;
  }
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

/** 组装单个会话的命中列表（标题优先，其后消息按时间倒序） */
function buildMatches(
  file: IndexedTranscriptFile,
  words: SessionWordQuery,
  messages: readonly { role: 'user' | 'assistant'; at: number; text: string }[],
): ArchiveSearchMatch[] {
  const matches: ArchiveSearchMatch[] = [];
  if (words.test(file.title)) {
    matches.push({ source: 'title', text: file.title, at: null });
  }
  for (const message of messages) {
    matches.push({ source: message.role, text: buildSnippet(message.text, words), at: message.at });
  }
  return matches;
}

/** 可读文本渲染入参 */
interface ArchiveRenderInput {
  /** 原始检索词 */
  query: string;
  /** 命中会话 */
  records: readonly ArchiveSearchHit[];
  /** 索引是否已追平磁盘 */
  caughtUp: boolean;
  /** 是否处于降级检索 */
  degraded: boolean;
}

/** 渲染为可读文本 */
function renderText(input: ArchiveRenderInput): string {
  const subject = `匹配「${input.query}」的会话`;
  const lines = input.records.length === 0 ? [`没有${subject}。`] : [`${subject}，按最近活动倒序：`];
  for (const hit of input.records) {
    const title = hit.title || '（无标题）';
    lines.push(`- ${hit.threadId} · ${title} · ${hit.workspaceKey} · ${hit.messages} 条消息`);
    const shown = hit.matches.filter((match) => match.source !== 'title');
    for (const match of shown.slice(0, RENDERED_MATCH_LINES)) {
      lines.push(`  ${match.source}: ${match.text}`);
    }
    if (shown.length > RENDERED_MATCH_LINES) {
      lines.push(`  … 另有 ${shown.length - RENDERED_MATCH_LINES} 条`);
    }
  }
  if (!input.caughtUp) {
    lines.push('索引仍在追赶：最近或尚未索引会话的消息可能缺失。');
  }
  if (input.degraded) {
    lines.push('索引检索已降级（FTS5 不可用）：结果基于文本匹配，可能不完整。');
  }
  return lines.join('\n');
}

/**
 * 检索 archive 会话（标题 + 转录）
 *
 * @param input 检索入参
 * @returns 命中会话与文本渲染
 */
export async function searchArchiveSessions(input: ArchiveSearchInput): Promise<ArchiveSearchResult> {
  const dbPath = path.resolve(input.dbPath ?? defaultTranscriptIndexDbPath(input.sessionsRoot));
  const limit = Math.max(0, input.limit ?? DEFAULT_LIMIT);
  const perSession = Math.max(0, input.perSessionMessages ?? DEFAULT_PER_SESSION_MESSAGES);
  const words = wordQuery(input.query);
  if (!words) {
    return {
      records: [],
      text: renderText({ query: input.query, records: [], caughtUp: true, degraded: false }),
      caughtUp: true,
    };
  }
  const sync = await syncTranscriptIndex({ sessionsRoot: input.sessionsRoot, dbPath });
  const caughtUp = sync.outcome === 'synced';
  const degraded = inspectTranscriptIndex(dbPath).mode !== 'fts';
  const scopedFiles = listIndexedSessions(dbPath).filter(
    (file) => input.workspaceKey === undefined || file.workspaceKey === input.workspaceKey,
  );
  const transcriptIds = new Set(queryTranscriptSessionIds(words.match, dbPath, input.workspaceKey));
  const candidates = scopedFiles
    .filter((file) => words.test(file.title) || transcriptIds.has(file.threadId))
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, limit);
  const hits = queryTranscriptMessages({
    match: words.match,
    sessionIds: candidates.map((file) => file.threadId),
    perSession,
    dbPath,
  });
  const messagesBySession = new Map<string, typeof hits>();
  for (const hit of hits) {
    const group = messagesBySession.get(hit.sessionId);
    if (group) {
      group.push(hit);
    } else {
      messagesBySession.set(hit.sessionId, [hit]);
    }
  }
  const records: ArchiveSearchHit[] = candidates.map((file) => ({
    threadId: file.threadId,
    file: file.path,
    workspaceKey: file.workspaceKey,
    title: file.title,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
    messages: file.messages,
    matches: buildMatches(file, words, messagesBySession.get(file.threadId) ?? []),
  }));
  return {
    records,
    text: renderText({ query: input.query, records, caughtUp, degraded }),
    caughtUp,
    ...(degraded ? { degraded } : {}),
  };
}
