/**
 * 已加载模型简短速度测试。
 * @jest-environment node
 */
import type { LocalLlmHttpClient } from '../LocalLlmHttpClient';
import { runLocalLlmBenchmark } from '../LocalLlmBenchmark';

describe('runLocalLlmBenchmark', () => {
  it('调用 chatCompletions 并返回耗时、token 与速度', async () => {
    const chat = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [{ message: { content: 'hello' } }],
        usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 },
      },
    }));
    const now = jest.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(2000);
    try {
      const result = await runLocalLlmBenchmark(
        { chatCompletions: chat } as unknown as LocalLlmHttpClient,
        { modelId: 'model-a', prompt: '  hi  ', maxTokens: 999 },
      );
      expect(result).toEqual({
        elapsedMs: 1000,
        promptTokens: 3,
        completionTokens: 4,
        tokensPerSecond: 4,
        outputChars: 5,
        runs: 1,
        samples: [
          {
            elapsedMs: 1000,
            promptTokens: 3,
            completionTokens: 4,
            tokensPerSecond: 4,
            outputChars: 5,
          },
        ],
        medianElapsedMs: 1000,
        medianTokensPerSecond: 4,
      });
      const request = (chat.mock.calls[0] as unknown as [Record<string, unknown>])[0];
      expect(request.model).toBe('model-a');
      expect(request.max_tokens).toBe(512);
      expect(request.messages).toEqual([{ role: 'user', content: '  hi  ' }]);
    } finally {
      now.mockRestore();
    }
  });

  it('上游失败时抛出统一错误', async () => {
    const client = {
      chatCompletions: jest.fn(async () => ({ ok: false as const, fault: { code: 'engine_unavailable' } })),
    } as unknown as LocalLlmHttpClient;
    await expect(
      runLocalLlmBenchmark(client, { modelId: 'model-a' }),
    ).rejects.toThrow('benchmark_failed');
  });

  it('重复运行后返回中位耗时与中位 token/s', async () => {
    let now = 0;
    const durations = [1000, 500, 500];
    const chat = jest.fn(async () => {
      now += durations.shift() ?? 0;
      return {
        ok: true as const,
        value: {
          choices: [{ message: { content: 'hello' } }],
          usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 },
        },
      };
    });
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const result = await runLocalLlmBenchmark(
        { chatCompletions: chat } as unknown as LocalLlmHttpClient,
        { modelId: 'model-a', runs: 3 },
      );
      expect(result.runs).toBe(3);
      expect(result.samples).toHaveLength(3);
      expect(result.medianElapsedMs).toBe(500);
      expect(result.medianTokensPerSecond).toBe(8);
      expect(chat).toHaveBeenCalledTimes(3);
    } finally {
      jest.restoreAllMocks();
    }
  });
});
