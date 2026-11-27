/**
 * archive 转录文件定位
 *
 * 口径：
 * - 按 id 或文件路径定位会话，读取文件头并校验；
 * - 路径必须位于会话根内，避免任意文件读取；
 * - 缺失、损坏与多义 id 均显式报错。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import { parseHeaderLineSafe, type ParsedSessionHeader } from './sessionJsonlCore';
import { SessionPackError } from './sessionPackTypes';
import { sessionFilePath } from './sessionStoreCore';
import { scanSessionStore } from './sessionStoreScanner';

/** 头部探测字节数（会话头定宽 title 槽，4KB 足够） */
const HEADER_PROBE_BYTES = 4096;

/** 换行字节 */
const NEWLINE = 0x0a;

/** 定位后的会话文件 */
export interface ResolvedArchiveTranscriptFile {
  /** 文件绝对路径 */
  file: string;
  /** 文件头 */
  header: ParsedSessionHeader;
  /** 文件头结束偏移（正文起点） */
  headerEnd: number;
  /** 文件总字节数 */
  sizeBytes: number;
}

/** 判断目标路径是否位于根内 */
function isInsideRoot(root: string, target: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** 判断文件是否存在且为普通文件 */
async function isSessionFile(target: string): Promise<boolean> {
  try {
    return (await fs.stat(target)).isFile();
  } catch {
    return false;
  }
}

/** 读取并校验会话头 */
async function openTranscriptFile(file: string): Promise<ResolvedArchiveTranscriptFile> {
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(file);
  } catch {
    throw new SessionPackError('ARCHIVE_TRANSCRIPT_MISSING', `会话文件不存在：${file}`);
  }
  if (!stat.isFile()) {
    throw new SessionPackError('ARCHIVE_TRANSCRIPT_MISSING', `会话路径不是文件：${file}`);
  }
  const sizeBytes = stat.size;
  if (sizeBytes <= 0) {
    throw new SessionPackError('ARCHIVE_TRANSCRIPT_INVALID', `会话文件为空：${file}`);
  }
  const handle = await fs.open(file, 'r');
  try {
    const probe = Buffer.alloc(Math.min(HEADER_PROBE_BYTES, sizeBytes));
    const { bytesRead } = await handle.read(probe, 0, probe.length, 0);
    const bytes = probe.subarray(0, bytesRead);
    const newline = bytes.indexOf(NEWLINE);
    if (newline < 0) {
      throw new SessionPackError('ARCHIVE_TRANSCRIPT_INVALID', `会话文件缺少有效头：${file}`);
    }
    const header = parseHeaderLineSafe(bytes.subarray(0, newline).toString('utf-8'));
    if (header.damaged || !header.threadId) {
      throw new SessionPackError('ARCHIVE_TRANSCRIPT_INVALID', `会话文件头损坏：${file}`);
    }
    return { file: path.resolve(file), header, headerEnd: newline + 1, sizeBytes };
  } finally {
    await handle.close();
  }
}

/**
 * 定位会话文件
 *
 * @param input id 或路径、存储根与可选工作区键
 * @returns 已校验的会话文件
 */
export async function resolveArchiveTranscriptFile(input: {
  id: string;
  sessionsRoot: string;
  workspaceKey?: string;
}): Promise<ResolvedArchiveTranscriptFile> {
  const id = input.id.trim();
  if (!id) {
    throw new SessionPackError('ARCHIVE_TRANSCRIPT_MISSING', '转录查看缺少会话 id');
  }
  const looksLikePath = id.includes('/') || id.includes('\\') || id.toLowerCase().endsWith('.jsonl');
  if (looksLikePath) {
    const candidate = path.isAbsolute(id) ? id : path.resolve(input.sessionsRoot, id);
    if (!isInsideRoot(input.sessionsRoot, candidate)) {
      throw new SessionPackError('ARCHIVE_TRANSCRIPT_MISSING', `会话文件不在会话根内：${candidate}`);
    }
    return openTranscriptFile(candidate);
  }
  if (input.workspaceKey) {
    const candidate = sessionFilePath({
      root: input.sessionsRoot,
      workspaceKey: input.workspaceKey,
      threadId: id,
    });
    if (await isSessionFile(candidate)) {
      return openTranscriptFile(candidate);
    }
  }
  const scanned = await scanSessionStore(input.sessionsRoot);
  const exact = scanned.filter(
    (item) => item.threadId === id || path.basename(item.file, '.jsonl') === id,
  );
  const matches = exact.length > 0 ? exact : scanned.filter((item) => item.threadId.startsWith(id));
  if (matches.length === 1) {
    return openTranscriptFile(matches[0].file);
  }
  if (matches.length > 1) {
    throw new SessionPackError(
      'ARCHIVE_TRANSCRIPT_AMBIGUOUS',
      `多个会话匹配 ${id}：${matches.map((item) => item.threadId).join(', ')}`,
    );
  }
  throw new SessionPackError('ARCHIVE_TRANSCRIPT_MISSING', `未找到会话：${id}`);
}
