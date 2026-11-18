import type { ServerSettings, UpdateSettingsOptions } from '../settings';
import { fetchTrackerList } from '../trackerSync';
import { probeTrackers } from './probe';
import { TrackerService } from './service';
import { FileTrackerStateStore } from './state';
import type {
  ProbeBatchOptions,
  TrackerProbeResult,
  TrackerStateStore,
} from './types';

export { probeTracker, probeTrackers } from './probe';
export { probeHttpTracker } from './httpProbe';
export { probeUdpTracker } from './udpProbe';
export { computeEffectiveTrackers, MIN_HEALTH_SAMPLES } from './effective';
export {
  FileTrackerStateStore,
  createEmptyState,
  mergeProbeResults,
  parseTrackerState,
} from './state';
export { TrackerService } from './service';
export { TrackerSyncScheduler } from './scheduler';
export type {
  ProbeBatchOptions,
  TrackerHealthEntry,
  TrackerProbeResult,
  TrackerProbeSample,
  TrackerState,
  TrackerStateStore,
  TrackerStatusView,
  TrackerTransport,
} from './types';

/** 创建 Tracker 服务选项 */
export interface CreateTrackerServiceOptions {
  /** 读取设置 */
  getSettings: () => Promise<ServerSettings>;
  /** 更新设置 */
  updateSettings: (
    input: Partial<ServerSettings>,
    options?: UpdateSettingsOptions,
  ) => Promise<ServerSettings>;
  /** 状态文件路径 */
  stateFile: string;
  /** 自定义状态存储 */
  store?: TrackerStateStore;
  /** 自定义列表拉取 */
  fetchList?: (url: string) => Promise<string[]>;
  /** 自定义探测 */
  probe?: (
    trackers: string[],
    options?: ProbeBatchOptions,
  ) => Promise<TrackerProbeResult[]>;
  /** 当前时间 */
  now?: () => number;
  /** 每条保留样本数 */
  maxSamples?: number;
  /** 最少样本数 */
  minSamples?: number;
}

/**
 * 创建 Tracker 健康服务
 * @param options 服务选项
 * @returns Tracker 服务
 */
export const createTrackerService = (
  options: CreateTrackerServiceOptions,
): TrackerService =>
  new TrackerService({
    getSettings: options.getSettings,
    updateSettings: options.updateSettings,
    store: options.store ?? new FileTrackerStateStore(options.stateFile),
    fetchList: options.fetchList ?? fetchTrackerList,
    probe: options.probe ?? probeTrackers,
    now: options.now,
    maxSamples: options.maxSamples,
    minSamples: options.minSamples,
  });
