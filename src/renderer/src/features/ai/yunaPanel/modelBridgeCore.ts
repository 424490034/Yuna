// info yuna 模型桥核心：nodeServer 设置读写与共享状态（无 React 依赖）
import type { LoadedSettingsSnapshot } from '../../../../packages/ide/src/features/yuna/panelEntry';
import { NodeIPCServerUrl } from '../../../consts/request';
import { axiosInstance } from '../../../../setupAxios';
import { resolveDefaultModel } from './modelBridgeCatalog';

// info 模型桥状态机
export type YunaModelBridgeStatus = 'idle' | 'loading' | 'ready' | 'error';

// info 模型桥内部状态
export interface BridgeState {
  // info 加载状态
  status: YunaModelBridgeStatus;
  // info 已加载的 yuna 设置快照
  snapshot: LoadedSettingsSnapshot | null;
  // info 当前默认模型 id
  defaultModel: string;
  // info 失败原因
  error: string | null;
}

// info nodeServer 设置 RPC 响应
interface SettingsRpcResponse {
  // info 是否成功
  ok: boolean;
  // info 设置快照
  settings: Record<string, unknown> | null;
  // info 失败原因
  error?: string;
}

// info 初始状态
const INITIAL_STATE: BridgeState = {
  status: 'idle',
  snapshot: null,
  defaultModel: '',
  error: null,
};

// info 模块级共享状态：四入口共用一份设置快照，避免重复请求
let bridgeState: BridgeState = INITIAL_STATE;

// info 状态订阅者
const listeners = new Set<() => void>();

// info 当前加载中的 Promise（并发去重）
let inFlight: Promise<void> | null = null;

// info 读取当前窗口 yunaWinId（主进程按窗口解析工作区覆盖层）
function readYunaWinId(): string | undefined {
  try {
    const value = new URLSearchParams(window.location.search).get('yunaWinId');
    return value && value.length > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}
// info 判断是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 是否具备真实设置通道（Electron preload 或 yuna 独立窗口壳）
export function canUseYunaSettingsTransport(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return Boolean(window.yunaShell || window.electron?.ipcRenderer);
}

// info 通知订阅者状态变化
function emit(): void {
  listeners.forEach((listener) => listener());
}

// info 写入共享状态并通知订阅者
function updateState(next: BridgeState): void {
  bridgeState = next;
  emit();
}

// info 订阅共享状态（供 useSyncExternalStore 使用）
export function subscribeBridgeState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// info 读取共享状态（供 useSyncExternalStore 使用）
export function getBridgeState(): BridgeState {
  return bridgeState;
}

// info 调用 nodeServer 设置 RPC（失败返回 null，不伪造数据）
async function postSettingsRpc(
  body: Record<string, unknown>,
): Promise<SettingsRpcResponse | null> {
  try {
    const yunaWinId = readYunaWinId();
    const response = await axiosInstance.post(NodeIPCServerUrl.IdeSettingsRpc, {
      ...body,
      ...(yunaWinId ? { yunaWinId } : {}),
    });
    const data: unknown = response?.data;
    if (!isRecord(data)) {
      return null;
    }
    return {
      ok: data.ok === true,
      settings: isRecord(data.settings) ? data.settings : null,
      error: typeof data.error === 'string' ? data.error : undefined,
    };
  } catch {
    return null;
  }
}

// info 首次挂载触发设置加载；并发请求复用同一 Promise，失败自动重试一次
export function ensureYunaSettingsLoaded(): Promise<void> {
  if (bridgeState.status === 'ready') {
    return Promise.resolve();
  }
  if (inFlight) {
    return inFlight;
  }
  updateState({
    status: 'loading',
    snapshot: bridgeState.snapshot,
    defaultModel: bridgeState.defaultModel,
    error: null,
  });
  inFlight = (async (): Promise<void> => {
    // info 首次请求失败后立即重试一次，避免瞬时不可达导致设置永久缺失
    let response = await postSettingsRpc({ action: 'get' });
    if (!response || !response.ok) {
      response = await postSettingsRpc({ action: 'get' });
    }
    if (!response || !response.ok) {
      updateState({
        status: 'error',
        snapshot: null,
        defaultModel: '',
        error: response?.error ?? 'settings-service-unreachable',
      });
      return;
    }
    const snapshot = (response.settings ?? {}) as LoadedSettingsSnapshot;
    updateState({
      status: 'ready',
      snapshot,
      defaultModel: resolveDefaultModel(snapshot),
      error: null,
    });
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

// info 读取当前选中的模型 id（发送链路同步读取，悬空/未启用时回退为空）
export function readSelectedModelId(): string {
  const modelId = bridgeState.defaultModel.trim();
  if (!modelId || !bridgeState.snapshot) {
    return modelId;
  }
  return resolveDefaultModel({ ...bridgeState.snapshot, defaultModel: modelId }) === modelId
    ? modelId
    : '';
}

// info 写入 yuna 默认模型：先乐观更新本地快照，失败回滚
export async function setYunaDefaultModel(modelId: string): Promise<boolean> {
  const previous = bridgeState;
  const nextSnapshot: LoadedSettingsSnapshot | null = previous.snapshot
    ? { ...previous.snapshot, defaultModel: modelId }
    : previous.snapshot;
  updateState({
    ...previous,
    snapshot: nextSnapshot,
    defaultModel: modelId,
    error: null,
  });
  const response = await postSettingsRpc({
    action: 'set',
    settings: { defaultModel: modelId },
  });
  if (!response || !response.ok) {
    updateState({
      ...previous,
      error: response?.error ?? 'settings-save-failed',
    });
    return false;
  }
  return true;
}

// info 使用当前模型发送：仅当已选模型有效时追加 modelId，否则交由旧内核取默认账户
export function sendWithSelectedModel(
  send: (text: string, modelId?: string) => void | Promise<void>,
  text: string,
): void | Promise<void> {
  const modelId = readSelectedModelId();
  return modelId ? send(text, modelId) : send(text);
}

// info 供测试重置模块级状态
export function resetYunaModelBridgeForTests(): void {
  inFlight = null;
  updateState(INITIAL_STATE);
}

// info 供测试写入当前选中模型
export function setYunaModelBridgeSelectionForTests(modelId: string): void {
  const snapshot: LoadedSettingsSnapshot = {
    defaultModel: modelId,
    models: {
      providers: [{ id: 'test-provider', displayName: 'Test', paradigm: 'openai-compatible' }],
      entries: [
        {
          id: modelId,
          providerId: 'test-provider',
          displayName: modelId,
          requestName: modelId,
        },
      ],
      enabledIds: [modelId],
    },
  };
  updateState({ ...bridgeState, snapshot, defaultModel: modelId, error: null });
}

// info 无 window.yunaShell 时的设置壳：仅把 settings 通道代理到 nodeServer，不伪造其它能力
export function createYunaSettingsShell(): NonNullable<Window['yunaShell']> {
  return {
    invoke: async (channel: string, ...args: unknown[]): Promise<unknown> => {
      if (channel === 'settings:get') {
        await ensureYunaSettingsLoaded();
        return bridgeState.snapshot ?? {};
      }
      if (channel === 'settings:set') {
        const settings = isRecord(args[0]) ? args[0] : {};
        const response = await postSettingsRpc({ action: 'set', settings });
        return response ?? { ok: false };
      }
      return undefined;
    },
    subscribeChat: () => () => undefined,
  };
}
