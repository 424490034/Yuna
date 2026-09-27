import type { ModelCapabilities } from './types';
import { aiLogger } from '../../logger';

// ─── 全局默认能力 ───

// info 默认能力（用于未知模型，取安全下限）
const DEFAULT_CAPABILITIES: ModelCapabilities = {
  contextWindow: 32_000,
  supportsTools: true,
  supportsReasoning: false,
  supportsVision: false,
  temperatureRange: [0, 1],
  supportsTopP: true,
  supportsTopK: false,
};

// ─── 模式匹配规则（通过命名约定推断，零维护成本） ───

// info 模式规则：按更具体的模式优先匹配
// info patterns 支持 `*` 通配符（不区分大小写）
// info vendorIds 可选，仅当 vendorId 匹配时才生效
interface PatternRule {
  /** 模型 ID 匹配模式（支持 * 通配符），如 'claude-sonnet-4-7*' */
  patterns: string[];
  /** 可选的 vendorId 白名单，为空则不限制 */
  vendorIds?: string[];
  /** 能力覆盖 */
  caps: Partial<ModelCapabilities>;
}

// info 模型名单命名约定推断规则
// info 无需维护单个模型条目，新模型只要遵循官方命名惯例就自动适配
const PATTERN_RULES: PatternRule[] = [
  // ── Anthropic Claude ──
  { patterns: ['claude-sonnet-4-7*', 'claude-opus-4-7*'], caps: { contextWindow: 200_000, supportsReasoning: true, supportsVision: true, supportsTopP: false, supportsTopK: false, maxOutputTokens: 32_000 } },
  { patterns: ['claude-haiku-4-5*'], caps: { contextWindow: 200_000, supportsVision: true, supportsTopP: false, supportsTopK: false, maxOutputTokens: 8_000 } },
  // info claude-4* / claude-3* / claude-5* 等均按 200K 窗口处理（Claude 3.5+ 支持视觉）
  { patterns: ['claude-5*', 'claude-4*', 'claude-3*'], caps: { contextWindow: 200_000, supportsVision: true, maxOutputTokens: 8_000 } },
  // info 兜底：所有 claude-* 都走 200K（Claude 系列支持视觉）
  { patterns: ['claude-*'], caps: { contextWindow: 200_000, supportsVision: true, supportsTopP: false, supportsTopK: false } },

  // ── OpenAI GPT / o 系列 ──
  { patterns: ['gpt-4.1*', 'gpt-4.5*'], caps: { contextWindow: 1_000_000, supportsVision: true, temperatureRange: [0, 2], maxOutputTokens: 32_000 } },
  { patterns: ['gpt-5*'], caps: { contextWindow: 272_000, supportsReasoning: true, supportsVision: true, temperatureRange: [0, 2], maxOutputTokens: 128_000 } },
  { patterns: ['gpt-4*'], caps: { contextWindow: 128_000, supportsVision: true, temperatureRange: [0, 2] } },
  { patterns: ['gpt-3.5*'], caps: { contextWindow: 16_000, temperatureRange: [0, 2] } },
  { patterns: ['o1*', 'o3*', 'o4*'], caps: { contextWindow: 200_000, supportsReasoning: true, supportsVision: true, supportsTopP: false, supportsTopK: false, maxOutputTokens: 100_000 } },

  // ── Google Gemini ──
  { patterns: ['gemini-3*', 'gemini-2*'], caps: { contextWindow: 1_000_000, supportsReasoning: true, supportsVision: true, supportsTopK: false, temperatureRange: [0, 2] } },
  { patterns: ['gemini-1.5*'], caps: { contextWindow: 1_000_000, supportsVision: true, supportsTopK: false, temperatureRange: [0, 2] } },
  { patterns: ['gemini-*'], caps: { contextWindow: 1_000_000, supportsVision: true, supportsTopK: false, temperatureRange: [0, 2] } },

  // ── DeepSeek ──
  // info deepseek-v4 系列实际有效上下文窗口为 200K；声明 1M 会使压缩阈值按 80% 抬到 800K
  // info 导致生产会话远超有效上限也不触发压缩（上下文计量 UI 与真实注入同时失真）
  { patterns: ['deepseek-v4*'], caps: { contextWindow: 200_000, supportsReasoning: true, maxOutputTokens: 32_000 } },
  { patterns: ['deepseek-v3*'], caps: { contextWindow: 128_000, maxOutputTokens: 8_000 } },
  { patterns: ['deepseek-r1*'], caps: { contextWindow: 128_000, supportsReasoning: true, supportsTopP: false, supportsTopK: false } },
  { patterns: ['deepseek-*'], caps: { contextWindow: 128_000 } },

  // ── Qwen（通义千问）──
  { patterns: ['qwen3*'], caps: { contextWindow: 1_000_000, supportsReasoning: true, supportsVision: true, temperatureRange: [0, 2] } },
  { patterns: ['qwen2.5*', 'qwen2*'], caps: { contextWindow: 128_000, supportsVision: true, temperatureRange: [0, 2] } },
  { patterns: ['qwen-*', 'qwen*'], caps: { contextWindow: 128_000, supportsReasoning: true, supportsVision: true, temperatureRange: [0, 2] } },

  // ── Mistral ──
  { patterns: ['mistral-large*'], caps: { contextWindow: 256_000, supportsVision: true, maxOutputTokens: 32_000 } },
  { patterns: ['mistral-small*'], caps: { contextWindow: 128_000, supportsReasoning: true, maxOutputTokens: 16_000 } },
  { patterns: ['mistral-*', 'mistral*'], caps: { contextWindow: 128_000, supportsReasoning: true, supportsVision: true, maxOutputTokens: 16_000 } },

  // ── MiniMax ──
  { patterns: ['minimax-m1*', 'minimax-m2*'], caps: { contextWindow: 1_000_000, supportsReasoning: true, supportsVision: true, maxOutputTokens: 32_000 } },
  { patterns: ['minimax-*', 'minimax*'], caps: { contextWindow: 1_000_000, supportsVision: true, maxOutputTokens: 16_000 } },

  // ── Kimi（月之暗面）──
  { patterns: ['kimi-k2*', 'kimi*'], caps: { contextWindow: 128_000, supportsReasoning: true, supportsVision: true, maxOutputTokens: 8_000 } },

  // ── GLM（智谱）──
  { patterns: ['glm-5*'], caps: { contextWindow: 128_000, supportsReasoning: true, supportsVision: true } },
  { patterns: ['glm-4*'], caps: { contextWindow: 128_000, supportsVision: true } },
  { patterns: ['glm-*', 'glm*'], caps: { contextWindow: 128_000, supportsVision: true } },

  // ── 已知推理模型（无 vendor 限制）──
  // info 捕获名称中带 reasoning/thinking 标识的模型
  { patterns: ['*-reasoning*', '*-thinking*', '*-thinking-*'], caps: { supportsReasoning: true } },
];

// ─── 简单 glob 匹配 ───

// info 纯 glob 模式匹配：`*` 通配任意字符，不区分大小写
function globMatch(pattern: string, text: string): boolean {
  const regexStr = '^' + pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*') + '$';
  try {
    return new RegExp(regexStr, 'i').test(text);
  } catch {
    return false;
  }
}

// info 通过模式规则推断模型能力
function inferFromPattern(
  modelId: string,
  vendorId?: string,
): Partial<ModelCapabilities> | undefined {
  // info 按规则顺序依次匹配（优先匹配更靠前的具体规则）
  for (const rule of PATTERN_RULES) {
    // info 若规则指定了 vendorIds 白名单，先检查 vendorId 是否匹配
    if (rule.vendorIds && !rule.vendorIds.includes(vendorId ?? '')) {
      continue;
    }
    // info 检查任意一个模式是否匹配
    const matched = rule.patterns.some((pattern) => globMatch(pattern, modelId));
    if (matched) {
      return rule.caps;
    }
  }
  return undefined;
}

// ─── Vendor 级别默认能力 ───

const VENDOR_DEFAULT_CAPABILITIES: Record<string, Partial<ModelCapabilities>> = {
  anthropic: {
    contextWindow: 200_000,
    supportsReasoning: true,
    supportsVision: true,
    supportsTopP: false,
    supportsTopK: false,
    maxOutputTokens: 8_000,
  },
  openai: {
    contextWindow: 128_000,
    supportsVision: true,
    temperatureRange: [0, 2],
  },
  google: {
    contextWindow: 1_000_000,
    supportsVision: true,
    supportsTopK: false,
    temperatureRange: [0, 2],
  },
  deepseek: {
    contextWindow: 128_000,
    supportsReasoning: false,
  },
  zai: {
    contextWindow: 128_000,
    supportsReasoning: true,
    supportsVision: true,
  },
  zhipu: {
    contextWindow: 128_000,
    supportsVision: true,
  },
  qwen: {
    contextWindow: 1_000_000,
    supportsReasoning: true,
    supportsVision: true,
    temperatureRange: [0, 2],
  },
  mistral: {
    contextWindow: 256_000,
    supportsReasoning: true,
    supportsVision: true,
    maxOutputTokens: 16_000,
  },
  minimax: {
    contextWindow: 1_000_000,
    supportsReasoning: true,
    supportsVision: true,
    maxOutputTokens: 32_000,
  },
  kimi: {
    contextWindow: 128_000,
    supportsReasoning: true,
    supportsVision: true,
    maxOutputTokens: 8_000,
  },
  openrouter: {
    contextWindow: 128_000,
    supportsVision: true,
    supportsReasoning: true,
    temperatureRange: [0, 2],
  },
};

// ─── OpenRouter API 缓存获取 ───

// info OpenRouter API 返回的模型条目结构
interface OpenRouterModel {
  id: string;
  context_length: number;
}

// info OpenRouter API 响应结构
interface OpenRouterModelsResponse {
  data: OpenRouterModel[];
}

// info 模型上下文窗口缓存（键为纯模型名，如 'claude-opus-4.6'）
const fetchedCache = new Map<string, number>();

// info 缓存最后一次 fetch 的时间戳
let lastFetchTime = 0;

// info 缓存有效期（30 分钟）
const CACHE_TTL = 30 * 60 * 1000;

// info 正在进行的 fetch Promise（防止并发预热导致重复网络请求）
// info 多个 Agent 同时初始化时，只触发一次 OpenRouter API 调用
let inflightFetchPromise: Promise<void> | null = null;

// info 判断是否为 OpenRouter provider
function isOpenRouter(vendorId: string): boolean {
  return vendorId === 'openrouter';
}

// info 获取 OpenRouter 模型列表并缓存 context_length
// info 此函数为异步非阻塞，调用方无需 await
// info 首次调用时 fetch 会在后台进行，本次仍返回 undefined
// info 后续调用从缓存读取，无网络开销
export async function fetchOpenRouterModelCaps(
  baseUrl: string,
  apiKey?: string,
): Promise<void> {
  const modelsUrl = `${baseUrl.replace(/\/+$/, '')}/models`;

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const response = await fetch(modelsUrl, { headers });

    if (!response.ok) {
      aiLogger.warn(`[modelCaps] OpenRouter models API 返回 ${response.status}`);
      return;
    }

    const json = (await response.json()) as OpenRouterModelsResponse;

    if (!json.data || !Array.isArray(json.data)) {
      aiLogger.warn('[modelCaps] OpenRouter models API 返回格式异常');
      return;
    }

    let cachedCount = 0;
    for (const model of json.data) {
      if (typeof model.context_length === 'number' && model.context_length > 0) {
        // info 按完整 ID 缓存（如 'anthropic/claude-opus-4.6'）
        fetchedCache.set(model.id, model.context_length);
        // info 同时按纯模型名缓存（如 'claude-opus-4.6'）
        const slashIdx = model.id.lastIndexOf('/');
        if (slashIdx >= 0) {
          const pureName = model.id.slice(slashIdx + 1);
          fetchedCache.set(pureName, model.context_length);
        }
        cachedCount++;
      }
    }

    lastFetchTime = Date.now();
    aiLogger.info(
      `[modelCaps] OpenRouter 模型列表获取完成: 共 ${json.data.length} 个模型, 缓存 ${cachedCount} 个 context_length`,
    );
  } catch (err) {
    aiLogger.warn('[modelCaps] OpenRouter models API 请求失败', String(err));
  }
}

// info 从 OpenRouter 缓存中获取模型 contextWindow
function getOpenRouterCachedCaps(modelId: string): Partial<ModelCapabilities> | undefined {
  const contextLength = fetchedCache.get(modelId);
  if (contextLength != null && contextLength > 0) {
    return { contextWindow: contextLength };
  }
  return undefined;
}

// info 检查缓存是否需要刷新
function isCacheStale(): boolean {
  return lastFetchTime === 0 || (Date.now() - lastFetchTime) > CACHE_TTL;
}

// ─── 主动预热缓存 ───

// info 主动预热模型能力缓存（用于 Agent 初始化时预拉取 OpenRouter 模型列表）
// info 调用方可 fire-and-forget，无需 await
// info 并发安全：多个 Agent 同时初始化时，只触发一次 OpenRouter API 调用
export async function prewarmModelCache(
  vendorId: string,
  baseUrl?: string,
  apiKey?: string,
): Promise<void> {
  if (!isOpenRouter(vendorId) || !baseUrl || !isCacheStale()) {
    return;
  }

  // info 已有进行中的 fetch，复用同一 Promise，避免重复网络请求
  if (inflightFetchPromise) {
    aiLogger.info('[modelCaps] 复用进行中的 OpenRouter 预热请求');
    return inflightFetchPromise;
  }

  aiLogger.info('[modelCaps] 预热 OpenRouter 模型能力缓存...');
  inflightFetchPromise = fetchOpenRouterModelCaps(baseUrl, apiKey).finally(() => {
    // info fetch 完成（无论成功失败）后清理标志位，允许后续过期时重新拉取
    inflightFetchPromise = null;
  });
  return inflightFetchPromise;
}

// ─── 主入口 ───

// info 解析模型能力 — 优先级：
// info   1. OpenRouter 缓存（从 API 拉取的 context_length，最准）
// info   2. 命名约定启发式推断（零维护，覆盖所有已有规律的新模型）
// info   3. vendor 默认值
// info   4. 全局默认值
// info
// info 此函数是同步的。OpenRouter API 获取为后台异步，不会阻塞首次调用
export function resolveModelCapabilities(
  modelId: string,
  vendorId: string,
): ModelCapabilities {
  // info 第 1 层：OpenRouter 缓存（最准，但需要先 fetch 过）
  if (isOpenRouter(vendorId) && !isCacheStale()) {
    const openRouterCaps = getOpenRouterCachedCaps(modelId);
    if (openRouterCaps) {
      const vendorCaps = VENDOR_DEFAULT_CAPABILITIES[vendorId] ?? {};
      return {
        ...DEFAULT_CAPABILITIES,
        ...vendorCaps,
        ...openRouterCaps,
      };
    }
  }

  // info 第 2 层：命名约定启发式推断
  const patternCaps = inferFromPattern(modelId, vendorId);

  // info 第 3 层：vendor 默认值
  const vendorCaps = VENDOR_DEFAULT_CAPABILITIES[vendorId] ?? {};

  // info 第 4 层：合并返回（越靠前优先级越高）
  return {
    ...DEFAULT_CAPABILITIES,
    ...vendorCaps,
    ...patternCaps,
  };
}
