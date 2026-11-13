/**
 * judgmentRunner 超时中止测试 — 硬截止向调用体注入 AbortSignal 并中止底层请求
 */
import { JudgmentRunner } from '../judgmentRunner';

/** 解析为固定枚举值（非 YES 即未判定） */
const parseYes: (raw: string) => string | undefined = (raw) => (raw === 'YES' ? 'yes' : undefined);

describe('JudgmentRunner 超时取消底层请求', () => {
  it('硬超时中止调用体信号，底层传输层可据此取消请求', async () => {
    let received: AbortSignal | undefined;
    const run = jest.fn((signal?: AbortSignal) => {
      received = signal;
      return new Promise<string>(() => {});
    });
    const outcome = await new JudgmentRunner<string>({ attemptTimeoutMs: 20 }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'timeout-fallback', attempts: 1 });
    // info 到点必须向调用体发出中止，避免底层请求继续占用连接
    expect(received).toBeDefined();
    expect(received?.aborted).toBe(true);
  });

  it('正常完成不中止调用体信号', async () => {
    let received: AbortSignal | undefined;
    const outcome = await new JudgmentRunner<string>({ attemptTimeoutMs: 20 }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: (signal?: AbortSignal) => {
        received = signal;
        return Promise.resolve('YES');
      },
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'yes', source: 'model' });
    expect(received).toBeDefined();
    expect(received?.aborted).toBe(false);
  });
});
