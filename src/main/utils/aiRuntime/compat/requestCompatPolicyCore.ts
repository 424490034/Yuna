import type { ModelCapabilities } from '../core/types';
// info 输出上限全局天花板：未声明放开时沿用历史 64k 钳制
import { OPENAI_PROVIDER_MAX_OUTPUT_TOKENS } from '../core/requestCompatCore';
// info 本地 serving-engine wire 规则表与 effort 纠偏
import {
  resolveServingEngineWireRule,
  type ServingEngineWireRule,
} from './servingEngineWireRules';
// info provider 名称携带端点类型解析（自定义引擎按名称推断）
import { endpointTypeOfName } from './endpointTypeCore';
// info 学习到的关思考模式消费（探测结论按双向结构缓存）
import { resolveLearnedThinkingDisableMode } from '../core/thinkingOffWiringCore';

/**
 * requestCompatPolicyCore — 请求字段兼容轴解析与应用（纯函数，无 IO）
 *
 * 口径：
 * - 轴解析结果以能力位形式注入，请求组装层按能力位分派；
 * - 未命中矩阵（未知 vendor/模型/协议）返回空对象，线上行为与历史逐位一致；
 * - 已有显式能力位不覆盖（调用方声明优先于家族推断）。
 */

/** 工具 strict 注入策略（all_strict 恒注入｜none 不注入｜mixed 只保留原本声明的） */
export type ToolStrictMode = 'all_strict' | 'none' | 'mixed';

/** 工具 schema 方言（moonshot-mfjs 严格子集｜grammar 语法约束后端去除裸布尔子 schema） */
export type ToolSchemaFlavor = 'moonshot-mfjs' | 'grammar';

/** 思考编码方言（openai 顶层 effort｜openrouter reasoning 对象｜kimi thinking 对象｜qwen 顶层开关｜chat-template kwargs 开关） */
export type ThinkingFormat =
  | 'openai'
  | 'openrouter'
  | 'zai'
  | 'kimi'
  | 'qwen'
  | 'qwen-chat-template'
  | 'chat-template';

/** 关闭思考的线上编码模式（按方言选择端点真正接受的关闭形态） */
export type ReasoningDisableMode =
  | 'omit'
  | 'lowest-effort'
  | 'none-effort'
  | 'openrouter-enabled-false'
  | 'cline-enabled-false'
  | 'venice-disable-thinking'
  | 'zai-thinking-disabled'
  | 'qwen-enable-thinking-false'
  | 'qwen-template-false'
  | 'chat-template-thinking-false';

/** 字段兼容轴（本批扩展；未声明即零行为变化） */
export interface WireCompatAxes {
  /** 输出上限 wire 字段名（声明后优先于推理模型启发式） */
  maxTokensField?: 'max_tokens' | 'max_completion_tokens';
  /** 是否支持 developer 角色发送 system 提示（缺省视为不支持，行为不变） */
  supportsDeveloperRole?: boolean;
  /** 流式响应是否回传 usage（缺省 true；false 时省略 stream_options） */
  supportsUsageInStreaming?: boolean;
  /** 输出上限按模型真实上限放开全局 64k 钳制 */
  clampOutputToModelMax?: boolean;
  /** 端点必须始终携带输出上限（缺省不带上限时补齐） */
  alwaysSendMaxTokens?: boolean;
  /** 端点是否接受工具 schema 的 strict 字段 */
  supportsStrictMode?: boolean;
  /** 工具 strict 注入策略 */
  toolStrictMode?: ToolStrictMode;
  /** 工具 schema 方言（声明后按方言改写 schema 形态） */
  toolSchemaFlavor?: ToolSchemaFlavor;
  /** 端点是否接受 tool_choice 字段（false 时整体移除） */
  supportsToolChoice?: boolean;
  /** 端点是否接受强制工具选择（false 时降级 auto） */
  supportsForcedToolChoice?: boolean;
  /** 端点是否接受多条 system 消息（false 时合并为一条） */
  supportsMultipleSystemMessages?: boolean;
  /** 思考编码方言（声明后请求组装层按方言写入开关载荷） */
  thinkingFormat?: ThinkingFormat;
  /** 关闭思考的线上编码模式 */
  reasoningDisableMode?: ReasoningDisableMode;
  /** 端点是否接受 reasoning 参数（reasoning_effort 等） */
  supportsReasoningParams?: boolean;
  /** 端点声明后整体省略 reasoning_effort */
  omitReasoningEffort?: boolean;
  /** 引擎可接受的 effort 档位纠偏（不支持的档位映射到就近档） */
  reasoningEffortMap?: Readonly<Record<string, string>>;
  /** 端点是否接受采样参数（false 时移除 temperature/top_p） */
  supportsSamplingParams?: boolean;
  /** Gemini 兼容网关不接受回放的 base64 思考签名（开启后请求侧剥离，缺省保持回放） */
  base64SkipThoughtSignature?: boolean;
  /** Gemini 请求体不携带采样参数（opt-in，缺省保持既有采样参数） */
  googleOmitSampling?: boolean;
  /** Gemini 输出上限固定为模型最大值（opt-in，缺省沿用调用方上限） */
  googlePinMaxOutputTokens?: boolean;
  /** Gemini 原生回放：保留 provider 元数据与思考签名（opt-in，缺省不额外保留） */
  googleNativeReplay?: boolean;
  /** 学习到的思考开关双向能力缓存（关思考探测结论；缺省不介入，保持既有行为） */
  thinkingCapability?: unknown;
}

/** 能力位 + 兼容轴的合成视图（兼容轴以可选位挂在能力对象上） */
export type CompatCapabilities = ModelCapabilities & WireCompatAxes;

/** 轴解析输入（运行时配置的最小切片） */
export interface WireCompatAxesInput {
  modelId: string;
  vendorId: string;
  apiProtocol: string;
  /** info 端点级显式兼容声明（按 provider/模型配置注入，优先于协议推断） */
  compat?: WireCompatAxes;
  /** info 端点类型（本地 serving-engine；缺省按 vendorId/名称推断） */
  endpointType?: string;
}

/** 归一化视图：调用方传入的 ModelCapabilities 可能带兼容轴位 */
function asCompat(capabilities?: ModelCapabilities): CompatCapabilities | undefined {
  return capabilities as CompatCapabilities | undefined;
}

/** 归一化为小写去空白 */
function normalize(value: string): string {
  return value.trim().toLowerCase();
}

/** 取纯模型名（代理路由 id 形如 'deepseek/deepseek-chat'，按纯名匹配家族） */
function pureModelName(modelId: string): string {
  const normalized = normalize(modelId);
  return normalized.split('/').pop() ?? normalized;
}

/** 家族前缀匹配 */
function matchesFamilyPrefix(modelName: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => modelName.startsWith(prefix));
}

/** 不支持 developer 角色的厂商（官方端点按 system 处理更稳） */
const DEVELOPER_ROLE_UNSUPPORTED_VENDORS = ['deepseek', 'zhipu'] as const;

/** 不支持 developer 角色的模型家族前缀 */
const DEVELOPER_ROLE_UNSUPPORTED_PREFIXES = [
  'deepseek',
  'glm',
  'kimi',
  'minimax',
  'qwen',
  'mimo',
] as const;

/** 输出上限字段固定走 max_tokens 的模型家族前缀（网关按旧字段校验） */
const MAX_TOKENS_FIELD_FAMILIES = ['deepseek', 'glm', 'kimi', 'minimax', 'qwen', 'mimo'] as const;

/** 按模型真实上限放开 64k 钳制的家族（网关按模型目录上限校验） */
const CLAMP_TO_MODEL_MAX_FAMILIES = ['glm', 'kimi', 'moonshot', 'zai', 'minimax'] as const;

/** 必须始终携带输出上限的家族（缺省不带上限会被网关按 0 处理） */
const ALWAYS_SEND_MAX_TOKENS_FAMILIES = ['kimi', 'moonshot'] as const;

/** 不接受工具 schema strict 字段的家族（严格网关对未知键整体 400） */
const STRICT_UNSUPPORTED_FAMILIES = [
  'deepseek',
  'glm',
  'kimi',
  'moonshot',
  'minimax',
  'qwen',
  'mimo',
  'grok',
] as const;

/** 不接受 tool_choice 的家族（思考模式校验整体拒绝） */
const TOOL_CHOICE_UNSUPPORTED_FAMILIES = ['deepseek', 'grok'] as const;

/** 不接受强制工具选择的家族（只认 auto/none） */
const FORCED_TOOL_CHOICE_UNSUPPORTED_FAMILIES = ['qwen', 'glm'] as const;

/** 只接受单条 system 消息的家族（多条 system 被合并且后续 400） */
const SINGLE_SYSTEM_MESSAGE_FAMILIES = [
  'deepseek',
  'glm',
  'kimi',
  'moonshot',
  'minimax',
  'qwen',
  'mimo',
] as const;

/** 关闭思考走最低档 effort 的家族（不接受显式关闭开关） */
const NONE_EFFORT_DISABLE_FAMILIES = ['glm', 'zai'] as const;

/** 走 openrouter reasoning 对象的厂商（网关统一改写上游方言） */
const OPENROUTER_THINKING_VENDORS = ['openrouter'] as const;

/** 走 kimi thinking 对象的厂商 */
const KIMI_THINKING_VENDORS = ['kimi', 'moonshot'] as const;

/** 走 kimi thinking 对象的模型家族前缀 */
const KIMI_THINKING_PREFIXES = ['kimi', 'moonshot'] as const;

/** 走 qwen 顶层 enable_thinking 开关的厂商 */
const QWEN_THINKING_VENDORS = ['qwen', 'alibaba', 'dashscope'] as const;

/** 走 qwen 顶层 enable_thinking 开关的模型家族前缀 */
const QWEN_THINKING_PREFIXES = ['qwen'] as const;

/** 托管 qwen 时走 chat_template_kwargs.enable_thinking 的厂商（严格请求 schema 拒绝顶层开关） */
const QWEN_TEMPLATE_VENDORS = ['nvidia', 'nim'] as const;

/** 走 chat_template_kwargs.thinking 开关的本地推理后端 */
const CHAT_TEMPLATE_VENDORS = ['vllm', 'sglang', 'ollama', 'lmstudio', 'llamacpp'] as const;

/**
 * 解析 Gemini 协议的三轴与思考签名剥离轴：
 * - 仅透传端点显式声明为 true 的开关；
 * - 缺省返回空对象，保持历史回放与请求语义（零漂移）。
 */
function resolveGoogleWireCompatAxes(compat?: WireCompatAxes): WireCompatAxes {
  if (!compat) {
    return {};
  }
  const axes: WireCompatAxes = {};
  if (compat.base64SkipThoughtSignature === true) {
    axes.base64SkipThoughtSignature = true;
  }
  if (compat.googleOmitSampling === true) {
    axes.googleOmitSampling = true;
  }
  if (compat.googlePinMaxOutputTokens === true) {
    axes.googlePinMaxOutputTokens = true;
  }
  if (compat.googleNativeReplay === true) {
    axes.googleNativeReplay = true;
  }
  return axes;
}

/** 解析本地 serving-engine wire 规则：显式 endpointType 优先，其次 vendorId 本身与名称携带 */
function resolveEngineIdentity(
  vendor: string,
  explicit?: string,
): ServingEngineWireRule | undefined {
  const explicitKey = explicit?.trim().toLowerCase();
  if (explicitKey) {
    const directRule = resolveServingEngineWireRule(explicitKey);
    if (directRule) {
      return directRule;
    }
    const namedRule = resolveServingEngineWireRule(endpointTypeOfName(explicitKey));
    if (namedRule) {
      return namedRule;
    }
  }
  const vendorRule = resolveServingEngineWireRule(vendor);
  if (vendorRule) {
    return vendorRule;
  }
  return resolveServingEngineWireRule(endpointTypeOfName(vendor));
}

/** 把引擎 wire 规则写入兼容轴（仅写入规则显式声明的位） */
function applyServingEngineAxes(axes: WireCompatAxes, rule: ServingEngineWireRule): void {
  axes.thinkingFormat = rule.thinkingFormat;
  if (rule.reasoningDisableMode !== undefined) {
    axes.reasoningDisableMode = rule.reasoningDisableMode;
  }
  if (rule.reasoningEffortMap !== undefined) {
    axes.reasoningEffortMap = rule.reasoningEffortMap;
  }
  if (rule.supportsUsageInStreaming !== undefined) {
    axes.supportsUsageInStreaming = rule.supportsUsageInStreaming;
  }
  if (rule.supportsToolChoice !== undefined) {
    axes.supportsToolChoice = rule.supportsToolChoice;
  }
  if (rule.supportsForcedToolChoice !== undefined) {
    axes.supportsForcedToolChoice = rule.supportsForcedToolChoice;
  }
  if (rule.supportsReasoningParams !== undefined) {
    axes.supportsReasoningParams = rule.supportsReasoningParams;
  }
  // info 语法约束后端无法编译裸布尔子 schema，需专用清洗（沿用本地推理后端口径）
  if (rule.thinkingFormat === 'chat-template') {
    axes.toolSchemaFlavor = 'grammar';
  }
}

/**
 * 解析请求字段兼容轴（仅 openai-completions / google-gemini 协议声明家族轴；其余协议返回空对象）：
 * - deepseek/glm/kimi/minimax/qwen/mimo 家族：system 保持角色、输出上限走 max_tokens；
 * - cerebras：流式不回传 usage（stream_options 会整体 400）；
 * - openai 官方：支持 developer 角色；
 * - kimi/moonshot：输出上限按模型真实上限放开且必须始终携带；
 * - google-gemini：只解析端点显式声明的思考签名剥离轴与请求整形三轴。
 */
export function resolveWireCompatAxes(input: WireCompatAxesInput): WireCompatAxes {
  const protocol = normalize(input.apiProtocol);
  if (protocol === 'google-gemini') {
    return resolveGoogleWireCompatAxes(input.compat);
  }
  if (protocol !== 'openai-completions') {
    return {};
  }

  const vendor = normalize(input.vendorId);
  const modelName = pureModelName(input.modelId);
  const axes: WireCompatAxes = {};

  if (
    (DEVELOPER_ROLE_UNSUPPORTED_VENDORS as readonly string[]).includes(vendor) ||
    matchesFamilyPrefix(modelName, DEVELOPER_ROLE_UNSUPPORTED_PREFIXES)
  ) {
    axes.supportsDeveloperRole = false;
  } else if (vendor === 'openai') {
    axes.supportsDeveloperRole = true;
  }

  if (matchesFamilyPrefix(modelName, MAX_TOKENS_FIELD_FAMILIES)) {
    axes.maxTokensField = 'max_tokens';
  }

  if (vendor === 'cerebras') {
    axes.supportsUsageInStreaming = false;
  }

  if (
    matchesFamilyPrefix(modelName, CLAMP_TO_MODEL_MAX_FAMILIES) ||
    vendor === 'moonshot'
  ) {
    axes.clampOutputToModelMax = true;
  }

  if (
    matchesFamilyPrefix(modelName, ALWAYS_SEND_MAX_TOKENS_FAMILIES) ||
    vendor === 'moonshot'
  ) {
    axes.alwaysSendMaxTokens = true;
  }

  if (matchesFamilyPrefix(modelName, STRICT_UNSUPPORTED_FAMILIES)) {
    axes.supportsStrictMode = false;
    axes.toolStrictMode = 'none';
  }

  if (matchesFamilyPrefix(modelName, TOOL_CHOICE_UNSUPPORTED_FAMILIES)) {
    axes.supportsToolChoice = false;
    axes.supportsForcedToolChoice = false;
  } else if (matchesFamilyPrefix(modelName, FORCED_TOOL_CHOICE_UNSUPPORTED_FAMILIES)) {
    axes.supportsForcedToolChoice = false;
  }

  if (matchesFamilyPrefix(modelName, SINGLE_SYSTEM_MESSAGE_FAMILIES)) {
    axes.supportsMultipleSystemMessages = false;
  }

  if (matchesFamilyPrefix(modelName, NONE_EFFORT_DISABLE_FAMILIES)) {
    axes.reasoningDisableMode = 'none-effort';
  }

  // info 本地 serving-engine：引擎 wire 方言优先于模型家族推断
  const engineRule = resolveEngineIdentity(vendor, input.endpointType);
  if (engineRule) {
    applyServingEngineAxes(axes, engineRule);
  } else if ((OPENROUTER_THINKING_VENDORS as readonly string[]).includes(vendor)) {
    axes.thinkingFormat = 'openrouter';
    axes.reasoningDisableMode = 'openrouter-enabled-false';
  } else if (
    (QWEN_TEMPLATE_VENDORS as readonly string[]).includes(vendor) &&
    matchesFamilyPrefix(modelName, QWEN_THINKING_PREFIXES)
  ) {
    axes.thinkingFormat = 'qwen-chat-template';
    axes.reasoningDisableMode = 'qwen-template-false';
  } else if (
    (KIMI_THINKING_VENDORS as readonly string[]).includes(vendor) ||
    matchesFamilyPrefix(modelName, KIMI_THINKING_PREFIXES)
  ) {
    axes.thinkingFormat = 'kimi';
    axes.reasoningDisableMode = 'zai-thinking-disabled';
    // info kimi/moonshot 端点按更严格的 schema 子集校验，需要专用清洗
    axes.toolSchemaFlavor = 'moonshot-mfjs';
  } else if (
    (QWEN_THINKING_VENDORS as readonly string[]).includes(vendor) ||
    matchesFamilyPrefix(modelName, QWEN_THINKING_PREFIXES)
  ) {
    axes.thinkingFormat = 'qwen';
    axes.reasoningDisableMode = 'qwen-enable-thinking-false';
  } else if ((CHAT_TEMPLATE_VENDORS as readonly string[]).includes(vendor)) {
    axes.thinkingFormat = 'chat-template';
    axes.reasoningDisableMode = 'chat-template-thinking-false';
    // info 语法约束后端无法编译裸布尔子 schema，需要专用清洗
    axes.toolSchemaFlavor = 'grammar';
  }

  return axes;
}

/**
 * 将兼容轴注入能力位（copy-on-write）：命中矩阵时写入声明字段，未命中返回原对象。
 * 已有显式值不覆盖（调用方显式声明优先于家族推断）。
 */
export function applyWireCompatAxesToCapabilities(
  caps: ModelCapabilities,
  modelId: string,
  vendorId: string,
  apiProtocol: string | undefined,
  compat?: WireCompatAxes,
  endpointType?: string,
): ModelCapabilities {
  if (!apiProtocol) {
    return caps;
  }
  const axes = resolveWireCompatAxes({ modelId, vendorId, apiProtocol, compat, endpointType });
  const keys = Object.keys(axes) as Array<keyof WireCompatAxes>;
  if (keys.length === 0) {
    return caps;
  }
  const next: ModelCapabilities = { ...caps };
  const writable = next as unknown as Record<string, unknown>;
  for (const key of keys) {
    if (writable[key] === undefined) {
      writable[key] = axes[key];
    }
  }
  return next;
}

/**
 * 输出上限预算解析：
 * - alwaysSendMaxTokens 且调用方未指定时按模型上限补齐（端点缺峰会按 0 处理）；
 * - clampOutputToModelMax 时按模型真实上限收口，放开全局 64k；
 * - 其余保持历史 64k 钳制（含非法/非正数入参）。
 */
export function resolveOutputTokenBudget(
  requested: number | undefined,
  capabilities?: ModelCapabilities,
): number | undefined {
  const caps = asCompat(capabilities);
  const modelMax = caps?.maxOutputTokens;
  const hasModelMax = typeof modelMax === 'number' && Number.isFinite(modelMax) && modelMax > 0;
  const clampEnabled = caps?.clampOutputToModelMax === true && hasModelMax;
  // info alwaysSendMaxTokens 端点缺省也要带输出上限：已知模型真实上限时优先用它
  const preferModelMax = clampEnabled || (caps?.alwaysSendMaxTokens === true && hasModelMax);
  const fallbackCeiling = (): number =>
    preferModelMax ? Math.floor(modelMax as number) : OPENAI_PROVIDER_MAX_OUTPUT_TOKENS;

  if (requested === undefined) {
    return caps?.alwaysSendMaxTokens === true ? fallbackCeiling() : undefined;
  }
  if (!Number.isFinite(requested) || requested <= 0) {
    return fallbackCeiling();
  }
  const floorRequested = Math.floor(requested);
  return clampEnabled
    ? Math.min(floorRequested, Math.floor(modelMax as number))
    : Math.min(floorRequested, OPENAI_PROVIDER_MAX_OUTPUT_TOKENS);
}

/** 工具 schema 方言解析（未声明返回 undefined，保持历史 schema 形态） */
export function resolveToolSchemaFlavor(
  capabilities?: ModelCapabilities,
): ToolSchemaFlavor | undefined {
  return asCompat(capabilities)?.toolSchemaFlavor;
}

/**
 * 工具 strict 策略解析：undefined 表示不干预（未声明轴时请求体与历史逐位一致）。
 * - supportsStrictMode=false → none（剥离 strict）；
 * - toolStrictMode 显式声明优先；
 * - supportsStrictMode=true 且未声明策略 → all_strict。
 */
export function resolveToolStrictMode(
  capabilities?: ModelCapabilities,
): ToolStrictMode | undefined {
  const caps = asCompat(capabilities);
  if (caps?.supportsStrictMode === false) {
    return 'none';
  }
  if (caps?.toolStrictMode) {
    return caps.toolStrictMode;
  }
  return caps?.supportsStrictMode === true ? 'all_strict' : undefined;
}

/** 按策略改写工具定义数组的 strict 字段（保持不可变：返回新数组） */
export function applyToolStrictMode(
  tools: ReadonlyArray<Record<string, unknown>>,
  mode: ToolStrictMode | undefined,
): Array<Record<string, unknown>> {
  if (!mode) {
    return tools as Array<Record<string, unknown>>;
  }
  return tools.map((tool) => {
    const fnRaw = tool.function;
    if (!fnRaw || typeof fnRaw !== 'object') {
      return tool;
    }
    const fn = { ...(fnRaw as Record<string, unknown>) };
    if (mode === 'none') {
      delete fn.strict;
    } else if (mode === 'all_strict') {
      fn.strict = true;
    }
    // info mixed：保留工具原本声明的 strict，不做改写
    return { ...tool, function: fn };
  });
}

/** tool_choice 兼容决策：omit 整体移除｜set 写入给定值（undefined 由调用方补 auto） */
export type ToolChoiceDecision =
  | { kind: 'omit' }
  | { kind: 'set'; value: unknown };

/** 判定请求值是否为强制工具选择（非 auto/none 视为强制） */
function isForcedToolChoice(requested: unknown): boolean {
  if (requested === undefined || requested === null) {
    return false;
  }
  if (typeof requested === 'string') {
    return requested !== 'auto' && requested !== 'none';
  }
  return true;
}

/**
 * tool_choice 兼容决策：
 * - supportsToolChoice=false：整体移除（思考模式端点对任何取值都 400）；
 * - supportsForcedToolChoice=false 且请求为强制选择：降级 auto；
 * - 未声明：原样返回（缺省由调用方补 auto，历史行为不变）。
 */
export function resolveToolChoiceDecision(
  requested: unknown,
  capabilities?: ModelCapabilities,
): ToolChoiceDecision {
  const caps = asCompat(capabilities);
  if (caps?.supportsToolChoice === false) {
    return { kind: 'omit' };
  }
  if (isForcedToolChoice(requested) && caps?.supportsForcedToolChoice === false) {
    return { kind: 'set', value: 'auto' };
  }
  return { kind: 'set', value: requested };
}

/** 是否合并多条 system 消息（端点声明 false 时合并到首条 system） */
export function shouldMergeSystemMessages(capabilities?: ModelCapabilities): boolean {
  return asCompat(capabilities)?.supportsMultipleSystemMessages === false;
}

/**
 * 合并多条 system 消息，返回新数组（不可变）：
 * - 首条 system 保留位置，其余 system 文本以空行拼接进首条；
 * - 非 system 消息顺序不变。
 */
export function mergeSystemMessages(
  messages: ReadonlyArray<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const texts: string[] = [];
  const rest: Array<Record<string, unknown>> = [];
  let firstIndex = -1;
  messages.forEach((message, _index) => {
    if (message.role !== 'system') {
      rest.push(message);
      return;
    }
    if (firstIndex < 0) {
      firstIndex = rest.length;
    }
    const content = message.content;
    texts.push(
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content
              .map((part) =>
                part && typeof part === 'object' && 'text' in part
                  ? String((part as { text?: unknown }).text ?? '')
                  : '',
              )
              .join('')
          : '',
    );
  });

  if (firstIndex < 0) {
    return messages as Array<Record<string, unknown>>;
  }
  const merged: Array<Record<string, unknown>> = [...rest];
  merged.splice(firstIndex, 0, { role: 'system', content: texts.join('\n\n') });
  return merged;
}

/** 是否省略采样参数（端点显式声明 false 时移除 temperature/top_p） */
export function shouldOmitSamplingParams(capabilities?: ModelCapabilities): boolean {
  return asCompat(capabilities)?.supportsSamplingParams === false;
}

/** 是否省略 reasoning_effort（supportsReasoningParams=false 与 omitReasoningEffort 同义） */
export function shouldOmitReasoningEffort(capabilities?: ModelCapabilities): boolean {
  const caps = asCompat(capabilities);
  return caps?.supportsReasoningParams === false || caps?.omitReasoningEffort === true;
}

/**
 * 关闭思考模式对应的线上字段（未识别的模式不产生字段）：
 * - none-effort：写最低档 reasoning_effort（端点不接受显式关闭开关）；
 * - openrouter/cline：写 reasoning.enabled=false 开关位；
 * - zai：写 thinking.type=disabled；
 * - qwen/qwen-chat-template/chat-template：分别写顶层开关与两套模板 kwargs；
 * - venice：写 venice_parameters.disable_thinking；
 * - omit/lowest-effort/未声明：不产生字段（由调用方决定省略或由力度档承担）。
 */
export function resolveReasoningDisableFields(
  mode: ReasoningDisableMode | undefined,
): Record<string, unknown> {
  switch (mode) {
    case 'none-effort':
      return { reasoning_effort: 'none' };
    case 'openrouter-enabled-false':
    case 'cline-enabled-false':
      return { reasoning: { enabled: false } };
    case 'zai-thinking-disabled':
      return { thinking: { type: 'disabled' } };
    case 'qwen-enable-thinking-false':
      return { enable_thinking: false };
    case 'qwen-template-false':
      return { chat_template_kwargs: { enable_thinking: false } };
    case 'chat-template-thinking-false':
      return { chat_template_kwargs: { thinking: false } };
    case 'venice-disable-thinking':
      return { venice_parameters: { disable_thinking: true } };
    default:
      return {};
  }
}

/** 由方言推导缺省关闭模式（能力位未显式声明时兜底） */
function deriveDisableMode(
  format: ThinkingFormat,
): ReasoningDisableMode | undefined {
  switch (format) {
    case 'openrouter':
      return 'openrouter-enabled-false';
    case 'kimi':
    case 'zai':
      return 'zai-thinking-disabled';
    case 'qwen':
      return 'qwen-enable-thinking-false';
    case 'qwen-chat-template':
      return 'qwen-template-false';
    case 'chat-template':
      return 'chat-template-thinking-false';
    default:
      return undefined;
  }
}

/** 判定力度入参是否为开启思考（空串/空白视为关闭） */
function isEnabledEffort(effort: string | undefined): effort is string {
  return typeof effort === 'string' && effort.trim().length > 0;
}

/** 按引擎 effort 映射纠偏力度档（无映射或未命中返回原力度，空力度保持空串） */
function applyEffortMap(
  map: Readonly<Record<string, string>> | undefined,
  effort: string | undefined,
): string {
  if (!isEnabledEffort(effort)) {
    return '';
  }
  const trimmed = effort.trim();
  if (!map) {
    return trimmed;
  }
  return map[trimmed.toLowerCase()] ?? trimmed;
}

/** 方言 thinking 请求体补丁 */
export interface ThinkingRequestPatch {
  /** 是否删除顶层 reasoning_effort（方言把力度并入自己的载荷） */
  removeReasoningEffort: boolean;
  /** 需要合并进请求体的字段 */
  fields: Record<string, unknown>;
}

/**
 * 解析方言 thinking 请求体补丁：
 * - zai/未声明方言：返回 undefined（zai 由 provider 专属包装链处理，避免重复写入）；
 * - openai 方言：仅当引擎声明了 effort 映射或关闭模式时接管顶层 reasoning_effort；
 * - 有力度：按方言写开启载荷（openrouter.reasoning.effort｜kimi.thinking｜qwen 顶层开关｜模板 kwargs），
 *   力度先按引擎映射纠偏；
 * - 无力度：按能力位声明的关闭模式（缺省由方言推导）写关闭载荷。
 */
export function resolveThinkingRequestPatch(input: {
  capabilities?: ModelCapabilities;
  reasoningEffort?: string;
}): ThinkingRequestPatch | undefined {
  const caps = asCompat(input.capabilities);
  const format = caps?.thinkingFormat;
  if (!format || format === 'zai') {
    return undefined;
  }
  // info 非推理模型不写思考开关：严格端点会把未知字段整体 400
  if (caps?.supportsReasoning === false) {
    return undefined;
  }
  // info 学习到的关思考模式优先于家族推断（缺省时回退既有声明，行为不变）
  const learnedDisableMode = resolveLearnedThinkingDisableMode(caps?.thinkingCapability);
  const effort = applyEffortMap(caps?.reasoningEffortMap, input.reasoningEffort);
  // info openai 方言：仅本地引擎（声明了映射/关闭模式/学习结果）接管顶层 reasoning_effort
  if (format === 'openai') {
    if (
      caps?.reasoningEffortMap === undefined &&
      caps?.reasoningDisableMode === undefined &&
      learnedDisableMode === undefined
    ) {
      return undefined;
    }
    if (effort.length === 0) {
      const disableMode = learnedDisableMode ?? caps?.reasoningDisableMode;
      return {
        removeReasoningEffort: false,
        fields: disableMode
          ? resolveReasoningDisableFields(disableMode)
          : { reasoning_effort: 'none' },
      };
    }
    return { removeReasoningEffort: false, fields: { reasoning_effort: effort } };
  }
  if (effort.length === 0) {
    const mode =
      learnedDisableMode ?? caps?.reasoningDisableMode ?? deriveDisableMode(format);
    return {
      removeReasoningEffort: true,
      fields: resolveReasoningDisableFields(mode),
    };
  }
  switch (format) {
    case 'openrouter':
      return { removeReasoningEffort: true, fields: { reasoning: { effort } } };
    case 'kimi':
      return {
        removeReasoningEffort: true,
        fields: { thinking: { type: 'enabled', effort } },
      };
    case 'qwen':
      return { removeReasoningEffort: true, fields: { enable_thinking: true } };
    case 'qwen-chat-template':
      return {
        removeReasoningEffort: true,
        fields: {
          chat_template_kwargs: { enable_thinking: true, reasoning_effort: effort },
        },
      };
    case 'chat-template':
      return {
        removeReasoningEffort: true,
        fields: {
          chat_template_kwargs: { thinking: true, reasoning_effort: effort },
        },
      };
    default:
      return undefined;
  }
}
