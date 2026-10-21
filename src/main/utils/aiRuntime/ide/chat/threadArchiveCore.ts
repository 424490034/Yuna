/**
 * threadArchiveCore — 线程历史归档 IO 层
 *
 * 职责：把被降级线程的完整消息写入工作区归档文件（`.yuna/archives/<threadId>.json`），
 * 归档既是「降级后原文的可回读来源」，也是「存量治理改写前的备份」——
 * 任何降级都不丢数据，回退只需读回归档。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** 归档相对目录（工作区内） */
export const THREAD_ARCHIVE_REL_DIR = '.yuna/archives';

/** 归档写入结果 */
export interface ThreadArchiveWriteResult {
  /** 归档相对路径 */
  relPath: string;
  /** 归档字节数 */
  bytes: number;
}

/** 归档文件绝对路径 */
export function threadArchivePath(workspaceRoot: string, threadId: string): string {
  return join(workspaceRoot, ...THREAD_ARCHIVE_REL_DIR.split('/'), `${threadId}.json`);
}

/**
 * 写入线程消息归档（同步写，失败返回 null——降级随之放弃，不丢原文）
 */
export function writeThreadArchive(
  workspaceRoot: string,
  threadId: string,
  messages: readonly unknown[],
): ThreadArchiveWriteResult | null {
  const path = threadArchivePath(workspaceRoot, threadId);
  const payload = JSON.stringify({ threadId, archivedAt: Date.now(), messages }, null, 0);
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, payload, 'utf8');
  } catch {
    return null;
  }
  return { relPath: `${THREAD_ARCHIVE_REL_DIR}/${threadId}.json`, bytes: payload.length };
}

/**
 * 读取线程消息归档（不存在返回 null）
 */
export function readThreadArchive(
  workspaceRoot: string,
  threadId: string,
): { threadId: string; messages: unknown[] } | null {
  const path = threadArchivePath(workspaceRoot, threadId);
  if (!existsSync(path)) {
    return null;
  }
  try {
    const raw = readFileSync(path, 'utf8');
    const parsed = JSON.parse(raw) as { threadId?: string; messages?: unknown[] };
    return {
      threadId: parsed.threadId ?? threadId,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return null;
  }
}
