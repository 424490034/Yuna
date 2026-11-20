/**
 * useDiscussionClientEvents reducer 纯函数测试：SSE 事件归约 + I2 多窗口 sessionId 归属过滤。
 * 事件带归属 sessionId 且与当前快照会话不一致时丢弃（骨架期基准为空串，一切带归属事件丢弃）；
 * 无归属事件放行兼容旧广播路径。
 */

import type { DiscussionEvent, DiscussionSnapshot } from '../../../../../../../../../shared/ide/discussionSettings';
import {
  buildCoreFromSnapshot,
  INITIAL_CORE_STATE,
  reduceDiscussionEvent,
} from '../useDiscussionClientEvents';

/** 构造会话快照（最小字段，sessionId 可指定） */
function makeSnapshot(sessionId: string): DiscussionSnapshot {
  return {
    sessionId,
    phase: 'listening',
    depth: 2,
    elapsedSec: 0,
    messages: [],
    rail: { focus: '', rootQuestion: '未锁定', you: '', understanding: '', advice: '', persisted: false },
    pending: null,
    epoch: 0,
    ttsEpoch: 0,
    brief: null,
    muted: false,
    modelLabel: 'test-model',
  };
}

/** 构造状态事件（归属 sessionId 可选） */
function makeStateEvent(sessionId?: string): DiscussionEvent {
  return { type: 'state', phase: 'agent-speaking', elapsedSec: 5, sessionId };
}

describe('reduceDiscussionEvent 归属过滤（I2 多窗口）', () => {
  it('快照会话 A 收到会话 B 归属事件不更新状态', () => {
    const state = buildCoreFromSnapshot(makeSnapshot('disc-a'));

    const next = reduceDiscussionEvent(state, makeStateEvent('disc-b'));

    expect(next).toBe(state);
    expect(next.phase).toBe('listening');
  });

  it('快照会话 A 收到会话 A 归属事件正常更新', () => {
    const state = buildCoreFromSnapshot(makeSnapshot('disc-a'));

    const next = reduceDiscussionEvent(state, makeStateEvent('disc-a'));

    expect(next.phase).toBe('agent-speaking');
    expect(next.elapsedSec).toBe(5);
  });

  it('骨架期（无快照）收到带归属事件丢弃', () => {
    const next = reduceDiscussionEvent(INITIAL_CORE_STATE, makeStateEvent('disc-a'));

    expect(next).toBe(INITIAL_CORE_STATE);
    expect(next.phase).toBe('idle');
  });

  it('无归属事件放行（向后兼容旧广播路径）', () => {
    const state = buildCoreFromSnapshot(makeSnapshot('disc-a'));

    const next = reduceDiscussionEvent(state, makeStateEvent());

    expect(next.phase).toBe('agent-speaking');
  });

  it('归属过滤后同会话 asr-final 仍正常入历史（跨会话 asr-final 丢弃）', () => {
    const state = buildCoreFromSnapshot(makeSnapshot('disc-a'));

    const foreign = reduceDiscussionEvent(state, {
      type: 'asr-final',
      segmentId: 'seg-1',
      text: '外来字幕',
      sessionId: 'disc-b',
    });
    expect(foreign).toBe(state);

    const own = reduceDiscussionEvent(state, { type: 'asr-final', segmentId: 'seg-1', text: '本会话字幕', sessionId: 'disc-a' });
    expect(own.messages).toHaveLength(1);
    expect(own.messages[0]).toMatchObject({ id: 'seg-1', text: '本会话字幕' });
  });
});
