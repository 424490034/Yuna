/**
 * @jest-environment node
 */
// info 调试器归属探测：只用探针确认属于本扩展的附加，过滤其它调试器占据的标签

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 归属模块接口 */
interface DebuggerOwnership {
  ownedDebuggerTabs(
    targets: Array<{ attached: boolean; tabId?: number }>,
    probe: (tabId: number) => Promise<unknown>,
  ): Promise<number[]>;
  isAttachableByUs(tabId: number): Promise<boolean>;
}

/** chrome 调试器桩 */
interface ChromeDebuggerStub {
  getTargets(): Promise<Array<{ attached: boolean; tabId?: number }>>;
  sendCommand(target: { tabId: number }, method: string): Promise<unknown>;
}

/** 在隔离上下文加载 debugger-ownership.js */
function loadOwnership(chromeDebugger: ChromeDebuggerStub): DebuggerOwnership {
  const file = path.join(__dirname, '..', 'debugger-ownership.js');
  const code = readFileSync(file, 'utf8');
  const context: Record<string, unknown> = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Number,
    chrome: { debugger: chromeDebugger },
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = context.YunaRelay as { debuggerOwnership: DebuggerOwnership };
  return relay.debuggerOwnership;
}

/** 构造默认桩 */
function stubDebugger(overrides: Partial<ChromeDebuggerStub> = {}): ChromeDebuggerStub {
  return {
    getTargets: async () => [],
    sendCommand: async () => ({}),
    ...overrides,
  };
}

describe('browser-relay 调试器归属探测', () => {
  it('只保留已附加且探针成功的标签', async () => {
    const module = loadOwnership(stubDebugger());
    const probe = jest.fn(async (tabId: number) => {
      if (tabId === 2) {
        throw new Error('not attached by us');
      }
      return {};
    });
    const owned = await module.ownedDebuggerTabs(
      [
        { attached: true, tabId: 1 },
        { attached: true, tabId: 2 },
        { attached: false, tabId: 3 },
        { attached: true },
      ],
      probe,
    );
    expect(owned).toEqual([1]);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('未被附加的标签可直接附加', async () => {
    const module = loadOwnership(
      stubDebugger({
        getTargets: async () => [{ attached: false, tabId: 5 }],
      }),
    );
    await expect(module.isAttachableByUs(5)).resolves.toBe(true);
  });

  it('已被本扩展附加的标签可继续接管', async () => {
    const module = loadOwnership(
      stubDebugger({
        getTargets: async () => [{ attached: true, tabId: 5 }],
        sendCommand: async () => ({ targetInfo: {} }),
      }),
    );
    await expect(module.isAttachableByUs(5)).resolves.toBe(true);
  });

  it('已被其它调试器附加的标签不可接管', async () => {
    const module = loadOwnership(
      stubDebugger({
        getTargets: async () => [{ attached: true, tabId: 5 }],
        sendCommand: async () => {
          throw new Error('Cannot access a chrome-extension:// URL of different extension');
        },
      }),
    );
    await expect(module.isAttachableByUs(5)).resolves.toBe(false);
  });
});
