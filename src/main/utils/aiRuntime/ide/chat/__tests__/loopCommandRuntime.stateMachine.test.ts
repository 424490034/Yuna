/**
 * loopCommandRuntime 状态机单测 — 端到端循环生命周期
 *
 * 覆盖：/loop 启动 → N 轮自动续 → 上限停止；/loop stop 终止；暂停后恢复；
 * 执行期插话不换体（仅空闲提交可换体）；失败/中止轮状态机结果为停（桥接层转暂停）；未启动线程零痕迹。
 */

import {
  LOOP_INTER_TURN_DELAY_MS,
  createLoopStateMachine,
} from '../loopCommandRuntime';

describe('createLoopStateMachine（循环状态机端到端）', () => {
  it('启动后进入 armed（待首个循环体）', () => {
    const machine = createLoopStateMachine();
    const state = machine.start('t1', { kind: 'iterations', iterations: 2 }, 1_000);
    expect(state?.status).toBe('armed');
    expect(state?.prompt).toBeUndefined();
    expect(machine.getState('t1')?.status).toBe('armed');
  });

  it('条件模式启动：条件声明随状态存储（armed/换体后保留）', () => {
    const machine = createLoopStateMachine();
    machine.start('t-cond', { kind: 'iterations', iterations: 3 }, 1_000, {
      mode: 'while',
      command: 'check',
    });
    expect(machine.getState('t-cond')?.condition).toEqual({ mode: 'while', command: 'check' });
    const submitted = machine.onIdleSubmit('t-cond', '巡检日志');
    expect(submitted?.condition).toEqual({ mode: 'while', command: 'check' });
    expect(machine.getState('t-cond')?.status).toBe('running');
  });

  it('空闲提交锁定循环体并进入 running', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 2 }, 1_000);
    const state = machine.onIdleSubmit('t1', '巡检日志');
    expect(state?.status).toBe('running');
    expect(state?.prompt).toBe('巡检日志');
  });

  it('两轮自动续跑后轮数上限停止', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 2 }, 1_000);
    machine.onIdleSubmit('t1', '巡检日志');
    const round1 = machine.onTurnSettled('t1', 'completed', 2_000);
    expect(round1.decision.action).toBe('continue');
    expect(round1.decision.action === 'continue' && round1.decision.nextRound).toBe(2);
    expect(round1.state?.completedRounds).toBe(1);
    const round2 = machine.onTurnSettled('t1', 'completed', 3_000);
    expect(round2.decision).toMatchObject({
      action: 'stop',
      stopReason: 'loop-limit-iterations',
      params: { completedRounds: 2, maxRounds: 2 },
    });
    // info 停轮后状态清除（零痕迹）
    expect(machine.getState('t1')).toBeNull();
  });

  it('/loop stop 终止循环并返回停止前快照', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 5 }, 1_000);
    machine.onIdleSubmit('t1', '巡检日志');
    machine.onTurnSettled('t1', 'completed', 2_000);
    const stopped = machine.stop('t1');
    expect(stopped?.prompt).toBe('巡检日志');
    expect(stopped?.completedRounds).toBe(1);
    expect(machine.getState('t1')).toBeNull();
    // info 未启动线程 stop 返回 null
    expect(machine.stop('t-none')).toBeNull();
  });

  it('执行期插话不换体（resolveBusySubmitPrompt 语义经状态机验证）', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 5 }, 1_000);
    machine.onIdleSubmit('t1', '原始循环体');
    // info 插话仅落队列由编排层处理，状态机不提供换体入口；此处验证体保持不变
    machine.onTurnSettled('t1', 'completed', 2_000);
    expect(machine.getState('t1')?.prompt).toBe('原始循环体');
  });

  it('失败轮立即停轮且不再续跑', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 5 }, 1_000);
    machine.onIdleSubmit('t1', '巡检日志');
    const settled = machine.onTurnSettled('t1', 'failed', 2_000);
    expect(settled.decision).toEqual({ action: 'stop', stopReason: 'loop-turn-failed' });
    expect(machine.getState('t1')).toBeNull();
  });

  it('中止轮立即停轮', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 5 }, 1_000);
    machine.onIdleSubmit('t1', '巡检日志');
    const settled = machine.onTurnSettled('t1', 'aborted', 2_000);
    expect(settled.decision).toEqual({ action: 'stop', stopReason: 'loop-turn-aborted' });
    expect(machine.getState('t1')).toBeNull();
  });

  it('仅声明时长时按截止时刻停轮（不附加轮数闸）', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'duration', durationMs: 60_000 }, 1_000);
    machine.onIdleSubmit('t1', '巡检日志');
    const before = machine.onTurnSettled('t1', 'completed', 59_000);
    expect(before.decision.action).toBe('continue');
    const after = machine.onTurnSettled('t1', 'completed', 61_000);
    expect(after.decision).toMatchObject({
      action: 'stop',
      stopReason: 'loop-limit-duration',
    });
  });

  it('暂停保留声明与轮数，下一条空闲提交恢复 running', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 5 }, 1_000);
    machine.onIdleSubmit('t1', '巡检日志');
    machine.onTurnSettled('t1', 'completed', 2_000);
    const paused = machine.pause('t1');
    expect(paused?.status).toBe('paused');
    expect(paused?.prompt).toBeUndefined();
    expect(paused?.completedRounds).toBe(1);
    const resumed = machine.onIdleSubmit('t1', '新循环体');
    expect(resumed?.status).toBe('running');
    expect(resumed?.prompt).toBe('新循环体');
    expect(resumed?.completedRounds).toBe(1);
  });

  it('未启动线程的结算/提交/查询零痕迹', () => {
    const machine = createLoopStateMachine();
    expect(machine.getState('t-none')).toBeNull();
    expect(machine.onIdleSubmit('t-none', 'x')).toBeNull();
    const settled = machine.onTurnSettled('t-none', 'completed', 1_000);
    expect(settled.state).toBeNull();
  });

  it('显式换体 replacePrompt：运行中仅替换循环体，轮数与上限不变', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 3 }, 1_000);
    machine.onIdleSubmit('t1', '首个循环体');
    machine.onTurnSettled('t1', 'completed', 2_000);
    const replaced = machine.replacePrompt('t1', '新循环体');
    expect(replaced?.status).toBe('running');
    expect(replaced?.prompt).toBe('新循环体');
    expect(replaced?.completedRounds).toBe(1);
    expect(replaced?.limit?.maxRounds).toBe(3);
    expect(machine.getState('t1')?.prompt).toBe('新循环体');
  });

  it('replacePrompt：暂停/待命态替换后恢复 running，未启动线程返回 null', () => {
    const machine = createLoopStateMachine();
    machine.start('t-paused', { kind: 'iterations', iterations: 2 }, 1_000);
    machine.onIdleSubmit('t-paused', '旧体');
    machine.pause('t-paused');
    const resumed = machine.replacePrompt('t-paused', '新体');
    expect(resumed?.status).toBe('running');
    expect(resumed?.prompt).toBe('新体');
    machine.start('t-armed', undefined, 1_000);
    const armed = machine.replacePrompt('t-armed', '首体');
    expect(armed?.status).toBe('running');
    expect(machine.replacePrompt('t-none', 'x')).toBeNull();
  });

  it('线程间状态隔离', () => {
    const machine = createLoopStateMachine();
    machine.start('t1', { kind: 'iterations', iterations: 2 }, 1_000);
    machine.start('t2', { kind: 'duration', durationMs: 60_000 }, 1_000);
    machine.onIdleSubmit('t1', '甲体');
    machine.onIdleSubmit('t2', '乙体');
    expect(machine.getState('t1')?.prompt).toBe('甲体');
    expect(machine.getState('t2')?.prompt).toBe('乙体');
    machine.onTurnSettled('t1', 'completed', 2_000);
    machine.onTurnSettled('t1', 'completed', 3_000);
    expect(machine.getState('t1')).toBeNull();
    expect(machine.getState('t2')?.completedRounds).toBe(0);
  });

  it('轮间延迟常量可作为编排层定时依据', () => {
    expect(LOOP_INTER_TURN_DELAY_MS).toBe(800);
  });
});
