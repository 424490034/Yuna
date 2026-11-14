import type { Aria2TrackerSyncState } from '../types/monitor';
import type {
  TrackerListResponse,
  TrackerProxyConfig,
  TrackerSettings,
  TrackerState,
  TrackerSyncPhase,
} from './types';

/** Tracker 服务依赖 */
export interface TrackerServiceDeps {
  /** 读取配置 */
  loadSettings: () => TrackerSettings;
  /** 写入配置 */
  saveSettings: (settings: TrackerSettings) => void;
  /** 读取代理配置 */
  getProxy: () => TrackerProxyConfig;
  /** 状态文件路径 */
  getStateFilePath: () => string;
  /** 应用 Tracker 到引擎 */
  applyToEngine: (trackers: string[], blacklist: string[]) => Promise<void>;
  /** 上报同步状态 */
  report?: (state: Aria2TrackerSyncState) => void;
}

/** Tracker 同步管线宿主 */
export interface TrackerPipelineHost {
  /** 服务依赖 */
  deps: TrackerServiceDeps;
  /** 持久化状态 */
  state: TrackerState;
  /** 路由标识 */
  routeKey: string | undefined;
  /** 当前阶段 */
  phase: TrackerSyncPhase;
  /** 当前错误 */
  error: string;
  /** 读取配置 */
  getSettings(): TrackerSettings;
  /** 读取列表 */
  getList(): Promise<TrackerListResponse>;
  /** 持久化 */
  persist(): Promise<void>;
  /** 上报状态 */
  report(settings?: TrackerSettings): void;
  /** 重新选择 */
  reselect(settings?: TrackerSettings): void;
  /** 清理过期数据 */
  prune(settings: TrackerSettings): void;
  /** 应用到引擎 */
  applyEngine(settings: TrackerSettings): Promise<void>;
  /** 执行同步 */
  sync(trigger: 'manual' | 'scheduled' | 'retry'): Promise<TrackerListResponse>;
  /** 等待进行中的同步结束 */
  awaitInFlight(): Promise<void>;
}
