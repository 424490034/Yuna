/**
 * Predict 宿主服务状态核心：汇总策略、运行模式、daemon 实时信息与历史游标状态。
 */

import type { PredictDaemon } from './predictDaemonCore';
import { loadPredictHistoryCursor, type PredictHistoryCursorStatus } from './predictHistoryCursorCore';
import type { PredictHistoryDaemonOptions } from './predictHistoryTypes';
import type { NgramPredictor } from './ngramPredictCore';
import type { PredictPolicy } from './predictPolicyCore';
import { createStoppedStats } from './predictServiceSupportCore';
import type {
  PredictHistoryIngestSummary,
  PredictServiceHistoryStatus,
  PredictServiceMode,
  PredictServiceStatus,
} from './predictServiceTypes';

/** 状态构造快照 */
export interface PredictStatusSnapshot {
  /** 当前生效策略 */
  policy: PredictPolicy;
  /** 当前预测器 */
  predictor: NgramPredictor | null;
  /** 当前 daemon 句柄 */
  daemon: PredictDaemon | null;
  /** 当前运行模式 */
  mode: PredictServiceMode;
  /** 启动时刻 */
  startedAt: number;
  /** 时间源 */
  now: () => number;
  /** 历史来源配置 */
  history: PredictHistoryDaemonOptions | undefined;
  /** 最近一次历史摄取摘要 */
  lastIngest: PredictHistoryIngestSummary | null;
}

/**
 * 读取历史游标状态。
 * @param history 历史来源配置
 * @returns 游标状态（未配置游标时为 null）
 */
function readCursorStatus(history: PredictHistoryDaemonOptions | undefined): PredictHistoryCursorStatus | null {
  return history?.cursorPath ? loadPredictHistoryCursor(history.cursorPath).status : null;
}

/**
 * 构造历史状态快照。
 * @param snapshot 状态构造快照
 * @returns 历史状态
 */
function buildHistoryStatus(snapshot: PredictStatusSnapshot): PredictServiceHistoryStatus {
  return {
    configured: snapshot.history !== undefined,
    cursorStatus: readCursorStatus(snapshot.history),
    lastIngest: snapshot.lastIngest,
  };
}

/**
 * 构造服务状态快照。
 * @param snapshot 状态构造快照
 * @returns 服务状态
 */
export function buildPredictServiceStatus(snapshot: PredictStatusSnapshot): PredictServiceStatus {
  /** 当前策略 */
  const { policy } = snapshot;
  if (!snapshot.predictor || snapshot.mode === 'stopped') {
    return {
      running: false,
      mode: 'stopped',
      enabled: policy.enabled,
      localOnly: policy.localOnly,
      method: policy.method,
      endpoint: null,
      pid: null,
      connections: 0,
      uptimeMs: 0,
      stats: createStoppedStats(),
      history: buildHistoryStatus(snapshot),
    };
  }
  /** daemon 实时状态（本地模式为 undefined） */
  const daemonStatus = snapshot.daemon?.status();
  return {
    running: true,
    mode: snapshot.mode,
    enabled: policy.enabled,
    localOnly: policy.localOnly,
    method: policy.method,
    endpoint: daemonStatus?.endpoint ?? null,
    pid: daemonStatus?.pid ?? null,
    connections: daemonStatus?.connections ?? 0,
    uptimeMs: daemonStatus?.uptimeMs ?? snapshot.now() - snapshot.startedAt,
    stats: snapshot.predictor.getStats(),
    history: buildHistoryStatus(snapshot),
  };
}
