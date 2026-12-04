/**
 * marketplaceTrustCore — 市场来源信任判定（纯逻辑）。
 *
 * 自动更新只允许已登记且来源类型合法的市场；未知来源需上层显式开启。
 */
import type { MarketplaceSource } from './marketplaceSources';

/** 市场来源信任结论 */
export interface MarketplaceTrustDecision {
  /** 是否可信 */
  trusted: boolean;
  /** 判定原因 */
  reason: 'registered' | 'unregistered' | 'unsupported-source';
}

/** 信任判定入参 */
export interface MarketplaceTrustInput {
  /** 市场是否已登记（known-marketplaces） */
  registered: boolean;
  /** 市场来源声明 */
  source: unknown;
}

/** 受支持的市场来源类型 */
const TRUSTED_SOURCE_KINDS: ReadonlySet<MarketplaceSource['kind']> = new Set<MarketplaceSource['kind']>([
  'directory',
  'file',
  'url',
  'github',
  'git',
]);

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判断字段为非空字符串 */
function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/** 判断来源声明是否具备对应类型的必要地址字段 */
function hasSourceAddress(kind: MarketplaceSource['kind'], source: Record<string, unknown>): boolean {
  switch (kind) {
    case 'directory':
    case 'file':
      return hasText(source.path);
    case 'url':
      return hasText(source.url);
    case 'github':
      return hasText(source.repo);
    case 'git':
      return hasText(source.url);
    default:
      return false;
  }
}

/**
 * 评估市场来源是否可信。
 * @param input 登记状态与来源声明
 * @returns 信任结论
 */
export function evaluateMarketplaceSourceTrust(input: MarketplaceTrustInput): MarketplaceTrustDecision {
  if (!input.registered) {
    return { trusted: false, reason: 'unregistered' };
  }
  if (!isRecord(input.source)) {
    return { trusted: false, reason: 'unregistered' };
  }
  const kind = input.source.kind;
  if (typeof kind !== 'string' || !TRUSTED_SOURCE_KINDS.has(kind as MarketplaceSource['kind'])) {
    return { trusted: false, reason: 'unsupported-source' };
  }
  if (!hasSourceAddress(kind as MarketplaceSource['kind'], input.source)) {
    return { trusted: false, reason: 'unsupported-source' };
  }
  return { trusted: true, reason: 'registered' };
}
