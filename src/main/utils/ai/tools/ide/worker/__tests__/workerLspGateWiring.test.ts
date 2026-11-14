// info IDE worker 会话 LSP 开关接线测试：overrides 是唯一真相源，同时驱动会话 enableLsp 与 lsp.* 隔离设置
// info 上游内核包不在主仓依赖树内，故以虚拟模块替身上游入口

const mockCapturedSessions: { enableLsp?: boolean }[] = [];
const mockIsolatedOverrides: Record<string, unknown>[] = [];

jest.mock(
  '@oh-my-pi/pi-ai',
  () => ({ toolWireSchema: () => ({ type: 'object', properties: {} }) }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent',
  () => ({
    BUILTIN_TOOLS: {
      read: async (session: { enableLsp?: boolean }) => {
        mockCapturedSessions.push(session);
        return {
          name: 'read',
          description: 'read tool',
          parameters: {},
          execute: async () => ({ content: [{ type: 'text', text: 'read-ok' }] }),
        };
      },
    },
    HIDDEN_TOOLS: {},
    Settings: {
      isolated: (overrides: Record<string, unknown>) => {
        mockIsolatedOverrides.push(overrides);
        return { __isolated: overrides };
      },
    },
    VERSION: 'test-version',
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/async',
  () => ({
    AsyncJobManager: class {
      registerDeliverySink() {
        return () => undefined;
      }
      async dispose() {
        return true;
      }
    },
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/browser',
  () => ({
    createBrowserPrelude: () => ({
      name: 'browser',
      invoke: async () => ({ content: [{ type: 'text', text: 'browser-ok' }] }),
    }),
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer',
  () => ({
    createComputerPrelude: () => ({
      name: 'computer',
      invoke: async () => ({ content: [{ type: 'text', text: 'computer-ok' }] }),
    }),
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer/supervisor',
  () => ({
    ComputerSupervisor: class {
      async run() {
        return { displays: [], returnValue: 1, screenshots: [] };
      }
      async capabilities() {
        return { backend: 'test' };
      }
      async close() {}
    },
  }),
  { virtual: true },
);

import { createWorkerRuntime } from '../ideToolWorkerRuntime';

/** 等待运行时异步处理完成（帧处理为 fire-and-forget） */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  mockCapturedSessions.length = 0;
  mockIsolatedOverrides.length = 0;
});

// info enabled=false：会话层同步关闭 omp 写/编辑直写开关
describe('会话 LSP 开关接线', () => {
  it('enabled=false 时会话 enableLsp 为 false 且隔离设置带 lsp.enabled', async () => {
    const runtime = createWorkerRuntime(
      () => undefined,
      () => ({ enabled: false, formatOnWrite: true }),
    );
    runtime.dispatch({
      op: 'call',
      id: 1,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'read',
      params: {},
    });
    await flush();
    expect(mockCapturedSessions[0]?.enableLsp).toBe(false);
    expect(mockIsolatedOverrides[0]).toMatchObject({
      'lsp.enabled': false,
      'lsp.formatOnWrite': true,
    });
  });

  it('未配置 overrides 时开启（保持内核默认）', async () => {
    const runtime = createWorkerRuntime(() => undefined);
    runtime.dispatch({
      op: 'call',
      id: 2,
      sessionKey: 's2',
      cwd: process.cwd(),
      tool: 'read',
      params: {},
    });
    await flush();
    expect(mockCapturedSessions[0]?.enableLsp).toBe(true);
    expect(mockIsolatedOverrides[0]).not.toHaveProperty('lsp.enabled');
    expect(mockIsolatedOverrides[0]).not.toHaveProperty('lsp.formatOnWrite');
  });

  it('enabled=true 时开启', async () => {
    const runtime = createWorkerRuntime(
      () => undefined,
      () => ({ enabled: true }),
    );
    runtime.dispatch({
      op: 'call',
      id: 3,
      sessionKey: 's3',
      cwd: process.cwd(),
      tool: 'read',
      params: {},
    });
    await flush();
    expect(mockCapturedSessions[0]?.enableLsp).toBe(true);
  });
});
