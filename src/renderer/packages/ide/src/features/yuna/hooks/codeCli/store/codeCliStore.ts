// info 编码 CLI 设置面板按域 store（稳定切片缓存 + 订阅通知）
// info 目标：全局状态更新只在切片真正变化时通知消费方，已挂载工具面板互不牵连
import type { CodeCliToolState } from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import type { CliToolOption, VersionStatus } from '../types';
import {
  EMPTY_ACCOUNTS,
  EMPTY_BUSY,
  EMPTY_GATEWAY,
  EMPTY_MANAGED,
  EMPTY_META,
  EMPTY_SIDEBAR_TOOLS,
  EMPTY_STATUS,
  EMPTY_SUMMARIES,
  EMPTY_TOOL_STATE,
} from './codeCliStable';
import type {
  CodeCliActions,
  CodeCliGatewaySlice,
  CodeCliManagedSlice,
  CodeCliMetaSlice,
  CodeCliSnapshot,
  CodeCliToolBusySlice,
} from './codeCliStoreTypes';
import {
  createSnapshotPublisher,
  type CodeCliPublishState,
} from './codeCliStorePublish';

// info 对外 store 接口
export interface CodeCliStore {
  // info 订阅切片变化
  subscribe: (listener: () => void) => () => void;
  // info 发布快照（返回是否有切片变化）
  publish: (next: CodeCliSnapshot) => boolean;
  // info 通知订阅者
  notify: () => void;
  // info 读取单工具配置
  getToolConfig: (toolId: string) => CodeCliToolState;
  // info 读取单工具版本状态
  getToolStatus: (toolId: string) => VersionStatus;
  // info 读取单工具忙态
  getToolBusy: (toolId: string) => CodeCliToolBusySlice;
  // info 读取单工具安装错误
  getToolInstallError: (toolId: string) => string | undefined;
  // info 读取供应商账户
  getAccounts: () => ProviderAccount[];
  // info 读取元信息切片
  getMeta: () => CodeCliMetaSlice;
  // info 读取 gateway 切片
  getGateway: () => CodeCliGatewaySlice;
  // info 读取 DSH 切片
  getDsh: () => CodeCliManagedSlice;
  // info 读取 Hermes 切片
  getHermes: () => CodeCliManagedSlice;
  // info 读取侧栏工具
  getSidebarTools: () => readonly CliToolOption[];
  // info 读取供应商摘要
  getProviderSummaries: () => Record<string, string>;
  // info 读取稳定操作集
  getActions: () => CodeCliActions;
}

/** 创建编码 CLI store（单个面板实例一份） */
export function createCodeCliStore(): CodeCliStore {
  // info 订阅者集合
  const listeners = new Set<() => void>();
  // info 发布状态（当前快照 + 单工具缓存）
  const state: CodeCliPublishState = {
    current: null,
    caches: {
      toolConfigs: new Map(),
      toolStatuses: new Map(),
      toolBusy: new Map(),
      toolErrors: new Map(),
    },
  };
  // info 快照发布器
  const publish = createSnapshotPublisher(state);

  // info 通知订阅者
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };

  // info 订阅
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    subscribe,
    publish,
    notify,
    getToolConfig: (toolId) => state.caches.toolConfigs.get(toolId) ?? EMPTY_TOOL_STATE,
    getToolStatus: (toolId) => state.caches.toolStatuses.get(toolId) ?? EMPTY_STATUS,
    getToolBusy: (toolId) => state.caches.toolBusy.get(toolId) ?? EMPTY_BUSY,
    getToolInstallError: (toolId) => state.caches.toolErrors.get(toolId),
    getAccounts: () => state.current?.accounts ?? EMPTY_ACCOUNTS,
    getMeta: () => state.current?.meta ?? EMPTY_META,
    getGateway: () => state.current?.gateway ?? EMPTY_GATEWAY,
    getDsh: () => state.current?.dsh ?? EMPTY_MANAGED,
    getHermes: () => state.current?.hermes ?? EMPTY_MANAGED,
    getSidebarTools: () => state.current?.sidebarTools ?? EMPTY_SIDEBAR_TOOLS,
    getProviderSummaries: () => state.current?.providerSummaries ?? EMPTY_SUMMARIES,
    getActions: () => {
      if (!state.current) throw new Error('codeCliStore: publish before getActions');
      return state.current.actions;
    },
  };
}
