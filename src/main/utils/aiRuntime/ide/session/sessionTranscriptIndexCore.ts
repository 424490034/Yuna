/**
 * 会话转录索引核心
 *
 * 口径：
 * - 尾随每个会话文件的字节偏移做增量索引，新文件优先、文件缩短则重建；
 * - 仅收录 user/assistant 文本，旧版会话经 header 版本迁移后同样收录；
 * - 提供同步入口与会话/消息查询，供 archive 检索装配。
 */

import * as path from 'node:path';

import { aiLogger } from '../../../logger';
import { openTranscriptIndex } from './sessionTranscriptIndexDb';
import {
  dropVanishedFiles,
  indexSessionFile,
  listTopLevelSessionFiles,
} from './sessionTranscriptIndexParse';
import type {
  IndexedTranscriptFile,
  TranscriptMessageHit,
  TranscriptSyncOptions,
  TranscriptSyncResult,
} from './sessionTranscriptIndexTypes';

/** 正在同步的库（同库并发调用直接返回 busy） */
const activeSyncs = new Map<string, Promise<TranscriptSyncResult>>();

/**
 * 推导默认索引库路径
 *
 * @param sessionsRoot 会话存储根
 * @returns `<会话根同级>/session-index/transcripts.db`
 */
export function defaultTranscriptIndexDbPath(sessionsRoot: string): string {
  return path.join(path.dirname(path.resolve(sessionsRoot)), 'session-index', 'transcripts.db');
}

/** 执行一次同步 */
async function runSync(dbPath: string, sessionsRoot: string): Promise<TranscriptSyncResult> {
  const handle = openTranscriptIndex(dbPath);
  if (!handle) {
    return { outcome: 'unavailable', files: 0, messages: 0 };
  }
  const indexedByPath = new Map(handle.listFiles().map((row) => [row.path, row]));
  const scanned = await listTopLevelSessionFiles(sessionsRoot);
  let files = 0;
  let messages = 0;
  for (const item of scanned) {
    const existing = indexedByPath.get(item.file);
    indexedByPath.delete(item.file);
    if (existing && existing.indexed === item.sizeBytes) {
      continue;
    }
    try {
      const added = await indexSessionFile(handle, {
        file: item.file,
        sizeBytes: item.sizeBytes,
        updatedAt: item.updatedAt,
        ...(existing ? { existing } : {}),
      });
      if (added > 0) {
        files += 1;
        messages += added;
      }
    } catch (error) {
      // info 单文件失败不影响其余会话，下次同步重试
      aiLogger.warn(`[session-index] 索引会话失败: ${item.file} ${String(error)}`);
    }
  }
  // 空列表可能是根不可读而非历史被清空，避免误删
  if (scanned.length > 0) {
    dropVanishedFiles(handle, [...indexedByPath.values()]);
  }
  handle.setMeta('synced_at', Date.now());
  return { outcome: 'synced', files, messages };
}

/**
 * 将索引同步到会话文件最新状态（增量）
 *
 * @param options 同步入参
 * @returns 同步结果
 */
export async function syncTranscriptIndex(options: TranscriptSyncOptions): Promise<TranscriptSyncResult> {
  const dbPath = path.resolve(options.dbPath ?? defaultTranscriptIndexDbPath(options.sessionsRoot));
  if (activeSyncs.has(dbPath)) {
    return { outcome: 'busy', files: 0, messages: 0 };
  }
  const task = runSync(dbPath, options.sessionsRoot).catch((error) => {
    // info 同步异常时保留既有索引，检索侧按未追平处理
    aiLogger.warn(`[session-index] 同步异常: ${String(error)}`);
    return { outcome: 'unavailable', files: 0, messages: 0 } satisfies TranscriptSyncResult;
  });
  activeSyncs.set(dbPath, task);
  try {
    return await task;
  } finally {
    activeSyncs.delete(dbPath);
  }
}

/** 列出索引中的全部会话行 */
export function listIndexedSessions(dbPath: string): IndexedTranscriptFile[] {
  const handle = openTranscriptIndex(dbPath);
  return handle ? handle.listFiles() : [];
}

/** 匹配检索词的会话 id（可选工作区过滤） */
export function queryTranscriptSessionIds(match: string, dbPath: string, workspaceKey?: string): string[] {
  const handle = openTranscriptIndex(dbPath);
  return handle ? handle.matchSessionIds(match, workspaceKey) : [];
}

/** 每个会话取最新 perSession 条命中消息 */
export function queryTranscriptMessages(input: {
  /** FTS5 MATCH 表达式 */
  match: string;
  /** 目标会话 id */
  sessionIds: readonly string[];
  /** 每会话条数 */
  perSession: number;
  /** 索引库路径 */
  dbPath: string;
}): TranscriptMessageHit[] {
  const handle = openTranscriptIndex(input.dbPath);
  return handle ? handle.sessionMatches(input.match, input.sessionIds, input.perSession) : [];
}
