import type { Aria2TrackerSyncState } from '../types/monitor';
import type {
  TrackerCandidate,
  TrackerHealth,
  TrackerSettings,
  TrackerSource,
  TrackerSourceSnapshot,
  TrackerSyncRun,
} from './types';

/** 同步阶段 */
export type TrackerSyncPhase =
  | 'idle'
  | 'fetching'
  | 'probing'
  | 'applying'
  | 'failed';

/** Tracker 列表响应 */
export interface TrackerListResponse {
  /** 有效 Tracker */
  effective: string[];
  /** 黑名单 */
  blacklist: string[];
  /** 手动黑名单 */
  manualBlacklist: string[];
  /** 健康记录 */
  healthMap: Record<string, TrackerHealth>;
  /** URL 到来源映射 */
  sourceMap: Record<string, string[]>;
  /** 来源快照 */
  snapshots: Record<string, TrackerSourceSnapshot>;
  /** 候选 */
  candidates: TrackerCandidate[];
  /** 同步历史 */
  history: TrackerSyncRun[];
  /** 首次发现时间 */
  firstSeen: Record<string, number>;
  /** 最近同步时间 */
  lastSyncAt: number | null;
  /** 最近探测时间 */
  lastProbeAt: number | null;
  /** 最近尝试时间 */
  lastAttemptAt: number | null;
  /** 下一次检查时间 */
  nextCheckAt: number | null;
  /** 状态版本号 */
  revision: number;
  /** 是否待应用 */
  pendingEngineApply: boolean;
  /** 当前配置 */
  settings: TrackerSettings;
  /** 兼容旧状态的同步视图 */
  sync: Aria2TrackerSyncState;
  /** 内置来源目录 */
  builtinSources: TrackerSource[];
}

/** 选择器输入 */
export interface TrackerSelectInput {
  /** 配置 */
  settings: TrackerSettings;
  /** 来源快照 */
  snapshots: Record<string, TrackerSourceSnapshot>;
  /** 健康记录 */
  health: Record<string, TrackerHealth>;
  /** 上一次选择结果 */
  previous: string[];
  /** 首次发现时间 */
  firstSeen: Record<string, number>;
  /** 当前时间 */
  now: number;
  /** 路由标识 */
  routeKey?: string;
  /** 手动维护的黑名单 */
  manualBlacklist?: string[];
}

/** 选择器输出 */
export interface TrackerSelectResult {
  /** 有效 Tracker */
  effective: string[];
  /** 黑名单 */
  blacklist: string[];
  /** URL 到来源映射 */
  sourceMap: Record<string, string[]>;
  /** 候选 */
  candidates: TrackerCandidate[];
  /** 首次发现时间 */
  firstSeen: Record<string, number>;
}
