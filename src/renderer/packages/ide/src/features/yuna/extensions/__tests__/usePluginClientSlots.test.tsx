/**
 * usePluginClientSlots 用例 — 装配复用的治本语义：
 * 插件入口清单（插件集合 + 入口 rev + 声明面）未变的重新装配必须沿用上一代插件实例，
 * 只有清单真正变化才重建；组件卸载才回收贡献。
 */
import { act, renderHook } from '@testing-library/react';

/** 激活层替身（模块工厂内以 mock 前缀变量引用，避开 jest.mock 提升限制） */
const mockActivate = jest.fn();
const mockDeactivate = jest.fn();
const mockDeactivateExcept = jest.fn();

/** 装配代次发号器 */
let mockEpoch = 0;

jest.mock('../pluginSlotActivator', () => ({
  activatePluginClientSlots: (...args: unknown[]) => mockActivate(...args),
  deactivatePluginClientSlots: (...args: unknown[]) => mockDeactivate(...args),
  deactivatePluginClientSlotsExcept: (...args: unknown[]) => mockDeactivateExcept(...args),
  openPluginActivationEpoch: () => {
    mockEpoch += 1;
    return mockEpoch;
  },
}));

jest.mock('../dshRuntime/dshConfigFormsBridge', () => ({
  bindDshConfigFormsShell: jest.fn(),
  registerDshConfigNamespaceAlias: jest.fn(),
}));

jest.mock('../pluginClientLoader', () => ({
  PLUGIN_CLIENT_FETCH_TIMEOUT_MS: 1000,
  putPluginClientSource: jest.fn(),
}));

jest.mock('../../../../config/setupAxios', () => ({ getServePort: () => 15000 }));

import { usePluginClientSlots } from '../usePluginClientSlots';

/** 客户端入口（测试最小面） */
interface TestEntry {
  pluginId: string;
  pluginName: string;
  installDir: string;
  entryUrl: string;
  declaredSlots: string[];
}

/** 构造入口清单 */
function makeEntries(rev: string): TestEntry[] {
  return [
    {
      pluginId: 'user:/plugins/demo',
      pluginName: 'demo',
      installDir: '/plugins/demo',
      entryUrl: `http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fdemo&path=lib%2Fclient.js&rev=${rev}`,
      declaredSlots: [],
    },
  ];
}

/** 平台 shell 替身 */
interface ShellStub {
  invoke: jest.Mock;
  subscribePluginsChanged: jest.Mock;
  subscribeChat: jest.Mock;
}

/** 构造 shell 替身 */
function makeShell(entries: TestEntry[]): ShellStub {
  return {
    invoke: jest.fn(async () => ({ ok: true, entries })),
    subscribePluginsChanged: jest.fn(() => () => undefined),
    subscribeChat: jest.fn(() => () => undefined),
  };
}

/** 让挂起的异步装配推进到完成 */
async function flushAssembly(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** 推进卸载后的延迟回收 */
async function flushRelease(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  mockActivate.mockReset();
  mockActivate.mockImplementation(async () => ({
    ok: true,
    registeredSlots: [],
    unsupportedSlots: [],
  }));
  mockDeactivate.mockReset();
  mockDeactivate.mockImplementation(() => true);
  mockDeactivateExcept.mockReset();
  mockDeactivateExcept.mockImplementation(() => 0);
});

describe('usePluginClientSlots 装配复用', () => {
  it('入口清单未变的重新装配沿用插件实例，不重复激活', async () => {
    const shell = makeShell(makeEntries('rev1'));
    const { rerender, unmount } = renderHook(
      ({ revision }: { revision: number }) => usePluginClientSlots({ shell, revision }),
      { initialProps: { revision: 0 } },
    );
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);

    rerender({ revision: 1 });
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);
    expect(mockDeactivate).not.toHaveBeenCalled();

    unmount();
    await flushRelease();
  });

  it('入口 rev 变化时重建插件贡献', async () => {
    const shell = makeShell(makeEntries('rev1'));
    const { rerender, unmount } = renderHook(
      ({ revision }: { revision: number }) => usePluginClientSlots({ shell, revision }),
      { initialProps: { revision: 0 } },
    );
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);

    shell.invoke.mockResolvedValue({ ok: true, entries: makeEntries('rev2') });
    rerender({ revision: 1 });
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(2);

    unmount();
    await flushRelease();
  });

  it('卸载后回收本代插件贡献', async () => {
    const shell = makeShell(makeEntries('rev9'));
    const { unmount } = renderHook(() => usePluginClientSlots({ shell, revision: 0 }));
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);

    unmount();
    await flushRelease();
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
  });

  it('工作区根变化时先 teardown 旧工作区贡献，再装配新工作区清单', async () => {
    const shell = makeShell(makeEntries('rev1'));
    const { rerender, unmount } = renderHook(
      ({ revision }: { revision: number }) => usePluginClientSlots({ shell, revision }),
      { initialProps: { revision: 0 } },
    );
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);

    shell.invoke.mockResolvedValue({
      ok: true,
      entries: makeEntries('rev1'),
      workspaceRoot: '/workspace-b',
    });
    rerender({ revision: 1 });
    await flushAssembly();
    expect(mockDeactivateExcept).toHaveBeenCalledWith(new Set());
    expect(mockActivate).toHaveBeenCalledTimes(2);

    unmount();
    await flushRelease();
  });

  it('装配成功递增 assembledVersion，清单拉取失败不递增', async () => {
    const shell = makeShell(makeEntries('rev1'));
    const { result, rerender, unmount } = renderHook(
      ({ revision }: { revision: number }) => usePluginClientSlots({ shell, revision }),
      { initialProps: { revision: 0 } },
    );
    await flushAssembly();
    expect(result.current.assembledVersion).toBe(1);

    shell.invoke.mockRejectedValueOnce(new Error('network'));
    rerender({ revision: 1 });
    await flushAssembly();
    expect(result.current.assembledVersion).toBe(1);

    unmount();
    await flushRelease();
  });

  it('清单拉取失败时不回退旧工作区清单，并保留当前已装配状态可回收', async () => {
    const shell = makeShell(makeEntries('rev1'));
    const { rerender, unmount } = renderHook(
      ({ revision }: { revision: number }) => usePluginClientSlots({ shell, revision }),
      { initialProps: { revision: 0 } },
    );
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);

    shell.invoke.mockRejectedValueOnce(new Error('network'));
    rerender({ revision: 1 });
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);
    expect(mockDeactivate).not.toHaveBeenCalled();

    unmount();
    await flushRelease();
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
  });
});
