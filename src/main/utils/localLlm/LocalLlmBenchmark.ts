/**
 * 已加载模型的简短非流式速度测试。
 */
import type {
  LocalLlmBenchmarkRequest,
  LocalLlmBenchmarkResult,
} from '../../../shared/localLlm/contracts';
import type { LocalLlmHttpClient } from './LocalLlmHttpClient';

// 默认提示词
const DEFAULT_PROMPT = '请用一句话介绍你自己，并给出一个简短的例子。';

// 运行一次简短速度测试
export async function runLocalLlmBenchmark(
  client: LocalLlmHttpClient,
  input: LocalLlmBenchmarkRequest,
  signal?: AbortSignal,
): Promise<LocalLlmBenchmarkResult> {
  const prompt = input.prompt?.trim() ? input.prompt : DEFAULT_PROMPT;
  const maxTokens = Math.max(1, Math.min(input.maxTokens ?? 64, 512));
  const started = Date.now();
  const result = await client.chatCompletions(
    {
      model: input.modelId,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0,
      max_tokens: maxTokens,
      stream: false,
    },
    signal ? { signal } : {},
  );
  if (!result.ok) {
    throw new Error('benchmark_failed');
  }
  const elapsedMs = Date.now() - started;
  const output = result.value.choices[0]?.message?.content ?? '';
  const promptTokens = result.value.usage?.prompt_tokens ?? null;
  const completionTokens = result.value.usage?.completion_tokens ?? null;
  const tokensPerSecond =
    completionTokens !== null && elapsedMs > 0
      ? Math.round((completionTokens / elapsedMs) * 1000 * 100) / 100
      : null;
  return {
    elapsedMs,
    promptTokens,
    completionTokens,
    tokensPerSecond,
    outputChars: output.length,
  };
}
