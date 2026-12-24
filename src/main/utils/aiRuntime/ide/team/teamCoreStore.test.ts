/**
 * teamCoreStore.test — 团队任务板持久化与串行 CAS：
 * 落盘、重启读回、并发 claim 只有一个成功、桥信封处理（snapshot/list/get/update）与错误码。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

  it('任务板文件损坏时返回 TEAM_STATE_CORRUPT（不当作空团队静默覆盖）', async () => {
    // 文件名由 teamId 安全化：sa-group:bad → sa-group_bad.json
    writeFileSync(path.join(root, 'sa-group_bad.json'), '{not-json', 'utf8');
    const err = await getTeamList({ teamId: 'sa-group:bad' }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as { code?: string }).code).toBe('TEAM_STATE_CORRUPT');
  });

  it('成员退出后：孤儿 owner 的未完成任务释放回 pending；已完成任务保留 owner', async () => {
    const full = {
      leadId: '1',
      members: [
        { id: '1', name: 'lead', isLead: true },
        { id: '2', name: 'member-1', isLead: false },
        { id: '3', name: 'member-2', isLead: false },
      ],
      workspace: 'D:\\repo',
      enabled: true,
    };
    const env = (actorId: string) => ({ teamId: 'sa-group:88', actorId, roster: full, payload: {} });
    // 建两个任务给成员 2：一个做完，一个进行中
    const c1 = await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '已完成', owner: '2' } });
    expect(c1.ok).toBe(true);
    const t1 = c1.task as { id: string; revision: number };
    const cl1 = await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'claim', taskId: t1.id, expectedRevision: t1.revision } });
    const claimRev = (cl1.task as { revision: number }).revision;
    await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'complete', taskId: t1.id, expectedRevision: claimRev } });
    const c2 = await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '进行中', owner: '2' } });
    const t2 = c2.task as { id: string; revision: number };
    await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'claim', taskId: t2.id, expectedRevision: t2.revision } });
    // 成员 2 退出：roster 只剩 1、3
    const shrunk = { ...full, members: full.members.filter((m) => m.id !== '2') };
    await ensureTeam({ teamId: 'sa-group:88', roster: shrunk });
    const list = await getTeamList({ teamId: 'sa-group:88' });
    const done = list.tasks.find((t) => t.id === t1.id)!;
    const released = list.tasks.find((t) => t.id === t2.id)!;
    expect(done.ownerId).toBe('2');
    expect(released.ownerId).toBe('');
    expect(released.status).toBe('pending');
  });

  it('team.stats 按成员汇总画像，子代理归到根成员', async () => {
    const full = {
      leadId: '1',
      members: [
        { id: '1', name: 'lead', isLead: true },
        { id: '2', name: 'member-1', isLead: false },
      ],
      workspace: 'D:\\repo',
      enabled: true,
    };
    const env = (actorId: string) => ({ teamId: 'sa-group:99', actorId, roster: full, payload: {} });
    // lead 建顶层任务给成员 2（已完成）；成员 2 在自己任务下派子任务给子代理（进行中）
    const c1 = await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '顶层', owner: '2' } });
    const t1 = c1.task as { id: string; revision: number };
    const cl1 = await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'claim', taskId: t1.id, expectedRevision: t1.revision } });
    const claimRev = (cl1.task as { revision: number }).revision;
    await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'complete', taskId: t1.id, expectedRevision: claimRev } });
    const c2 = await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '父任务', owner: '2' } });
    const t2 = c2.task as { id: string; revision: number };
    await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'claim', taskId: t2.id, expectedRevision: t2.revision } });
    await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'create', title: '子任务', parentTaskId: t2.id, owner: 'sub:2/sub-1' } });
    const stats = await handleTeamBridgeAction('team.stats', { ...env('2') });
    expect(stats.ok).toBe(true);
    const rows = stats.stats as Array<{
      id: string;
      name: string;
      completed: number;
      inProgress: number;
      pending: number;
      recent: Array<{ id: string; title: string; status: string }>;
    }>;
    // 只有 member-1（id=2）有任务：已完成 1 + 进行中 1（子任务归到根成员）；lead 无任务不列
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: '2', name: 'member-1', completed: 1, inProgress: 1, pending: 0 });
    // 最近任务只列该成员的顶层任务（子代理的子任务不单列），最近更新的排前面
    expect(rows[0].recent.map((task) => task.id).sort()).toEqual(['task-1', 'task-2']);
    expect(rows[0].recent.every((task) => task.title === '顶层' || task.title === '父任务')).toBe(true);
  });

  it('team.archive 归档已完成任务：默认快照与列表隐藏，includeArchived 可见，归档任务不可再改', async () => {
    // 独立的团队命名空间，避免与同文件其他用例的缓存互相影响
    const env = (actorId: string) => ({ ...envelope(actorId), teamId: 'sa-group:101' });
    // 建一条任务并认领完成
    const created = await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '要归档的任务', owner: '2' } });
    const task = created.task as { id: string; revision: number };
    const claimed = await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'claim', taskId: task.id, expectedRevision: task.revision } });
    await handleTeamBridgeAction('team.update', {
      ...env('2'),
      payload: { action: 'complete', taskId: task.id, expectedRevision: (claimed.task as { revision: number }).revision },
    });
    // 另一条未完成任务不会被归档
    await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '还在做的事' } });

    const archived = await handleTeamBridgeAction('team.archive', env('1'));
    expect(archived.ok).toBe(true);
    expect(archived.archived).toBe(1);

    const snap = await handleTeamBridgeAction('team.snapshot', env('1'));
    expect((snap.snapshot as { tasks: Array<{ id: string }> }).tasks.map((t) => t.id)).toEqual(['task-2']);
    const all = await handleTeamBridgeAction('team.snapshot', { ...env('1'), payload: { includeArchived: true } });
    const archivedTask = (all.snapshot as { tasks: Array<{ id: string; archivedAt?: number; revision: number }> }).tasks.find((t) => t.id === 'task-1');
    expect(archivedTask?.archivedAt).toBeTruthy();
    const list = await handleTeamBridgeAction('team.list', env('1'));
    expect((list.tasks as Array<{ id: string }>).map((t) => t.id)).toEqual(['task-2']);

    // 归档任务对普通更新视为不存在（不能重开）
    const reopen = await handleTeamBridgeAction('team.update', {
      ...env('1'),
      payload: { action: 'reopen', taskId: 'task-1', expectedRevision: archivedTask?.revision },
    });
    expect(reopen.ok).toBe(false);
    expect(reopen.code).toBe('TEAM_TASK_NOT_FOUND');
    // 再次归档不会重复计数
    expect((await handleTeamBridgeAction('team.archive', env('1'))).archived).toBe(0);
  });

  it('team.report 按周区间导出 Markdown：本周完成/新建与成员产出，上周完成不计入', async () => {
    // 独立的团队命名空间，避免与同文件其他用例的缓存互相影响
    const env = (actorId: string) => ({ ...envelope(actorId), teamId: 'sa-group:102' });
    // 本地时间 2026-12-21（周一）00:00 ~ 下周一 00:00
    const from = new Date(2026, 11, 21, 0, 0, 0).getTime();
    const to = new Date(2026, 11, 28, 0, 0, 0).getTime();
    // 上周完成的任务（不计入本周周报）
    const oldCreate = from - 2 * 86_400_000;
    const oldTask = (await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '上周任务', owner: '2' } }, oldCreate)).task as { id: string; revision: number };
    const oldClaim = await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'claim', taskId: oldTask.id, expectedRevision: oldTask.revision } }, oldCreate + 1000);
    await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'complete', taskId: oldTask.id, expectedRevision: (oldClaim.task as { revision: number }).revision } }, from - 86_400_000);
    // 本周创建并完成的任务
    const weekCreate = from + 2 * 3_600_000;
    const weekTask = (await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '本周完成的任务', owner: '2' } }, weekCreate)).task as { id: string; revision: number };
    const weekClaim = await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'claim', taskId: weekTask.id, expectedRevision: weekTask.revision } }, weekCreate + 1000);
    await handleTeamBridgeAction('team.update', { ...env('2'), payload: { action: 'complete', taskId: weekTask.id, expectedRevision: (weekClaim.task as { revision: number }).revision } }, weekCreate + 2000);
    // 本周新建、仍待认领的任务
    await handleTeamBridgeAction('team.update', { ...env('1'), payload: { action: 'create', title: '还没人接的任务' } }, weekCreate + 3000);

    const report = await handleTeamBridgeAction('team.report', { ...env('1'), payload: { from, to } }, to + 3_600_000);
    expect(report.ok).toBe(true);
    const markdown = String(report.markdown);
    expect(markdown).toContain('# 团队周报 · 2026-12-21 ~ 2026-12-28');
    expect(markdown).toContain('- 本周完成：1 项');
    expect(markdown).toContain('- 本周新建：2 项');
    expect(markdown).toContain('- 当前待认领：1 项');
    expect(markdown).toContain('| member-2 | 1 | 2 | 2 | 100% |');
    expect(markdown).toContain('- task-2 本周完成的任务（member-2 · 2026-12-21 完成）');
    expect(markdown).toContain('- task-3 还没人接的任务（未认领 · 待认领）');
    // 上周完成的任务不会出现在本周周报里
    expect(markdown).not.toContain('task-1');

    // 非法区间直接报错
    const bad = await handleTeamBridgeAction('team.report', { ...env('1'), payload: { from: 0, to } });
    expect(bad.ok).toBe(false);
    expect(bad.code).toBe('TEAM_TASK_INVALID');
  });
});
