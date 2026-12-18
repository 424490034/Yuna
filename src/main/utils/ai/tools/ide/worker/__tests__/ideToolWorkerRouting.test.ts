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

// info 内核 LSP overrides 读取器替身：浏览器桥接测试不注入真实 LSP 能力域
const lspOverrides = (): undefined => undefined;

// info browser.relayUrl 设置句柄替身：worker 能力会话构造会引用该设置面
jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/browser/settings',
  () => ({
    cfgBrowserRelayUrl: {
      get: () => undefined,
      override: () => undefined,
    },
  }),
  { virtual: true },
);

// info 浏览器中继探活替身状态（可变，不同用例切换外置可用性）
const mockRelayState = { connected: true, endpointUrl: 'http://127.0.0.1:42521' };

jest.mock('../browserRelayHost', () => ({
  ensureYunaBrowserRelay: async () => ({ ok: true }),
  probeYunaBrowserRelay: async () => ({
    reachable: true,
    running: true,
    connected: mockRelayState.connected,
    endpointUrl: mockRelayState.endpointUrl,
  }),
}));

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
    expect(tools).not.toContain('computer');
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

  it('能力调用透传实时偏好与强制内置标记', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const seen: { signal?: AbortSignal; preferences?: unknown; force?: boolean }[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame), {
      getLspOverrides: lspOverrides,
      createCapabilityTool: (input) => ({
        name: 'browser',
        description: 'test',
        parameters: {},
        invoke: async (_params, signal, preferences) => {
          seen.push({ signal, preferences, force: input.forceBuiltinBrowser });
          return { content: [{ type: 'text', text: 'ok' }], isError: false, outcome: 'success' };
        },
      }),
    });
    runtime.dispatch({
      op: 'call',
      id: 11,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'browser',
      params: { action: 'status' },
      browserPreferences: { relayBrowser: 'edge', useDedicatedProfile: true },
      forceBuiltinBrowser: true,
    });
    await flush();
    expect(seen[0]).toMatchObject({
      preferences: { relayBrowser: 'edge', useDedicatedProfile: true },
      force: true,
    });
    expect(seen[0]?.signal?.aborted).toBe(false);
  });

  it('worker 主机请求等待主进程应答并回包', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame), {
      getLspOverrides: lspOverrides,
      createCapabilityTool: () => ({
        name: 'browser',
        description: 'test',
        parameters: {},
        invoke: async (_params, _signal, _preferences, bridge) => {
          if (!bridge) throw new Error('缺少主机桥');
          const value = await bridge.requestHost('builtin', { action: 'snapshot' });
          return { content: [{ type: 'text', text: String(value) }], isError: false, outcome: 'success' };
        },
      }),
    });
    runtime.dispatch({
      op: 'call',
      id: 12,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'browser',
      params: { action: 'snapshot' },
    });
    await flush();
    const builtinFrame = frames[0] as { type: string; invokeId: string; target: string };
    expect(builtinFrame.type).toBe('host-invoke');
    expect(builtinFrame.target).toBe('builtin');
    runtime.dispatch({ type: 'host-invoke-result', invokeId: builtinFrame.invokeId, ok: true, result: 42 });
    await flush();
    expect(builtinFrame).toBeDefined();
    expect(frames).toHaveLength(2);
    expect(frames[1]).toMatchObject({ type: 'ok', id: 12, result: { content: [{ type: 'text', text: '42' }] } });
  });

  it('worker 主机失败应答转为调用错误', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame), {
      getLspOverrides: lspOverrides,
      createCapabilityTool: () => ({
        name: 'browser',
        description: 'test',
        parameters: {},
        invoke: async (_params, _signal, _preferences, bridge) => {
          if (!bridge) throw new Error('缺少主机桥');
          await bridge.requestHost('cua', { action: 'status' });
          return { content: [], isError: false, outcome: 'success' };
        },
      }),
    });
    runtime.dispatch({
      op: 'call',
      id: 13,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'browser',
      params: {},
    });
    await flush();
    const hostFrame = frames[0] as { type: string; invokeId: string };
    runtime.dispatch({ type: 'host-invoke-result', invokeId: hostFrame.invokeId, ok: false, error: 'cua disabled' });
    await flush();
    expect(frames).toHaveLength(2);
    expect(frames[1]).toMatchObject({ type: 'error', id: 13, code: 'TOOL_ERROR', message: 'cua disabled' });
  });

  it('已下线的电脑操作工具名回 UNKNOWN_TOOL', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({
      op: 'call',
      id: 2,
      sessionKey: 's1',
      cwd: process.cwd(),
      tool: 'computer' as never,
      params: { action: 'capabilities' },
    });
    await flush();
    const frame = frames[0] as { type: string; code: string };
    expect(frame.type).toBe('error');
    expect(frame.code).toBe('UNKNOWN_TOOL');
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
