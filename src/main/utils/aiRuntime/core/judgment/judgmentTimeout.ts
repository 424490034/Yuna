/**
 * judgmentTimeout — 判官候选单次硬超时 + 超时冷却
 *
 * 模型调用体可能忽略传输层中止信号（native judge 卡死），仅靠调用方 AbortSignal
 * 无法保证单次调用有界。此处以计时竞态给出硬截止：到点即判本次尝试超时并中止
 * 底层请求，不重试（重试只会继续拖住整轮），并按候选维度进入短时冷却，避免后续判定
 * 反复撞上同一条卡死路由。冷却表有容量上限，长期存活的进程不会无限增长。
 */

/** 候选单次调用推荐硬超时（调用方显式配置时使用；未配置不施加截止） */
export const JUDGMENT_ATTEMPT_TIMEOUT_MS = 10_000;

/** 超时冷却默认时长（卡死路由短时跳过，避免下一轮立刻重撞） */
export const JUDGMENT_TIMEOUT_COOLDOWN_MS = 30_000;

/** 超时冷却表容量上限（仅保留最近超时的少量候选） */
export const JUDGMENT_TIMEOUT_COOLDOWN_MAX_ENTRIES = 64;

/** 单次尝试超时错误（name 固定为 TimeoutError，与传输层超时同口径识别） */
export class JudgmentAttemptTimeoutError extends Error {
  /** 本次尝试的硬超时阈值 */
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`判官候选单次调用超时（${timeoutMs}ms）`);
    this.name = 'TimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/** 读取错误对象名称（兼容 DOMException 等非 Error 子类的超时错误） */
function readErrorName(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const name = (error as { name?: unknown }).name;
  return typeof name === 'string' ? name : undefined;
}

/** 是否为单次尝试超时（本模块硬超时或传输层 TimeoutError） */
export function isJudgmentTimeoutError(error: unknown): boolean {
  return error instanceof JudgmentAttemptTimeoutError || readErrorName(error) === 'TimeoutError';
}

/** 超时冷却守卫契约（结构化最小接口，测试可注入替身） */
export interface JudgmentTimeoutGuard {
  /** 冷却时长（用于可观测事件） */
  readonly cooldownMs?: number;
  /** 候选是否仍在超时冷却 */
  isCoolingDown(candidateId: string, now?: number): boolean;
  /** 标记候选超时，返回是否写入冷却 */
  markTimedOut(candidateId: string, now?: number): boolean;
}

/** 超时冷却可观测事件 */
export interface JudgmentTimeoutEvent {
  /** 候选标识 */
  candidateId: string;
  /** 本次尝试的硬超时阈值（未配置时为 0） */
  timeoutMs: number;
  /** 生效的冷却时长（未配置冷却时为 0） */
  cooldownMs: number;
}

/** 候选超时冷却表（容量有上限，插入序淘汰最久条目） */
export class JudgmentTimeoutCooldown implements JudgmentTimeoutGuard {
  /** 候选标识 → 冷却截止时刻 */
  private readonly until = new Map<string, number>();
  /** 冷却时长 */
  readonly cooldownMs: number;
  /** 容量上限 */
  private readonly maxEntries: number;

  constructor(
    cooldownMs: number = JUDGMENT_TIMEOUT_COOLDOWN_MS,
    maxEntries: number = JUDGMENT_TIMEOUT_COOLDOWN_MAX_ENTRIES,
  ) {
    this.cooldownMs = cooldownMs;
    this.maxEntries = Math.max(1, maxEntries);
  }

  /**
   * 标记候选超时：写入冷却截止时刻，超出容量时淘汰最久条目。
   *
   * @param candidateId 候选标识
   * @param now 当前时刻（缺省系统时间）
   * @returns 是否写入冷却
   */
  markTimedOut(candidateId: string, now: number = Date.now()): boolean {
    this.prune(now);
    while (this.until.size >= this.maxEntries) {
      const oldest = this.until.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.until.delete(oldest);
    }
    this.until.set(candidateId, now + this.cooldownMs);
    return true;
  }

  /**
   * 候选是否仍在超时冷却（期满自动清除）。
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

  /** 清理已到期条目 */
  private prune(now: number): void {
    for (const [candidateId, deadline] of this.until) {
      if (deadline <= now) {
        this.until.delete(candidateId);
      }
    }
  }
}

/**
 * 以硬截止执行一次尝试：到点即中止调用体信号并拒绝为超时错误，不等待模型调用体落定。
 *
 * @param task 模型调用体（接收中止信号，支持时用于取消底层请求）
 * @param timeoutMs 硬超时阈值（未提供或非正数表示不设截止）
 * @returns 调用体结果
 */
export function runWithJudgmentTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number | undefined,
): Promise<T> {
  // info 统一创建中止控制器：限时与否都向调用体提供信号，限时路径到点触发取消
  const controller = new AbortController();
  if (timeoutMs === undefined || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return task(controller.signal);
  }
  return new Promise<T>((resolve, reject) => {
    // info 本次尝试是否已落定：超时后底层迟到结果一律忽略，避免二次结算
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      const error = new JudgmentAttemptTimeoutError(timeoutMs);
      // info 先中止底层传输层请求，再以超时错误结束本次尝试
      controller.abort(error);
      reject(error);
    }, timeoutMs);
    let pending: Promise<T>;
    try {
      pending = task(controller.signal);
    } catch (error) {
      settled = true;
      clearTimeout(timer);
      reject(error);
      return;
    }
    pending.then(
      (value) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
