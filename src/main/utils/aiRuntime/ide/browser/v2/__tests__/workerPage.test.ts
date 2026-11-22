/**
 * @jest-environment node
 */
// info Browser Relay v2 临时页面与页面截图 worker 测试：标签清理、截图与 RPC 分发

import { loadWorker } from './helpers/browserRelaySandbox';

describe('Browser Relay v2 临时页面与页面截图 worker', () => {
  it('临时页面无论成败都关闭标签', async () => {
    const { sandbox } = loadWorker();
    const removed: number[] = [];
    const chromeApi = {
      tabs: {
        create: async (options: { url: string }) => ({ id: 77, url: options.url }),
        get: async () => ({ id: 77, status: 'complete', url: 'https://scratch.example' }),
        remove: async (tabId: number) => {
          removed.push(tabId);
        },
      },
    };
    const url = await sandbox.YunaRelay.scratchPage.withScratchPage(
      chromeApi,
      { url: 'https://scratch.example' },
      async (page) => page.url,
    );
    expect(url).toBe('https://scratch.example');
    await expect(
      sandbox.YunaRelay.scratchPage.withScratchPage(chromeApi, { url: 'https://x' }, async () => {
        throw new Error('任务失败');
      }),
    ).rejects.toThrow('任务失败');
    expect(removed).toEqual([77, 77]);
  });

  it('页面截图在临时标签中抓取并分离调试器', async () => {
    const { sandbox } = loadWorker();
    const calls: string[] = [];
    const chromeApi = {
      tabs: {
        create: async (options: { url: string }) => ({ id: 9, url: options.url }),
        get: async () => ({ id: 9, status: 'complete', url: 'https://shot.example' }),
        remove: async () => undefined,
      },
      debugger: {
        attach: async () => {
          calls.push('attach');
        },
        detach: async () => {
          calls.push('detach');
        },
        sendCommand: async (_target: unknown, method: string) => {
          calls.push(method);
          return method === 'Page.captureScreenshot' ? { data: 'AA==' } : {};
        },
      },
    };
    const shot = await sandbox.YunaRelay.pageShot.capturePageShot(chromeApi, {
      url: 'https://shot.example',
      viewport: { width: 5000, height: 300 },
    });
    expect(shot).toEqual({
      tabId: 9,
      url: 'https://shot.example',
      mimeType: 'image/png',
      data: 'AA==',
    });
    expect(calls).toEqual([
      'attach',
      'Page.enable',
      'Emulation.setDeviceMetricsOverride',
      'Page.captureScreenshot',
      'detach',
    ]);
    expect(sandbox.YunaRelay.pageShot.normalizeViewport({ width: 5000, height: 300 })).toEqual({
      width: sandbox.YunaRelay.pageShot.MAX_VIEWPORT_EDGE,
      height: 300,
    });
    expect(sandbox.YunaRelay.pageShot.normalizeViewport({ width: 0, height: 1 })).toBeNull();
  });

  it('relay 分发下拉选项与页面截图 RPC', async () => {
    const { sandbox } = loadWorker();
    const debuggerApi = sandbox.chrome.debugger as {
      sendCommand: (target: unknown, method: string) => Promise<unknown>;
    };
    debuggerApi.sendCommand = async (_target, method) =>
      method === 'Runtime.evaluate' ? { result: { value: { selected: ['x'] } } } : { data: 'AA==' };
    await expect(
      sandbox.YunaRelay.relayRpc.runRelayRpc({
        op: 'selectOptions',
        tabId: 3,
        selector: '#x',
        choices: ['x'],
      }),
    ).resolves.toEqual(['x']);
    await expect(
      sandbox.YunaRelay.relayRpc.runRelayRpc({ op: 'pageShot', url: 'https://x' }),
    ).resolves.toEqual({
      tabId: 42,
      url: 'https://example.com',
      mimeType: 'image/png',
      data: 'AA==',
    });
  });
});
