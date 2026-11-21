/**
 * Predict 宿主服务内部支撑：失败结果、错误文本与运行态操作上下文。
 */

import type { PredictDaemonClient } from './predictDaemonClientCore';
import type { PredictHistoryDaemonOptions } from './predictHistoryTypes';
import type { NgramPredictor } from './ngramPredictCore';
import type { NgramPredictorStats } from './ngramPredictTypes';
import type { PredictPolicy } from './predictPolicyCore';
import type {
  PredictHistoryIngestSummary,
  PredictServiceFailure,
  PredictServiceFailureReason,
  PredictServiceMode,
} from './predictServiceTypes';

/**
 * 构造停止态的空统计。
 * @returns 空预测器统计
 */
export function createStoppedStats(): NgramPredictorStats {
  return {
    enabled: false,
    vocabularySize: 0,
    bigramCount: 0,
    trigramCount: 0,
    historySize: 0,
    totalWords: 0,
    loadStatus: 'missing',
  };
}

/**
 * 构造失败结果。
 * @param reason 失败原因
 * @param message 失败说明
 * @returns 失败结果
 */
export function fail(reason: PredictServiceFailureReason, message: string): PredictServiceFailure {
  return { ok: false, reason, message };
}

/**
 * 提取未知错误的文本。
 * @param error 原始错误
 * @returns 错误文本
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 判断错误是否为超时。
 * @param error 原始错误
 * @returns 是否为超时错误
 */
export function isTimeoutFailure(error: unknown): boolean {
  return error instanceof Error && /timed out/i.test(error.message);
}

/** 已通过运行态校验的操作上下文 */
export interface PredictOperationContext {
  /** 当前生效策略 */
  policy: PredictPolicy;
  /** 当前预测器 */
  predictor: NgramPredictor;
  /** 当前运行模式 */
  mode: Exclude<PredictServiceMode, 'stopped'>;
  /** daemon 客户端（本地模式为 null） */
  client: PredictDaemonClient | null;
  /** 历史来源配置 */
  history: PredictHistoryDaemonOptions | undefined;
  /** 记录最近一次历史摄取摘要 */
  recordIngest: (summary: PredictHistoryIngestSummary) => void;
}
