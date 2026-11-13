import type {
  TrackerCandidate,
  TrackerCandidateReason,
  TrackerSelectInput,
  TrackerSelectResult,
  TrackerSource,
  TrackerSourceKind,
  TrackerSourceSnapshot,
} from './types';
import { TRACKER_MAX_CANDIDATES, TRACKER_SOURCE_MAX_AGE_MS } from './constants';
import {
  countConsecutiveFailures,
  isFreshHealth,
  scoreTrackerCandidate,
} from './health';

/** 支持的 Tracker 协议 */
const SUPPORTED_PROTOCOLS = ['http:', 'https:', 'udp:', 'ws:', 'wss:'];

/**
 * 生成来源键
 * @param kind 来源种类
 * @param id 来源标识
 * @returns 来源键
 */
export const sourceKey = (kind: TrackerSourceKind, id: string): string =>
  `${kind}:${id}`;

/**
 * 规范化 Tracker URL
 * @param value 原始地址
 * @returns 规范化地址，无法识别时返回 null
 */
export const normalizeTrackerUrl = (value: string): string | null => {
  try {
    const url = new URL(value.trim());
    if (!SUPPORTED_PROTOCOLS.includes(url.protocol)) {
      return null;
    }
    if (!url.hostname) {
      return null;
    }
    if (url.protocol === 'udp:' && !url.port) {
      return null;
    }
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
};

/**
 * 判断 Tracker 是否受支持
 * @param url Tracker 地址
 * @returns 是否为 HTTP/UDP 协议
 */
export const isSupportedTrackerUrl = (url: string): boolean =>
  /^(https?|udp):/i.test(url);

/**
 * 收集来源 URL
 * @param sources 来源列表
 * @param snapshots 来源快照
 * @param kind 来源种类
 * @param now 当前时间
 * @returns URL 到来源标识的映射
 */
export const collectSourceUrls = (
  sources: TrackerSource[],
  snapshots: Record<string, TrackerSourceSnapshot>,
  kind: TrackerSourceKind,
  now: number,
): Record<string, string[]> => {
  const urls: Record<string, string[]> = {};
  for (const source of sources) {
    if (!source.enabled) {
      continue;
    }
    const snapshot = snapshots[sourceKey(kind, source.id)];
    const valid =
      snapshot &&
      snapshot.url === source.url &&
      snapshot.lastSuccessAt !== null &&
      now - snapshot.lastSuccessAt <= TRACKER_SOURCE_MAX_AGE_MS;
    if (!valid) {
      continue;
    }
    for (const raw of snapshot.urls) {
      const url = normalizeTrackerUrl(raw);
      if (!url) {
        continue;
      }
      const owners = urls[url] ?? [];
      if (!owners.includes(source.id)) {
        owners.push(source.id);
      }
      urls[url] = owners;
    }
  }
  return urls;
};

/**
 * 选择 Tracker 列表
 * @param input 选择输入
 * @returns 选择结果
 */
export const selectTrackers = (
  input: TrackerSelectInput,
): TrackerSelectResult => {
  const { settings, snapshots, health, now, routeKey } = input;
  const sourceMap = settings.sourcesEnabled
    ? collectSourceUrls(settings.sources, snapshots, 'tracker', now)
    : {};
  const blockedMap = settings.blacklistEnabled
    ? collectSourceUrls(
        settings.blacklistSources,
        snapshots,
        'blacklist',
        now,
      )
    : {};
  const blocked = new Set(Object.keys(blockedMap));
  for (const url of input.manualBlacklist ?? []) {
    const normalized = normalizeTrackerUrl(url);
    if (normalized) {
      blocked.add(normalized);
    }
  }
  const previous = new Set(input.previous);
  const firstSeen = { ...input.firstSeen };

  const candidates: TrackerCandidate[] = Object.entries(sourceMap)
    .slice(0, TRACKER_MAX_CANDIDATES)
    .map(([url, sourceIds]) => {
      firstSeen[url] ??= now;
      const sample = health[url];
      const recent = isFreshHealth(sample, now, routeKey);
      const consecutiveFailures = countConsecutiveFailures(sample);
      let reason: TrackerCandidateReason = 'capacity';
      if (blocked.has(url)) {
        reason = 'blacklisted';
      } else if (!isSupportedTrackerUrl(url)) {
        reason = 'unsupported';
      } else if (
        settings.probeEnabled &&
        recent &&
        consecutiveFailures >= 3 &&
        (sample?.successRate ?? 0) < settings.minSuccessRate
      ) {
        reason = 'cooldown';
      }
      return { url, sourceIds, firstSeenAt: firstSeen[url], reason };
    });

  const eligible = candidates.filter(
    (candidate) => candidate.reason === 'capacity',
  );
  eligible.sort(
    (left, right) =>
      scoreTrackerCandidate(health[right.url], now, routeKey, previous, right.url) -
        scoreTrackerCandidate(health[left.url], now, routeKey, previous, left.url) ||
      left.url.localeCompare(right.url),
  );

  const effective: string[] = [];
  const hosts = new Set<string>();
  const target = Math.min(settings.maxTrackerCount, eligible.length);

  /** 追加一个候选并标记来源 host */
  const add = (candidate: TrackerCandidate) => {
    effective.push(candidate.url);
    try {
      hosts.add(new URL(candidate.url).hostname);
    } catch {
      hosts.add(candidate.url);
    }
    candidate.reason = 'selected';
  };

  const explorers = settings.probeEnabled
    ? eligible
        .filter((candidate) => !isFreshHealth(health[candidate.url], now, routeKey))
        .slice(0, Math.max(1, Math.floor(settings.maxTrackerCount / 10)))
    : [];
  const ranked = eligible.filter((candidate) => !explorers.includes(candidate));
  for (const candidate of ranked) {
    if (effective.length >= target - explorers.length) {
      break;
    }
    let host = candidate.url;
    try {
      host = new URL(candidate.url).hostname;
    } catch {
      host = candidate.url;
    }
    if (!hosts.has(host)) {
      add(candidate);
    }
  }
  for (const candidate of explorers) {
    if (effective.length < target) {
      add(candidate);
    }
  }
  for (const candidate of eligible) {
    if (effective.length >= target) {
      break;
    }
    if (candidate.reason !== 'selected') {
      add(candidate);
    }
  }

  const allUrls = new Set([...Object.keys(blockedMap), ...Object.keys(sourceMap)]);
  const mergedSourceMap: Record<string, string[]> = {};
  for (const url of allUrls) {
    mergedSourceMap[url] = [
      ...new Set([...(sourceMap[url] ?? []), ...(blockedMap[url] ?? [])]),
    ];
  }

  return {
    effective,
    blacklist: [...new Set([...blocked])],
    sourceMap: mergedSourceMap,
    candidates,
    firstSeen,
  };
};
