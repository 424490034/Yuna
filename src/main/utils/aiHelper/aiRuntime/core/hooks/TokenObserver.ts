// info TokenObserver — Token 累积统计 + onUsageChange 回调推送
// info 作为 AgentLoopHooks 的实现，通过 onStepFinish 自动收集每次 step 的 Token 用量
// info 支持 reset() 清零（新会话开始时调用）

import type { AgentLoopHooks, TokenUsage, ErrorContext } from '../../../ai/feature/types';

// info 默认全零 TokenUsage
const ZERO_USAGE: TokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  reasoningTokens: 0,
  totalTokens: 0
};

// info TokenObserver 类
// info 实现 AgentLoopHooks，通过 onStepFinish 收集 Token 统计
// info 每次 step 完成后自动触发 onUsageChange 回调
export class TokenObserver {
  // info 累积 Token 统计
  private cumulative: TokenUsage = { ...ZERO_USAGE };

  // info Token 变化回调（推送到渲染进程）
  private onUsageChange?: (usage: TokenUsage) => void;

  constructor(onUsageChange?: (usage: TokenUsage) => void) {
    this.onUsageChange = onUsageChange;
  }

  // info 转换为 AgentLoopHooks 对象 — 可直接注入 HooksRunner
  toHooks(): AgentLoopHooks {
    return {
      onStepFinish: (step) => {
        // info 从 step 结果中提取 usage 信息
        const usage = this.extractUsage(step);
        if (usage) {
          this.cumulative.inputTokens += usage.inputTokens;
          this.cumulative.outputTokens += usage.outputTokens;
          this.cumulative.cachedTokens += usage.cachedTokens;
          this.cumulative.reasoningTokens += usage.reasoningTokens;
          this.cumulative.totalTokens += usage.totalTokens;

          // info 触发回调推送累积统计
          this.onUsageChange?.(this.getCumulative());
        }
      },

      onError: async (_ctx: ErrorContext): Promise<'retry' | 'abort'> => {
        // info 错误时仍然触发一次回调（确保当前统计被推送）
        this.onUsageChange?.(this.getCumulative());
        return 'abort';
      }
    };
  }

  // info 获取当前累积的 Token 统计
  getCumulative(): TokenUsage {
    return { ...this.cumulative };
  }

  // info 重置所有统计（新会话开始时调用）
  reset(): void {
    this.cumulative = { ...ZERO_USAGE };
  }

  // ──────────────── private ────────────────

  // info 从 step 结果中提取 usage 信息
  // info 适配 AI SDK 的 StepResult 结构
  private extractUsage(step: Record<string, unknown>): TokenUsage | null {
    const usage = step.usage as Record<string, number> | undefined;
    if (!usage) return null;

    // info AI SDK usage 字段映射：
    // info inputTokens → promptTokens, outputTokens → completionTokens
    // info cachedInputTokens → cachedTokens, reasoningTokens → reasoningTokens
    const inputTokens = usage.promptTokens ?? usage.inputTokens ?? 0;
    const outputTokens = usage.completionTokens ?? usage.outputTokens ?? 0;
    const cachedTokens = usage.cachedInputTokens ?? usage.cachedTokens ?? 0;
    const reasoningTokens = usage.reasoningTokens ?? 0;
    const totalTokens = usage.totalTokens ?? (inputTokens + outputTokens);

    if (inputTokens === 0 && outputTokens === 0 && cachedTokens === 0 && reasoningTokens === 0) {
      return null;
    }

    return { inputTokens, outputTokens, cachedTokens, reasoningTokens, totalTokens };
  }
}
