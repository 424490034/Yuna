/**
 * workerPayloadCore — worker RPC 请求的 structuredClone 安全化
 *
 * 职责：
 * - 递归剔除函数、Symbol 与不可克隆对象，避免 postMessage 抛 DataCloneError；
 * - 记录被剔除字段路径，便于诊断工具 schema/运行时配置污染；
 * - 保留普通对象、数组、日期、正则、Map、Set 与循环引用语义。
 */

/** 被剔除字段描述 */
export interface WorkerStrippedField {
  /** 字段路径（$ 为根） */
  path: string;
  /** 值类型 */
  kind: string;
}

/** 安全化选项 */
export interface SanitizeWorkerPayloadOptions {
  /** 剔除回调（用于日志/观测） */
  onStripped?: (field: WorkerStrippedField) => void;
}

/** 递归克隆值并剔除不可克隆成员 */
function cloneValue(
  value: unknown,
  path: string,
  seen: WeakMap<object, unknown>,
  options: SanitizeWorkerPayloadOptions,
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  const kind = typeof value;
  if (kind === 'function' || kind === 'symbol') {
    options.onStripped?.({ path, kind });
    return undefined;
  }
  if (kind !== 'object') {
    return value;
  }
  const objectValue = value as object;
  const cached = seen.get(objectValue);
  if (cached !== undefined) {
    return cached;
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  if (value instanceof ArrayBuffer) {
    return value.slice(0);
  }
  if (ArrayBuffer.isView(value)) {
    return value;
  }
  if (value instanceof Map) {
    const map = new Map<unknown, unknown>();
    seen.set(objectValue, map);
    for (const [key, entry] of value) {
      map.set(
        cloneValue(key, `${path}.<key>`, seen, options),
        cloneValue(entry, `${path}.<value>`, seen, options),
      );
    }
    return map;
  }
  if (value instanceof Set) {
    const set = new Set<unknown>();
    seen.set(objectValue, set);
    for (const entry of value) {
      set.add(cloneValue(entry, `${path}.<item>`, seen, options));
    }
    return set;
  }
  if (Array.isArray(value)) {
    const array: unknown[] = [];
    seen.set(objectValue, array);
    value.forEach((entry, index) => {
      array[index] = cloneValue(entry, `${path}[${index}]`, seen, options);
    });
    return array;
  }
  if (value instanceof Error) {
    options.onStripped?.({ path, kind: 'error' });
    return { name: value.name, message: value.message };
  }
  const record = value as Record<string, unknown>;
  const clone: Record<string, unknown> = {};
  seen.set(objectValue, clone);
  for (const key of Object.keys(record)) {
    clone[key] = cloneValue(record[key], `${path}.${key}`, seen, options);
  }
  return clone;
}

/**
 * 生成可安全 postMessage 的 worker 请求副本。
 * 函数/Symbol 会被剔除并回调报告；其余 JSON 数据保持等价。
 * @param value 原始请求
 * @param options 安全化选项
 * @returns 可克隆副本
 */
export function sanitizeWorkerPayload<T>(
  value: T,
  options: SanitizeWorkerPayloadOptions = {},
): T {
  return cloneValue(value, '$', new WeakMap<object, unknown>(), options) as T;
}
