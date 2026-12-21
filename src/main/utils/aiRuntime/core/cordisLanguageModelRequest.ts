/**
 * cordisLanguageModelRequest — 桥请求面映射纯函数。
 *
 * ai-sdk 调用参数（tools/toolChoice/providerOptions/采样与会话路由）→
 * 官方 GenerateOptions 消费面字段；思考档位折算、档位提前校验（官方
 * resolveCallWithInfo 等价口径）与官方 TokenUsage → ai-sdk 用量折算在此收口。
 */
import type { LanguageModelV3CallOptions, LanguageModelV3Usage } from '@ai-sdk/provider';

import { AiRuntimeError } from './types';
import type {
  CordisLlmResolvedModelInfo,
  CordisLlmStreamSource,
  CordisLlmToolSchema,
  CordisLlmUsage,
} from './cordisLlmBridgeTypes';

/** budget→effort 反查锚（与宿主产出比例 EFFORT_RATIO 同口径刻度） */
const BUDGET_EFFORT_RATIO: Record<string, number> = {
  minimal: 0.05,
  low: 0.05,
  medium: 0.5,
  high: 0.8,
  xhigh: 0.9,
};

/** 反查档位顺序（低→高；首个不超过锚值的档位即折算结果） */
const BUDGET_EFFORT_ORDER: readonly string[] = ['minimal', 'low', 'medium', 'high', 'xhigh'];

/** 判定值是否为普通记录 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 把 ai-sdk 工具声明映射为官方 ToolSchema 清单
 *
 * function 工具：inputSchema→parameters、description 缺省空串、
 * providerOptions.anthropic.deferLoading 还原延迟加载声明；
 * provider 工具无官方契约对应，跳过。空清单返回 undefined（不下发 tools）。
 *
 * @param tools ai-sdk 工具声明清单
 * @returns 官方工具声明清单；无可用工具时 undefined
 */
export function convertTools(
  tools: LanguageModelV3CallOptions['tools'],
): CordisLlmToolSchema[] | undefined {
  if (!tools || tools.length === 0) {
    return undefined;
  }
  const schemas: CordisLlmToolSchema[] = [];
  for (const tool of tools) {
    if (tool.type !== 'function') {
      continue;
    }
    const providerOptions = isRecord(tool.providerOptions) ? tool.providerOptions : undefined;
    const anthropicOptions = isRecord(providerOptions?.anthropic)
      ? providerOptions.anthropic
      : undefined;
    schemas.push({
      name: tool.name,
      description: tool.description ?? '',
      parameters: isRecord(tool.inputSchema) ? tool.inputSchema : {},
      ...(anthropicOptions?.deferLoading === true ? { deferLoading: true } : {}),
    });
  }
  return schemas.length > 0 ? schemas : undefined;
}

/**
 * 从 providerOptions 解析请求级思考档位
 *
 * 优先级：openai.reasoningEffort → google.thinkingConfig.thinkingLevel →
 * budget 数值按产出比例反查档位（anthropic.budgetTokens / google.thinkingBudget）→
 * 旧顶层 thinkingEffort 兜底。
 *
 * @param providerOptions ai-sdk 请求级 providerOptions
 * @returns 档位字符串；未表达时 undefined
 */
export function resolveRequestedEffort(
  providerOptions: Record<string, unknown> | undefined,
): string | undefined {
  if (!providerOptions) {
    return undefined;
  }
  const openai = isRecord(providerOptions.openai) ? providerOptions.openai : undefined;
  if (typeof openai?.reasoningEffort === 'string' && openai.reasoningEffort.length > 0) {
    return openai.reasoningEffort;
  }
  const google = isRecord(providerOptions.google) ? providerOptions.google : undefined;
  const thinkingConfig = isRecord(google?.thinkingConfig) ? google.thinkingConfig : undefined;
  if (typeof thinkingConfig?.thinkingLevel === 'string' && thinkingConfig.thinkingLevel.length > 0) {
    return thinkingConfig.thinkingLevel;
  }
  const anthropic = isRecord(providerOptions.anthropic) ? providerOptions.anthropic : undefined;
  // info budget 数值嵌套在 anthropic.thinking.budgetTokens / google.thinkingConfig.thinkingBudget
  const budget =
    pickThinkingBudget(isRecord(anthropic?.thinking) ? anthropic.thinking : undefined, 'budgetTokens') ??
    pickThinkingBudget(thinkingConfig, 'thinkingBudget');
  if (budget !== undefined) {
    return effortFromBudget(budget);
  }
  if (typeof providerOptions.thinkingEffort === 'string' && providerOptions.thinkingEffort) {
    return providerOptions.thinkingEffort;
  }
  return undefined;
}

/**
 * 把宿主 IDE 思考档位映射为官方 GenerateOptions 档位 id
 *
 * IDE 档位词表与官方 efforts 的交集直接同名映射；auto 表示不显式指定
 * （由插件适配器缺省策略决定）；off 显式表达关闭意图（是否可关闭由适配器能力决定）。
 *
 * @param level 宿主 thinkingLevel 原始值（providerOptions.cordis.thinkingLevel）
 * @returns 官方档位 id；auto/非法值返回 undefined
 */
export function resolveCordisThinkingLevel(level: unknown): string | undefined {
  if (typeof level !== 'string') {
    return undefined;
  }
  switch (level) {
    case 'off':
    case 'minimal':
    case 'low':
    case 'medium':
    case 'high':
    case 'xhigh':
    case 'max':
      return level;
    default:
      return undefined;
  }
}

/** 从 anthropic/google thinking 配置中读取 budget 数值 */
function pickThinkingBudget(
  container: unknown,
  key: 'budgetTokens' | 'thinkingBudget',
): number | undefined {
  const record = isRecord(container) ? container : undefined;
  const value = record?.[key];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * budget 数值 → 档位折算（锚点：宿主兜底预算区间 [1024, 16384]）
 *
 * 与宿主产出 getThinkingBudget 同刻度反查：ratio = (budget − 1024) / 15360，
 * 取首个不超过锚值的档位；超过 xhigh 锚（0.9）视为 max 档。
 *
 * @param budget thinking budget token 数
 * @returns 折算档位
 */
function effortFromBudget(budget: number): string {
  const anchor = (budget - 1024) / (16384 - 1024);
  for (const effort of BUDGET_EFFORT_ORDER) {
    if (anchor <= BUDGET_EFFORT_RATIO[effort] + 1e-9) {
      return effort;
    }
  }
  return 'max';
}

/**
 * 思考档位提前校验（官方 resolveCallWithInfo 等价口径）
 *
 * 模型无 reasoning 能力时拒绝显式档位；有 reasoning 时档位必须属于
 * efforts 词表。解析面自身抛错（NO_ADAPTER 等）原样上抛。
 *
 * @param effort 请求档位
 * @param resolveModelInfo 精确模型解析面
 * @param provider provider 路由 id
 * @param model 模型 id
 * @param signal 取消信号
 */
export async function validateEffortAgainstModel(
  effort: string,
  resolveModelInfo: NonNullable<CordisLlmStreamSource['resolveModelInfo']>,
  provider: string,
  model: string,
  signal: AbortSignal | undefined,
): Promise<void> {
  const info: CordisLlmResolvedModelInfo = await resolveModelInfo(provider, model, signal);
  const reasoning = info.reasoning;
  if (reasoning === undefined || !reasoning.efforts.some((candidate) => candidate.id === effort)) {
    throw new AiRuntimeError(
      'UNSUPPORTED_REASONING_EFFORT',
      `provider "${provider}" model "${model}" does not support reasoning effort "${effort}"`,
      undefined,
      false,
    );
  }
}

/** 推理档位从低到高排序（用于按模型能力就近折算） */
const EFFORT_LADDER: readonly string[] = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/**
 * 按插件模型实际声明的推理能力折算请求档位
 *
 * 官方 LLM 运行时会拒绝模型未声明的显式档位（UNSUPPORTED_REASONING_EFFORT），
 * 而插件模型目录可能不声明推理能力（纯文本/回退目录）或只声明部分档位。
 * 本函数读取官方精确模型解析结果后：
 * - 请求档位在模型 efforts 内 → 原样下发；
 * - 模型 no_reasoning / efforts 为空 → 不下发（交给适配器缺省，不阻断请求）；
 * - 请求 off 但模型不支持关闭 → 不下发（保持适配器默认，不阻断请求）；
 * - 请求档位不受支持 → 折算到最接近的已声明档位；模型无可用非 off 档位时不下发。
 * 精确解析缺失或失败时同样不下发显式档位，让流层返回真实错误而非提前判死。
 *
 * @param effort 请求档位（已由宿主或 providerOptions 解析）
 * @param resolveModelInfo 官方精确模型解析面
 * @param provider provider 路由 id
 * @param model 模型 id
 * @param signal 取消信号
 * @returns 最终下发给官方 ctx.llm.stream 的档位；undefined 表示不下发
 */
export async function resolveSupportedEffort(
  effort: string | undefined,
  resolveModelInfo: NonNullable<CordisLlmStreamSource['resolveModelInfo']> | undefined,
  provider: string,
  model: string,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  if (effort === undefined) {
    return undefined;
  }
  // info 源未提供精确解析（测试替身/旧适配器）：保持原样透传，不额外阻断
  if (!resolveModelInfo) {
    return effort;
  }
  let info: CordisLlmResolvedModelInfo;
  try {
    info = await resolveModelInfo(provider, model, signal);
  } catch {
    // info 解析失败交给后续 stream 返回真实错误，避免在此处误判为参数拒绝
    return undefined;
  }
  const supported = (info.reasoning?.efforts ?? [])
    .map((item) => item.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  if (supported.includes(effort)) {
    return effort;
  }
  // info 模型未声明推理能力 / 仅声明 off：不下发档位，使用适配器缺省策略
  const active = supported.filter((id) => id !== 'off');
  if (active.length === 0) {
    return undefined;
  }
  // info 用户要求关闭但模型不支持关闭：不下发（由适配器默认档位兜底）
  if (effort === 'off') {
    return undefined;
  }
  const targetRank = EFFORT_LADDER.indexOf(effort);
  if (targetRank < 0) {
    // info 未知档位（非官方词表）不猜测映射，交给适配器缺省策略
    return undefined;
  }
  let best = active[0]!;
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const candidate of active) {
    const rank = EFFORT_LADDER.indexOf(candidate);
    if (rank < 0) {
      continue;
    }
    const distance = Math.abs(rank - targetRank);
    // info 同距离优先较低档位（避免无意抬高成本）；先到先得保持声明顺序
    if (distance < bestDistance || (distance === bestDistance && rank < bestRank)) {
      best = candidate;
      bestDistance = distance;
      bestRank = rank;
    }
  }
  return best;
}

/**
 * 判定工具选择是否为 none（兼容归一对象与旧字符串形态）
 *
 * @param choice ai-sdk 工具选择
 * @returns true 表示整面撤下工具
 */
export function isToolChoiceNone(choice: unknown): boolean {
  if (typeof choice === 'string') {
    return choice === 'none';
  }
  return isRecord(choice) && choice.type === 'none';
}

/**
 * 官方 TokenUsage → ai-sdk 用量（字段缺失按 0 计）
 *
 * 口径：官方 inputTokens 为未缓存输入（disjoint），ai-sdk inputTokens.total =
 * input + cacheRead + cacheWrite；reasoning 是 output 子集，text 为余量。
 *
 * @param usage 官方用量
 * @returns ai-sdk 用量
 */
export function mapUsage(usage: CordisLlmUsage | undefined): LanguageModelV3Usage {
  const nonNegative = (value: number | undefined): number =>
    typeof value === 'number' && value >= 0 ? value : 0;
  const input = nonNegative(usage?.inputTokens);
  const output = nonNegative(usage?.outputTokens);
  const cacheRead = nonNegative(usage?.cacheReadTokens);
  const cacheWrite = nonNegative(usage?.cacheWriteTokens);
  const reasoning = Math.min(output, nonNegative(usage?.reasoningTokens));
  return {
    inputTokens: {
      total: input + cacheRead + cacheWrite,
      noCache: input,
      cacheRead,
      cacheWrite,
    },
    outputTokens: { total: output, text: Math.max(0, output - reasoning), reasoning },
  };
}
