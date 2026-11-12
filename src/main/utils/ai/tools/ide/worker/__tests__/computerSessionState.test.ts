// info 桌面会话状态机单测：关闭重建、单飞窗口、崩溃上限与成功重置

import {
  COMPUTER_SESSION_DEFAULT_MAX_RESTARTS,
  ComputerSessionStateMachine,
} from '../computerSessionState';

describe('ComputerSessionStateMachine', () => {
  it('初始为空闲，首次取用请求重建', () => {
    const machine = new ComputerSessionStateMachine(2);
    expect(machine.state.phase).toBe('idle');
    expect(machine.beginAcquire()).toEqual({ type: 'rebuild' });
    expect(machine.state.phase).toBe('restarting');
  });

  it('就绪后直接使用', () => {
    const machine = new ComputerSessionStateMachine();
    machine.markReady();
    expect(machine.beginAcquire()).toEqual({ type: 'use' });
  });

  it('重建窗口内并发取用返回重启状态', () => {
    const machine = new ComputerSessionStateMachine();
    machine.beginAcquire();
    expect(machine.beginAcquire()).toEqual({ type: 'restarting' });
  });

  it('关闭后取用触发按需重建，而非永久禁用', () => {
    const machine = new ComputerSessionStateMachine();
    machine.markReady();
    machine.markClosed();
    expect(machine.isClosed()).toBe(true);
    expect(machine.beginAcquire()).toEqual({ type: 'rebuild' });
    machine.markReady();
    expect(machine.isClosed()).toBe(false);
    expect(machine.beginAcquire()).toEqual({ type: 'use' });
  });

  it('关闭状态不被迟到的重建完成覆盖', () => {
    const machine = new ComputerSessionStateMachine();
    machine.beginAcquire();
    machine.markClosed();
    machine.markReady();
    expect(machine.state.phase).toBe('closed');
  });

  it('重建失败回到可重试状态', () => {
    const machine = new ComputerSessionStateMachine();
    machine.beginAcquire();
    machine.markRebuildFailed();
    expect(machine.state.phase).toBe('idle');
    expect(machine.beginAcquire()).toEqual({ type: 'rebuild' });
  });

  it('崩溃次数未超上限时请求重建，超过上限进入失败态', () => {
    const machine = new ComputerSessionStateMachine(2);
    machine.markReady();
    expect(machine.noteCrash()).toMatchObject({ type: 'rebuild', crashes: 1, maxRestarts: 2 });
    machine.markReady();
    expect(machine.noteCrash()).toMatchObject({ type: 'rebuild', crashes: 2, maxRestarts: 2 });
    machine.markReady();
    expect(machine.noteCrash()).toMatchObject({ type: 'failed', crashes: 3, maxRestarts: 2 });
    expect(machine.beginAcquire()).toMatchObject({ type: 'failed', crashes: 3 });
  });

  it('重启窗口内的重复崩溃事件被忽略', () => {
    const machine = new ComputerSessionStateMachine(2);
    machine.markReady();
    machine.noteCrash();
    expect(machine.noteCrash()).toEqual({ type: 'ignore' });
    expect(machine.state.crashes).toBe(1);
  });

  it('成功调用重置连续崩溃计数', () => {
    const machine = new ComputerSessionStateMachine(2);
    machine.markReady();
    machine.noteCrash();
    machine.markReady();
    machine.markInvocationSuccess();
    expect(machine.state.crashes).toBe(0);
  });

  it('关闭重置崩溃计数，开启新的重建周期', () => {
    const machine = new ComputerSessionStateMachine(1);
    machine.markReady();
    machine.noteCrash();
    machine.markClosed();
    expect(machine.state.crashes).toBe(0);
    expect(machine.beginAcquire()).toEqual({ type: 'rebuild' });
  });

  it('默认重建上限为统一常量', () => {
    const machine = new ComputerSessionStateMachine();
    expect(machine.state.maxRestarts).toBe(COMPUTER_SESSION_DEFAULT_MAX_RESTARTS);
  });
});
