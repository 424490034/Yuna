/**
 * @jest-environment node
 */
// info Playwright 快速读预算测试：observe/screenshot 共享预算，卡死页快速失败，导航恢复

const ensureMock = jest.fn();
jest.mock('../browserEnsure', () => ({
  ensureYunaBrowserWindowReady: (hostKey: string, opts?: unknown) => ensureMock(hostKey, opts),
  normalizeBrowserSeedUrl: (raw: string) => raw,
}));

const acquireMock = jest.fn();
const statusMock = jest.fn(async () => ({ enabled: true, connected: true, port: 9222 }));
jest.mock('../playwrightBridge', () => ({
  acquirePageForHost: (ref: unknown, opts?: unknown) => acquireMock(ref, opts),
  getPlaywrightStatus: () => statusMock(),
}));

import {
  clearBrowserTargetQuarantine,
  isBrowserTargetQuarantined,
  quarantineBrowserTarget,
} from '../browserQuickRead';
import { executePlaywrightTool } from '../playwrightTool';

/** 工具上下文 */
const ctx = { hostKey: 'host-1', workspaceRoot: null };

/** 永不结算的 promise */
function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

/** 构造可控 Playwright Page 替身 */
function makePage() {
  let hangObserve = false;
  let hangProbe = false;
  const screenshotCalls: Array<{ timeout?: number }> = [];
  const page: Record<string, unknown> = {
    url: () => 'https://example.com/',
    title: async () => 'Example',
    goto: jest.fn(async () => ({ status: () => 200 })),
    reload: jest.fn(async () => ({ status: () => 200 })),
    evaluate: async () => {
      if (hangProbe) {
        return await never<unknown>();
      }
      return true;
    },
    context: () => ({
      newCDPSession: async () => {
        if (hangObserve) {
          return await never<unknown>();
        }
        return {
          send: async () => ({ nodes: [] }),
          detach: async () => undefined,
        };
      },
    }),
    screenshot: jest.fn(async (options: { timeout?: number }) => {
      screenshotCalls.push(options);
      return Buffer.from('png');
    }),
    on: () => page,
    once: () => page,
    off: () => page,
  };
  return {
    page: page as never,
    calls: screenshotCalls,
    setHangObserve: (value: boolean) => {
      hangObserve = value;
    },
    setHangProbe: (value: boolean) => {
      hangProbe = value;
    },
  };
}

/** 调用工具并返回结果 */
function runPage(args: Record<string, unknown>) {
  return executePlaywrightTool({ id: 'p', name: 'playwright', arguments: args }, ctx);
}

describe('playwright 快速读共享预算', () => {
  beforeEach(() => {
    ensureMock.mockReset();
    acquireMock.mockReset();
    statusMock.mockClear();
    ensureMock.mockResolvedValue({ ok: true, opened: false });
  });

  it('卡死页面 observe 在判定期后返回 unresponsive 与恢复指引', async () => {
    const fake = makePage();
    fake.setHangObserve(true);
    fake.setHangProbe(true);
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });

    const started = Date.now();
    const result = await runPage({ action: 'snapshot' });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('unresponsive');
    expect(result.content).toContain('reload');
    expect(result.content).toContain('navigate');
    expect(Date.now() - started).toBeLessThan(6_000);
    expect(isBrowserTargetQuarantined(fake.page as object)).toBe(true);
  }, 15_000);

  it('navigate 后隔离清除，observe 恢复', async () => {
    const fake = makePage();
    fake.setHangObserve(true);
    fake.setHangProbe(true);
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });

    await runPage({ action: 'snapshot' });
    expect(isBrowserTargetQuarantined(fake.page as object)).toBe(true);

    fake.setHangObserve(false);
    fake.setHangProbe(false);
    const navigated = await runPage({ action: 'navigate', url: 'example.com' });
    expect(navigated.isError).toBe(false);
    expect(isBrowserTargetQuarantined(fake.page as object)).toBe(false);

    const observed = await runPage({ action: 'snapshot' });
    expect(observed.isError).toBe(false);
    expect(observed.content).toContain('empty accessibility tree');
  }, 15_000);

  it('reload 后隔离清除，observe 恢复', async () => {
    const fake = makePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });

    quarantineBrowserTarget(fake.page as object, 'unresponsive: previous observe');
    const reloaded = await runPage({ action: 'reload' });
    expect(reloaded.isError).toBe(false);
    expect(isBrowserTargetQuarantined(fake.page as object)).toBe(false);

    const observed = await runPage({ action: 'snapshot' });
    expect(observed.isError).toBe(false);
    clearBrowserTargetQuarantine(fake.page as object);
  });

  it('screenshot 使用共享剩余预算作为自身超时', async () => {
    const fake = makePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });

    const result = await runPage({
      action: 'screenshot',
      timeout_ms: 5_000,
      file_path: '.yuna/test-shot.png',
    });
    expect(result.isError).toBe(false);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.timeout).toBeGreaterThan(0);
    expect(fake.calls[0]?.timeout).toBeLessThanOrEqual(5_000);
  });
});
