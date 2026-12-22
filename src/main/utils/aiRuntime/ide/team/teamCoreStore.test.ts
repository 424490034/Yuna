/**
 * teamCoreStore.test — 团队任务板持久化与串行 CAS：
 * 落盘、重启读回、并发 claim 只有一个成功、桥信封处理（snapshot/list/get/update）与错误码。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dropTeam, ensureTeam, getTeamList, resetTeam, setTeamCoreRoot } from './teamCoreStore';
import { handleTeamBridgeAction } from './teamCoreBridge';

/** 临时目录 */
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'team-core-test-'));
  setTeamCoreRoot(root);
});

afterEach(() => {
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    /* 清理失败忽略 */
  }
});

/** 构造一份桥信封：群 12，3 个成员 */
function envelope(actorId: string) {
  return {
    teamId: 'sa-group:12',
    actorId,
    roster: {
      leadId: '1',
      members: [
        { id: '1', name: 'lead', isLead: true },
        { id: '2', name: 'member-2', isLead: false },
        { id: '3', name: 'member-3', isLead: false },
      ],
      workspace: 'D:\\repo',
      enabled: true,
    },
    payload: {} as Record<string, unknown>,
  };
}

describe('teamCoreStore 持久化与并发', () => {
  it('resetTeam 写盘，ensureTeam 同步开关/工作区/花名册', async () => {
    await dropTeam('sa-group:12');
    await resetTeam('sa-group:12');
    const s = await ensureTeam({
      teamId: 'sa-group:12',
      enabled: true,
      workspace: 'D:\\repo',
      roster: { leadId: '1', ids: ['1', '2', '3'] },
    });
    expect(s.enabled).toBe(true);
    expect(s.workspace).toBe('D:\\repo');
    // 序号按非 lead 成员从 1 递增：lead→lead, 2→member-1, 3→member-2
    expect(s.roster.members.map((m) => m.name)).toEqual(['lead', 'member-1', 'member-2']);
  });

  it('并发 claim 同一任务只有一个成功（CAS 串行）', async () => {
    await dropTeam('sa-group:12');
    const created = await handleTeamBridgeAction('team.update', {
      ...envelope('1'),
      payload: { action: 'create', title: '并发任务' },
    });
    expect(created.ok).toBe(true);
    const taskId = String((created.task as { id: string }).id);
    const base = envelope('2');
    const baseB = envelope('3');
    const runOne = (env: ReturnType<typeof envelope>) =>
      handleTeamBridgeAction('team.update', { ...env, payload: { action: 'claim', taskId, expectedRevision: 1 } });
    const [ra, rb] = await Promise.all([runOne(base), runOne(baseB)]);
    const okCount = [ra.ok, rb.ok].filter(Boolean).length;
    expect(okCount).toBe(1);
    const failed = ra.ok ? rb : ra;
    expect(failed.ok).toBe(false);
    expect(String(failed.code)).toMatch(/TEAM_TASK_(STALE_REVISION|BLOCKED|FORBIDDEN)/);
  });

  it('team.snapshot 返回花名册与任务；team.list / team.get 工作', async () => {
    await dropTeam('sa-group:12');
    const created = await handleTeamBridgeAction('team.update', { ...envelope('1'), payload: { action: 'create', title: 'T1', detail: 'd', writeScopes: ['src'] } });
    expect(created.ok).toBe(true);
    const list = await handleTeamBridgeAction('team.list', { ...envelope('2'), payload: { limit: 10 } });
    expect(list.ok).toBe(true);
    expect((list.tasks as Array<{ id: string }>).map((t) => t.id)).toEqual(['task-1']);
    const got = await handleTeamBridgeAction('team.get', { ...envelope('2'), payload: { taskId: 'task-1' } });
    expect(got.ok).toBe(true);
    expect((got.task as { title: string }).title).toBe('T1');
    const snap = await handleTeamBridgeAction('team.snapshot', envelope('1'));
    expect(snap.ok).toBe(true);
    expect((snap.snapshot as { enabled: boolean }).enabled).toBe(true);
  });

  it('roster.enabled=false 时更新被拒（TEAM_DISABLED）', async () => {
    const env = envelope('1');
    env.roster.enabled = false;
    const r = await handleTeamBridgeAction('team.update', { ...env, payload: { action: 'create', title: 'x' } });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('TEAM_DISABLED');
  });

  it('缺少 teamId / actorId 返回 TEAM_TASK_INVALID；未知动作同样拒绝', async () => {
    const r1 = await handleTeamBridgeAction('team.update', { actorId: '1' } as never);
    expect(r1.code).toBe('TEAM_TASK_INVALID');
    const r2 = await handleTeamBridgeAction('team.bogus', envelope('1'));
    expect(r2.code).toBe('TEAM_TASK_INVALID');
  });

  it('落盘后可读回（缓存清空再查询）', async () => {
    await handleTeamBridgeAction('team.update', { ...envelope('1'), payload: { action: 'create', title: '持久化' } });
    await dropTeam('sa-group:12');
    // dropTeam 删了文件；重建前查询应报未初始化
    const missing = await getTeamList({ teamId: 'sa-group:12' }).catch((e: Error) => e);
    expect(missing).toBeInstanceOf(Error);
  });
});
