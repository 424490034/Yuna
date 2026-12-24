/**
 * 轮次动作纯逻辑单测：菜单可用性、重试落点、回退截断索引、草稿快照、并发锁与撤销幂等。
 */
import {
  buildTurnActionAvailability,
  cloneComposerSegments,
  countTurnsAfter,
  createRewindUndoRegistry,
  createTurnActionLock,
  findPersistedMessageIndex,
  resolveRetryUserIndex,
  resolveRewindKeepCount,
} from '../../../../../../agent-chat/src/utils/turnActionsCore';
import type { ChatMessage } from '../../../../../../agent-chat/src/types/threadTypes';
import type { ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';

/** 构造基础消息 */
function message(partial: Partial<ChatMessage> & Pick<ChatMessage, 'role'>): ChatMessage {
  return { content: 'text', ...partial };
}

describe('buildTurnActionAvailability', () => {
  it('用户已落库且空闲时开放除继续外的五个动作', () => {
    const items = buildTurnActionAvailability({
      role: 'user',
      persisted: true,
      awaitingReply: false,
      hasContent: true,
      retryUserIndex: 0,
    });
    expect(items.map((item) => item.id)).toEqual([
      'copy',
      'edit',
      'retry',
      'continue',
      'rewind',
      'fork',
    ]);
    const enabled = Object.fromEntries(items.map((item) => [item.id, item.enabled]));
    expect(enabled.continue).toBe(false);
    expect(enabled.copy).toBe(true);
    expect(enabled.edit).toBe(true);
    expect(enabled.retry).toBe(true);
    expect(enabled.rewind).toBe(true);
    expect(enabled.fork).toBe(true);
  });

  it('末条助手消息空闲时开放继续执行', () => {
    const items = buildTurnActionAvailability({
      role: 'assistant',
      persisted: true,
      awaitingReply: false,
      hasContent: true,
      retryUserIndex: 0,
      isLastMessage: true,
    });
    const enabled = Object.fromEntries(items.map((item) => [item.id, item.enabled]));
    expect(enabled.continue).toBe(true);
    expect(enabled.edit).toBe(false);
  });

  it('非末条助手消息不开放继续执行', () => {
    const items = buildTurnActionAvailability({
      role: 'assistant',
      persisted: true,
      awaitingReply: false,
      hasContent: true,
      retryUserIndex: 0,
      isLastMessage: false,
    });
    const enabled = Object.fromEntries(items.map((item) => [item.id, item.enabled]));
    expect(enabled.continue).toBe(false);
  });

  it('助手消息不开放编辑重发，等待中关闭落库动作与继续', () => {
    const items = buildTurnActionAvailability({
      role: 'assistant',
      persisted: true,
      awaitingReply: true,
      hasContent: true,
      retryUserIndex: 0,
      isLastMessage: true,
    });
    const enabled = Object.fromEntries(items.map((item) => [item.id, item.enabled]));
    expect(enabled.edit).toBe(false);
    expect(enabled.retry).toBe(false);
    expect(enabled.continue).toBe(false);
    expect(enabled.rewind).toBe(false);
    expect(enabled.fork).toBe(false);
    expect(enabled.copy).toBe(true);
  });

  it('未落库消息只保留复制', () => {
    const items = buildTurnActionAvailability({
      role: 'user',
      persisted: false,
      awaitingReply: false,
      hasContent: true,
      retryUserIndex: -1,
    });
    expect(items.filter((item) => item.enabled).map((item) => item.id)).toEqual(['copy']);
  });
});

describe('resolveRetryUserIndex', () => {
  const messages: ChatMessage[] = [
    message({ role: 'user', id: 'u1' }),
    message({ role: 'assistant', id: 'a1' }),
    message({ role: 'user', id: 'aside', meta: { advisor: { notes: [], at: 1 } } }),
    message({ role: 'assistant', id: 'a2' }),
  ];

  it('助手消息回落到最近一条普通用户消息', () => {
    expect(resolveRetryUserIndex(messages, 3)).toBe(0);
  });

  it('纯旁注用户消息不参与重试', () => {
    const asideOnly: ChatMessage[] = [
      message({ role: 'user', id: 'u1' }),
      message({ role: 'assistant', id: 'a1' }),
      message({ role: 'user', id: 'aside', meta: { asyncJob: { jobId: 'j', type: 't', status: 'done', startTime: 0, label: 'l' } } }),
    ];
    expect(resolveRetryUserIndex(asideOnly, 2)).toBe(-1);
  });
});

describe('回退截断索引', () => {
  const messages: ChatMessage[] = [
    message({ role: 'user', id: 'u1' }),
    message({ role: 'assistant', id: 'a1' }),
    message({ role: 'user', id: 'u2' }),
    message({ role: 'assistant', id: 'a2' }),
  ];

  it('保留目标消息本身', () => {
    expect(resolveRewindKeepCount(messages.length, 1)).toBe(2);
  });

  it('非法下标返回 -1', () => {
    expect(resolveRewindKeepCount(messages.length, -1)).toBe(-1);
    expect(resolveRewindKeepCount(messages.length, messages.length)).toBe(-1);
    expect(resolveRewindKeepCount(0, 0)).toBe(-1);
  });

  it('统计被截断的用户轮次', () => {
    expect(countTurnsAfter(messages, 1)).toBe(1);
    expect(countTurnsAfter(messages, 3)).toBe(0);
  });
});

describe('草稿快照与恢复', () => {
  it('克隆后修改不影响原草稿', () => {
    const draft: ComposerSegment[] = [
      { id: 's1', kind: 'text', text: 'hello' },
      { id: 's2', kind: 'file', path: 'src/a.ts' },
    ];
    const snapshot = cloneComposerSegments(draft);
    expect(snapshot).not.toBe(draft);
    snapshot[0] = { id: 's1', kind: 'text', text: 'changed' };
    expect(draft[0]).toEqual({ id: 's1', kind: 'text', text: 'hello' });
  });
});

describe('并发锁', () => {
  it('同一时刻只允许一个动作获取锁', () => {
    const lock = createTurnActionLock();
    expect(lock.tryAcquire()).toBe(true);
    expect(lock.tryAcquire()).toBe(false);
    lock.release();
    expect(lock.tryAcquire()).toBe(true);
  });
});

describe('撤销登记表', () => {
  it('令牌取出即消费，重复消费返回 null', () => {
    const registry = createRewindUndoRegistry();
    const token = registry.put({
      threadId: 't1',
      leafEntryId: 'leaf-1',
      draftSegments: [{ id: 's1', kind: 'text', text: 'draft' }],
    });
    expect(registry.take(token)).toEqual({
      threadId: 't1',
      leafEntryId: 'leaf-1',
      draftSegments: [{ id: 's1', kind: 'text', text: 'draft' }],
    });
    expect(registry.take(token)).toBeNull();
  });
});

describe('findPersistedMessageIndex', () => {
  it('按消息 id 定位并忽略空 id', () => {
    const messages: ChatMessage[] = [
      message({ role: 'user', id: 'u1' }),
      message({ role: 'assistant' }),
    ];
    expect(findPersistedMessageIndex(messages, 'u1')).toBe(0);
    expect(findPersistedMessageIndex(messages, '')).toBe(-1);
    expect(findPersistedMessageIndex(messages, 'missing')).toBe(-1);
  });
});
