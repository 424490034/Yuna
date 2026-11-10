/**
 * ChannelOrchestratorService 测试 — 覆盖私聊门禁、进度回执、等待完成、
 * 超时转后台与目标线程忙碌排队。
 */

import path from 'node:path';
import type { IdeChatRpcResp } from '../../../ideAsync/chatRpc';
import { ChannelOrchestratorService } from '../ChannelOrchestratorService';
import type {
  ChannelOrchestrationTaskRecord,
  ChannelTaskStorePort,
} from '../ChannelTaskStore';
import type { ChannelChatSnapshotView } from '../ChannelOrchestratorService';

/** 内存任务存储 */
class MemoryTaskStore implements ChannelTaskStorePort {
  /** 任务表 */
  readonly tasks = new Map<string, ChannelOrchestrationTaskRecord>();

  /** 创建任务 */
  async createTask(record: ChannelOrchestrationTaskRecord): Promise<void> {
    this.tasks.set(record.id, { ...record });
  }

  /** 更新任务 */
  async update(
    id: string,
    patch: Partial<ChannelOrchestrationTaskRecord>,
  ): Promise<void> {
    const current = this.tasks.get(id);
    if (current) {
      this.tasks.set(id, { ...current, ...patch });
    }
  }

  /** 读取任务 */
  async get(id: string): Promise<ChannelOrchestrationTaskRecord | null> {
    return this.tasks.get(id) ?? null;
  }

  /** 活跃任务 */
  async listActive(): Promise<ChannelOrchestrationTaskRecord[]> {
    return [...this.tasks.values()].filter(
      (task) =>
        task.status === 'queued' ||
        task.status === 'running' ||
        task.status === 'waiting_input',
    );
  }

  /** 按目标线程列活跃任务 */
  async listActiveByTargetThread(
    threadId: string,
  ): Promise<ChannelOrchestrationTaskRecord[]> {
    return (await this.listActive()).filter(
      (task) => task.targetThreadId === threadId,
    );
  }

  /** 中断其他运行时任务 */
  async interruptForeignRuntime(): Promise<ChannelOrchestrationTaskRecord[]> {
    return [];
  }
}

/** 测试工作区根 */
const ROOT = path.resolve('D:/work/main');

/** 初始消息 */
const OLD_REPLY = { id: 'm-old', role: 'assistant', content: '旧回复' };

/** 构造服务与测试依赖 */
function setup(overrides: {
  running?: boolean;
  dispatchError?: string;
  reply?: string;
} = {}) {
  const store = new MemoryTaskStore();
  const sent: string[] = [];
  let now = 1_000;
  let running = overrides.running ?? false;
  const snapshot: ChannelChatSnapshotView = {
    threads: [
      {
        id: 'thread-1',
        title: '登录页修复',
        updatedAt: 1,
        workspaceRoot: `folder:${ROOT.replace(/\\/g, '/').toLowerCase()}`,
      },
    ],
    messages: { 'thread-1': [OLD_REPLY] },
  };
  const actions: string[] = [];
  const service = new ChannelOrchestratorService({
    listWorkspaces: () => [
      { root: ROOT, name: 'main', isCurrent: true },
    ],
    resolveTargetWindow: () => 'win-target',
    runChatRpcAction: async (action): Promise<IdeChatRpcResp> => {
      actions.push(action);
      if (action === 'chat:send') {
        if (overrides.dispatchError) {
          return { ok: false, error: overrides.dispatchError };
        }
        snapshot.messages['thread-1'] = [
          OLD_REPLY,
          { id: 'm-user', role: 'user', content: '任务' },
          ...(overrides.reply
            ? [{ id: 'm-new', role: 'assistant', content: overrides.reply }]
            : []),
        ];
        running = overrides.reply ? false : running;
        return { ok: true };
      }
      if (action === 'queue:enqueue') {
        return { ok: true };
      }
      return { ok: true, id: 'thread-created' };
    },
    isThreadRunning: async () => running,
    readSnapshot: async () => snapshot,
    sendChannelMessage: async (input) => {
      sent.push(input.text);
    },
    taskStore: store,
    now: () => now,
    sleep: async (ms) => {
      now += Math.max(ms, 1_000);
    },
    runtimeId: 'runtime-test',
  });
  return {
    service,
    store,
    sent,
    actions,
    snapshot,
    setRunning: (value: boolean) => {
      running = value;
    },
  };
}

/** 基础派发入参 */
const baseInput = {
  channelType: 'qq',
  accountId: 'bot-1',
  externalChatId: 'c2c:user-1',
  senderId: 'user-1',
  senderName: 'Sir',
  chatKind: 'direct',
  supervisorThreadId: 'supervisor-1',
  targetThreadId: 'thread-1',
  text: '继续推进登录页',
} as const;

describe('ChannelOrchestratorService 私聊门禁', () => {
  it('群聊直接拒绝且不创建任务', async () => {
    const ctx = setup();
    const result = await ctx.service.sendToThread({
      ...baseInput,
      chatKind: 'group',
    });
    expect(result.status).toBe('error');
    expect(result.error).toContain('仅私聊');
    expect(ctx.store.tasks.size).toBe(0);
  });
});

describe('ChannelOrchestratorService 派发', () => {
  it('派发前发送进度回执，完成后返回结果', async () => {
    const ctx = setup({ reply: '已完成登录页修复' });
    const result = await ctx.service.sendToThread({
      ...baseInput,
      waitSeconds: 30,
    });
    expect(result.status).toBe('ok');
    expect(result.reply).toBe('已完成登录页修复');
    expect(result.progressSent).toBe(true);
    expect(ctx.sent[0]).toContain('已定位到');
    expect(ctx.actions).toContain('chat:send');
    const task = await ctx.store.get(result.taskId);
    expect(task?.status).toBe('completed');
    expect(task?.requestText).toBe('继续推进登录页');
  });

  it('等待超时但线程仍在运行时返回 accepted', async () => {
    const ctx = setup({ running: true });
    const result = await ctx.service.sendToThread({
      ...baseInput,
      waitSeconds: 1,
    });
    expect(result.status).toBe('accepted');
    const task = await ctx.store.get(result.taskId);
    expect(task?.status).toBe('running');
  });

  it('目标线程忙碌时入队并返回 accepted', async () => {
    const ctx = setup({ dispatchError: 'chat-in-flight' });
    const result = await ctx.service.sendToThread({
      ...baseInput,
      waitSeconds: 0,
    });
    expect(result.status).toBe('accepted');
    expect(ctx.actions).toContain('queue:enqueue');
    const task = await ctx.store.get(result.taskId);
    expect(task?.status).toBe('queued');
  });

  it('派发失败返回 error 并落失败任务', async () => {
    const ctx = setup({ dispatchError: 'boom' });
    const result = await ctx.service.sendToThread(baseInput);
    expect(result.status).toBe('error');
    expect(result.error).toBe('boom');
    const task = await ctx.store.get(result.taskId);
    expect(task?.status).toBe('failed');
  });
});

describe('ChannelOrchestratorService 线程查询', () => {
  it('线程列表按已登记工作区过滤', async () => {
    const ctx = setup();
    const threads = await ctx.service.listThreads({ workspaceRoot: ROOT });
    expect(threads).toHaveLength(1);
    expect(threads[0].title).toBe('登录页修复');
  });

  it('未登记工作区拒绝', async () => {
    const ctx = setup();
    await expect(
      ctx.service.listThreads({ workspaceRoot: path.resolve('D:/work/other') }),
    ).rejects.toThrow('未在 IDE 登记');
  });

  it('读取线程返回最近消息', async () => {
    const ctx = setup();
    const result = await ctx.service.readThread({ threadId: 'thread-1' });
    expect(result.workspaceRoot).toBe(ROOT);
    expect(result.messages[0]).toEqual(OLD_REPLY);
  });
});
