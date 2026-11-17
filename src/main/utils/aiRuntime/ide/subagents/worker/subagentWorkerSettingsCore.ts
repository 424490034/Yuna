/**
 * subagentWorkerSettingsCore — worker 线程子代理执行设置（纯逻辑层）
 *
 * 口径：
 * - 默认关闭，关闭时子代理完全走原进程内路径（零行为变化）；
 * - 最大 worker 数按 CPU 与内存保守取值（不可超过 4，且至少 1）；
 * - 空闲回收时间有下限（避免频繁启停）与上限（避免长期驻留）。
 */

/** worker 线程子代理设置 */
export interface SubagentWorkerSettings {
  /** 是否启用 worker 执行（默认关闭） */
  enabled: boolean;
  /** 最大 worker 数（并发上限） */
  maxWorkers: number;
  /** 空闲回收时间（毫秒） */
  idleTimeoutMs: number;
}

/** 缺省空闲回收时间（60 秒） */
export const SUBAGENT_WORKER_DEFAULT_IDLE_TIMEOUT_MS = 60_000;

/** 空闲回收时间下限（5 秒） */
export const SUBAGENT_WORKER_MIN_IDLE_TIMEOUT_MS = 5_000;

/** 空闲回收时间上限（10 分钟） */
export const SUBAGENT_WORKER_MAX_IDLE_TIMEOUT_MS = 10 * 60_000;

/** 保守 worker 数上限（CPU/内存再充裕也不超过 4，防主进程内存翻倍） */
export const SUBAGENT_WORKER_CONSERVATIVE_CAP = 4;

/** 单个 worker 预留内存（1.5 GiB；留足模型流与工具结果的堆开销） */
const SUBAGENT_WORKER_MEMORY_PER_WORKER_BYTES = 1.5 * 1024 * 1024 * 1024;

/** 系统资源最小形状（便于单测注入） */
export interface SubagentWorkerSystemResources {
  /** CPU 逻辑核数 */
  cpuCount: number;
  /** 总内存字节数 */
  totalMemoryBytes: number;
}

/** 归一整数字段（非法值返回 null） */
function readPositiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.floor(value);
}

/**
 * 按 CPU 与内存计算保守最大 worker 数。
 * 规则：CPU 核数一半、内存每 1.5 GiB 一个，取较小值，再夹到 [1, 4]。
 */
export function resolveConservativeWorkerLimit(
  resources: SubagentWorkerSystemResources,
): number {
  const cpuCount = readPositiveInt(resources.cpuCount) ?? 1;
  const totalMemory = readPositiveInt(resources.totalMemoryBytes) ?? 0;
  const byCpu = Math.max(1, Math.floor(cpuCount / 2));
  const byMemory = Math.max(1, Math.floor(totalMemory / SUBAGENT_WORKER_MEMORY_PER_WORKER_BYTES));
  return Math.min(SUBAGENT_WORKER_CONSERVATIVE_CAP, Math.min(byCpu, byMemory));
}

/** 夹取空闲回收时间（非法回退缺省） */
function clampIdleTimeout(value: unknown): number {
  const parsed = readPositiveInt(value);
  if (parsed === null) {
    return SUBAGENT_WORKER_DEFAULT_IDLE_TIMEOUT_MS;
  }
  return Math.min(
    SUBAGENT_WORKER_MAX_IDLE_TIMEOUT_MS,
    Math.max(SUBAGENT_WORKER_MIN_IDLE_TIMEOUT_MS, parsed),
  );
}

/**
 * 判断本轮是否走 worker 执行路径。
 * 关闭开关或模型不支持原生工具调用时返回 false（进程内路径零行为变化）。
 */
export function shouldUseSubagentWorkerExecution(input: {
  /** worker 设置 */
  settings: SubagentWorkerSettings;
  /** 模型是否支持原生工具调用 */
  supportsNativeTools: boolean;
}): boolean {
  return input.settings.enabled && input.supportsNativeTools;
}

/**
 * 解析 worker 设置（`agent.subagentWorker`）。
 * 缺省 enabled=false；maxWorkers 缺省按系统资源保守值；idleTimeoutMs 缺省 60 秒。
 */
export function parseSubagentWorkerSettings(
  raw: unknown,
  resources: SubagentWorkerSystemResources,
): SubagentWorkerSettings {
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const conservative = resolveConservativeWorkerLimit(resources);
  const configuredMax = readPositiveInt(record.maxWorkers);
  const maxWorkers =
    configuredMax === null
      ? conservative
      : Math.min(SUBAGENT_WORKER_CONSERVATIVE_CAP, configuredMax);
  return {
    enabled: record.enabled === true,
    maxWorkers: Math.max(1, maxWorkers),
    idleTimeoutMs: clampIdleTimeout(record.idleTimeoutMs),
  };
}
