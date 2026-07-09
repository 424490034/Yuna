// info tokenUsageExtractor — 从 AI SDK attributes 提取 token usage
// info 读取 AI SDK v6 keys + legacy 别名 + gen_ai.usage.* 语义规范 + embeddings 单值
// info 对齐 cherry-studio adapters/aiSdk/aiSdkSpanAdapter.ts
// info 差异：全部 any 替换为 unknown + 精确类型断言（yuan-platform 禁止 any）
// info 从 aiSdkSpanAdapter.ts 拆分而来，行为与原 extractTokenUsage 静态方法完全一致

import type { TokenUsage } from '../../../traceCore/types/config';

// info 从 AI SDK attributes 提取 token usage
// info 读取 AI SDK v6 keys + legacy 别名 + gen_ai.usage.* 语义规范 + embeddings 单值
export function extractTokenUsage(attributes: Record<string, unknown>): TokenUsage | undefined {
  const read = (...keys: string[]): number | undefined => {
    for (const key of keys) {
      const value = attributes[key];
      if (value === undefined || value === null || value === '') continue;
      const n = Number(value);
      if (!Number.isNaN(n)) return n;
    }
    return undefined;
  };

  // info AI SDK v6 用 ai.usage.inputTokens/outputTokens；promptTokens/completionTokens 是 legacy 别名
  // info gen_ai.usage.* 是语义规范拼写；embeddings 发送单值 ai.usage.tokens
  const input = read(
    'ai.usage.inputTokens',
    'ai.usage.promptTokens',
    'gen_ai.usage.input_tokens',
    'ai.usage.tokens',
  );
  const output = read('ai.usage.outputTokens', 'ai.usage.completionTokens', 'gen_ai.usage.output_tokens');
  const total = read('ai.usage.totalTokens');
  const cached = read('ai.usage.cachedInputTokens');
  const reasoning = read('ai.usage.reasoningTokens');

  if (
    input === undefined &&
    output === undefined &&
    total === undefined &&
    cached === undefined &&
    reasoning === undefined
  ) {
    // info 无 token usage 的 span（如 tool call）是正常的
    return undefined;
  }

  const promptTokens = input ?? 0;
  const completionTokens = output ?? 0;
  // info 对象 key 保持 snake_case — 这是 TokenUsage 的契约
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    // info 优先用 SDK 报告的 total（包含 reasoning/cached），否则求和
    total_tokens: total ?? promptTokens + completionTokens,
    // info cached input tokens 是 input 的子集；reasoning tokens 是 output 的子集
    ...(cached !== undefined ? { prompt_tokens_details: { cached_tokens: cached } } : {}),
    ...(reasoning !== undefined ? { completion_tokens_details: { reasoning_tokens: reasoning } } : {}),
  };
}
