// info IDE worker 能力工具专项测试：describe 静态契约、活跃模型实时生效与释放兜底
// info 上游能力包不在主仓依赖树内，故以虚拟模块替身上游入口

import {
  BROWSER_CAPABILITY_DESCRIPTION,
  COMPUTER_CAPABILITY_DESCRIPTION,
} from '../../capabilityToolCatalog';
import type { IdeToolWorkerToMainFrame } from '../../protocol';
import { createWorkerRuntime } from '../ideToolWorkerRuntime';

/** 上游监督器替身状态（惰性单例：避免模块求值顺序依赖） */
interface MockSupervisorState {
  /** 已构造实例数（describe 帧不得构造桌面控制器） */
  instances: number;
  /** 关闭是否失败（模拟释放路径拒绝） */
  failClose: boolean;
}

/** 取上游监督器替身状态（惰性单例） */
function mockSupervisorState(): MockSupervisorState {
  const scope = globalThis as { __mockSupervisorState?: MockSupervisorState };
  scope.__mockSupervisorState ??= { instances: 0, failClose: false };
  return scope.__mockSupervisorState;
}

/** 外置浏览器能力工厂替身状态（惰性单例） */
interface MockBrowserState {
  /** 能力工厂调用次数（describe 帧不得构造能力处理器） */
  calls: number;
}

/** 取外置浏览器能力工厂替身状态（惰性单例） */
function mockBrowserState(): MockBrowserState {
  const scope = globalThis as { __mockBrowserState?: MockBrowserState };
  scope.__mockBrowserState ??= { calls: 0 };
  return scope.__mockBrowserState;
}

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
      constructor() {
        mockSupervisorState().instances += 1;
      }
      async run() {
        return { displays: [], returnValue: 1, screenshots: [] };
      }
      async capabilities() {
        return { backend: 'test' };
      }
      async close() {
        if (mockSupervisorState().failClose) {
          throw new Error('桌面会话释放失败');
        }
      }
    },
  }),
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

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/browser',
  () => ({
    createBrowserPrelude: () => {
      mockBrowserState().calls += 1;
      return {
        name: 'browser',
        invoke: async (
          _params: unknown,
          context: { session: { getActiveModelString?: () => string | undefined } },
        ) => ({
          content: [{ type: 'text', text: 'browser-ok' }],
          details: { activeModel: context.session.getActiveModelString?.() ?? null },
        }),
      };
    },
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

describe('IDE worker 能力工具行为', () => {
  const originalBun = (globalThis as { Bun?: unknown }).Bun;

  beforeAll(() => {
    (globalThis as { Bun?: unknown }).Bun = { version: 'test-bun' };
  });

  afterAll(() => {
    (globalThis as { Bun?: unknown }).Bun = originalBun;
  });

  it('能力工具 describe 不构造能力处理器（静态契约直出）', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    const browserCallsBefore = mockBrowserState().calls;
    const supervisorInstancesBefore = mockSupervisorState().instances;
    runtime.dispatch({ op: 'describe', id: 20, tool: 'browser' });
    runtime.dispatch({ op: 'describe', id: 21, tool: 'computer' });
    await flush();
    expect(frames).toHaveLength(2);
    const browserFrame = frames[0] as {
      result: { description: string; parameters: { required: string[] } };
    };
    const computerFrame = frames[1] as {
      result: { description: string; parameters: { required: string[] } };
    };
    expect(browserFrame.result.description).toBe(BROWSER_CAPABILITY_DESCRIPTION);
    expect(browserFrame.result.parameters.required).toEqual(['action']);
    expect(computerFrame.result.description).toBe(COMPUTER_CAPABILITY_DESCRIPTION);
    expect(computerFrame.result.parameters.required).toEqual(['action']);
    // info describe 只取静态契约：不得构造能力处理器（桌面控制器等资源会被遗弃泄漏）
    expect(mockBrowserState().calls).toBe(browserCallsBefore);
    expect(mockSupervisorState().instances).toBe(supervisorInstancesBefore);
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

  it('释放能力资源失败被兜底（写诊断日志且不中断会话释放）', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    runtime.dispatch({
      op: 'call',
      id: 40,
      sessionKey: 's-release',
      cwd: process.cwd(),
      tool: 'computer',
      params: { action: 'capabilities' },
    });
    await flush();
    mockSupervisorState().failClose = true;
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    runtime.dispatch({ op: 'dispose', id: 41, sessionKey: 's-release' });
    await flush();
    await flush();
    const written = stderrSpy.mock.calls.map((call) => String(call[0])).join('');
    stderrSpy.mockRestore();
    mockSupervisorState().failClose = false;
    expect(written).toContain('[ide-tool-worker]');
    expect(written).toContain('桌面会话释放失败');
  });
});
