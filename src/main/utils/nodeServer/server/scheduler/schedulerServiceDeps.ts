/**
 * schedulerServiceDeps — 调度服务依赖契约与默认装配
 *
 * 把类型与惰性装配从服务实现中拆出，避免单文件膨胀并便于单测注入。
 */

import { app } from 'electron';
import type { IdeChatRpcResp } from '../ideAsync/chatRpc';
import { fetchSites } from './siteHandlers';
import {
  listAvailablePushTargets,
  pushSchedulerReport,
  type SchedulerPushResult,
} from './schedulerChannelPush';
import { schedulerTaskStore } from './schedulerStore';
import { runSchedulerTurn, type SchedulerTurnInput, type SchedulerTurnResult } from './schedulerTurnRunner';
import type {
  SchedulerPushTarget,
  SchedulerPushTargetOption,
  SchedulerTask,
  SiteFetchResult,
} from './schedulerTypes';

/** 任务存储最小接口 */
export interface SchedulerStoreLike {
  /** 列出任务 */
  list: () => Promise<SchedulerTask[]>;
  /** 按 id 读取 */
  getById: (id: string) => Promise<SchedulerTask | null>;
  /** 写入或更新 */
  upsert: (task: SchedulerTask) => Promise<void>;
  /** 删除 */
  remove: (id: string) => Promise<void>;
}

/** 调度服务依赖（可注入便于单测） */
export interface SchedulerServiceDeps {
  /** 任务存储 */
  store: SchedulerStoreLike;
  /** 聊天 RPC */
  runChatRpcAction: (
    action: string,
    args: unknown[],
    yunaWinId: string,
  ) => Promise<IdeChatRpcResp>;
  /** 无头轮执行 */
  runTurn: (input: SchedulerTurnInput) => Promise<SchedulerTurnResult>;
  /** 站点拉取 */
  fetchSites: (sites: SchedulerTask['sites']) => Promise<SiteFetchResult[]>;
  /** 可选推送目标 */
  listTargets: () => Promise<SchedulerPushTargetOption[]>;
  /** 渠道推送 */
  pushReport: (params: {
    target: SchedulerPushTarget | null;
    text: string;
  }) => Promise<SchedulerPushResult>;
  /** 桌面通知 */
  notify: (params: { title: string; body: string; onClick?: () => void }) => void;
  /** 聚焦线程 */
  focusThread: (threadId: string) => void | Promise<unknown>;
  /** 登记窗口工作区根 */
  registerWindowRoot: (yunaWinId: string, root: string) => void;
  /** 应用数据目录 */
  resolveUserDataDir: () => string;
  /** 线程存活判定 */
  isThreadAlive: (threadId: string) => Promise<boolean>;
  /** 时钟 */
  now: () => number;
  /** 心跳装载 */
  setInterval: (fn: () => void, ms: number) => unknown;
  /** 心跳清理 */
  clearInterval: (handle: unknown) => void;
}

/** 构造默认依赖 */
export function createDefaultSchedulerDeps(): SchedulerServiceDeps {
  return {
    store: schedulerTaskStore,
    runChatRpcAction: async (action, args, yunaWinId) => {
      const { runChatRpcAction } = await import('../ideAsync/chatRpc');
      return runChatRpcAction(action, args, yunaWinId);
    },
    runTurn: runSchedulerTurn,
    fetchSites: (sites) => fetchSites(sites),
    listTargets: listAvailablePushTargets,
    pushReport: (params) => pushSchedulerReport(params),
    notify: (params) => {
      void import('../../../ElectronNotification').then(({ winNotification }) => {
        winNotification(params);
      });
    },
    focusThread: (threadId) => {
      void import('../../../petDesktop/petFocusThread').then(
        ({ focusIdeThread }) => focusIdeThread(threadId),
      );
    },
    registerWindowRoot: (yunaWinId, root) => {
      void import('../ideAsync/workspaceWindowRoots').then(
        ({ registerWindowRoot }) => registerWindowRoot(yunaWinId, root),
      );
    },
    resolveUserDataDir: () => app.getPath('userData'),
    isThreadAlive: async (threadId) => {
      const { readChatSnapshotReadonly } = await import('../ideAsync/chatRpc');
      return readChatSnapshotReadonly().threads.some(
        (thread) => thread.id === threadId,
      );
    },
    now: () => Date.now(),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (handle) => {
      clearInterval(handle as ReturnType<typeof setInterval>);
    },
  };
}
