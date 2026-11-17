/**
 * 反爬墙错误构造：把墙类型与退避时间透出给调用方
 */
import type { BotWallKind, BotWallResult } from './botWallShared';

// 带墙信息的错误，调用方可读取退避时间
export interface BotWallError extends Error {
  wallKind: BotWallKind;
  vendor?: string;
  retryAfterMs?: number;
}

// 构造带墙信息的错误
export function createBotWallError(
  result: BotWallResult,
  status: number,
): BotWallError {
  const vendor = result.vendor ? ` / ${result.vendor}` : '';
  const message = result.message ?? 'bot protection challenge';
  const retryHint =
    typeof result.retryAfterMs === 'number'
      ? ` Retry after ${result.retryAfterMs}ms.`
      : '';
  const error = new Error(
    `Web fetch blocked (${status}${vendor}): ${message}${retryHint}`,
  ) as BotWallError;
  error.wallKind = result.kind;
  error.vendor = result.vendor;
  error.retryAfterMs = result.retryAfterMs;
  return error;
}
