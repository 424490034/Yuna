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
