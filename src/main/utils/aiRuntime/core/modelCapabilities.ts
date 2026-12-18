import type { ModelCapabilities } from './types';
import { aiLogger } from '../../logger';
import { PROTOCOL_CAPABILITY_MATRIX, resolveProtocolCapabilities } from './protocolCapabilityMatrix';
import type { WireCompatAxes } from '../compat/requestCompatPolicyCore';
import { applyWireCompatAxesToCapabilities } from '../compat/requestCompatPolicyCore';
import { ensureProviderModelCatalogHydrated } from '../../aiHelper/ai/provider/providerModelCatalogStore';
import {
  lookupDiscoveredModelMetadata,
  lookupDiscoveredReasoningLadder,
} from '../../aiHelper/ai/provider/discoveredModelRegistry';
import { toThinkingLadderConfig } from '../../aiHelper/ai/provider/reasoningLadderCore';
import type { ThinkingLadderConfig } from './thinkingLadderCore';

// info 思考占位回传能力扩展：部分严格 Anthropic 兼容端点（如 DeepSeek 官方 Anthropic 端点）在思考模式下
// info 要求当前轮窗口内每条 assistant 消息都携带 thinking 块，缺块整体 400；
// info 仅 Anthropic wire 且 thinking 开启时生效，缺省不声明即零行为变化
export interface ThinkingPresenceCapabilities extends ModelCapabilities {
  // info 思考模式历史必须携带思考块的端点声明（严格兼容端点，回放时缺块轮补占位思考）
  requiresThinkingPresence?: boolean;
  // info 目录发现的每模型思考阶梯（缺省表示未上报）
  thinkingLadder?: ThinkingLadderConfig;
}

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
  caps: Partial<ThinkingPresenceCapabilities>;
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
  // info deepseek-v4 系列官方口径为 1M 窗口（1_048_576）且支持图片输入；
  // info 思考模式（V4 默认开启）要求历史 assistant 消息回传 reasoning_content：带 tools 时所有轮次都必须有该键，
  // info 缺键直接 400「The reasoning_content in the thinking mode must be passed back to the API」
  // info 官方口径：请求带 tools 时所有历史轮次都要回传（未发生工具调用的轮次同样要带）；不带 tools 时该字段被忽略
  // info Anthropic 兼容端点思考模式下当前轮缺思考块整体 400（requiresThinkingPresence 门控补占位）
  { patterns: ['deepseek-v4*'], caps: { contextWindow: 1_048_576, supportsReasoning: true, supportsVision: true, maxOutputTokens: 32_000, requiresReasoningContentForToolCalls: true, requiresReasoningContentForAllAssistantTurns: true, syntheticReasoningContentFallback: '', requiresThinkingPresence: true } },
  { patterns: ['deepseek-v3*'], caps: { contextWindow: 128_000, maxOutputTokens: 8_000, requiresReasoningContentForToolCalls: true, requiresReasoningContentForAllAssistantTurns: true, syntheticReasoningContentFallback: '', requiresThinkingPresence: true } },
  // info R1 系列（含 deepseek-reasoner 别名）同样是思考模型：多轮场景必须回传 reasoning_content，
  // info 该 400 正是「未回传」导致，R1 并不排斥该字段
  { patterns: ['deepseek-r1*', 'deepseek-reasoner*'], caps: { contextWindow: 128_000, supportsReasoning: true, supportsTopP: false, supportsTopK: false, requiresReasoningContentForToolCalls: true, requiresReasoningContentForAllAssistantTurns: true, syntheticReasoningContentFallback: '', requiresThinkingPresence: true } },
  // info deepseek-chat / deepseek-flash 等别名：思考模式默认开启，同样按带 tools 时全轮回传处理
  { patterns: ['deepseek-*'], caps: { contextWindow: 128_000, requiresReasoningContentForToolCalls: true, requiresReasoningContentForAllAssistantTurns: true, syntheticReasoningContentFallback: '', requiresThinkingPresence: true } },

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
  // info Kimi 不强校验历史思考，但接受 reasoning_content 作为续写提示（软性回放，缺失不合成占位）
  { patterns: ['kimi-k2*', 'kimi*'], caps: { contextWindow: 128_000, supportsReasoning: true, supportsVision: true, maxOutputTokens: 8_000, replayReasoningContentWhenAvailable: true } },

  // ── GLM（智谱）──
  // info GLM-5.2/5.3 起提供 1M 上下文，须先于通用 glm-5 规则命中（与渲染层共享窗口表同口径）
  { patterns: ['glm-5.2*', 'glm-5.3*'], caps: { contextWindow: 1_000_000, supportsReasoning: true, supportsVision: true } },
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

// info 取纯模型名：代理路由的模型 id 形如 'deepseek/deepseek-chat'，按纯名匹配才能命中能力规则
function pureModelName(modelId: string): string {
  const slashIdx = modelId.lastIndexOf('/');
  return slashIdx >= 0 ? modelId.slice(slashIdx + 1) : modelId;
}

// info 思考回传能力字段（协议级要求/软性回放/密文请求，与上下文/尺寸能力解耦）
const REASONING_CAPABILITY_KEYS = [
  'requiresReasoningContentForToolCalls',
  'requiresReasoningContentForAllAssistantTurns',
  'syntheticReasoningContentFallback',
  'replayReasoningContentWhenAvailable',
  'requestsReasoningEncryptedContent',
  'reasoningContentField',
  'requiresThinkingAsText',
  'requiresThinkingPresence',
] as const satisfies ReadonlyArray<keyof ThinkingPresenceCapabilities>;

// info 抽取规则中的思考回传能力字段
function extractReasoningCapabilities(
  caps: Partial<ThinkingPresenceCapabilities>,
): Partial<ThinkingPresenceCapabilities> | undefined {
  const picked: Partial<ThinkingPresenceCapabilities> = {};
  for (const key of REASONING_CAPABILITY_KEYS) {
    const value = caps[key];
    if (value !== undefined) {
      Object.assign(picked, { [key]: value });
    }
  }
  return Object.keys(picked).length > 0 ? picked : undefined;
}

// info 思考回传能力独立解析：代理路由缓存的尺寸能力不得覆盖协议级要求，
// info 且模型 id 带厂商前缀时按纯模型名兜底匹配（'deepseek/deepseek-chat' → 'deepseek-chat'）
function inferReasoningCapabilities(
  modelId: string,
  vendorId?: string,
): Partial<ThinkingPresenceCapabilities> {
  const candidates = [modelId, pureModelName(modelId)];
  for (const rule of PATTERN_RULES) {
    if (rule.vendorIds && !rule.vendorIds.includes(vendorId ?? '')) {
      continue;
    }
    const matched = rule.patterns.some((pattern) =>
      candidates.some((candidate) => globMatch(pattern, candidate)),
    );
    if (!matched) {
      continue;
    }
    const reasoningCaps = extractReasoningCapabilities(rule.caps);
    if (reasoningCaps) {
      return reasoningCaps;
    }
  }
  return {};
}

// info 发现到的能力位（模型列表元数据）：仅包含明确提供的字段，
// info 逐位覆盖模式规则推断，缺失字段不产生键
function inferDiscoveredCapabilities(
  modelId: string,
): Partial<ThinkingPresenceCapabilities> {
  ensureProviderModelCatalogHydrated();
  const metadata = lookupDiscoveredModelMetadata(modelId);
  const caps: Partial<ThinkingPresenceCapabilities> = {};
  if (metadata) {
    if (metadata.contextWindow !== undefined) {
      caps.contextWindow = metadata.contextWindow;
    }
    if (metadata.maxOutputTokens !== undefined) {
      caps.maxOutputTokens = metadata.maxOutputTokens;
    }
    if (metadata.supportsVision !== undefined) {
      caps.supportsVision = metadata.supportsVision;
    }
    if (metadata.supportsReasoning !== undefined) {
      caps.supportsReasoning = metadata.supportsReasoning;
    }
    if (metadata.supportsTools !== undefined) {
      caps.supportsTools = metadata.supportsTools;
    }
    if (metadata.maxContextWindow !== undefined) {
      caps.maxContextWindow = metadata.maxContextWindow;
    }
    if (metadata.contextWindowAuthoritative !== undefined) {
      caps.contextWindowAuthoritative = metadata.contextWindowAuthoritative;
    }
    if (metadata.longContextWindowUncapped !== undefined) {
      caps.longContextWindowUncapped = metadata.longContextWindowUncapped;
    }
    const flags = metadata.flags;
    if (flags) {
      if (flags.supportsComputerUse !== undefined) {
        caps.supportsComputerUse = flags.supportsComputerUse;
      }
      if (flags.hostedImage !== undefined) {
        caps.hostedImage = flags.hostedImage;
      }
      if (flags.imageModel !== undefined) {
        caps.imageModel = flags.imageModel;
      }
      if (flags.webSearchModel !== undefined) {
        caps.webSearchModel = flags.webSearchModel;
      }
      if (flags.omitMaxOutputTokens !== undefined) {
        caps.omitMaxOutputTokens = flags.omitMaxOutputTokens;
      }
      if (flags.requiresGlyphTokenization !== undefined) {
        caps.requiresGlyphTokenization = flags.requiresGlyphTokenization;
      }
      if (flags.toolSchemasInContext !== undefined) {
        caps.toolSchemasInContext = flags.toolSchemasInContext;
      }
      if (flags.requiresToolResultImageHoisting !== undefined) {
        caps.requiresToolResultImageHoisting = flags.requiresToolResultImageHoisting;
      }
      if (flags.supportsAssistantPrefill !== undefined) {
        caps.supportsAssistantPrefill = flags.supportsAssistantPrefill;
      }
    }
    if (metadata.thinking !== undefined) {
      caps.thinkingLadder = metadata.thinking;
      caps.supportedEfforts = metadata.thinking.efforts;
      caps.reasoningRequired = metadata.thinking.requiresEffort;
    }
  }
  // info 元数据未给思考阶梯时，用发现到的 reasoning 梯度适配（可选适配层，不改元数据核心）
  if (caps.thinkingLadder === undefined) {
    const ladderConfig = toThinkingLadderConfig(lookupDiscoveredReasoningLadder(modelId));
    if (ladderConfig !== undefined) {
      caps.thinkingLadder = ladderConfig;
      caps.supportedEfforts = ladderConfig.efforts;
      if (ladderConfig.requiresEffort) {
        caps.reasoningRequired = true;
      }
      // info 发现元数据未显式声明 supportsReasoning 时，按梯度补推理能力
      if (caps.supportsReasoning === undefined) {
        caps.supportsReasoning = true;
      }
    }
  }
  return caps;
}

// info 通过模式规则推断模型能力
function inferFromPattern(
  modelId: string,
  vendorId?: string,
): Partial<ThinkingPresenceCapabilities> | undefined {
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

const VENDOR_DEFAULT_CAPABILITIES: Record<string, Partial<ThinkingPresenceCapabilities>> = {
  anthropic: {
    contextWindow: 200_000,
    supportsReasoning: true,
    supportsVision: true,
    supportsTopP: false,
    supportsTopK: false,
    maxOutputTokens: 8_000,
    // info 官方端点已验证接受 gzip 请求体与 HEAD 探活（压缩被拒时自动未压缩重发兜底）
    supportsRequestBodyCompression: true,
    supportsConnectionPrewarm: true,
  },
  openai: {
    contextWindow: 128_000,
    supportsVision: true,
    temperatureRange: [0, 2],
    // info 官方 Responses API 支持 include 返回思考密文（自定义 baseUrl 端点由各自 vendor 声明，缺省不带）
    requestsReasoningEncryptedContent: true,
    // info 官方直连端点允许连接预热（压缩未验证，暂不声明）
    supportsConnectionPrewarm: true,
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
    // info 官方直连端点允许连接预热（压缩未验证，暂不声明）
    supportsConnectionPrewarm: true,
  },
  zai: {
    contextWindow: 128_000,
    supportsReasoning: true,
    supportsVision: true,
    // info Z.AI 系接受 reasoning_content 作为续写提示（软性回放，缺失不合成占位）
    replayReasoningContentWhenAvailable: true,
    // info 官方直连端点允许连接预热（压缩未验证，暂不声明）
    supportsConnectionPrewarm: true,
  },
  zhipu: {
    contextWindow: 128_000,
    supportsVision: true,
    // info 智谱 GLM 系同样接受 reasoning_content 提示（软性回放）
    replayReasoningContentWhenAvailable: true,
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
    // info Mistral 历史思考按文本回传（该系端点不收思考字段，文本定界并入正文）
    requiresThinkingAsText: true,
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
    replayReasoningContentWhenAvailable: true,
  },
  openrouter: {
    contextWindow: 128_000,
    supportsVision: true,
    supportsReasoning: true,
    temperatureRange: [0, 2],
    // info OpenRouter 托管推理模型软性回放真实思考（透传给上游，端点不校验也不合成）
    replayReasoningContentWhenAvailable: true,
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
function getOpenRouterCachedCaps(modelId: string): Partial<ThinkingPresenceCapabilities> | undefined {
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
// info 协议能力矩阵门控：仅对已登记协议收紧能力位，未知协议保持既有推断
function applyProtocolCapabilities(
  caps: ThinkingPresenceCapabilities,
  apiProtocol?: string,
): ThinkingPresenceCapabilities {
  if (!apiProtocol) return caps;
  const key = apiProtocol.trim().toLowerCase();
  if (!(key in PROTOCOL_CAPABILITY_MATRIX)) return caps;
  const protocolCaps = resolveProtocolCapabilities(key);
  return {
    ...caps,
    supportsTools: caps.supportsTools && protocolCaps.tools,
    supportsVision: caps.supportsVision && protocolCaps.vision,
  };
}

export function resolveModelCapabilities(
  modelId: string,
  vendorId: string,
  apiProtocol?: string,
  compat?: WireCompatAxes,
  endpointType?: string,
): ThinkingPresenceCapabilities {
  // info 思考回传能力（协议级要求）始终独立解析：代理路由缓存的尺寸能力不得把它覆盖掉
  const reasoningCaps = inferReasoningCapabilities(modelId, vendorId);

  // info 发现值（模型列表元数据）：优先于模式规则与 vendor 默认，缺失字段不覆盖
  const discoveredCaps = inferDiscoveredCapabilities(modelId);

  // info 第 3 层：vendor 默认值（缓存分支与合并分支共用，提前求值）
  const vendorCaps = VENDOR_DEFAULT_CAPABILITIES[vendorId] ?? {};

  // info 第 1 层：OpenRouter 缓存（最准，但需要先 fetch 过）
  if (isOpenRouter(vendorId) && !isCacheStale()) {
    const openRouterCaps = getOpenRouterCachedCaps(modelId);
    if (openRouterCaps) {
      // info 字段兼容轴：协议能力定稿后注入端点级字段口径（未命中矩阵时原样返回）
      return applyWireCompatAxesToCapabilities(
        applyProtocolCapabilities(
          {
            ...DEFAULT_CAPABILITIES,
            ...vendorCaps,
            ...openRouterCaps,
            ...discoveredCaps,
            ...reasoningCaps,
          },
          apiProtocol,
        ),
        modelId,
        vendorId,
        apiProtocol,
        compat,
        endpointType,
      );
    }
  }

  // info 第 2 层：命名约定启发式推断
  const patternCaps = inferFromPattern(modelId, vendorId);

  // info 第 4 层：合并返回（越靠前优先级越高），末位注入端点级字段口径
  return applyWireCompatAxesToCapabilities(
    applyProtocolCapabilities(
      {
        ...DEFAULT_CAPABILITIES,
        ...vendorCaps,
        ...patternCaps,
        ...discoveredCaps,
        ...reasoningCaps,
      },
      apiProtocol,
    ),
    modelId,
    vendorId,
    apiProtocol,
    compat,
    endpointType,
  );
}
