/**
 * judgmentRunner 超时守卫测试 — 单次硬超时、超时冷却、超时可观测
 */
import {
  JUDGMENT_TIMEOUT_COOLDOWN_MS,
  JudgmentRunner,
  JudgmentTimeoutCooldown,
} from '../judgmentRunner';
import type { JudgmentTimeoutEvent } from '../judgmentRunner';

/** 解析为固定枚举值（非 YES 即未判定） */
const parseYes: (raw: string) => string | undefined = (raw) => (raw === 'YES' ? 'yes' : undefined);

/** 永不落定的模型调用（模拟 native judge 卡死） */
function hangingRun(): () => Promise<string> {
  return () => new Promise<string>(() => {});
}

describe('JudgmentRunner 单次调用硬超时', () => {
  it('超时回退默认值且不重试（attempts=1）', async () => {
    const run = jest.fn(hangingRun());
    const outcome = await new JudgmentRunner<string>({ attemptTimeoutMs: 20 }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({
      value: 'fb',
      source: 'timeout-fallback',
      attempts: 1,
      retried: false,
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('自定义瞬态判据也不得让超时重试', async () => {
    const run = jest.fn(hangingRun());
    const outcome = await new JudgmentRunner<string>({
      attemptTimeoutMs: 20,
      // info 故意声明所有错误可重试：超时仍必须短路，避免二次拖住整轮
    }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'fb',
      isRetryable: () => true,
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'timeout-fallback', attempts: 1 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('普通失败不进入超时冷却', async () => {
    const clock = 1_000_000;
    const timeoutCooldown = new JudgmentTimeoutCooldown();
    const outcome = await new JudgmentRunner<string>({
      attemptTimeoutMs: 20,
      timeoutCooldown,
      now: () => clock,
    }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue(new Error('boom')),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'error-fallback' });
    expect(timeoutCooldown.isCoolingDown('c1', clock)).toBe(false);
  });
});

describe('JudgmentRunner 超时冷却', () => {
  it('超时后进入冷却，冷却期内不再调模型；期满恢复', async () => {
    let clock = 1_000_000;
    const now = () => clock;
    const timeoutCooldown = new JudgmentTimeoutCooldown();
    const runner = new JudgmentRunner<string>({ attemptTimeoutMs: 20, timeoutCooldown, now });
    await runner.run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn(hangingRun()),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(timeoutCooldown.isCoolingDown('c1', clock)).toBe(true);
    // info 冷却期内直接守卫回退，不重发卡死请求
    const runInCooldown = jest.fn().mockResolvedValue('YES');
    const guarded = await runner.run({
      cacheKey: 'k2',
      candidateId: 'c1',
      run: runInCooldown,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(guarded).toMatchObject({ value: 'fb', source: 'guarded-fallback', attempts: 0 });
    expect(runInCooldown).not.toHaveBeenCalled();
    // info 冷却期满：恢复调用模型并正常返回判定值
    clock += JUDGMENT_TIMEOUT_COOLDOWN_MS;
    const runRecovered = jest.fn().mockResolvedValue('YES');
    const recovered = await runner.run({
      cacheKey: 'k3',
      candidateId: 'c1',
      run: runRecovered,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(recovered).toMatchObject({ value: 'yes', source: 'model' });
    expect(runRecovered).toHaveBeenCalledTimes(1);
  });

  it('冷却按候选隔离：一个候选超时不影响其他候选', async () => {
    const clock = 2_000_000;
    const timeoutCooldown = new JudgmentTimeoutCooldown();
    const runner = new JudgmentRunner<string>({
      attemptTimeoutMs: 20,
      timeoutCooldown,
      now: () => clock,
    });
    await runner.run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn(hangingRun()),
      parse: parseYes,
      fallback: 'fb',
    });
    const runOther = jest.fn().mockResolvedValue('YES');
    const outcome = await runner.run({
      cacheKey: 'k2',
      candidateId: 'c2',
      run: runOther,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'yes', source: 'model' });
    expect(runOther).toHaveBeenCalledTimes(1);
  });
});

describe('JudgmentRunner 超时可观测', () => {
  it('真实超时回调一次；冷却期守卫命中不重复回调', async () => {
    const clock = 3_000_000;
    const timeoutCooldown = new JudgmentTimeoutCooldown();
    const onTimeout = jest.fn<void, [JudgmentTimeoutEvent]>();
    const runner = new JudgmentRunner<string>({
      attemptTimeoutMs: 20,
      timeoutCooldown,
      now: () => clock,
      onTimeout,
    });
    await runner.run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn(hangingRun()),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(onTimeout.mock.calls[0]?.[0]).toMatchObject({
      candidateId: 'c1',
      timeoutMs: 20,
      cooldownMs: JUDGMENT_TIMEOUT_COOLDOWN_MS,
    });
    await runner.run({
      cacheKey: 'k2',
      candidateId: 'c1',
      run: jest.fn().mockResolvedValue('YES'),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });
});
