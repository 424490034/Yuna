/**
 * 会话自动重置判定
 *
 * 口径：上下文长期贴近压缩阈值、或单会话轮次过多时，建议开启新会话；
 * 判定为纯函数，只给结论与理由，实际重置由调用方执行（避免误删活跃数据）。
 */

/** 自动重置触发原因 */
export type AutoResetReason = 'context-pressure' | 'turn-count' | 'idle' | 'none';

/** 自动重置判定输入 */
export interface AutoResetInput {
  /** 当前上下文 token 估算 */
  usedTokens: number;
  /** 压缩阈值 token */
  thresholdTokens: number;
  /** 本会话已完成轮次 */
  turnCount: number;
  /** 最近活动时间（毫秒） */
  lastActiveAt: number;
  /** 当前时间（毫秒） */
  now: number;
}

/** 自动重置判定结论 */
export interface AutoResetDecision {
  /** 是否建议重置 */
  shouldReset: boolean;
  /** 触发原因 */
  reason: AutoResetReason;
  /** 结论说明（可展示） */
  message: string;
}

/** 上下文压力触发比例（压缩阈值的 90%） */
export const AUTO_RESET_PRESSURE_RATIO = 0.9;

/** 轮次触发上限 */
export const AUTO_RESET_TURN_LIMIT = 200;

/** 空闲触发时长（30 分钟） */
export const AUTO_RESET_IDLE_MS = 30 * 60_000;

/**
 * 判定是否建议自动重置
 *
 * @param input 判定输入
 * @param options 阈值覆盖（便于按模型调整）
 * @returns 判定结论
 */
export function resolveAutoReset(
  input: AutoResetInput,
  options?: { pressureRatio?: number; turnLimit?: number; idleMs?: number },
): AutoResetDecision {
  const pressureRatio = options?.pressureRatio ?? AUTO_RESET_PRESSURE_RATIO;
  const turnLimit = options?.turnLimit ?? AUTO_RESET_TURN_LIMIT;
  const idleMs = options?.idleMs ?? AUTO_RESET_IDLE_MS;

  // info 上下文压力优先：超过阈值比例时即使轮次不多也建议新会话
  if (input.thresholdTokens > 0 && input.usedTokens >= input.thresholdTokens * pressureRatio) {
    return {
      shouldReset: true,
      reason: 'context-pressure',
      message: `上下文已用 ${input.usedTokens} / 阈值 ${input.thresholdTokens}，建议开启新会话`,
    };
  }
  if (input.turnCount >= turnLimit) {
    return {
      shouldReset: true,
      reason: 'turn-count',
      message: `本会话已完成 ${input.turnCount} 轮（上限 ${turnLimit}），建议开启新会话`,
    };
  }
  if (input.now - input.lastActiveAt >= idleMs) {
    return {
      shouldReset: true,
      reason: 'idle',
      message: `会话已空闲 ${Math.round((input.now - input.lastActiveAt) / 60_000)} 分钟，可考虑开启新会话`,
    };
  }
  return { shouldReset: false, reason: 'none', message: '无需重置' };
}
