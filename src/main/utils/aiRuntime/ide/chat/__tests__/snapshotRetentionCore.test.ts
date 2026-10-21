/**
 * snapshotRetentionCore 测试 — 文件快照会话级保留判定。
 */
import {
  SNAPSHOT_SESSION_KEEP,
  SNAPSHOT_TOTAL_BYTES_LIMIT,
  planSnapshotRetention,
} from '../snapshotRetentionCore';

describe('snapshotRetentionCore 快照保留判定', () => {
  it('会话数未超限时不淘汰', () => {
    const sessions: Record<string, { createdAt: number; bytes: number }> = {
      a: { createdAt: 1, bytes: 100 },
      b: { createdAt: 2, bytes: 100 },
    };
    expect(planSnapshotRetention(sessions).evictSessions).toEqual([]);
  });

  it('会话数超限淘汰最旧会话', () => {
    const sessions: Record<string, { createdAt: number; bytes: number }> = {};
    for (let i = 0; i < SNAPSHOT_SESSION_KEEP + 3; i += 1) {
      sessions[`t${i}`] = { createdAt: i, bytes: 10 };
    }
    const plan = planSnapshotRetention(sessions);
    expect(plan.evictSessions).toHaveLength(3);
    expect(plan.evictSessions[0]).toBe('t0');
  });

  it('总字节超限继续淘汰最旧会话', () => {
    const sessions: Record<string, { createdAt: number; bytes: number }> = {
      old: { createdAt: 1, bytes: 12 * 1024 * 1024 },
      mid: { createdAt: 2, bytes: 6 * 1024 * 1024 },
    };
    const plan = planSnapshotRetention(sessions);
    expect(plan.evictSessions).toContain('old');
  });

  it('全部会话均超限时全部淘汰', () => {
    const sessions: Record<string, { createdAt: number; bytes: number }> = {
      a: { createdAt: 1, bytes: 40 * 1024 * 1024 },
    };
    expect(planSnapshotRetention(sessions).evictSessions).toEqual(['a']);
  });

  it('空会话表不淘汰', () => {
    expect(planSnapshotRetention({}).evictSessions).toEqual([]);
  });

  it('常量与设计一致（20 会话 / 16MB）', () => {
    expect(SNAPSHOT_SESSION_KEEP).toBe(20);
    expect(SNAPSHOT_TOTAL_BYTES_LIMIT).toBe(16 * 1024 * 1024);
  });
});
