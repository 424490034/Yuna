/**
 * teamCore.test — 团队任务板纯逻辑（无 IO）回归：
 * CAS、就绪判定、权限（lead/owner/member）、工作区写范围重叠、过滤分页、删除墓碑。
 */
import {
  applyTeamCommand,
  findScopeOverlaps,
  isTaskReady,
  normalizeScope,
  queryTeamTasks,
  runTeamCommand,
  scopesOverlap,
  type TeamSnapshot,
  type TeamTask,
  type TeamUpdateCommand,
} from './teamCoreBoard';
import { teamErrorFactory } from './teamCoreErrors';

/** 测试快照：3 个成员（lead / member-2 / member-3） */
function makeSnapshot(): TeamSnapshot {
  return {
    teamId: 'sa-group:1',
    enabled: true,
    workspace: 'D:\\repo',
    workspaceUpdatedAt: 1,
    roster: {
      leadId: 'lead',
      members: [
        { id: 'lead', name: 'lead', isLead: true },
        { id: 'member-2', name: 'member-2', isLead: false },
        { id: 'member-3', name: 'member-3', isLead: false },
      ],
    },
    tasks: [],
    nextSeq: 0,
    updatedAt: 1,
  };
}

/** 跑一条命令并返回新快照 */
function run(snapshot: TeamSnapshot, actorId: string, command: TeamUpdateCommand, expectedRevision?: number) {
  return applyTeamCommand({ snapshot, actorId, now: 100, command, expectedRevision, err: teamErrorFactory });
}

describe('teamCoreBoard 任务板纯逻辑', () => {
  it('create 生成递增编号并写入 owner 展示名', () => {
    const s0 = makeSnapshot();
    const r1 = run(s0, 'lead', { action: 'create', title: '搭骨架', owner: 'member-2' });
    expect(r1.result.task).toMatchObject({ id: 'task-1', status: 'pending', ownerId: 'member-2', ownerName: 'member-2', revision: 1 });
    const r2 = run(r1.snapshot, 'lead', { action: 'create', title: '补测试', owner: 'member-3' });
    expect(r2.result.task.id).toBe('task-2');
    expect(r2.snapshot.nextSeq).toBe(2);
  });

  it('普通成员不能建顶层任务，但能在自己负责的任务下建子任务并派给子代理', () => {
    const s0 = makeSnapshot();
    expect(() => run(s0, 'member-2', { action: 'create', title: 'x', owner: 'member-2' })).toThrow(/FORBIDDEN/);
    const top = run(s0, 'lead', { action: 'create', title: '父任务', owner: 'member-2' });
    expect(top.result.task.ownerId).toBe('member-2');
    const child = run(top.snapshot, 'member-2', { action: 'create', title: '子任务', parentTaskId: 'task-1', owner: 'sub:member-2/sub-1' });
    expect(child.result.task.parentTaskId).toBe('task-1');
    expect(child.result.task.ownerId).toBe('sub:member-2/sub-1');
    expect(child.result.task.createdBy).toBe('member-2');
    expect(() => run(top.snapshot, 'member-3', { action: 'create', title: '越权', parentTaskId: 'task-1' })).toThrow(/FORBIDDEN/);
  });

  it('claim 需要 pending + 依赖全部完成 + revision 正确', () => {
    const r1 = run(makeSnapshot(), 'lead', { action: 'create', title: 'A' });
    const r2 = run(r1.snapshot, 'lead', { action: 'create', title: 'B', dependsOn: ['task-1'] });
    // 依赖未完成 → 阻塞
    expect(() => run(r2.snapshot, 'member-2', { action: 'claim', taskId: 'task-2' }, 1)).toThrow(/BLOCKED/);
    // 无主任务可认领
    const claimed = run(r2.snapshot, 'member-2', { action: 'claim', taskId: 'task-1' }, 1);
    expect(claimed.result.task).toMatchObject({ status: 'in_progress', ownerId: 'member-2', revision: 2 });
    // 过期 revision → STALE
    expect(() => run(claimed.snapshot, 'member-2', { action: 'claim', taskId: 'task-1' }, 1)).toThrow(/STALE/);
    // 已完成 A 后 B 就绪
    const doneA = run(claimed.snapshot, 'member-2', { action: 'complete', taskId: 'task-1' }, 2);
    const taskB = doneA.snapshot.tasks.find((t) => t.id === 'task-2')!;
    expect(isTaskReady(doneA.snapshot.tasks, taskB)).toBe(true);
    const claimedB = run(doneA.snapshot, 'member-3', { action: 'claim', taskId: 'task-2' }, 1);
    expect(claimedB.result.task.ownerId).toBe('member-3');
  });

  it('已有主的任务不能被别的成员抢占', () => {
    const created = run(makeSnapshot(), 'lead', { action: 'create', title: 'A', owner: 'member-2' });
    expect(() => run(created.snapshot, 'member-3', { action: 'claim', taskId: 'task-1' }, 1)).toThrow(/FORBIDDEN/);
  });

  it('非 owner 非 lead 不能 complete / edit 别人的任务', () => {
    const c = run(makeSnapshot(), 'lead', { action: 'create', title: 'A', owner: 'member-2' });
    const claimed = run(c.snapshot, 'member-2', { action: 'claim', taskId: 'task-1' }, 1);
    expect(() => run(claimed.snapshot, 'member-3', { action: 'complete', taskId: 'task-1' }, 2)).toThrow(/FORBIDDEN/);
    expect(() => run(claimed.snapshot, 'member-3', { action: 'edit', taskId: 'task-1', title: 'x' }, 2)).toThrow(/FORBIDDEN/);
    // lead 可以改
    const edited = run(claimed.snapshot, 'lead', { action: 'edit', taskId: 'task-1', title: 'A2' }, 2);
    expect(edited.result.task.title).toBe('A2');
  });

  it('release 回到 pending 并清空 owner；reopen 同理', () => {
    const c = run(makeSnapshot(), 'lead', { action: 'create', title: 'A', owner: 'member-2' });
    const cl = run(c.snapshot, 'member-2', { action: 'claim', taskId: 'task-1' }, 1);
    const rel = run(cl.snapshot, 'member-2', { action: 'release', taskId: 'task-1' }, 2);
    expect(rel.result.task).toMatchObject({ status: 'pending', ownerId: '', ownerName: '' });
    const cl2 = run(rel.snapshot, 'member-2', { action: 'claim', taskId: 'task-1' }, 3);
    const cp = run(cl2.snapshot, 'member-2', { action: 'complete', taskId: 'task-1' }, 4);
    expect(cp.result.task.status).toBe('completed');
    const ro = run(cp.snapshot, 'lead', { action: 'reopen', taskId: 'task-1' }, 5);
    expect(ro.result.task.status).toBe('pending');
  });

  it('delete 保留墓碑：活动列表不可见，编号不复用', () => {
    const c = run(makeSnapshot(), 'lead', { action: 'create', title: 'A' });
    const d = run(c.snapshot, 'lead', { action: 'delete', taskId: 'task-1' }, 1);
    expect(d.result.task.deleted).toBe(true);
    const page = queryTeamTasks(d.snapshot, {}, teamErrorFactory);
    expect(page.tasks).toHaveLength(0);
    const c2 = run(d.snapshot, 'lead', { action: 'create', title: 'B' });
    expect(c2.result.task.id).toBe('task-2');
  });

  it('查询过滤：status / owner / unowned 互斥、分页', () => {
    let s = makeSnapshot();
    s = run(s, 'lead', { action: 'create', title: 'A', owner: 'member-2' }).snapshot;
    s = run(s, 'lead', { action: 'create', title: 'B' }).snapshot;
    s = run(s, 'lead', { action: 'create', title: 'C', owner: 'lead' }).snapshot;
    expect(queryTeamTasks(s, { owner: 'member-2' }, teamErrorFactory).tasks.map((t) => t.id)).toEqual(['task-1']);
    expect(queryTeamTasks(s, { unowned: true }, teamErrorFactory).tasks.map((t) => t.id)).toEqual(['task-2']);
    expect(() => queryTeamTasks(s, { owner: 'member-2', unowned: true }, teamErrorFactory)).toThrow(/INVALID/);
    expect(queryTeamTasks(s, {}, teamErrorFactory).total).toBe(3);
    expect(queryTeamTasks(s, { offset: 1, limit: 1 }, teamErrorFactory).tasks.map((t) => t.id)).toEqual(['task-2']);
  });

  it('writeScopes 绝对路径与 .. 必须被拒绝（不静默丢弃）', () => {
    const s0 = makeSnapshot();
    expect(() => run(s0, 'lead', { action: 'create', title: 'x', writeScopes: ['/abs'] })).toThrow(/INVALID/);
    expect(() => run(s0, 'lead', { action: 'create', title: 'x', writeScopes: ['a/../b'] })).toThrow(/INVALID/);
    expect(() => run(s0, 'lead', { action: 'create', title: 'x', writeScopes: ['C:/abs'] })).toThrow(/INVALID/);
    // 合法相对前缀仍可用
    const ok = run(s0, 'lead', { action: 'create', title: 'x', writeScopes: ['src/app/'] });
    expect(ok.result.task.writeScopes).toEqual(['src/app']);
  });
  it('writeScopes 规范化拒绝绝对路径与 ..，重叠只提示不阻止', () => {
    expect(normalizeScope('src/app/')).toBe('src/app');
    expect(normalizeScope('src\\app')).toBe('src/app');
    expect(normalizeScope('/abs')).toBe('');
    expect(normalizeScope('C:/abs')).toBe('');
    expect(normalizeScope('a/../b')).toBe('');
    expect(scopesOverlap('src/app', 'src/app/views')).toBe(true);
    expect(scopesOverlap('src/app', 'src/api')).toBe(false);

    const c = run(makeSnapshot(), 'lead', { action: 'create', title: 'A', writeScopes: ['src/app'] });
    const cl = run(c.snapshot, 'member-2', { action: 'claim', taskId: 'task-1' }, 1);
    const t2 = run(cl.snapshot, 'lead', { action: 'create', title: 'B', writeScopes: ['src/app/views'] });
    const cl2 = run(t2.snapshot, 'member-3', { action: 'claim', taskId: 'task-2' }, 1);
    expect(cl2.result.task.status).toBe('in_progress');
    expect(cl2.result.overlaps).toEqual([{ otherTaskId: 'task-1', scope: 'src/app/views' }]);
    const task2 = cl2.snapshot.tasks.find((t) => t.id === 'task-2') as TeamTask;
    expect(findScopeOverlaps(cl2.snapshot.tasks, task2)).toEqual([{ otherTaskId: 'task-1', scope: 'src/app/views' }]);
  });

  it('团队模式关闭时拒绝命令（runTeamCommand 入口）', () => {
    const s = { ...makeSnapshot(), enabled: false };
    expect(() =>
      runTeamCommand({ snapshot: s, actorId: 'lead', now: 100, command: { action: 'create', title: 'A' }, err: teamErrorFactory }),
    ).toThrow(/TEAM_DISABLED/);
  });

  it('子代理 actor 可以认领并完成自己的子任务', () => {
    const top = run(makeSnapshot(), 'lead', { action: 'create', title: '父', owner: 'member-2' });
    const child = run(top.snapshot, 'member-2', { action: 'create', title: '子', parentTaskId: 'task-1', owner: 'sub:member-2/sub-1' });
    expect(child.result.task.ownerId).toBe('sub:member-2/sub-1');
    const claim = run(child.snapshot, 'sub:member-2/sub-1', { action: 'claim', taskId: 'task-2' }, 1);
    expect(claim.result.task.status).toBe('in_progress');
    const done = run(claim.snapshot, 'sub:member-2/sub-1', { action: 'complete', taskId: 'task-2' }, 2);
    expect(done.result.task.status).toBe('completed');
  });
  it('子任务最多 3 层，嵌套子代理可以继续下派', () => {
    let s = makeSnapshot();
    s = run(s, 'lead', { action: 'create', title: 'L1', owner: 'member-2' }).snapshot;
    s = run(s, 'member-2', { action: 'create', title: 'L2', parentTaskId: 'task-1', owner: 'sub:member-2/sub-1' }).snapshot;
    s = run(s, 'sub:member-2/sub-1', { action: 'create', title: 'L3', parentTaskId: 'task-2', owner: 'sub:member-2/sub-1/sub-2' }).snapshot;
    expect(s.tasks.some((x) => x.id === 'task-3' && x.parentTaskId === 'task-2')).toBe(true);
    expect(() =>
      run(s, 'sub:member-2/sub-1/sub-2', { action: 'create', title: 'L4', parentTaskId: 'task-3', owner: 'sub:member-2/sub-1/sub-2/sub-3' }),
    ).toThrow(/INVALID/);
  });
  it('删除顶层任务会级联墓碑其所有后代子任务', () => {
    let s = makeSnapshot();
    s = run(s, 'lead', { action: 'create', title: 'L1', owner: 'member-2' }).snapshot;
    s = run(s, 'member-2', { action: 'create', title: 'L2', parentTaskId: 'task-1', owner: 'sub:member-2/sub-1' }).snapshot;
    s = run(s, 'sub:member-2/sub-1', { action: 'create', title: 'L3', parentTaskId: 'task-2', owner: 'sub:member-2/sub-1/sub-2' }).snapshot;
    const del = run(s, 'lead', { action: 'delete', taskId: 'task-1' }, 1);
    expect(del.snapshot.tasks.filter((x) => x.id === 'task-1' || x.id === 'task-2' || x.id === 'task-3').every((x) => x.deleted)).toBe(true);
  });});
