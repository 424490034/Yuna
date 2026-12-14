/**
 * loopCommandCore 上限熔断相关单测 — 轮数/时长/缺省三类上限与停止提示
 */

import {
  LOOP_DEFAULT_MAX_ROUNDS,
  LOOP_DEFAULT_TOTAL_DURATION_MS,
  LOOP_INTER_TURN_DELAY_MS,
  createLoopLimitRuntime,
  decideLoopContinuation,
  describeLoopStopReason,
  shouldSwapLoopPrompt,
} from '../loopCommandRuntime';

describe('shouldSwapLoopPrompt（插话不换体判定）', () => {
  it('空闲提交 → 允许换体', () => {
    expect(shouldSwapLoopPrompt({ threadIdle: true })).toBe(true);
  });

  it('执行期插话 → 禁止换体（仅排队）', () => {
    expect(shouldSwapLoopPrompt({ threadIdle: false })).toBe(false);
  });
});

describe('createLoopLimitRuntime 与无界缺省', () => {
  it('无声明 → 无界（轮数占位 / 无截止时刻 / 轮间延迟不变）', () => {
    expect(LOOP_DEFAULT_MAX_ROUNDS).toBe(Number.MAX_SAFE_INTEGER);
    expect(LOOP_DEFAULT_TOTAL_DURATION_MS).toBe(Number.POSITIVE_INFINITY);
    expect(LOOP_INTER_TURN_DELAY_MS).toBe(800);
    expect(createLoopLimitRuntime(undefined, 7_000)).toEqual({
      kind: 'iterations',
      maxRounds: Number.MAX_SAFE_INTEGER,
      startAtMs: 7_000,
      deadlineMs: Number.POSITIVE_INFINITY,
      totalDurationMs: Number.POSITIVE_INFINITY,
    });
  });

  it('迭代上限运行态仅约束轮数（不附加时长闸）', () => {
    const limit = createLoopLimitRuntime({ kind: 'iterations', iterations: 5 }, 7_000);
    expect(limit).toEqual({
      kind: 'iterations',
      maxRounds: 5,
      startAtMs: 7_000,
      deadlineMs: Number.POSITIVE_INFINITY,
      totalDurationMs: Number.POSITIVE_INFINITY,
    });
  });

  it('时长上限运行态仅约束时长（不附加轮数闸）', () => {
    const limit = createLoopLimitRuntime({ kind: 'duration', durationMs: 60_000 }, 7_000);
    expect(limit).toEqual({
      kind: 'duration',
      maxRounds: Number.MAX_SAFE_INTEGER,
      startAtMs: 7_000,
      deadlineMs: 67_000,
      totalDurationMs: 60_000,
    });
  });
});

describe('decideLoopContinuation（继续/停止判定）', () => {
  const iterationsLimit = () => createLoopLimitRuntime({ kind: 'iterations', iterations: 3 }, 1_000);

  it('正常轮未达上限 → 继续', () => {
    const decision = decideLoopContinuation({
      outcome: 'completed',
      limit: iterationsLimit(),
      completedRounds: 1,
      nowMs: 2_000,
    });
    expect(decision.action).toBe('continue');
    if (decision.action === 'continue') {
      expect(decision.nextRound).toBe(2);
    }
  });

  it('失败轮 → 停止（失败轮不自动续跑）', () => {
    const decision = decideLoopContinuation({
      outcome: 'failed',
      limit: iterationsLimit(),
      completedRounds: 1,
      nowMs: 2_000,
    });
    expect(decision).toEqual({ action: 'stop', stopReason: 'loop-turn-failed' });
  });

  it('中止轮 → 停止', () => {
    const decision = decideLoopContinuation({
      outcome: 'aborted',
      limit: iterationsLimit(),
      completedRounds: 1,
      nowMs: 2_000,
    });
    expect(decision).toEqual({ action: 'stop', stopReason: 'loop-turn-aborted' });
  });

  it('轮数条件达成 → 停止并带结构化参数', () => {
    const decision = decideLoopContinuation({
      outcome: 'completed',
      limit: iterationsLimit(),
      completedRounds: 3,
      nowMs: 2_000,
    });
    expect(decision.action).toBe('stop');
    expect(decision).toMatchObject({
      stopReason: 'loop-limit-iterations',
      params: { completedRounds: 3, maxRounds: 3 },
    });
  });

  it('时长条件达成 → 停止并带结构化参数', () => {
    const limit = createLoopLimitRuntime({ kind: 'duration', durationMs: 5_000 }, 1_000);
    const decision = decideLoopContinuation({
      outcome: 'completed',
      limit,
      completedRounds: 1,
      nowMs: 6_000,
    });
    expect(decision.action).toBe('stop');
    expect(decision).toMatchObject({
      stopReason: 'loop-limit-duration',
      params: { elapsedMs: 5_000, totalMs: 5_000 },
    });
  });

  it('无界上限下持续续跑（不误停）', () => {
    const limit = createLoopLimitRuntime(undefined, 1_000);
    const decision = decideLoopContinuation({
      outcome: 'completed',
      limit,
      completedRounds: 10_000,
      nowMs: 1_000 + 30 * 24 * 60 * 60 * 1000,
    });
    expect(decision.action).toBe('continue');
  });
});

describe('describeLoopStopReason（可操作提示文案）', () => {
  it('轮数熔断文案含已执行轮数与续用指引', () => {
    const text = describeLoopStopReason('loop-limit-iterations', {
      completedRounds: 10,
      maxRounds: 10,
    });
    expect(text).toContain('10');
    expect(text).toContain('/loop');
  });

  it('时长熔断文案含经过分钟数', () => {
    const text = describeLoopStopReason('loop-limit-duration', {
      elapsedMs: 120_000,
      totalMs: 120_000,
    });
    expect(text).toContain('2');
  });

  it('失败轮文案指向查看错误并手动续跑', () => {
    const text = describeLoopStopReason('loop-turn-failed');
    expect(text).toContain('/loop');
  });
});
