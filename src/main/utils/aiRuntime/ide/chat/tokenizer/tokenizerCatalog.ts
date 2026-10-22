/**
 * 编码族表与计量路由
 *
 * 五级路由口径：
 * - OpenAI 族 → 本地精确（`gpt-tokenizer`，词表随包分发，零网络）
 * - 国产四族（qwen / deepseek / kimi / glm）→ 本地精确（HF 官方 `tokenizer.json`）
 * - Claude 族 → 官方 `count_tokens` 端点（按需联网），本地近似兜底
 * - 未知族 → 校准层（保守估算，不做乐观假设）
 *
 * 任何一级不可用都按 `fallbackLevels` 逐级降级，绝不阻断会话。
 */
import { resolveTokenizerFamily } from './tokenizerTableCore';
import type { TokenMeterLevel, TokenizerFamily } from './tokenizerTypes';

/** 计量路由决策 */
export interface TokenizerRoute {
  /** 编码族 */
  family: TokenizerFamily;
  /** 目标计量层级 */
  level: TokenMeterLevel;
  /** 目标后端标识 */
  backendId: string;
  /** 是否需要联网（官方端点为 true） */
  requiresNetwork: boolean;
  /** 降级链（按优先级从高到低，不含目标层级） */
  fallbackLevels: TokenMeterLevel[];
}

/** 各族路由表（目标层级 + 后端 + 降级链） */
const ROUTE_TABLE: Record<
  TokenizerFamily,
  { level: TokenMeterLevel; backendId: string; requiresNetwork: boolean; fallbackLevels: TokenMeterLevel[] }
> = {
  openai: {
    level: 'local-exact',
    backendId: 'gpt-tokenizer',
    requiresNetwork: false,
    fallbackLevels: ['calibrated'],
  },
  qwen: {
    level: 'local-hf-exact',
    backendId: 'hf-tokenizers',
    requiresNetwork: false,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  deepseek: {
    level: 'local-hf-exact',
    backendId: 'hf-tokenizers',
    requiresNetwork: false,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  kimi: {
    level: 'local-hf-exact',
    backendId: 'hf-tokenizers',
    requiresNetwork: false,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  glm: {
    level: 'local-hf-exact',
    backendId: 'hf-tokenizers',
    requiresNetwork: false,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  anthropic: {
    level: 'official-api',
    backendId: 'anthropic-count-tokens',
    requiresNetwork: true,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  unknown: {
    level: 'calibrated',
    backendId: 'calibration',
    requiresNetwork: false,
    fallbackLevels: ['local-approx'],
  },
};

/**
 * 判定编码族
 *
 * @param modelId 模型 id
 * @param vendorId 厂商 id（缺省时按模型 id 推断）
 * @returns 编码族
 */
export function resolveFamily(modelId: string, vendorId?: string): TokenizerFamily {
  return resolveTokenizerFamily(modelId, vendorId);
}

/**
 * 解析计量路由
 *
 * @param modelId 模型 id
 * @param vendorId 厂商 id（缺省时按模型 id 推断）
 * @returns 路由决策（族 + 目标层级 + 降级链）
 */
export function resolveTokenizerRoute(modelId: string, vendorId?: string): TokenizerRoute {
  const family = resolveFamily(modelId, vendorId);
  const table = ROUTE_TABLE[family];
  return {
    family,
    level: table.level,
    backendId: table.backendId,
    requiresNetwork: table.requiresNetwork,
    fallbackLevels: [...table.fallbackLevels],
  };
}

/**
 * 列出全部族的路由（用于自检与文档同步）
 *
 * @returns 族 → 路由的快照
 */
export function listTokenizerRoutes(): Record<TokenizerFamily, TokenizerRoute> {
  const result = {} as Record<TokenizerFamily, TokenizerRoute>;
  for (const family of Object.keys(ROUTE_TABLE) as TokenizerFamily[]) {
    const table = ROUTE_TABLE[family];
    result[family] = {
      family,
      level: table.level,
      backendId: table.backendId,
      requiresNetwork: table.requiresNetwork,
      fallbackLevels: [...table.fallbackLevels],
    };
  }
  return result;
}
