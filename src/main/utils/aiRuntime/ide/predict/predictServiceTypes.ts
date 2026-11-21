/**
 * Predict 宿主服务共享类型：服务选项、运行状态、补全/反馈/同步结果与失败原因。
 * 仅描述宿主侧契约，不包含 UI 或网络能力。
 */

import type {
  NgramCompletion,
  NgramPredictorOptions,
  NgramPredictorStats,
} from './ngramPredictTypes';
import type { PredictHistoryCursorStatus } from './predictHistoryCursorCore';
import type { PredictHistoryDaemonOptions, PredictHistorySourceResult } from './predictHistoryTypes';
import type {
  PredictEngine,
  PredictFailureReason,
  PredictPolicy,
  PredictPolicyOverrides,
} from './predictPolicyCore';

/** 服务运行模式 */
export type PredictServiceMode = 'stopped' | 'local' | 'daemon';

/** 服务失败原因 */
export type PredictServiceFailureReason = PredictFailureReason | 'not-running' | 'invalid-state';

/** 服务失败结果 */
export interface PredictServiceFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定失败原因 */
  reason: PredictServiceFailureReason;
  /** 可读失败说明 */
  message: string;
}

/** 宿主服务选项 */
export interface PredictServiceOptions {
  /** 生效策略（缺省默认关闭） */
  policy?: PredictPolicy;
  /** 预测器选项（不含启用开关，启动时统一启用） */
  predictor?: Omit<NgramPredictorOptions, 'enabled'>;
  /** 是否通过本地 daemon 路由请求（缺省为进程内本地模式） */
  useDaemon?: boolean;
  /** daemon 端点（缺省按平台生成） */
  endpoint?: string;
  /** 历史增量来源（缺省不读取任何文件） */
  history?: PredictHistoryDaemonOptions;
  /** 时间源 */
  now?: () => number;
}

/** 最近一次历史摄取摘要 */
export interface PredictHistoryIngestSummary {
  /** 本次摄取提示数 */
  ingested: number;
  /** 本次忽略行数 */
  skipped: number;
  /** 是否因容量上限留下未读内容 */
  truncated: boolean;
  /** 各来源结果 */
  sources: PredictHistorySourceResult[];
}

/** 服务历史状态 */
export interface PredictServiceHistoryStatus {
  /** 是否配置了历史来源 */
  configured: boolean;
  /** 游标加载状态（未配置游标时为 null） */
  cursorStatus: PredictHistoryCursorStatus | null;
  /** 最近一次摄取摘要 */
  lastIngest: PredictHistoryIngestSummary | null;
}

/** 服务状态快照 */
export interface PredictServiceStatus {
  /** 是否运行中 */
  running: boolean;
  /** 运行模式 */
  mode: PredictServiceMode;
  /** 策略是否启用 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 生效引擎 */
  method: PredictEngine;
  /** daemon 端点（本地或停止时为 null） */
  endpoint: string | null;
  /** 服务进程号（daemon 模式为当前进程号，其余为 null） */
  pid: number | null;
  /** 当前连接数 */
  connections: number;
  /** 运行时长（毫秒） */
  uptimeMs: number;
  /** 预测器统计 */
  stats: NgramPredictorStats;
  /** 历史状态 */
  history: PredictServiceHistoryStatus;
}

/** 补全入参 */
export interface PredictCompleteInput {
  /** 光标前的完整文本 */
  before: string;
  /** 当前已输入前缀 */
  prefix: string;
  /** 请求指定引擎 */
  method?: string;
  /** 期望最大令牌数 */
  maxTokens?: number;
}

/** 补全成功结果 */
export interface PredictCompleteSuccess {
  /** 成功标记 */
  ok: true;
  /** 补全建议（低于阈值时为 null） */
  suggestion: NgramCompletion | null;
  /** 实际处理模式 */
  mode: PredictServiceMode;
}

/** 补全结果 */
export type PredictCompleteResult = PredictCompleteSuccess | PredictServiceFailure;

/** 反馈入参 */
export interface PredictFeedbackInput {
  /** 光标前的完整文本 */
  before: string;
  /** 建议的完整词 */
  suggestion: string;
  /** 是否被接受 */
  accepted: boolean;
}

/** 反馈成功结果 */
export interface PredictFeedbackSuccess {
  /** 成功标记 */
  ok: true;
  /** 反馈后的预测器统计 */
  stats: NgramPredictorStats;
}

/** 反馈结果 */
export type PredictFeedbackResult = PredictFeedbackSuccess | PredictServiceFailure;

/** 同步入参 */
export interface PredictSyncInput {
  /** 待观察的内联文本 */
  texts?: string[];
  /** 是否摄取历史来源（缺省为 true，未配置来源时不读取文件） */
  ingestHistory?: boolean;
}

/** 同步成功结果 */
export interface PredictSyncSuccess {
  /** 成功标记 */
  ok: true;
  /** 本次观察总数（历史与内联之和） */
  ingested: number;
  /** 本次忽略行数 */
  skipped: number;
  /** 是否因容量上限留下未读内容 */
  truncated: boolean;
  /** 各历史来源结果 */
  sources: PredictHistorySourceResult[];
  /** 同步后的预测器统计 */
  stats: NgramPredictorStats;
}

/** 同步结果 */
export type PredictSyncResult = PredictSyncSuccess | PredictServiceFailure;

/** 启动成功结果 */
export interface PredictStartSuccess {
  /** 成功标记 */
  ok: true;
  /** 启动后的服务状态 */
  status: PredictServiceStatus;
}

/** 启动结果 */
export type PredictStartResult = PredictStartSuccess | PredictServiceFailure;

/** 停止成功结果 */
export interface PredictStopSuccess {
  /** 成功标记 */
  ok: true;
  /** 停止后的服务状态 */
  status: PredictServiceStatus;
}

/** 停止结果 */
export type PredictStopResult = PredictStopSuccess | PredictServiceFailure;

/** 配置成功结果 */
export interface PredictConfigureSuccess {
  /** 成功标记 */
  ok: true;
  /** 配置后的生效策略 */
  policy: PredictPolicy;
}

/** 配置结果 */
export type PredictConfigureResult = PredictConfigureSuccess | PredictServiceFailure;

/** 宿主预测服务接口 */
export interface PredictService {
  /** 显式启动服务（默认关闭，必须调用） */
  start(): Promise<PredictStartResult>;
  /** 停止服务并回收 daemon、客户端与持久化资源 */
  stop(): Promise<PredictStopResult>;
  /** 读取当前状态快照 */
  status(): PredictServiceStatus;
  /** 请求补全 */
  complete(input: PredictCompleteInput): Promise<PredictCompleteResult>;
  /** 提交接受或拒绝反馈 */
  feedback(input: PredictFeedbackInput): Promise<PredictFeedbackResult>;
  /** 同步内联文本并增量摄取历史来源 */
  sync(input?: PredictSyncInput): Promise<PredictSyncResult>;
  /** 在停止状态更新策略 */
  configure(overrides: PredictPolicyOverrides): PredictConfigureResult;
}
