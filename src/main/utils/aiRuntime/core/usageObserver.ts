// info usageObserver — per-step Token 用量累加器
// info  attachUsageObserver：
// info result.totalUsage 在部分 Provider 不可靠（finish chunk 缺失），改为按 step.usage 累加
// info 字段映射：inputTokens→promptTokens, outputTokens→completionTokens, reasoningTokens→thoughtsTokens

import type { LanguageModelUsage } from 'ai';

// info 累加结果（推送给 onTokenUsage 回调）
export interface AccumulatedUsage {
  // info 输入 token 数（prompt）
  inputTokens: number;
  // info 输出 token 数（completion）
  outputTokens: number;
  // info 总 token 数
  totalTokens: number;
  // info 缓存读取 token 数（部分 Provider 提供）
  cachedTokens: number;
  // info 缓存写入 token 数（Anthropic cache_creation_input_tokens 等，部分 Provider 提供）
  cachedWriteTokens: number;
  // info 推理 token 数（reasoning 模型提供）
  reasoningTokens: number;
  // info AI credits 纳额度（provider 上报时存在；缺省表示未知，显式 0 有效）
  aiuNano?: number;
}

// info 零值常量
const ZERO_USAGE: AccumulatedUsage = {
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  cachedTokens: 0,
  cachedWriteTokens: 0,
  reasoningTokens: 0,
};

// info 合并可选 AI credits：两侧都未知才保持未知（NULL≠0）
function mergeAiuNano(a?: number, b?: number): number | undefined {
  if (a === undefined && b === undefined) {
    return undefined;
  }
  return (a ?? 0) + (b ?? 0);
}

// info 累加两个 usage — 字段缺失视为 0
export function mergeUsage(
  a: AccumulatedUsage,
  b: AccumulatedUsage,
): AccumulatedUsage {
  const aiuNano = mergeAiuNano(a.aiuNano, b.aiuNano);
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    cachedTokens: a.cachedTokens + b.cachedTokens,
    cachedWriteTokens: a.cachedWriteTokens + b.cachedWriteTokens,
    reasoningTokens: a.reasoningTokens + b.reasoningTokens,
    ...(aiuNano !== undefined ? { aiuNano } : {}),
  };
}

// info 读取 provider 上报的 AI credits（兼容 aiuNano/aiu_nano/aiu 三种字段名）
function readAiuNano(usage: Record<string, unknown>): number | undefined {
  for (const candidate of [usage.aiuNano, usage.aiu_nano, usage.aiu]) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) {
      return candidate;
    }
  }
  return undefined;
}

// info 从 AI SDK StepResult.usage 提取并归一化
// info 兼容 inputTokens/promptTokens、outputTokens/completionTokens 双字段命名
// info 兼容 inputTokenDetails.cacheReadTokens（cache 命中）、outputTokenDetails.reasoningTokens
export function extractStepUsage(step: {
  usage?: LanguageModelUsage & Record<string, unknown>;
}): AccumulatedUsage | null {
  const usage = step?.usage;
  if (!usage) return null;

  // info 兼容字段命名差异（AI SDK v4/v5 vs Provider 自定义）
  const inputTokens = Number(usage.inputTokens ?? usage.promptTokens ?? 0) || 0;
  const outputTokens =
    Number(usage.outputTokens ?? usage.completionTokens ?? 0) || 0;
  // info totalTokens 缺失时按 input+output 推算
  const totalTokens =
    Number(usage.totalTokens ?? inputTokens + outputTokens) || 0;

  // info 缓存 token（Anthropic/OpenAI cache_read_input_tokens / cacheReadTokens）
  const inputDetails = usage.inputTokenDetails ?? usage.promptTokensDetails;
  const cachedTokens =
    Number(
      inputDetails?.cacheReadTokens ??
        usage.cacheReadInputTokens ??
        usage.cachedTokens ??
        0,
    ) || 0;

  // info 缓存写入 token（Anthropic cache_creation_input_tokens → inputTokenDetails.cacheWriteTokens）
  const cachedWriteTokens =
    Number(
      inputDetails?.cacheWriteTokens ?? usage.cacheWriteInputTokens ?? 0,
    ) || 0;

  // info 推理 token（OpenAI o-series reasoning_tokens）
  const outputDetails =
    usage.outputTokenDetails ?? usage.completionTokensDetails;
  const reasoningTokens =
    Number(outputDetails?.reasoningTokens ?? usage.reasoningTokens ?? 0) || 0;
  // info AI credits 仅在 provider 明确上报时产生键，缺失保持未知
  const aiuNano = readAiuNano(usage as Record<string, unknown>);

  return {
    inputTokens,
    outputTokens,
    totalTokens,
    cachedTokens,
    cachedWriteTokens,
    reasoningTokens,
    ...(aiuNano !== undefined ? { aiuNano } : {}),
  };
}

// info 创建一个累加器实例 — 每次 onStart 重置
// info 用法：acc.reset() 在 onStart 时调用；acc.accumulate(step) 在 onStepFinish 时调用并返回新值
export class UsageAccumulator {
  private current: AccumulatedUsage = { ...ZERO_USAGE };

  // info 被丢弃尝试的累计用量（安全重试实际产生、已计费的 token）
  private discarded: AccumulatedUsage = { ...ZERO_USAGE };

  // info 重置累加器（含丢弃尝试累计）
  reset(): void {
    this.current = { ...ZERO_USAGE };
    this.discarded = { ...ZERO_USAGE };
  }

  // info 累加一步的 usage — 返回累加后的快照（可推送给回调）
  // info 若 step 无 usage 数据则返回当前快照不变
  accumulate(step: { usage?: unknown }): AccumulatedUsage | null {
    const extracted = extractStepUsage(step as { usage?: LanguageModelUsage });
    if (!extracted) return null;
    this.current = mergeUsage(this.current, extracted);
    return { ...this.current };
  }

  // info 获取当前累加快照（不修改状态）
  snapshot(): AccumulatedUsage {
    return { ...this.current };
  }

  // info 回滚到指定快照（重试失败尝试后丢弃其残留 usage，避免双重累计）
  restoreTo(snapshot: AccumulatedUsage): void {
    this.current = { ...snapshot };
  }

  // info 累加一次被丢弃尝试的实际用量（计费/观测，不回填当前快照）
  accumulateDiscarded(usage: AccumulatedUsage): AccumulatedUsage {
    this.discarded = mergeUsage(this.discarded, usage);
    return { ...this.discarded };
  }
}
