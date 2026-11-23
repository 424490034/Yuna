import { HttpError } from '../errors';
import { MAX_TRACKERS } from '../settings';
import { probeHttpTracker } from './httpProbe';
import type { ProbeBatchOptions, TrackerProbeResult } from './types';
import { probeUdpTracker } from './udpProbe';
import { parseProbeUrl, toTransport } from './urlPolicy';

/** 默认并发数 */
const DEFAULT_CONCURRENCY = 8;
/** 并发上限 */
const MAX_CONCURRENCY = 32;

/**
 * 探测单个 Tracker，异常转为失败结果
 * @param rawUrl Tracker 地址
 * @param options 探测选项
 * @returns 探测结果
 */
export const probeTracker = async (
  rawUrl: string,
  options: ProbeBatchOptions = {},
): Promise<TrackerProbeResult> => {
  try {
    const parsed = parseProbeUrl(rawUrl);
    const transport = toTransport(parsed);
    if (transport === 'udp') {
      return await probeUdpTracker(rawUrl, { timeoutMs: options.timeoutMs });
    }
    return await probeHttpTracker(rawUrl, { timeoutMs: options.timeoutMs });
  } catch (error) {
    const probedAt = Date.now();
    const message =
      error instanceof HttpError || error instanceof Error
        ? error.message
        : '探测失败';
    return {
      url: rawUrl,
      transport: rawUrl.startsWith('udp:') ? 'udp' : 'http',
      reachable: false,
      status: 0,
      latencyMs: 0,
      error: message,
      probedAt,
    };
  }
};

/**
 * 去重并截断到上限
 * @param trackers 原始列表
 * @param maxTrackers 最大数量
 * @returns 去重列表
 */
const prepare = (trackers: string[], maxTrackers: number): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tracker of trackers) {
    if (seen.has(tracker)) {
      continue;
    }
    seen.add(tracker);
    result.push(tracker);
    if (result.length >= maxTrackers) {
      break;
    }
  }
  return result;
};

/**
 * 有界并发探测 Tracker 列表
 * @param trackers Tracker 列表
 * @param options 探测选项
 * @returns 探测结果，顺序与输入一致
 */
export const probeTrackers = async (
  trackers: string[],
  options: ProbeBatchOptions = {},
): Promise<TrackerProbeResult[]> => {
  const maxTrackers = Math.min(options.maxTrackers ?? MAX_TRACKERS, MAX_TRACKERS);
  const unique = prepare(trackers, maxTrackers);
  const concurrency = Math.min(
    Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY),
    MAX_CONCURRENCY,
    Math.max(1, unique.length),
  );
  const results: TrackerProbeResult[] = new Array(unique.length);
  let cursor = 0;

  /**
   * 工作协程：循环领取任务
   */
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= unique.length) {
        return;
      }
      results[index] = await probeTracker(unique[index], options);
    }
  };

  await Promise.all(
    Array.from({ length: concurrency }, () => worker()),
  );
  return results;
};
