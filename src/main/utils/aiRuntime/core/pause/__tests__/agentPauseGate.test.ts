/**
 * 进程级暂停门单测
 *
 * 覆盖：pause 幂等、resume 时长、订阅通知、驻留等待、
 * 单运行 abort 独立解锁（全局门保持暂停）、驻留计数、恢复与再暂停竞态。
 */
import { AgentPauseGate } from '../agentPauseGate';

describe('AgentPauseGate · 开启与解除', () => {
  it('首次 pause 返回 true，重复 pause 幂等返回 false', () => {
    const gate = new AgentPauseGate();
    expect(gate.pause()).toBe(true);
    expect(gate.pause()).toBe(false);
    expect(gate.paused).toBe(true);
  });

  it('重复 pause 不刷新暂停起始时刻', async () => {
    const gate = new AgentPauseGate();
    gate.pause();
    const firstAt = gate.pausedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));
    gate.pause();
    expect(gate.pausedAt).toBe(firstAt);
  });

  it('未暂停时 pausedAt 为 undefined', () => {
    const gate = new AgentPauseGate();
    expect(gate.pausedAt).toBeUndefined();
    expect(gate.paused).toBe(false);
  });

  it('resume 返回本次暂停时长（毫秒）', async () => {
    const gate = new AgentPauseGate();
    gate.pause();
    await new Promise((resolve) => setTimeout(resolve, 12));
    const duration = gate.resume();
    expect(typeof duration).toBe('number');
    expect(duration).toBeGreaterThanOrEqual(10);
    expect(gate.paused).toBe(false);
  });

  it('未暂停时 resume 返回 undefined', () => {
    const gate = new AgentPauseGate();
    expect(gate.resume()).toBeUndefined();
  });

  it('resume 后可再次 pause 且时长独立累计', async () => {
    const gate = new AgentPauseGate();
    gate.pause();
    await new Promise((resolve) => setTimeout(resolve, 6));
    const first = gate.resume();
    gate.pause();
    await new Promise((resolve) => setTimeout(resolve, 6));
    const second = gate.resume();
    expect(first).toBeGreaterThanOrEqual(4);
    expect(second).toBeGreaterThanOrEqual(4);
  });
});

describe('AgentPauseGate · 订阅通知', () => {
  it('状态跳变时同步通知监听者', () => {
    const gate = new AgentPauseGate();
    const transitions: boolean[] = [];
    gate.subscribe((paused) => transitions.push(paused));
    gate.pause();
    gate.resume();
    expect(transitions).toEqual([true, false]);
  });

  it('退订后不再收到通知', () => {
    const gate = new AgentPauseGate();
    const transitions: boolean[] = [];
    const unsubscribe = gate.subscribe((paused) => transitions.push(paused));
    unsubscribe();
    gate.pause();
    expect(transitions).toEqual([]);
  });

  it('监听者抛异常不影响门状态', () => {
    const gate = new AgentPauseGate();
    gate.subscribe(() => {
      throw new Error('listener boom');
    });
    expect(gate.pause()).toBe(true);
    expect(gate.paused).toBe(true);
    expect(() => gate.resume()).not.toThrow();
  });
});

describe('AgentPauseGate · 边界驻留', () => {
  it('未暂停时驻留立即返回', async () => {
    const gate = new AgentPauseGate();
    await expect(gate.waitUntilResumed()).resolves.toBeUndefined();
    expect(gate.activeHolds).toBe(0);
  });

  it('暂停中驻留等待 resume 后释放', async () => {
    const gate = new AgentPauseGate();
    gate.pause();
    let released = false;
    const pending = gate.waitUntilResumed().then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(released).toBe(false);
    expect(gate.activeHolds).toBe(1);
    gate.resume();
    await pending;
    expect(released).toBe(true);
    expect(gate.activeHolds).toBe(0);
  });

  it('驻留登记边界与会话标识', async () => {
    const gate = new AgentPauseGate();
    gate.pause();
    const pending = gate.waitUntilResumed({ boundary: 'tool-start', threadId: 'thread-1' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(gate.listHolds()).toEqual([
      { holdId: 1, boundary: 'tool-start', threadId: 'thread-1' },
    ]);
    gate.resume();
    await pending;
    expect(gate.listHolds()).toEqual([]);
  });

  it('同一刻恢复后再暂停时驻留者重新驻留', async () => {
    const gate = new AgentPauseGate();
    gate.pause();
    let released = false;
    const pending = gate.waitUntilResumed().then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    gate.resume();
    gate.pause();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(released).toBe(false);
    gate.resume();
    await pending;
    expect(released).toBe(true);
  });
});

describe('AgentPauseGate · 独立解锁（abort）', () => {
  it('单运行 abort 唤醒该运行驻留但全局门保持暂停', async () => {
    const gate = new AgentPauseGate();
    const controller = new AbortController();
    gate.pause();
    let released = false;
    const pending = gate.waitUntilResumed({ signal: controller.signal }).then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await pending;
    expect(released).toBe(true);
    expect(gate.paused).toBe(true);
  });

  it('abort 一个运行不影响其它运行的驻留', async () => {
    const gate = new AgentPauseGate();
    const controller = new AbortController();
    gate.pause();
    let otherReleased = false;
    const other = gate.waitUntilResumed().then(() => {
      otherReleased = true;
    });
    const aborted = gate.waitUntilResumed({ signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await aborted;
    expect(otherReleased).toBe(false);
    expect(gate.paused).toBe(true);
    gate.resume();
    await other;
    expect(otherReleased).toBe(true);
  });

  it('已中止的信号进入驻留时立即返回', async () => {
    const gate = new AgentPauseGate();
    const controller = new AbortController();
    controller.abort();
    gate.pause();
    await expect(gate.waitUntilResumed({ signal: controller.signal })).resolves.toBeUndefined();
    expect(gate.activeHolds).toBe(0);
  });
});
