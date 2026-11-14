// info IDE worker 会话 eval 自动转后台接线测试：Settings.isolated 注入开关/阈值与作业管理器
// info 上游内核不在主仓依赖树内，以虚拟模块替身捕获会话设置与工厂入参

/** 已捕获的会话对象（工厂入参） */
const mockCapturedSessions: {
  settings?: unknown;
  asyncJobManager?: { registerDeliverySink?: unknown };
}[] = [];
/** 已捕获的 Settings.isolated overrides */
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
      read: async (session: (typeof mockCapturedSessions)[number]) => {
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

describe('worker 会话 eval 自动转后台接线', () => {
  it('默认注入开启与 30 秒阈值，并保留 lsp 覆盖', async () => {
    const runtime = createWorkerRuntime(() => undefined, () => ({ enabled: false }));
    runtime.dispatch({
      op: 'call',
      id: 1,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'read',
      params: {},
    });
    await flush();
    expect(mockIsolatedOverrides[0]).toEqual({
      'lsp.enabled': false,
      'eval.autoBackground.enabled': true,
      'eval.autoBackground.thresholdMs': 30_000,
    });
    expect(mockCapturedSessions[0]?.asyncJobManager?.registerDeliverySink).toBeDefined();
  });

  it('yuna 覆盖可调整阈值与开关', async () => {
    const runtime = createWorkerRuntime(
      () => undefined,
      () => undefined,
      () => ({ enabled: false, thresholdMs: 5_000 }),
    );
    runtime.dispatch({
      op: 'call',
      id: 2,
      sessionKey: 's2',
      cwd: process.cwd(),
      tool: 'read',
      params: {},
    });
    await flush();
    expect(mockIsolatedOverrides[0]).toMatchObject({
      'eval.autoBackground.enabled': false,
      'eval.autoBackground.thresholdMs': 5_000,
    });
  });

  it('describe 会话桶同样注入 eval 键且不误开 task.perCallModel', async () => {
    const runtime = createWorkerRuntime(() => undefined);
    runtime.dispatch({ op: 'describe', id: 3, tool: 'read' });
    await flush();
    const overrides = mockIsolatedOverrides[0];
    expect(overrides).toMatchObject({
      'eval.autoBackground.enabled': true,
      'eval.autoBackground.thresholdMs': 30_000,
    });
    expect(overrides).not.toHaveProperty('task.perCallModel');
  });
});
