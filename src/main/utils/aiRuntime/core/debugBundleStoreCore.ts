/**
 * 调试包落盘策略（纯逻辑）
 *
 * 口径：
 * - 单个调试包有字节上限，超限时优先丢弃最旧的事件/错误/备注；
 * - 上限可由环境变量覆盖，非法值回落默认；
 * - 组装失败时提供最小降级包。
 */

import { buildDebugBundle, serializeDebugBundle, type DebugBundle, type DebugBundleTruncation } from './debugBundleCore';

/** 默认单个调试包上限（2 MiB） */
export const DEBUG_BUNDLE_MAX_BYTES_DEFAULT = 2 * 1024 * 1024;

/** 默认保留文件数 */
export const DEBUG_BUNDLE_MAX_FILES_DEFAULT = 20;

/** 默认保留时长（7 天） */
export const DEBUG_BUNDLE_MAX_AGE_MS_DEFAULT = 7 * 24 * 60 * 60 * 1000;

/** 落盘上限环境变量：单包字节数 */
export const DEBUG_BUNDLE_MAX_BYTES_ENV = 'YUNA_RUNTIME_DEBUG_MAX_BYTES';

/** 落盘上限环境变量：保留文件数 */
export const DEBUG_BUNDLE_MAX_FILES_ENV = 'YUNA_RUNTIME_DEBUG_MAX_FILES';

/** 落盘上限环境变量：保留小时数 */
export const DEBUG_BUNDLE_MAX_AGE_HOURS_ENV = 'YUNA_RUNTIME_DEBUG_MAX_AGE_HOURS';

/** 调试包落盘上限 */
export interface DebugBundleLimits {
  /** 单包最大字节数 */
  maxBytes: number;
  /** 目录内最大文件数 */
  maxFiles: number;
  /** 文件最大保留时长（毫秒） */
  maxAgeMs: number;
}

/** 解析正整数，非法回落默认值 */
function readPositiveInt(raw: string | undefined, fallback: number): number {
  const value = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * 解析落盘上限（环境变量，非法值回落默认）
 *
 * @param env 环境变量
 * @returns 上限
 */
export function resolveDebugBundleLimits(env: NodeJS.ProcessEnv = process.env): DebugBundleLimits {
  const maxBytes = readPositiveInt(env[DEBUG_BUNDLE_MAX_BYTES_ENV], DEBUG_BUNDLE_MAX_BYTES_DEFAULT);
  const maxFiles = readPositiveInt(env[DEBUG_BUNDLE_MAX_FILES_ENV], DEBUG_BUNDLE_MAX_FILES_DEFAULT);
  const ageHours = readPositiveInt(
    env[DEBUG_BUNDLE_MAX_AGE_HOURS_ENV],
    DEBUG_BUNDLE_MAX_AGE_MS_DEFAULT / 3_600_000,
  );
  return {
    maxBytes: Math.max(1024, maxBytes),
    maxFiles: Math.max(1, maxFiles),
    maxAgeMs: ageHours * 3_600_000,
  };
}

/** 裁剪结论 */
export interface DebugBundleTrimResult {
  /** 裁剪后的调试包 */
  bundle: DebugBundle;
  /** 是否发生裁剪 */
  trimmed: boolean;
  /** 各集合丢弃数 */
  omitted: DebugBundleTruncation;
}

/** 序列化后的 UTF-8 字节数 */
function measure(bundle: DebugBundle, serialize: (bundle: DebugBundle) => string): number {
  return Buffer.byteLength(serialize(bundle), 'utf8');
}

/** 丢弃数组前半部分（保留较新条目） */
function halveFront<T>(items: readonly T[]): T[] {
  return items.slice(Math.ceil(items.length / 2));
}

/** 折半一个集合并累计丢弃数 */
function trimStage(
  bundle: DebugBundle,
  key: keyof DebugBundleTruncation,
  omitted: DebugBundleTruncation,
): DebugBundle {
  if (key === 'events') {
    const next = halveFront(bundle.events);
    omitted.events += bundle.events.length - next.length;
    return { ...bundle, events: next, truncation: { ...omitted } };
  }
  if (key === 'spans') {
    const next = halveFront(bundle.spans);
    omitted.spans += bundle.spans.length - next.length;
    return { ...bundle, spans: next, truncation: { ...omitted } };
  }
  if (key === 'errors') {
    const next = halveFront(bundle.errors);
    omitted.errors += bundle.errors.length - next.length;
    return { ...bundle, errors: next, truncation: { ...omitted } };
  }
  const next = halveFront(bundle.notes);
  omitted.notes += bundle.notes.length - next.length;
  return { ...bundle, notes: next, truncation: { ...omitted } };
}

/**
 * 按字节上限裁剪调试包
 *
 * @param input 调试包、上限与可选序列化函数
 * @returns 裁剪结论
 */
export function trimDebugBundleForSize(input: {
  bundle: DebugBundle;
  maxBytes: number;
  serialize?: (bundle: DebugBundle) => string;
}): DebugBundleTrimResult {
  const serialize = input.serialize ?? serializeDebugBundle;
  const omitted: DebugBundleTruncation = { events: 0, spans: 0, errors: 0, notes: 0 };
  let candidate: DebugBundle = {
    ...input.bundle,
    events: [...input.bundle.events],
    spans: [...input.bundle.spans],
    errors: [...input.bundle.errors],
    notes: [...input.bundle.notes],
  };
  if (measure(candidate, serialize) <= input.maxBytes) {
    return { bundle: candidate, trimmed: false, omitted };
  }
  const stages: Array<keyof DebugBundleTruncation> = ['events', 'spans', 'errors', 'notes'];
  for (const stage of stages) {
    while (candidate[stage].length > 0 && measure(candidate, serialize) > input.maxBytes) {
      candidate = trimStage(candidate, stage, omitted);
    }
  }
  // info 兜底：仍有超限时丢弃用量与体积环境字段，保证最终包一定小于上限
  if (measure(candidate, serialize) > input.maxBytes) {
    candidate = {
      ...candidate,
      versions: {},
      environment: {},
      usage: undefined,
      truncation: { ...omitted },
    };
  }
  const trimmed = omitted.events + omitted.spans + omitted.errors + omitted.notes > 0;
  return { bundle: candidate, trimmed, omitted };
}

/** 降级包输入 */
export interface DegradedDebugBundleInput {
  /** 降级原因（写入备注，落盘前统一脱敏） */
  reason: string;
  /** 生成时间 */
  now?: () => number;
}

/**
 * 构造最小降级包（只含生成时间与降级原因）
 *
 * @param input 降级原因与时间
 * @returns 调试包
 */
export function buildDegradedDebugBundle(input: DegradedDebugBundleInput): DebugBundle {
  return buildDebugBundle({ notes: [`degraded=${input.reason}`] }, input.now ?? Date.now);
}
