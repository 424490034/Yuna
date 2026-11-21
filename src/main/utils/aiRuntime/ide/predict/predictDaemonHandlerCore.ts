/**
 * 本地预测 daemon 请求处理核心：按策略评估并调用本地 N-gram 预测器。
 */

import type { NgramPredictor } from './ngramPredictCore';
import type { PredictHistoryIngestResult } from './predictHistoryTypes';
import type {
  PredictDaemonErrorResponse,
  PredictDaemonRequest,
  PredictDaemonRequestId,
  PredictDaemonResponse,
} from './predictDaemonProtocol';
import {
  evaluatePredictRequest,
  type PredictFailureReason,
  type PredictPolicy,
} from './predictPolicyCore';

/** 处理器上下文 */
export interface PredictDaemonHandlerContext {
  /** 生效策略 */
  policy: PredictPolicy;
  /** 本地预测器 */
  predictor: NgramPredictor;
  /** 时间源 */
  now: () => number;
  /** 启动时刻 */
  startedAt: number;
  /** 当前连接数读取 */
  connectionCount: () => number;
  /** 可选历史增量摄取 */
  ingestHistory?: () => PredictHistoryIngestResult;
}

/** 超时执行选项 */
export interface PredictTimeoutOptions<T> {
  /** 待执行任务 */
  task: Promise<T>;
  /** 超时毫秒数 */
  timeoutMs: number;
  /** 超时返回值 */
  onTimeout: () => T;
}

/**
 * 为任务附加超时，超时后返回兜底值。
 * @param options 超时执行选项
 * @returns 任务结果或超时兜底值
 */
export async function runWithPredictTimeout<T>(options: PredictTimeoutOptions<T>): Promise<T> {
  /** 超时定时器 */
  let timer: NodeJS.Timeout | undefined;
  /** 超时结果 */
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(options.onTimeout()), options.timeoutMs);
  });
  try {
    return await Promise.race([options.task, timeout]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * 构造失败响应。
 * @param id 请求标识
 * @param error 错误信息
 * @param reason 失败原因
 * @returns 失败响应
 */
export function makePredictError(
  id: PredictDaemonRequestId | null,
  error: string,
  reason?: PredictFailureReason,
): PredictDaemonErrorResponse {
  if (reason) {
    return { id, ok: false, error, reason };
  }
  return { id, ok: false, error };
}

/**
 * 创建请求处理器。
 * @param context 处理器上下文
 * @returns 请求处理函数
 */
export function createPredictDaemonHandler(
  context: PredictDaemonHandlerContext,
): (request: PredictDaemonRequest) => Promise<PredictDaemonResponse> {
  /** 生效策略 */
  const { policy, predictor, now, startedAt, connectionCount, ingestHistory } = context;

  return async (request: PredictDaemonRequest): Promise<PredictDaemonResponse> => {
    if (request.op === 'ping') {
      return {
        id: request.id,
        ok: true,
        op: 'ping',
        pid: process.pid,
        enabled: policy.enabled,
        method: policy.method,
        uptimeMs: now() - startedAt,
        connections: connectionCount(),
        stats: predictor.getStats(),
      };
    }
    if (!policy.enabled) {
      return makePredictError(request.id, 'predict policy is disabled', 'disabled');
    }
    if (request.op === 'complete') {
      /** 补全请求评估 */
      const evaluation = evaluatePredictRequest(policy, {
        contextChars: request.before.length + request.prefix.length,
      });
      if (!evaluation.allowed) {
        return makePredictError(
          request.id,
          `complete rejected: ${evaluation.reason ?? 'unknown'}`,
          evaluation.reason ?? undefined,
        );
      }
      return {
        id: request.id,
        ok: true,
        op: 'complete',
        suggestion: predictor.complete(request.before, request.prefix),
      };
    }
    if (request.op === 'feedback') {
      /** 反馈请求评估 */
      const evaluation = evaluatePredictRequest(policy, {
        contextChars: request.before.length + request.suggestion.length,
      });
      if (!evaluation.allowed) {
        return makePredictError(
          request.id,
          `feedback rejected: ${evaluation.reason ?? 'unknown'}`,
          evaluation.reason ?? undefined,
        );
      }
      predictor.feedback(request.before, request.suggestion, request.accepted);
      return { id: request.id, ok: true, op: 'feedback' };
    }
    /** 历史摄取数 */
    const historyIngested = ingestHistory?.().ingested ?? 0;
    /** 待观察文本 */
    const texts = request.texts ?? [];
    for (const text of texts) {
      predictor.observe(text);
    }
    /** 本次观察总数 */
    const ingested = historyIngested + texts.length;
    if (ingested > 0) {
      predictor.persist();
    }
    return { id: request.id, ok: true, op: 'sync', ingested, stats: predictor.getStats() };
  };
}
