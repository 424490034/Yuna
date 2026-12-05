// info 编码 CLI store React 接入（Context + 切片选择器 hooks）
// info 所有选择器的 getSnapshot 均返回 store 内缓存引用，保证 useSyncExternalStore 不抖动
import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { CodeCliToolState } from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import type { CliToolOption, VersionStatus } from '../types';
import type { CodeCliStore } from './codeCliStore';
import { EMPTY_GATEWAY, EMPTY_MANAGED } from './codeCliStable';
import type {
  CodeCliActions,
  CodeCliGatewaySlice,
  CodeCliManagedSlice,
  CodeCliMetaSlice,
  CodeCliToolBusySlice,
} from './codeCliStoreTypes';

// info store Context（引用恒定）
const CodeCliStoreContext = createContext<CodeCliStore | null>(null);

// info Provider 入参
interface CodeCliStoreProviderProps {
  // info store 实例
  store: CodeCliStore;
  // info 子树（可选，React.createElement 第三参数传入）
  children?: ReactNode;
}

/** 提供编码 CLI store（引用恒定，子树不因状态变化重渲染） */
export function CodeCliStoreProvider({ store, children }: CodeCliStoreProviderProps) {
  return <CodeCliStoreContext.Provider value={store}>{children}</CodeCliStoreContext.Provider>;
}

/** 读取 store（缺失即抛出，避免静默无数据） */
export function useCodeCliStore(): CodeCliStore {
  const store = useContext(CodeCliStoreContext);
  if (!store) throw new Error('useCodeCliStore: missing CodeCliStoreProvider');
  return store;
}

/** 通用切片订阅（getSnapshot 必须返回稳定引用） */
function useCodeCliSlice<T>(getSnapshot: () => T): T {
  const store = useCodeCliStore();
  const get = useCallback(() => getSnapshot(), [getSnapshot]);
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 订阅单工具配置 */
export function useCodeCliToolConfig(toolId: string): CodeCliToolState {
  const store = useCodeCliStore();
  const get = useCallback(() => store.getToolConfig(toolId), [store, toolId]);
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 订阅单工具版本状态 */
export function useCodeCliToolStatus(toolId: string): VersionStatus {
  const store = useCodeCliStore();
  const get = useCallback(() => store.getToolStatus(toolId), [store, toolId]);
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 订阅单工具忙态 */
export function useCodeCliToolBusy(toolId: string): CodeCliToolBusySlice {
  const store = useCodeCliStore();
  const get = useCallback(() => store.getToolBusy(toolId), [store, toolId]);
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 订阅单工具安装错误 */
export function useCodeCliToolInstallError(toolId: string): string | undefined {
  const store = useCodeCliStore();
  const get = useCallback(() => store.getToolInstallError(toolId), [store, toolId]);
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 订阅供应商账户 */
export function useCodeCliAccounts(): ProviderAccount[] {
  const store = useCodeCliStore();
  return useCodeCliSlice(store.getAccounts);
}

/** 订阅元信息切片 */
export function useCodeCliMeta(): CodeCliMetaSlice {
  const store = useCodeCliStore();
  return useCodeCliSlice(store.getMeta);
}

/** 订阅 gateway 切片（未启用时返回恒定空切片，避免被 gateway 状态更新带动） */
export function useCodeCliGateway(enabled: boolean): CodeCliGatewaySlice {
  const store = useCodeCliStore();
  const get = useCallback(() => (enabled ? store.getGateway() : EMPTY_GATEWAY), [store, enabled]);
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 订阅 DSH 切片（非 DSH 工具返回恒定空切片） */
export function useCodeCliDsh(enabled: boolean): CodeCliManagedSlice {
  const store = useCodeCliStore();
  const get = useCallback(() => (enabled ? store.getDsh() : EMPTY_MANAGED), [store, enabled]);
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 订阅 Hermes 切片（非 Hermes 工具返回恒定空切片） */
export function useCodeCliHermes(enabled: boolean): CodeCliManagedSlice {
  const store = useCodeCliStore();
  const get = useCallback(() => (enabled ? store.getHermes() : EMPTY_MANAGED), [store, enabled]);
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 订阅侧栏工具 */
export function useCodeCliSidebarTools(): readonly CliToolOption[] {
  const store = useCodeCliStore();
  return useCodeCliSlice(store.getSidebarTools);
}

/** 订阅供应商摘要 */
export function useCodeCliProviderSummaries(): Record<string, string> {
  const store = useCodeCliStore();
  return useCodeCliSlice(store.getProviderSummaries);
}

/** 读取稳定操作集 */
export function useCodeCliActions(): CodeCliActions {
  const store = useCodeCliStore();
  return useCodeCliSlice(store.getActions);
}
