/**
 * useDiscussionClientEvents reducer 纯函数测试：SSE 事件归约 + I2 多窗口 sessionId 归属过滤。
 * 事件带归属 sessionId 且与当前快照会话不一致时丢弃（骨架期基准为空串，一切带归属事件丢弃）；
 * 无归属事件放行兼容旧广播路径。
 */

import type { DiscussionEvent, DiscussionSnapshot } from '../../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import {
  buildCoreFromSnapshot,
  INITIAL_CORE_STATE,
  reduceDiscussionEvent,
} from '../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionClientEvents';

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
    brief: null,
    muted: false,
    moderatorOn: false,
    interruptOn: true,
    modelLabel: 'test-model',
  };
}

/** 构造状态事件（归属 sessionId 可选） */
function makeStateEvent(sessionId?: string): DiscussionEvent {
  return { type: 'state', phase: 'agent-speaking', elapsedSec: 5, sessionId };
}

describe('reduceDiscussionEvent 归属过滤（I2 多窗口）', () => {
  it('旧会话快照（state.sessionId 不同）不覆盖当前会话历史', () => {
    const state = buildCoreFromSnapshot(makeSnapshot('disc-a'));
    // info 旧连接首帧可能无顶层 sessionId，必须按 state.sessionId 判归属
    const foreignSnapshot = { type: 'snapshot', state: makeSnapshot('disc-b') } as DiscussionEvent;
    expect(reduceDiscussionEvent(state, foreignSnapshot)).toBe(state);
  });

  it('当前会话快照（state.sessionId 相同）正常全量替换', () => {
    const state = buildCoreFromSnapshot(makeSnapshot('disc-a'));
    const sameSnapshot = { type: 'snapshot', state: makeSnapshot('disc-a') } as DiscussionEvent;
    const next = reduceDiscussionEvent(state, sameSnapshot);
    expect(next).not.toBe(state);
    expect(next.snapshot?.sessionId).toBe('disc-a');
  });

  it('骨架期首帧快照允许建立基准（不被归属过滤丢弃）', () => {
    const next = reduceDiscussionEvent(INITIAL_CORE_STATE, {
      type: 'snapshot',
      state: makeSnapshot('disc-a'),
      sessionId: 'disc-a',
    } as DiscussionEvent);
    expect(next.snapshot?.sessionId).toBe('disc-a');
    expect(next.phase).toBe('listening');
  });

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

describe('主持人编排事件（Task 3.2）', () => {
  /** 主持人编排事件归属的基准会话状态 */
  function modState(): ReturnType<typeof buildCoreFromSnapshot> {
    return buildCoreFromSnapshot(makeSnapshot('disc-a'));
  }

  it('agent-working 事件记录 speaker', () => {
    const next = reduceDiscussionEvent(modState(), {
      type: 'agent-working',
      toolName: 'webSearch',
      speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' },
    });
    expect(next.agentWorking).toBe(true);
    expect(next.agentWorkingSpeaker?.name).toBe('前端专家');
  });

  it('agent-working 无 speaker 时清空上次 speaker', () => {
    const working = reduceDiscussionEvent(modState(), {
      type: 'agent-working',
      toolName: 'webSearch',
      speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' },
    });
    const next = reduceDiscussionEvent(working, { type: 'agent-working', toolName: 'readFile' });
    expect(next.agentWorkingSpeaker).toBeNull();
  });

  it('state 事件回落时一并清空 speaker', () => {
    const working = reduceDiscussionEvent(modState(), {
      type: 'agent-working',
      toolName: 'webSearch',
      speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' },
    });
    const next = reduceDiscussionEvent(working, makeStateEvent('disc-a'));
    expect(next.agentWorking).toBe(false);
    expect(next.agentWorkingSpeaker).toBeNull();
  });

  it('llm-delta 正文到达回落 working 并清空 speaker', () => {
    const working = reduceDiscussionEvent(modState(), {
      type: 'agent-working',
      toolName: 'webSearch',
      speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' },
    });
    const next = reduceDiscussionEvent(working, { type: 'llm-delta', turnId: 't1', delta: '方案如下' });
    expect(next.agentWorking).toBe(false);
    expect(next.agentWorkingSpeaker).toBeNull();
  });

  it('moderator-fallback 不入消息流（提示走通道旁路）', () => {
    const next = reduceDiscussionEvent(modState(), { type: 'moderator-fallback', message: '主持人分析失败，本轮回退直答' });
    expect(next.messages).toHaveLength(0);
    expect(next).toStrictEqual(modState()); // 核心 reducer 不改状态（default 放行），旁路在通道 hook
  });

  it('moderator-roster 写入本轮角色状态', () => {
    const next = reduceDiscussionEvent(modState(), {
      type: 'moderator-roster',
      participants: [
        { speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'analyzing' },
        { speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' }, status: 'thinking' },
      ],
    });
    expect(next.moderatorRoster).toHaveLength(2);
    expect(next.moderatorRoster?.[0].status).toBe('analyzing');
    expect(next.moderatorRoster?.[1].speaker.name).toBe('前端专家');
  });

  it('moderator-roster 空列表隐藏状态条', () => {
    const active = reduceDiscussionEvent(modState(), {
      type: 'moderator-roster',
      participants: [{ speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'done' }],
    });
    const next = reduceDiscussionEvent(active, { type: 'moderator-roster', participants: [] });
    expect(next.moderatorRoster).toBeNull();
  });

  it('用户新语音段落到达时清空上一轮角色状态', () => {
    const active = reduceDiscussionEvent(modState(), {
      type: 'moderator-roster',
      participants: [{ speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'done' }],
    });
    const next = reduceDiscussionEvent(active, {
      type: 'asr-final',
      segmentId: 'seg-2',
      text: '继续讨论',
      sessionId: 'disc-a',
    });
    expect(next.moderatorRoster).toBeNull();
  });

  it('打断事件清空角色状态', () => {
    const active = reduceDiscussionEvent(modState(), {
      type: 'moderator-roster',
      participants: [{ speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' }, status: 'speaking' }],
    });
    const next = reduceDiscussionEvent(active, { type: 'interrupted', epoch: 2 });
    expect(next.moderatorRoster).toBeNull();
  });

  it('快照恢复时带回本轮角色状态', () => {
    const snapshot = makeSnapshot('disc-a');
    const next = buildCoreFromSnapshot({
      ...snapshot,
      moderatorRoster: [
        { speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'done' },
        { speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' }, status: 'thinking' },
      ],
    });
    expect(next.moderatorRoster).toHaveLength(2);
  });
});
