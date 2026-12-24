// info acpStreamStore 测试（T22）：entry 生命周期 / visible 切换 / 订阅通知

import {
  clearAcpStreamEntry,
  commitAcpStreamEntry,
  getAcpPendingMap,
  getAcpVisibleDraft,
  getAcpVisibleUsage,
  getOrCreateAcpStreamEntry,
  readAcpStreamEntry,
  restoreAcpStreamSnapshot,
  setAcpVisibleThreadId,
  subscribeAcpStream,
} from '../../../../../../agent-chat/src/utils/acpStreamStore';
import { createEmptyAcpChatDraft } from '../../../../../../agent-chat/src/utils/acpStreamAdapter';

describe('acpStreamStore（T22）', () => {
  beforeEach(() => {
    // info 模块级单例：用清除可见线程 + 逐条清理条目收敛测试隔离
    setAcpVisibleThreadId(null);
    clearAcpStreamEntry('t1');
    clearAcpStreamEntry('t2');
  });

  it('getOrCreate 幂等创建并初始化 boundGen', () => {
    const a = getOrCreateAcpStreamEntry('t1', 3);
    const b = getOrCreateAcpStreamEntry('t1', 3);
    expect(b).toBe(a);
    expect(a.boundGen).toBe(3);
    expect(a.lastSeq).toBe(0);
  });

  it('commit 写回 draft/lastSeq 并通知订阅者', () => {
    const entry = getOrCreateAcpStreamEntry('t1', 0);
    const seen: number[] = [];
    const unsub = subscribeAcpStream(() => seen.push(1));
    const draft = { ...createEmptyAcpChatDraft(), sessionState: 'active' as const };
    commitAcpStreamEntry('t1', { draft, lastSeq: 7 });
    unsub();
    expect(entry.draft.sessionState).toBe('active');
    expect(entry.lastSeq).toBe(7);
    expect(seen.length).toBe(1);
  });

  it('visible 切换驱动 getAcpVisibleDraft/Usage', () => {
    const entry = getOrCreateAcpStreamEntry('t1', 0);
    commitAcpStreamEntry('t1', {
      draft: { ...createEmptyAcpChatDraft(), config: { usage: { used: 10, total: 100 } } },
      lastSeq: 1,
    });
    setAcpVisibleThreadId('t1');
    expect(getAcpVisibleDraft()).toBe(entry.draft);
    expect(getAcpVisibleUsage()).toEqual({ used: 10, total: 100 });
    // info 切到无草稿线程 → null（usage_bar 缺数据隐藏）
    setAcpVisibleThreadId('t2');
    expect(getAcpVisibleDraft()).toBeNull();
    expect(getAcpVisibleUsage()).toBeUndefined();
    // info 切回恢复
    setAcpVisibleThreadId('t1');
    expect(getAcpVisibleDraft()).toEqual(entry.draft);
  });

  it('挂起权限无变化时 pendingMap 引用稳定，避免订阅组件无谓重渲染', () => {
    getOrCreateAcpStreamEntry('t1', 0);
    commitAcpStreamEntry('t1', {
      draft: { ...createEmptyAcpChatDraft(), sessionState: 'active' as const },
      lastSeq: 1,
    });
    const first = getAcpPendingMap();
    commitAcpStreamEntry('t1', {
      draft: { ...createEmptyAcpChatDraft(), sessionState: 'active' as const },
      lastSeq: 2,
    });
    const second = getAcpPendingMap();
    expect(second).toBe(first);
  });

  it('挂起权限对象替换时 pendingMap 产生新引用', () => {
    restoreAcpStreamSnapshot('t1', {
      state: 'active',
      gen: 0,
      turnActive: true,
      lastEventAt: Date.now(),
      queue: [],
      pendingPermissions: [{ id: 'perm-1' }],
    });
    const first = getAcpPendingMap();
    restoreAcpStreamSnapshot('t1', {
      state: 'active',
      gen: 0,
      turnActive: true,
      lastEventAt: Date.now(),
      queue: [],
      pendingPermissions: [{ id: 'perm-1' }],
    });
    const second = getAcpPendingMap();
    expect(second).not.toBe(first);
  });

  it('clearAcpStreamEntry 移除条目并通知', () => {
    getOrCreateAcpStreamEntry('t1', 0);
    let notified = 0;
    const unsub = subscribeAcpStream(() => {
      notified += 1;
    });
    clearAcpStreamEntry('t1');
    unsub();
    expect(readAcpStreamEntry('t1')).toBeNull();
    expect(notified).toBe(1);
  });

  it('restore 快照恢复 turnActive（重载后仍可停止）', () => {
    const entry = getOrCreateAcpStreamEntry('t1', 0);
    restoreAcpStreamSnapshot('t1', {
      state: 'active',
      gen: 1,
      turnActive: true,
      lastEventAt: Date.now() - 1_000,
      queue: [],
      pendingPermissions: [],
    });
    expect(entry.turnActive).toBe(true);
    expect(entry.boundGen).toBe(1);
  });

  it('restore 快照久无活动时合成卡死提示', () => {
    const entry = getOrCreateAcpStreamEntry('t1', 0);
    restoreAcpStreamSnapshot('t1', {
      state: 'active',
      gen: 0,
      turnActive: true,
      lastEventAt: Date.now() - 200_000,
      queue: [],
      pendingPermissions: [],
    });
    expect(entry.draft.stall).toEqual({ phase: 'warning', idleMs: expect.any(Number) });
  });
});
