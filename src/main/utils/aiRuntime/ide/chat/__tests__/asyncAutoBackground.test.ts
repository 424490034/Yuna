// info 纯函数单测：阈值-超时预算解析 + 结算四方竞速（完成/阈值/中止/steer）
import {
  DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS,
  raceJobSettlement,
  resolveAutoBackgroundWaitMs,
} from '../asyncAutoBackground';

/** 短延时工具（真实计时器，毫秒级用例足够快） */
const delay = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

describe('resolveAutoBackgroundWaitMs', () => {
  it('threshold<=0 时返回 0（立即转后台）', () => {
    expect(resolveAutoBackgroundWaitMs(0, 5000)).toBe(0);
    expect(resolveAutoBackgroundWaitMs(-1, undefined)).toBe(0);
  });

  it('无超时约束时返回阈值本身', () => {
    expect(resolveAutoBackgroundWaitMs(60_000, undefined)).toBe(60_000);
  });

  it('阈值小于超时时返回阈值', () => {
    expect(resolveAutoBackgroundWaitMs(10_000, 60_000)).toBe(10_000);
  });

  it('超时减缓冲小于阈值时返回超时减缓冲（防临界抖动）', () => {
    expect(resolveAutoBackgroundWaitMs(60_000, 10_000)).toBe(9_000);
  });

  it('超时小于缓冲时收敛为 0', () => {
    expect(resolveAutoBackgroundWaitMs(60_000, 500)).toBe(0);
  });

  it('默认前台窗口为 60s（与受跟踪作业统一口径）', () => {
    expect(DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS).toBe(60_000);
  });
});

describe('raceJobSettlement', () => {
  it('工作体先完成时返回其结果', async () => {
    const result = await raceJobSettlement(
      Promise.resolve('done'),
      10_000,
    );
    expect(result).toBe('done');
  });

  it('阈值先到期时返回 running（转后台信号）', async () => {
    const slow = new Promise<string>((resolve) => {
      setTimeout(() => resolve('late'), 500);
    });
    const result = await raceJobSettlement(slow, 20);
    expect(result).toEqual({ kind: 'running' });
  });

  it('调用方中止信号触发时返回 aborted', async () => {
    const controller = new AbortController();
    const slow = new Promise<string>((resolve) => {
      setTimeout(() => resolve('late'), 500);
    });
    const pending = raceJobSettlement(slow, 10_000, controller.signal);
    await delay(10);
    controller.abort();
    expect(await pending).toEqual({ kind: 'aborted' });
  });

  it('已中止信号直接短路返回 aborted（不等待工作体）', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await raceJobSettlement(
      new Promise<string>(() => undefined),
      10_000,
      controller.signal,
    );
    expect(result).toEqual({ kind: 'aborted' });
  });

  it('steer 信号触发时返回 steer', async () => {
    const steerController = new AbortController();
    const slow = new Promise<string>((resolve) => {
      setTimeout(() => resolve('late'), 500);
    });
    const pending = raceJobSettlement(
      slow,
      10_000,
      undefined,
      steerController.signal,
    );
    await delay(10);
    steerController.abort();
    expect(await pending).toEqual({ kind: 'steer' });
  });

  it('先到期的信号胜出（阈值早于中止）', async () => {
    const controller = new AbortController();
    const slow = new Promise<string>((resolve) => {
      setTimeout(() => resolve('late'), 500);
    });
    const pending = raceJobSettlement(slow, 10, controller.signal);
    await delay(50);
    controller.abort();
    expect(await pending).toEqual({ kind: 'running' });
  });
});
