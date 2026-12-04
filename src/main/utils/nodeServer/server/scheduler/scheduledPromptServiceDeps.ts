/**
 * scheduledPromptServiceDeps — 通用定时提示服务依赖契约与默认装配
 *
 * 依赖可注入便于单测；默认复用无头轮与现有渠道/通知基础设施。
 */

import { app } from 'electron';
import type { IdeChatRpcResp } from '../ideAsync/chatRpc';
import {
  runSchedulerTurn,
  type SchedulerTurnInput,
  type SchedulerTurnResult,
} from './schedulerTurnRunner';
import { scheduledPromptStore } from './scheduledPromptStore';
import type {
  ScheduledPromptTask,
  ScheduledPromptUsageSnapshot,
} from './scheduledPromptTypes';

/** 定时提示存储最小接口 */
export interface ScheduledPromptStoreLike {
  /** 列出任务 */
  list: () => Promise<ScheduledPromptTask[]>;
  /** 按 id 读取 */
  getById: (id: string) => Promise<ScheduledPromptTask | null>;
  /** 写入或更新 */
  upsert: (task: ScheduledPromptTask) => Promise<void>;
}

/** 定时提示服务依赖 */
export interface ScheduledPromptServiceDeps {
  /** 任务存储 */
  store: ScheduledPromptStoreLike;
  /** 聊天 RPC */
  runChatRpcAction: (
    action: string,
    args: unknown[],
    yunaWinId: string,
  ) => Promise<IdeChatRpcResp>;
  /** 无头轮执行 */
  runTurn: (input: SchedulerTurnInput) => Promise<SchedulerTurnResult>;
  /** 线程存活判定 */
  isThreadAlive: (threadId: string) => Promise<boolean>;
  /** 登记窗口工作区根 */
  registerWindowRoot: (yunaWinId: string, root: string) => void;
  /** 应用数据目录 */
  resolveUserDataDir: () => string;
  /** 桌面通知 */
  notify: (params: { title: string; body: string; onClick?: () => void }) => void;
  /** 聚焦线程 */
  focusThread: (threadId: string) => void | Promise<unknown>;
  /** 读取额度快照（reset/limit 使用；无数据返回 null） */
  readUsageSnapshot: () => Promise<ScheduledPromptUsageSnapshot | null>;
  /** 时钟 */
  now: () => number;
}

/** 构造默认依赖 */
export function createDefaultScheduledPromptDeps(): ScheduledPromptServiceDeps {
  return {
    store: scheduledPromptStore,
    runChatRpcAction: async (action, args, yunaWinId) => {
      const { runChatRpcAction } = await import('../ideAsync/chatRpc');
      return runChatRpcAction(action, args, yunaWinId);
    },
    runTurn: runSchedulerTurn,
    isThreadAlive: async (threadId) => {
      const { readChatSnapshotReadonly } = await import('../ideAsync/chatRpc');
      return readChatSnapshotReadonly().threads.some(
        (thread) => thread.id === threadId,
      );
    },
    registerWindowRoot: (yunaWinId, root) => {
      void import('../ideAsync/workspaceWindowRoots').then(
        ({ registerWindowRoot }) => registerWindowRoot(yunaWinId, root),
      );
    },
    resolveUserDataDir: () => app.getPath('userData'),
    notify: (params) => {
      void import('../../../ElectronNotification').then(
        ({ winNotification }) => {
          winNotification(params);
        },
      );
    },
    focusThread: (threadId) => {
      void import('../../../petDesktop/petFocusThread').then(
        ({ focusIdeThread }) => focusIdeThread(threadId),
      );
    },
    // info 当前无统一 usage 窗口数据源，reset/limit 在无数据时返回明确错误
    readUsageSnapshot: async () => null,
    now: () => Date.now(),
  };
}
