/**
 * @jest-environment node
 */
// info browser-relay 浮层/录制注入保护：内部浏览器页面拒绝注入并给出中文提示

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 注入执行记录 */
interface ExecutedScript {
  target: { tabId: number; frameIds?: number[] };
  files: string[];
}

/** chrome 桩 */
interface ChromeStub {
  tabs: {
    get: (tabId: number) => Promise<{ id?: number; url?: string }>;
    sendMessage: (tabId: number, message: unknown, options?: unknown) => Promise<unknown>;
  };
  scripting: {
    executeScript: (input: ExecutedScript) => Promise<void>;
  };
}

/** 浮层宿主接口 */
interface OverlayHost {
  ensureInjected: (tabId: number, kind: 'overlay' | 'teach') => Promise<void>;
}

/** 在隔离上下文加载 overlay-host.js 并返回宿主 */
function loadOverlayHost(stub: ChromeStub): OverlayHost {
  const file = path.join(__dirname, '..', 'worker', 'overlay-host.js');
  const code = readFileSync(file, 'utf8');
  const context: Record<string, unknown> = { chrome: stub, console };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = context.YunaRelay as { overlayHost: OverlayHost };
  return relay.overlayHost;
}

describe('browser-relay overlay-host 注入保护', () => {
  it('chrome:// 内部页面拒绝注入并给出中文提示', async () => {
    const executed: ExecutedScript[] = [];
    const host = loadOverlayHost({
      tabs: {
        get: async () => ({ id: 1, url: 'chrome://extensions/' }),
        sendMessage: async () => {
          throw new Error('not-injected');
        },
      },
      scripting: {
        executeScript: async (input) => {
          executed.push(input);
        },
      },
    });
    await expect(host.ensureInjected(1, 'teach')).rejects.toThrow(/浏览器内部页面（chrome:\/\/）/);
    await expect(host.ensureInjected(1, 'teach')).rejects.toThrow(/切换到普通网页/);
    expect(executed).toHaveLength(0);
  });

  it('devtools:// 与 chrome-extension:// 同样拒绝注入', async () => {
    const urls = ['devtools://devtools/bundled/inspector.html', 'chrome-extension://abc/panel.html'];
    for (const url of urls) {
      const host = loadOverlayHost({
        tabs: {
          get: async () => ({ id: 2, url }),
          sendMessage: async () => {
            throw new Error('not-injected');
          },
        },
        scripting: { executeScript: async () => undefined },
      });
      await expect(host.ensureInjected(2, 'overlay')).rejects.toThrow(/浏览器内部页面/);
    }
  });

  it('普通网页会正常注入录制脚本', async () => {
    const executed: ExecutedScript[] = [];
    const host = loadOverlayHost({
      tabs: {
        get: async () => ({ id: 3, url: 'https://example.com/' }),
        sendMessage: async () => {
          throw new Error('not-injected');
        },
      },
      scripting: {
        executeScript: async (input) => {
          executed.push(input);
        },
      },
    });
    await host.ensureInjected(3, 'teach');
    expect(executed).toHaveLength(1);
    expect(executed[0].target.tabId).toBe(3);
    expect(executed[0].files).toContain('teach/recorder.js');
  });
});
