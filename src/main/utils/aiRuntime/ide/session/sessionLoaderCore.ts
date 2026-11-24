// info history:// 磁盘回退读取：流式分帧 + 坏行容忍 + header（title slot）剥离（P3.1）
import * as fs from 'node:fs';

import { deriveCurrentView } from './sessionContextCore';
import type { SessionEntry } from './sessionEntriesCore';
import { createSessionEntryLoader } from './sessionMigrationCore';
import { parseHeaderLineSafe } from './sessionJsonlCore';
import { warnDamagedSessionHeader } from './sessionPersistenceWarnCore';
import type { SessionStoreMessage } from './sessionStoreCore';

// info 流式读取会话文件 entries（fs.createReadStream 增量分帧；首行 header 消费版本号；坏行容忍）
export async function visitEntriesFromFileStream(
  file: string,
  visit: (entry: SessionEntry) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(file, { encoding: 'utf-8' });
    let buffer = '';
    let lineIndex = 0;
    // info 单条装载管线（缺省按旧版迁移口径；首行 header 解析后按实际版本重建）
    let loadEntry = createSessionEntryLoader({ headerVersion: 0 });
    // info 处理整行（首行 header 消费版本号；坏行静默容忍；载荷校验失败丢弃并告警）
    const handleLine = (line: string): void => {
      const current = lineIndex;
      lineIndex += 1;
      if (!line.trim()) {
        return;
      }
      if (current === 0) {
        // info 首行 header：安全解析并消费 schema 版本（损坏时按旧版 0 降级）
        const header = parseHeaderLineSafe(line);
        if (header.damaged) {
          warnDamagedSessionHeader({ file, reason: 'invalid-header' });
        }
        loadEntry = createSessionEntryLoader({ headerVersion: header.version });
        return;
      }
      try {
        const parsed: unknown = JSON.parse(line);
        const entry = loadEntry(parsed);
        if (entry) {
          visit(entry);
        }
      } catch {
        // info 坏行跳过不中断
      }
    };
    stream.on('data', (chunk: string | Buffer) => {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        handleLine(line);
        newlineIndex = buffer.indexOf('\n');
      }
    });
    stream.on('end', () => {
      // info 尾行无换行也处理（torn 行由 handleLine 容错）
      if (buffer.length > 0) {
        handleLine(buffer);
        buffer = '';
      }
      resolve();
    });
    stream.on('error', (err) => reject(err));
  });
}

// info 游标版本号（格式变化时拒绝旧游标）
const SESSION_MESSAGE_CURSOR_VERSION = 1;

// info 单页最大条数（异常大 limit 直接截断）
const MAX_SESSION_MESSAGE_PAGE = 500;

// info 游标载荷：会话内消息位置（id 为主，index 为压缩收缩后的兜底）
interface SessionMessageCursorPayload {
  // info 游标版本
  v: number;
  // info 上一页最后一条消息 id
  id: string;
  // info 下一页起始下标
  index: number;
}

// info 分页游标非法
export class SessionMessageCursorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SessionMessageCursorError';
  }
}

// info 消息分页入参
export interface SessionMessagePageOptions {
  // info 本页最大条数
  limit: number;
  // info 上一页返回的游标（缺省从最早一条开始）
  cursor?: string;
}

// info 消息分页结果
export interface SessionMessagePage {
  // info 本页消息（保持会话分支顺序）
  messages: SessionStoreMessage[];
  // info 下一页游标；没有更多时为 null
  nextCursor: string | null;
  // info 是否还有下一页
  hasMore: boolean;
}

// info 归一化分页条数
function resolvePageLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return 1;
  }
  return Math.min(MAX_SESSION_MESSAGE_PAGE, Math.max(1, Math.floor(limit)));
}

// info 校验游标载荷结构
function isValidCursorPayload(value: unknown): value is SessionMessageCursorPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as { v?: unknown; id?: unknown; index?: unknown };
  return (
    candidate.v === SESSION_MESSAGE_CURSOR_VERSION &&
    typeof candidate.id === 'string' &&
    typeof candidate.index === 'number' &&
    Number.isInteger(candidate.index) &&
    candidate.index >= 0
  );
}

// info 编码分页游标（base64url，避免调用方拼接内部位置）
export function encodeSessionMessageCursor(input: { id: string; index: number }): string {
  const payload: SessionMessageCursorPayload = {
    v: SESSION_MESSAGE_CURSOR_VERSION,
    id: input.id,
    index: input.index,
  };
  return Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
}

// info 解码分页游标（格式/版本非法时抛错，避免静默错页）
export function decodeSessionMessageCursor(raw: string): { id: string; index: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf-8'));
  } catch {
    throw new SessionMessageCursorError('会话消息游标格式非法');
  }
  if (!isValidCursorPayload(parsed)) {
    throw new SessionMessageCursorError('会话消息游标版本或字段非法');
  }
  return { id: parsed.id, index: parsed.index };
}

// info 定位本页起始下标：优先按消息 id 精确命中，压缩收缩后按记录下标兜底
function resolvePageStart(
  messages: readonly SessionStoreMessage[],
  cursor: { id: string; index: number },
): number {
  const matched = messages.findIndex((message) => message.id === cursor.id);
  if (matched >= 0) {
    return matched + 1;
  }
  return Math.min(cursor.index, messages.length);
}

// info 只读加载会话消息（派生当前视图；文件缺失/损坏返回空数组）
export async function loadSessionMessagesReadOnly(file: string): Promise<SessionStoreMessage[]> {
  const entries: SessionEntry[] = [];
  try {
    await visitEntriesFromFileStream(file, (entry) => entries.push(entry));
  } catch {
    // info 文件不可读：视为空会话
    return [];
  }
  return deriveCurrentView(entries).messages;
}

/**
 * 按游标分页加载会话消息
 *
 * 流式解析文件后只返回本页消息；游标记录上一页末尾消息 id 与下标，
 * 正常追加场景下继续取页不会重复或漏项。
 *
 * @param file 会话文件
 * @param options 本页条数与游标
 * @returns 本页消息与下一页游标；文件不可读返回空页
 */
export async function loadSessionMessagesPage(
  file: string,
  options: SessionMessagePageOptions,
): Promise<SessionMessagePage> {
  const limit = resolvePageLimit(options.limit);
  const cursor = options.cursor ? decodeSessionMessageCursor(options.cursor) : undefined;
  const entries: SessionEntry[] = [];
  try {
    await visitEntriesFromFileStream(file, (entry) => entries.push(entry));
  } catch {
    // info 文件不可读：视为空会话
    return { messages: [], nextCursor: null, hasMore: false };
  }
  const messages = deriveCurrentView(entries).messages;
  const start = cursor ? resolvePageStart(messages, cursor) : 0;
  const page = messages.slice(start, start + limit);
  const nextIndex = start + page.length;
  const hasMore = nextIndex < messages.length;
  const last = page[page.length - 1];
  const nextCursor =
    hasMore && last ? encodeSessionMessageCursor({ id: last.id, index: nextIndex }) : null;
  return { messages: page, nextCursor, hasMore };
}
