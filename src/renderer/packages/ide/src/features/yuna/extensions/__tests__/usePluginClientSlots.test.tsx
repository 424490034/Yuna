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
const mockAdopt = jest.fn();

/** 装配代次发号器 */
let mockEpoch = 0;

jest.mock('../pluginSlotActivator', () => ({
  activatePluginClientSlots: (...args: unknown[]) => mockActivate(...args),
  adoptPluginClientSlots: (...args: unknown[]) => mockAdopt(...args),
  deactivatePluginClientSlots: (...args: unknown[]) => mockDeactivate(...args),
  deactivatePluginClientSlotsExcept: (...args: unknown[]) => mockDeactivateExcept(...args),
  openPluginActivationEpoch: () => {
    mockEpoch += 1;
    return mockEpoch;
  },
}));

jest.mock('../../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge', () => ({
  bindDshConfigFormsShell: jest.fn(),
  registerDshConfigNamespaceAlias: jest.fn(),
}));

jest.mock('../pluginClientLoader', () => ({
  PLUGIN_CLIENT_FETCH_TIMEOUT_MS: 1000,
  putPluginClientSource: jest.fn(),
}));

jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({ getServePort: () => 15000 }));

import { usePluginClientSlots } from '../usePluginClientSlots';
import {
  peekSyncedConfigEntry,
  resetSyncedConfigsForTest,
} from '../dshRuntime/syncedConfig';

/** 客户端入口（测试最小面） */
interface TestEntry {
  pluginId: string;
  pluginName: string;
  packageName?: string;
  config?: Record<string, unknown>;
  installDir: string;
  entryUrl: string;
  declaredSlots: string[];
  immediately?: boolean;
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
  resetSyncedConfigsForTest();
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
  mockAdopt.mockReset();
  mockAdopt.mockImplementation(() => true);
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

  it('跨插件激活受限并发：并发数不超过上限且多个插件同时在途', async () => {
    const entries = Array.from({ length: 6 }, (_, index) => ({
      pluginId: `user:/plugins/p${index}`,
      pluginName: `p${index}`,
      installDir: `/plugins/p${index}`,
      entryUrl: `http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fp${index}&path=lib%2Fclient.js`,
      declaredSlots: [],
    }));
    let inFlight = 0;
    let maxInFlight = 0;
    const releases: Array<() => void> = [];
    mockActivate.mockImplementation(
      () =>
        new Promise((resolve) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          releases.push(() => {
            inFlight -= 1;
            resolve({ ok: true, registeredSlots: [], unsupportedSlots: [] });
          });
        }),
    );
    const shell = makeShell(entries);
    const { unmount } = renderHook(() => usePluginClientSlots({ shell, revision: 0 }));
    for (let i = 0; i < 20 && releases.length < 4; i += 1) {
      await flushAssembly();
    }
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    // info 放行全部在途插件，后续按限额继续派发直至全部完成
    while (releases.length > 0 || mockActivate.mock.calls.length < entries.length) {
      const next = releases.shift();
      if (next) {
        next();
      }
      await flushAssembly();
    }
    expect(mockActivate).toHaveBeenCalledTimes(entries.length);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    unmount();
    await flushRelease();
  });

  it('单插件激活异常不影响其他插件装配', async () => {
    const entries = makeEntries('rev-fail');
    entries.push({
      pluginId: 'user:/plugins/broken',
      pluginName: 'broken',
      installDir: '/plugins/broken',
      entryUrl: 'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fbroken&path=lib%2Fclient.js&rev=rev-fail',
      declaredSlots: [],
    });
    mockActivate.mockImplementation(async (descriptor: { pluginId: string }) => {
      if (descriptor.pluginId === 'user:/plugins/broken') {
        throw new Error('boom');
      }
      return { ok: true, registeredSlots: [], unsupportedSlots: [] };
    });
    const shell = makeShell(entries);
    const { unmount } = renderHook(() => usePluginClientSlots({ shell, revision: 0 }));
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(2);
    unmount();
    await flushRelease();
  });

  it('工作区切换时入口未变化的插件沿用旧实例，仅激活新增插件', async () => {
    const first = makeEntries('rev-a');
    first.push({
      pluginId: 'user:/plugins/only-a',
      pluginName: 'only-a',
      installDir: '/plugins/only-a',
      entryUrl: 'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fonly-a&path=lib%2Fclient.js&rev=rev-a',
      declaredSlots: [],
    });
    const shell = makeShell(first);
    const { rerender, unmount } = renderHook(
      ({ revision }: { revision: number }) => usePluginClientSlots({ shell, revision }),
      { initialProps: { revision: 0 } },
    );
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(2);

    const second = makeEntries('rev-a');
    second.push({
      pluginId: 'user:/plugins/only-b',
      pluginName: 'only-b',
      installDir: '/plugins/only-b',
      entryUrl: 'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fonly-b&path=lib%2Fclient.js&rev=rev-b',
      declaredSlots: [],
    });
    shell.invoke.mockResolvedValue({ ok: true, entries: second });
    rerender({ revision: 1 });
    await flushAssembly();
    // info 未变化插件沿用，仅新增 only-b 被激活
    const calledIds = mockActivate.mock.calls.map(
      (call) => (call[0] as { pluginId: string }).pluginId,
    );
    expect(calledIds).toEqual(['user:/plugins/demo', 'user:/plugins/only-a', 'user:/plugins/only-b']);
    expect(mockAdopt).toHaveBeenCalledTimes(1);
    expect(mockAdopt).toHaveBeenCalledWith('user:/plugins/demo', expect.any(Number));
    unmount();
    await flushRelease();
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

  it('combo 分片并行拉取且失败分片不阻断其他分片', async () => {
    const entries = Array.from({ length: 6 }, (_, index) => {
      const installDir = `/plugins/${'x'.repeat(700)}/pkg-${index}`;
      const encoded = encodeURIComponent(installDir);
      return {
        pluginId: `user:${installDir}`,
        pluginName: `pkg-${index}`,
        installDir,
        entryUrl: `http://127.0.0.1:15000/api/ide/plugin/file?installDir=${encoded}&path=lib%2Fclient.js`,
        declaredSlots: [],
      };
    });
    let inFlight = 0;
    let maxInFlight = 0;
    let callIndex = 0;
    const fetchMock = jest.fn(async () => {
      callIndex += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight -= 1;
      // info 奇数片失败：验证单片失败不阻断其他分片
      if (callIndex % 2 === 0) {
        throw new Error('combo-failed');
      }
      return {
        ok: true,
        text: async () => '//# sourceURL=pkg@000000000000\nconsole.log(1);',
      } as unknown as Response;
    });
    const originalFetch = global.fetch;
    const originalTimeout = AbortSignal.timeout;
    global.fetch = fetchMock as unknown as typeof fetch;
    // info jsdom 环境 AbortSignal.timeout 可能缺失：以永不过期信号等价替代
    AbortSignal.timeout = (() => new AbortController().signal) as typeof AbortSignal.timeout;
    try {
      const shell = makeShell(entries);
      const { unmount } = renderHook(() => usePluginClientSlots({ shell, revision: 0 }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
      });
      expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
      expect(maxInFlight).toBeGreaterThan(1);
      expect(maxInFlight).toBeLessThanOrEqual(4);
      // info 分片请求均结束后激活全部入口（失败片回退单文件链路不受 combo 失败影响）
      for (let i = 0; i < 5; i += 1) {
        await flushAssembly();
      }
      expect(mockActivate).toHaveBeenCalledTimes(entries.length);
      unmount();
      await flushRelease();
    } finally {
      global.fetch = originalFetch;
      AbortSignal.timeout = originalTimeout;
    }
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

  it('同步配置：激活描述符透传 packageName/config，清单首次到达即写入同步配置表', async () => {
    const entries: TestEntry[] = [
      {
        ...makeEntries('rev1')[0]!,
        packageName: 'demo-pkg',
        config: { mode: 'fast' },
      },
    ];
    const shell = makeShell(entries);
    const { unmount } = renderHook(() => usePluginClientSlots({ shell, revision: 0 }));
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);
    const descriptor = mockActivate.mock.calls[0]?.[0] as { packageName?: string; config?: unknown };
    expect(descriptor.packageName).toBe('demo-pkg');
    expect(descriptor.config).toEqual({ mode: 'fast' });
    const entry = peekSyncedConfigEntry('demo-pkg');
    expect(entry).toBeDefined();
    const activation = entry!.activate();
    expect((activation as Record<string, { get: () => unknown }>).mode?.get()).toBe('fast');
    unmount();
    await flushRelease();
  });

  it('同步配置：同指纹配置变化只更新已激活配置对象，不重挂插件', async () => {
    const makeBundle = (mode: string): TestEntry[] => [
      {
        ...makeEntries('rev1')[0]!,
        packageName: 'demo-pkg',
        config: { mode },
      },
    ];
    const shell = makeShell(makeBundle('fast'));
    const { rerender, unmount } = renderHook(
      ({ revision }: { revision: number }) => usePluginClientSlots({ shell, revision }),
      { initialProps: { revision: 0 } },
    );
    await flushAssembly();
    expect(mockActivate).toHaveBeenCalledTimes(1);
    const entry = peekSyncedConfigEntry('demo-pkg')!;
    // info 模拟真实激活器：插件激活时取得并持有配置对象
    const activation = entry.activate();
    const modeRef = (activation as Record<string, { get: () => unknown; subscribe: (fn: () => void) => () => void }>).mode!;
    expect(modeRef.get()).toBe('fast');

    shell.invoke.mockResolvedValue({ ok: true, entries: makeBundle('slow') });
    rerender({ revision: 1 });
    await flushAssembly();
    // info 指纹未变：不重激活，但同步配置已按最新值写入
    expect(mockActivate).toHaveBeenCalledTimes(1);
    expect(modeRef.get()).toBe('slow');
    expect(entry.config).toBe(activation);
    unmount();
    await flushRelease();
  });

  it('两阶段预取：immediately 入口先走 bootstrap 批次，再拉取常规 application 批次', async () => {
    const entries: TestEntry[] = [
      {
        pluginId: 'user:/plugins/app',
        pluginName: 'app',
        installDir: '/plugins/app',
        entryUrl:
          'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fapp&path=lib%2Fclient.js&rev=aaaaaaaaaaaa',
        declaredSlots: [],
      },
      {
        pluginId: 'user:/plugins/boot',
        pluginName: 'boot',
        installDir: '/plugins/boot',
        entryUrl:
          'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fboot&path=lib%2Fclient.js&rev=bbbbbbbbbbbb',
        declaredSlots: [],
        immediately: true,
      },
    ];
    const order: string[][] = [];
    const decodeItems = (url: string): Array<{ key: string; rev?: string }> => {
      const encoded = new URL(url).searchParams.get('items') ?? '';
      const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes)) as Array<{ key: string; rev?: string }>;
    };
    const fetchMock = jest.fn(async (url: string) => {
      const items = decodeItems(url);
      order.push(items.map((item) => item.key));
      return {
        ok: true,
        text: async () =>
          items.map((item) => `//# sourceURL=${item.key}@${item.rev ?? '000000000000'}\nconsole.log(1);`).join('\n'),
      } as unknown as Response;
    });
    const originalFetch = global.fetch;
    const originalTimeout = AbortSignal.timeout;
    global.fetch = fetchMock as unknown as typeof fetch;
    AbortSignal.timeout = (() => new AbortController().signal) as typeof AbortSignal.timeout;
    try {
      const shell = makeShell(entries);
      const { unmount } = renderHook(() => usePluginClientSlots({ shell, revision: 0 }));
      for (let i = 0; i < 8; i += 1) {
        await flushAssembly();
      }
      expect(order).toEqual([['user:/plugins/boot'], ['user:/plugins/app']]);
      const firstUrl = fetchMock.mock.calls[0]?.[0] as string;
      expect(decodeItems(firstUrl)[0]?.rev).toBe('bbbbbbbbbbbb');
      unmount();
      await flushRelease();
    } finally {
      global.fetch = originalFetch;
      AbortSignal.timeout = originalTimeout;
    }
  });

  it('官方 Remote 装配入口先激活完成前不派发其余入口', async () => {
    const entries: TestEntry[] = [
      {
        pluginId: 'user:/plugins/app',
        pluginName: 'app',
        installDir: '/plugins/app',
        entryUrl:
          'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fapp&path=lib%2Fclient.js&rev=aaaaaaaaaaaa',
        declaredSlots: [],
      },
      {
        pluginId: 'user:/plugins/boot',
        pluginName: 'boot',
        packageName: '@deepseek-ai/dsh-api-remotes',
        installDir: '/plugins/boot',
        entryUrl:
          'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fboot&path=lib%2Fclient.js&rev=bbbbbbbbbbbb',
        declaredSlots: [],
        immediately: true,
      },
    ];
    const calls: string[] = [];
    let releaseBoot: (() => void) | undefined;
    mockActivate.mockImplementation((descriptor: { pluginId: string }) => {
      calls.push(descriptor.pluginId);
      if (descriptor.pluginId === 'user:/plugins/boot') {
        return new Promise((resolve) => {
          releaseBoot = () => resolve({ ok: true, registeredSlots: [], unsupportedSlots: [] });
        });
      }
      return Promise.resolve({ ok: true, registeredSlots: [], unsupportedSlots: [] });
    });
    const shell = makeShell(entries);
    const { unmount } = renderHook(() => usePluginClientSlots({ shell, revision: 0 }));
    for (let i = 0; i < 10; i += 1) {
      await flushAssembly();
    }
    expect(calls).toEqual(['user:/plugins/boot']);
    expect(releaseBoot).toBeDefined();
    releaseBoot?.();
    for (let i = 0; i < 10; i += 1) {
      await flushAssembly();
    }
    expect(calls).toEqual(['user:/plugins/boot', 'user:/plugins/app']);
    unmount();
    await flushRelease();
  });
});
