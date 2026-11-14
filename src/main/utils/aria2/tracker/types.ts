/** Tracker 协议类型 */
export type TrackerProtocol = 'http' | 'https' | 'udp' | 'ws' | 'wss';

/** Tracker 健康状态 */
export type TrackerHealthStatus =
  | 'healthy'
  | 'slow'
  | 'unreachable'
  | 'unknown';

/** Tracker 来源种类 */
export type TrackerSourceKind = 'tracker' | 'blacklist';

/** Tracker 来源模型 */
export interface TrackerSource {
  /** 来源唯一标识 */
  id: string;
  /** 来源展示名称 */
  label: string;
  /** 来源地址 */
  url: string;
  /** 是否内置来源 */
  builtin: boolean;
  /** 是否启用 */
  enabled: boolean;
  /** 是否 CDN 地址 */
  cdn: boolean;
}

/** 来源抓取失败原因 */
export type TrackerSourceFailure =
  | 'network'
  | 'http'
  | 'invalid'
  | 'limit'
  | 'missing-cache';

/** 来源抓取结果 */
export interface TrackerSourceFetchStatus {
  /** 是否成功 */
  ok: boolean;
  /** 解析出的 URL 数 */
  count: number;
  /** 耗时（毫秒） */
  elapsedMs: number;
  /** 解析出的 Tracker URL */
  urls?: string[];
  /** 是否命中 304 */
  notModified?: boolean;
  /** ETag */
  etag?: string;
  /** Last-Modified */
  lastModified?: string;
  /** 服务端建议的重试等待（毫秒） */
  retryAfterMs?: number;
  /** 失败原因 */
  failure?: TrackerSourceFailure;
  /** 失败原因（兼容旧字段） */
  error?: string;
}

/** 来源抓取聚合结果 */
export interface TrackerSyncResult {
  /** 全部抓取到的 Tracker */
  trackers: string[];
  /** 逐源抓取结果 */
  sourceStatus: Record<string, TrackerSourceFetchStatus>;
}

/** Tracker 来源快照 */
export interface TrackerSourceSnapshot {
  /** 来源唯一标识 */
  id: string;
  /** 来源地址 */
  url: string;
  /** 来源种类 */
  kind: TrackerSourceKind;
  /** 最近一次抓取到的 URL */
  urls: string[];
  /** 最近一次尝试时间 */
  lastAttemptAt: number | null;
  /** 最近一次成功时间 */
  lastSuccessAt: number | null;
  /** 内容变化时间 */
  contentChangedAt: number | null;
  /** ETag */
  etag?: string;
  /** Last-Modified */
  lastModified?: string;
  /** 最近失败原因 */
  error: TrackerSourceFailure | null;
  /** 连续失败次数 */
  failures: number;
  /** 下一次重试时间 */
  nextRetryAt: number | null;
}

/** 健康采样点 */
export interface TrackerHealthSample {
  /** 采样时间 */
  at: number;
  /** 是否成功 */
  ok: boolean;
}

/** Tracker 健康记录 */
export interface TrackerHealth {
  /** Tracker 地址 */
  url: string;
  /** 协议类型 */
  protocol: TrackerProtocol;
  /** 健康状态 */
  status: TrackerHealthStatus;
  /** 最近探测延迟（毫秒） */
  lastProbeMs: number | null;
  /** 最近探测时间 */
  lastProbeAt: number | null;
  /** 历史成功次数 */
  successCount: number;
  /** 历史失败次数 */
  failCount: number;
  /** 成功率 */
  successRate: number;
  /** 最近采样 */
  samples?: TrackerHealthSample[];
  /** 网络路由标识（代理指纹） */
  routeKey?: string;
  /** 探测证据来源 */
  evidence?: 'http' | 'udp' | 'none';
}

/** 候选淘汰原因 */
export type TrackerCandidateReason =
  | 'selected'
  | 'capacity'
  | 'blacklisted'
  | 'unsupported'
  | 'cooldown';

/** Tracker 候选 */
export interface TrackerCandidate {
  /** Tracker 地址 */
  url: string;
  /** 关联来源标识 */
  sourceIds: string[];
  /** 首次发现时间 */
  firstSeenAt: number;
  /** 当前处置原因 */
  reason: TrackerCandidateReason;
}

/** 同步运行记录 */
export interface TrackerSyncRun {
  /** 运行唯一标识 */
  id: string;
  /** 触发方式 */
  trigger: 'manual' | 'scheduled' | 'retry';
  /** 开始时间 */
  startedAt: number;
  /** 结束时间 */
  finishedAt: number;
  /** 结果 */
  outcome: 'success' | 'partial' | 'failed';
  /** 成功来源数 */
  successfulSources: number;
  /** 失败来源数 */
  failedSources: number;
  /** 新增数量 */
  added: number;
  /** 移除数量 */
  removed: number;
  /** 最终选中数量 */
  selected: number;
}

/** Tracker 持久化状态 */
export interface TrackerState {
  /** 状态版本 */
  version: number;
  /** 当前有效 Tracker */
  effective: string[];
  /** 当前黑名单 Tracker */
  blacklist: string[];
  /** 手动维护的黑名单 */
  manualBlacklist: string[];
  /** 健康记录 */
  healthMap: Record<string, TrackerHealth>;
  /** URL 到来源标识的映射 */
  sourceMap: Record<string, string[]>;
  /** 最近同步时间 */
  lastSyncAt: number | null;
  /** 最近探测时间 */
  lastProbeAt: number | null;
  /** 来源快照 */
  snapshots: Record<string, TrackerSourceSnapshot>;
  /** 候选列表 */
  candidates: TrackerCandidate[];
  /** 首次发现时间 */
  firstSeen: Record<string, number>;
  /** 同步历史 */
  history: TrackerSyncRun[];
  /** 最近一次尝试时间 */
  lastAttemptAt: number | null;
  /** 下一次检查时间 */
  nextCheckAt: number | null;
  /** 状态版本号 */
  revision: number;
  /** 是否存在待应用到引擎的变更 */
  pendingEngineApply: boolean;
}

/** Tracker 配置 */
export interface TrackerSettings {
  /** 是否自动同步 */
  autoSync: boolean;
  /** 同步间隔（小时） */
  syncIntervalHours: number;
  /** 是否启用 Tracker 来源 */
  sourcesEnabled: boolean;
  /** Tracker 来源 */
  sources: TrackerSource[];
  /** 是否启用黑名单来源 */
  blacklistEnabled: boolean;
  /** 黑名单来源 */
  blacklistSources: TrackerSource[];
  /** 是否启用健康探测 */
  probeEnabled: boolean;
  /** 探测超时（毫秒） */
  probeTimeoutMs: number;
  /** 健康延迟阈值（毫秒） */
  healthyThresholdMs: number;
  /** 最小成功率 */
  minSuccessRate: number;
  /** 最大 Tracker 数量 */
  maxTrackerCount: number;
}

/** 代理配置 */
export interface TrackerProxyConfig {
  /** 是否启用 */
  enable: boolean;
  /** 代理地址 */
  server: string;
  /** 代理作用域 */
  scope: string[];
  /** 绕过列表 */
  bypass?: string[];
}

export type * from './viewTypes';
