/**
 * 编码族表与计量路由
 *
 * 五级路由口径：
 * - OpenAI 族 → 本地精确（`gpt-tokenizer`，词表随包分发，零网络）
 * - 国产族 → 本地精确：qwen / deepseek / glm 走 HF `tokenizer.json`；
 *   kimi 走字节域 BPE（`kimi-byte-bpe`，官方仅发布 tiktoken.model）
 * - MiniMax 族 → 本地精确（原生 token 模块的 MiniMax 词表，随产物分发）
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
  { prefix: 'minimax', family: 'minimax' },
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
  /** 计数应使用的词表表 id（版本级声明；无表概念的族缺省） */
  tableId?: string;
  /** 是否需要联网（官方端点为 true） */
  requiresNetwork: boolean;
  /** 降级链（按优先级从高到低，不含目标层级） */
  fallbackLevels: TokenMeterLevel[];
}

/** Claude 版本级表 id 常量（claude-3 系列基线） */
export const CLAUDE_TABLE_ID_V3 = 'anthropic-claude3';

/** Claude 版本级表 id 常量（claude-4 系列） */
export const CLAUDE_TABLE_ID_V4 = 'anthropic-claude4';

/**
 * 解析 Claude 模型的版本级表 id
 *
 * claude-3* → anthropic-claude3，claude-4* → anthropic-claude4；
 * 其余（更老 / 更新 / 非 claude 命名）回落 claude3 基线。
 */
export function resolveClaudeTableId(modelId: string): string {
  const major = /claude\D*(\d+)/i.exec(modelId.trim())?.[1];
  return major === '4' ? CLAUDE_TABLE_ID_V4 : CLAUDE_TABLE_ID_V3;
}

/** 各族路由表（目标层级 + 后端 + 表 id + 降级链） */
const ROUTE_TABLE: Record<
  TokenizerFamily,
  {
    level: TokenMeterLevel;
    backendId: string;
    tableId?: string;
    requiresNetwork: boolean;
    fallbackLevels: TokenMeterLevel[];
  }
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
    tableId: 'qwen',
    requiresNetwork: false,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  deepseek: {
    level: 'local-hf-exact',
    backendId: 'hf-tokenizers',
    tableId: 'deepseek',
    requiresNetwork: false,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  kimi: {
    level: 'local-hf-exact',
    backendId: 'kimi-byte-bpe',
    tableId: 'kimi',
    requiresNetwork: false,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  glm: {
    level: 'local-hf-exact',
    backendId: 'hf-tokenizers',
    tableId: 'glm',
    requiresNetwork: false,
    fallbackLevels: ['local-approx', 'calibrated'],
  },
  minimax: {
    level: 'local-exact',
    backendId: 'native-minimax',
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
 * @returns 路由决策（族 + 目标层级 + 表 id + 降级链）
 */
export function resolveTokenizerRoute(modelId: string, vendorId?: string): TokenizerRoute {
  const family = resolveFamily(modelId, vendorId);
  const table = ROUTE_TABLE[family];
  // info Claude 族按模型版本声明表 id，其余族沿用族级表 id（无表概念时缺省）
  const tableId = family === 'anthropic' ? resolveClaudeTableId(modelId) : table.tableId;
  return {
    family,
    level: table.level,
    backendId: table.backendId,
    ...(tableId ? { tableId } : {}),
    requiresNetwork: table.requiresNetwork,
    fallbackLevels: [...table.fallbackLevels],
  };
}

/**
 * 列出全部族的路由（用于自检与文档同步）
 *
 * @returns 族 → 路由的快照（Claude 族表 id 按版本逐模型解析，快照中缺省）
 */
export function listTokenizerRoutes(): Record<TokenizerFamily, TokenizerRoute> {
  const result = {} as Record<TokenizerFamily, TokenizerRoute>;
  for (const family of Object.keys(ROUTE_TABLE) as TokenizerFamily[]) {
    const table = ROUTE_TABLE[family];
    result[family] = {
      family,
      level: table.level,
      backendId: table.backendId,
      ...(table.tableId ? { tableId: table.tableId } : {}),
      requiresNetwork: table.requiresNetwork,
      fallbackLevels: [...table.fallbackLevels],
    };
  }
  return result;
}
