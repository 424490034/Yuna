/**
 * 会话转录索引核心
 *
 * 口径：
 * - 尾随每个会话文件的字节偏移做增量索引，新文件优先、文件缩短或同尺寸重写则重建；
 * - 仅收录 user/assistant 文本，旧版会话经 header 版本迁移后同样收录；
 * - 同步经跨进程锁串行，锁被占用立即返回 busy，不等待、不阻塞会话主流程；
 * - 索引损坏时隔离备份并重建，按周期做完整性修复、清理与压缩。
 */

import * as path from 'node:path';

import { aiLogger } from '../../../logger';
import {
  closeTranscriptIndex,
  isTranscriptIndexCorruption,
  openTranscriptIndex,
  recoverTranscriptIndexStore,
} from './sessionTranscriptIndexDb';
import { tryAcquireTranscriptIndexLock } from './sessionTranscriptIndexLock';
import {
  runTranscriptIndexMaintenance,
  type TranscriptIndexMaintenanceResult,
} from './sessionTranscriptIndexMaintenance';
import {
  dropVanishedFiles,
  indexSessionFile,
  isIndexOffsetValid,
  listTopLevelSessionFiles,
} from './sessionTranscriptIndexParse';
import type {
  IndexedTranscriptFile,
  TranscriptMessageHit,
  TranscriptRepairOptions,
  TranscriptRepairResult,
  TranscriptSyncOptions,
  TranscriptSyncResult,
} from './sessionTranscriptIndexTypes';
import type { Fts5Probe } from './sessionTranscriptIndexFts';
import type { TranscriptIndexDiagnostics, TranscriptIndexHandle } from './sessionTranscriptIndexStore';

export type { TranscriptIndexDiagnostics } from './sessionTranscriptIndexStore';

/** 正在同步的库（同库并发调用直接返回 busy） */
const activeSyncs = new Map<string, Promise<TranscriptSyncResult>>();

/** 周期维护间隔（毫秒），到期后同步开始前执行修复/清理/压缩 */
const MAINTENANCE_INTERVAL_MS = 24 * 60 * 60_000;

/**
 * 推导默认索引库路径
 *
 * @param sessionsRoot 会话存储根
 * @returns `<会话根同级>/session-index/transcripts.db`
 */
export function defaultTranscriptIndexDbPath(sessionsRoot: string): string {
  return path.join(path.dirname(path.resolve(sessionsRoot)), 'session-index', 'transcripts.db');
}

/** 到期的轻量维护：完整性检查、偏移修复、孤立消息清理、FTS 重建与压缩 */
async function maintainIfDue(handle: TranscriptIndexHandle, sessionsRoot: string): Promise<void> {
  const repairedAt = handle.getMeta('repaired_at') ?? 0;
  if (Date.now() - repairedAt < MAINTENANCE_INTERVAL_MS) {
    return;
  }
  runTranscriptIndexMaintenance(handle, { compact: true });
  await resetBrokenOffsets(handle, sessionsRoot);
}

/** 用已打开的句柄执行一次同步 */
async function runSync(handle: TranscriptIndexHandle, sessionsRoot: string): Promise<TranscriptSyncResult> {
  await maintainIfDue(handle, sessionsRoot);
  const indexedByPath = new Map(handle.listFiles().map((row) => [row.path, row]));
  const scanned = await listTopLevelSessionFiles(sessionsRoot);
  let files = 0;
  let messages = 0;
  for (const item of scanned) {
    const existing = indexedByPath.get(item.file);
    indexedByPath.delete(item.file);
    // 偏移与修改时间都未变才跳过；同尺寸重写靠修改时间触发重建
    if (existing && existing.indexed === item.sizeBytes && existing.updatedAt === item.updatedAt) {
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

/** 回收损坏索引并重建；返回隔离备份路径 */
function recoverBrokenStore(dbPath: string): string | undefined {
  const backupPath = recoverTranscriptIndexStore(dbPath);
  return backupPath;
}

/** 获取跨进程同步锁；被占用返回 undefined */
function acquireSyncLock(dbPath: string): ReturnType<typeof tryAcquireTranscriptIndexLock> {
  return tryAcquireTranscriptIndexLock(dbPath, 'sync');
}

/**
 * 持锁执行同步；遇到损坏时隔离索引并重试一次
 *
 * @param dbPath 索引库路径
 * @param sessionsRoot 会话存储根
 * @param probe 可选 FTS5 能力探测器
 * @returns 同步结果
 */
async function runExclusiveSync(
  dbPath: string,
  sessionsRoot: string,
  probe?: Fts5Probe,
): Promise<TranscriptSyncResult> {
  const lock = acquireSyncLock(dbPath);
  if (!lock) {
    return { outcome: 'busy', files: 0, messages: 0 };
  }
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const handle = openTranscriptIndex(dbPath, probe);
      if (!handle) {
        return { outcome: 'unavailable', files: 0, messages: 0 };
      }
      try {
        return await runSync(handle, sessionsRoot);
      } catch (error) {
        if (!isTranscriptIndexCorruption(error)) {
          throw error;
        }
        // 损坏：关闭连接、隔离备份、重建后重试一次
        closeTranscriptIndex(dbPath);
        if (!recoverBrokenStore(dbPath)) {
          return { outcome: 'unavailable', files: 0, messages: 0 };
        }
      }
    }
    return { outcome: 'unavailable', files: 0, messages: 0 };
  } catch (error) {
    // info 同步异常时保留既有索引，检索侧按未追平处理
    aiLogger.warn(`[session-index] 同步异常: ${String(error)}`);
    return { outcome: 'unavailable', files: 0, messages: 0 };
  } finally {
    lock.release();
  }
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
  const task = runExclusiveSync(dbPath, options.sessionsRoot, options.ftsProbe);
  activeSyncs.set(dbPath, task);
  try {
    return await task;
  } finally {
    activeSyncs.delete(dbPath);
  }
}

/** 重置偏移非法的会话行，交由随后的同步按完整文件重建 */
async function resetBrokenOffsets(handle: TranscriptIndexHandle, sessionsRoot: string): Promise<number> {
  const scanned = await listTopLevelSessionFiles(sessionsRoot);
  if (scanned.length === 0) {
    return 0;
  }
  const sizes = new Map(scanned.map((item) => [item.file, item.sizeBytes]));
  let resetFiles = 0;
  for (const row of handle.listFiles()) {
    const sizeBytes = sizes.get(row.path);
    if (sizeBytes === undefined) {
      continue;
    }
    let valid: boolean;
    try {
      valid = await isIndexOffsetValid({ file: row.path, indexed: row.indexed, sizeBytes });
    } catch {
      // 文件在扫描后消失：交给同步的删除清理
      continue;
    }
    if (valid) {
      continue;
    }
    handle.transaction(() => {
      handle.clearMessages(row.id);
      handle.deleteFile(row.id);
    });
    resetFiles += 1;
  }
  return resetFiles;
}

/**
 * 显式修复索引：完整性检查、损坏重建、偏移修复、孤立消息清理、FTS 校验与压缩，然后同步
 *
 * @param options 修复入参
 * @returns 修复结论
 */
export async function repairTranscriptIndex(options: TranscriptRepairOptions): Promise<TranscriptRepairResult> {
  const dbPath = path.resolve(options.dbPath ?? defaultTranscriptIndexDbPath(options.sessionsRoot));
  if (activeSyncs.has(dbPath)) {
    return {
      outcome: 'busy',
      files: 0,
      messages: 0,
      resetFiles: 0,
      orphanMessages: 0,
      ftsRebuilt: false,
      compacted: false,
    };
  }
  const lock = acquireSyncLock(dbPath);
  if (!lock) {
    return {
      outcome: 'busy',
      files: 0,
      messages: 0,
      resetFiles: 0,
      orphanMessages: 0,
      ftsRebuilt: false,
      compacted: false,
    };
  }
  try {
    let handle = openTranscriptIndex(dbPath, options.ftsProbe);
    if (!handle) {
      return {
        outcome: 'unavailable',
        files: 0,
        messages: 0,
        resetFiles: 0,
        orphanMessages: 0,
        ftsRebuilt: false,
        compacted: false,
      };
    }
    let quarantined: string | undefined;
    let maintenance: TranscriptIndexMaintenanceResult;
    try {
      maintenance = runTranscriptIndexMaintenance(handle, {
        compact: options.compact !== false,
        rebuildFts: true,
      });
    } catch (error) {
      if (!isTranscriptIndexCorruption(error)) {
        throw error;
      }
      // 完整性检查发现损坏：隔离后重开再维护一次
      closeTranscriptIndex(dbPath);
      quarantined = recoverBrokenStore(dbPath);
      handle = quarantined ? openTranscriptIndex(dbPath, options.ftsProbe) : undefined;
      if (!handle) {
        return {
          outcome: 'unavailable',
          files: 0,
          messages: 0,
          resetFiles: 0,
          orphanMessages: 0,
          ftsRebuilt: false,
          compacted: false,
        };
      }
      maintenance = runTranscriptIndexMaintenance(handle, {
        compact: options.compact !== false,
        rebuildFts: true,
      });
    }
    const resetFiles = await resetBrokenOffsets(handle, options.sessionsRoot);
    const sync = await runSync(handle, options.sessionsRoot);
    return {
      outcome: 'repaired',
      files: sync.files,
      messages: sync.messages,
      resetFiles,
      orphanMessages: maintenance.orphanMessages,
      ftsRebuilt: maintenance.ftsRebuilt,
      compacted: maintenance.compacted,
      ...(quarantined ? { quarantined } : {}),
    };
  } catch (error) {
    aiLogger.warn(`[session-index] 修复异常: ${String(error)}`);
    return {
      outcome: 'unavailable',
      files: 0,
      messages: 0,
      resetFiles: 0,
      orphanMessages: 0,
      ftsRebuilt: false,
      compacted: false,
    };
  } finally {
    lock.release();
  }
}

/** 列出索引中的全部会话行 */
export function listIndexedSessions(dbPath: string): IndexedTranscriptFile[] {
  const handle = openTranscriptIndex(dbPath);
  return handle ? handle.listFiles() : [];
}

/**
 * 按作用域列出索引会话行（工作区索引 + 最近活动倒序）。
 * @param dbPath 索引库路径
 * @param options 工作区过滤与条数上限
 * @returns 会话行
 */
export function listIndexedSessionsScoped(
  dbPath: string,
  options: { workspaceKey?: string; limit?: number } = {},
): IndexedTranscriptFile[] {
  const handle = openTranscriptIndex(dbPath);
  return handle ? handle.listFilesScoped(options) : [];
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

/**
 * 读取索引检索能力诊断
 *
 * @param dbPath 索引库路径
 * @returns 当前检索模式与降级原因；库不可用时按 LIKE 降级处理
 */
export function inspectTranscriptIndex(dbPath: string): TranscriptIndexDiagnostics {
  const handle = openTranscriptIndex(dbPath);
  if (!handle) {
    return { mode: 'like', ftsAvailable: false, degradedReason: '索引库不可用' };
  }
  return handle.diagnostics();
}
