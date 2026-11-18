import type { ServerSettings, UpdateSettingsOptions } from '../settings';

/** Tracker 传输协议 */
export type TrackerTransport = 'http' | 'https' | 'udp';

/** 单次探测样本 */
export interface TrackerProbeSample {
  /** 采样时间 */
  at: number;
  /** 是否成功 */
  ok: boolean;
  /** 耗时毫秒 */
  latencyMs: number;
}

/** 单个 Tracker 健康记录 */
export interface TrackerHealthEntry {
  /** Tracker 地址 */
  url: string;
  /** 传输协议 */
  transport: TrackerTransport;
  /** 最近一次是否可达 */
  reachable: boolean;
  /** HTTP 状态码，UDP 为 0 */
  status: number;
  /** 最近一次耗时毫秒 */
  latencyMs: number;
  /** 最近一次错误 */
  lastError: string;
  /** 最近一次探测时间 */
  lastProbeAt: number;
  /** 成功率，0 到 1 */
  successRate: number;
  /** 最近样本 */
  samples: TrackerProbeSample[];
}

/** 持久化健康状态 */
export interface TrackerState {
  /** 状态版本 */
  version: number;
  /** 更新时间 */
  updatedAt: number;
  /** 最近同步时间 */
  lastSyncAt: number | null;
  /** 按地址索引的健康记录 */
  entries: Record<string, TrackerHealthEntry>;
}

/** 单次探测结果 */
export interface TrackerProbeResult {
  /** Tracker 地址 */
  url: string;
  /** 传输协议 */
  transport: TrackerTransport;
  /** 是否可达 */
  reachable: boolean;
  /** HTTP 状态码，UDP 为 0 */
  status: number;
  /** 耗时毫秒 */
  latencyMs: number;
  /** 错误信息 */
  error: string;
  /** 探测时间 */
  probedAt: number;
}

/** 批量探测选项 */
export interface ProbeBatchOptions {
  /** 并发数 */
  concurrency?: number;
  /** 单条超时毫秒 */
  timeoutMs?: number;
  /** 最大探测数量 */
  maxTrackers?: number;
}

/** Tracker 设置视图 */
export interface TrackerStatusView {
  /** 配置的全部 Tracker */
  trackers: string[];
  /** 过滤后的有效 Tracker */
  effective: string[];
  /** 黑名单 */
  blacklist: string[];
  /** 健康记录 */
  health: Record<string, TrackerHealthEntry>;
  /** 最近同步时间 */
  lastSyncAt: number | null;
  /** 当前设置 */
  settings: ServerSettings;
}

/** 健康状态写入器 */
export interface TrackerStateStore {
  /** 读取状态，损坏时返回空状态 */
  read(): Promise<TrackerState>;
  /** 原子写入状态 */
  write(state: TrackerState): Promise<void>;
}

/** Tracker 服务依赖 */
export interface TrackerServiceOptions {
  /** 读取设置 */
  getSettings: () => Promise<ServerSettings>;
  /** 更新设置 */
  updateSettings: (
    input: Partial<ServerSettings>,
    options?: UpdateSettingsOptions,
  ) => Promise<ServerSettings>;
  /** 状态存储 */
  store: TrackerStateStore;
  /** 拉取远程列表 */
  fetchList: (url: string) => Promise<string[]>;
  /** 批量探测 */
  probe: (
    trackers: string[],
    options?: ProbeBatchOptions,
  ) => Promise<TrackerProbeResult[]>;
  /** 当前时间 */
  now?: () => number;
  /** 每条保留样本数 */
  maxSamples?: number;
  /** 有效列表最少样本数 */
  minSamples?: number;
}
