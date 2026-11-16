/**
 * judgmentRunner — 统一判官执行体（模型调用 + 瞬态重试 + 拒绝/超时冷却 + 熔断守卫）
 *
 * 判定执行管线：缓存命中直接复用 → 冷却/熔断守卫命中回退默认 → 模型调用
 * （瞬态错误经一次性重试，复用 oneshotRetryCore）→ 输出解析为判定值 →
 * 写缓存并重置熔断计数。持久性拒绝（401/402/403 账号被拒 / 404 模型不存在）进入候选冷却并计入熔断；
 * 单次调用有硬截止，超时不重试并进入短时超时冷却。全程不抛出：失败路径统一回退调用方声明的默认值（fail-open 语义）。
 */

// info 瞬态重试判据与一次性重试执行体复用既有传输层能力
import { isRetryableOneshotError, runOneshotRetry } from '../oneshotRetryCore';
import type { JudgmentCache } from './judgmentCache';
import { isJudgmentRejectionStatus } from './judgmentCooldown';
import type { JudgmentCooldownGuard } from './judgmentCooldown';
import { isJudgmentTimeoutError, runWithJudgmentTimeout, type JudgmentTimeoutEvent, type JudgmentTimeoutGuard } from './judgmentTimeout';
import { isJudgmentCostRefusedError, runJudgmentAttemptWithCost } from './judgmentCostGate';
// info 网关耗尽上游凭证属持久性失败：跳过重试并进入冷却
import { isGatewayCredentialsExhaustedError } from '../gatewayExhaustionCore';
import type {
  JudgmentAttemptResult,
  JudgmentCostGate,
  JudgmentCostGateEvent,
} from './judgmentCostGate';

// info 拒绝冷却实现与状态判定对外保持既有 import 路径
export {
  JUDGMENT_COOLDOWN_MS,
  JudgmentCooldown,
  isJudgmentRejectionStatus,
} from './judgmentCooldown';
export type { JudgmentCooldownGuard } from './judgmentCooldown';
// info 超时守卫能力对外导出（调用方/测试按需组合）
export {
  JUDGMENT_ATTEMPT_TIMEOUT_MS,
  JUDGMENT_TIMEOUT_COOLDOWN_MS,
  JUDGMENT_TIMEOUT_COOLDOWN_MAX_ENTRIES,
  JudgmentAttemptTimeoutError,
  JudgmentTimeoutCooldown,
  isJudgmentTimeoutError,
  runWithJudgmentTimeout,
} from './judgmentTimeout';
export type { JudgmentTimeoutEvent, JudgmentTimeoutGuard } from './judgmentTimeout';
// info 成本门契约与拒付错误对外导出（调用方按需组合）
export { isJudgmentCostRefusedError, JudgmentCostRefusedError, toJudgmentCostUsage } from './judgmentCostGate';
export type { JudgmentAttemptResult, JudgmentCostGate, JudgmentCostGateEvent, JudgmentCostRefusal, JudgmentCostUsage } from './judgmentCostGate';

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
  | 'error-fallback'
  /** 单次调用超时，回退默认值 */
  | 'timeout-fallback'
  /** 候选上游持续不可用（如网关耗尽凭证），回退默认值 */
  | 'unavailable-fallback'
  /** 成本门超预算跳过，回退默认值 */
  | 'cost-fallback';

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
  /** 模型调用体（接收中止信号，支持时用于取消底层请求；可携带用量供成本门记账） */
  run: (signal: AbortSignal) => Promise<string | JudgmentAttemptResult>;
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
  /** 本次调用硬超时（覆盖 runner 配置；两侧都未配置时不设截止，非正数关闭） */
  attemptTimeoutMs?: number;
  /** 成本门（覆盖 runner 配置；每次尝试前判定、成功后记账） */
  costGate?: JudgmentCostGate;
  /** 成本门事件（可观测：拒付跳过 / 成功记账） */
  onCostGate?: (event: JudgmentCostGateEvent) => void;
}

/** runner 依赖 */
export interface JudgmentRunnerDeps<T> {
  /** 结果缓存（缺省不缓存） */
  cache?: JudgmentCache<T>;
  /** 冷却守卫（缺省不冷却） */
  cooldown?: JudgmentCooldownGuard;
  /** 熔断守卫（缺省不熔断） */
  circuit?: JudgmentCircuitGuard;
  /** 超时冷却守卫（缺省不冷却） */
  timeoutCooldown?: JudgmentTimeoutGuard;
  /** 单次调用硬超时（未显式配置不设截止；非正数关闭） */
  attemptTimeoutMs?: number;
  /** 超时回调（可观测；仅在真实超时并进入冷却时触发一次） */
  onTimeout?: (event: JudgmentTimeoutEvent) => void;
  /** 成本门（缺省不设成本门） */
  costGate?: JudgmentCostGate;
  /** 成本门事件（可观测） */
  onCostGate?: (event: JudgmentCostGateEvent) => void;
  /** 时钟源（测试可注入受控时钟，缺省系统时间） */
  now?: () => number;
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

/** 统一判官执行体（判定管线编排，全程不抛出） */
export class JudgmentRunner<T> {
  /** runner 依赖（缓存/冷却/熔断/超时/时钟） */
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
    // info 未显式配置超时时不施加截止，避免未来调用方被静默截断
    const timeoutMs = options.attemptTimeoutMs ?? this.deps.attemptTimeoutMs;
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
      this.deps.timeoutCooldown?.isCoolingDown(options.candidateId, now()) ||
      this.deps.circuit?.isOpen(options.candidateId, now())
    ) {
      return { value: options.fallback, source: 'guarded-fallback', attempts: 0, retried: false };
    }
    const costGate = options.costGate ?? this.deps.costGate;
    const onCostGate = options.onCostGate ?? this.deps.onCostGate;
    let attempts = 0;
    try {
      const retried = await runOneshotRetry({
        run: () => {
          const attempt = attempts + 1;
          return runJudgmentAttemptWithCost({
            ...(costGate ? { gate: costGate } : {}),
            candidateId: options.candidateId,
            attempt,
            // info 成本门先于真实调用：超预算直接拒付，不产生 provider 请求
            run: async () => {
              attempts = attempt;
              return runWithJudgmentTimeout((signal) => options.run(signal), timeoutMs);
            },
            ...(onCostGate ? { onEvent: onCostGate } : {}),
          });
        },
        // info 超时/成本门拒付不得重试（即使调用方自定义判据声明可重试）
        isRetryable: (error) =>
          !isJudgmentTimeoutError(error) &&
          !isJudgmentCostRefusedError(error) &&
          (options.isRetryable ?? isRetryableOneshotError)(error),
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
      // info 成本门拒付：跳过本次判定并回退默认值（不重试，避免超预算后反复付费空转）
      if (isJudgmentCostRefusedError(error)) {
        return { value: options.fallback, source: 'cost-fallback', attempts, retried: false };
      }
      // info 单次超时：候选进入短时冷却并回退默认值（不重试，避免持续拖住整轮）
      if (isJudgmentTimeoutError(error)) {
        this.deps.timeoutCooldown?.markTimedOut(options.candidateId, now());
        this.deps.onTimeout?.({
          candidateId: options.candidateId,
          // info 传输层自带超时错误时 runner 可能未配置阈值，以 0 表示未知
          timeoutMs: timeoutMs ?? 0,
          cooldownMs: this.deps.timeoutCooldown?.cooldownMs ?? 0,
        });
        return { value: options.fallback, source: 'timeout-fallback', attempts, retried: false };
      }
      // info 网关耗尽上游凭证：网关密钥变更前重试必然失败，跳过候选并进入同等冷却
      if (isGatewayCredentialsExhaustedError(error)) {
        this.deps.cooldown?.markUnavailable?.(options.candidateId, now());
        this.deps.circuit?.recordRejection(options.candidateId, now());
        return { value: options.fallback, source: 'unavailable-fallback', attempts, retried: false };
      }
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
