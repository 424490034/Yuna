import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomically } from '../../utils/atomicFile';
import type {
  TrackerHealthEntry,
  TrackerProbeResult,
  TrackerProbeSample,
  TrackerState,
  TrackerStateStore,
} from './types';

/** 状态版本 */
export const TRACKER_STATE_VERSION = 1;

/** 每条保留的样本数 */
export const DEFAULT_MAX_SAMPLES = 10;

/**
 * 创建空状态
 * @param now 当前时间
 * @returns 空状态
 */
export const createEmptyState = (now = Date.now()): TrackerState => ({
  version: TRACKER_STATE_VERSION,
  updatedAt: now,
  lastSyncAt: null,
  entries: {},
});

/**
 * 判断是否普通对象
 * @param value 待判断值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * 读取有限数字
 * @param value 原始值
 * @param fallback 默认值
 * @returns 有限数字
 */
const readNumber = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * 解析单个样本
 * @param value 原始值
 * @returns 样本或 null
 */
const parseSample = (value: unknown): TrackerProbeSample | null => {
  if (!isRecord(value)) {
    return null;
  }
  return {
    at: readNumber(value.at, 0),
    ok: value.ok === true,
    latencyMs: Math.max(0, readNumber(value.latencyMs, 0)),
  };
};

/**
 * 解析健康记录
 * @param url Tracker 地址
 * @param value 原始值
 * @returns 健康记录或 null
 */
const parseEntry = (
  url: string,
  value: unknown,
): TrackerHealthEntry | null => {
  if (!isRecord(value)) {
    return null;
  }
  const transport =
    value.transport === 'udp' || value.transport === 'https'
      ? value.transport
      : 'http';
  const samples = Array.isArray(value.samples)
    ? value.samples
        .map((item) => parseSample(item))
        .filter((item): item is TrackerProbeSample => item !== null)
    : [];
  return {
    url,
    transport,
    reachable: value.reachable === true,
    status: Math.max(0, readNumber(value.status, 0)),
    latencyMs: Math.max(0, readNumber(value.latencyMs, 0)),
    lastError: typeof value.lastError === 'string' ? value.lastError : '',
    lastProbeAt: Math.max(0, readNumber(value.lastProbeAt, 0)),
    successRate: Math.min(1, Math.max(0, readNumber(value.successRate, 0))),
    samples,
  };
};

/**
 * 解析状态 JSON，损坏条目直接丢弃
 * @param raw 原始文本
 * @returns 合法状态
 */
export const parseTrackerState = (raw: string): TrackerState => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return createEmptyState();
  }
  if (!isRecord(parsed) || !isRecord(parsed.entries)) {
    return createEmptyState();
  }
  const entries: Record<string, TrackerHealthEntry> = {};
  for (const [url, value] of Object.entries(parsed.entries)) {
    const entry = parseEntry(url, value);
    if (entry) {
      entries[url] = entry;
    }
  }
  return {
    version: TRACKER_STATE_VERSION,
    updatedAt: readNumber(parsed.updatedAt, Date.now()),
    lastSyncAt:
      typeof parsed.lastSyncAt === 'number' &&
      Number.isFinite(parsed.lastSyncAt)
        ? parsed.lastSyncAt
        : null,
    entries,
  };
};

/** 基于 JSON 文件的健康状态存储 */
export class FileTrackerStateStore implements TrackerStateStore {
  /** 状态文件路径 */
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
  }

  /**
   * 读取状态，缺失或损坏时返回空状态
   * @returns 状态
   */
  async read(): Promise<TrackerState> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return parseTrackerState(raw);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return createEmptyState();
      }
      return createEmptyState();
    }
  }

  /**
   * 原子写入状态
   * @param state 状态
   */
  async write(state: TrackerState): Promise<void> {
    await writeFileAtomically(
      this.filePath,
      `${JSON.stringify(state, null, 2)}\n`,
    );
  }
}

/**
 * 合并探测结果并刷新成功率
 * @param state 原状态
 * @param results 探测结果
 * @param now 当前时间
 * @param maxSamples 每条保留样本数
 * @returns 新状态
 */
export const mergeProbeResults = (
  state: TrackerState,
  results: TrackerProbeResult[],
  now: number,
  maxSamples = DEFAULT_MAX_SAMPLES,
): TrackerState => {
  const entries = { ...state.entries };
  for (const result of results) {
    const previous = entries[result.url];
    const sample: TrackerProbeSample = {
      at: result.probedAt,
      ok: result.reachable,
      latencyMs: result.latencyMs,
    };
    const samples = [...(previous?.samples ?? []), sample].slice(-maxSamples);
    const successCount = samples.filter((item) => item.ok).length;
    entries[result.url] = {
      url: result.url,
      transport: result.transport,
      reachable: result.reachable,
      status: result.status,
      latencyMs: result.latencyMs,
      lastError: result.error,
      lastProbeAt: result.probedAt,
      successRate: samples.length > 0 ? successCount / samples.length : 0,
      samples,
    };
  }
  return {
    ...state,
    updatedAt: now,
    lastSyncAt: state.lastSyncAt,
    entries,
  };
};
