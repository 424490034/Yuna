/**
 * 启动空闲闸门单测：覆盖延后放行与取消提前放行。
 */
import {
  createStartupIdleGate,
  STARTUP_IDLE_DELAY_MS,
  waitForStartupIdle,
} from '../startupIdle';

describe('waitForStartupIdle 启动空闲闸门', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('默认在空闲延迟后放行', async () => {
    jest.useFakeTimers();
    const gate = waitForStartupIdle();
    let settled = false;
    void gate.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(STARTUP_IDLE_DELAY_MS);
    await expect(gate).resolves.toBeUndefined();
  });

  it('取消信号触发时立即放行且清理定时器', async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    const gate = waitForStartupIdle(controller.signal, 5_000);
    controller.abort();
    await expect(gate).resolves.toBeUndefined();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('createStartupIdleGate 组合闸门', () => {
  it('窗口可见后追加空闲延迟再放行', async () => {
    jest.useFakeTimers();
    /** 窗口可见放行函数 */
    let releaseVisible: () => void = () => undefined;
    /** 可见闸门 */
    const visibleGate = new Promise<void>((resolve) => {
      releaseVisible = resolve;
    });
    const gate = createStartupIdleGate(visibleGate, 300);
    let settled = false;
    void gate.then(() => {
      settled = true;
    });
    releaseVisible();
    await Promise.resolve();
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(300);
    await expect(gate).resolves.toBeUndefined();
  });
});
