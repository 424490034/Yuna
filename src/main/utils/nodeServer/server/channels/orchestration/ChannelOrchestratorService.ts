/**
 * ChannelOrchestratorService — 渠道工作区编排核心服务
 *
 * 负责已登记工作区枚举、目标线程选择/创建、任务派发、进度回执、
 * 30 秒等待与后台任务状态推进；不直接读写目标工作区文件。
 */

import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { normRootKey } from '../../../types/ide/workspaceFolders';
import type { IdeChatRpcResp } from '../../ideAsync/chatRpc';
import {
  buildChannelTaskPrompt,
  buildMessagePreview,
  canTransitionTaskStatus,
  isTerminalTaskStatus,
  matchThreadCandidates,
  normalizeWaitSeconds,
  pickNewAssistantReply,
  sanitizeRecentMessages,
  type ChannelOrchestrationTaskStatus,
  type OrchestrationMessage,
  type OrchestrationThreadSummary,
} from './channelOrchestrationCore';
import {
  findRegisteredWorkspace,
  listRegisteredWorkspaces,
  type RegisteredWorkspace,
} from './channelWorkspaceRegistryCore';
import { resolveChannelTargetWindow } from './channelTargetWindow';
import {
  channelTaskStore,
  type ChannelOrchestrationTaskRecord,
  type ChannelTaskStorePort,
} from './ChannelTaskStore';

/** 目标线程快照视图 */
export interface ChannelThreadSnapshotView {
  /** 线程 id */
  threadId: string;
  /** 线程标题 */
  title: string;
  /** 归属工作区绑定值 */
  workspaceRoot: string | null;
  /** 消息列表 */
  messages: OrchestrationMessage[];
}

/** 聊天快照视图 */
export interface ChannelChatSnapshotView {
  /** 线程列表 */
  threads: Array<{
    id: string;
    title: string;
    updatedAt: number;
    workspaceRoot?: string | null;
  }>;
  /** 消息表 */
  messages: Record<string, Array<{ id: string; role: string; content: string }>>;
}

/** 渠道发送依赖 */
export interface ChannelOrchestratorSendInput {
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 文本 */
  text: string;
}

/** 服务依赖（测试可注入） */
export interface ChannelOrchestratorDeps {
  /** 已登记工作区 */
  listWorkspaces: () => RegisteredWorkspace[];
  /** 目标窗口解析 */
  resolveTargetWindow: (workspaceRoot: string) => string;
  /** 无窗口聊天 RPC */
  runChatRpcAction: (
    action: string,
    args: unknown[],
    yunaWinId: string,
  ) => Promise<IdeChatRpcResp>;
  /** 线程是否运行中 */
  isThreadRunning: (threadId: string) => Promise<boolean>;
  /** 读取聊天快照 */
  readSnapshot: () => Promise<ChannelChatSnapshotView>;
  /** 渠道发送 */
  sendChannelMessage: (input: ChannelOrchestratorSendInput) => Promise<void>;
  /** 任务存储 */
  taskStore: ChannelTaskStorePort;
  /** 当前时间 */
  now: () => number;
  /** 睡眠 */
  sleep: (ms: number) => Promise<void>;
  /** 运行时 id */
  runtimeId: string;
}

/** 派发入参 */
export interface ChannelThreadSendInput {
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 发送者 id */
  senderId: string;
  /** 发送者名称 */
  senderName?: string;
  /** 会话类型 */
  chatKind: string;
  /** 监督线程 id */
  supervisorThreadId: string;
  /** 目标线程 id */
  targetThreadId: string;
  /** 派发文本 */
  text: string;
  /** 等待秒数 */
  waitSeconds?: number;
}

/** 派发结果 */
export interface ChannelThreadSendResult {
  /** 任务 id */
  taskId: string;
  /** 目标线程 */
  threadId: string;
  /** 状态 */
  status: 'ok' | 'accepted' | 'queued' | 'timeout' | 'error';
  /** 结果正文 */
  reply?: string;
  /** 错误 */
  error?: string;
  /** 是否已发送进度回执 */
  progressSent: boolean;
}

/** 线程查询结果 */
export interface ChannelThreadReadResult {
  /** 线程 id */
  threadId: string;
  /** 线程标题 */
  title: string;
  /** 工作区根 */
  workspaceRoot: string;
  /** 最近消息 */
  messages: Array<{ id: string; role: 'user' | 'assistant'; content: string }>;
}

/** 默认运行时 id */
function createRuntimeId(): string {
  return `channel-orchestrator-${Date.now()}-${randomUUID().slice(0, 8)}`;
}

/** 默认睡眠 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 从线程绑定值解析目录根 */
function workspaceRootOfBinding(bound: string | null | undefined): string | null {
  if (typeof bound !== 'string') {
    return null;
  }
  const value = bound.trim();
  if (!value) {
    return null;
  }
  if (value.startsWith('folder:')) {
    return path.resolve(value.slice('folder:'.length));
  }
  return path.isAbsolute(value) ? path.resolve(value) : null;
}

/** 构造默认依赖 */
function createDefaultDeps(): ChannelOrchestratorDeps {
  return {
    listWorkspaces: () => listRegisteredWorkspaces(),
    resolveTargetWindow: (workspaceRoot) =>
      resolveChannelTargetWindow(workspaceRoot),
    runChatRpcAction: async (action, args, yunaWinId) => {
      const { runChatRpcAction } = await import('../../ideAsync/chatRpc');
      return runChatRpcAction(action, args, yunaWinId);
    },
    isThreadRunning: async (threadId) => {
      const { isIdeChatRunning } = await import('../../ideAsync/chatRpc');
      return isIdeChatRunning(threadId);
    },
    readSnapshot: async () => {
      const { readChatSnapshotReadonly } = await import('../../ideAsync/chatRpc');
      return readChatSnapshotReadonly() as unknown as ChannelChatSnapshotView;
    },
    sendChannelMessage: async (input) => {
      const { channelAdapterRegistry } = await import('../ChannelAdapterRegistry');
      const entry = channelAdapterRegistry.getAdapterEntry(
        `${input.channelType}:${input.accountId}`,
      );
      if (!entry) {
        throw new Error('渠道适配器未启动');
      }
      await entry.adapter.send({
        channelType: input.channelType,
        externalChatId: input.externalChatId,
        content: { type: 'text', text: input.text },
        isStreaming: false,
        suppressVoice: true,
        bypassQuietHours: true,
      });
    },
    taskStore: channelTaskStore,
    now: () => Date.now(),
    sleep,
    runtimeId: createRuntimeId(),
  };
}

/** 渠道工作区编排服务 */
export class ChannelOrchestratorService {
  /** 合并后的依赖 */
  private readonly deps: ChannelOrchestratorDeps;

  constructor(deps: Partial<ChannelOrchestratorDeps> = {}) {
    this.deps = { ...createDefaultDeps(), ...deps };
  }

  /** 读取运行时 id */
  get runtimeId(): string {
    return this.deps.runtimeId;
  }

  /** 列出已登记工作区 */
  listWorkspaces(): RegisteredWorkspace[] {
    return this.deps.listWorkspaces();
  }

  /** 校验目标工作区 */
  private requireWorkspace(workspaceRoot: string): RegisteredWorkspace {
    const workspaces = this.deps.listWorkspaces();
    const workspace = findRegisteredWorkspace(workspaceRoot, workspaces);
    if (!workspace) {
      throw new Error('目标工作区未在 IDE 登记');
    }
    return workspace;
  }

  /** 读取线程并解析归属根 */
  private async requireThread(threadId: string): Promise<{
    thread: ChannelThreadSnapshotView;
    workspaceRoot: string;
  }> {
    const snapshot = await this.deps.readSnapshot();
    const thread = snapshot.threads.find((item) => item.id === threadId);
    if (!thread) {
      throw new Error('目标线程不存在');
    }
    const boundRoot = workspaceRootOfBinding(thread.workspaceRoot);
    if (!boundRoot) {
      throw new Error('目标线程没有可编排的工作区');
    }
    const workspace = this.requireWorkspace(boundRoot);
    return {
      thread: {
        threadId: thread.id,
        title: thread.title,
        workspaceRoot: thread.workspaceRoot ?? null,
        messages: snapshot.messages[thread.id] ?? [],
      },
      workspaceRoot: workspace.root,
    };
  }

  /** 判断线程是否属于目标工作区 */
  private threadBelongsToRoot(
    bound: string | null | undefined,
    workspaceRoot: string,
  ): boolean {
    const threadRoot = workspaceRootOfBinding(bound);
    return (
      threadRoot !== null &&
      normRootKey(threadRoot) === normRootKey(path.resolve(workspaceRoot))
    );
  }

  /** 列出目标工作区线程 */
  async listThreads(input: {
    workspaceRoot: string;
    query?: string;
    limit?: number;
  }): Promise<OrchestrationThreadSummary[]> {
    this.requireWorkspace(input.workspaceRoot);
    const snapshot = await this.deps.readSnapshot();
    const scoped = snapshot.threads.filter((thread) =>
      this.threadBelongsToRoot(thread.workspaceRoot, input.workspaceRoot),
    );
    const threads: OrchestrationThreadSummary[] = await Promise.all(
      scoped.map(async (thread) => {
        const messages = snapshot.messages[thread.id] ?? [];
        const last = [...messages]
          .reverse()
          .find(
            (message) =>
              (message.role === 'user' || message.role === 'assistant') &&
              message.content.trim(),
          );
        return {
          threadId: thread.id,
          title: thread.title,
          updatedAt: thread.updatedAt,
          running: await this.deps.isThreadRunning(thread.id),
          ...(last
            ? { lastMessagePreview: buildMessagePreview(last.content) }
            : {}),
        };
      }),
    );
    const limited = threads
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, Math.max(1, Math.min(50, input.limit ?? 20)));
    if (!input.query?.trim()) {
      return limited;
    }
    return matchThreadCandidates(limited, input.query).matches;
  }

  /** 创建目标线程 */
  async createThread(input: {
    workspaceRoot: string;
    title: string;
  }): Promise<string> {
    this.requireWorkspace(input.workspaceRoot);
    const yunaWinId = this.deps.resolveTargetWindow(input.workspaceRoot);
    const created = await this.deps.runChatRpcAction(
      'threads:create',
      [input.workspaceRoot],
      yunaWinId,
    );
    const threadId = typeof created.id === 'string' ? created.id : '';
    if (!created.ok || !threadId) {
      throw new Error(created.error ?? '目标线程创建失败');
    }
    const title = input.title.trim().slice(0, 100) || '[渠道] 新会话';
    await this.deps.runChatRpcAction(
      'threads:rename',
      [threadId, title],
      yunaWinId,
    );
    return threadId;
  }

  /** 读取目标线程最近消息 */
  async readThread(input: {
    threadId: string;
    limit?: number;
  }): Promise<ChannelThreadReadResult> {
    const { thread, workspaceRoot } = await this.requireThread(input.threadId);
    return {
      threadId: thread.threadId,
      title: thread.title,
      workspaceRoot,
      messages: sanitizeRecentMessages(thread.messages, input.limit ?? 20),
    };
  }

  /** 发送进度回执 */
  private async sendProgress(
    input: Pick<
      ChannelThreadSendInput,
      'channelType' | 'accountId' | 'externalChatId'
    >,
    text: string,
  ): Promise<boolean> {
    try {
      await this.deps.sendChannelMessage({
        channelType: input.channelType,
        accountId: input.accountId,
        externalChatId: input.externalChatId,
        text,
      });
      return true;
    } catch {
      return false;
    }
  }

  /** 更新任务状态（非法迁移跳过） */
  private async updateTaskStatus(
    task: ChannelOrchestrationTaskRecord,
    status: ChannelOrchestrationTaskStatus,
    patch: Partial<ChannelOrchestrationTaskRecord> = {},
  ): Promise<ChannelOrchestrationTaskRecord> {
    const nextStatus = canTransitionTaskStatus(task.status, status)
      ? status
      : task.status;
    const next: ChannelOrchestrationTaskRecord = {
      ...task,
      ...patch,
      status: nextStatus,
      updatedAt: patch.updatedAt ?? this.deps.now(),
    };
    await this.deps.taskStore.update(task.id, {
      ...patch,
      status: nextStatus,
      updatedAt: next.updatedAt,
    });
    return next;
  }

  /** 完成任务 */
  private async completeTask(
    task: ChannelOrchestrationTaskRecord,
    reply: string,
  ): Promise<ChannelOrchestrationTaskRecord> {
    return this.updateTaskStatus(task, 'completed', {
      lastReply: reply,
      completedAt: this.deps.now(),
    });
  }

  /** 派发目标线程任务 */
  async sendToThread(input: ChannelThreadSendInput): Promise<ChannelThreadSendResult> {
    if (input.chatKind !== 'direct') {
      return {
        taskId: '',
        threadId: input.targetThreadId,
        status: 'error',
        error: '工作区编排仅私聊可用',
        progressSent: false,
      };
    }
    const { thread, workspaceRoot } = await this.requireThread(
      input.targetThreadId,
    );
    const baselineCount = thread.messages.length;
    const now = this.deps.now();
    const taskId = `channel-task-${now}-${randomUUID().slice(0, 8)}`;
    const task: ChannelOrchestrationTaskRecord = {
      id: taskId,
      channelType: input.channelType,
      accountId: input.accountId,
      externalChatId: input.externalChatId,
      senderId: input.senderId,
      chatKind: input.chatKind,
      supervisorThreadId: input.supervisorThreadId,
      workspaceRoot,
      targetThreadId: thread.threadId,
      targetThreadTitle: thread.title,
      requestText: input.text,
      status: 'queued',
      waitSeconds: normalizeWaitSeconds(input.waitSeconds),
      baselineMessageCount: baselineCount,
      runtimeId: this.deps.runtimeId,
      lastReply: '',
      error: '',
      createdAt: now,
      startedAt: 0,
      completedAt: 0,
      updatedAt: now,
    };
    await this.deps.taskStore.createTask(task);

    const progressText = `已定位到 ${workspaceRoot} / ${thread.title}，开始推进。`;
    const progressSent = await this.sendProgress(input, progressText);

    const text = buildChannelTaskPrompt({
      channelType: input.channelType,
      senderName: input.senderName,
      senderId: input.senderId,
      text: input.text,
    });
    const yunaWinId = this.deps.resolveTargetWindow(workspaceRoot);
    let dispatched: IdeChatRpcResp;
    try {
      dispatched = await this.deps.runChatRpcAction(
        'chat:send',
        [{ threadId: thread.threadId, text, modelText: text }],
        yunaWinId,
      );
    } catch (error) {
      dispatched = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    let runningTask: ChannelOrchestrationTaskRecord;
    if (dispatched.ok) {
      runningTask = await this.updateTaskStatus(task, 'running', {
        startedAt: this.deps.now(),
      });
    } else if (dispatched.error === 'chat-in-flight') {
      let queued: IdeChatRpcResp;
      try {
        queued = await this.deps.runChatRpcAction(
          'queue:enqueue',
          [{ threadId: thread.threadId, text, modelText: text }],
          yunaWinId,
        );
      } catch (error) {
        queued = {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      if (!queued.ok) {
        const failed = await this.updateTaskStatus(task, 'failed', {
          error: queued.error ?? '目标线程忙碌',
          completedAt: this.deps.now(),
        });
        return {
          taskId: failed.id,
          threadId: thread.threadId,
          status: 'error',
          error: failed.error,
          progressSent,
        };
      }
      runningTask = await this.updateTaskStatus(task, 'queued');
    } else {
      const failed = await this.updateTaskStatus(task, 'failed', {
        error: dispatched.error ?? '目标线程派发失败',
        completedAt: this.deps.now(),
      });
      return {
        taskId: failed.id,
        threadId: thread.threadId,
        status: 'error',
        error: failed.error,
        progressSent,
      };
    }

    if (runningTask.waitSeconds === 0) {
      return {
        taskId: runningTask.id,
        threadId: thread.threadId,
        status: 'accepted',
        progressSent,
      };
    }

    const deadline = this.deps.now() + runningTask.waitSeconds * 1000;
    while (this.deps.now() < deadline) {
      await this.deps.sleep(500);
      const latest = (await this.deps.readSnapshot()).messages[thread.threadId] ?? [];
      const reply = pickNewAssistantReply(
        latest,
        runningTask.baselineMessageCount,
      );
      const running = await this.deps.isThreadRunning(thread.threadId);
      if (reply && !running) {
        const completed = await this.completeTask(runningTask, reply);
        return {
          taskId: completed.id,
          threadId: thread.threadId,
          status: 'ok',
          reply,
          progressSent,
        };
      }
    }

    const latest = (await this.deps.readSnapshot()).messages[thread.threadId] ?? [];
    const reply = pickNewAssistantReply(latest, runningTask.baselineMessageCount);
    const current = (await this.deps.taskStore.get(runningTask.id)) ?? runningTask;
    const stillRunning = await this.deps.isThreadRunning(thread.threadId);
    if (reply && !stillRunning) {
      const completed = await this.completeTask(current, reply);
      return {
        taskId: completed.id,
        threadId: thread.threadId,
        status: 'ok',
        reply,
        progressSent,
      };
    }
    if (stillRunning || current.status === 'queued') {
      return {
        taskId: current.id,
        threadId: thread.threadId,
        status: 'accepted',
        progressSent,
      };
    }
    const timedOut = await this.updateTaskStatus(current, 'timed_out', {
      error: '等待目标线程结果超时',
      completedAt: this.deps.now(),
    });
    return {
      taskId: timedOut.id,
      threadId: thread.threadId,
      status: 'timeout',
      error: timedOut.error,
      progressSent,
    };
  }

  /** 查询任务（按来源隔离） */
  async getTask(input: {
    taskId: string;
    channelType: string;
    accountId: string;
    externalChatId: string;
  }): Promise<ChannelOrchestrationTaskRecord | null> {
    const task = await this.deps.taskStore.get(input.taskId);
    if (!task) {
      return null;
    }
    if (
      task.channelType !== input.channelType ||
      task.accountId !== input.accountId ||
      task.externalChatId !== input.externalChatId
    ) {
      return null;
    }
    return task;
  }

  /** 取消任务 */
  async cancelTask(input: {
    taskId: string;
    channelType: string;
    accountId: string;
    externalChatId: string;
  }): Promise<boolean> {
    const task = await this.getTask(input);
    if (!task || isTerminalTaskStatus(task.status)) {
      return false;
    }
    const yunaWinId = this.deps.resolveTargetWindow(task.workspaceRoot);
    await this.deps.runChatRpcAction(
      'chat:abort',
      [task.targetThreadId],
      yunaWinId,
    );
    await this.updateTaskStatus(task, 'canceled', {
      completedAt: this.deps.now(),
      error: '用户取消',
    });
    return true;
  }

  /** 推进单个后台任务（任务泵调用） */
  async pollTask(
    task: ChannelOrchestrationTaskRecord,
  ): Promise<ChannelOrchestrationTaskRecord> {
    if (isTerminalTaskStatus(task.status)) {
      return task;
    }
    const snapshot = await this.deps.readSnapshot();
    if (!snapshot.threads.some((thread) => thread.id === task.targetThreadId)) {
      return this.updateTaskStatus(task, 'failed', {
        error: '目标线程已删除',
        completedAt: this.deps.now(),
      });
    }
    const reply = pickNewAssistantReply(
      snapshot.messages[task.targetThreadId] ?? [],
      task.baselineMessageCount,
    );
    const running = await this.deps.isThreadRunning(task.targetThreadId);
    if (reply && !running) {
      return this.completeTask(task, reply);
    }
    if (running && task.status === 'queued') {
      return this.updateTaskStatus(task, 'running', {
        startedAt: this.deps.now(),
      });
    }
    if (task.status === 'queued' && this.deps.now() - task.createdAt > 30_000) {
      return this.updateTaskStatus(task, 'failed', {
        error: '目标线程排队后未开始执行',
        completedAt: this.deps.now(),
      });
    }
    if (this.deps.now() - task.createdAt > 30 * 60 * 1000) {
      return this.updateTaskStatus(task, 'timed_out', {
        error: '任务执行超时',
        completedAt: this.deps.now(),
      });
    }
    return task;
  }
}

/** 默认单例 */
export const channelOrchestratorService = new ChannelOrchestratorService();
