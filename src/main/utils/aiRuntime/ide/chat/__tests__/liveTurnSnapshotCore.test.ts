/**
 * liveTurnSnapshotCore 单测：片段提取、分桶合并、首 token 记账与超限截断
 */

import {
  LIVE_TURN_MAX_FRAGMENTS,
  appendLiveTurnFragment,
  createLiveTurnAccumulator,
  hasLiveTurnContent,
  isLiveTurnTerminalEvent,
  liveTurnScopeKey,
  readLiveTurnScope,
  readLiveTurnThreadId,
  snapshotLiveTurn,
  toLiveTurnFragment,
} from '../liveTurnSnapshotCore';
import type { LiveTeamRoleScope } from '../../../../../../shared/ide/liveTurn';

/** 专家角色域样例 */
function specialistScope(taskId = 't1'): LiveTeamRoleScope {
  return {
    teamTaskId: taskId,
    teamExpertId: 'e1',
    teamRoleKind: 'specialist',
    teamExpertName: '前端',
    teamRoleType: 'frontend',
  };
}

describe('toLiveTurnFragment 事件筛选', () => {
  it('正文与思考增量按原文收录', () => {
    expect(toLiveTurnFragment({ threadId: 't1', type: 'delta', text: 'hi' })).toEqual({
      type: 'delta',
      text: 'hi',
    });
    expect(
      toLiveTurnFragment({ threadId: 't1', type: 'thinking_delta', text: 'think' }),
    ).toEqual({ type: 'thinking_delta', text: 'think' });
  });

  it('空正文增量不收录（避免空片段膨胀）', () => {
    expect(toLiveTurnFragment({ threadId: 't1', type: 'delta', text: '' })).toBeNull();
  });

  it('子代理流（parentToolCallId）一律不写入主聊天快照', () => {
    expect(
      toLiveTurnFragment({
        threadId: 't1',
        type: 'delta',
        text: 'sub',
        parentToolCallId: 'call-1',
      }),
    ).toBeNull();
  });

  it('工具类事件按字段映射', () => {
    expect(
      toLiveTurnFragment({
        threadId: 't1',
        type: 'tool_call',
        name: 'bash',
        args: '{"cmd":"ls"}',
        toolCallId: 'c1',
      }),
    ).toEqual({ type: 'tool_call', name: 'bash', args: '{"cmd":"ls"}', toolCallId: 'c1' });

    expect(
      toLiveTurnFragment({
        threadId: 't1',
        type: 'tool_result',
        name: 'bash',
        result: 'ok',
        success: true,
        toolCallId: 'c1',
        mediaPath: '/tmp/a.png',
        displayTargets: ['a.png'],
      }),
    ).toEqual({
      type: 'tool_result',
      name: 'bash',
      result: 'ok',
      success: true,
      toolCallId: 'c1',
      mediaPath: '/tmp/a.png',
      displayTargets: ['a.png'],
    });

    expect(
      toLiveTurnFragment({
        threadId: 't1',
        type: 'tool_input_delta',
        name: 'bash',
        partialJson: '{"cmd"',
        index: 0,
      }),
    ).toEqual({ type: 'tool_input_delta', name: 'bash', partialJson: '{"cmd"', index: 0 });

    expect(
      toLiveTurnFragment({
        threadId: 't1',
        type: 'tool_progress',
        name: 'bash',
        phase: 'running',
        detail: 'ls',
      }),
    ).toEqual({ type: 'tool_progress', name: 'bash', phase: 'running', detail: 'ls' });
  });

  it('渲染细节事件缺 details 对象时丢弃', () => {
    expect(
      toLiveTurnFragment({ threadId: 't1', type: 'tool_render_details', toolCallId: 'c1' }),
    ).toBeNull();
    expect(
      toLiveTurnFragment({
        threadId: 't1',
        type: 'tool_render_details',
        toolCallId: 'c1',
        details: { read: { path: 'a.ts' } },
      }),
    ).toEqual({
      type: 'tool_render_details',
      toolCallId: 'c1',
      details: { read: { path: 'a.ts' } },
    });
  });

  it('未知类型与非对象载荷返回 null', () => {
    expect(toLiveTurnFragment({ threadId: 't1', type: 'team_phase', phase: 'planning' })).toBeNull();
    expect(toLiveTurnFragment(null)).toBeNull();
    expect(toLiveTurnFragment('delta')).toBeNull();
    expect(toLiveTurnFragment([{ type: 'delta' }])).toBeNull();
  });
});

describe('readLiveTurnScope 角色域解析', () => {
  it('完整角色域原样读取', () => {
    expect(
      readLiveTurnScope({ threadId: 't1', teamRoleScope: specialistScope() }),
    ).toEqual(specialistScope());
  });

  it('缺角色种类或任务 id 时视为无角色域', () => {
    expect(readLiveTurnScope({ teamRoleScope: { teamRoleKind: 'lead' } })).toBeNull();
    expect(readLiveTurnScope({ teamRoleScope: { teamTaskId: 't1' } })).toBeNull();
    expect(readLiveTurnScope({})).toBeNull();
  });

  it('未知角色类型回落 custom', () => {
    expect(
      readLiveTurnScope({
        teamRoleScope: { ...specialistScope(), teamRoleType: 'unknown' },
      })?.teamRoleType,
    ).toBe('custom');
  });

  it('桶键按任务+专家+种类唯一', () => {
    expect(liveTurnScopeKey(specialistScope())).toBe(
      liveTurnScopeKey({ ...specialistScope(), teamExpertName: '换了名字' }),
    );
    expect(liveTurnScopeKey(specialistScope())).not.toBe(
      liveTurnScopeKey(specialistScope('t2')),
    );
  });
});

describe('终态与线程归属读取', () => {
  it('done / error 视为终态', () => {
    expect(isLiveTurnTerminalEvent({ threadId: 't1', type: 'done' })).toBe(true);
    // info error 不清快照（可能是被拒绝的重复发送，运行中的那一轮仍在累积）
    expect(isLiveTurnTerminalEvent({ threadId: 't1', type: 'error' })).toBe(false);
    expect(isLiveTurnTerminalEvent({ threadId: 't1', type: 'delta', text: 'x' })).toBe(false);
  });

  it('读取线程 id，缺失返回空串', () => {
    expect(readLiveTurnThreadId({ threadId: 't1' })).toBe('t1');
    expect(readLiveTurnThreadId({})).toBe('');
    expect(readLiveTurnThreadId(undefined)).toBe('');
  });
});

describe('appendLiveTurnFragment 累积与合并', () => {
  it('相邻正文增量合并为同一片段并累积正文', () => {
    const state = createLiveTurnAccumulator('t1', 100, 100);
    appendLiveTurnFragment(state, { type: 'delta', text: 'he' }, 110);
    appendLiveTurnFragment(state, { type: 'delta', text: 'llo' }, 120);

    expect(state.text).toBe('hello');
    expect(state.fragments).toEqual([{ type: 'delta', text: 'hello' }]);
    expect(state.firstTokenAt).toBe(110);
    expect(state.updatedAt).toBe(120);
  });

  it('思考与正文交替时各自独立成段，正文合并回未封口段', () => {
    const state = createLiveTurnAccumulator('t1', 100, 100);
    appendLiveTurnFragment(state, { type: 'thinking_delta', text: '想' }, 110);
    appendLiveTurnFragment(state, { type: 'delta', text: 'a' }, 120);
    appendLiveTurnFragment(state, { type: 'thinking_delta', text: '再想' }, 130);
    appendLiveTurnFragment(state, { type: 'delta', text: 'b' }, 140);

    expect(state.thinking).toBe('想再想');
    expect(state.text).toBe('ab');
    expect(state.fragments.map((f) => f.type)).toEqual([
      'thinking_delta',
      'delta',
      'thinking_delta',
      'delta',
    ]);
    // info 首 token 只记首次
    expect(state.firstTokenAt).toBe(110);
  });

  it('工具片段不与增量合并', () => {
    const state = createLiveTurnAccumulator('t1', 100, 100);
    appendLiveTurnFragment(state, { type: 'tool_call', name: 'bash', args: '{}', toolCallId: 'c1' }, 110);
    appendLiveTurnFragment(state, { type: 'tool_call', name: 'bash', args: '{}', toolCallId: 'c2' }, 120);
    expect(state.fragments).toHaveLength(2);
  });

  it('超过片段上限时截断最早片段，正文不丢', () => {
    const state = createLiveTurnAccumulator('t1', 100, 100);
    for (let i = 0; i < LIVE_TURN_MAX_FRAGMENTS + 50; i += 1) {
      appendLiveTurnFragment(
        state,
        { type: 'tool_call', name: 'bash', args: '{}', toolCallId: `c${i}` },
        200 + i,
      );
    }
    appendLiveTurnFragment(state, { type: 'delta', text: 'tail' }, 999);
    expect(state.fragments.length).toBeLessThanOrEqual(LIVE_TURN_MAX_FRAGMENTS);
    expect(state.fragments[state.fragments.length - 1]).toEqual({ type: 'delta', text: 'tail' });
    expect(state.text).toBe('tail');
  });

  it('团队角色片段进角色桶，不污染主聊天正文', () => {
    const state = createLiveTurnAccumulator('t1', 100, 100);
    appendLiveTurnFragment(state, { type: 'delta', text: '专家产出' }, 110, specialistScope());
    appendLiveTurnFragment(state, { type: 'delta', text: '主聊天' }, 120);

    expect(state.text).toBe('主聊天');
    expect(state.roles.size).toBe(1);
    const bucket = state.roles.get(liveTurnScopeKey(specialistScope()));
    expect(bucket?.text).toBe('专家产出');
    // info 团队片段不记主聊天首 token 时刻
    expect(state.firstTokenAt).toBe(120);
  });
});

describe('快照与空态判定', () => {
  it('空累积器无内容', () => {
    expect(hasLiveTurnContent(createLiveTurnAccumulator('t1', 1, 1))).toBe(false);
  });

  it('快照拷贝片段数组，外部改写不影响累积器', () => {
    const state = createLiveTurnAccumulator('t1', 100, 100);
    appendLiveTurnFragment(state, { type: 'delta', text: 'x' }, 110);
    const snapshot = snapshotLiveTurn(state);
    snapshot.fragments.push({ type: 'delta', text: 'y' });
    expect(state.fragments).toHaveLength(1);
    expect(snapshot.text).toBe('x');
    expect(snapshot.threadId).toBe('t1');
    expect(snapshot.startedAt).toBe(100);
  });

  it('角色桶随快照拷贝并按更新时间排序', () => {
    const state = createLiveTurnAccumulator('t1', 100, 100);
    appendLiveTurnFragment(state, { type: 'delta', text: 'A' }, 110, specialistScope('t1'));
    appendLiveTurnFragment(state, { type: 'delta', text: 'B' }, 130, specialistScope('t2'));

    const snapshot = snapshotLiveTurn(state);
    expect(snapshot.roles.map((role) => role.scope.teamTaskId)).toEqual(['t1', 't2']);
    snapshot.roles[0]!.scope.teamTaskId = 'changed';
    expect([...state.roles.values()][0]!.scope.teamTaskId).toBe('t1');
  });
});
