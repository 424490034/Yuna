/**
 * ChannelTaskPump 测试 — 覆盖终态通知文本与任务推进推送。
 */

import { buildTaskNotice, ChannelTaskPump } from '../ChannelTaskPump';
import type { ChannelOrchestrationTaskRecord } from '../ChannelTaskStore';

/** 构造任务记录 */
function task(
  overrides: Partial<ChannelOrchestrationTaskRecord> = {},
): ChannelOrchestrationTaskRecord {
  return {
    id: 'task-1',
    channelType: 'qq',
    accountId: 'bot-1',
    externalChatId: 'c2c:user-1',
    senderId: 'user-1',
    chatKind: 'direct',
    supervisorThreadId: 'supervisor-1',
    workspaceRoot: 'D:/work/main',
    targetThreadId: 'thread-1',
    targetThreadTitle: '登录页修复',
    requestText: '继续推进',
    status: 'running',
    waitSeconds: 30,
    baselineMessageCount: 0,
    runtimeId: 'runtime-1',
    lastReply: '',
    error: '',
    createdAt: 1,
    startedAt: 2,
    completedAt: 0,
    updatedAt: 3,
    ...overrides,
  };
}

describe('buildTaskNotice', () => {
  it('完成回报包含目标与结果', () => {
    const text = buildTaskNotice(
      task({ status: 'completed', lastReply: '已修复' }),
    );
    expect(text).toContain('【渠道任务完成】');
    expect(text).toContain('D:/work/main / 登录页修复');
    expect(text).toContain('已修复');
  });

  it('失败/超时/中断回报包含原因', () => {
    expect(
      buildTaskNotice(task({ status: 'failed', error: '执行失败' })),
    ).toContain('执行失败');
    expect(
      buildTaskNotice(task({ status: 'timed_out', error: '任务超时' })),
    ).toContain('任务超时');
    expect(
      buildTaskNotice(task({ status: 'interrupted', error: '应用重启' })),
    ).toContain('应用重启');
  });

  it('非终态不产生通知', () => {
    expect(buildTaskNotice(task({ status: 'running' }))).toBe('');
  });
});

describe('ChannelTaskPump', () => {
  it('任务进入终态时推送一次通知', async () => {
    const sent: string[] = [];
    const completed = task({
      status: 'completed',
      lastReply: '完成了',
    });
    const pump = new ChannelTaskPump({
      service: {
        runtimeId: 'runtime-1',
        pollTask: async () => completed,
      } as never,
      store: {
        listActive: async () => [task()],
        interruptForeignRuntime: async () => [],
      } as never,
      sendChannelMessage: async (input) => {
        sent.push(input.text);
      },
      now: () => 10,
      intervalMs: 1000,
    });
    await pump.tick();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('【渠道任务完成】');
  });

  it('任务仍活跃时不推送', async () => {
    const sent: string[] = [];
    const pump = new ChannelTaskPump({
      service: {
        runtimeId: 'runtime-1',
        pollTask: async () => task(),
      } as never,
      store: {
        listActive: async () => [task()],
        interruptForeignRuntime: async () => [],
      } as never,
      sendChannelMessage: async (input) => {
        sent.push(input.text);
      },
      now: () => 10,
      intervalMs: 1000,
    });
    await pump.tick();
    expect(sent).toHaveLength(0);
  });
});
