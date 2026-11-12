// info IDE worker 帧分发路由测试：能力工具走独立处理器、常驻套件走上游工厂
// info 上游能力包不在主仓依赖树内，故以虚拟模块替身上游入口

import type { IdeToolWorkerToMainFrame } from '../../protocol';
import { createWorkerRuntime } from '../ideToolWorkerRuntime';

// info 上游引擎包替身（仅提供 worker 运行时实际调用的面）
jest.mock(
  '@oh-my-pi/pi-ai',
  () => ({ toolWireSchema: () => ({ type: 'object', properties: {} }) }),
  { virtual: true },
);

// info 桌面会话承载依赖上游监督器（独立 worker 进程），主仓依赖树不含该包：以内核替身驱动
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

jest.mock(
  '@oh-my-pi/pi-coding-agent',
  () => ({
    BUILTIN_TOOLS: {
      read: () => ({
        name: 'read',
        description: 'read tool',
        parameters: {},
        execute: async () => ({ content: [{ type: 'text', text: 'read-ok' }] }),
      }),
    },
    HIDDEN_TOOLS: {},
    Settings: { isolated: () => ({ __isolated: true }) },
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

/** 等待运行时异步处理完成（帧处理为 fire-and-forget） */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('IDE worker 帧分发', () => {
  const originalBun = (globalThis as { Bun?: unknown }).Bun;

  beforeAll(() => {
    (globalThis as { Bun?: unknown }).Bun = { version: 'test-bun' };
  });

  afterAll(() => {
    (globalThis as { Bun?: unknown }).Bun = originalBun;
  });

  it('握手工具清单含能力工具', () => {
    const runtime = createWorkerRuntime(() => undefined);
    const tools = runtime.readyTools();
    expect(tools).toContain('browser');
    expect(tools).toContain('computer');
    expect(tools).toContain('read');
  });

  it('能力工具名走能力处理器', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({
      op: 'call',
      id: 1,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'browser',
      params: { action: 'tabs' },
    });
    await flush();
    expect(frames).toHaveLength(1);
    const frame = frames[0] as { type: string; result: { content: { text: string }[] } };
    expect(frame.type).toBe('ok');
    expect(frame.result.content[0].text).toBe('browser-ok');
  });

  it('电脑操作能力名走能力处理器', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({
      op: 'call',
      id: 2,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'computer',
      params: { action: 'capabilities' },
    });
    await flush();
    const frame = frames[0] as { type: string; result: { content: { text: string }[] } };
    expect(frame.result.content[0].text).toBe('computer-ok');
  });

  it('常驻套件工具仍走上游工厂', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({
      op: 'call',
      id: 3,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'read',
      params: { path: 'a.txt' },
    });
    await flush();
    const frame = frames[0] as { type: string; result: { content: { text: string }[] } };
    expect(frame.result.content[0].text).toBe('read-ok');
  });

  it('能力工具 describe 返回描述与参数 schema', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({ op: 'describe', id: 4, tool: 'browser' });
    await flush();
    const frame = frames[0] as {
      type: string;
      result: { description: string; parameters: { required: string[] } };
    };
    expect(frame.type).toBe('ok');
    expect(frame.result.description.length).toBeGreaterThan(20);
    expect(frame.result.parameters.required).toEqual(['action']);
  });

  it('未知工具名回 UNKNOWN_TOOL', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({
      op: 'call',
      id: 5,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'nope_tool' as never,
      params: {},
    });
    await flush();
    const frame = frames[0] as { type: string; code: string };
    expect(frame.type).toBe('error');
    expect(frame.code).toBe('UNKNOWN_TOOL');
  });

  it('dispose 帧释放会话', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({ op: 'dispose', id: 6, sessionKey: 's1' });
    await flush();
    const frame = frames[0] as { type: string; result: { disposed: string } };
    expect(frame.result.disposed).toBe('s1');
  });
});
