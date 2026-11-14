import {
  BUILTIN_BLACKLIST_SOURCES,
  BUILTIN_TRACKER_SOURCES,
  DEFAULT_TRACKER_SETTINGS,
} from './constants';
import type { TrackerSettings, TrackerSource } from './types';

/** 配置访问器 */
export interface TrackerConfigAccessor {
  /** 读取用户配置 */
  getUserConfig(key?: string, defaultValue?: unknown): unknown;
  /** 写入用户配置 */
  setUserConfig(key: string, value: unknown): void;
}

/** Tracker 配置存储键 */
const SETTINGS_KEY = 'tracker-settings';

/**
 * 限制数值范围
 * @param value 原始值
 * @param min 最小值
 * @param max 最大值
 * @param fallback 回退值
 * @returns 合法数值
 */
const clamp = (
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : fallback;
};

/**
 * 规范化来源列表
 * @param value 原始来源
 * @param fallback 回退来源
 * @returns 去重后的来源
 */
const normalizeSources = (
  value: unknown,
  fallback: TrackerSource[],
): TrackerSource[] => {
  if (!Array.isArray(value)) {
    return fallback;
  }
  const seen = new Set<string>();
  const result: TrackerSource[] = [];
  for (const item of value) {
    const source = item as Partial<TrackerSource>;
    if (!source || typeof source.url !== 'string') {
      continue;
    }
    const url = source.url.trim();
    if (!/^https?:\/\//i.test(url) || seen.has(url)) {
      continue;
    }
    seen.add(url);
    result.push({
      id:
        typeof source.id === 'string' && source.id
          ? source.id
          : `custom-${result.length}-${url.length}`,
      label: typeof source.label === 'string' && source.label ? source.label : url,
      url,
      builtin: Boolean(source.builtin),
      enabled: source.enabled !== false,
      cdn: Boolean(source.cdn),
    });
  }
  return result;
};

/**
 * 将旧版 URL 列表转换为来源模型
 * @param urls 旧版来源 URL
 * @returns 来源列表
 */
const fromLegacyUrls = (urls: string[]): TrackerSource[] => {
  const valid = urls.filter((url) => /^https?:\/\//i.test(url.trim()));
  const catalog = [...BUILTIN_TRACKER_SOURCES];
  const result = catalog.map((source) => ({
    ...source,
    enabled: valid.includes(source.url),
  }));
  for (const url of valid) {
    if (result.some((source) => source.url === url)) {
      continue;
    }
    result.push({
      id: `custom-${url.length}-${url.replace(/[^a-z0-9]/gi, '').slice(-12)}`,
      label: url,
      url,
      builtin: false,
      enabled: true,
      cdn: url.includes('cdn.jsdelivr.net'),
    });
  }
  return result;
};

/**
 * 读取 Tracker 配置
 * @param config 配置访问器
 * @returns Tracker 配置
 */
export const readTrackerSettings = (
  config: TrackerConfigAccessor,
): TrackerSettings => {
  const stored =
    (config.getUserConfig(SETTINGS_KEY) as Partial<TrackerSettings> | undefined) ??
    {};
  const legacyUrls =
    (config.getUserConfig('tracker-source', []) as string[] | undefined) ?? [];
  const sources = Array.isArray(stored.sources)
    ? normalizeSources(stored.sources, DEFAULT_TRACKER_SETTINGS.sources)
    : legacyUrls.length > 0
      ? fromLegacyUrls(legacyUrls)
      : DEFAULT_TRACKER_SETTINGS.sources;
  const blacklistSources = Array.isArray(stored.blacklistSources)
    ? normalizeSources(
        stored.blacklistSources,
        DEFAULT_TRACKER_SETTINGS.blacklistSources,
      )
    : BUILTIN_BLACKLIST_SOURCES;
  return {
    ...DEFAULT_TRACKER_SETTINGS,
    ...stored,
    autoSync: Boolean(
      config.getUserConfig('auto-sync-tracker', stored.autoSync ?? true),
    ),
    syncIntervalHours: clamp(
      config.getUserConfig(
        'tracker-sync-interval-hours',
        stored.syncIntervalHours ?? 12,
      ),
      1,
      168,
      12,
    ),
    sourcesEnabled: stored.sourcesEnabled !== false,
    blacklistEnabled: stored.blacklistEnabled !== false,
    sources,
    blacklistSources,
    probeEnabled: Boolean(
      config.getUserConfig('tracker-probe-enabled', stored.probeEnabled ?? true),
    ),
    probeTimeoutMs: clamp(stored.probeTimeoutMs ?? 5000, 1000, 30000, 5000),
    healthyThresholdMs: clamp(
      stored.healthyThresholdMs ?? 3000,
      500,
      10000,
      3000,
    ),
    minSuccessRate: clamp(
      config.getUserConfig('tracker-min-success-rate', stored.minSuccessRate ?? 0.5),
      0,
      1,
      0.5,
    ),
    maxTrackerCount: clamp(
      config.getUserConfig('tracker-max-count', stored.maxTrackerCount ?? 50),
      5,
      200,
      50,
    ),
  };
};

/**
 * 写入 Tracker 配置
 * 同时回写旧版配置键，保证设置页与新模型一致
 * @param config 配置访问器
 * @param settings 配置
 */
export const writeTrackerSettings = (
  config: TrackerConfigAccessor,
  settings: TrackerSettings,
): void => {
  config.setUserConfig(SETTINGS_KEY, settings);
  config.setUserConfig(
    'tracker-source',
    settings.sources.filter((source) => source.enabled).map((source) => source.url),
  );
  config.setUserConfig('auto-sync-tracker', settings.autoSync);
  config.setUserConfig('tracker-sync-interval-hours', settings.syncIntervalHours);
  config.setUserConfig('tracker-probe-enabled', settings.probeEnabled);
  config.setUserConfig('tracker-max-count', settings.maxTrackerCount);
  config.setUserConfig('tracker-min-success-rate', settings.minSuccessRate);
};
