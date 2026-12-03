/**
 * Provider 身份键映射层（开放字符串）：
 * 按 provider 类型 / 协议 / 端点 / 账户 / 构建版本派生稳定键，供 thinking、价格与 serviceTier 缓存隔离。
 * 纯函数、无 IO；不依赖封闭 provider 枚举，未知值原样归一。
 */

import { canonicalProviderType, normalizeProviderTypeToken } from './providerPresetRegistry';

/** 身份键派生入参 */
export interface ProviderIdentityInput {
  /** 供应商类型（开放字符串，不做枚举校验） */
  providerType: string;
  /** 接口协议（openai-completions / openai-responses / anthropic-messages / google-gemini 等） */
  apiProtocol?: string;
  /** 端点地址（内部会规范为小写 host） */
  baseUrl?: string;
  /** 账户标识（账户级隔离；缺省表示不区分账户） */
  accountKey?: string;
  /** 构建版本（用于版本差异物化隔离） */
  buildVersion?: string;
}

/** Provider 身份键（不透明字符串） */
export type ProviderIdentityKey = string;

/** 身份键解析结果（缺失段安全省略） */
export interface ParsedProviderIdentityKey {
  /** 规范 provider id */
  providerType: string;
  /** 接口协议 */
  apiProtocol?: string;
  /** 端点 host（含端口，去协议/路径） */
  host?: string;
  /** 账户标识 */
  accountKey?: string;
  /** 构建版本 */
  buildVersion?: string;
}

/** 身份键分段分隔符 */
const KEY_SEPARATOR = '|';

/** 规范化端点 host（去协议/用户信息/路径/查询/大小写） */
function normalizeBaseUrlHost(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return '';
  }
  const withoutScheme = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  const hostAndPath = withoutScheme.split(/[/?#]/, 1)[0] ?? '';
  const withoutUser = hostAndPath.includes('@')
    ? hostAndPath.slice(hostAndPath.lastIndexOf('@') + 1)
    : hostAndPath;
  return withoutUser.replace(/\.$/, '');
}

/** 规范化协议 token */
function normalizeProtocolToken(raw: unknown): string {
  return typeof raw === 'string' ? normalizeProviderTypeToken(raw) : '';
}

/** 安全解码单个分段（损坏值原样返回） */
function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * 派生稳定 Provider 身份键
 *
 * 分段顺序：provider|protocol|host|account|build；每段 URI 编码后以 `|` 连接。
 *
 * @param input 身份入参
 * @returns 不透明身份键
 */
export function deriveProviderIdentityKey(input: ProviderIdentityInput): ProviderIdentityKey {
  const providerType = canonicalProviderType(input.providerType) || 'unknown';
  const apiProtocol = normalizeProtocolToken(input.apiProtocol);
  const host = normalizeBaseUrlHost(input.baseUrl);
  const accountKey = typeof input.accountKey === 'string' ? input.accountKey.trim() : '';
  const buildVersion = typeof input.buildVersion === 'string' ? input.buildVersion.trim() : '';
  return [providerType, apiProtocol, host, accountKey, buildVersion]
    .map((segment) => encodeURIComponent(segment))
    .join(KEY_SEPARATOR);
}

/**
 * 解析 Provider 身份键（日志/展示用，缺失段安全省略）
 *
 * @param key 身份键
 * @returns 解析结果（空键回退 unknown）
 */
export function parseProviderIdentityKey(key: ProviderIdentityKey): ParsedProviderIdentityKey {
  const parts = typeof key === 'string' ? key.split(KEY_SEPARATOR) : [];
  const providerType = canonicalProviderType(decodeSegment(parts[0] ?? '')) || 'unknown';
  const parsed: ParsedProviderIdentityKey = { providerType };
  const apiProtocol = normalizeProtocolToken(decodeSegment(parts[1] ?? ''));
  if (apiProtocol) {
    parsed.apiProtocol = apiProtocol;
  }
  const host = decodeSegment(parts[2] ?? '');
  if (host) {
    parsed.host = host;
  }
  const accountKey = decodeSegment(parts[3] ?? '');
  if (accountKey) {
    parsed.accountKey = accountKey;
  }
  const buildVersion = decodeSegment(parts[4] ?? '');
  if (buildVersion) {
    parsed.buildVersion = buildVersion;
  }
  return parsed;
}
