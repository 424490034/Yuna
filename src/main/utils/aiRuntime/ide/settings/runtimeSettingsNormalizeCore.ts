// info 运行时设置目录归一化：blobBroker / subagentWorker / accountPools / prewalkImplementation

// info 缺省上传器优先级（匿名公共图床默认关闭，需显式配置才启用）
const DEFAULT_BLOB_PRIORITY = ['provider-files', 'self-hosted'] as const;

// info 合法上传器标识
const BLOB_UPLOADER_IDS = new Set(['provider-files', 'self-hosted', 'anonymous']);

// info 缺省缓存容量（256MB）
const DEFAULT_BLOB_CAPACITY_BYTES = 256 * 1024 * 1024;

// info 缺省缓存 TTL（小时）
const DEFAULT_BLOB_TTL_HOURS = 168;

// info 缺省 worker 数量（0=按系统资源自动）
const DEFAULT_WORKER_COUNT = 0;

// info worker 数量上限（与运行时保守上限一致）
const MAX_WORKER_COUNT = 4;

// info 缺省 worker 空闲回收时间（60 秒）
const DEFAULT_WORKER_IDLE_TIMEOUT_MS = 60_000;

// info worker 空闲回收时间下限（5 秒）
const MIN_WORKER_IDLE_TIMEOUT_MS = 5_000;

// info worker 空闲回收时间上限（10 分钟）
const MAX_WORKER_IDLE_TIMEOUT_MS = 10 * 60_000;

// info 禁止作为对象键的原型键（防原型污染）
const UNSAFE_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// info 判断普通对象
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 判断键可安全写入普通对象（非空且非原型键）
function isSafeRecordKey(key: string): boolean {
  // info 去空白后的键（原型键判断与写入均使用该值）
  const trimmed = key.trim();
  return trimmed !== '' && !UNSAFE_RECORD_KEYS.has(trimmed);
}

// info 读取去空白字符串
function readTrimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// info 读取非负整数（非法回落缺省）
function readNonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

// info 读取钳制范围内的整数（非法回落缺省）
function readClampedInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

// info 归一上传器优先级：过滤非法项、去重；空结果回落缺省
function normalizeBlobPriority(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_BLOB_PRIORITY];
  }
  const priority: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && BLOB_UPLOADER_IDS.has(item) && !priority.includes(item)) {
      priority.push(item);
    }
  }
  return priority.length > 0 ? priority : [...DEFAULT_BLOB_PRIORITY];
}

// info 归一图像外链托管设置（缺省关闭；匿名图床不进入缺省优先级）
export function normalizeBlobBrokerSetting(value: unknown): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }
  // info provider 原生文件开关分区（坏形状回退空对象）
  const providerFiles = isPlainRecord(value.providerFiles) ? value.providerFiles : {};
  // info 自托管上传分区（坏形状回退空对象）
  const selfHosted = isPlainRecord(value.selfHosted) ? value.selfHosted : {};
  return {
    enabled: value.enabled === true,
    priority: normalizeBlobPriority(value.priority),
    providerFiles: {
      openai: providerFiles.openai !== false,
      anthropic: providerFiles.anthropic !== false,
    },
    selfHosted: {
      endpoint: readTrimmedText(selfHosted.endpoint),
      token: typeof selfHosted.token === 'string' ? selfHosted.token : '',
      fieldName: readTrimmedText(selfHosted.fieldName) || 'file',
    },
    cacheCapacityBytes: readNonNegativeInt(
      value.cacheCapacityBytes,
      DEFAULT_BLOB_CAPACITY_BYTES,
    ),
    ttlHours: readNonNegativeInt(value.ttlHours, DEFAULT_BLOB_TTL_HOURS),
  };
}

// info 归一 worker 线程子代理设置（0=自动，保留 0 不强制改为 1）
export function normalizeSubagentWorkerSetting(value: unknown): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }
  return {
    enabled: value.enabled === true,
    maxWorkers: readClampedInt(value.maxWorkers, DEFAULT_WORKER_COUNT, 0, MAX_WORKER_COUNT),
    idleTimeoutMs: readClampedInt(
      value.idleTimeoutMs,
      DEFAULT_WORKER_IDLE_TIMEOUT_MS,
      MIN_WORKER_IDLE_TIMEOUT_MS,
      MAX_WORKER_IDLE_TIMEOUT_MS,
    ),
  };
}

// info 归一账户池上限（0=不限）
function normalizePoolLimits(value: unknown): Record<string, number> {
  const limits = isPlainRecord(value) ? value : {};
  return {
    maxConcurrent: readNonNegativeInt(limits.maxConcurrent, 0),
    maxPerMinute: readNonNegativeInt(limits.maxPerMinute, 0),
    maxPerSession: readNonNegativeInt(limits.maxPerSession, 0),
  };
}

// info 归一单个账户池定义（空 id / 空账户回退 null 供调用方剔除）
function normalizePoolDefinition(id: string, value: unknown): Record<string, unknown> | null {
  const poolId = id.trim();
  if (!isSafeRecordKey(poolId) || !isPlainRecord(value)) {
    return null;
  }
  // info 账户列表去空白、去重、去空串
  const accounts = Array.isArray(value.accounts)
    ? [...new Set(value.accounts.map(readTrimmedText).filter((item) => item !== ''))]
    : [];
  if (accounts.length === 0) {
    return null;
  }
  return {
    id: poolId,
    label: readTrimmedText(value.label) || poolId,
    accounts,
    limits: normalizePoolLimits(value.limits),
  };
}

// info 归一子代理账户池设置（未配置返回空池，保持既有映射语义不变）
export function normalizeAccountPoolsSetting(value: unknown): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }
  // info 归一后的账户池定义表
  const pools: Record<string, unknown> = {};
  // info 原始账户池定义表（坏形状回退空对象）
  const rawPools = isPlainRecord(value.pools) ? value.pools : {};
  for (const [poolId, definition] of Object.entries(rawPools)) {
    const normalized = normalizePoolDefinition(poolId, definition);
    if (normalized) {
      pools[String(normalized.id)] = normalized;
    }
  }
  // info 子代理 → 账户池映射表
  const subagentPools: Record<string, string> = {};
  // info 原始子代理映射表（坏形状回退空对象）
  const rawSubagentPools = isPlainRecord(value.subagentPools) ? value.subagentPools : {};
  for (const [agentName, poolId] of Object.entries(rawSubagentPools)) {
    const name = readTrimmedText(agentName);
    const targetPoolId = readTrimmedText(poolId);
    if (isSafeRecordKey(name) && targetPoolId) {
      subagentPools[name] = targetPoolId;
    }
  }
  // info 缺省池（仅引用已存在池时保留）
  const defaultPoolId = readTrimmedText(value.defaultPoolId);
  return {
    pools,
    ...(defaultPoolId && Object.hasOwn(pools, defaultPoolId) ? { defaultPoolId } : {}),
    subagentPools,
  };
}

// info 归一 prewalk 实现即交接设置（缺省关闭）
export function normalizePrewalkImplementationSetting(value: unknown): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }
  return { enabled: value.enabled === true };
}
