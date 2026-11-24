// info history:// 磁盘回退读取：流式分帧 + 坏行容忍 + header（title slot）剥离（P3.1）
import * as fs from 'node:fs';

import { deriveCurrentView } from './sessionContextCore';
import type { SessionEntry } from './sessionEntriesCore';
import { createSessionEntryLoader } from './sessionMigrationCore';
import { parseHeaderLineSafe } from './sessionJsonlCore';
import { warnDamagedSessionHeader } from './sessionPersistenceWarnCore';
import { entryToStoreMessage, type SessionStoreMessage } from './sessionStoreCore';
import {
  resolveViewBreakIndexHint,
  VIEW_BREAKING_MARKERS,
  VIEW_BREAKING_SCAN_OVERLAP,
  type ViewBreakIndexHint,
} from './sessionViewBreakIndex';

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

// info 游标版本号：2 起携带源文件指纹（旧版本游标仍可解码）
const SESSION_MESSAGE_CURSOR_VERSION = 2;

// info 兼容的游标版本集合（1 为无指纹旧游标）
const SESSION_MESSAGE_CURSOR_SUPPORTED_VERSIONS: ReadonlySet<number> = new Set<number>([1, 2]);

// info 单页最大消息数（异常大 limit 直接截断）
const MAX_SESSION_MESSAGE_PAGE = 500;

// info 游标载荷（会话消息位置：id 为消息锚点、index 为压缩视图里的条目序）
interface SessionMessageCursorPayload {
  // info 游标版本
  v: number;
  // info 上一页最后一条消息 id
  id: string;
  // info 上一页结束下标
  index: number;
  // info 源文件指纹（仅文件分页写入；快照/旧游标缺省）
  fp?: string;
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
  const candidate = value as { v?: unknown; id?: unknown; index?: unknown; fp?: unknown };
  return (
    typeof candidate.v === 'number' &&
    SESSION_MESSAGE_CURSOR_SUPPORTED_VERSIONS.has(candidate.v) &&
    typeof candidate.id === 'string' &&
    typeof candidate.index === 'number' &&
    Number.isInteger(candidate.index) &&
    candidate.index >= 0 &&
    (candidate.fp === undefined || typeof candidate.fp === 'string')
  );
}

// info 编码分页游标（base64url，避免调用方拼接内部位置）
export function encodeSessionMessageCursor(input: {
  id: string;
  index: number;
  fingerprint?: string;
}): string {
  const payload: SessionMessageCursorPayload = {
    v: SESSION_MESSAGE_CURSOR_VERSION,
    id: input.id,
    index: input.index,
    ...(input.fingerprint ? { fp: input.fingerprint } : {}),
  };
  return Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
}

// info 解码分页游标（格式/版本非法时抛错，避免静默错页）
export function decodeSessionMessageCursor(raw: string): {
  id: string;
  index: number;
  fingerprint?: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf-8'));
  } catch {
    throw new SessionMessageCursorError('会话消息游标格式非法');
  }
  if (!isValidCursorPayload(parsed)) {
    throw new SessionMessageCursorError('会话消息游标版本或字段非法');
  }
  return {
    id: parsed.id,
    index: parsed.index,
    ...(parsed.fp ? { fingerprint: parsed.fp } : {}),
  };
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

// info 早停标记扫描调用计数（诊断/测试用：索引命中时不应自增）
let pageMarkerScanCount = 0;

// info 读取早停标记扫描调用计数
export function readSessionPageMarkerScanCount(): number {
  return pageMarkerScanCount;
}

// info 重置早停标记扫描调用计数（测试/诊断用）
export function resetSessionPageMarkerScanCount(): void {
  pageMarkerScanCount = 0;
}

// info 游标指纹失配回退计数（诊断/测试用：源压缩/截断后旧游标应回退全量扫描）
let pageStaleCursorCount = 0;

// info 读取游标指纹失配回退计数
export function readSessionPageStaleCursorCount(): number {
  return pageStaleCursorCount;
}

// info 重置游标指纹失配回退计数（测试/诊断用）
export function resetSessionPageStaleCursorCount(): void {
  pageStaleCursorCount = 0;
}

// info 可线性早停的条目 kind（其余 kind 一律降级整文件解析，防未来视图语义漂移）
const LINEAR_SAFE_ENTRY_KINDS: ReadonlySet<string> = new Set<string>([
  'message',
  'custom_message',
  'custom',
  'label',
  'title_change',
  'mode_change',
  'thinking_level_change',
  'model_change',
  'model_mention',
]);

// info 早停扫描结果
interface EarlyStopPageScan {
  // info 已物化消息（早停为页范围前缀；完整读取为全量视图）
  messages: SessionStoreMessage[];
  // info 是否已解析到文件末尾（未触发早停）
  complete: boolean;
}

/**
 * 流式早停收集本页消息。
 *
 * 边读边投影：线性追加且无压缩/分叉/重置/裁剪等视图破坏条目时，
 * 物化消息覆盖本页范围即停止 JSON 解析；索引提示可用时据其最大破坏偏移判定，无需扫描剩余字节；
 * 索引缺失时回退标记扫描；父链异常、尾段命中破坏标记或页尾之后仍有破坏条目返回 null，
 * 由调用方降级整文件解析。
 *
 * @param input 会话文件、本页条数、游标、索引提示
 * @returns 早停/完整扫描结果；需降级时返回 null
 */
function collectSessionPageEarlyStop(input: {
  // info 会话文件
  file: string;
  // info 本页条数（已归一化）
  limit: number;
  // info 分页游标
  cursor?: { id: string; index: number };
  // info 视图破坏索引提示（缺省时沿用标记扫描）
  hint: ViewBreakIndexHint | null;
  // info 游标指纹与当前源不一致时禁止早停（源已压缩/截断）
  cursorStale?: boolean;
}): Promise<EarlyStopPageScan | null> {
  const { file, limit, cursor, hint, cursorStale } = input;
  // info 旧游标已不可信：直接降级全量扫描并按 id 重新锚定
  if (cursorStale) {
    return Promise.resolve(null);
  }
  // info 下标游标至少为 1（0 无法用消息下标锚定），直接降级
  if (cursor && cursor.index <= 0) {
    return Promise.resolve(null);
  }
  return new Promise<EarlyStopPageScan | null>((resolve, reject) => {
    const stream = fs.createReadStream(file, { encoding: 'utf-8' });
    let buffer = '';
    let lineIndex = 0;
    let loadEntry = createSessionEntryLoader({ headerVersion: 0 });
    // info 本页范围内已物化消息
    const messages: SessionStoreMessage[] = [];
    // info 线性父链期望（上一条条目 id）
    let expectedParentId: string | null | undefined;
    // info 是否已见首条条目
    let seenEntry = false;
    // info 是否已停止 JSON 解析并转入标记扫描
    let scanning = false;
    // info 标记扫描跨 chunk 重叠缓存
    let scanTail = '';
    // info 已消耗的字节数（与索引行偏移同口径）
    let consumedBytes = 0;
    // info 是否已结算（防止 destroy 后回调重入）
    let settled = false;

    // info 安全结算
    const finish = (result: EarlyStopPageScan | null): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    // info 安全失败结算
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    // info 剩余字节标记扫描（命中视图破坏标记即降级）
    const scanChunk = (text: string): void => {
      pageMarkerScanCount += 1;
      const combined = scanTail + text;
      if (VIEW_BREAKING_MARKERS.some((marker) => combined.includes(marker))) {
        stream.destroy();
        finish(null);
        return;
      }
      scanTail = combined.slice(-VIEW_BREAKING_SCAN_OVERLAP);
    };

    // info 本页所需物化消息数（含探测下一条判定 hasMore）
    const pageEndEnough = (): boolean => {
      const start = cursor ? cursor.index : 0;
      return messages.length >= start + limit + 1;
    };

    // info 接收单条条目；返回 false 表示需降级整文件解析
    const acceptEntry = (entry: SessionEntry): boolean => {
      // info 空 id 无法参与分支链推断（会改变视图），降级整文件解析
      if (!entry.id) {
        return false;
      }
      // info 仅线性安全条目可早停
      if (!LINEAR_SAFE_ENTRY_KINDS.has(entry.kind)) {
        return false;
      }
      // info 父链必须顺序追加，分叉/回退会改变当前分支
      if (seenEntry && entry.parentId !== expectedParentId) {
        return false;
      }
      seenEntry = true;
      expectedParentId = entry.id;
      if (entry.kind === 'message' || entry.kind === 'custom_message') {
        messages.push(entryToStoreMessage(entry));
        // info 游标下标锚定校验：命中位置必须与游标签名一致
        if (cursor && messages.length === cursor.index && messages[cursor.index - 1]?.id !== cursor.id) {
          return false;
        }
      }
      return true;
    };

    // info 处理整行（首行 header 消费版本号；坏行静默容忍）
    const handleLine = (line: string, hasNewline: boolean): void => {
      // info 累计已消耗字节（换行符单独计 1 字节，与索引偏移算法一致）
      consumedBytes += Buffer.byteLength(line, 'utf-8') + (hasNewline ? 1 : 0);
      const current = lineIndex;
      lineIndex += 1;
      if (!line.trim()) return;
      if (current === 0) {
        const header = parseHeaderLineSafe(line);
        if (header.damaged) {
          warnDamagedSessionHeader({ file, reason: 'invalid-header' });
        }
        loadEntry = createSessionEntryLoader({ headerVersion: header.version });
        return;
      }
      let entry: SessionEntry | null = null;
      try {
        entry = loadEntry(JSON.parse(line));
      } catch {
        // info 坏行跳过不中断
        entry = null;
      }
      if (!entry) return;
      if (!acceptEntry(entry)) {
        stream.destroy();
        finish(null);
        return;
      }
      if (!scanning && pageEndEnough()) {
        // info 索引可用：据页尾之后是否仍有破坏条目决定早停或降级，无需扫描剩余字节
        if (hint) {
          if (hint.maxOffset >= consumedBytes) {
            stream.destroy();
            finish(null);
            return;
          }
          finish({ messages, complete: false });
          return;
        }
        scanning = true;
      }
    };

    stream.on('data', (chunk: string | Buffer) => {
      if (settled) return;
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
      if (scanning) {
        scanChunk(text);
        return;
      }
      buffer += text;
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        handleLine(line, true);
        if (settled) return;
        if (scanning) {
          // info 已满足本页范围：剩余缓冲转入标记扫描
          const rest = buffer;
          buffer = '';
          scanChunk(rest);
          return;
        }
        newlineIndex = buffer.indexOf('\n');
      }
    });

    stream.on('end', () => {
      if (settled) return;
      if (!scanning && buffer.length > 0) {
        const tail = buffer;
        buffer = '';
        handleLine(tail, false);
        if (settled) return;
      }
      finish({ messages, complete: !scanning });
    });

    stream.on('error', (error) => fail(error));
  });
}

// info 按起点切片生成分页结果（早停与降级路径共用）
function buildSessionMessagePage(
  messages: readonly SessionStoreMessage[],
  start: number,
  limit: number,
  fingerprint?: string,
): SessionMessagePage {
  const page = messages.slice(start, start + limit);
  const nextIndex = start + page.length;
  const hasMore = nextIndex < messages.length;
  const last = page[page.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeSessionMessageCursor({
          id: last.id,
          index: nextIndex,
          ...(fingerprint ? { fingerprint } : {}),
        })
      : null;
  return { messages: page, nextCursor, hasMore };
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
 * 线性追加且无视图破坏条目时早停：物化到本页范围即停止 JSON 解析；
 * 视图破坏位置索引命中时直接据页尾之后的破坏条目判定早停/降级，不再扫描剩余字节；
 * 索引缺失/损坏/过期时回退标记扫描；命中压缩/分叉/重置/裁剪或父链异常时降级整文件解析。
 * 游标记录上一页末尾消息 id、下标与源指纹，源文件被压缩/截断后旧游标自动降级全量扫描。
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
  // info 解析视图破坏索引提示（缺失/损坏/过期回退标记扫描）
  const hint = await resolveViewBreakIndexHint(file);
  // info 游标内嵌源指纹与当前索引指纹不一致：源已压缩/截断，禁用早停改走全量扫描
  const cursorStale =
    cursor?.fingerprint !== undefined && cursor.fingerprint !== hint?.fingerprint;
  if (cursorStale) {
    pageStaleCursorCount += 1;
  }
  let scan: EarlyStopPageScan | null = null;
  try {
    scan = await collectSessionPageEarlyStop({
      file,
      limit,
      hint,
      ...(cursor ? { cursor } : {}),
      ...(cursorStale ? { cursorStale } : {}),
    });
  } catch {
    // info 文件不可读：视为空会话
    return { messages: [], nextCursor: null, hasMore: false };
  }
  // info 早停依赖索引快照：读取期间文件被并发写入时丢弃早停结果，降级整文件解析
  if (scan && !scan.complete && hint) {
    const fresh = await fs.promises.stat(file).catch(() => null);
    if (!fresh || fresh.size !== hint.size || fresh.mtimeMs !== hint.updatedAt) {
      scan = null;
    }
  }
  if (scan) {
    // info 早停前缀按游标下标定位；完整读取按 id 优先/下标兜底定位
    const start = scan.complete
      ? cursor
        ? resolvePageStart(scan.messages, cursor)
        : 0
      : cursor
        ? cursor.index
        : 0;
    return buildSessionMessagePage(scan.messages, start, limit, hint?.fingerprint);
  }
  // info 降级：整文件流式解析后精确分页（压缩/分叉/重置/裁剪/异常父链）
  const entries: SessionEntry[] = [];
  try {
    await visitEntriesFromFileStream(file, (entry) => entries.push(entry));
  } catch {
    // info 文件不可读：视为空会话
    return { messages: [], nextCursor: null, hasMore: false };
  }
  const messages = deriveCurrentView(entries).messages;
  const start = cursor ? resolvePageStart(messages, cursor) : 0;
  return buildSessionMessagePage(messages, start, limit, hint?.fingerprint);
}
