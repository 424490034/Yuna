import {
  TRACKER_SOURCE_OPTIONS,
  XIU2_TRACKERS_BLACK_URL,
} from '../shared/constants';
import type { TrackerSettings, TrackerSource, TrackerState } from './types';

/** 来源快照最长保留时间（7 天） */
export const TRACKER_SOURCE_MAX_AGE_MS = 7 * 86_400_000;
/** 健康记录最长保留时间（7 天） */
export const TRACKER_HEALTH_MAX_AGE_MS = 7 * 86_400_000;
/** 健康探测新鲜窗口（12 小时） */
export const TRACKER_PROBE_FRESH_MS = 12 * 3_600_000;
/** 同步历史最长保留时间（30 天） */
export const TRACKER_HISTORY_MAX_AGE_MS = 30 * 86_400_000;
/** 候选数量上限 */
export const TRACKER_MAX_CANDIDATES = 10_000;
/** 单来源 URL 数量上限 */
export const TRACKER_MAX_SOURCE_URLS = 5_000;
/** 单来源响应体大小上限（2MB） */
export const TRACKER_MAX_SOURCE_BYTES = 2 * 1024 * 1024;
/** 同步历史条数上限 */
export const TRACKER_HISTORY_LIMIT = 100;
/** 健康采样条数上限 */
export const TRACKER_HEALTH_SAMPLE_LIMIT = 20;
/** 单次同步探测数量上限 */
export const TRACKER_PROBE_BATCH_LIMIT = 100;
/** 同 host 探测分组并发数 */
export const TRACKER_PROBE_GROUP_CONCURRENCY = 8;
/** 单来源抓取并发数 */
export const TRACKER_SOURCE_FETCH_CONCURRENCY = 4;
/** 来源抓取超时（毫秒） */
export const TRACKER_SOURCE_TIMEOUT_MS = 30_000;
/** 状态文件版本 */
export const TRACKER_STATE_VERSION = 2;
/** 状态文件名 */
export const TRACKER_STATE_FILE_NAME = 'tracker-state.json';
/** 失败重试退避梯度（毫秒） */
export const TRACKER_RETRY_DELAYS = [
  5 * 60_000,
  30 * 60_000,
  2 * 3_600_000,
  12 * 3_600_000,
];

/**
 * 将文本转为稳定的标识片段
 * @param value 原始文本
 * @returns 标识片段
 */
const slug = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** 内置 Tracker 来源目录 */
export const BUILTIN_TRACKER_SOURCES: TrackerSource[] = TRACKER_SOURCE_OPTIONS.flatMap(
  (group) =>
    group.options.map((option) => ({
      id: `builtin-${slug(group.label)}-${slug(option.label)}-${
        option.cdn ? 'cdn' : 'direct'
      }`,
      label: `${group.label}/${option.label}${option.cdn ? ' (CDN)' : ''}`,
      url: option.value,
      builtin: true,
      enabled: !option.cdn && option.label.includes('best'),
      cdn: option.cdn,
    })),
);

/** 内置黑名单来源目录 */
export const BUILTIN_BLACKLIST_SOURCES: TrackerSource[] = [
  {
    id: 'builtin-xiu2-blacklist',
    label: 'XIU2/TrackersListCollection (blacklist)',
    url: XIU2_TRACKERS_BLACK_URL,
    builtin: true,
    enabled: true,
    cdn: true,
  },
];

/** 默认 Tracker 配置 */
export const DEFAULT_TRACKER_SETTINGS: TrackerSettings = {
  autoSync: true,
  syncIntervalHours: 12,
  sourcesEnabled: true,
  sources: BUILTIN_TRACKER_SOURCES,
  blacklistEnabled: true,
  blacklistSources: BUILTIN_BLACKLIST_SOURCES,
  probeEnabled: true,
  probeTimeoutMs: 5000,
  healthyThresholdMs: 3000,
  minSuccessRate: 0.5,
  maxTrackerCount: 50,
};

/** 默认 Tracker 状态 */
export const createDefaultTrackerState = (): TrackerState => ({
  version: TRACKER_STATE_VERSION,
  effective: [],
  blacklist: [],
  manualBlacklist: [],
  healthMap: {},
  sourceMap: {},
  lastSyncAt: null,
  lastProbeAt: null,
  snapshots: {},
  candidates: [],
  firstSeen: {},
  history: [],
  lastAttemptAt: null,
  nextCheckAt: null,
  revision: 0,
  pendingEngineApply: false,
});
