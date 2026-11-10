/**
 * ChannelTaskPump — 编排任务后台泵
 *
 * 轮询活跃任务、推进状态、推送最终结果；应用重启后把其他运行时的
 * 活跃任务收敛为 interrupted，避免任务永久悬挂。
 */

import type { ChannelOrchestratorService } from './ChannelOrchestratorService';
import {
  channelOrchestratorService,
} from './ChannelOrchestratorService';
import { isTerminalTaskStatus } from './channelOrchestrationCore';
import type {
  ChannelOrchestrationTaskRecord,
  ChannelTaskStorePort,
} from './ChannelTaskStore';
import { channelTaskStore } from './ChannelTaskStore';

/** 任务泵依赖 */
export interface ChannelTaskPumpDeps {
  /** 编排服务 */
  service: ChannelOrchestratorService;
  /** 任务存储 */
  store: ChannelTaskStorePort;
  /** 发送渠道消息 */
  sendChannelMessage: (input: {
    channelType: string;
    accountId: string;
    externalChatId: string;
    text: string;
  }) => Promise<void>;
  /** 当前时间 */
  now: () => number;
  /** 轮询间隔 */
  intervalMs: number;
}

/** 默认发送实现 */
async function defaultSendChannelMessage(input: {
  channelType: string;
  accountId: string;
  externalChatId: string;
  text: string;
}): Promise<void> {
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
}

/** 构造默认依赖 */
function createDefaultDeps(
  service: ChannelOrchestratorService,
): ChannelTaskPumpDeps {
  return {
    service,
    store: channelTaskStore,
    sendChannelMessage: defaultSendChannelMessage,
    now: () => Date.now(),
    intervalMs: 1500,
  };
}

/** 生成终态通知 */
export function buildTaskNotice(
  task: ChannelOrchestrationTaskRecord,
): string {
  const target = `${task.workspaceRoot} / ${task.targetThreadTitle}`;
  switch (task.status) {
    case 'completed':
      return [`【渠道任务完成】${target}`, '', task.lastReply || '任务已完成。'].join('\n');
    case 'failed':
      return [`【渠道任务失败】${target}`, '', task.error || '目标线程执行失败。'].join('\n');
    case 'timed_out':
      return [`【渠道任务超时】${target}`, '', task.error || '任务执行超时。'].join('\n');
    case 'interrupted':
      return [`【渠道任务中断】${target}`, '', task.error || '应用重启导致任务中断。'].join('\n');
    default:
      return '';
  }
}

/** 渠道任务后台泵 */
export class ChannelTaskPump {
  /** 合并后的依赖 */
  private readonly deps: ChannelTaskPumpDeps;
  /** 定时器 */
  private timer: ReturnType<typeof setInterval> | null = null;
  /** 是否已启动 */
  private started = false;
  /** 是否正在执行 */
  private ticking = false;

  constructor(deps: Partial<ChannelTaskPumpDeps> = {}) {
    this.deps = {
      ...createDefaultDeps(channelOrchestratorService),
      ...deps,
    };
  }

  /** 启动任务泵（幂等） */
  ensureStarted(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    void this.recoverInterrupted();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.deps.intervalMs);
    const unref = (this.timer as { unref?: () => void }).unref;
    unref?.call(this.timer);
  }

  /** 停止任务泵（测试与退出） */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.started = false;
  }

  /** 收敛上一次进程遗留的任务并通知来源 */
  private async recoverInterrupted(): Promise<void> {
    try {
      const foreign = await this.deps.store.interruptForeignRuntime(
        this.deps.service.runtimeId,
        this.deps.now(),
      );
      for (const task of foreign) {
        await this.notify(task);
      }
    } catch {
      // info 恢复失败不阻塞后续任务
    }
  }

  /** 轮询一轮活跃任务 */
  async tick(): Promise<void> {
    if (this.ticking) {
      return;
    }
    this.ticking = true;
    try {
      const tasks = await this.deps.store.listActive();
      for (const task of tasks) {
        const next = await this.deps.service.pollTask(task);
        if (next.status !== task.status && isTerminalTaskStatus(next.status)) {
          await this.notify(next);
        }
      }
    } finally {
      this.ticking = false;
    }
  }

  /** 发送终态通知 */
  private async notify(task: ChannelOrchestrationTaskRecord): Promise<void> {
    const text = buildTaskNotice(task);
    if (!text) {
      return;
    }
    try {
      await this.deps.sendChannelMessage({
        channelType: task.channelType,
        accountId: task.accountId,
        externalChatId: task.externalChatId,
        text,
      });
    } catch {
      // info 渠道离线时任务结果保留在存储中，不阻塞任务泵
    }
  }
}

/** 默认单例 */
export const channelTaskPump = new ChannelTaskPump();
