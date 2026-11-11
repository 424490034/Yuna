// info 模型发现元数据解析纯核心：上下文窗口 / 输出上限 / 能力位 / 单价
// info 输入为模型列表单条原始条目，输出只包含解析成功的字段（未提供时不产生键）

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

/** 发现到的模型元数据 */
export interface DiscoveredModelMetadata {
  /** 上下文窗口（输入 token） */
  contextWindow?: number;
  /** 最大输出 token */
  maxOutputTokens?: number;
  /** 视觉输入能力 */
  supportsVision?: boolean;
  /** 推理能力 */
  supportsReasoning?: boolean;
  /** 工具调用能力 */
  supportsTools?: boolean;
  /** 单价 */
  pricing?: DiscoveredModelPricing;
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
