/**
 * responsesWebSocketTurnCore — Responses WebSocket 单轮执行编排
 *
 * 与 fetch 执行链路同口径的能力在 WS 上生效：
 * - 并发闸门：与 fetch 共用 provider 信号量（名额覆盖「建连 → 流结算」）；
 * - 凭据轮转：握手/错误帧识别凭据失败并记账，HTTP 回退按同池轮转；
 * - 推理力度降级：首轮被拒时归还连接、降级请求体后重试一次；
 * - 回退：未产出增量的传输失败按同一请求回退 HTTP+SSE，回退前释放名额避免自锁。
 */

import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { isAuthFailureStatus } from './authRotationFetch';
import { aiLogger } from '../../logger';
import { parseResponsesSseStream } from './nativeResponsesSseParser';
import {
  consumeResponsesWebSocketTurn,
  openResponsesWebSocketTurn,
  ResponsesWebSocketReasoningEffortRejected,
  skipLeadingStreamStart,
} from './responsesWebSocketChannelCore';
import type { ResponsesWebSocketPool } from './responsesWebSocketPoolCore';
import { ResponsesWebSocketTransportError } from './responsesWebSocketTransportCore';
import {
  DEFAULT_PROVIDER_CONCURRENCY_LIMIT,
  getProviderSemaphore,
  readProviderConcurrencyLimit,
} from '../ide/chat/providerConcurrencyCore';

/** 推理力度降级重试规划结果 */
export interface ResponsesWebSocketReasoningEffortRetry {
  /** 降级后的 wire 请求体 */
  payload: Record<string, unknown>;
  /** 记录降级动作（会话记忆/日志，在真正重试前执行） */
  commit: () => void;
}

/** 单轮执行计划 */
export interface ResponsesWebSocketTurnStreamPlan {
  /** HTTP Responses 端点（内部转 WS(S)） */
  url: string;
  /** provider 标识（池键 + 并发闸门维度） */
  provider: string;
  /** 模型标识（池键维度） */
  modelId: string;
  /** 会话标识（缺失时不尝试 WebSocket） */
  sessionId?: string;
  /** 应用选中账号后的握手请求头 */
  headers: Record<string, string>;
  /** 鉴权指纹（池键维度） */
  authFingerprint: string;
  /** 首轮 wire 请求体（response.create） */
  payload: Record<string, unknown>;
  /** 连接池 */
  pool: ResponsesWebSocketPool;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 是否允许未产出增量时回退 HTTP+SSE */
  fallbackEnabled?: boolean;
  /** 并发上限（缺省按 provider 读取） */
  limit?: number;
  /** HTTP 回退请求 */
  fallback: () => Promise<Response>;
  /** 回退响应非 2xx 的错误构造 */
  buildHttpError: (response: Response, body: string) => Error;
  /** 终止帧观察（链失效登记等） */
  onTerminalFrame?: (frame: Record<string, unknown>) => void;
  /** 规划推理力度降级重试（null 表示不可降级） */
  planReasoningEffortRetry?: (
    payload: Record<string, unknown>,
    errorText: string,
  ) => ResponsesWebSocketReasoningEffortRetry | null;
  /** 凭据失败记账 */
  onAuthFailure?: () => void;
  /** 建连成功记账 */
  onOpenSuccess?: () => void;
}

/** 从错误事件识别凭据失败（状态码 + 结构化错误码） */
function isAuthFailureError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const record = error as Record<string, unknown>;
  const status =
    typeof record.statusCode === 'number'
      ? record.statusCode
      : typeof record.status === 'number'
        ? record.status
        : undefined;
  if (status !== undefined && isAuthFailureStatus(status)) {
    return true;
  }
  const code = typeof record.errorCode === 'string' ? record.errorCode.toLowerCase() : '';
  return (
    code === 'insufficient_quota' ||
    code === 'invalid_api_key' ||
    code === 'billing_hard_limit_reached' ||
    code === 'rate_limit_exceeded'
  );
}

/**
 * 执行一轮 WebSocket 请求流：建连 → 消费帧；不可用/未产出失败时回退 HTTP+SSE。
 *
 * @param plan 执行计划
 * @returns 归一后的流式事件
 */
export async function* streamResponsesWebSocketTurn(
  plan: ResponsesWebSocketTurnStreamPlan,
): AsyncGenerator<LanguageModelV3StreamPart> {
  const limit =
    plan.limit ?? readProviderConcurrencyLimit(plan.provider) ?? DEFAULT_PROVIDER_CONCURRENCY_LIMIT;
  const semaphore = getProviderSemaphore(plan.provider, limit);
  let released = false;
  // info 名额释放幂等：正常结束/失败/回退/取消路径都需释放，避免泄漏占满配额
  const releaseGate = (): void => {
    if (released) {
      return;
    }
    released = true;
    semaphore.release();
  };
  try {
    await semaphore.acquire(plan.signal);
  } catch (error) {
    if (plan.signal?.aborted) {
      throw new ResponsesWebSocketTransportError('aborted', 'connect', '响应流已被取消');
    }
    throw error;
  }

  let payload = plan.payload;
  let attemptIndex = 0;
  try {
    for (;;) {
      const attempt = await openResponsesWebSocketTurn({
        provider: plan.provider,
        authFingerprint: plan.authFingerprint,
        url: plan.url,
        modelId: plan.modelId,
        sessionId: plan.sessionId,
        headers: plan.headers,
        payload,
        pool: plan.pool,
        signal: plan.signal,
      });
      if (attempt.kind === 'unavailable') {
        if (attempt.aborted) {
          throw new ResponsesWebSocketTransportError('aborted', 'first-event', '响应流已被取消');
        }
        if (attempt.statusCode !== undefined && isAuthFailureStatus(attempt.statusCode)) {
          plan.onAuthFailure?.();
        }
        aiLogger.info(
          `[ResponsesWS/${plan.provider}] WebSocket 不可用（${attempt.reason}），回退 HTTP+SSE`,
        );
        // info 回退前先释放 WS 名额：fetch 回退会申请同一信号量，否则配额为 1 时自锁
        releaseGate();
        const response = await plan.fallback();
        if (!response.ok) {
          const body = await response.text().catch(() => '');
          throw plan.buildHttpError(response, body);
        }
        yield* parseResponsesSseStream(response);
        return;
      }

      plan.onOpenSuccess?.();
      // info 用持有对象避免闭包赋值被类型收窄成 never
      const retryHolder: { current: ResponsesWebSocketReasoningEffortRetry | null } = {
        current: null,
      };
      const turnStream = consumeResponsesWebSocketTurn({
        turn: attempt.turn,
        signal: plan.signal,
        fallbackEnabled: plan.fallbackEnabled,
        fallback: () => {
          releaseGate();
          return plan.fallback();
        },
        buildHttpError: plan.buildHttpError,
        onTerminalFrame: plan.onTerminalFrame,
        onErrorPart: (error) => {
          if (isAuthFailureError(error)) {
            plan.onAuthFailure?.();
          }
        },
        onReasoningEffortRejected: (errorText) => {
          // info 只重试一次，避免对持续拒绝的端点无限重放
          if (attemptIndex > 0) {
            return false;
          }
          const next = plan.planReasoningEffortRetry?.(payload, errorText) ?? null;
          if (!next) {
            return false;
          }
          retryHolder.current = next;
          return true;
        },
      });

      try {
        if (attemptIndex === 0) {
          yield* turnStream;
        } else {
          yield* skipLeadingStreamStart(turnStream);
        }
        return;
      } catch (error) {
        const planned = retryHolder.current;
        if (error instanceof ResponsesWebSocketReasoningEffortRejected && planned) {
          planned.commit();
          payload = planned.payload;
          attemptIndex += 1;
          continue;
        }
        throw error;
      }
    }
  } finally {
    releaseGate();
  }
}
