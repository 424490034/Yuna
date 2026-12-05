/**
 * 钩子失败策略执行门
 *
 * 口径：
 * - 默认 fail-open：错误/超时只记录，不阻断工具，与既有行为一致；
 * - fail-safe：前置钩子错误/超时阻断工具，并保留明确原因（不吞错）；
 * - 连续失败达到阈值后熔断，恢复窗口内跳过执行并临时放行，避免全阻断；
 * - 恢复窗口结束后允许重试，成功即复位，失败则重新计时。
 */

import {
  DEFAULT_HOOK_FAILURE_POLICY,
  formatHookFailureReason,
  type HookErrorRecord,
  type HookFailurePolicy,
} from './hookResultCore';

/** 默认熔断连续失败阈值 */
export const DEFAULT_HOOK_BREAKER_FAILURE_THRESHOLD = 3;
/** 默认熔断恢复窗口（毫秒） */
export const DEFAULT_HOOK_BREAKER_RECOVERY_MS = 30_000;

/** 失败策略执行门入参 */
export interface HookFailureGateOptions {
  /** 失败策略（缺省 fail-open） */
  failurePolicy?: HookFailurePolicy;
  /** 熔断连续失败阈值（缺省 3） */
  failureThreshold?: number;
  /** 熔断恢复窗口（毫秒，缺省 30000） */
  recoveryMs?: number;
  /** 时钟注入（测试用，缺省 Date.now） */
  now?: () => number;
}

/** 前置钩子执行前结论 */
export interface HookPreToolGateInput {
  /** 是否跳过钩子执行 */
  skip: boolean;
  /** 熔断降级提示 */
  note?: string;
}

/** 前置钩子执行后结论 */
export interface HookPreToolGateOutcome {
  /** 是否阻断工具 */
  blocked: boolean;
  /** 阻断原因 */
  reason?: string;
  /** 熔断触发提示 */
  note?: string;
}

/**
 * 归一化整数配置
 *
 * @param value 原始值
 * @param fallback 缺省值
 * @param min 下限
 * @returns 合法整数
 */
function normalizeInteger(value: number | undefined, fallback: number, min: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.floor(value));
}

/**
 * 前置钩子失败策略执行门
 *
 * 只有 fail-safe 才会累积失败并熔断；fail-open 完全沿用既有放行行为。
 */
export class HookFailureGate {
  /** 失败策略 */
  private readonly failurePolicy: HookFailurePolicy;
  /** 熔断阈值 */
  private readonly failureThreshold: number;
  /** 恢复窗口（毫秒） */
  private readonly recoveryMs: number;
  /** 时钟 */
  private readonly now: () => number;
  /** 连续失败次数 */
  private consecutiveFailures = 0;
  /** 熔断打开时间戳（null 表示未熔断） */
  private openedAt: number | null = null;

  constructor(options: HookFailureGateOptions = {}) {
    this.failurePolicy = options.failurePolicy ?? DEFAULT_HOOK_FAILURE_POLICY;
    this.failureThreshold = normalizeInteger(
      options.failureThreshold,
      DEFAULT_HOOK_BREAKER_FAILURE_THRESHOLD,
      1,
    );
    this.recoveryMs = normalizeInteger(options.recoveryMs, DEFAULT_HOOK_BREAKER_RECOVERY_MS, 0);
    this.now = options.now ?? Date.now;
  }

  /**
   * 执行前置钩子前判断是否处于熔断冷却窗口
   *
   * @returns 跳过执行与降级提示
   */
  beforePreTool(): HookPreToolGateInput {
    if (this.failurePolicy !== 'fail-safe' || this.openedAt === null) {
      return { skip: false };
    }
    const remainingMs = this.openedAt + this.recoveryMs - this.now();
    if (remainingMs <= 0) {
      // info 恢复窗口已过：允许本次重试
      return { skip: false };
    }
    return {
      skip: true,
      note: `钩子连续失败已熔断，临时放行工具（约 ${Math.ceil(remainingMs / 1000)} 秒后重试）`,
    };
  }

  /**
   * 前置钩子执行完成后按失败策略判定
   *
   * @param errors 前置钩子错误与超时
   * @returns 放行或阻断结论
   */
  afterPreTool(errors: readonly HookErrorRecord[]): HookPreToolGateOutcome {
    if (this.failurePolicy !== 'fail-safe') {
      return { blocked: false };
    }
    if (errors.length === 0) {
      // info 成功即复位连续失败与熔断状态
      this.consecutiveFailures = 0;
      this.openedAt = null;
      return { blocked: false };
    }
    this.consecutiveFailures += 1;
    const crossedThreshold =
      this.openedAt !== null || this.consecutiveFailures >= this.failureThreshold;
    if (crossedThreshold) {
      this.openedAt = this.now();
    }
    const reason = formatHookFailureReason(errors);
    if (crossedThreshold) {
      return {
        blocked: true,
        reason: `${reason}；连续失败 ${this.consecutiveFailures} 次，已触发熔断，后续将在恢复窗口内临时放行`,
        note: `前置钩子连续失败 ${this.consecutiveFailures} 次，已触发熔断`,
      };
    }
    return { blocked: true, reason };
  }

  /** 读取当前连续失败次数（观测用） */
  getConsecutiveFailures(): number {
    return this.consecutiveFailures;
  }

  /** 判断当前是否处于熔断打开状态（观测用） */
  isOpen(): boolean {
    return this.openedAt !== null;
  }
}
