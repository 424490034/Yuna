// info IDE worker 能力工具专项测试：describe 静态契约、活跃模型实时生效与释放兜底
// info 上游能力包不在主仓依赖树内，故以虚拟模块替身上游入口

import { BROWSER_CAPABILITY_DESCRIPTION } from '../../capabilityToolCatalog';
import type { IdeToolWorkerToMainFrame } from '../../protocol';
import { createWorkerRuntime } from '../ideToolWorkerRuntime';

/** 外置浏览器能力工厂替身状态（惰性单例） */
interface MockBrowserState {
  /** 能力工厂调用次数（describe 帧不得构造能力处理器） */
  calls: number;
  /** 已接收调用参数（释放路径断言 close 调用） */
  invokes: unknown[];
}

/** 取外置浏览器能力工厂替身状态（惰性单例） */
function mockBrowserState(): MockBrowserState {
  const scope = globalThis as { __mockBrowserState?: MockBrowserState };
  scope.__mockBrowserState ??= { calls: 0, invokes: [] };
  return scope.__mockBrowserState;
}

// info 上游引擎包替身（仅提供 worker 运行时实际调用的面）
jest.mock(
  '@oh-my-pi/pi-ai',
  () => ({ toolWireSchema: () => ({ type: 'object', properties: {} }) }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent',
  () => ({
    BUILTIN_TOOLS: {},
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

// info 浏览器中继宿主与孤儿回收替身：单测不启动真实中继服务/枚举进程
jest.mock('../browserRelayHost', () => ({
  ensureYunaBrowserRelay: async () => ({ ok: true }),
  probeYunaBrowserRelay: async () => ({ connected: true, endpointUrl: 'http://127.0.0.1:42521' }),
}));

// info relay target 探测替身：能力路由确认外置可用，不发起真实 HTTP 探测
jest.mock('../browserRelayTargetProbe', () => ({
  probeRelayTargets: async () => ({
    drivable: true,
    hasPageTarget: true,
    count: 1,
    targets: [],
  }),
}));

jest.mock('../orphanBrowserReaper', () => ({
  reapOrphanBrowsers: async () => 0,
}));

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

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/browser',
  () => ({
    createBrowserPrelude: () => {
      mockBrowserState().calls += 1;
      return {
        name: 'browser',
        invoke: async (
          params: unknown,
          context: { session: { getActiveModelString?: () => string | undefined } },
        ) => {
          mockBrowserState().invokes.push(params);
          return {
            content: [{ type: 'text', text: 'browser-ok' }],
            details: { activeModel: context.session.getActiveModelString?.() ?? null },
          };
        },
      };
    },
  }),
  { virtual: true },
);

/** 等待运行时异步处理完成（帧处理为 fire-and-forget） */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('IDE worker 能力工具行为', () => {
  const originalBun = (globalThis as { Bun?: unknown }).Bun;

  beforeAll(() => {
    (globalThis as { Bun?: unknown }).Bun = { version: 'test-bun' };
  });

  afterAll(() => {
    (globalThis as { Bun?: unknown }).Bun = originalBun;
  });

  beforeEach(() => {
    mockBrowserState().calls = 0;
    mockBrowserState().invokes.length = 0;
  });

  it('能力工具 describe 不构造能力处理器（静态契约直出）', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    const browserCallsBefore = mockBrowserState().calls;
    runtime.dispatch({ op: 'describe', id: 20, tool: 'browser' });
    await flush();
    expect(frames).toHaveLength(1);
    const browserFrame = frames[0] as {
      result: { description: string; parameters: { required: string[] } };
    };
    expect(browserFrame.result.description).toBe(BROWSER_CAPABILITY_DESCRIPTION);
    expect(browserFrame.result.parameters.required).toEqual(['action']);
    expect(browserFrame.result.description).toContain('HIGHEST-PRIORITY web tool');
    expect(browserFrame.result.description).toContain('NEVER substitute an MCP or plugin browser tool');
    // info describe 只取静态契约：不得构造能力处理器（桌面控制器等资源会被遗弃泄漏）
    expect(mockBrowserState().calls).toBe(browserCallsBefore);
  });

  it('能力工具读到会话当前模型（会话中途切换模型实时生效）', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({
      op: 'call',
      id: 30,
      sessionKey: 's-model',
      cwd: process.cwd(),
      tool: 'browser',
      params: { action: 'tabs' },
      model: 'model-a',
    });
    await flush();
    runtime.dispatch({
      op: 'call',
      id: 31,
      sessionKey: 's-model',
      cwd: process.cwd(),
      tool: 'browser',
      params: { action: 'tabs' },
      model: 'model-b',
    });
    await flush();
    const first = frames[0] as { result: { details: { activeModel: string | null } } };
    const second = frames[1] as { result: { details: { activeModel: string | null } } };
    expect(first.result.details.activeModel).toBe('model-a');
    // info 能力会话与常驻会话共享同一份可变模型状态（不得停留在创建时快照）
    expect(second.result.details.activeModel).toBe('model-b');
  });

  it('dispose 回收会话打开的浏览器标签', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({
      op: 'call',
      id: 40,
      sessionKey: 's-release',
      cwd: process.cwd(),
      tool: 'browser',
      params: { action: 'open', url: 'https://example.com' },
    });
    await flush();
    runtime.dispatch({ op: 'dispose', id: 41, sessionKey: 's-release' });
    await flush();
    await flush();
    const closeCall = mockBrowserState().invokes.find(
      (params) => (params as { action?: string } | null)?.action === 'close',
    );
    expect(closeCall).toBeDefined();
    expect((closeCall as { name?: string }).name).toBe('main');
  });
});
