/**
 * 会话亲和请求头核心：仅对声明支持的端点与协议注入 x-session-id。
 *
 * 口径：
 * - 支持端点按主机名识别（Morph 前缀缓存按 worker 亲和，需固定会话头）；
 * - 仅 chat completions 协议生效；其他协议不注入；
 * - 无会话标识或显式关闭缓存时不注入（缺省零行为变化）；
 * - promptCacheKey 优先于会话 id。
 */

/** 支持的端点主机名 */
const SESSION_AFFINITY_HOSTS = ['api.morphllm.com'] as const;

/** 支持的厂商标识 */
const SESSION_AFFINITY_VENDORS = ['morph'] as const;

/** 解析 URL 主机名（非法 URL 返回空串） */
function hostOf(baseUrl: string | undefined): string {
  const raw = baseUrl?.trim();
  if (!raw) {
    return '';
  }
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** 判断端点或厂商是否支持会话亲和头 */
export function isSessionAffinityProvider(input: {
  /** 厂商 id */
  vendorId?: string;
  /** 端点地址 */
  baseUrl?: string;
}): boolean {
  const vendor = input.vendorId?.trim().toLowerCase() ?? '';
  if ((SESSION_AFFINITY_VENDORS as readonly string[]).includes(vendor)) {
    return true;
  }
  const host = hostOf(input.baseUrl);
  return (SESSION_AFFINITY_HOSTS as readonly string[]).includes(host);
}

/** 构造会话亲和请求头（不满足条件时返回空对象） */
export function buildSessionAffinityHeaders(input: {
  /** 厂商 id */
  vendorId?: string;
  /** 端点地址 */
  baseUrl?: string;
  /** API 协议 */
  apiProtocol?: string;
  /** 会话标识 */
  sessionId?: string;
  /** 显式提示词缓存键（优先） */
  promptCacheKey?: string;
  /** 缓存保留策略（none 表示关闭） */
  cacheRetention?: string;
}): Record<string, string> {
  if (input.apiProtocol !== 'openai-completions') {
    return {};
  }
  if (input.cacheRetention === 'none') {
    return {};
  }
  if (!isSessionAffinityProvider({ vendorId: input.vendorId, baseUrl: input.baseUrl })) {
    return {};
  }
  const value = input.promptCacheKey?.trim() || input.sessionId?.trim();
  if (!value) {
    return {};
  }
  return { 'x-session-id': value };
}
