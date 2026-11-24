/**
 * 会话转录索引解析层
 *
 * 口径：
 * - 读取会话文件 header 与按字节偏移的完整行块；
 * - 仅收录 user/assistant 文本，旧版会话 entry 经版本迁移后收录；
 * - 顶层会话排除子会话 / 顾问转录。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { createSessionEntryLoader } from './sessionMigrationCore';
import { normalizeForIndex } from './sessionSearchQueryCore';
import { parseHeaderLineSafe, type ParsedSessionHeader } from './sessionJsonlCore';
import { scanSessionStore } from './sessionMaintenanceHost';
import { isAdvisorTranscript } from './subSessionTranscriptReadCore';
import type { TranscriptIndexHandle, TranscriptMessageRow } from './sessionTranscriptIndexStore';
import type { IndexedTranscriptFile } from './sessionTranscriptIndexTypes';

/** 每次读取的字节上限（控制大转录内存） */
const SYNC_CHUNK_BYTES = 16 * 1024 * 1024;

/** 换行字节 */
export const NEWLINE = 0x0a;

/** 子会话转录目录名（顶层会话索引需排除） */
const SUBAGENT_TRANSCRIPTS_DIR = 'subagent_transcripts';

/** 解析单行块得到的内容 */
interface ParsedChunk {
  /** 可检索消息 */
  rows: TranscriptMessageRow[];
  /** message/custom_message 记录数（含全部角色） */
  records: number;
  /** 标题变更（末尾生效） */
  title?: string;
}

/** 读取会话文件首行 header（不抛错） */
async function readFileHeader(file: string): Promise<ParsedSessionHeader | undefined> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(file, 'r');
    const buffer = Buffer.alloc(512);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const firstLine = buffer.subarray(0, bytesRead).toString('utf-8').split('\n')[0] ?? '';
    return parseHeaderLineSafe(firstLine);
  } catch {
    return undefined;
  } finally {
    await handle?.close();
  }
}

/**
 * 读取文件指定字节区间
 *
 * @param file 文件路径
 * @param start 起始偏移
 * @param end 结束偏移（不含）
 * @returns 实际读到的字节
 */
export async function readSlice(file: string, start: number, end: number): Promise<Buffer> {
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(end - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** 判断原始行是否为会话 header */
function isHeaderLine(raw: unknown): boolean {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }
  return typeof (raw as { threadId?: unknown }).threadId === 'string';
}

/** 安全解析 JSON（失败返回 undefined） */
function safeParse(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/** 解析一个完整行块（skipHeader 仅在文件首块为真） */
function parseChunk(
  bytes: Buffer,
  loadEntry: ReturnType<typeof createSessionEntryLoader>,
  skipHeader: boolean,
): ParsedChunk {
  const rows: TranscriptMessageRow[] = [];
  let records = 0;
  let title: string | undefined;
  let start = 0;
  let isFirst = skipHeader;
  while (start < bytes.length) {
    const newline = bytes.indexOf(NEWLINE, start);
    const lineEnd = newline < 0 ? bytes.length : newline;
    const line = bytes.toString('utf-8', start, lineEnd);
    start = lineEnd + 1;
    // 首块首行按 header 跳过；空行忽略
    if (isFirst) {
      isFirst = false;
      if (isHeaderLine(safeParse(line))) {
        continue;
      }
    }
    if (!line.trim()) {
      continue;
    }
    const raw = safeParse(line);
    if (raw === undefined) {
      continue;
    }
    const entry = loadEntry(raw);
    if (!entry) {
      continue;
    }
    if (entry.kind === 'message' || entry.kind === 'custom_message') {
      records += 1;
      const text = entry.content.trim();
      if ((entry.role === 'user' || entry.role === 'assistant') && text) {
        rows.push({ role: entry.role, at: entry.timestamp, text, searchText: normalizeForIndex(text) });
      }
    } else if (entry.kind === 'title_change') {
      title = entry.title;
    }
  }
  return { rows, records, ...(title !== undefined ? { title } : {}) };
}

/** 过滤顶层会话文件（排除子会话/顾问转录） */
export async function listTopLevelSessionFiles(
  sessionsRoot: string,
): Promise<Awaited<ReturnType<typeof scanSessionStore>>> {
  const scanned = await scanSessionStore(sessionsRoot);
  const root = path.resolve(sessionsRoot);
  const filtered = scanned.filter((item) => {
    const segments = path.relative(root, item.file).split(/[\\/]+/);
    if (segments.length !== 2) {
      return false;
    }
    if (segments[0] === SUBAGENT_TRANSCRIPTS_DIR) {
      return false;
    }
    return !isAdvisorTranscript(path.basename(item.file, '.jsonl'));
  });
  return filtered.sort((left, right) => left.file.localeCompare(right.file));
}

/**
 * 判断已索引偏移是否落在完整行边界
 *
 * @param input 文件、偏移与当前体积
 * @returns 偏移为 0、超出体积或前一字节非换行时返回 false
 */
export async function isIndexOffsetValid(input: {
  file: string;
  indexed: number;
  sizeBytes: number;
}): Promise<boolean> {
  if (input.indexed <= 0) {
    return true;
  }
  if (input.indexed > input.sizeBytes) {
    return false;
  }
  const boundary = await readSlice(input.file, input.indexed - 1, input.indexed);
  return boundary.length === 1 && boundary[0] === NEWLINE;
}

/**
 * 索引单个会话文件（增量或重建）
 *
 * @param handle 索引句柄
 * @param input 文件与既有索引信息
 * @returns 新增的可检索消息数
 */
export async function indexSessionFile(
  handle: TranscriptIndexHandle,
  input: { file: string; sizeBytes: number; updatedAt: number; existing?: IndexedTranscriptFile },
): Promise<number> {
  const existing = input.existing;
  const parsedHeader = await readFileHeader(input.file);
  const header = parsedHeader && !parsedHeader.damaged ? parsedHeader : undefined;
  const fallbackId = path.basename(input.file, '.jsonl');
  const fallbackWorkspace = path.basename(path.dirname(input.file));
  const threadId = header?.threadId || existing?.threadId || fallbackId;
  // 同尺寸但修改时间变化说明内容被整体重写（追加会改变尺寸），需重建
  const rewrittenSameSize =
    existing !== undefined && input.sizeBytes === existing.indexed && existing.updatedAt !== input.updatedAt;
  // info 线程 id 变化说明 header 被整体改写：归档索引按 (threadId, at) 归属，必须全量重建
  const threadChanged = existing !== undefined && existing.threadId !== threadId;
  let reset =
    existing === undefined || input.sizeBytes < existing.indexed || rewrittenSameSize || threadChanged;
  // 旧偏移前一字节非换行说明文件被整体重写，放弃增量改为重建
  if (!reset && existing) {
    const valid = await isIndexOffsetValid({
      file: input.file,
      indexed: existing.indexed,
      sizeBytes: input.sizeBytes,
    });
    reset = !valid;
  }
  let offset = reset || existing === undefined ? 0 : existing.indexed;
  let title = header?.title || existing?.title || '';
  let totalMessages = reset || existing === undefined ? 0 : existing.messages;
  const fileId = handle.upsertFile({
    path: input.file,
    threadId,
    workspaceKey: header?.workspaceKey || existing?.workspaceKey || fallbackWorkspace,
    title,
    createdAt: header?.createdAt ?? existing?.createdAt ?? 0,
    updatedAt: input.updatedAt,
    indexed: offset,
    messages: totalMessages,
    headerVersion: parsedHeader?.version ?? 0,
  });
  if (reset) {
    handle.transaction(() => handle.clearMessages(fileId));
  }
  const loadEntry = createSessionEntryLoader({ headerVersion: parsedHeader?.version ?? 0 });
  let added = 0;
  let titleChanged = false;
  let span = SYNC_CHUNK_BYTES;
  while (offset < input.sizeBytes) {
    const bytes = await readSlice(input.file, offset, Math.min(input.sizeBytes, offset + span));
    const lastNewline = bytes.lastIndexOf(NEWLINE);
    if (lastNewline < 0) {
      // 无完整行：读到文件尾即停在未终止行，否则扩大步长
      if (offset + bytes.length >= input.sizeBytes) {
        break;
      }
      span *= 2;
      continue;
    }
    const chunk = parseChunk(bytes.subarray(0, lastNewline + 1), loadEntry, offset === 0);
    const next = offset + lastNewline + 1;
    handle.transaction(() => {
      handle.insertMessages(fileId, threadId, chunk.rows);
      handle.advanceFile(fileId, next, chunk.records);
    });
    added += chunk.rows.length;
    totalMessages += chunk.records;
    if (chunk.title !== undefined && chunk.title !== title) {
      title = chunk.title;
      titleChanged = true;
    }
    offset = next;
    span = SYNC_CHUNK_BYTES;
  }
  if (titleChanged) {
    handle.updateTitle(fileId, title, input.updatedAt);
  }
  return added;
}

/** 删除已不在磁盘上的会话行 */
export function dropVanishedFiles(handle: TranscriptIndexHandle, files: readonly IndexedTranscriptFile[]): void {
  if (files.length === 0) {
    return;
  }
  handle.transaction(() => {
    for (const file of files) {
      handle.clearMessages(file.id);
      handle.deleteFile(file.id);
    }
  });
}
