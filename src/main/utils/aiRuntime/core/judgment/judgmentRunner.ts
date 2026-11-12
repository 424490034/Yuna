/**
 * judgmentRunner — 统一判官执行体（模型调用 + 瞬态重试 + 拒绝冷却/熔断守卫）
 *
 * 判定执行管线：缓存命中直接复用 → 冷却/熔断守卫命中回退默认 → 模型调用
 * （瞬态错误经一次性重试，复用 oneshotRetryCore）→ 输出解析为判定值 →
 * 写缓存并重置熔断计数。持久性拒绝（401/402/403 账号被拒 / 404 模型不存在）进入候选冷却并计入熔断。
 * 全程不抛出：失败路径统一回退调用方声明的默认值（fail-open 语义）。
 */

// info 瞬态重试判据与一次性重试执行体复用既有传输层能力
import { isRetryableOneshotError, runOneshotRetry } from '../oneshotRetryCore';
import type { JudgmentCache } from './judgmentCache';

/** 候选拒绝冷却默认时长（5 分钟，避免冷却窗口内重复付费空转） */
export const JUDGMENT_COOLDOWN_MS = 5 * 60 * 1000;

/** 冷却守卫契约（结构化最小接口，测试可注入替身） */
export interface JudgmentCooldownGuard {
  /** 候选是否仍在冷却 */
  isCoolingDown(candidateId: string, now?: number): boolean;
  /** 标记候选被拒绝；非持久性拒绝状态码忽略（返回是否已进入冷却） */
  markRejected(candidateId: string, status: number, now?: number): boolean;
}

/** 熔断守卫契约（结构化最小接口，与守卫熔断器实现兼容） */
export interface JudgmentCircuitGuard {
  /** 候选是否被熔断拦截 */
  isOpen(candidateId: string, now?: number): boolean;
  /** 记录一次判定成功 */
  recordSuccess(candidateId: string, now?: number): void;
  /** 记录一次拒绝 */
  recordRejection(candidateId: string, now?: number): void;
}

/** 判定解析结论：合法判定值，undefined 表示未判定（不写缓存） */
export type JudgmentParse<T> = (raw: string) => T | undefined;

/** 执行结论来源 */
export type JudgmentRunSource =
  /** 缓存命中 */
  | 'cache'
  /** 模型调用产出合法判定 */
  | 'model'
  /** 输出未判定，回退默认值 */
  | 'parse-fallback'
  /** 冷却/熔断守卫命中，回退默认值 */
  | 'guarded-fallback'
  /** 模型调用失败，回退默认值 */
  | 'error-fallback';

/** 执行结论 */
export interface JudgmentRunOutcome<T> {
  /** 最终判定值（失败路径为调用方声明的默认值） */
  value: T | undefined;
  /** 结论来源 */
  source: JudgmentRunSource;
  /** 模型调用尝试次数（缓存/守卫命中为 0） */
  attempts: number;
  /** 是否发生过重试 */
  retried: boolean;
}

/** 执行入参 */
export interface JudgmentRunOptions<T> {
  /** 缓存键（消息指纹，由调用方拼装模型维度） */
  cacheKey: string;
  /** 候选标识（冷却/熔断按此维度记录） */
  candidateId: string;
  /** 模型调用体（返回原始文本；超时信号由调用方闭包处理） */
  run: () => Promise<string>;
  /** 输出解析（judgmentCore 校验或领域解析） */
  parse: JudgmentParse<T>;
  /** 失败回退默认值 */
  fallback?: T;
  /** 是否启用缓存（缺省 true） */
  useCache?: boolean;
  /** 瞬态判据（缺省复用一次性重试判据） */
  isRetryable?: (error: unknown) => boolean;
  /** 重试前回调（可观测） */
  onRetry?: (error: unknown) => void;
}

/** runner 依赖 */
export interface JudgmentRunnerDeps<T> {
  /** 结果缓存（缺省不缓存） */
  cache?: JudgmentCache<T>;
  /** 冷却守卫（缺省不冷却） */
  cooldown?: JudgmentCooldownGuard;
  /** 熔断守卫（缺省不熔断） */
  circuit?: JudgmentCircuitGuard;
  /** 时钟源（测试可注入受控时钟，缺省系统时间） */
  now?: () => number;
}

/**
 * 是否为持久性拒绝状态码：短时重试无法恢复，需冷却后再试。
 * 401 凭据失效 / 402 计费上限 / 403 无权限 / 404 模型或路由不存在。
 */
export function isJudgmentRejectionStatus(status: number): boolean {
  return status === 401 || status === 402 || status === 403 || status === 404;
}

/** 读取错误对象携带的 HTTP 状态码（status/statusCode 双口径） */
function readJudgmentErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const record = error as { status?: unknown; statusCode?: unknown };
  for (const value of [record.status, record.statusCode]) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

/** 候选拒绝冷却表（候选标识 → 冷却截止时间；仅持久性拒绝计入） */
export class JudgmentCooldown implements JudgmentCooldownGuard {
  /** 候选标识 → 冷却截止时刻 */
  private readonly until = new Map<string, number>();
  /** 冷却时长 */
  private readonly cooldownMs: number;

  constructor(cooldownMs: number = JUDGMENT_COOLDOWN_MS) {
    this.cooldownMs = cooldownMs;
  }

  /**
   * 标记候选被拒绝；非持久性拒绝状态码忽略。
   *
   * @param candidateId 候选标识
   * @param status HTTP 状态码
   * @param now 当前时刻（缺省系统时间）
   * @returns 是否已进入冷却
   */
  markRejected(candidateId: string, status: number, now: number = Date.now()): boolean {
    if (!isJudgmentRejectionStatus(status)) {
      return false;
    }
    this.until.set(candidateId, now + this.cooldownMs);
    return true;
  }

  /**
   * 候选是否仍在冷却（期满自动清除）。
   *
   * @param candidateId 候选标识
   * @param now 当前时刻（缺省系统时间）
   * @returns 是否冷却中
   */
  isCoolingDown(candidateId: string, now: number = Date.now()): boolean {
    const deadline = this.until.get(candidateId);
    if (deadline === undefined) {
      return false;
    }
    if (deadline <= now) {
      this.until.delete(candidateId);
      return false;
    }
    return true;
  }

  /** 清空冷却记录（测试/复位用） */
  clear(): void {
    this.until.clear();
  }
}

/** 统一判官执行体（判定管线编排，全程不抛出） */
export class JudgmentRunner<T> {
  /** runner 依赖（缓存/冷却/熔断/时钟） */
  private readonly deps: JudgmentRunnerDeps<T>;

  constructor(deps: JudgmentRunnerDeps<T> = {}) {
    this.deps = deps;
  }

  /**
   * 执行一次判定管线（缓存 → 守卫 → 重试调用 → 解析 → 回写）。
   *
   * @param options 执行入参
   * @returns 执行结论
   */
  async run(options: JudgmentRunOptions<T>): Promise<JudgmentRunOutcome<T>> {
    const now = this.deps.now ?? Date.now;
    const useCache = options.useCache !== false;
    // info 缓存命中：同指纹判定直接复用，不再调模型
    if (useCache && this.deps.cache) {
      const cached = this.deps.cache.get(options.cacheKey, now());
      if (cached !== undefined) {
        return { value: cached, source: 'cache', attempts: 0, retried: false };
      }
    }
    // info 冷却/熔断守卫命中：直接回退默认值，不发起模型调用
    if (
      this.deps.cooldown?.isCoolingDown(options.candidateId, now()) ||
      this.deps.circuit?.isOpen(options.candidateId, now())
    ) {
      return { value: options.fallback, source: 'guarded-fallback', attempts: 0, retried: false };
    }
    let attempts = 0;
    try {
      const retried = await runOneshotRetry({
        run: () => {
          attempts += 1;
          return options.run();
        },
        isRetryable: options.isRetryable ?? isRetryableOneshotError,
        onRetry: options.onRetry,
      });
      const value = options.parse(retried.value);
      if (value === undefined) {
        // info 未判定不写缓存：交调用方按回退默认处理
        return {
          value: options.fallback,
          source: 'parse-fallback',
          attempts: retried.attempts,
          retried: retried.retried,
        };
      }
      this.deps.circuit?.recordSuccess(options.candidateId, now());
      if (useCache && this.deps.cache) {
        this.deps.cache.set(options.cacheKey, value, now());
      }
      return { value, source: 'model', attempts: retried.attempts, retried: retried.retried };
    } catch (error) {
      // info 持久性拒绝（含 404 模型不存在）：候选进入冷却并计入熔断，防止冷却窗口内重复付费空转
      const status = readJudgmentErrorStatus(error);
      if (status !== undefined && isJudgmentRejectionStatus(status)) {
        this.deps.cooldown?.markRejected(options.candidateId, status, now());
        this.deps.circuit?.recordRejection(options.candidateId, now());
      }
      return { value: options.fallback, source: 'error-fallback', attempts, retried: false };
    }
  }
}
