/**
 * U7 辅助服务 S6 端到端验收：关闭 / 超时 / 失败三条路径都不拖主轮。
 *
 * 口径：
 * - 关闭：策略判定为不允许时辅助请求整条不发起，主轮直接推进；
 * - 超时：判官硬超时后立即降级返回，并在冷却期拦截重复辅助调用；
 * - 失败：辅助调用失败按兜底值返回，不向主轮抛出异常。
 */

import {
  isIdeAuxiliaryRequestAllowed,
  readIdeAuxiliaryModelPolicyFromSettings,
} from '../../../../../../shared/ide/auxiliaryModelPolicy';
import {
  JudgmentRunner,
  JudgmentTimeoutCooldown,
} from '../judgmentRunner';

/** 仅接受 YES 的判官解析 */
const parseYes = (raw: string): string | undefined => (raw === 'YES' ? 'yes' : undefined);

/** 主轮任务：辅助链路结束后必须能立即完成 */
function runMainTurn(): string {
  return 'main-turn-done';
}

/** 读取 S6 辅助策略（agent.auxiliaryModelPolicy 快照） */
function readPolicy(raw: unknown) {
  return readIdeAuxiliaryModelPolicyFromSettings({
    agent: { auxiliaryModelPolicy: raw },
  });
}

describe('U7 辅助服务 S6 验收', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('关闭路径：judge 策略关闭时不发起辅助请求，主轮直接完成', async () => {
    const policy = readPolicy({ judge: 'off' });
    const allowed = isIdeAuxiliaryRequestAllowed({
      policy,
      kind: 'judge',
      sessionProvider: 'provider-a',
      targetProvider: 'provider-a',
    });
    expect(allowed).toBe(false);

    const auxiliaryCall = jest.fn(async () => 'YES');
    if (allowed) {
      await auxiliaryCall();
    }
    expect(auxiliaryCall).not.toHaveBeenCalled();
    expect(runMainTurn()).toBe('main-turn-done');
  });

  it('关闭路径：仅当前 provider 时跨 provider 辅助判定同样不发起', () => {
    const policy = readPolicy({ auxiliary: 'session-provider', judge: 'session-provider' });
    expect(
      isIdeAuxiliaryRequestAllowed({
        policy,
        kind: 'auxiliary',
        sessionProvider: 'provider-a',
        targetProvider: 'provider-b',
      }),
    ).toBe(false);
    expect(
      isIdeAuxiliaryRequestAllowed({
        policy,
        kind: 'auxiliary',
        sessionProvider: 'provider-a',
        targetProvider: 'provider-a',
      }),
    ).toBe(true);
  });

  it('超时路径：判官硬超时立即降级，冷却期内不再调用，主轮继续', async () => {
    jest.useFakeTimers();
    const clock = 1_000_000;
    const timeoutCooldown = new JudgmentTimeoutCooldown(30_000);
    // info 不响应的辅助判定：只有硬超时能让调用方解围
    const run = jest.fn(() => new Promise<string>(() => undefined));
    const runner = new JudgmentRunner<string>({
      attemptTimeoutMs: 10_000,
      timeoutCooldown,
      now: () => clock + Date.now(),
    });

    const pending = runner.run({
      cacheKey: 'u7-timeout',
      candidateId: 'candidate-timeout',
      run,
      parse: parseYes,
      fallback: 'fallback',
    });
    await jest.advanceTimersByTimeAsync(10_000);
    const outcome = await pending;
    expect(outcome).toMatchObject({
      value: 'fallback',
      source: 'timeout-fallback',
      attempts: 1,
      retried: false,
    });
    // info 主轮在超时降级后继续推进
    expect(runMainTurn()).toBe('main-turn-done');

    // info 冷却期内重复辅助判定直接短路，不再占用一次模型调用
    const guarded = await runner.run({
      cacheKey: 'u7-timeout-2',
      candidateId: 'candidate-timeout',
      run,
      parse: parseYes,
      fallback: 'fallback',
    });
    expect(guarded).toMatchObject({
      value: 'fallback',
      source: 'guarded-fallback',
      attempts: 0,
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('失败路径：辅助判定失败降级返回，不向主轮抛错', async () => {
    const run = jest.fn().mockRejectedValue(
      Object.assign(new Error('upstream failure'), { status: 500 }),
    );
    const runner = new JudgmentRunner<string>({
      // info 关闭瞬时重试，验证失败路径本身即快速降级
      attemptTimeoutMs: 10_000,
    });
    const outcome = await runner.run({
      cacheKey: 'u7-failure',
      candidateId: 'candidate-failure',
      run,
      parse: parseYes,
      fallback: 'fallback',
      isRetryable: () => false,
    });
    expect(outcome).toMatchObject({
      value: 'fallback',
      source: 'error-fallback',
      attempts: 1,
    });
    expect(runMainTurn()).toBe('main-turn-done');
  });

  it('成功路径：辅助判定命中后返回解析值，主轮不受影响', async () => {
    const runner = new JudgmentRunner<string>({});
    const outcome = await runner.run({
      cacheKey: 'u7-success',
      candidateId: 'candidate-success',
      run: async () => 'YES',
      parse: parseYes,
      fallback: 'fallback',
    });
    expect(outcome).toMatchObject({ value: 'yes', source: 'model', attempts: 1 });
    expect(runMainTurn()).toBe('main-turn-done');
  });
});
