import { probeTracker } from '../utils/trackerProbe';
import type { TrackerHealth, TrackerProtocol } from './types';

/** 探测选项 */
export interface TrackerProbeOptions {
  /** 超时（毫秒） */
  timeoutMs: number;
  /** 健康延迟阈值（毫秒） */
  healthyThresholdMs: number;
  /** 是否存在 HTTP 代理 */
  hasProxy?: boolean;
  /** 路由标识 */
  routeKey?: string;
}

/** 分组并发工作线程数 */
const GROUP_CONCURRENCY = 8;

/**
 * 从 URL 提取协议
 * @param url Tracker 地址
 * @returns 协议类型
 */
const resolveProtocol = (url: string): TrackerProtocol => {
  const protocol = url.split(':', 1)[0].toLowerCase();
  if (
    protocol === 'http' ||
    protocol === 'https' ||
    protocol === 'udp' ||
    protocol === 'ws' ||
    protocol === 'wss'
  ) {
    return protocol;
  }
  return 'ws';
};

/**
 * 按 host 分组
 * @param urls Tracker 列表
 * @returns host 到 URL 索引的分组
 */
const groupByHost = (urls: string[]): Map<string, number[]> => {
  const groups = new Map<string, number[]>();
  urls.forEach((url, index) => {
    let host = url;
    try {
      host = new URL(url).hostname;
    } catch {
      host = url;
    }
    const group = groups.get(host) ?? [];
    group.push(index);
    groups.set(host, group);
  });
  return groups;
};

/**
 * 构建未知健康记录
 * @param url Tracker 地址
 * @param now 当前时间
 * @param routeKey 路由标识
 * @returns 健康记录
 */
const createUnknown = (
  url: string,
  now: number,
  routeKey?: string,
): TrackerHealth => ({
  url,
  protocol: resolveProtocol(url),
  status: 'unknown',
  lastProbeMs: null,
  lastProbeAt: now,
  successCount: 0,
  failCount: 0,
  successRate: 0,
  routeKey,
  evidence: 'none',
});

/**
 * 探测单个 Tracker
 * @param url Tracker 地址
 * @param options 探测选项
 * @returns 健康记录
 */
const probeOne = async (
  url: string,
  options: TrackerProbeOptions,
): Promise<TrackerHealth> => {
  const now = Date.now();
  const protocol = resolveProtocol(url);
  const base = createUnknown(url, now, options.routeKey);

  // HTTP 代理无法承载 UDP announce，有代理时明确跳过而不是静默直连
  if (protocol === 'udp' && options.hasProxy) {
    return base;
  }
  if (protocol === 'ws' || protocol === 'wss') {
    return base;
  }

  const result = await probeTracker(url, options.timeoutMs);
  const status = !result.reachable
    ? 'unreachable'
    : result.latencyMs <= options.healthyThresholdMs
      ? 'healthy'
      : 'slow';
  return {
    ...base,
    status,
    lastProbeMs: result.reachable ? result.latencyMs : null,
    lastProbeAt: Date.now(),
    successCount: result.reachable ? 1 : 0,
    failCount: result.reachable ? 0 : 1,
    successRate: result.reachable ? 1 : 0,
    evidence: protocol === 'udp' ? 'udp' : 'http',
  };
};

/**
 * 批量探测 Tracker 健康状态
 * 同 host 分组内串行、分组间并发，避免对单一 host 制造突发请求
 * @param urls Tracker 列表
 * @param options 探测选项
 * @returns 与输入顺序对应的健康记录
 */
export const probeTrackerHealth = async (
  urls: string[],
  options: TrackerProbeOptions,
): Promise<TrackerHealth[]> => {
  const unique = [...new Set(urls.map((url) => url.trim()).filter(Boolean))];
  if (unique.length === 0) {
    return [];
  }
  const groups = [...groupByHost(unique).values()];
  const results: TrackerHealth[] = new Array(unique.length);
  let cursor = 0;

  await Promise.all(
    Array.from({ length: Math.min(GROUP_CONCURRENCY, groups.length) }, async () => {
      while (cursor < groups.length) {
        const group = groups[cursor];
        cursor += 1;
        for (const index of group) {
          results[index] = await probeOne(unique[index], options);
        }
      }
    }),
  );

  return results;
};
