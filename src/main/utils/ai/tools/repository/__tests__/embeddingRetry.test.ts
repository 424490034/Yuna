/**
 * @jest-environment node
 */
// info 嵌入重试单测：指数退避、抖动、上限、可取消与超时
import {
  DEFAULT_EMBEDDING_RETRY_POLICY,
  computeRetryDelayMs,
  resolveRetryPolicy,
  runWithRetry,
} from '../embeddingBatch';

// info 固定随机值，保证抖动可断言
const fixedRandom = (value: number) => () => value;

describe('computeRetryDelayMs', () => {
  const policy = { maxAttempts: 6, baseDelayMs: 100, maxDelayMs: 1000, jitterRatio: 0.3 };

  it('指数退避且不超过上限（无抖动时取中值）', () => {
    const delays = [1, 2, 3, 4, 5, 6].map((attempt) =>
      computeRetryDelayMs(attempt, policy, fixedRandom(0.5)),
    );
    expect(delays).toEqual([100, 200, 400, 800, 1000, 1000]);
  });

  it('抖动在允许区间内', () => {
    expect(computeRetryDelayMs(1, policy, fixedRandom(0))).toBe(70);
    expect(computeRetryDelayMs(1, policy, fixedRandom(1))).toBe(130);
    expect(computeRetryDelayMs(5, policy, fixedRandom(1))).toBeLessThanOrEqual(1000);
  });

  it('异常 attempt 不产生负数延迟', () => {
    expect(computeRetryDelayMs(0, policy, fixedRandom(0.5))).toBe(100);
    expect(computeRetryDelayMs(-3, policy, fixedRandom(0.5))).toBe(100);
  });
});

describe('resolveRetryPolicy', () => {
  it('未配置时使用默认策略，覆盖项生效', () => {
    expect(resolveRetryPolicy()).toEqual(DEFAULT_EMBEDDING_RETRY_POLICY);
    expect(resolveRetryPolicy({ maxAttempts: 1 }).maxAttempts).toBe(1);
  });

  it('非法配置收敛为至少一次尝试', () => {
    const policy = resolveRetryPolicy({ maxAttempts: 0, baseDelayMs: -1, maxDelayMs: -1 });
    expect(policy.maxAttempts).toBeGreaterThanOrEqual(1);
    expect(policy.baseDelayMs).toBeGreaterThanOrEqual(0);
    expect(policy.maxDelayMs).toBeGreaterThanOrEqual(policy.baseDelayMs);
  });
});

describe('runWithRetry', () => {
  it('失败后按退避重试并在成功时返回结果', async () => {
    const sleeps: number[] = [];
    let attempts = 0;

    const result = await runWithRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error(`fail-${attempts}`);
        }
        return 'ok';
      },
      {
        policy: { maxAttempts: 4, baseDelayMs: 10, maxDelayMs: 100, jitterRatio: 0 },
        random: fixedRandom(0.5),
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );

    expect(result).toBe('ok');
    expect(attempts).toBe(3);
    expect(sleeps).toEqual([10, 20]);
  });

  it('达到最大次数后抛出最后一次错误', async () => {
    let attempts = 0;
    await expect(
      runWithRetry(
        async () => {
          attempts += 1;
          throw new Error(`fail-${attempts}`);
        },
        {
          policy: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 4, jitterRatio: 0 },
          sleep: async () => undefined,
        },
      ),
    ).rejects.toThrow('fail-3');
    expect(attempts).toBe(3);
  });

  it('外部取消后立即退出且不再重试', async () => {
    const controller = new AbortController();
    let attempts = 0;

    const promise = runWithRetry(
      async (_attempt, signal) => {
        attempts += 1;
        controller.abort();
        if (signal.aborted) {
          const error = new Error('aborted');
          error.name = 'AbortError';
          throw error;
        }
        return 'unreachable';
      },
      {
        signal: controller.signal,
        policy: { maxAttempts: 5, baseDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 },
        sleep: async () => undefined,
      },
    );

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(attempts).toBe(1);
  });

  it('已取消的信号不会发起任何尝试', async () => {
    const controller = new AbortController();
    controller.abort();
    const task = jest.fn(async () => 'ok');

    await expect(runWithRetry(task, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(task).not.toHaveBeenCalled();
  });

  it('单次尝试超时可退出并按策略重试', async () => {
    let attempts = 0;
    const startedAt = Date.now();

    await expect(
      runWithRetry(
        async () => {
          attempts += 1;
          await new Promise<void>((resolve) => setTimeout(resolve, 50));
          return 'late';
        },
        {
          policy: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 },
          timeoutMs: 10,
          sleep: async () => undefined,
        },
      ),
    ).rejects.toThrow(/超时/);

    expect(attempts).toBe(2);
    expect(Date.now() - startedAt).toBeLessThan(500);
  });
});
