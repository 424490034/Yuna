import { formatLocalizedDateTime } from '../../i18n';
import type {
  TrackerHealth,
  TrackerListResponse,
  TrackerSource,
} from '../../../../../../main/utils/aria2/tracker/types';

/** 有效 Tracker 行 */
export interface EffectiveTrackerRow {
  /** Tracker 地址 */
  url: string;
  /** 健康状态 */
  health: TrackerHealth['status'];
  /** 最近延迟 */
  responseTimeMs: number | null;
  /** 最近探测时间 */
  lastProbedAt: string | null;
  /** 来源标签 */
  sourceLabels: string;
}

/** 黑名单 Tracker 行 */
export interface BlacklistTrackerRow {
  /** Tracker 地址 */
  url: string;
  /** 来源标签 */
  sourceLabels: string;
}

/** 来源状态汇总 */
export type TrackerSourceState =
  | 'fresh'
  | 'cached'
  | 'expired'
  | 'failed'
  | 'pending';

/**
 * 格式化时间
 * @param value 时间戳
 * @returns 本地时间文本
 */
export const formatTrackerTime = (value: number | null | undefined): string =>
  value == null ? '—' : formatLocalizedDateTime(value);

/**
 * 构建来源标签映射
 * @param sources 来源
 * @returns 来源标识到标签的映射
 */
const buildSourceLabels = (
  sources: TrackerSource[],
): Map<string, string> => new Map(sources.map((source) => [source.id, source.label]));

/**
 * 构建有效 Tracker 行
 * @param list 列表响应
 * @param filter 搜索词
 * @returns 过滤后的行
 */
export const buildEffectiveRows = (
  list: TrackerListResponse | undefined,
  filter: string,
): EffectiveTrackerRow[] => {
  if (!list) {
    return [];
  }
  const labels = buildSourceLabels(list.settings.sources);
  const needle = filter.trim().toLowerCase();
  return list.effective
    .map((url) => {
      const health = list.healthMap[url];
      const sourceLabels = (list.sourceMap[url] ?? [])
        .map((id) => labels.get(id))
        .filter((label): label is string => Boolean(label))
        .join(', ');
      return {
        url,
        health: health?.status ?? 'unknown',
        responseTimeMs: health?.lastProbeMs ?? null,
        lastProbedAt: health?.lastProbeAt
          ? formatLocalizedDateTime(health.lastProbeAt)
          : null,
        sourceLabels,
      };
    })
    .filter((row) =>
      needle
        ? row.url.toLowerCase().includes(needle) ||
          row.sourceLabels.toLowerCase().includes(needle)
        : true,
    );
};

/**
 * 构建黑名单行
 * @param list 列表响应
 * @param filter 搜索词
 * @returns 过滤后的行
 */
export const buildBlacklistRows = (
  list: TrackerListResponse | undefined,
  filter: string,
): BlacklistTrackerRow[] => {
  if (!list) {
    return [];
  }
  const labels = buildSourceLabels([
    ...list.settings.sources,
    ...list.settings.blacklistSources,
  ]);
  const needle = filter.trim().toLowerCase();
  return list.blacklist
    .map((url) => ({
      url,
      sourceLabels: (list.sourceMap[url] ?? [])
        .map((id) => labels.get(id))
        .filter((label): label is string => Boolean(label))
        .join(', '),
    }))
    .filter((row) =>
      needle
        ? row.url.toLowerCase().includes(needle) ||
          row.sourceLabels.toLowerCase().includes(needle)
        : true,
    );
};

/**
 * 将 URL 列表合并为来源模型
 * @param catalog 内置来源
 * @param current 当前来源
 * @param urls URL 列表
 * @returns 合并后的来源
 */
export const mergeSourceUrls = (
  catalog: TrackerSource[],
  current: TrackerSource[],
  urls: string[],
): TrackerSource[] => {
  const normalized = new Set(urls.map((url) => url.trim()).filter(Boolean));
  const known = new Map(
    [...catalog, ...current].map((source) => [source.url, source]),
  );
  const result = catalog.map((source) => ({
    ...source,
    enabled: normalized.has(source.url),
  }));
  for (const url of normalized) {
    if (result.some((source) => source.url === url)) {
      continue;
    }
    const existing = known.get(url);
    result.push({
      id: existing?.id ?? `custom-${result.length}-${url.length}`,
      label: existing?.label ?? url,
      url,
      builtin: false,
      enabled: true,
      cdn: existing?.cdn ?? url.includes('cdn.jsdelivr.net'),
    });
  }
  return result;
};

/**
 * 计算来源同步状态
 * @param list 列表响应
 * @param kind 来源种类
 * @param source 来源
 * @returns 来源状态
 */
export const resolveSourceState = (
  list: TrackerListResponse,
  kind: 'tracker' | 'blacklist',
  source: TrackerSource,
): TrackerSourceState => {
  const snapshot = list.snapshots[`${kind}:${source.id}`];
  if (!snapshot || snapshot.url !== source.url) {
    return 'pending';
  }
  if (snapshot.lastSuccessAt == null) {
    return snapshot.error ? 'failed' : 'pending';
  }
  const expired = Date.now() - snapshot.lastSuccessAt > 7 * 86_400_000;
  if (expired) {
    return 'expired';
  }
  return snapshot.error ? 'cached' : 'fresh';
};
