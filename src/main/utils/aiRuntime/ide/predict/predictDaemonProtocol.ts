/**
 * 本地预测 daemon 协议类型：请求、响应、操作名与端点选项。
 */

import type { NgramCompletion, NgramPredictorStats } from './ngramPredictTypes';
import type { PredictEngine, PredictFailureReason } from './predictTypes';

/** 默认单行字节上限 */
export const DEFAULT_MAX_LINE_BYTES = 64 * 1024;

/** daemon 操作名 */
export type PredictDaemonOperation = 'ping' | 'complete' | 'feedback' | 'sync';

/** 请求标识 */
export type PredictDaemonRequestId = number;

/** 客户端请求负载 */
export type PredictDaemonPayload =
  | { op: 'ping' }
  | { op: 'complete'; before: string; prefix: string }
  | { op: 'feedback'; before: string; suggestion: string; accepted: boolean }
  | { op: 'sync'; texts?: string[] };

/** 客户端请求 */
export type PredictDaemonRequest = PredictDaemonPayload & { id: PredictDaemonRequestId };

/** ping 成功响应 */
export interface PredictDaemonPingResponse {
  /** 请求标识 */
  id: PredictDaemonRequestId;
  /** 成功标记 */
  ok: true;
  /** 操作名 */
  op: 'ping';
  /** 服务进程号 */
  pid: number;
  /** 策略是否启用 */
  enabled: boolean;
  /** 生效引擎 */
  method: PredictEngine;
  /** 运行时长（毫秒） */
  uptimeMs: number;
  /** 当前连接数 */
  connections: number;
  /** 预测器统计 */
  stats: NgramPredictorStats;
}

/** complete 成功响应 */
export interface PredictDaemonCompleteResponse {
  /** 请求标识 */
  id: PredictDaemonRequestId;
  /** 成功标记 */
  ok: true;
  /** 操作名 */
  op: 'complete';
  /** 补全结果 */
  suggestion: NgramCompletion | null;
}

/** feedback 成功响应 */
export interface PredictDaemonFeedbackResponse {
  /** 请求标识 */
  id: PredictDaemonRequestId;
  /** 成功标记 */
  ok: true;
  /** 操作名 */
  op: 'feedback';
}

/** sync 成功响应 */
export interface PredictDaemonSyncResponse {
  /** 请求标识 */
  id: PredictDaemonRequestId;
  /** 成功标记 */
  ok: true;
  /** 操作名 */
  op: 'sync';
  /** 本次观察的文本条数 */
  ingested: number;
  /** 预测器统计 */
  stats: NgramPredictorStats;
}

/** 失败响应 */
export interface PredictDaemonErrorResponse {
  /** 请求标识（无法解析时为 null） */
  id: PredictDaemonRequestId | null;
  /** 失败标记 */
  ok: false;
  /** 错误信息 */
  error: string;
  /** 失败原因 */
  reason?: PredictFailureReason;
}

/** daemon 响应 */
export type PredictDaemonResponse =
  | PredictDaemonPingResponse
  | PredictDaemonCompleteResponse
  | PredictDaemonFeedbackResponse
  | PredictDaemonSyncResponse
  | PredictDaemonErrorResponse;

/** 端点解析选项 */
export interface PredictDaemonEndpointOptions {
  /** 运行平台 */
  platform?: string;
  /** 端点后缀 */
  suffix?: string;
}
