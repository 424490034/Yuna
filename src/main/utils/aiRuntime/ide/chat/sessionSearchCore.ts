/**
 * sessionSearchCore — IDE 会话历史全文搜索纯核心（洋葱圈 Core 层）
 * 参考 Yuna sessionDb.searchSessionHistory 的 API 形态（query + limit → 命中列表）。
 * 本项目 ide chat 存储为 electron-store JSON（ide-async-chat），线程量级小，
 * 采用内存扫描实现（免 SQLite FTS 迁移；后端未来迁库时仅此文件需换实现）。
 */

import { flattenStructuredAssistantText } from './structuredAssistantCore';

/** 单条历史搜索命中 */
export type SessionSearchHit = {
  /** 线程 id */
  threadId: string;
  /** 线程标题 */
  threadTitle: string;
  /** 消息 id */
  messageId: string;
  /** 消息角色 */
  role: 'user' | 'assistant';
  /** 命中行上下文（单行，超长截断） */
  snippet: string;
  /** 消息时间戳 */
  at: number;
  /** 标题命中（线程标题包含关键词时置真；排序优先于仅正文命中，同组内仍按时间倒序） */
  titleHit: boolean;
};

/** 搜索输入快照（与存储层形状解耦的最小结构） */
export type SessionSearchThread = {
  id: string;
  title: string;
  updatedAt: number;
};

/** 搜索输入消息快照 */
export type SessionSearchMessage = {
  id: string;
  role: string;
  content: string;
};

/** 默认返回条数上限 */
const DEFAULT_SEARCH_LIMIT = 20;

/** snippet 单行最大长度 */
const SNIPPET_MAX_CHARS = 160;

/** 从消息内容提取命中行上下文（首个含关键词的行，前后截断） */
export function extractSearchSnippet(content: string, query: string): string | null {
  const lowerContent = content.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const idx = lowerContent.indexOf(lowerQuery);
  if (idx < 0) {
    return null;
  }
  const lineStart = content.lastIndexOf('\n', idx) + 1;
  let lineEnd = content.indexOf('\n', idx);
  if (lineEnd < 0) {
    lineEnd = content.length;
  }
  let snippet = content.slice(lineStart, lineEnd).trim();
  if (snippet.length > SNIPPET_MAX_CHARS) {
    const hitOffset = idx - lineStart;
    const from = Math.max(0, hitOffset - 60);
    snippet = `${from > 0 ? '…' : ''}${snippet.slice(from, from + SNIPPET_MAX_CHARS)}…`;
  }
  return snippet;
}

/**
 * 组装搜索数据源：每线程优先全量视图（entry 投影，含压缩前原文），缺失时回退折叠视图。
 * 两侧都无该线程视图时跳过，不产出空源。
 * @param threadIds 目标线程（按此顺序产出）
 * @param transcriptByThread threadId → 全量视图消息
 * @param foldedByThread threadId → 折叠视图消息（快照）
 */
export function resolveSearchSource(input: {
  threadIds: readonly string[];
  transcriptByThread?: Readonly<Record<string, SessionSearchMessage[]>>;
  foldedByThread?: Readonly<Record<string, SessionSearchMessage[]>>;
}): Record<string, SessionSearchMessage[]> {
  const source: Record<string, SessionSearchMessage[]> = {};
  for (const threadId of input.threadIds) {
    const full = input.transcriptByThread?.[threadId];
    if (full && full.length > 0) {
      source[threadId] = full;
      continue;
    }
    const folded = input.foldedByThread?.[threadId];
    if (folded && folded.length > 0) {
      source[threadId] = folded;
    }
  }
  return source;
}

/**
 * 会话历史全文搜索（大小写不敏感子串匹配；按消息时间倒序，最新优先）
 * @param threads 线程快照（标题与时间用于展示与排序）
 * @param messagesByThread threadId → 消息列表
 * @param query 搜索关键词（空串返回空）
 * @param limit 返回条数上限
 */
export function searchSessionHistory(
  threads: SessionSearchThread[],
  messagesByThread: Record<string, SessionSearchMessage[]>,
  query: string,
  limit = DEFAULT_SEARCH_LIMIT,
): SessionSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [];
  }
  const titleById = new Map(threads.map((t) => [t.id, t]));
  const hits: Array<SessionSearchHit & { sortAt: number }> = [];
  for (const [threadId, messages] of Object.entries(messagesByThread)) {
    const thread = titleById.get(threadId);
    if (!thread) {
      continue;
    }
    // info 标题命中（小写匹配，与正文检索同口径）
    const titleHit = thread.title.toLowerCase().includes(q);
    for (const m of messages) {
      if (m.role !== 'user' && m.role !== 'assistant') {
        continue;
      }
      // info 结构化 assistant 消息先展开为可读轨迹：防止命中 JSON 字段名、片段展示序列化原文
      const searchable =
        m.role === 'assistant'
          ? flattenStructuredAssistantText(m.content ?? '')
          : m.content ?? '';
      if (!searchable || !searchable.toLowerCase().includes(q)) {
        continue;
      }
      const snippet = extractSearchSnippet(searchable, q);
      if (snippet === null) {
        continue;
      }
      hits.push({
        threadId,
        threadTitle: thread.title,
        messageId: m.id,
        role: m.role,
        snippet,
        at: thread.updatedAt,
        sortAt: thread.updatedAt,
        titleHit,
      });
    }
  }
  // info 一级：标题命中优先；二级：更新时间倒序（同组内维持原时间序）
  return hits
    .sort((a, b) => Number(b.titleHit) - Number(a.titleHit) || b.sortAt - a.sortAt)
    .slice(0, limit);
}
