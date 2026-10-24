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

/** 模型目录（按前缀声明编码族）：命中优先于厂商正则 */
const MODEL_CATALOG_ENTRIES: readonly { prefix: string; family: TokenizerFamily }[] = [
  { prefix: 'claude-', family: 'anthropic' },
  { prefix: 'gpt-', family: 'openai' },
  { prefix: 'chatgpt-', family: 'openai' },
  { prefix: 'o1', family: 'openai' },
  { prefix: 'o3', family: 'openai' },
  { prefix: 'o4', family: 'openai' },
  { prefix: 'deepseek-', family: 'deepseek' },
  { prefix: 'qwen', family: 'qwen' },
  { prefix: 'qwq-', family: 'qwen' },
  { prefix: 'kimi-', family: 'kimi' },
  { prefix: 'moonshot-', family: 'kimi' },
  { prefix: 'glm-', family: 'glm' },
  { prefix: 'chatglm-', family: 'glm' },
];

/** 模型目录（长前缀优先匹配） */
const MODEL_CATALOG = [...MODEL_CATALOG_ENTRIES].sort(
  (left, right) => right.prefix.length - left.prefix.length,
);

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
 * 判断族
 *
 * @param modelId 模型 id
 * @param vendorId 厂商标识（缺省时由模型 id 推断）
 * @returns 族
 */
export function resolveFamily(modelId: string, vendorId?: string): TokenizerFamily {
  return resolveFamilyWithSource(modelId, vendorId).family;
}

/** 族解析来源 */
export type TokenizerFamilySource = 'model-catalog' | 'routed';

/**
 * 判断族并返回来源
 *
 * 解析顺序：模型目录（按前缀声明）→ 既有厂商/模型路由（降级链）。
 *
 * @param modelId 模型 id
 * @param vendorId 厂商标识
 * @returns 族与来源
 */
export function resolveFamilyWithSource(
  modelId: string,
  vendorId?: string,
): { family: TokenizerFamily; source: TokenizerFamilySource } {
  const normalized = modelId.trim().toLowerCase();
  const catalog = MODEL_CATALOG.find((entry) => normalized.startsWith(entry.prefix));
  if (catalog) {
    return { family: catalog.family, source: 'model-catalog' };
  }
  return { family: resolveTokenizerFamily(modelId, vendorId), source: 'routed' };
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
