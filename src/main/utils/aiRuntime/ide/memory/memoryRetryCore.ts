/**
 * memoryRetryCore — 背景记忆抽取有界重试纯核心（洋葱圈 Core 层）
 *
 * 口径：
 * - 指数退避：500ms 基数 ×2 递增；上限 3 次尝试（含首次）；
 * - 重试预算固定：跨路由切换不重置，路由仅决定单次尝试的走向；
 * - 可被中止信号打断（退避等待与后续尝试立即终态，零残留）；
 * - 不可重试错误（认证/参数类 4xx）快速失败不空转；
 * - 重试观测以单条汇总行输出（由调用方落日志），防逐次刷屏。
 */

import { isRetryableTransportError } from '../../core/llmTransportCore';

/** 记忆抽取 LLM 路由标识（chat/completions 与 responses 两条路由） */
export type MemoryRetryRoute = 'openai-completions' | 'openai-responses';

/** 背景抽取最大尝试次数（含首次；跨路由共享不重置） */
export const MEMORY_RETRY_MAX_ATTEMPTS = 3;

/** 退避基数（毫秒）；第 k 次重试等待基数 × 2^(k-1) */
export const MEMORY_RETRY_BASE_DELAY_MS = 500;

/** 共享重试预算：总尝试次数固定，路由切换不重置 */
export interface MemoryRetryBudget {
  /** 剩余可尝试次数 */
  remaining: number;
}

/**
 * 创建固定额度预算
 *
 * @param maxAttempts 总尝试次数（缺省 3；非有限正数归零）
 * @returns 共享预算对象
 */
export function createMemoryRetryBudget(maxAttempts: number = MEMORY_RETRY_MAX_ATTEMPTS): MemoryRetryBudget {
  return { remaining: Number.isFinite(maxAttempts) && maxAttempts > 0 ? Math.floor(maxAttempts) : 0 };
}

/**
 * 从配置协议解析重试路由链
 * 已知 OpenAI 双路由各归其位；其余协议（anthropic 等）统一按 completions 路由计数
 *
 * @param apiProtocol 配置协议（可能缺失）
 * @returns 路由链（至少一项）
 */
export function resolveMemoryRetryRoutes(apiProtocol: string | undefined): MemoryRetryRoute[] {
  if (apiProtocol === 'openai-responses') {
    return ['openai-responses'];
  }
  return ['openai-completions'];
}

/** 有界重试设置（后台链路注入；缺省时调用方保持单次尝试语义） */
export interface MemoryBoundedRetrySettings {
  /** 共享重试预算（跨调用/跨组固定总额，不因换路由重置；缺省为标准额度预算） */
  budget?: MemoryRetryBudget;
  /** 退避基数毫秒（缺省 500） */
  baseDelayMs?: number;
  /** 中止信号（线程关闭/进程退出即出，零残留） */
  signal?: AbortSignal;
  /** 等待注入（测试用；生产为可中止真实延时） */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** 重试终态原因：成功 / 预算耗尽 / 中止 / 不可重试错误 */
export type MemoryRetryStopReason = 'success' | 'exhausted' | 'aborted' | 'non-retryable';

/** 有界重试结论（含汇总观测字段） */
export interface MemoryRetryOutcome<T> {
  /** 是否成功 */
  ok: boolean;
  /** 成功值（失败时为 null） */
  value: T | null;
  /** 实际尝试次数（预算耗尽后进入可为 0） */
  attempts: number;
  /** 实际走过的路由（按首次出现顺序） */
  routesUsed: MemoryRetryRoute[];
  /** 终态原因 */
  stopReason: MemoryRetryStopReason;
  /** 最后一次失败原因（成功时为 null） */
  lastError: string | null;
}

/** 有界重试入参（超过 3 个字段按对象入参） */
export interface MemoryRetryParams<T> {
  /** 共享预算（跨路由/跨调用固定总额） */
  budget: MemoryRetryBudget;
  /** 单次尝试操作（入参携带本次走向的路由） */
  attempt: (route: MemoryRetryRoute) => Promise<T>;
  /** 路由链（缺省 completions 单路由）；第 k 次尝试走向链内第 min(k, 末位) 项 */
  routes?: readonly MemoryRetryRoute[];
  /** 退避基数毫秒（缺省 500） */
  baseDelayMs?: number;
  /** 中止信号（线程关闭/进程退出时打断退避与后续尝试） */
  signal?: AbortSignal;
  /** 等待注入（测试用；生产为可中止真实延时） */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** 构造终态结论（routesUsed 快照防外部突变） */
function settleOutcome<T>(
  ok: boolean,
  value: T | null,
  attempts: number,
  routesUsed: readonly MemoryRetryRoute[],
  stopReason: MemoryRetryStopReason,
  lastError: string | null,
): MemoryRetryOutcome<T> {
  return { ok, value, attempts, routesUsed: [...routesUsed], stopReason, lastError };
}

/** 可中止 sleep（abort 即决拒绝；定时器 unref 不阻碍进程退出） */
function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    // info 后台退避等待不持有事件循环：进程退出不被未到期重试拖延
    timer.unref?.();
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 有界重试执行：预算跨路由共享（总次数固定，不因换路由重置）
 * 单次失败按指数退避等待后重试；中止/不可重试错误/预算耗尽即终态返回（不抛错）
 *
 * @param params 重试入参
 * @returns 重试结论
 */
export async function runWithMemoryRetry<T>(params: MemoryRetryParams<T>): Promise<MemoryRetryOutcome<T>> {
  const routes =
    params.routes && params.routes.length > 0 ? params.routes : (['openai-completions'] as const);
  const baseDelay = Math.max(0, params.baseDelayMs ?? MEMORY_RETRY_BASE_DELAY_MS);
  const wait = params.sleep ?? sleepAbortable;
  // info 信号已中止：零尝试直接终态（线程关闭/进程退出后不发起任何请求）
  if (params.signal?.aborted) {
    return settleOutcome<T>(false, null, 0, [], 'aborted', null);
  }
  const routesUsed: MemoryRetryRoute[] = [];
  let attempts = 0;
  let lastError: string | null = null;
  while (params.budget.remaining > 0) {
    // info 尝试前复查中止信号：退避窗口内被打断则零残留终态
    if (params.signal?.aborted) {
      return settleOutcome<T>(false, null, attempts, routesUsed, 'aborted', lastError);
    }
    // info 路由走向：第 k 次尝试走链内第 k 项（超出后停留末位）；预算不因换路由重置
    const route = routes[Math.min(attempts, routes.length - 1)];
    if (!routesUsed.includes(route)) {
      routesUsed.push(route);
    }
    params.budget.remaining -= 1;
    attempts += 1;
    try {
      const value = await params.attempt(route);
      return settleOutcome(true, value, attempts, routesUsed, 'success', null);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      // info 中止即出：外部信号已触发，不等待、不重试
      if (params.signal?.aborted) {
        return settleOutcome<T>(false, null, attempts, routesUsed, 'aborted', lastError);
      }
      // info 不可重试错误（认证/参数类）快速失败，不消耗剩余预算等待
      if (!isRetryableTransportError(err)) {
        return settleOutcome<T>(false, null, attempts, routesUsed, 'non-retryable', lastError);
      }
      if (params.budget.remaining > 0) {
        try {
          await wait(baseDelay * 2 ** (attempts - 1), params.signal);
        } catch {
          // info 退避等待被中止打断：立即终态出栈
          return settleOutcome<T>(false, null, attempts, routesUsed, 'aborted', lastError);
        }
      }
    }
  }
  return settleOutcome<T>(false, null, attempts, routesUsed, 'exhausted', lastError);
}

/**
 * 汇总日志行（单条，防刷屏）：标签 + 尝试数 + 路由 + 终态原因 + 最后错误
 *
 * @param label 业务标签（如「记忆抽取」）
 * @param outcome 重试结论
 * @returns 单行汇总文本
 */
export function formatMemoryRetrySummary<T>(label: string, outcome: MemoryRetryOutcome<T>): string {
  const fields = [
    `attempts=${outcome.attempts}`,
    `routes=${outcome.routesUsed.join('->') || '-'}`,
    `reason=${outcome.stopReason}`,
  ];
  if (outcome.lastError) {
    fields.push(`lastError=${outcome.lastError}`);
  }
  return `${label}: ${fields.join(', ')}`;
}
