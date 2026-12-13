// info 模型发现元数据解析纯核心：上下文窗口 / 输出上限 / 能力位 / 单价 / 长上下文 / 思考阶梯
// info 输入为模型列表单条原始条目，输出只包含解析成功的字段（未提供时不产生键）

import {
  normalizeThinkingEfforts,
  type ThinkingControlMode,
  type ThinkingLadderConfig,
} from '../../../aiRuntime/core/thinkingLadderCore';

/** 发现到的单价（每百万 token；缺省表示该腿未提供） */
export interface DiscoveredModelPricing {
  /** 输入单价 */
  inputPerMillion?: number;
  /** 输出单价 */
  outputPerMillion?: number;
  /** 缓存读取单价 */
  cacheReadPerMillion?: number;
  /** 缓存写入单价 */
  cacheWritePerMillion?: number;
}

/** 发现到的长上下文分档单价（达到阈值后整单切换；绝对价形或倍率形二选一） */
export interface DiscoveredLongContextTier {
  /** 触发分档的输入 token 阈值 */
  inputThreshold: number;
  /** 阈值是否含边界（缺省不含） */
  inputThresholdInclusive?: boolean;
  /** 分档输入单价（绝对价形必填） */
  inputPerMillion?: number;
  /** 分档输出单价（绝对价形必填） */
  outputPerMillion?: number;
  /** 分档缓存读取单价 */
  cacheReadPerMillion?: number;
  /** 分档缓存写入单价 */
  cacheWritePerMillion?: number;
  /** 分档输入与缓存读取倍率（倍率形必填） */
  inputMultiplier?: number;
  /** 分档输出倍率（倍率形缺省同输入倍率） */
  outputMultiplier?: number;
  /** 分档缓存写入倍率（倍率形缺省同输入倍率） */
  cacheWriteMultiplier?: number;
}

/** 发现到的服务档成本倍率（catalog 覆盖 API 默认 0.5/2/6） */
export interface DiscoveredServiceTierCost {
  /** flex 档倍率 */
  flex?: number;
  /** priority 档倍率 */
  priority?: number;
  /** ultrafast 档倍率 */
  ultrafast?: number;
}

/** 发现到的能力标志族（缺省表示未上报） */
export interface DiscoveredCapabilityFlags {
  /** 支持计算机使用原生工具 */
  supportsComputerUse?: boolean;
  /** 自身可承载 Responses 图片生成工具 */
  hostedImage?: boolean;
  /** 代生成图片的同供应商模型 id */
  imageModel?: string;
  /** 代执行网页搜索的同供应商模型 id */
  webSearchModel?: string;
  /** 省略 max_output_tokens 字段 */
  omitMaxOutputTokens?: boolean;
  /** 请求文本需要可逆字形分词 */
  requiresGlyphTokenization?: boolean;
  /** 工具 schema 需并入上下文 */
  toolSchemasInContext?: boolean;
  /** 工具结果图片需提升为同级用户内容块 */
  requiresToolResultImageHoisting?: boolean;
  /** 支持 assistant 预填充 */
  supportsAssistantPrefill?: boolean;
}

/** 发现到的价格状态 */
export type DiscoveredPricingStatus = 'fixed' | 'free' | 'included' | 'variable' | 'unknown';

/** 发现到的模型元数据 */
export interface DiscoveredModelMetadata {
  /** 上下文窗口（输入 token） */
  contextWindow?: number;
  /** 最大输出 token */
  maxOutputTokens?: number;
  /** 启用扩展上下文时的更大提示窗口 */
  maxContextWindow?: number;
  /** 上下文窗口为权威值，不再扩展/参考价封顶 */
  contextWindowAuthoritative?: boolean;
  /** 长上下文价档不封顶运行时窗口 */
  longContextWindowUncapped?: boolean;
  /** 视觉输入能力 */
  supportsVision?: boolean;
  /** 推理能力 */
  supportsReasoning?: boolean;
  /** 工具调用能力 */
  supportsTools?: boolean;
  /** 单价 */
  pricing?: DiscoveredModelPricing;
  /** 长上下文分档价（有可靠数据才登记） */
  longContext?: DiscoveredLongContextTier;
  /** 服务档成本倍率 */
  serviceTierCost?: DiscoveredServiceTierCost;
  /** 价格状态 */
  pricingStatus?: DiscoveredPricingStatus;
  /** 能力标志族 */
  flags?: DiscoveredCapabilityFlags;
  /** 每模型思考阶梯 */
  thinking?: ThinkingLadderConfig;
}

/** 模型限制与能力位字段（优先级解析用） */
export interface ModelLimitFields {
  /** 上下文窗口 */
  contextWindow?: number;
  /** 最大输出 token */
  maxOutputTokens?: number;
  /** 视觉输入能力 */
  supportsVision?: boolean;
  /** 推理能力 */
  supportsReasoning?: boolean;
  /** 工具调用能力 */
  supportsTools?: boolean;
}

/** 上下文窗口候选字段（按优先级） */
const CONTEXT_WINDOW_KEYS = [
  'context_length',
  'context_window',
  'max_model_len',
  'max_context_length',
  'context_window_tokens',
  'max_context_window',
] as const;

/** 最大输出候选字段（按优先级） */
const MAX_OUTPUT_KEYS = ['max_output_tokens', 'max_completion_tokens'] as const;

/** 读取对象形状（数组/null/原始值返回 undefined） */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

/** 读取对象字段 */
function fieldOf(source: Record<string, unknown>, key: string): unknown {
  return source[key];
}

/** 解析正整数（接受数值与数字字符串；非法/非正返回 undefined） */
function readPositiveInt(value: unknown): number | undefined {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim().length > 0
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }
  return Math.floor(parsed);
}

/** 解析非负有限数（接受数值与数字字符串；负数/非法返回 undefined） */
function readNonNegativeNumber(value: unknown): number | undefined {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim().length > 0
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) {
    return undefined;
  }
  return parsed;
}

/** 按候选键取首个合法正整数 */
function firstPositiveInt(
  source: Record<string, unknown>,
  keys: readonly string[],
): number | undefined {
  for (const key of keys) {
    const value = readPositiveInt(fieldOf(source, key));
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

/** 读取字符串数组（非数组返回 undefined） */
function readStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((item): item is string => typeof item === 'string');
}

/** 布尔探测状态：记录是否被显式声明过 */
interface BooleanProbe {
  /** 是否出现过显式布尔声明 */
  seen: boolean;
  /** 是否出现过 true */
  truthy: boolean;
}

/** 写入一次布尔探测（非布尔值忽略） */
function probeBoolean(probe: BooleanProbe, value: unknown): void {
  if (typeof value !== 'boolean') {
    return;
  }
  probe.seen = true;
  probe.truthy = probe.truthy || value;
}

/** 读取布尔探测结论（未声明返回 undefined） */
function readBooleanProbe(probe: BooleanProbe): boolean | undefined {
  if (!probe.seen) {
    return undefined;
  }
  return probe.truthy;
}

/** 读取上下文窗口（多字段变体按优先级） */
function parseContextWindow(record: Record<string, unknown>): number | undefined {
  return firstPositiveInt(record, CONTEXT_WINDOW_KEYS);
}

/** 读取最大输出（含嵌套顶层服务商字段） */
function parseMaxOutputTokens(record: Record<string, unknown>): number | undefined {
  const direct = firstPositiveInt(record, MAX_OUTPUT_KEYS);
  if (direct !== undefined) {
    return direct;
  }
  const topProvider = asRecord(fieldOf(record, 'top_provider'));
  if (topProvider) {
    return firstPositiveInt(topProvider, MAX_OUTPUT_KEYS);
  }
  return undefined;
}

/** 数组项是否声明图片输入 */
function modalitiesDeclareImage(value: unknown): boolean | undefined {
  const modalities = readStringArray(value);
  if (!modalities) {
    return undefined;
  }
  return modalities.includes('image');
}

/** 读取视觉能力（多来源任一 true 即支持；显式声明且无 true 视为不支持） */
function parseSupportsVision(record: Record<string, unknown>): boolean | undefined {
  const probe: BooleanProbe = { seen: false, truthy: false };
  const capabilities = asRecord(fieldOf(record, 'capabilities'));
  if (capabilities) {
    probeBoolean(probe, fieldOf(capabilities, 'vision'));
  }
  probeBoolean(probe, fieldOf(record, 'supports_vision'));
  const architecture = asRecord(fieldOf(record, 'architecture'));
  const architectureModalities =
    architecture !== undefined
      ? modalitiesDeclareImage(fieldOf(architecture, 'input_modalities'))
      : undefined;
  if (architectureModalities !== undefined) {
    probe.seen = true;
    probe.truthy = probe.truthy || architectureModalities;
  }
  const topLevelModalities = modalitiesDeclareImage(fieldOf(record, 'input_modalities'));
  if (topLevelModalities !== undefined) {
    probe.seen = true;
    probe.truthy = probe.truthy || topLevelModalities;
  }
  const modality = architecture !== undefined ? fieldOf(architecture, 'modality') : undefined;
  if (typeof modality === 'string' && modality.length > 0) {
    probe.seen = true;
    probe.truthy = probe.truthy || modality.toLowerCase().includes('image');
  }
  return readBooleanProbe(probe);
}

/** 读取推理能力（能力位 / 显式开关 / 参数清单） */
function parseSupportsReasoning(record: Record<string, unknown>): boolean | undefined {
  const probe: BooleanProbe = { seen: false, truthy: false };
  const capabilities = asRecord(fieldOf(record, 'capabilities'));
  if (capabilities) {
    probeBoolean(probe, fieldOf(capabilities, 'reasoning'));
  }
  probeBoolean(probe, fieldOf(record, 'supports_reasoning'));
  const params = readStringArray(fieldOf(record, 'supported_parameters'));
  if (params) {
    probe.seen = true;
    probe.truthy =
      probe.truthy ||
      params.some(
        (param) =>
          param === 'reasoning' ||
          param === 'reasoning_effort' ||
          param === 'include_reasoning' ||
          param === 'thinking',
      );
  }
  return readBooleanProbe(probe);
}

/** 读取工具调用能力（能力位 / 显式开关 / 参数清单） */
function parseSupportsTools(record: Record<string, unknown>): boolean | undefined {
  const probe: BooleanProbe = { seen: false, truthy: false };
  const capabilities = asRecord(fieldOf(record, 'capabilities'));
  if (capabilities) {
    probeBoolean(probe, fieldOf(capabilities, 'tools'));
    probeBoolean(probe, fieldOf(capabilities, 'function_calling'));
    probeBoolean(probe, fieldOf(capabilities, 'tool_calling'));
  }
  probeBoolean(probe, fieldOf(record, 'supports_tools'));
  probeBoolean(probe, fieldOf(record, 'supports_function_calling'));
  const params = readStringArray(fieldOf(record, 'supported_parameters'));
  if (params) {
    probe.seen = true;
    probe.truthy =
      probe.truthy || params.some((param) => param === 'tools' || param === 'tool_choice');
  }
  return readBooleanProbe(probe);
}

/** 按候选键读取每百万 token 单价（先显式百万键，再按 token 键换算） */
function readRatePerMillion(
  source: Record<string, unknown>,
  perMillionKeys: readonly string[],
  perTokenKeys: readonly string[],
): number | undefined {
  for (const key of perMillionKeys) {
    const value = readNonNegativeNumber(fieldOf(source, key));
    if (value !== undefined) {
      return value;
    }
  }
  for (const key of perTokenKeys) {
    const value = readNonNegativeNumber(fieldOf(source, key));
    if (value !== undefined) {
      // info 按 token 报价换算每百万，收敛浮点尾差（避免 0.1 变成 0.09999999999999999）
      return Number((value * 1_000_000).toFixed(12));
    }
  }
  return undefined;
}

/** 读取单价（OpenRouter 风格按 token 报价与显式百万报价均支持） */
function parsePricing(record: Record<string, unknown>): DiscoveredModelPricing | undefined {
  const pricing = asRecord(fieldOf(record, 'pricing'));
  if (!pricing) {
    return undefined;
  }
  const result: DiscoveredModelPricing = {};
  const input = readRatePerMillion(
    pricing,
    ['input_per_million', 'input_per_million_usd'],
    ['prompt', 'input_cost_per_token'],
  );
  if (input !== undefined) {
    result.inputPerMillion = input;
  }
  const output = readRatePerMillion(
    pricing,
    ['output_per_million', 'output_per_million_usd'],
    ['completion', 'output_cost_per_token'],
  );
  if (output !== undefined) {
    result.outputPerMillion = output;
  }
  const cacheRead = readRatePerMillion(
    pricing,
    ['cache_read_per_million'],
    [
      'cache_read_input_token_cost',
      'input_cache_read',
      'input_cache_reads',
      'cache_read_per_token',
    ],
  );
  if (cacheRead !== undefined) {
    result.cacheReadPerMillion = cacheRead;
  }
  const cacheWrite = readRatePerMillion(
    pricing,
    ['cache_write_per_million'],
    [
      'cache_creation_input_token_cost',
      'input_cache_write',
      'input_cache_writes',
      'cache_write_per_token',
    ],
  );
  if (cacheWrite !== undefined) {
    result.cacheWritePerMillion = cacheWrite;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** 长上下文分档候选键 */
const LONG_CONTEXT_KEYS = [
  'long_context',
  'longContext',
  'long_context_pricing',
  'longContextPricing',
] as const;

/** 长上下文阈值候选键 */
const LONG_CONTEXT_THRESHOLD_KEYS = [
  'input_threshold',
  'inputThreshold',
  'threshold_tokens',
  'thresholdTokens',
] as const;

/** 长上下文阈值含边界候选键 */
const LONG_CONTEXT_INCLUSIVE_KEYS = [
  'input_threshold_inclusive',
  'inputThresholdInclusive',
] as const;

/** 服务档成本候选键 */
const SERVICE_TIER_COST_KEYS = ['service_tier_cost', 'serviceTierCost'] as const;

/** 服务档名称 */
const SERVICE_TIER_NAMES = ['flex', 'priority', 'ultrafast'] as const;

/** 扩展上下文窗口候选键 */
const MAX_CONTEXT_KEYS = [
  'max_context_window',
  'maxContextWindow',
  'long_context_window',
  'longContextWindow',
  'extended_context_window',
  'extendedContextWindow',
] as const;

/** 上下文窗口权威候选键 */
const CONTEXT_AUTHORITATIVE_KEYS = [
  'context_window_authoritative',
  'contextWindowAuthoritative',
] as const;

/** 长上下文窗口不封顶候选键 */
const LONG_CONTEXT_UNCAPPED_KEYS = [
  'long_context_window_uncapped',
  'longContextWindowUncapped',
] as const;

/** 价格状态候选键 */
const PRICING_STATUS_KEYS = ['pricing_status', 'pricingStatus'] as const;

/** 价格状态合法值 */
const PRICING_STATUS_VALUES: ReadonlySet<string> = new Set([
  'fixed',
  'free',
  'included',
  'variable',
  'unknown',
]);

/** 能力布尔标志键 */
type CapabilityBooleanKey =
  | 'supportsComputerUse'
  | 'hostedImage'
  | 'omitMaxOutputTokens'
  | 'requiresGlyphTokenization'
  | 'toolSchemasInContext'
  | 'requiresToolResultImageHoisting'
  | 'supportsAssistantPrefill';

/** 能力字符串标志键 */
type CapabilityStringKey = 'imageModel' | 'webSearchModel';

/** 能力布尔标志：输出字段 → 原始候选键 */
const CAPABILITY_BOOL_FIELDS: ReadonlyArray<{
  target: CapabilityBooleanKey;
  keys: readonly string[];
}> = [
  {
    target: 'supportsComputerUse',
    keys: ['supports_computer_use', 'supportsComputerUse', 'computer_use', 'computerUse'],
  },
  { target: 'hostedImage', keys: ['hosted_image', 'hostedImage'] },
  { target: 'omitMaxOutputTokens', keys: ['omit_max_output_tokens', 'omitMaxOutputTokens'] },
  {
    target: 'requiresGlyphTokenization',
    keys: ['requires_glyph_tokenization', 'requiresGlyphTokenization'],
  },
  { target: 'toolSchemasInContext', keys: ['tool_schemas_in_context', 'toolSchemasInContext'] },
  {
    target: 'requiresToolResultImageHoisting',
    keys: ['requires_tool_result_image_hoisting', 'requiresToolResultImageHoisting'],
  },
  {
    target: 'supportsAssistantPrefill',
    keys: ['supports_assistant_prefill', 'supportsAssistantPrefill'],
  },
];

/** 能力字符串标志：输出字段 → 原始候选键 */
const CAPABILITY_STRING_FIELDS: ReadonlyArray<{
  target: CapabilityStringKey;
  keys: readonly string[];
}> = [
  { target: 'imageModel', keys: ['image_model', 'imageModel'] },
  { target: 'webSearchModel', keys: ['web_search_model', 'webSearchModel'] },
];

/** 思考阶梯候选键 */
const THINKING_SOURCE_KEYS = ['thinking', 'reasoning'] as const;
const THINKING_MODE_KEYS = ['mode', 'thinking_mode', 'thinkingMode'] as const;
const THINKING_EFFORTS_KEYS = [
  'efforts',
  'reasoning_efforts',
  'reasoningEfforts',
  'supported_efforts',
  'supportedEfforts',
] as const;
const THINKING_DEFAULT_KEYS = ['default_level', 'defaultLevel'] as const;
const THINKING_EFFORT_MAP_KEYS = ['effort_map', 'effortMap'] as const;
const THINKING_EFFORT_ROUTING_KEYS = ['effort_routing', 'effortRouting'] as const;
const THINKING_EFFORT_BUDGET_KEYS = ['effort_budgets', 'effortBudgets'] as const;

/** 思考布尔标志：输出字段 → 原始候选键 */
const THINKING_BOOL_FIELDS: ReadonlyArray<{
  target:
    | 'supportsDisplay'
    | 'prefixBinding'
    | 'suppressWhenOff'
    | 'requiresEffort'
    | 'unverified'
    | 'dialectUnverified';
  keys: readonly string[];
}> = [
  { target: 'supportsDisplay', keys: ['supports_display', 'supportsDisplay'] },
  { target: 'prefixBinding', keys: ['prefix_binding', 'prefixBinding'] },
  { target: 'suppressWhenOff', keys: ['suppress_when_off', 'suppressWhenOff'] },
  { target: 'requiresEffort', keys: ['requires_effort', 'requiresEffort'] },
  { target: 'unverified', keys: ['unverified'] },
  // info 关思考方言未验证：允许探测编码，声明后参与关思考学习
  { target: 'dialectUnverified', keys: ['dialect_unverified', 'dialectUnverified'] },
];

/** 按候选键取首个对象值 */
function firstRecord(
  source: Record<string, unknown> | undefined,
  keys: readonly string[],
): Record<string, unknown> | undefined {
  if (!source) {
    return undefined;
  }
  for (const key of keys) {
    const value = asRecord(fieldOf(source, key));
    if (value) {
      return value;
    }
  }
  return undefined;
}

/** 按候选键取首个布尔值 */
function firstBoolean(
  source: Record<string, unknown> | undefined,
  keys: readonly string[],
): boolean | undefined {
  if (!source) {
    return undefined;
  }
  for (const key of keys) {
    const value = fieldOf(source, key);
    if (typeof value === 'boolean') {
      return value;
    }
  }
  return undefined;
}

/** 按候选键取首个非空字符串 */
function firstString(
  source: Record<string, unknown> | undefined,
  keys: readonly string[],
): string | undefined {
  if (!source) {
    return undefined;
  }
  for (const key of keys) {
    const value = fieldOf(source, key);
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
}

/** 从多来源取首个布尔值 */
function readBooleanFromSources(
  sources: readonly Record<string, unknown>[],
  keys: readonly string[],
): boolean | undefined {
  for (const source of sources) {
    const value = firstBoolean(source, keys);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

/** 从多来源取首个非空字符串 */
function readStringFromSources(
  sources: readonly Record<string, unknown>[],
  keys: readonly string[],
): string | undefined {
  for (const source of sources) {
    const value = firstString(source, keys);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

/** 按候选键取首个非负有限数 */
function firstNonNegativeNumber(
  source: Record<string, unknown>,
  keys: readonly string[],
): number | undefined {
  for (const key of keys) {
    const value = readNonNegativeNumber(fieldOf(source, key));
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

/** 读取长上下文分档原始对象（优先 pricing 内嵌） */
function readRawLongContext(record: Record<string, unknown>): Record<string, unknown> | undefined {
  const pricing = asRecord(fieldOf(record, 'pricing'));
  const fromPricing = pricing ? firstRecord(pricing, LONG_CONTEXT_KEYS) : undefined;
  return fromPricing ?? firstRecord(record, LONG_CONTEXT_KEYS);
}

/** 解析长上下文倍率档（阈值 + 输入倍率必需） */
function parseLongContextMultiplier(
  raw: Record<string, unknown>,
  inputThreshold: number,
): DiscoveredLongContextTier | undefined {
  const inputMultiplier = firstNonNegativeNumber(raw, [
    'input_multiplier',
    'inputMultiplier',
    'multiplier',
  ]);
  // info 倍率必须为正，0 视为非法（不产生无意义的零价档）
  if (inputMultiplier === undefined || inputMultiplier <= 0) {
    return undefined;
  }
  const tier: DiscoveredLongContextTier = { inputThreshold, inputMultiplier };
  const outputMultiplier = firstNonNegativeNumber(raw, ['output_multiplier', 'outputMultiplier']);
  if (outputMultiplier !== undefined) {
    tier.outputMultiplier = outputMultiplier;
  }
  const cacheWriteMultiplier = firstNonNegativeNumber(raw, [
    'cache_write_multiplier',
    'cacheWriteMultiplier',
  ]);
  if (cacheWriteMultiplier !== undefined) {
    tier.cacheWriteMultiplier = cacheWriteMultiplier;
  }
  const inclusive = firstBoolean(raw, LONG_CONTEXT_INCLUSIVE_KEYS);
  if (inclusive !== undefined) {
    tier.inputThresholdInclusive = inclusive;
  }
  return tier;
}

/** 解析长上下文分档（绝对价形或倍率形二选一） */
function parseLongContextTier(
  record: Record<string, unknown>,
): DiscoveredLongContextTier | undefined {
  const raw = readRawLongContext(record);
  if (!raw) {
    return undefined;
  }
  const inputThreshold = firstPositiveInt(raw, LONG_CONTEXT_THRESHOLD_KEYS);
  if (inputThreshold === undefined) {
    return undefined;
  }
  const input = readRatePerMillion(
    raw,
    ['input_per_million', 'inputPerMillion', 'input_per_million_usd'],
    ['input', 'prompt', 'input_cost_per_token'],
  );
  const output = readRatePerMillion(
    raw,
    ['output_per_million', 'outputPerMillion', 'output_per_million_usd'],
    ['output', 'completion', 'output_cost_per_token'],
  );
  // info 绝对价形：输入/输出腿齐全
  if (input !== undefined && output !== undefined) {
    const tier: DiscoveredLongContextTier = {
      inputThreshold,
      inputPerMillion: input,
      outputPerMillion: output,
    };
    const cacheRead = readRatePerMillion(
      raw,
      ['cache_read_per_million', 'cacheReadPerMillion'],
      ['cache_read', 'input_cache_read', 'cache_read_per_token'],
    );
    if (cacheRead !== undefined) {
      tier.cacheReadPerMillion = cacheRead;
    }
    const cacheWrite = readRatePerMillion(
      raw,
      ['cache_write_per_million', 'cacheWritePerMillion'],
      ['cache_write', 'input_cache_write', 'cache_write_per_token'],
    );
    if (cacheWrite !== undefined) {
      tier.cacheWritePerMillion = cacheWrite;
    }
    const inclusive = firstBoolean(raw, LONG_CONTEXT_INCLUSIVE_KEYS);
    if (inclusive !== undefined) {
      tier.inputThresholdInclusive = inclusive;
    }
    return tier;
  }
  // info 倍率形：以上游 multiplier 表达，展开时再乘基础单价
  return parseLongContextMultiplier(raw, inputThreshold);
}

/** 读取服务档成本原始对象（优先 pricing 内嵌） */
function readRawServiceTierCost(
  record: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const pricing = asRecord(fieldOf(record, 'pricing'));
  const fromPricing = pricing ? firstRecord(pricing, SERVICE_TIER_COST_KEYS) : undefined;
  return fromPricing ?? firstRecord(record, SERVICE_TIER_COST_KEYS);
}

/** 解析服务档成本倍率（仅保留非负有限值） */
function parseServiceTierCost(
  record: Record<string, unknown>,
): DiscoveredServiceTierCost | undefined {
  const raw = readRawServiceTierCost(record);
  if (!raw) {
    return undefined;
  }
  const cost: DiscoveredServiceTierCost = {};
  for (const name of SERVICE_TIER_NAMES) {
    const value = readNonNegativeNumber(fieldOf(raw, name));
    if (value !== undefined) {
      cost[name] = value;
    }
  }
  return Object.keys(cost).length > 0 ? cost : undefined;
}

/** 解析能力标志族（顶层 + capabilities 对象任一来源） */
function parseCapabilityFlags(
  record: Record<string, unknown>,
): DiscoveredCapabilityFlags | undefined {
  const capabilities = asRecord(fieldOf(record, 'capabilities'));
  const sources = capabilities ? [record, capabilities] : [record];
  const flags: DiscoveredCapabilityFlags = {};
  for (const field of CAPABILITY_BOOL_FIELDS) {
    const value = readBooleanFromSources(sources, field.keys);
    if (value !== undefined) {
      flags[field.target] = value;
    }
  }
  for (const field of CAPABILITY_STRING_FIELDS) {
    const value = readStringFromSources(sources, field.keys);
    if (value !== undefined) {
      flags[field.target] = value;
    }
  }
  return Object.keys(flags).length > 0 ? flags : undefined;
}

/** 判定价格状态合法值 */
function isDiscoveredPricingStatus(value: string): value is DiscoveredPricingStatus {
  return PRICING_STATUS_VALUES.has(value);
}

/** 解析价格状态（未知值丢弃） */
function parsePricingStatus(
  record: Record<string, unknown>,
): DiscoveredPricingStatus | undefined {
  const raw = firstString(record, PRICING_STATUS_KEYS);
  if (raw === undefined) {
    return undefined;
  }
  const normalized = raw.toLowerCase();
  return isDiscoveredPricingStatus(normalized) ? normalized : undefined;
}

/** 归一思考控制模式（未知模式回退 undefined） */
function normalizeThinkingMode(raw: unknown): ThinkingControlMode | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === 'effort' ||
    normalized === 'budget' ||
    normalized === 'google-level' ||
    normalized === 'anthropic-adaptive' ||
    normalized === 'anthropic-budget-effort'
  ) {
    return normalized;
  }
  return undefined;
}

/** 归一档位映射（键为档位；缺省 off） */
function normalizeEffortMap(raw: unknown): Record<string, string> | undefined {
  const record = asRecord(raw);
  if (!record) {
    return undefined;
  }
  const map: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    const normalizedKey = normalizeThinkingEfforts([key])[0];
    if (normalizedKey === undefined || typeof value !== 'string' || value.trim().length === 0) {
      continue;
    }
    map[normalizedKey] = value.trim();
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

/** 归一档位 wire 路由（允许 off 键） */
function normalizeEffortRouting(raw: unknown): Record<string, string> | undefined {
  const record = asRecord(raw);
  if (!record) {
    return undefined;
  }
  const map: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    const normalizedKey =
      key.trim().toLowerCase() === 'off' ? 'off' : normalizeThinkingEfforts([key])[0];
    if (normalizedKey === undefined || typeof value !== 'string' || value.trim().length === 0) {
      continue;
    }
    map[normalizedKey] = value.trim();
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

/** 归一档位 token 预算（正值） */
function normalizeEffortBudgets(raw: unknown): Record<string, number> | undefined {
  const record = asRecord(raw);
  if (!record) {
    return undefined;
  }
  const map: Record<string, number> = {};
  for (const [key, value] of Object.entries(record)) {
    const normalizedKey = normalizeThinkingEfforts([key])[0];
    const budget = readPositiveInt(value);
    if (normalizedKey === undefined || budget === undefined) {
      continue;
    }
    map[normalizedKey] = budget;
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

/** 读取思考原始对象 */
function readThinkingSource(
  record: Record<string, unknown>,
): Record<string, unknown> | undefined {
  return firstRecord(record, THINKING_SOURCE_KEYS);
}

/** 读取思考档位原始数组（对象内优先，再顶层与数组形态） */
function readThinkingEffortsRaw(
  source: Record<string, unknown> | undefined,
  record: Record<string, unknown>,
): unknown {
  if (source) {
    for (const key of THINKING_EFFORTS_KEYS) {
      const value = fieldOf(source, key);
      if (Array.isArray(value)) {
        return value;
      }
    }
  }
  for (const key of THINKING_EFFORTS_KEYS) {
    const value = fieldOf(record, key);
    if (Array.isArray(value)) {
      return value;
    }
  }
  for (const key of THINKING_SOURCE_KEYS) {
    const value = fieldOf(record, key);
    if (Array.isArray(value)) {
      return value;
    }
  }
  return undefined;
}

/** 解析思考阶梯（有任一信号才产生字段） */
function parseThinkingLadder(
  record: Record<string, unknown>,
): ThinkingLadderConfig | undefined {
  const source = readThinkingSource(record);
  let effortsRaw = readThinkingEffortsRaw(source, record);
  const rawThinking = fieldOf(record, 'thinking');
  if (effortsRaw === undefined && typeof rawThinking === 'string') {
    const token = normalizeThinkingEfforts([rawThinking])[0];
    if (token !== undefined) {
      effortsRaw = [rawThinking];
    }
  }
  const efforts = normalizeThinkingEfforts(effortsRaw);
  const modeRaw =
    firstString(source, THINKING_MODE_KEYS) ?? firstString(record, THINKING_MODE_KEYS);
  const mode = normalizeThinkingMode(modeRaw);
  const defaultLevel = normalizeThinkingEfforts([
    firstString(source, THINKING_DEFAULT_KEYS) ?? firstString(record, THINKING_DEFAULT_KEYS),
  ])[0];
  const effortMap = normalizeEffortMap(
    (source ? firstRecord(source, THINKING_EFFORT_MAP_KEYS) : undefined) ??
      firstRecord(record, THINKING_EFFORT_MAP_KEYS),
  );
  const effortRouting = normalizeEffortRouting(
    (source ? firstRecord(source, THINKING_EFFORT_ROUTING_KEYS) : undefined) ??
      firstRecord(record, THINKING_EFFORT_ROUTING_KEYS),
  );
  const effortBudgets = normalizeEffortBudgets(
    (source ? firstRecord(source, THINKING_EFFORT_BUDGET_KEYS) : undefined) ??
      firstRecord(record, THINKING_EFFORT_BUDGET_KEYS),
  );
  const boolSources = source ? [record, source] : [record];
  const booleans: Partial<
    Pick<
      ThinkingLadderConfig,
      | 'supportsDisplay'
      | 'prefixBinding'
      | 'suppressWhenOff'
      | 'requiresEffort'
      | 'unverified'
      | 'dialectUnverified'
    >
  > = {};
  for (const field of THINKING_BOOL_FIELDS) {
    const value = readBooleanFromSources(boolSources, field.keys);
    if (value !== undefined) {
      booleans[field.target] = value;
    }
  }
  const hasSignal =
    efforts.length > 0 ||
    mode !== undefined ||
    defaultLevel !== undefined ||
    effortMap !== undefined ||
    effortRouting !== undefined ||
    effortBudgets !== undefined ||
    Object.keys(booleans).length > 0;
  if (!hasSignal) {
    return undefined;
  }
  const ladder: ThinkingLadderConfig = { mode: mode ?? 'effort', efforts };
  if (defaultLevel !== undefined) {
    ladder.defaultLevel = defaultLevel;
  }
  if (effortMap !== undefined) {
    ladder.effortMap = effortMap;
  }
  if (effortRouting !== undefined) {
    ladder.effortRouting = effortRouting;
  }
  if (effortBudgets !== undefined) {
    ladder.effortBudgets = effortBudgets;
  }
  return { ...ladder, ...booleans };
}

/**
 * 解析发现到的模型元数据（纯函数，非法字段逐位丢弃）
 *
 * @param raw 模型列表原始条目
 * @returns 归一后的元数据（无任何可用字段返回空对象）
 */
export function parseDiscoveredModelMetadata(raw: unknown): DiscoveredModelMetadata {
  const record = asRecord(raw);
  if (!record) {
    return {};
  }
  const metadata: DiscoveredModelMetadata = {};
  const contextWindow = parseContextWindow(record);
  if (contextWindow !== undefined) {
    metadata.contextWindow = contextWindow;
  }
  const maxOutputTokens = parseMaxOutputTokens(record);
  if (maxOutputTokens !== undefined) {
    metadata.maxOutputTokens = maxOutputTokens;
  }
  const supportsVision = parseSupportsVision(record);
  if (supportsVision !== undefined) {
    metadata.supportsVision = supportsVision;
  }
  const supportsReasoning = parseSupportsReasoning(record);
  if (supportsReasoning !== undefined) {
    metadata.supportsReasoning = supportsReasoning;
  }
  const supportsTools = parseSupportsTools(record);
  if (supportsTools !== undefined) {
    metadata.supportsTools = supportsTools;
  }
  const pricing = parsePricing(record);
  if (pricing !== undefined) {
    metadata.pricing = pricing;
  }
  const maxContextWindow = firstPositiveInt(record, MAX_CONTEXT_KEYS);
  if (maxContextWindow !== undefined) {
    metadata.maxContextWindow = maxContextWindow;
  }
  const contextWindowAuthoritative = firstBoolean(record, CONTEXT_AUTHORITATIVE_KEYS);
  if (contextWindowAuthoritative !== undefined) {
    metadata.contextWindowAuthoritative = contextWindowAuthoritative;
  }
  const longContextWindowUncapped = firstBoolean(record, LONG_CONTEXT_UNCAPPED_KEYS);
  if (longContextWindowUncapped !== undefined) {
    metadata.longContextWindowUncapped = longContextWindowUncapped;
  }
  const longContext = parseLongContextTier(record);
  if (longContext !== undefined) {
    metadata.longContext = longContext;
  }
  const serviceTierCost = parseServiceTierCost(record);
  if (serviceTierCost !== undefined) {
    metadata.serviceTierCost = serviceTierCost;
  }
  const pricingStatus = parsePricingStatus(record);
  if (pricingStatus !== undefined) {
    metadata.pricingStatus = pricingStatus;
  }
  const flags = parseCapabilityFlags(record);
  if (flags !== undefined) {
    metadata.flags = flags;
  }
  const thinking = parseThinkingLadder(record);
  if (thinking !== undefined) {
    metadata.thinking = thinking;
  }
  return metadata;
}

/** 判断元数据是否包含任何可用字段 */
export function hasDiscoveredModelMetadata(
  metadata: DiscoveredModelMetadata | undefined,
): metadata is DiscoveredModelMetadata {
  return metadata !== undefined && Object.keys(metadata).length > 0;
}

/** 归一化持久化单价（磁盘数据可能残缺；非法腿丢弃） */
function normalizePricing(value: unknown): DiscoveredModelPricing | undefined {
  const record = asRecord(value);
  if (!record) {
    return undefined;
  }
  const pricing: DiscoveredModelPricing = {};
  const input = readNonNegativeNumber(fieldOf(record, 'inputPerMillion'));
  if (input !== undefined) {
    pricing.inputPerMillion = input;
  }
  const output = readNonNegativeNumber(fieldOf(record, 'outputPerMillion'));
  if (output !== undefined) {
    pricing.outputPerMillion = output;
  }
  const cacheRead = readNonNegativeNumber(fieldOf(record, 'cacheReadPerMillion'));
  if (cacheRead !== undefined) {
    pricing.cacheReadPerMillion = cacheRead;
  }
  const cacheWrite = readNonNegativeNumber(fieldOf(record, 'cacheWritePerMillion'));
  if (cacheWrite !== undefined) {
    pricing.cacheWritePerMillion = cacheWrite;
  }
  return Object.keys(pricing).length > 0 ? pricing : undefined;
}

/** 归一化长上下文分档（绝对价形或倍率形二选一） */
function normalizeLongContextTier(value: unknown): DiscoveredLongContextTier | undefined {
  const record = asRecord(value);
  if (!record) {
    return undefined;
  }
  const inputThreshold = readPositiveInt(fieldOf(record, 'inputThreshold'));
  if (inputThreshold === undefined) {
    return undefined;
  }
  const inputPerMillion = readNonNegativeNumber(fieldOf(record, 'inputPerMillion'));
  const outputPerMillion = readNonNegativeNumber(fieldOf(record, 'outputPerMillion'));
  const inputMultiplier = readNonNegativeNumber(fieldOf(record, 'inputMultiplier'));
  // info 绝对价形优先：输入/输出腿齐全时按绝对价归一
  const tier: DiscoveredLongContextTier =
    inputPerMillion !== undefined && outputPerMillion !== undefined
      ? { inputThreshold, inputPerMillion, outputPerMillion }
      : inputMultiplier !== undefined && inputMultiplier > 0
        ? { inputThreshold, inputMultiplier }
        : { inputThreshold };
  if (tier.inputPerMillion === undefined && tier.inputMultiplier === undefined) {
    return undefined;
  }
  const cacheRead = readNonNegativeNumber(fieldOf(record, 'cacheReadPerMillion'));
  if (cacheRead !== undefined) {
    tier.cacheReadPerMillion = cacheRead;
  }
  const cacheWrite = readNonNegativeNumber(fieldOf(record, 'cacheWritePerMillion'));
  if (cacheWrite !== undefined) {
    tier.cacheWritePerMillion = cacheWrite;
  }
  const outputMultiplier = readNonNegativeNumber(fieldOf(record, 'outputMultiplier'));
  if (outputMultiplier !== undefined) {
    tier.outputMultiplier = outputMultiplier;
  }
  const cacheWriteMultiplier = readNonNegativeNumber(fieldOf(record, 'cacheWriteMultiplier'));
  if (cacheWriteMultiplier !== undefined) {
    tier.cacheWriteMultiplier = cacheWriteMultiplier;
  }
  const inclusive = fieldOf(record, 'inputThresholdInclusive');
  if (typeof inclusive === 'boolean') {
    tier.inputThresholdInclusive = inclusive;
  }
  return tier;
}

/** 归一化服务档成本倍率 */
function normalizeServiceTierCost(value: unknown): DiscoveredServiceTierCost | undefined {
  const record = asRecord(value);
  if (!record) {
    return undefined;
  }
  const cost: DiscoveredServiceTierCost = {};
  for (const name of SERVICE_TIER_NAMES) {
    const rate = readNonNegativeNumber(fieldOf(record, name));
    if (rate !== undefined) {
      cost[name] = rate;
    }
  }
  return Object.keys(cost).length > 0 ? cost : undefined;
}

/** 归一化能力标志族 */
function normalizeCapabilityFlags(value: unknown): DiscoveredCapabilityFlags | undefined {
  const record = asRecord(value);
  if (!record) {
    return undefined;
  }
  const flags: DiscoveredCapabilityFlags = {};
  for (const field of CAPABILITY_BOOL_FIELDS) {
    const boolValue = fieldOf(record, field.target);
    if (typeof boolValue === 'boolean') {
      flags[field.target] = boolValue;
    }
  }
  for (const field of CAPABILITY_STRING_FIELDS) {
    const rawValue = fieldOf(record, field.target);
    if (typeof rawValue === 'string' && rawValue.trim().length > 0) {
      flags[field.target] = rawValue.trim();
    }
  }
  return Object.keys(flags).length > 0 ? flags : undefined;
}

/** 归一化价格状态 */
function normalizePricingStatus(value: unknown): DiscoveredPricingStatus | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  return isDiscoveredPricingStatus(normalized) ? normalized : undefined;
}

/** 归一化思考阶梯（持久化形状；efforts 为空且无附加字段时丢弃） */
function normalizeThinkingLadder(value: unknown): ThinkingLadderConfig | undefined {
  const record = asRecord(value);
  if (!record) {
    return undefined;
  }
  const efforts = normalizeThinkingEfforts(fieldOf(record, 'efforts'));
  const mode = normalizeThinkingMode(firstString(record, ['mode'])) ?? 'effort';
  const ladder: ThinkingLadderConfig = { mode, efforts };
  let hasExtra = false;
  const defaultLevel = normalizeThinkingEfforts([
    firstString(record, ['defaultLevel']),
  ])[0];
  if (defaultLevel !== undefined) {
    ladder.defaultLevel = defaultLevel;
    hasExtra = true;
  }
  const effortMap = normalizeEffortMap(fieldOf(record, 'effortMap'));
  if (effortMap !== undefined) {
    ladder.effortMap = effortMap;
    hasExtra = true;
  }
  const effortRouting = normalizeEffortRouting(fieldOf(record, 'effortRouting'));
  if (effortRouting !== undefined) {
    ladder.effortRouting = effortRouting;
    hasExtra = true;
  }
  const effortBudgets = normalizeEffortBudgets(fieldOf(record, 'effortBudgets'));
  if (effortBudgets !== undefined) {
    ladder.effortBudgets = effortBudgets;
    hasExtra = true;
  }
  for (const field of THINKING_BOOL_FIELDS) {
    const boolValue = fieldOf(record, field.target);
    if (typeof boolValue === 'boolean') {
      ladder[field.target] = boolValue;
      hasExtra = true;
    }
  }
  if (efforts.length === 0 && !hasExtra) {
    return undefined;
  }
  return ladder;
}

/**
 * 归一化持久化元数据（旧缓存无此字段或形状非法时返回 undefined）
 *
 * @param value 磁盘读取到的原始值
 * @returns 合法元数据或 undefined
 */
export function normalizeDiscoveredModelMetadata(
  value: unknown,
): DiscoveredModelMetadata | undefined {
  const record = asRecord(value);
  if (!record) {
    return undefined;
  }
  const metadata: DiscoveredModelMetadata = {};
  const contextWindow = readPositiveInt(fieldOf(record, 'contextWindow'));
  if (contextWindow !== undefined) {
    metadata.contextWindow = contextWindow;
  }
  const maxOutputTokens = readPositiveInt(fieldOf(record, 'maxOutputTokens'));
  if (maxOutputTokens !== undefined) {
    metadata.maxOutputTokens = maxOutputTokens;
  }
  const supportsVision = fieldOf(record, 'supportsVision');
  if (typeof supportsVision === 'boolean') {
    metadata.supportsVision = supportsVision;
  }
  const supportsReasoning = fieldOf(record, 'supportsReasoning');
  if (typeof supportsReasoning === 'boolean') {
    metadata.supportsReasoning = supportsReasoning;
  }
  const supportsTools = fieldOf(record, 'supportsTools');
  if (typeof supportsTools === 'boolean') {
    metadata.supportsTools = supportsTools;
  }
  const pricing = normalizePricing(fieldOf(record, 'pricing'));
  if (pricing !== undefined) {
    metadata.pricing = pricing;
  }
  const maxContextWindow = readPositiveInt(fieldOf(record, 'maxContextWindow'));
  if (maxContextWindow !== undefined) {
    metadata.maxContextWindow = maxContextWindow;
  }
  const contextWindowAuthoritative = fieldOf(record, 'contextWindowAuthoritative');
  if (typeof contextWindowAuthoritative === 'boolean') {
    metadata.contextWindowAuthoritative = contextWindowAuthoritative;
  }
  const longContextWindowUncapped = fieldOf(record, 'longContextWindowUncapped');
  if (typeof longContextWindowUncapped === 'boolean') {
    metadata.longContextWindowUncapped = longContextWindowUncapped;
  }
  const longContext = normalizeLongContextTier(fieldOf(record, 'longContext'));
  if (longContext !== undefined) {
    metadata.longContext = longContext;
  }
  const serviceTierCost = normalizeServiceTierCost(fieldOf(record, 'serviceTierCost'));
  if (serviceTierCost !== undefined) {
    metadata.serviceTierCost = serviceTierCost;
  }
  const pricingStatus = normalizePricingStatus(fieldOf(record, 'pricingStatus'));
  if (pricingStatus !== undefined) {
    metadata.pricingStatus = pricingStatus;
  }
  const flags = normalizeCapabilityFlags(fieldOf(record, 'flags'));
  if (flags !== undefined) {
    metadata.flags = flags;
  }
  const thinking = normalizeThinkingLadder(fieldOf(record, 'thinking'));
  if (thinking !== undefined) {
    metadata.thinking = thinking;
  }
  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

/** 合并单腿单价（新值优先，旧值补缺） */
function mergePricingLegs(
  previous: DiscoveredModelPricing | undefined,
  fresh: DiscoveredModelPricing | undefined,
): DiscoveredModelPricing | undefined {
  if (!previous && !fresh) {
    return undefined;
  }
  const merged: DiscoveredModelPricing = {};
  const input = fresh?.inputPerMillion ?? previous?.inputPerMillion;
  if (input !== undefined) {
    merged.inputPerMillion = input;
  }
  const output = fresh?.outputPerMillion ?? previous?.outputPerMillion;
  if (output !== undefined) {
    merged.outputPerMillion = output;
  }
  const cacheRead = fresh?.cacheReadPerMillion ?? previous?.cacheReadPerMillion;
  if (cacheRead !== undefined) {
    merged.cacheReadPerMillion = cacheRead;
  }
  const cacheWrite = fresh?.cacheWritePerMillion ?? previous?.cacheWritePerMillion;
  if (cacheWrite !== undefined) {
    merged.cacheWritePerMillion = cacheWrite;
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** 合并字符串映射（本次键优先进，缺失键沿用上次） */
function mergeStringRecord(
  previous: Readonly<Record<string, string>> | undefined,
  fresh: Readonly<Record<string, string>> | undefined,
): Record<string, string> | undefined {
  if (!previous && !fresh) {
    return undefined;
  }
  const merged: Record<string, string> = { ...(previous ?? {}) };
  Object.assign(merged, fresh ?? {});
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** 合并数值映射（本次键优先进，缺失键沿用上次） */
function mergeNumberRecord(
  previous: Readonly<Record<string, number>> | undefined,
  fresh: Readonly<Record<string, number>> | undefined,
): Record<string, number> | undefined {
  if (!previous && !fresh) {
    return undefined;
  }
  const merged: Record<string, number> = { ...(previous ?? {}) };
  Object.assign(merged, fresh ?? {});
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** 合并服务档成本（逐档本次优先） */
function mergeServiceTierCost(
  previous: DiscoveredServiceTierCost | undefined,
  fresh: DiscoveredServiceTierCost | undefined,
): DiscoveredServiceTierCost | undefined {
  if (!previous && !fresh) {
    return undefined;
  }
  const merged: DiscoveredServiceTierCost = {};
  for (const name of SERVICE_TIER_NAMES) {
    const rate = fresh?.[name] ?? previous?.[name];
    if (rate !== undefined) {
      merged[name] = rate;
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** 合并能力标志（逐位本次优先） */
function mergeCapabilityFlags(
  previous: DiscoveredCapabilityFlags | undefined,
  fresh: DiscoveredCapabilityFlags | undefined,
): DiscoveredCapabilityFlags | undefined {
  if (!previous && !fresh) {
    return undefined;
  }
  const merged: DiscoveredCapabilityFlags = {};
  for (const field of CAPABILITY_BOOL_FIELDS) {
    const value = fresh?.[field.target] ?? previous?.[field.target];
    if (value !== undefined) {
      merged[field.target] = value;
    }
  }
  for (const field of CAPABILITY_STRING_FIELDS) {
    const value = fresh?.[field.target] ?? previous?.[field.target];
    if (value !== undefined) {
      merged[field.target] = value;
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** 合并思考阶梯（本次字段优先，映射逐键合并） */
function mergeThinkingLadder(
  previous: ThinkingLadderConfig | undefined,
  fresh: ThinkingLadderConfig | undefined,
): ThinkingLadderConfig | undefined {
  if (!previous && !fresh) {
    return undefined;
  }
  const efforts = fresh && fresh.efforts.length > 0 ? fresh.efforts : (previous?.efforts ?? []);
  const merged: ThinkingLadderConfig = {
    mode: fresh?.mode ?? previous?.mode ?? 'effort',
    efforts,
  };
  const defaultLevel = fresh?.defaultLevel ?? previous?.defaultLevel;
  if (defaultLevel !== undefined) {
    merged.defaultLevel = defaultLevel;
  }
  const effortMap = mergeStringRecord(previous?.effortMap, fresh?.effortMap);
  if (effortMap !== undefined) {
    merged.effortMap = effortMap;
  }
  const effortRouting = mergeStringRecord(previous?.effortRouting, fresh?.effortRouting);
  if (effortRouting !== undefined) {
    merged.effortRouting = effortRouting;
  }
  const effortBudgets = mergeNumberRecord(previous?.effortBudgets, fresh?.effortBudgets);
  if (effortBudgets !== undefined) {
    merged.effortBudgets = effortBudgets;
  }
  for (const field of THINKING_BOOL_FIELDS) {
    const value = fresh?.[field.target] ?? previous?.[field.target];
    if (value !== undefined) {
      merged[field.target] = value;
    }
  }
  return merged;
}

/**
 * 合并两次发现的元数据（本次字段优先，缺失字段沿用上次）
 *
 * @param previous 上次持久化元数据
 * @param fresh 本次解析元数据
 * @returns 合并结果（均无字段返回 undefined）
 */
export function mergeDiscoveredModelMetadata(
  previous: DiscoveredModelMetadata | undefined,
  fresh: DiscoveredModelMetadata | undefined,
): DiscoveredModelMetadata | undefined {
  if (!previous && !fresh) {
    return undefined;
  }
  const merged: DiscoveredModelMetadata = {};
  const contextWindow = fresh?.contextWindow ?? previous?.contextWindow;
  if (contextWindow !== undefined) {
    merged.contextWindow = contextWindow;
  }
  const maxOutputTokens = fresh?.maxOutputTokens ?? previous?.maxOutputTokens;
  if (maxOutputTokens !== undefined) {
    merged.maxOutputTokens = maxOutputTokens;
  }
  const supportsVision = fresh?.supportsVision ?? previous?.supportsVision;
  if (supportsVision !== undefined) {
    merged.supportsVision = supportsVision;
  }
  const supportsReasoning = fresh?.supportsReasoning ?? previous?.supportsReasoning;
  if (supportsReasoning !== undefined) {
    merged.supportsReasoning = supportsReasoning;
  }
  const supportsTools = fresh?.supportsTools ?? previous?.supportsTools;
  if (supportsTools !== undefined) {
    merged.supportsTools = supportsTools;
  }
  const pricing = mergePricingLegs(previous?.pricing, fresh?.pricing);
  if (pricing !== undefined) {
    merged.pricing = pricing;
  }
  const maxContextWindow = fresh?.maxContextWindow ?? previous?.maxContextWindow;
  if (maxContextWindow !== undefined) {
    merged.maxContextWindow = maxContextWindow;
  }
  const contextWindowAuthoritative =
    fresh?.contextWindowAuthoritative ?? previous?.contextWindowAuthoritative;
  if (contextWindowAuthoritative !== undefined) {
    merged.contextWindowAuthoritative = contextWindowAuthoritative;
  }
  const longContextWindowUncapped =
    fresh?.longContextWindowUncapped ?? previous?.longContextWindowUncapped;
  if (longContextWindowUncapped !== undefined) {
    merged.longContextWindowUncapped = longContextWindowUncapped;
  }
  const longContext = fresh?.longContext ?? previous?.longContext;
  if (longContext !== undefined) {
    merged.longContext = longContext;
  }
  const serviceTierCost = mergeServiceTierCost(previous?.serviceTierCost, fresh?.serviceTierCost);
  if (serviceTierCost !== undefined) {
    merged.serviceTierCost = serviceTierCost;
  }
  const pricingStatus = fresh?.pricingStatus ?? previous?.pricingStatus;
  if (pricingStatus !== undefined) {
    merged.pricingStatus = pricingStatus;
  }
  const flags = mergeCapabilityFlags(previous?.flags, fresh?.flags);
  if (flags !== undefined) {
    merged.flags = flags;
  }
  const thinking = mergeThinkingLadder(previous?.thinking, fresh?.thinking);
  if (thinking !== undefined) {
    merged.thinking = thinking;
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** 逐字段取首个已定义值 */
export function resolveModelMetadataPriority(input: {
  /** 用户显式覆盖（最高优先） */
  override?: ModelLimitFields;
  /** 发现值 */
  discovered?: DiscoveredModelMetadata;
  /** 既有硬编码推断（最低优先） */
  fallback?: ModelLimitFields;
}): ModelLimitFields {
  const resolved: ModelLimitFields = {};
  const contextWindow =
    input.override?.contextWindow ?? input.discovered?.contextWindow ?? input.fallback?.contextWindow;
  if (contextWindow !== undefined) {
    resolved.contextWindow = contextWindow;
  }
  const maxOutputTokens =
    input.override?.maxOutputTokens ??
    input.discovered?.maxOutputTokens ??
    input.fallback?.maxOutputTokens;
  if (maxOutputTokens !== undefined) {
    resolved.maxOutputTokens = maxOutputTokens;
  }
  const supportsVision =
    input.override?.supportsVision ?? input.discovered?.supportsVision ?? input.fallback?.supportsVision;
  if (supportsVision !== undefined) {
    resolved.supportsVision = supportsVision;
  }
  const supportsReasoning =
    input.override?.supportsReasoning ??
    input.discovered?.supportsReasoning ??
    input.fallback?.supportsReasoning;
  if (supportsReasoning !== undefined) {
    resolved.supportsReasoning = supportsReasoning;
  }
  const supportsTools =
    input.override?.supportsTools ?? input.discovered?.supportsTools ?? input.fallback?.supportsTools;
  if (supportsTools !== undefined) {
    resolved.supportsTools = supportsTools;
  }
  return resolved;
}
