/**
 * endpointTypeCacheCore — 端点指纹探测结果缓存（进程内，不可变键，带 TTL）
 *
 * 口径：
 * - 缓存键为 provider + 脱敏 baseUrl（剥离凭据/查询/片段），避免凭据泄漏进键；
 * - 命中引擎结果的保鲜期为 7 天，未命中为 1 天（未识别服务器可能被更新规则重新识别）。
 */

/** 端点指纹探测结果 */
export interface EndpointTypeDetection {
  /** 探测完成时间（epoch ms） */
  checkedAt: number;
  /** 命中的端点类型；未命中缺省 */
  type?: string;
  /** 命中规则证据串；未命中缺省 */
  evidence?: string;
}

/** 一天毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 命中引擎结果的保鲜期（引擎很少在同一 URL 后变化） */
export const DETECTED_MAX_AGE_MS = 7 * DAY_MS;

/** 未命中的保鲜期（更新规则或重启引擎后可能重新识别） */
export const UNDETECTED_MAX_AGE_MS = DAY_MS;

/** 缓存存储：键 → 探测结果 */
const cacheStore = new Map<string, EndpointTypeDetection>();

/** 解析 URL；非法返回 undefined */
function parseUrl(baseUrl: string): URL | undefined {
  try {
    return new URL(baseUrl.trim());
  } catch {
    return undefined;
  }
}

/** 生成脱敏缓存键：剥离用户名/密码/查询/片段与尾斜杠 */
export function endpointTypeCacheKey(
  provider: string,
  baseUrl: string,
): string | undefined {
  const url = parseUrl(baseUrl);
  if (!url) {
    return undefined;
  }
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  return `${provider.trim().toLowerCase()}\u0000${url.toString().replace(/\/+$/, '')}`;
}

/** 校验缓存值结构是否合法 */
export function isEndpointTypeDetection(
  value: unknown,
): value is EndpointTypeDetection {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const checkedAt = record.checkedAt;
  if (
    typeof checkedAt !== 'number' ||
    !Number.isSafeInteger(checkedAt) ||
    checkedAt < 0
  ) {
    return false;
  }
  if (record.type !== undefined && typeof record.type !== 'string') {
    return false;
  }
  return record.evidence === undefined || typeof record.evidence === 'string';
}

/** 读取该 provider 端点的新鲜探测结果；过期或不存在返回 undefined */
export function readEndpointTypeDetection(
  provider: string,
  baseUrl: string,
  now: number = Date.now(),
): EndpointTypeDetection | undefined {
  const key = endpointTypeCacheKey(provider, baseUrl);
  if (!key) {
    return undefined;
  }
  const value = cacheStore.get(key);
  if (!value) {
    return undefined;
  }
  const age = now - value.checkedAt;
  const maxAge = value.type === undefined ? UNDETECTED_MAX_AGE_MS : DETECTED_MAX_AGE_MS;
  return age >= 0 && age < maxAge ? value : undefined;
}

/** 写入该 provider 端点的探测结果（best-effort，不抛错） */
export function writeEndpointTypeDetection(
  provider: string,
  baseUrl: string,
  detection: EndpointTypeDetection,
): void {
  const key = endpointTypeCacheKey(provider, baseUrl);
  if (!key || !isEndpointTypeDetection(detection)) {
    return;
  }
  const { checkedAt, type, evidence } = detection;
  cacheStore.set(key, { checkedAt, type, evidence });
}

/** 清空缓存（测试用） */
export function clearEndpointTypeDetectionCache(): void {
  cacheStore.clear();
}
