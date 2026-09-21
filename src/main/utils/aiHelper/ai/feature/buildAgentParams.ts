// info Build Agent Params
// info  src/main/utils/aiHelper/ai/feature/buildAgentParams.ts
// info Agent 参数构建管道的纯函数集合
// info 包含停止条件组合、工具调用限制、知识库 ID 解析等可独立测试的辅助函数

import { stepCountIs, type StopCondition, type ToolSet } from 'ai';

// info SDK 默认步数上限（与 AI SDK ToolLoopAgent 默认值一致）
const SDK_DEFAULT_STEP_COUNT = 20;

// info 工具调用数量边界
export const MIN_TOOL_CALLS = 1;

export const MAX_TOOL_CALLS = 100;

// info 调用覆盖参数类型
export interface CallOverrides {
  // info 温度
  temperature?: number;
  // info 最大输出 Token 数
  maxOutputTokens?: number;
  // info top-P
  topP?: number;
  // info top-K
  topK?: number;
  // info 停止序列
  stopSequences?: string[];
  // info 工具选择策略
  toolChoice?: unknown;
  // info 供应商选项
  providerOptions?: Record<string, Record<string, unknown>>;
  // info 客户端工具
  tools?: Record<string, unknown>;
}

// info 助手的最小契约
interface AssistantLike {
  // info 知识库 ID 列表
  knowledgeBaseIds?: string[];
  // info 助手设置
  settings?: Record<string, unknown>;
}

// info 模型的最小契约
interface ModelLike {
  // info 模型 ID
  id?: string;
  // info 模型名称
  name?: string;
  // info 最大输出 Token 数
  maxOutputTokens?: number;
}

// info 默认助手设置
const DEFAULT_ASSISTANT_SETTINGS = {
  enableMaxTokens: false,
  maxTokens: 0,
  enableMaxToolCalls: true,
  maxToolCalls: SDK_DEFAULT_STEP_COUNT,
};

// info OR 合并助手步数上限与 Feature 贡献的停止条件
// info 当 Feature 贡献条件但无助手基线时，回退到 SDK 默认步数上限
export function composeStopWhen(
  baseStopWhen: StopCondition<ToolSet> | undefined,
  featureStopConditions: StopCondition<ToolSet>[],
): StopCondition<ToolSet> | StopCondition<ToolSet>[] | undefined {
  if (featureStopConditions.length === 0) return baseStopWhen;

  const base = baseStopWhen ?? stepCountIs(SDK_DEFAULT_STEP_COUNT);

  return [base, ...featureStopConditions];
}

// info 解析工具调用上限
// info 无助手时回退到 SDK 默认值；助手禁用上限时使用默认值
export function resolveToolCallLimit(
  assistant: AssistantLike | undefined,
): number {
  if (!assistant) return SDK_DEFAULT_STEP_COUNT;

  const settings = assistant.settings ?? {};
  const enableMaxToolCalls =
    (settings.enableMaxToolCalls as boolean | undefined) ??
    DEFAULT_ASSISTANT_SETTINGS.enableMaxToolCalls;
  if (!enableMaxToolCalls) {
    return DEFAULT_ASSISTANT_SETTINGS.maxToolCalls;
  }

  const raw = settings.maxToolCalls as number | undefined;
  const valid =
    raw !== undefined && raw >= MIN_TOOL_CALLS && raw <= MAX_TOOL_CALLS;

  return valid ? raw : DEFAULT_ASSISTANT_SETTINGS.maxToolCalls;
}

// info 解析有效的知识库 ID 列表
// info 助手静态绑定优先，无绑定时信任请求选择的列表
export function resolveKnowledgeBaseIds(
  assistant: AssistantLike | undefined,
  requestIds: string[] | undefined,
): string[] {
  const assistantIds = assistant?.knowledgeBaseIds ?? [];
  if (assistantIds.length > 0) return assistantIds;

  return Array.from(new Set(requestIds ?? []));
}

// info 解析推理最大 Token 数
// info 优先级：请求覆盖 > 助手设置 > 模型默认
export function resolveReasoningMaxTokens(
  requestMaxOutputTokens: number | undefined,
  assistant: AssistantLike | undefined,
  model: ModelLike,
): number | undefined {
  if (requestMaxOutputTokens !== undefined) return requestMaxOutputTokens;

  const settings = assistant?.settings ?? {};
  const enableMaxTokens =
    (settings.enableMaxTokens as boolean | undefined) ??
    DEFAULT_ASSISTANT_SETTINGS.enableMaxTokens;
  if (enableMaxTokens) {
    return (
      (settings.maxTokens as number | undefined) ??
      DEFAULT_ASSISTANT_SETTINGS.maxTokens
    );
  }

  return model.maxOutputTokens;
}

// info 合并请求级调用覆盖（最高优先级）
// info 采样参数直接合并；providerOptions 按供应商分组合并
export function applyCallOverrides(
  base: {
    standardParams: Partial<Record<string, unknown>>;
    providerOptions: Record<string, Record<string, unknown>>;
  },
  callOverrides: CallOverrides | undefined,
): {
  standardParams: Partial<Record<string, unknown>>;
  providerOptions: Record<string, Record<string, unknown>>;
} {
  if (!callOverrides) return base;

  // info 采样参数合并
  const sampling: Partial<Record<string, unknown>> = {};
  if (callOverrides.temperature !== undefined)
    sampling.temperature = callOverrides.temperature;
  if (callOverrides.maxOutputTokens !== undefined)
    sampling.maxOutputTokens = callOverrides.maxOutputTokens;
  if (callOverrides.topP !== undefined) sampling.topP = callOverrides.topP;
  if (callOverrides.topK !== undefined) sampling.topK = callOverrides.topK;
  if (callOverrides.stopSequences !== undefined)
    sampling.stopSequences = callOverrides.stopSequences;
  const standardParams = { ...base.standardParams, ...sampling };

  // info providerOptions 按供应商分组合并
  let providerOptions = base.providerOptions;
  if (callOverrides.providerOptions) {
    const merged: Record<string, Record<string, unknown>> = {
      ...providerOptions,
    };
    for (const [pid, opts] of Object.entries(callOverrides.providerOptions)) {
      merged[pid] = { ...merged[pid], ...opts };
    }
    providerOptions = merged;
  }

  return { standardParams, providerOptions };
}
