// info modelBridge 同步单测：设置变更订阅、去抖刷新、平台模型合并与失败回退
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { axiosInstance } from '../../../../../setupAxios';
import { fetchOpenClawModelBridge } from '../../../../../packages/ide/src/features/yuna/panelEntry';
import {
  readSelectedModelId,
  sendWithSelectedModel,
  useYunaModelBridge,
  useYunaSettingsBootstrap,
} from '../modelBridge';
import { resetYunaModelBridgeForTests } from './helpers/modelBridgeTestUtils';
import type { Translate } from '../modelBridgeCatalog';
import type { LoadedSettingsSnapshot, OpenClawModelBridgeData } from '../../../../../packages/ide/src/features/yuna/panelEntry';

// info panelEntry 闭包在测试环境依赖 import.meta.env，这里桩出模型目录纯函数
jest.mock('../../../../../packages/ide/src/features/yuna/panelEntry', () => ({
  fetchOpenClawModelBridge: jest.fn(),
  mergeEnabledIdsWithAllModels: (
    entries: Array<{ id: string }>,
    preferred?: string[] | null,
  ): string[] => {
    const ids = entries.map((entry) => entry.id);
    const out: string[] = [];
    for (const id of preferred ?? []) {
      if (ids.includes(id) && !out.includes(id)) {
        out.push(id);
      }
    }
    for (const id of ids) {
      if (!out.includes(id)) {
        out.push(id);
      }
    }
    return out;
  },
  coerceDefaultModel: (
    defaultModel: string | undefined,
    entries: Array<{ id: string }>,
    enabledIds: string[],
  ): string => {
    const raw = (defaultModel ?? '').trim();
    if (!raw || raw.toLowerCase() === 'auto') {
      return '';
    }
    return entries.some((entry) => entry.id === raw) && enabledIds.includes(raw) ? raw : '';
  },
  paradigmForModelEntry: (
    entry: { providerId: string },
    providers: Array<{ id: string; paradigm?: string }>,
  ): string | undefined => providers.find((provider) => provider.id === entry.providerId)?.paradigm,
}));

// info 设置 RPC 走 axios，这里替换为可断言桩
jest.mock('../../../../../setupAxios', () => ({
  axiosInstance: { post: jest.fn() },
}));

// info 固定 nodeServer 设置路由，避免加载主进程枚举依赖
jest.mock('../../../../consts/request', () => ({
  NodeIPCServerUrl: {
    IdeSettingsRpc: '/ide/settings/rpc',
  },
}));

// info 测试翻译函数
const t: Translate = (key) => key;

// info 本地设置快照
const SNAPSHOT: LoadedSettingsSnapshot = {
  defaultModel: 'm1',
  models: {
    providers: [{ id: 'p1', displayName: 'Provider A', paradigm: 'openai-compatible' }],
    entries: [
      { id: 'm1', providerId: 'p1', displayName: 'Model One', requestName: 'model-one' },
      { id: 'm2', providerId: 'p1', displayName: 'Model Two', requestName: 'model-two' },
    ],
    enabledIds: ['m1', 'm2'],
  },
};

// info 平台桥接结果桩（与 IDE 平台同步落库形状一致）
const PLATFORM_BRIDGE: OpenClawModelBridgeData = {
  providers: [
    { id: 'ocp-acct1', displayName: 'Platform A', paradigm: 'openai-compatible' },
  ],
  entries: [
    {
      id: 'ocm-acct1-gpt-x',
      providerId: 'ocp-acct1',
      displayName: 'GPT X',
      requestName: 'gpt-x',
      contextWindowTokens: 128000,
    },
  ],
};

// info axios 桩
const postMock = jest.mocked(axiosInstance.post);
const fetchPlatformMock = jest.mocked(fetchOpenClawModelBridge);

// info 统计设置读取 RPC 次数
function settingsGetCount(): number {
  return postMock.mock.calls.filter(
    ([url, body]) =>
      url === '/ide/settings/rpc' &&
      (body as { action?: string } | undefined)?.action === 'get',
  ).length;
}

// info 统计设置写入 RPC 次数
function settingsSetCount(): number {
  return postMock.mock.calls.filter(
    ([url, body]) =>
      url === '/ide/settings/rpc' &&
      (body as { action?: string } | undefined)?.action === 'set',
  ).length;
}

// info 按路由返回设置响应，平台桥接默认空目录
function mockRpc(): void {
  postMock.mockImplementation(async (url: string, body?: unknown) => {
    if (url === '/ide/settings/rpc') {
      const action = (body as { action?: string } | undefined)?.action;
      return action === 'get'
        ? ({ data: { ok: true, settings: SNAPSHOT } } as never)
        : ({ data: { ok: true } } as never);
    }
    return { data: { ok: true } } as never;
  });
  fetchPlatformMock.mockResolvedValue({ providers: [], entries: [] });
}

// info 安装 yunaShell 桩并返回手动触发入口
function installShellStub(): {
  fire: (path?: string) => void;
  unsubscribe: jest.Mock;
  subscribeSettingsChanged: jest.Mock;
} {
  let listener: ((payload: { path?: string }) => void) | null = null;
  const unsubscribe = jest.fn();
  const subscribeSettingsChanged = jest.fn(
    (callback: (payload: { path?: string }) => void) => {
      listener = callback;
      return unsubscribe;
    },
  );
  Object.defineProperty(window, 'yunaShell', {
    configurable: true,
    value: {
      invoke: jest.fn(),
      subscribeChat: () => () => undefined,
      subscribeSettingsChanged,
    },
  });
  return {
    fire: (path?: string) => listener?.({ path }),
    unsubscribe,
    subscribeSettingsChanged,
  };
}

// info 等待去抖窗口结束（默认 200ms）
async function waitDebounce(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
}

beforeEach(() => {
  // info 模拟 Electron preload 注入，允许 hook 主动加载设置
  Object.defineProperty(window, 'electron', {
    configurable: true,
    value: { ipcRenderer: {} },
  });
  resetYunaModelBridgeForTests();
  postMock.mockReset();
  fetchPlatformMock.mockReset();
  fetchPlatformMock.mockResolvedValue({ providers: [], entries: [] });
});

afterEach(() => {
  cleanup();
  delete (window as { yunaShell?: unknown }).yunaShell;
});

describe('modelBridge 同步', () => {
  it('平台模型合并进入可选列表', async () => {
    mockRpc();
    fetchPlatformMock.mockResolvedValue(PLATFORM_BRIDGE);
    const { result } = renderHook(() => useYunaModelBridge({ t }));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.modelPickerItems.map((item) => item.id)).toEqual([
      'm1',
      'm2',
      'ocm-acct1-gpt-x',
    ]);
    expect(result.current.modelPickerItems[2]?.label).toBe('GPT X');
  });

  it('平台条目不写回宿主 settings 且刷新不产生 settings:set', async () => {
    mockRpc();
    fetchPlatformMock.mockResolvedValue(PLATFORM_BRIDGE);
    const applyLoadedSettings = jest.fn();
    const shell = installShellStub();
    const { result } = renderHook(() => {
      const bridge = useYunaModelBridge({ t });
      useYunaSettingsBootstrap({ applyLoadedSettings });
      return bridge;
    });

    await waitFor(() =>
      expect(result.current.modelPickerItems.some((item) => item.id === 'ocm-acct1-gpt-x')).toBe(true),
    );
    const payload = applyLoadedSettings.mock.calls.at(-1)?.[0] as LoadedSettingsSnapshot | undefined;
    expect(payload?.models?.providers?.some((item) => item.id.startsWith('ocp-'))).toBe(false);
    expect(payload?.models?.entries?.some((item) => item.id.startsWith('ocm-'))).toBe(false);

    act(() => {
      shell.fire('models');
    });
    await waitDebounce();
    expect(settingsSetCount()).toBe(0);
  });

  it('收到设置变更后刷新模型目录并去抖', async () => {
    mockRpc();
    const shell = installShellStub();
    const { unmount } = renderHook(() => useYunaModelBridge({ t }));

    await waitFor(() => expect(settingsGetCount()).toBe(1));
    act(() => {
      shell.fire('models');
      shell.fire('models');
    });
    await waitDebounce();

    expect(settingsGetCount()).toBe(2);
    unmount();
    expect(shell.unsubscribe).toHaveBeenCalledTimes(1);
    act(() => {
      shell.fire('models');
    });
    await waitDebounce();
    expect(settingsGetCount()).toBe(2);
  });

  it('非模型域设置变更不触发刷新', async () => {
    mockRpc();
    const shell = installShellStub();
    renderHook(() => useYunaModelBridge({ t }));

    await waitFor(() => expect(settingsGetCount()).toBe(1));
    act(() => {
      shell.fire('agent');
    });
    await waitDebounce();

    expect(settingsGetCount()).toBe(1);
  });

  it('平台目录不可达时保留本地模型且发送不阻塞', async () => {
    mockRpc();
    fetchPlatformMock.mockRejectedValue(new Error('platform-down'));
    const { result } = renderHook(() => useYunaModelBridge({ t }));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.modelPickerItems).toHaveLength(2);

    const send = jest.fn();
    sendWithSelectedModel(send, '平台不可达发送');
    expect(send).toHaveBeenCalledWith('平台不可达发送', 'm1');
  });

  it('刷新失败时保留既有快照与上次平台列表且发送回退正常', async () => {
    let settingsDown = false;
    mockRpc();
    fetchPlatformMock.mockResolvedValue(PLATFORM_BRIDGE);
    postMock.mockImplementation(async (url: string, body?: unknown) => {
      if (url === '/ide/settings/rpc') {
        const action = (body as { action?: string } | undefined)?.action;
        if (action === 'get' && settingsDown) {
          return { data: { ok: false, error: 'settings-down' } } as never;
        }
        return action === 'get'
          ? ({ data: { ok: true, settings: SNAPSHOT } } as never)
          : ({ data: { ok: true } } as never);
      }
      return { data: { ok: true } } as never;
    });
    const shell = installShellStub();
    const { result } = renderHook(() => useYunaModelBridge({ t }));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.modelPickerItems.some((item) => item.id === 'ocm-acct1-gpt-x')).toBe(true);
    settingsDown = true;
    fetchPlatformMock.mockRejectedValue(new Error('platform-down'));
    act(() => {
      shell.fire('models');
    });
    await waitDebounce();

    expect(result.current.status).toBe('ready');
    expect(result.current.modelPickerItems).toHaveLength(3);
    expect(readSelectedModelId()).toBe('m1');
    expect(settingsSetCount()).toBe(0);
  });
});
