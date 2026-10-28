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
import { LOOP_MAX_DURATION_MS, LOOP_MAX_ROUNDS_HARD_CAP } from '../loopCommandCore';

describe('shouldSwapLoopPrompt（插话不换体判定）', () => {
  it('空闲提交 → 允许换体', () => {
    expect(shouldSwapLoopPrompt({ threadIdle: true })).toBe(true);
  });

  it('执行期插话 → 禁止换体（仅排队）', () => {
    expect(shouldSwapLoopPrompt({ threadIdle: false })).toBe(false);
  });
});

describe('createLoopLimitRuntime 与缺省钳制', () => {
  it('缺省保守值（轮数 / 总时长 / 轮间延迟）', () => {
    expect(LOOP_DEFAULT_MAX_ROUNDS).toBe(25);
    expect(LOOP_DEFAULT_TOTAL_DURATION_MS).toBe(2 * 60 * 60 * 1000);
    expect(LOOP_INTER_TURN_DELAY_MS).toBe(800);
  });

  it('硬钳制常量（轮数 / 总时长上限）', () => {
    expect(LOOP_MAX_ROUNDS_HARD_CAP).toBe(1000);
    expect(LOOP_MAX_DURATION_MS).toBe(24 * 60 * 60 * 1000);
  });

  it('迭代上限运行态记录起始时间与截止时间', () => {
    const limit = createLoopLimitRuntime({ kind: 'iterations', iterations: 5 }, 7_000);
    expect(limit).toEqual({
      kind: 'iterations',
      maxRounds: 5,
      startAtMs: 7_000,
      deadlineMs: 7_000 + LOOP_DEFAULT_TOTAL_DURATION_MS,
      totalDurationMs: LOOP_DEFAULT_TOTAL_DURATION_MS,
    });
  });

  it('时长上限运行态记录截止时间与缺省轮数', () => {
    const limit = createLoopLimitRuntime({ kind: 'duration', durationMs: 60_000 }, 7_000);
    expect(limit).toEqual({
      kind: 'duration',
      maxRounds: LOOP_DEFAULT_MAX_ROUNDS,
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

  it('时长上限叠加缺省轮数闸（轮数先到先停）', () => {
    const limit = createLoopLimitRuntime({ kind: 'duration', durationMs: 60_000 }, 1_000);
    const before = decideLoopContinuation({
      outcome: 'completed',
      limit,
      completedRounds: LOOP_DEFAULT_MAX_ROUNDS - 1,
      nowMs: 2_000,
    });
    expect(before.action).toBe('continue');
    const after = decideLoopContinuation({
      outcome: 'completed',
      limit,
      completedRounds: LOOP_DEFAULT_MAX_ROUNDS,
      nowMs: 2_000,
    });
    expect(after).toMatchObject({ action: 'stop', stopReason: 'loop-limit-iterations' });
  });

  it('轮数上限叠加热总时长闸（时长先到先停）', () => {
    const limit = createLoopLimitRuntime({ kind: 'iterations', iterations: 100 }, 1_000);
    const decision = decideLoopContinuation({
      outcome: 'completed',
      limit,
      completedRounds: 2,
      nowMs: 1_000 + LOOP_DEFAULT_TOTAL_DURATION_MS,
    });
    expect(decision).toMatchObject({
      action: 'stop',
      stopReason: 'loop-limit-duration',
      params: { elapsedMs: LOOP_DEFAULT_TOTAL_DURATION_MS, totalMs: LOOP_DEFAULT_TOTAL_DURATION_MS },
    });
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
