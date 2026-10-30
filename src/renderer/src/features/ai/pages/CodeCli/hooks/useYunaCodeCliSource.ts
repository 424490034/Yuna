// info 编码 CLI 数据源 hook：供应商/模型列表统一读取 yuna settings:get 与平台桥目录
// info 宿主账户/模型目录仅用于补齐 yuna 缺失字段；设置广播时由既有 settings 桥触发刷新
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useModelsCatalog } from '../../../../openclaw/apis/model';
import { useProviderStore } from '../../../../openclaw/stores/providers';
import {
  canUseYunaSettingsTransport,
  ensureYunaSettingsLoaded,
  getBridgeState,
  refreshYunaSettings,
  subscribeBridgeState,
} from '../../../yunaPanel/modelBridgeCore';
import type { YunaModelBridgeStatus } from '../../../yunaPanel/modelBridgeCore';
import { subscribeYunaModelRefresh } from '../../../yunaPanel/modelBridgeRefresh';
import type { ProviderAccount } from '../../../../openclaw/lib/providers';
import {
  buildYunaCodeCliSource,
  type CodeCliModelMeta,
  type HostModelLike,
} from '../utils/yunaModelSource';

// info 空宿主模型目录常量，避免每次渲染产生新数组
const EMPTY_HOST_MODELS: HostModelLike[] = [];

// info 数据源 hook 返回值
export interface YunaCodeCliSourceState {
  accounts: ProviderAccount[];
  models: CodeCliModelMeta[];
  status: YunaModelBridgeStatus;
  error: string | null;
  isLoading: boolean;
  refresh: () => Promise<void>;
}

/** 编码 CLI 数据源 hook（yuna settings + 平台桥作为列表唯一来源） */
export function useYunaCodeCliSource(): YunaCodeCliSourceState {
  // info 订阅 yuna 设置桥状态（nodeServer settings RPC + 平台模型目录合并）
  const bridge = useSyncExternalStore(subscribeBridgeState, getBridgeState, getBridgeState);
  // info 宿主账户作为缺失字段回退源，不参与列表增删
  const hostAccounts = useProviderStore((state) => state.accounts);
  // info 宿主模型目录仅补齐 type/supportsReasoning 等 yuna 条目缺失字段
  const [catalogRes, runCatalog] = useModelsCatalog();
  const hostModels = useMemo<HostModelLike[]>(
    () => catalogRes.data?.result ?? EMPTY_HOST_MODELS,
    [catalogRes.data],
  );

  // info runCatalog 每次渲染重建，用 ref 固定 effect 仅执行一次
  const runCatalogRef = useRef(runCatalog);
  runCatalogRef.current = runCatalog;

  // info 首次挂载加载 yuna 设置（桥内部去重，不会并发重复请求）
  useEffect(() => {
    if (canUseYunaSettingsTransport()) {
      void ensureYunaSettingsLoaded();
    }
  }, []);

  // info 订阅设置广播；models/defaultModel 变更时刷新设置并合并平台目录
  useEffect(() => subscribeYunaModelRefresh(), []);

  // info 首次挂载拉取宿主模型目录（失败静默，yuna 列表仍可展示）
  useEffect(() => {
    void runCatalogRef.current().catch(() => undefined);
  }, []);

  // info 由 yuna 快照派生供应商/模型列表（纯函数映射，便于单测）
  const source = useMemo(
    () =>
      buildYunaCodeCliSource({
        snapshot: bridge.snapshot,
        hostAccounts,
        hostModels,
      }),
    [bridge.snapshot, hostAccounts, hostModels],
  );

  // info 手动重试：强制刷新 yuna 设置并重拉宿主目录，供 UI 错误态使用
  const refresh = useCallback(async (): Promise<void> => {
    await Promise.allSettled([refreshYunaSettings(), runCatalogRef.current()]);
  }, []);

  return {
    accounts: source.providers,
    models: source.models,
    status: bridge.status,
    error: bridge.error,
    isLoading: bridge.status === 'loading',
    refresh,
  };
}
