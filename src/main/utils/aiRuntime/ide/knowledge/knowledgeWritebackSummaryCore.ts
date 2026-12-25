/**
 * knowledgeWritebackSummaryCore — 回写任务重试退避与结果摘要纯函数层
 */

// info 失败退避间隔（毫秒）：第 1 次失败后 5s，其后 15s/60s/180s
export const WRITEBACK_BACKOFF_MS = [5000, 15000, 60000, 180000] as const;
// info 最大尝试次数（含首次）
export const WRITEBACK_MAX_ATTEMPTS = 5;

// info 单库回写结果摘要
export interface WritebackBaseOutcomeSummary {
  /** 知识库 ID */
  baseId: number;
  /** 知识库名称 */
  baseName: string;
  /** 已写入条数 */
  written: number;
  /** 待审核条数 */
  pending: number;
  /** 跳过条数（重复/无操作） */
  skipped: number;
  /** 敏感内容拒绝条数 */
  rejectedSensitive: number;
}

// info 整轮回写结果摘要
export interface WritebackResultSummary {
  /** 逐库结果 */
  bases: WritebackBaseOutcomeSummary[];
  /** 汇总计数 */
  totals: { written: number; pending: number; skipped: number; rejectedSensitive: number };
}

/**
 * 计算一次失败后的重试延迟
 * @param attemptsAfterFailure 失败后已累计尝试次数（含本次）
 * @returns 下次重试延迟毫秒；已达最大尝试次数返回 null
 */
export function computeNextRetryDelayMs(attemptsAfterFailure: number): number | null {
  if (!Number.isFinite(attemptsAfterFailure)) {
    return null;
  }
  const attempts = Math.max(1, Math.floor(attemptsAfterFailure));
  if (attempts >= WRITEBACK_MAX_ATTEMPTS) {
    return null;
  }
  return WRITEBACK_BACKOFF_MS[attempts - 1] ?? null;
}

/**
 * 汇总各库回写结果并计算总计
 * @param bases 逐库结果
 * @returns 结果摘要
 */
export function summarizeWritebackResult(
  bases: readonly WritebackBaseOutcomeSummary[],
): WritebackResultSummary {
  // info 累加各项计数
  const totals = { written: 0, pending: 0, skipped: 0, rejectedSensitive: 0 };
  for (const item of bases) {
    totals.written += item.written;
    totals.pending += item.pending;
    totals.skipped += item.skipped;
    totals.rejectedSensitive += item.rejectedSensitive;
  }
  return { bases: [...bases], totals };
}
