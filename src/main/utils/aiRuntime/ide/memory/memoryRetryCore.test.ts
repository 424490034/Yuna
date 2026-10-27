/**
 * 背景记忆抽取有界重试核心单测：指数退避、预算跨路由共享、中止即出
 */

import {
  MEMORY_RETRY_BASE_DELAY_MS,
  MEMORY_RETRY_MAX_ATTEMPTS,
  createMemoryRetryBudget,
  formatMemoryRetrySummary,
  resolveMemoryRetryRoutes,
  runWithMemoryRetry,
  type MemoryRetryRoute,
} from './memoryRetryCore';

/** 构造可重试的传输类错误（429） */
function makeRateLimitError(): Error {
  return Object.assign(new Error('rate limited'), { status: 429 });
}

describe('背景记忆抽取有界重试', () => {
  it('常量口径：上限 3 次、退避基数 500ms', () => {
    expect(MEMORY_RETRY_MAX_ATTEMPTS).toBe(3);
    expect(MEMORY_RETRY_BASE_DELAY_MS).toBe(500);
  });

  it('首试成功不重试且不等待', async () => {
    const sleeps: number[] = [];
    const outcome = await runWithMemoryRetry({
      budget: createMemoryRetryBudget(),
      attempt: async () => 'ok',
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(outcome).toEqual({
      ok: true,
      value: 'ok',
      attempts: 1,
      routesUsed: ['openai-completions'],
      stopReason: 'success',
      lastError: null,
    });
    expect(sleeps).toEqual([]);
  });

  it('瞬时失败按指数退避重试后成功', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const outcome = await runWithMemoryRetry({
      budget: createMemoryRetryBudget(),
      attempt: async () => {
        calls += 1;
        if (calls === 1) {
          throw makeRateLimitError();
        }
        return 'ok';
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.attempts).toBe(2);
    expect(sleeps).toEqual([MEMORY_RETRY_BASE_DELAY_MS]);
    expect(outcome.value).toBe('ok');
  });

  it('连续失败退避序列为 500ms、1000ms', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const outcome = await runWithMemoryRetry({
      budget: createMemoryRetryBudget(),
      attempt: async () => {
        calls += 1;
        if (calls <= 2) {
          throw makeRateLimitError();
        }
        return 'ok';
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(outcome.ok).toBe(true);
    expect(sleeps).toEqual([500, 1000]);
  });

  it('预算耗尽后终态返回且预算归零', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const budget = createMemoryRetryBudget();
    const outcome = await runWithMemoryRetry({
      budget,
      attempt: async () => {
        calls += 1;
        throw makeRateLimitError();
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(outcome).toEqual({
      ok: false,
      value: null,
      attempts: 3,
      routesUsed: ['openai-completions'],
      stopReason: 'exhausted',
      lastError: 'rate limited',
    });
    expect(calls).toBe(3);
    expect(budget.remaining).toBe(0);
    expect(sleeps).toEqual([500, 1000]);
  });

  it('中止信号打断退避等待立即终态', async () => {
    const controller = new AbortController();
    let calls = 0;
    const outcome = await runWithMemoryRetry({
      budget: createMemoryRetryBudget(),
      attempt: async () => {
        calls += 1;
        throw makeRateLimitError();
      },
      signal: controller.signal,
      sleep: async () => {
        controller.abort();
      },
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.stopReason).toBe('aborted');
    expect(outcome.attempts).toBe(1);
    expect(calls).toBe(1);
  });

  it('信号已中止时零尝试直接终态', async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    const outcome = await runWithMemoryRetry({
      budget: createMemoryRetryBudget(),
      attempt: async () => {
        calls += 1;
        return 'ok';
      },
      signal: controller.signal,
      sleep: async () => undefined,
    });
    expect(outcome.stopReason).toBe('aborted');
    expect(outcome.attempts).toBe(0);
    expect(calls).toBe(0);
  });

  it('不可重试错误快速失败不空转', async () => {
    let calls = 0;
    const outcome = await runWithMemoryRetry({
      budget: createMemoryRetryBudget(),
      attempt: async () => {
        calls += 1;
        throw Object.assign(new Error('invalid api key'), { status: 401 });
      },
      sleep: async () => undefined,
    });
    expect(outcome.stopReason).toBe('non-retryable');
    expect(outcome.attempts).toBe(1);
    expect(calls).toBe(1);
  });

  it('路由切换共享预算：总次数固定不重置', async () => {
    const routes: MemoryRetryRoute[] = ['openai-completions', 'openai-responses'];
    const visited: MemoryRetryRoute[] = [];
    const budget = createMemoryRetryBudget();
    const outcome = await runWithMemoryRetry({
      budget,
      routes,
      attempt: async (route) => {
        visited.push(route);
        throw makeRateLimitError();
      },
      sleep: async () => undefined,
    });
    expect(outcome.stopReason).toBe('exhausted');
    expect(outcome.attempts).toBe(3);
    expect(visited).toEqual(['openai-completions', 'openai-responses', 'openai-responses']);
    expect(outcome.routesUsed).toEqual(['openai-completions', 'openai-responses']);
    expect(budget.remaining).toBe(0);
  });

  it('预算共享：前序调用耗尽后后续调用零尝试直达终态', async () => {
    const budget = createMemoryRetryBudget(2);
    await runWithMemoryRetry({
      budget,
      attempt: async () => {
        throw makeRateLimitError();
      },
      sleep: async () => undefined,
    });
    let calls = 0;
    const outcome = await runWithMemoryRetry({
      budget,
      attempt: async () => {
        calls += 1;
        return 'ok';
      },
      sleep: async () => undefined,
    });
    expect(outcome.stopReason).toBe('exhausted');
    expect(outcome.attempts).toBe(0);
    expect(calls).toBe(0);
  });

  it('路由链解析：双路由各归其位，未知协议归 completions', () => {
    expect(resolveMemoryRetryRoutes('openai-completions')).toEqual(['openai-completions']);
    expect(resolveMemoryRetryRoutes('openai-responses')).toEqual(['openai-responses']);
    expect(resolveMemoryRetryRoutes('anthropic-messages')).toEqual(['openai-completions']);
    expect(resolveMemoryRetryRoutes(undefined)).toEqual(['openai-completions']);
  });

  it('汇总行包含尝试数、路由、原因与最后错误', async () => {
    const outcome = await runWithMemoryRetry({
      budget: createMemoryRetryBudget(2),
      routes: ['openai-completions', 'openai-responses'],
      attempt: async () => {
        throw makeRateLimitError();
      },
      sleep: async () => undefined,
    });
    const line = formatMemoryRetrySummary('记忆抽取', outcome);
    expect(line).toContain('记忆抽取');
    expect(line).toContain('attempts=2');
    expect(line).toContain('routes=openai-completions->openai-responses');
    expect(line).toContain('reason=exhausted');
    expect(line).toContain('lastError=rate limited');
  });
});
