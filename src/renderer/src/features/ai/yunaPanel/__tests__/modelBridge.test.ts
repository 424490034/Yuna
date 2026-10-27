// info modelBridge 单测：设置快照加载、模型派生、模型选择写回与 settings 注入
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { axiosInstance } from '../../../../../setupAxios';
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

// info axios post 桩
const postMock = jest.mocked(axiosInstance.post);

// info 按 action 返回真实形状的 RPC 响应
function mockSettingsRpc(): void {
  postMock.mockImplementation(async (_url: string, body?: unknown) => {
    const action = (body as { action?: string } | undefined)?.action;
    if (action === 'get') {
      return { data: { ok: true, settings: SNAPSHOT } } as never;
    }
    return { data: { ok: true } } as never;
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

    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('首次加载失败时自动重试一次', async () => {
    postMock
      .mockResolvedValueOnce({ data: { ok: false, error: 'settings-down' } } as never)
      .mockResolvedValueOnce({ data: { ok: true, settings: SNAPSHOT } } as never);

    await ensureYunaSettingsLoaded();

    expect(postMock).toHaveBeenCalledTimes(2);
    expect(readSelectedModelId()).toBe('m1');
  });
});
