/**
 * @jest-environment node
 */

import {
  BrowserReadTimeoutError,
  BrowserUnresponsiveError,
  remainingBrowserReadMs,
  runWithBrowserReadBudget,
} from '../browserReadBudget';
import {
  clearBrowserTargetQuarantine,
  isBrowserTargetQuarantined,
  runBrowserQuickRead,
} from '../browserQuickRead';

/** 等待指定毫秒 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 永不结算的 promise */
function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

describe('browserReadBudget 共享剩余预算', () => {
  it('同一次运行内的读取只消费同一截止时间，不会重新起算', async () => {
    await runWithBrowserReadBudget(1_000, async () => {
      const first = remainingBrowserReadMs();
      expect(first).toBeGreaterThan(900);
      await delay(30);
      const second = remainingBrowserReadMs();
      await delay(30);
      const third = remainingBrowserReadMs();
      expect(second).toBeLessThan(first);
      expect(third).toBeLessThan(second);
    });
  });

  it('无执行域时返回默认预算', () => {
    expect(remainingBrowserReadMs(123)).toBe(123);
  });

  it('嵌套读取沿用外层剩余预算', async () => {
    await runWithBrowserReadBudget(1_000, async () => {
      await delay(20);
      const outer = remainingBrowserReadMs();
      const inner = await runBrowserQuickRead({
        label: 'observe',
        target: {},
        read: async () => remainingBrowserReadMs(),
        probe: async () => true,
        failFastMs: 500,
        probeTimeoutMs: 80,
      });
      expect(inner).toBeLessThanOrEqual(outer);
      expect(inner).toBeGreaterThan(0);
    });
  });
});

describe('browserReadBudget 卡死页面快速失败', () => {
  it('三秒判定期内独立探针也卡住时返回 unresponsive 并隔离目标', async () => {
    const target = {};
    const started = Date.now();
    await expect(
      runBrowserQuickRead({
        label: 'observe',
        target,
        read: () => never<string>(),
        probe: () => never<unknown>(),
        failFastMs: 30,
        probeTimeoutMs: 20,
      }),
    ).rejects.toBeInstanceOf(BrowserUnresponsiveError);
    expect(Date.now() - started).toBeLessThan(500);
    expect(isBrowserTargetQuarantined(target)).toBe(true);
    // info 已隔离目标再次读取直接失败，不再空等
    await expect(
      runBrowserQuickRead({
        label: 'observe',
        target,
        read: async () => 'late',
        probe: async () => true,
        failFastMs: 30,
        probeTimeoutMs: 20,
      }),
    ).rejects.toMatchObject({ kind: 'unresponsive' });
  });

  it('页面仍应答时慢读取不被误杀', async () => {
    const result = await runBrowserQuickRead({
      label: 'screenshot',
      target: {},
      read: async () => {
        await delay(80);
        return 'ok';
      },
      probe: async () => true,
      failFastMs: 20,
      probeTimeoutMs: 50,
    });
    expect(result).toBe('ok');
  });

  it('预算耗尽时快速失败并给出恢复指引', async () => {
    await runWithBrowserReadBudget(1, async () => {
      await delay(5);
      const error = await runBrowserQuickRead({
        label: 'observe',
        target: {},
        read: async () => 'late',
        probe: async () => true,
      }).catch((err: unknown) => err);
      expect(error).toBeInstanceOf(BrowserUnresponsiveError);
      expect((error as Error).message).toContain('reload');
      expect((error as Error).message).toContain('navigate');
    });
  });

  it('reload/goto 清理隔离后恢复读取', async () => {
    const target = {};
    await expect(
      runBrowserQuickRead({
        label: 'observe',
        target,
        read: () => never<string>(),
        probe: () => never<unknown>(),
        failFastMs: 20,
        probeTimeoutMs: 10,
      }),
    ).rejects.toBeInstanceOf(BrowserUnresponsiveError);
    expect(isBrowserTargetQuarantined(target)).toBe(true);
    clearBrowserTargetQuarantine(target);
    const result = await runBrowserQuickRead({
      label: 'observe',
      target,
      read: async () => 'recovered',
      probe: async () => true,
      failFastMs: 100,
      probeTimeoutMs: 50,
    });
    expect(result).toBe('recovered');
  });
});

describe('browserReadBudget 取消与超时不泄漏', () => {
  it('读取完成会清理探针计时器且不残留隔离', async () => {
    const target = {};
    await runBrowserQuickRead({
      label: 'observe',
      target,
      read: async () => 'ok',
      probe: () => never<unknown>(),
      failFastMs: 20,
      probeTimeoutMs: 10,
    });
    await delay(40);
    expect(isBrowserTargetQuarantined(target)).toBe(false);
  });

  it('withBrowserReadTimeout 超时抛出可识别错误', async () => {
    await expect(
      runWithBrowserReadBudget(1_000, async () => {
        const { withBrowserReadTimeout } = await import('../browserReadBudget');
        return await withBrowserReadTimeout(never<string>(), 20, 'browser read');
      }),
    ).rejects.toBeInstanceOf(BrowserReadTimeoutError);
  });
});
