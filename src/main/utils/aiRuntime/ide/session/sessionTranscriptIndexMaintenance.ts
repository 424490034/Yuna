/**
 * 会话转录索引维护
 *
 * 口径：同步前按周期做轻量修复——完整性检查、孤立消息清理、FTS 一致性校验与重建、库压缩；
 * 检查失败按损坏上抛，由同步层隔离重建，不静默带着损坏索引继续服务。
 */

import { aiLogger } from '../../../logger';
import { cleanupTranscriptIndexBackups } from './sessionTranscriptIndexDb';
import type { TranscriptIndexHandle } from './sessionTranscriptIndexStore';

/** 维护结论 */
export interface TranscriptIndexMaintenanceResult {
  /** 清理的孤立消息数 */
  orphanMessages: number;
  /** 是否重建了 FTS 索引 */
  ftsRebuilt: boolean;
  /** 是否完成压缩 */
  compacted: boolean;
}

/** 构造损坏错误（供上层按损坏隔离重建） */
function corruptionError(detail: string): Error {
  return Object.assign(new Error(`session index is corrupt: ${detail}`), { code: 'SQLITE_CORRUPT' });
}

/** 判断完整性检查失败是否仅指向 FTS5（可定点重建，无需整体隔离） */
function isFtsQuickCheckIssue(detail: string): boolean {
  return /fts5|inverted index/i.test(detail);
}

/**
 * 执行一次索引维护
 *
 * @param handle 索引句柄
 * @param options 是否压缩、是否强制重建 FTS
 * @returns 维护结论
 */
export function runTranscriptIndexMaintenance(
  handle: TranscriptIndexHandle,
  options: { compact: boolean; rebuildFts?: boolean },
): TranscriptIndexMaintenanceResult {
  let check = handle.quickCheck();
  if (check !== 'ok' && isFtsQuickCheckIssue(check) && handle.rebuildFtsSafe()) {
    // FTS 倒排损坏：定点重建后复查，避免隔离整个索引
    aiLogger.warn(`[session-index] FTS 完整性异常已定点重建: ${check}`);
    check = handle.quickCheck();
  }
  if (check !== 'ok') {
    throw corruptionError(`quick_check ${check}`);
  }
  const orphanMessages = handle.deleteOrphanMessages();
  let ftsRebuilt = false;
  if (options.rebuildFts === true) {
    // 显式修复按内容表完整重建 FTS，覆盖绕过触发器的历史不一致；LIKE 模式下尝试恢复 FTS
    ftsRebuilt = handle.rebuildFtsSafe();
  } else if (handle.searchMode === 'fts') {
    try {
      if (!handle.ftsCoverageMatches()) {
        throw new Error('FTS 收录条数与内容表不一致');
      }
      handle.verifyFts();
    } catch (error) {
      // FTS 影子表与内容表不一致时按内容表重建；重建失败已在句柄内降级
      aiLogger.warn(`[session-index] FTS 校验失败，重建索引: ${String(error)}`);
      ftsRebuilt = handle.rebuildFtsSafe();
    }
  }
  let compacted = false;
  if (options.compact) {
    try {
      handle.compact();
      compacted = true;
    } catch (error) {
      // 压缩失败不影响索引可用性，留待下次维护
      aiLogger.warn(`[session-index] 索引压缩失败: ${String(error)}`);
    }
  }
  cleanupTranscriptIndexBackups(handle.dbPath);
  handle.setMeta('repaired_at', Date.now());
  return { orphanMessages, ftsRebuilt, compacted };
}
