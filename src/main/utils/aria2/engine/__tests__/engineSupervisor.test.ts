import { EngineSupervisor } from '../engineSupervisor';

/** 等待微任务 */
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe('EngineSupervisor', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('状态机按 starting/ready/stopped 迁移', () => {
    const states: string[] = [];
    const supervisor = new EngineSupervisor({
      restart: jest.fn(async () => true),
      onStateChange: (state) => states.push(state),
    });

    supervisor.markStarting();
    expect(supervisor.getState()).toBe('starting');
    supervisor.markReady();
    expect(supervisor.getState()).toBe('ready');
    supervisor.markStopped();
    expect(supervisor.getState()).toBe('stopped');
    expect(states).toEqual(['starting', 'ready', 'stopped']);
  });

  it('按指数退避重启并受最大退避限制', async () => {
    const restart = jest.fn(async () => false);
    const supervisor = new EngineSupervisor({
      restart,
      now: () => 0,
      baseDelayMs: 20000,
      maxDelayMs: 30000,
      maxRestarts: 3,
    });
    supervisor.markReady();

    supervisor.handleUnexpectedExit();
    jest.advanceTimersByTime(19999);
    await flush();
    expect(restart).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await flush();
    expect(restart).toHaveBeenCalledTimes(1);

    // 下一次退避被最大退避截断为 30 秒
    jest.advanceTimersByTime(29999);
    await flush();
    expect(restart).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await flush();
    expect(restart).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(30000);
    await flush();
    expect(restart).toHaveBeenCalledTimes(3);
    jest.advanceTimersByTime(30000);
    await flush();
    expect(restart).toHaveBeenCalledTimes(3);
    expect(supervisor.getState()).toBe('failed');
  });

  it('重启成功后就绪并重置尝试次数', async () => {
    const restart = jest.fn(async () => true);
    const supervisor = new EngineSupervisor({
      restart,
      now: () => 0,
    });
    supervisor.markReady();

    supervisor.handleUnexpectedExit();
    jest.advanceTimersByTime(1000);
    await flush();

    expect(restart).toHaveBeenCalledTimes(1);
    expect(supervisor.getState()).toBe('ready');
    expect(supervisor.getRestartAttempts()).toBe(0);
  });

  it('重启次数耗尽后进入失败状态且不再重启', async () => {
    const onExhausted = jest.fn();
    const restart = jest.fn(async () => false);
    const supervisor = new EngineSupervisor({
      restart,
      now: () => 0,
      maxRestarts: 2,
      onExhausted,
    });
    supervisor.markReady();

    supervisor.handleUnexpectedExit();
    for (let index = 0; index < 6; index += 1) {
      // 依次推进到下一次退避
      // eslint-disable-next-line no-await-in-loop
      jest.advanceTimersByTime(30000);
      // eslint-disable-next-line no-await-in-loop
      await flush();
    }

    expect(supervisor.getState()).toBe('failed');
    expect(onExhausted).toHaveBeenCalledWith(2);
    expect(restart).toHaveBeenCalledTimes(2);
  });

  it('快速连续崩溃时逐步升级退避', async () => {
    let now = 100000;
    const restart = jest.fn(async () => true);
    const supervisor = new EngineSupervisor({
      restart,
      now: () => now,
      stableResetMs: 30000,
    });
    supervisor.markReady();

    // 首次快速崩溃按基础退避
    now = 100100;
    supervisor.handleUnexpectedExit();
    jest.advanceTimersByTime(1000);
    await flush();
    expect(restart).toHaveBeenCalledTimes(1);

    // 第二次快速崩溃退避升级到 2 秒
    now = 100200;
    supervisor.handleUnexpectedExit();
    jest.advanceTimersByTime(1000);
    await flush();
    expect(restart).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1000);
    await flush();
    expect(restart).toHaveBeenCalledTimes(2);
  });

  it('停止后清理定时器且不再重启', async () => {
    const restart = jest.fn(async () => true);
    const supervisor = new EngineSupervisor({
      restart,
      now: () => 0,
    });
    supervisor.markReady();
    supervisor.handleUnexpectedExit();
    supervisor.markStopped();

    jest.advanceTimersByTime(60000);
    await flush();

    expect(restart).not.toHaveBeenCalled();
    expect(supervisor.getState()).toBe('stopped');
  });
});
