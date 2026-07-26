// info 推理序列化器 — 将 reasoning_effort 解析为 provider 特定参数 emission
// info 设计：
// info   - 复用 core/reasoning.ts 的 getReasoningParams 分发逻辑
// info   - 在其之上构建 closed-list invocation 模型（emission 列表）
// info   - encodeReasoningInvocation 将 emission 路径化为可发送的 providerOptions 对象
// info   - 模型/provider 识别下沉到 modelPredicates，本模块只消费解析结果

import type { ModelLike, ProviderLike } from './modelPredicates';
import { getReasoningParams } from './reasoning';

// info 规范化推理选择（与 ReasoningEffortOption 对齐）
export type CanonicalReasoningSelection =
  | 'default'
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'auto';

// info 解析后的 invocation kind
export type ResolvedReasoningKind = 'omit' | 'off' | 'auto' | 'effort' | 'budget';

// info 单条 emission（target 为点分路径，如 "thinking.budget_tokens"）
export interface ResolvedReasoningEmission {
  // info 目标字段路径（点分）
  target: string;
  // info 字段值
  value: string | number | boolean;
}

// info 解析结果
export interface ResolvedReasoningInvocation {
  // info 解析后的 kind
  kind: ResolvedReasoningKind;
  // info 规范化选择
  selection: CanonicalReasoningSelection;
  // info 解析后的 effort 值（如果有）
  effort?: string;
  // info 解析后的 budget token 数（如果有）
  budgetTokens?: number;
  // info emission 列表（封闭集合，按顺序应用）
  emissions: ResolvedReasoningEmission[];
}

// info 解析输入
export interface ResolveReasoningInvocationInput {
  // info 用户选择
  selection?: CanonicalReasoningSelection;
  // info 模型
  model: ModelLike;
  // info Provider
  provider: ProviderLike;
  // info 最大 token 数（用于 budget 计算）
  maxTokens?: number;
  // info 兼容字段：reasoningEffort（与 selection 等价）
  reasoningEffort?: string;
}

// info OMIT 哨兵（无推理参数）
const OMIT: ResolvedReasoningInvocation = {
  kind: 'omit',
  selection: 'default',
  emissions: [],
};

// info 主入口 — 复用 getReasoningParams 并将其转换为 emission 列表
export function resolveReasoningInvocation(
  input: ResolveReasoningInvocationInput,
): ResolvedReasoningInvocation {
  // info 优先取 selection，回退到 reasoningEffort
  const effort = input.selection ?? (input.reasoningEffort as CanonicalReasoningSelection | undefined);
  // info selection=default 时 effort 传 undefined，让 getReasoningParams 走 disabled 分支
  const params = getReasoningParams({
    model: input.model,
    provider: input.provider,
    reasoningEffort: effort === 'default' ? undefined : effort,
    maxTokens: input.maxTokens,
  });

  // info 无参数 → omit
  if (!params) return OMIT;

  // info 构建 emission 列表
  const emissions: ResolvedReasoningEmission[] = [];
  let budgetTokens: number | undefined;
  let resolvedEffort: string | undefined;

  // info OpenAI/Grok/DeepSeek reasoning_effort
  if (params.reasoningEffort !== undefined) {
    emissions.push({ target: 'reasoning_effort', value: params.reasoningEffort });
    resolvedEffort = params.reasoningEffort;
  }
  if (params.reasoningEffortXai !== undefined) {
    emissions.push({ target: 'reasoning_effort', value: params.reasoningEffortXai });
    resolvedEffort = params.reasoningEffortXai;
  }
  if (params.reasoningEffortDeepSeek !== undefined) {
    emissions.push({ target: 'reasoning_effort', value: params.reasoningEffortDeepSeek });
    resolvedEffort = params.reasoningEffortDeepSeek;
  }

  // info Anthropic thinking
  if (params.thinking) {
    emissions.push({ target: 'thinking.type', value: params.thinking.type });
    if (params.thinking.budget_tokens !== undefined) {
      emissions.push({
        target: 'thinking.budget_tokens',
        value: params.thinking.budget_tokens,
      });
      budgetTokens = params.thinking.budget_tokens;
    }
  }

  // info Gemini thinkingConfig
  if (params.thinkingConfig) {
    if (params.thinkingConfig.thinkingBudget !== undefined) {
      emissions.push({
        target: 'thinkingConfig.thinkingBudget',
        value: params.thinkingConfig.thinkingBudget,
      });
      budgetTokens = params.thinkingConfig.thinkingBudget;
    }
  }

  // info Ollama think
  if (params.think !== undefined) {
    emissions.push({ target: 'think', value: params.think });
  }

  // info 无 emission → omit
  if (emissions.length === 0) return OMIT;

  // info 推导 kind
  let kind: ResolvedReasoningKind;
  if (budgetTokens !== undefined) {
    kind = 'budget';
  } else {
    const sel = effort ?? 'default';
    if (sel === 'none') {
      kind = 'off';
    } else if (sel === 'auto') {
      kind = 'auto';
    } else {
      kind = 'effort';
    }
  }

  return {
    kind,
    selection: effort ?? 'default',
    effort: resolvedEffort,
    budgetTokens,
    emissions,
  };
}

// info 将 emission 列表编码为 providerOptions 对象
// info 支持 "a.b.c" 点分路径 → 嵌套对象
export function encodeReasoningInvocation(
  invocation: ResolvedReasoningInvocation,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const emission of invocation.emissions) {
    // info 拆分路径
    const path = emission.target.split('.');
    let cursor = result;
    // info 遍历除最后一段外的所有段
    for (let index = 0; index < path.length - 1; index += 1) {
      const key = path[index];
      // info 中间节点不存在则创建空对象
      cursor[key] ??= {};
      cursor = cursor[key] as Record<string, unknown>;
    }
    // info 设置叶子节点的值
    cursor[path[path.length - 1]] = emission.value;
  }

  return result;
}
