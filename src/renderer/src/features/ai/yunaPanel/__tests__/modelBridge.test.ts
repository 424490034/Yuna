// info modelBridge 单测：设置快照加载、模型派生、模型选择写回与 settings 注入
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { axiosInstance } from '../../../../../setupAxios';
import { fetchOpenClawModelBridge } from '../../../../../packages/ide/src/features/yuna/panelEntry';
import {
  buildModelPickerItems,
  ensureYunaSettingsLoaded,
  readSelectedModelId,
  resolveDefaultModel,
  sendWithSelectedModel,
  useYunaModelBridge,
  useYunaSettingsBootstrap,
} from '../modelBridge';
import { resetYunaModelBridgeForTests } from './helpers/modelBridgeTestUtils';
import type { Translate } from '../modelBridgeCatalog';
import type { LoadedSettingsSnapshot } from '../../../../../packages/ide/src/features/yuna/panelEntry';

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
  NodeIPCServerUrl: { IdeSettingsRpc: '/ide/settings/rpc' },
}));

// info 测试翻译函数
const t: Translate = (key) => key;

// info 测试设置快照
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

// info axios 桩
const postMock = jest.mocked(axiosInstance.post);
const fetchPlatformMock = jest.mocked(fetchOpenClawModelBridge);

// info 按路由返回真实形状的设置 RPC 响应（平台桥接默认空目录）
function mockSettingsRpc(): void {
  postMock.mockImplementation(async (url: string, body?: unknown) => {
    if (url === '/ide/settings/rpc') {
      const action = (body as { action?: string } | undefined)?.action;
      if (action === 'get') {
        return { data: { ok: true, settings: SNAPSHOT } } as never;
      }
      return { data: { ok: true } } as never;
    }
    return { data: { ok: true } } as never;
  });
  fetchPlatformMock.mockResolvedValue({ providers: [], entries: [] });
}

// info 统计设置读取 RPC 调用次数（平台目录调用不计入）
function settingsGetCount(): number {
  return postMock.mock.calls.filter(
    ([url, body]) =>
      url === '/ide/settings/rpc' &&
      (body as { action?: string } | undefined)?.action === 'get',
  ).length;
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
});

describe('modelBridge', () => {
  it('从设置快照派生模型项与默认模型', () => {
    const items = buildModelPickerItems(SNAPSHOT, t);
    expect(items).toEqual([
      {
        id: 'm1',
        label: 'Model One',
        description: 'settings.paradigm.openai-compatible · model-one',
        providerLabel: 'Provider A',
      },
      {
        id: 'm2',
        label: 'Model Two',
        description: 'settings.paradigm.openai-compatible · model-two',
        providerLabel: 'Provider A',
      },
    ]);
    expect(resolveDefaultModel(SNAPSHOT)).toBe('m1');
  });

  it('无设置时模型列表为空且默认模型为空', () => {
    expect(buildModelPickerItems(null, t)).toEqual([]);
    expect(resolveDefaultModel(null)).toBe('');
  });

  it('无有效模型时发送不追加 modelId', () => {
    const send = jest.fn();
    sendWithSelectedModel(send, '默认账户发送');
    expect(send).toHaveBeenCalledWith('默认账户发送');
  });

  it('有有效模型时发送追加 modelId', async () => {
    mockSettingsRpc();
    await ensureYunaSettingsLoaded();
    const send = jest.fn();
    sendWithSelectedModel(send, '指定模型发送');
    expect(send).toHaveBeenCalledWith('指定模型发送', 'm1');
  });

  it('加载设置后暴露模型项，选择模型写回 yuna 设置', async () => {
    mockSettingsRpc();
    const { result } = renderHook(() => useYunaModelBridge({ t }));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.defaultModel).toBe('m1');
    expect(result.current.modelPickerItems).toHaveLength(2);
    expect(result.current.hasUsableModel).toBe(true);

    await act(async () => {
      result.current.onModelChange('m2');
    });

    await waitFor(() => expect(readSelectedModelId()).toBe('m2'));
    expect(postMock).toHaveBeenCalledWith('/ide/settings/rpc', {
      action: 'set',
      settings: { defaultModel: 'm2' },
    });
  });

  it('模型保存期间暴露 saving，完成后复位', async () => {
    mockSettingsRpc();
    const { result } = renderHook(() => useYunaModelBridge({ t }));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    // info 延迟 set 回包
    let resolveSet: (value: unknown) => void = () => undefined;
    const pendingSet = new Promise((resolve) => {
      resolveSet = resolve;
    });
    postMock.mockImplementation(async (url: string, body?: unknown) => {
      const action = (body as { action?: string } | undefined)?.action;
      if (url === '/ide/settings/rpc' && action === 'set') {
        return pendingSet as never;
      }
      return { data: { ok: true, settings: SNAPSHOT } } as never;
    });

    let task: Promise<void> = Promise.resolve();
    act(() => {
      task = result.current.onModelChange('m2');
    });
    expect(result.current.saving).toBe(true);

    await act(async () => {
      resolveSet({ data: { ok: true } });
      await task;
    });

    expect(result.current.saving).toBe(false);
  });

  it('模型保存失败时抛出异常并回滚真实状态', async () => {
    mockSettingsRpc();
    const { result } = renderHook(() => useYunaModelBridge({ t }));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    postMock.mockResolvedValue({ data: { ok: false, error: 'save-failed' } } as never);

    // info 失败需向上抛出，供面板 toast
    let failure: unknown = null;
    await act(async () => {
      try {
        await result.current.onModelChange('m2');
      } catch (error) {
        failure = error;
      }
    });

    expect(failure).toBeInstanceOf(Error);
    expect(result.current.saving).toBe(false);
    expect(readSelectedModelId()).toBe('m1');
  });

  it('线程模型覆盖优先展示，全局默认设置保持不变', async () => {
    mockSettingsRpc();
    const { result, rerender } = renderHook(
      ({ threadModelId }: { threadModelId?: string }) =>
        useYunaModelBridge({ t, threadModelId }),
      { initialProps: { threadModelId: 'm2' as string | undefined } },
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));
    // info 面板展示线程记忆模型
    expect(result.current.defaultModel).toBe('m2');
    expect(result.current.selectedModelLabel).toBe('Model Two');
    expect(result.current.hasUsableModel).toBe(true);
    // info 全局默认未被线程覆盖改写
    expect(readSelectedModelId()).toBe('m1');

    // info 线程无覆盖时回落全局默认
    rerender({ threadModelId: '' });
    expect(result.current.defaultModel).toBe('m1');
    expect(result.current.selectedModelLabel).toBe('Model One');
  });

  it('线程模型存在时选择模型仍写全局设置（线程写入由宿主包装）', async () => {
    mockSettingsRpc();
    const { result } = renderHook(() => useYunaModelBridge({ t, threadModelId: 'm2' }));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    await act(async () => {
      result.current.onModelChange('m1');
    });

    expect(postMock).toHaveBeenCalledWith('/ide/settings/rpc', {
      action: 'set',
      settings: { defaultModel: 'm1' },
    });
  });

  it('设置服务不可达时进入错误态且无可用模型', async () => {
    postMock.mockResolvedValue({ data: { ok: false, error: 'settings-down' } } as never);
    const { result } = renderHook(() => useYunaModelBridge({ t }));

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBe('settings-down');
    expect(result.current.hasUsableModel).toBe(false);
  });

  it('设置快照注入宿主 useSettings 的 applyLoadedSettings', async () => {
    mockSettingsRpc();
    const applyLoadedSettings = jest.fn();
    renderHook(() => useYunaSettingsBootstrap({ applyLoadedSettings }));

    await waitFor(() => expect(applyLoadedSettings).toHaveBeenCalled());
    expect(applyLoadedSettings.mock.calls[0]?.[0]).toMatchObject({ defaultModel: 'm1' });
  });

  it('重复加载复用共享快照', async () => {
    mockSettingsRpc();
    await ensureYunaSettingsLoaded();
    await ensureYunaSettingsLoaded();

    expect(settingsGetCount()).toBe(1);
  });

  it('首次加载失败时自动重试一次', async () => {
    let attempts = 0;
    postMock.mockImplementation(async (url: string, body?: unknown) => {
      if (url !== '/ide/settings/rpc') {
        return { data: { result: [] } } as never;
      }
      const action = (body as { action?: string } | undefined)?.action;
      if (action !== 'get') {
        return { data: { ok: true } } as never;
      }
      attempts += 1;
      return attempts === 1
        ? ({ data: { ok: false, error: 'settings-down' } } as never)
        : ({ data: { ok: true, settings: SNAPSHOT } } as never);
    });

    await ensureYunaSettingsLoaded();

    expect(settingsGetCount()).toBe(2);
    expect(readSelectedModelId()).toBe('m1');
  });
});
