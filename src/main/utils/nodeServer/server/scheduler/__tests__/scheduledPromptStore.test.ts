/**
 * scheduledPromptStore 单测：kind 持久化、行映射与损坏数据回退。
 */

import {
  rowToScheduledPrompt,
  scheduledPromptToRowData,
} from '../scheduledPromptStore';
import type { ScheduledPromptRow } from '../scheduledPromptStoreParse';
import type { ScheduledPromptTask } from '../scheduledPromptTypes';

/** 构造定时提示任务 */
function makeTask(patch: Partial<ScheduledPromptTask> = {}): ScheduledPromptTask {
  return {
    id: 'spr.demo',
    kind: 'prompt',
    prompt: '提醒我喝水',
    source: 'clock',
    expression: '14:05',
    dueAt: 1_700_000_000_000,
    status: 'pending',
    threadId: null,
    attemptCount: 0,
    lastAttemptAt: null,
    lastError: null,
    deliveredAt: null,
    createdAt: 1_600_000_000_000,
    updatedAt: 1_600_000_000_000,
    ...patch,
  };
}

/** 由任务构造完整行（补齐自增主键与时间列） */
function makeRow(task: ScheduledPromptTask): ScheduledPromptRow {
  return {
    id: 1,
    taskId: task.id,
    kind: task.kind,
    prompt: task.prompt,
    source: task.source,
    expression: task.expression,
    dueAt: task.dueAt,
    status: task.status,
    threadId: task.threadId,
    attemptCount: task.attemptCount,
    lastAttemptAt: task.lastAttemptAt,
    lastError: task.lastError,
    deliveredAt: task.deliveredAt,
    createTime: task.createdAt,
    updateTime: task.updatedAt,
  };
}

describe('scheduledPromptToRowData', () => {
  it('持久化 kind 与全部业务字段', () => {
    const data = scheduledPromptToRowData(
      makeTask({ status: 'delivered', attemptCount: 2, threadId: 'thread-1' }),
    );
    expect(data.kind).toBe('prompt');
    expect(data.source).toBe('clock');
    expect(data.status).toBe('delivered');
    expect(data.attemptCount).toBe(2);
    expect(data.threadId).toBe('thread-1');
  });
});

describe('rowToScheduledPrompt', () => {
  it('完整行回载为任务定义', () => {
    const task = makeTask({
      source: 'duration',
      expression: '2h30m',
      status: 'delivered',
      attemptCount: 1,
      threadId: 'thread-1',
      deliveredAt: 1_700_000_100_000,
    });
    const loaded = rowToScheduledPrompt(makeRow(task));
    expect(loaded).toEqual(task);
    expect(loaded.kind).toBe('prompt');
  });

  it('损坏状态/来源回退安全默认值', () => {
    const loaded = rowToScheduledPrompt({
      ...makeRow(makeTask()),
      status: 'weird',
      source: 'later',
      attemptCount: -3,
      dueAt: Number.NaN,
    });
    expect(loaded.status).toBe('pending');
    expect(loaded.source).toBe('clock');
    expect(loaded.attemptCount).toBe(0);
    expect(loaded.dueAt).toBe(0);
  });

  it('空线程与失败原因归一为 null', () => {
    const loaded = rowToScheduledPrompt({
      ...makeRow(makeTask()),
      threadId: '   ',
      lastError: '',
    });
    expect(loaded.threadId).toBeNull();
    expect(loaded.lastError).toBeNull();
  });
});
