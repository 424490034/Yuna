/**
 * 会话维护单测（自动重置 / 侧路轮 / GC / 写冲突 / 重载续跑）
 *
 * 覆盖 T5.9 与 T5.10 的判定口径与边界。
 */
import { resolveAutoReset } from '../autoResetCore';
import { createSideTurnStore, isMainHistoryEntry } from '../../chat/sideTurnCore';
import { resolveSessionGc } from '../sessionGcCore';
import { checkSessionWrite, createSessionWriteGuard } from '../sessionWriteGuardCore';
import {
  buildResumeHint,
  normalizeCwdForComparison,
  planSessionResume,
  resolveSessionCwdRecovery,
} from '../sessionReloadCore';

describe('会话自动重置', () => {
  it('上下文超出阈值比例时建议重置', () => {
    const decision = resolveAutoReset({
      usedTokens: 95,
      thresholdTokens: 100,
      turnCount: 1,
      lastActiveAt: 1000,
      now: 1000,
    });
    expect(decision.shouldReset).toBe(true);
    expect(decision.reason).toBe('context-pressure');
  });

  it('轮次超限时建议重置', () => {
    const decision = resolveAutoReset({
      usedTokens: 1,
      thresholdTokens: 100,
      turnCount: 200,
      lastActiveAt: 1000,
      now: 1000,
    });
    expect(decision.reason).toBe('turn-count');
  });

  it('正常会话不重置', () => {
    const decision = resolveAutoReset({
      usedTokens: 10,
      thresholdTokens: 100,
      turnCount: 3,
      lastActiveAt: 1000,
      now: 2000,
    });
    expect(decision.shouldReset).toBe(false);
    expect(decision.reason).toBe('none');
  });
});

describe('侧路轮隔离', () => {
  it('侧路轮历史按线程隔离且不影响主历史', () => {
    const store = createSideTurnStore();
    store.append({ threadId: 't1', turnId: 'side-1', role: 'user', content: '旁路问题', createdAt: 1 });
    store.append({ threadId: 't1', turnId: 'side-1', role: 'assistant', content: '旁路回答', createdAt: 2 });
    expect(store.read('t1')).toHaveLength(2);
    expect(store.read('t2')).toHaveLength(0);
    expect(isMainHistoryEntry(store.read('t1')[0], 'main-1')).toBe(false);
  });

  it('一次性注入只含指定侧路轮并受长度上限约束', () => {
    const store = createSideTurnStore();
    store.append({ threadId: 't1', turnId: 's1', role: 'user', content: 'a'.repeat(100), createdAt: 1 });
    const injection = store.buildInjection('t1', 's1', 20);
    expect(injection.length).toBe(20);
  });

  it('清空后不再返回历史', () => {
    const store = createSideTurnStore();
    store.append({ threadId: 't1', turnId: 's1', role: 'user', content: 'x', createdAt: 1 });
    store.clear('t1');
    expect(store.read('t1')).toEqual([]);
  });
});

describe('会话 GC', () => {
  const now = 10_000_000_000;
  const dayMs = 24 * 60 * 60 * 1000;

  it('体积与年龄双超才可清理', () => {
    const result = resolveSessionGc({
      candidates: [
        { id: 'big-old', sizeBytes: 10 * 1024 * 1024, updatedAt: now - 40 * dayMs, active: false },
        { id: 'big-new', sizeBytes: 10 * 1024 * 1024, updatedAt: now - 1 * dayMs, active: false },
        { id: 'small-old', sizeBytes: 1024, updatedAt: now - 40 * dayMs, active: false },
      ],
      now,
    });
    expect(result.removable).toEqual(['big-old']);
    expect(result.retained).toEqual(['big-new', 'small-old']);
  });

  it('活跃会话永不清理', () => {
    const result = resolveSessionGc({
      candidates: [{ id: 'active', sizeBytes: 99 * 1024 * 1024, updatedAt: now - 365 * dayMs, active: true }],
      now,
    });
    expect(result.removable).toEqual([]);
  });

  it('dry-run 标记可见', () => {
    const result = resolveSessionGc({
      candidates: [{ id: 'x', sizeBytes: 99 * 1024 * 1024, updatedAt: now - 365 * dayMs, active: false }],
      now,
      dryRun: true,
    });
    expect(result.dryRun).toBe(true);
    expect(result.removable).toEqual(['x']);
  });
});

describe('会话写冲突', () => {
  const snapshot = { sessionId: 's1', version: 1, sizeBytes: 100, updatedAt: 1000 };

  it('快照一致时放行', () => {
    expect(checkSessionWrite(snapshot, { ...snapshot }).allowed).toBe(true);
  });

  it('版本不一致时拒绝并说明原因', () => {
    const result = checkSessionWrite(snapshot, { ...snapshot, version: 2 });
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('version-mismatch');
  });

  it('文件不存在时放行', () => {
    expect(checkSessionWrite(snapshot, null).allowed).toBe(true);
  });

  it('写守卫推进版本后可继续写入', () => {
    const guard = createSessionWriteGuard();
    guard.remember(snapshot);
    expect(guard.verify(snapshot, { ...snapshot }).allowed).toBe(true);
    const next = guard.commit(snapshot);
    expect(next.version).toBe(2);
    expect(guard.verify({ ...snapshot, version: 2 }, next).allowed).toBe(true);
  });
});

describe('会话重载续跑', () => {
  const now = 20_000_000_000;

  it('活跃窗口内的会话可续跑', () => {
    const plan = planSessionResume(
      [{ sessionId: 's1', lastActiveAt: now - 60_000 }],
      { now },
    );
    expect(plan.resumable.map((item) => item.sessionId)).toEqual(['s1']);
  });

  it('超出窗口的会话只读保留', () => {
    const plan = planSessionResume(
      [{ sessionId: 's2', lastActiveAt: now - 48 * 60 * 60 * 1000 }],
      { now },
    );
    expect(plan.readOnly.map((item) => item.sessionId)).toEqual(['s2']);
  });

  it('开关关闭时全部只读', () => {
    const plan = planSessionResume([{ sessionId: 's3', lastActiveAt: now }], { now, enabled: false });
    expect(plan.resumable).toEqual([]);
    expect(plan.readOnly).toHaveLength(1);
  });

  it('缺少 id 的元信息被丢弃', () => {
    const plan = planSessionResume([{ sessionId: '', lastActiveAt: now }], { now });
    expect(plan.dropped).toHaveLength(1);
  });

  it('续跑提示包含关键字段', () => {
    const hint = buildResumeHint({ sessionId: 's1', title: '标题', modelId: 'gpt-4o', lastActiveAt: now });
    expect(hint).toContain('s1');
    expect(hint).toContain('gpt-4o');
  });

  it('存在未投递结果的会话进入补投递清单', () => {
    const plan = planSessionResume(
      [
        { sessionId: 's1', lastActiveAt: now - 60_000, hasUndeliveredResult: true },
        { sessionId: 's2', lastActiveAt: now - 60_000 },
      ],
      { now },
    );
    expect(plan.pendingResults.map((item) => item.sessionId)).toEqual(['s1']);
  });

  it('只恢复未投递结果时无待补投递的会话只读保留', () => {
    const plan = planSessionResume(
      [
        { sessionId: 's1', lastActiveAt: now - 60_000, hasUndeliveredResult: true },
        { sessionId: 's2', lastActiveAt: now - 60_000 },
      ],
      { now, pendingResultsOnly: true },
    );
    expect(plan.resumable.map((item) => item.sessionId)).toEqual(['s1']);
    expect(plan.readOnly.map((item) => item.sessionId)).toEqual(['s2']);
    expect(plan.notes.join(' ')).toContain('不自动重跑');
  });
});

describe('会话目录恢复', () => {
  it('目录可用时原地恢复，不重建索引', () => {
    const recovery = resolveSessionCwdRecovery({
      recordedCwd: '/work/project',
      currentCwd: '/work/project',
      recordedAvailable: true,
    });
    expect(recovery).toMatchObject({
      cwd: '/work/project',
      directoryUnavailable: false,
      relocated: false,
      rebuildIndex: false,
      warning: null,
    });
  });

  it('目录缺失时在当前目录恢复并标记重建', () => {
    const recovery = resolveSessionCwdRecovery({
      recordedCwd: '/work/old',
      currentCwd: '/work/new',
      recordedAvailable: false,
    });
    expect(recovery).toMatchObject({
      cwd: '/work/new',
      recordedCwd: '/work/old',
      directoryUnavailable: true,
      relocated: true,
      rebuildIndex: true,
    });
    expect(recovery?.warning).toContain('/work/old');
    expect(recovery?.warning).toContain('/work/new');
  });

  it('缺失目录与当前目录等价时不重建（同目录不重建树）', () => {
    const recovery = resolveSessionCwdRecovery({
      recordedCwd: 'D:\\Work\\Project\\',
      currentCwd: 'd:/work/project',
      recordedAvailable: false,
    });
    expect(recovery?.rebuildIndex).toBe(false);
    expect(recovery?.relocated).toBe(false);
  });

  it('无当前目录可回落时返回 null（由上层报错）', () => {
    expect(
      resolveSessionCwdRecovery({ recordedCwd: '/work/old', recordedAvailable: false }),
    ).toBeNull();
    expect(resolveSessionCwdRecovery({ recordedAvailable: false })).toBeNull();
  });

  it('比较归一：斜杠统一、去尾斜杠、盘符路径忽略大小写', () => {
    expect(normalizeCwdForComparison('D:\\A\\B\\')).toBe('d:/a/b');
    expect(normalizeCwdForComparison('/Work/Project/')).toBe('/Work/Project');
    expect(normalizeCwdForComparison('   ')).toBe('');
  });
});
