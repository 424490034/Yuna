// info yuna 模型桥核心：nodeServer 设置读写、平台目录合并与共享状态（无 React 依赖）
import type { LoadedSettingsSnapshot } from '../../../../packages/ide/src/features/yuna/panelEntry';
import {
  canUseYunaSettingsTransport,
  isRecord,
  postSettingsRpc,
} from './modelBridgeRpc';
import {
  fetchPlatformModelBridge,
  mergePlatformModelCatalog,
} from './modelBridgePlatform';
import type { PlatformModelBridgeData } from './modelBridgePlatform';
import { resolveDefaultModel } from './modelBridgeCatalog';

// info 模型桥状态机
export type YunaModelBridgeStatus = 'idle' | 'loading' | 'ready' | 'error';

// info 模型桥内部状态
export interface BridgeState {
  // info 加载状态
  status: YunaModelBridgeStatus;
  // info 已加载的 yuna 设置快照（含平台模型合并结果）
  snapshot: LoadedSettingsSnapshot | null;
  // info 当前默认模型 id
  defaultModel: string;
  // info 失败原因
  error: string | null;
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
let activeLoad: Promise<void> | null = null;

// info 加载期间又收到强制刷新时的排队标记
let pendingReload = false;

// info 最近一次成功的平台目录（平台瞬时不可达时沿用，避免已选平台模型失效）
let lastPlatformBridge: PlatformModelBridgeData | null = null;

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

// info 加载设置并合并平台目录；刷新失败时保留既有快照避免发送中断
async function loadBridgeState(): Promise<void> {
  const hadSnapshot = bridgeState.snapshot !== null;
  if (!hadSnapshot) {
    updateState({ status: 'loading', snapshot: null, defaultModel: '', error: null });
  }
  // info 首次请求失败后立即重试一次，避免瞬时不可达导致设置永久缺失
  let response = await postSettingsRpc({ action: 'get' });
  if (!response || !response.ok) {
    response = await postSettingsRpc({ action: 'get' });
  }
  if (!response || !response.ok) {
    if (hadSnapshot) {
      return;
    }
    updateState({
      status: 'error',
      snapshot: null,
      defaultModel: '',
      error: response?.error ?? 'settings-service-unreachable',
    });
    return;
  }
  const base = (response.settings ?? {}) as LoadedSettingsSnapshot;
  // info 平台目录不可达时沿用上次成功结果；仍无数据则仅用设置快照，发送回退不受影响
  const platform = await fetchPlatformModelBridge();
  if (platform) {
    lastPlatformBridge = platform;
  }
  const effectivePlatform = platform ?? lastPlatformBridge;
  const snapshot = effectivePlatform
    ? mergePlatformModelCatalog(base, effectivePlatform)
    : base;
  const defaultModel = resolveDefaultModel(snapshot);
  // info 状态未变化时跳过通知，阻断「读取 → 广播 → 再读取」的重复渲染
  if (
    bridgeState.status === 'ready' &&
    bridgeState.defaultModel === defaultModel &&
    JSON.stringify(bridgeState.snapshot) === JSON.stringify(snapshot)
  ) {
    return;
  }
  updateState({ status: 'ready', snapshot, defaultModel, error: null });
}

// info 串行加载：并发请求复用同一 Promise；强制刷新排队补一轮，避免中途丢信号
function startLoad(force: boolean): Promise<void> {
  if (activeLoad) {
    if (force) {
      pendingReload = true;
    }
    return activeLoad;
  }
  activeLoad = loadBridgeState().finally(() => {
    activeLoad = null;
    if (pendingReload) {
      pendingReload = false;
      void startLoad(true);
    }
  });
  return activeLoad;
}

// info 首次挂载触发设置加载；并发请求复用同一 Promise
export function ensureYunaSettingsLoaded(): Promise<void> {
  if (bridgeState.status === 'ready') {
    return Promise.resolve();
  }
  return startLoad(false);
}

// info 设置/模型变更后强制重取设置并重新合并平台目录
export function refreshYunaSettings(): Promise<void> {
  return startLoad(true);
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
  activeLoad = null;
  pendingReload = false;
  lastPlatformBridge = null;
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

// info 对外导出设置通道能力判断（保持既有导入点稳定）
export { canUseYunaSettingsTransport };
