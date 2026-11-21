/**
 * Predict 宿主服务操作核心：补全、反馈与同步的实际执行，含 daemon 路由与历史摄取。
 */

import { ingestPredictHistory } from './predictHistoryCore';
import type { PredictHistorySourceResult } from './predictHistoryTypes';
import { evaluatePredictRequest } from './predictPolicyCore';
import { errorMessage, fail, isTimeoutFailure, type PredictOperationContext } from './predictServiceSupportCore';
import type {
  PredictCompleteInput,
  PredictCompleteResult,
  PredictFeedbackInput,
  PredictFeedbackResult,
  PredictSyncInput,
  PredictSyncResult,
} from './predictServiceTypes';

/**
 * 执行补全请求。
 * @param context 运行态操作上下文
 * @param input 补全入参
 * @returns 补全结果
 */
export async function completePredict(
  context: PredictOperationContext,
  input: PredictCompleteInput,
): Promise<PredictCompleteResult> {
  /** 请求评估 */
  const evaluation = evaluatePredictRequest(context.policy, {
    contextChars: input.before.length + input.prefix.length,
    maxTokens: input.maxTokens,
    method: input.method,
  });
  if (!evaluation.allowed) {
    return fail(evaluation.reason ?? 'engine-error', `complete rejected: ${evaluation.reason ?? 'unknown'}`);
  }
  if (context.mode === 'daemon' && context.client) {
    try {
      /** daemon 补全响应 */
      const response = await context.client.request({
        op: 'complete',
        before: input.before,
        prefix: input.prefix,
      });
      if (!response.ok) {
        return fail(response.reason ?? 'engine-error', response.error);
      }
      if (response.op !== 'complete') {
        return fail('engine-error', 'unexpected daemon response for complete');
      }
      return { ok: true, suggestion: response.suggestion, mode: context.mode };
    } catch (error) {
      return fail(isTimeoutFailure(error) ? 'timeout' : 'engine-error', errorMessage(error));
    }
  }
  return { ok: true, suggestion: context.predictor.complete(input.before, input.prefix), mode: context.mode };
}

/**
 * 执行反馈请求。
 * @param context 运行态操作上下文
 * @param input 反馈入参
 * @returns 反馈结果
 */
export async function feedbackPredict(
  context: PredictOperationContext,
  input: PredictFeedbackInput,
): Promise<PredictFeedbackResult> {
  /** 请求评估 */
  const evaluation = evaluatePredictRequest(context.policy, {
    contextChars: input.before.length + input.suggestion.length,
  });
  if (!evaluation.allowed) {
    return fail(evaluation.reason ?? 'engine-error', `feedback rejected: ${evaluation.reason ?? 'unknown'}`);
  }
  if (context.mode === 'daemon' && context.client) {
    try {
      /** daemon 反馈响应 */
      const response = await context.client.request({
        op: 'feedback',
        before: input.before,
        suggestion: input.suggestion,
        accepted: input.accepted,
      });
      if (!response.ok) {
        return fail(response.reason ?? 'engine-error', response.error);
      }
      if (response.op !== 'feedback') {
        return fail('engine-error', 'unexpected daemon response for feedback');
      }
      return { ok: true, stats: context.predictor.getStats() };
    } catch (error) {
      return fail(isTimeoutFailure(error) ? 'timeout' : 'engine-error', errorMessage(error));
    }
  }
  context.predictor.feedback(input.before, input.suggestion, input.accepted);
  return { ok: true, stats: context.predictor.getStats() };
}

/**
 * 执行同步与历史增量摄取。
 * @param context 运行态操作上下文
 * @param input 同步入参
 * @returns 同步结果
 */
export async function syncPredict(
  context: PredictOperationContext,
  input: PredictSyncInput,
): Promise<PredictSyncResult> {
  /** 待观察内联文本 */
  const texts = input.texts ?? [];
  /** 是否摄取历史来源 */
  const shouldIngest = input.ingestHistory !== false && context.history !== undefined;
  /** 历史摄取数 */
  let historyIngested = 0;
  /** 历史忽略数 */
  let skipped = 0;
  /** 是否存在容量截断 */
  let truncated = false;
  /** 各来源结果 */
  let sources: PredictHistorySourceResult[] = [];
  if (shouldIngest && context.history) {
    try {
      /** 历史摄取结果 */
      const ingested = ingestPredictHistory({ ...context.history, predictor: context.predictor });
      historyIngested = ingested.ingested;
      skipped = ingested.skipped;
      truncated = ingested.truncated;
      sources = ingested.sources;
      context.recordIngest({
        ingested: ingested.ingested,
        skipped: ingested.skipped,
        truncated: ingested.truncated,
        sources,
      });
    } catch (error) {
      return fail('engine-error', errorMessage(error));
    }
  }
  if (texts.length > 0) {
    if (context.mode === 'daemon' && context.client) {
      try {
        /** daemon 同步响应 */
        const response = await context.client.request({ op: 'sync', texts });
        if (!response.ok) {
          return fail(response.reason ?? 'engine-error', response.error);
        }
      } catch (error) {
        return fail(isTimeoutFailure(error) ? 'timeout' : 'engine-error', errorMessage(error));
      }
    } else {
      for (const text of texts) {
        context.predictor.observe(text);
      }
    }
  }
  /** 本次观察总数 */
  const ingested = historyIngested + texts.length;
  if (ingested > 0) {
    try {
      context.predictor.persist();
    } catch (error) {
      return fail('engine-error', errorMessage(error));
    }
  }
  return {
    ok: true,
    ingested,
    skipped,
    truncated,
    sources,
    stats: context.predictor.getStats(),
  };
}
