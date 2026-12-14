/**
 * liveTurnSnapshotStore 单测：登记表生命周期（懒创建 / 终态收敛 / 角色桶 / 起点覆盖）
 */

import {
  beginLiveTurn,
  clearLiveTurnSnapshot,
  observeLiveTurnEvent,
  readLiveTurnSnapshot,
  resetLiveTurnSnapshotsForTest,
} from '../liveTurnSnapshotStore';
import type { LiveTeamRoleScope } from '../../../../../../shared/ide/liveTurn';

/** 专家角色域样例 */
function specialistScope(taskId: string): LiveTeamRoleScope {
  return {
    teamTaskId: taskId,
    teamExpertId: 'e1',
    teamRoleKind: 'specialist',
    teamExpertName: '前端',
    teamRoleType: 'frontend',
  };
}

describe('liveTurnSnapshotStore', () => {
  beforeEach(() => {
    resetLiveTurnSnapshotsForTest();
  });

  it('首个片段懒创建累积器并可读回正文', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'hi' }, 1000);
    const snapshot = readLiveTurnSnapshot('t1');
    expect(snapshot?.text).toBe('hi');
    expect(snapshot?.fragments).toEqual([{ type: 'delta', text: 'hi' }]);
  });

  it('beginLiveTurn 覆盖旧残留并以权威起点为准', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'old' }, 1000);
    beginLiveTurn('t1', 1500, 1500);
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'new' }, 1600);
    expect(readLiveTurnSnapshot('t1')?.text).toBe('new');
    expect(readLiveTurnSnapshot('t1')?.startedAt).toBe(1500);
  });

  it('运行态起点覆盖快照起点（重进后计时以派发时刻计）', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'x' }, 1000);
    expect(readLiveTurnSnapshot('t1', 800)?.startedAt).toBe(800);
  });

  it('无作用域的 done 清除整条快照', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'x' }, 1000);
    observeLiveTurnEvent({ threadId: 't1', type: 'done', text: '' }, 1100);
    expect(readLiveTurnSnapshot('t1')).toBeNull();
  });

  it('子代理终态不清除主轮次快照', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'x' }, 1000);
    observeLiveTurnEvent(
      { threadId: 't1', type: 'done', text: '', parentToolCallId: 'call-1' },
      1100,
    );
    expect(readLiveTurnSnapshot('t1')?.text).toBe('x');
  });

  it('团队角色 done 只收敛该角色桶，其余角色继续累积', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'A' }, 1000);
    observeLiveTurnEvent(
      { threadId: 't1', teamRoleScope: specialistScope('t1'), type: 'delta', text: 'B' },
      1000,
    );
    observeLiveTurnEvent(
      { threadId: 't1', teamRoleScope: specialistScope('t1'), type: 'done', text: '' },
      1100,
    );
    const snapshot = readLiveTurnSnapshot('t1');
    expect(snapshot?.roles).toHaveLength(0);
    expect(snapshot?.text).toBe('A');
  });

  it('团队角色 error 同样收敛该角色桶（失败不外溢成主聊天终态）', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'A' }, 1000);
    observeLiveTurnEvent(
      { threadId: 't1', teamRoleScope: specialistScope('t1'), type: 'delta', text: 'B' },
      1000,
    );
    observeLiveTurnEvent(
      { threadId: 't1', teamRoleScope: specialistScope('t1'), type: 'error', message: 'boom' },
      1100,
    );
    const snapshot = readLiveTurnSnapshot('t1');
    expect(snapshot?.roles).toHaveLength(0);
    expect(snapshot?.text).toBe('A');
  });

  it('无作用域 error 不清除运行中轮次快照', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'x' }, 1000);
    observeLiveTurnEvent({ threadId: 't1', type: 'error', message: 'chat-in-flight' }, 1100);
    expect(readLiveTurnSnapshot('t1')?.text).toBe('x');
  });

  it('全部角色收尾且无主聊天内容时返回 null', () => {
    observeLiveTurnEvent(
      { threadId: 't1', teamRoleScope: specialistScope('t1'), type: 'delta', text: 'B' },
      1000,
    );
    observeLiveTurnEvent(
      { threadId: 't1', teamRoleScope: specialistScope('t1'), type: 'done', text: '' },
      1100,
    );
    expect(readLiveTurnSnapshot('t1')).toBeNull();
  });

  it('abort 等显式清除立即生效', () => {
    observeLiveTurnEvent({ threadId: 't1', type: 'delta', text: 'x' }, 1000);
    clearLiveTurnSnapshot('t1');
    expect(readLiveTurnSnapshot('t1')).toBeNull();
  });

  it('无 threadId 或未知事件不建档', () => {
    observeLiveTurnEvent({ type: 'delta', text: 'x' }, 1000);
    observeLiveTurnEvent({ threadId: 't1', type: 'team_phase', phase: 'planning' }, 1000);
    expect(readLiveTurnSnapshot('t1')).toBeNull();
  });
});
