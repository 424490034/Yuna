// info ResourceList Context 定义 - 8 个独立 Context 实现细粒度订阅
import {
  createContext,
  useContext,
  useCallback,
  useSyncExternalStore,
} from 'react';
import type {
  ResourceListItemBase,
  ResourceListContextValue,
  ResourceListActionMap,
  ResourceListControlsState,
  ResourceListItemAccessors,
  ResourceListMeta,
  ResourceListView,
  ResourceListRowStateSnapshot,
  ResourceListGroupStateSnapshot,
} from './types';
import type { ResourceListUiService } from './ResourceListUiService';

// info 8 个独立 Context - 按消费场景拆分避免全树重渲染
export const ResourceListContext =
  createContext<ResourceListContextValue<ResourceListItemBase> | null>(null);
export const ResourceListActionsContext =
  createContext<ResourceListActionMap | null>(null);
export const ResourceListControlsContext =
  createContext<ResourceListControlsState | null>(null);
export const ResourceListItemAccessorsContext =
  createContext<ResourceListItemAccessors<ResourceListItemBase> | null>(null);
export const ResourceListMetaContext =
  createContext<ResourceListMeta<ResourceListItemBase> | null>(null);
export const ResourceListSourceItemsContext =
  createContext<readonly ResourceListItemBase[] | null>(null);
export const ResourceListUiStoreContext =
  createContext<ResourceListUiService | null>(null);
export const ResourceListViewContext =
  createContext<ResourceListView<ResourceListItemBase> | null>(null);

// info 获取完整 Context 值
export function useResourceList<T extends ResourceListItemBase = ResourceListItemBase>() {
  const context = useContext(ResourceListContext);
  if (!context) {
    throw new Error('ResourceList compound components must be rendered inside ResourceList.Provider');
  }
  return context as unknown as ResourceListContextValue<T>;
}

// info 获取操作方法
export function useResourceListActions(): ResourceListActionMap {
  const actions = useContext(ResourceListActionsContext);
  if (!actions) {
    throw new Error('ResourceList compound components must be rendered inside ResourceList.Provider');
  }
  return actions;
}

// info 获取控制状态（query/filters/sort/status）
export function useResourceListControlsState(): ResourceListControlsState {
  const controls = useContext(ResourceListControlsContext);
  if (!controls) {
    throw new Error('ResourceList compound components must be rendered inside ResourceList.Provider');
  }
  return controls;
}

// info 获取访问器
export function useResourceListItemAccessors<
  T extends ResourceListItemBase = ResourceListItemBase,
>(): ResourceListItemAccessors<T> {
  const accessors = useContext(ResourceListItemAccessorsContext);
  if (!accessors) {
    throw new Error('ResourceList compound components must be rendered inside ResourceList.Provider');
  }
  return accessors as unknown as ResourceListItemAccessors<T>;
}

// info 获取元信息
export function useResourceListMeta<
  T extends ResourceListItemBase = ResourceListItemBase,
>(): ResourceListMeta<T> {
  const meta = useContext(ResourceListMetaContext);
  if (!meta) {
    throw new Error('ResourceList compound components must be rendered inside ResourceList.Provider');
  }
  return meta as unknown as ResourceListMeta<T>;
}

// info 获取原始数据
export function useResourceListSourceItems<
  T extends ResourceListItemBase = ResourceListItemBase,
>(): readonly T[] {
  const sourceItems = useContext(ResourceListSourceItemsContext);
  if (!sourceItems) {
    throw new Error('ResourceList compound components must be rendered inside ResourceList.Provider');
  }
  return sourceItems as readonly T[];
}

// info 获取 UI Store
export function useResourceListUiStore(): ResourceListUiService {
  const store = useContext(ResourceListUiStoreContext);
  if (!store) {
    throw new Error('ResourceList compound components must be rendered inside ResourceList.Provider');
  }
  return store;
}

// info 获取视图
export function useResourceListView<
  T extends ResourceListItemBase = ResourceListItemBase,
>(): ResourceListView<T> {
  const view = useContext(ResourceListViewContext);
  if (!view) {
    throw new Error('ResourceList compound components must be rendered inside ResourceList.Provider');
  }
  return view as unknown as ResourceListView<T>;
}

// info 行级状态订阅 - 只在自身状态变化时重渲染
export function useResourceListRowState(itemId: string): ResourceListRowStateSnapshot {
  const store = useResourceListUiStore();
  const subscribe = useCallback(
    (listener: () => void) => store.subscribeRow(itemId, listener),
    [itemId, store],
  );
  const getSnapshot = useCallback(
    () => store.getRowSnapshot(itemId),
    [itemId, store],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// info 分组级状态订阅
export function useResourceListGroupState(
  groupId: string,
): ResourceListGroupStateSnapshot {
  const store = useResourceListUiStore();
  const subscribe = useCallback(
    (listener: () => void) => store.subscribeGroup(groupId, listener),
    [groupId, store],
  );
  const getSnapshot = useCallback(
    () => store.getGroupSnapshot(groupId),
    [groupId, store],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
