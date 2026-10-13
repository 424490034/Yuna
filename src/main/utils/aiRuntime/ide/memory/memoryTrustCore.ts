/**
 * memoryTrustCore — 记忆写入可信度分级（洋葱圈纯函数）
 * 写入侧按来源判定 trustTier、按语义判定 veracity，并写入记忆 frontmatter；
 * 召回侧据此降权，IMPORTED 等低信度记忆在超过龄期阈值后可直接淘汰。
 */

/** 规范 veracity 取值 */
export const CANONICAL_VERACITY = [
  'true',
  'false',
  'stated',
  'inferred',
  'tool',
  'imported',
  'unknown',
] as const;

/** 语义可信度 */
export type Veracity = (typeof CANONICAL_VERACITY)[number];

/** 来源可信度分层 */
export const TRUST_TIERS = [
  'STATED',
  'DERIVED',
  'EXTERNAL_WRITE',
  'IMPORTED',
] as const;

/** 来源可信度 */
export type TrustTier = (typeof TRUST_TIERS)[number];

/** 分层权重（召回打分乘子；STATED 为基准 1.0） */
const TRUST_TIER_WEIGHT: Record<TrustTier, number> = {
  STATED: 1.0,
  DERIVED: 0.9,
  EXTERNAL_WRITE: 0.75,
  IMPORTED: 0.5,
};

/** 语义可信度权重乘子（false 类信息大幅降权） */
const VERACITY_WEIGHT: Record<Veracity, number> = {
  true: 1.0,
  stated: 1.0,
  tool: 0.95,
  inferred: 0.85,
  unknown: 0.8,
  imported: 0.7,
  false: 0.2,
};

/** 低信度记忆淘汰龄期阈值（天） */
export const LOW_TRUST_EVICT_AGE_DAYS = 30;

/** veracity 归一（非法/缺失 → unknown） */
export function clampVeracity(value: unknown): Veracity {
  if (typeof value !== 'string') {
    return 'unknown';
  }
  const normalized = value.trim().toLowerCase();
  return (CANONICAL_VERACITY as readonly string[]).includes(normalized)
    ? (normalized as Veracity)
    : 'unknown';
}

/** 写入来源 → 分层（对话/用户直述为 STATED，工具与系统为 EXTERNAL_WRITE，导入为 IMPORTED） */
export function sourceToTrustTier(source: string | null | undefined): TrustTier {
  switch ((source ?? '').toLowerCase()) {
    case 'conversation':
    case 'user':
    case 'assistant':
      return 'STATED';
    case 'tool':
    case 'api':
    case 'system':
      return 'EXTERNAL_WRITE';
    case 'import':
    case 'imported':
    case 'backup':
      return 'IMPORTED';
    case 'extraction':
    case 'derived':
      return 'DERIVED';
    default:
      return 'STATED';
  }
}

/** 分层归一（显式合法值优先，非法回退来源推导） */
export function normalizeTrustTier(value: unknown, source: string): TrustTier {
  if (value === null || value === undefined) {
    return sourceToTrustTier(source);
  }
  if (typeof value === 'string' && (TRUST_TIERS as readonly string[]).includes(value)) {
    return value as TrustTier;
  }
  return 'STATED';
}

/** frontmatter 文本 → veracity（空串视为缺失） */
export function parseVeracityFromFrontmatter(value: string | null | undefined): Veracity {
  if (!value || !value.trim()) {
    return 'unknown';
  }
  return clampVeracity(value);
}

/** frontmatter 文本 → trustTier（空串回退 STATED） */
export function parseTrustTierFromFrontmatter(
  value: string | null | undefined,
): TrustTier {
  if (!value || !value.trim()) {
    return 'STATED';
  }
  return (TRUST_TIERS as readonly string[]).includes(value.trim())
    ? (value.trim() as TrustTier)
    : 'STATED';
}

/** 可信度权重（召回打分乘子，1.0 为基准） */
export function trustWeight(tier: TrustTier, veracity: Veracity): number {
  return TRUST_TIER_WEIGHT[tier] * VERACITY_WEIGHT[veracity];
}

/**
 * 来源 → 默认 veracity：
 * 用户/助手直述记为 stated；工具/接口记为 tool；导入记为 imported；系统与抽取推导记为 inferred
 */
export function veracityFromSource(source: string | null | undefined): Veracity {
  switch ((source ?? '').toLowerCase()) {
    case 'tool':
    case 'api':
      return 'tool';
    case 'import':
    case 'imported':
    case 'backup':
      return 'imported';
    case 'system':
    case 'extraction':
    case 'derived':
      return 'inferred';
    case 'conversation':
    case 'user':
    case 'assistant':
      return 'stated';
    default:
      return 'stated';
  }
}

/** 是否应淘汰：声明为 false / IMPORTED 且已超龄的低信度记忆 */
export function shouldEvictLowTrust(
  tier: TrustTier,
  veracity: Veracity,
  ageDays: number,
): boolean {
  if (veracity === 'false') {
    return true;
  }
  return tier === 'IMPORTED' && ageDays > LOW_TRUST_EVICT_AGE_DAYS;
}
