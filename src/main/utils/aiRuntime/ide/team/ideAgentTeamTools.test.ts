/**
 * ideAgentTeamTools.test — IDE 团队模式 v2 的 Lead 模型面工具：
 * 工具集构建、建任务/列表/取详情/认领/完成（CAS）、不可见任务过滤、期望错误码。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTeamCoreRoot } from './teamCoreStore';
import { IDE_TEAM_POLICY_PROMPT, buildIdeTeamTools } from './ideAgentTeamTools';

/** 临时目录 */
let root = '';
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'ide-team-tools-test-'));
  setTeamCoreRoot(root);
});
afterEach(() => {
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});

/** 取工具的 execute 函数并执行（aiTool 返回对象含 execute） */
async function run(tool: unknown, input: unknown): Promise<string> {
  const exec = (tool as { execute?: (i: unknown) => Promise<string> }).execute;
  if (!exec) throw new Error('tool has no execute');
  return exec(input);
}

describe('ideAgentTeamTools', () => {
  it('给 Lead 装配 team_task_* + team_snapshot + list_agents 六个工具', () => {
    const tools = buildIdeTeamTools({ threadId: 'thread-1', workspaceRoot: 'D:\\repo' });
    expect(Object.keys(tools).sort()).toEqual(
      ['list_agents', 'team_snapshot', 'team_task_create', 'team_task_get', 'team_task_list', 'team_task_update'].sort(),
    );
    expect(IDE_TEAM_POLICY_PROMPT).toContain('Team Lead');
    expect(IDE_TEAM_POLICY_PROMPT).toContain('子代理');
  });

  it('list_agents 返回 lead 与已被登记的子代理队友', async () => {
    const tools = buildIdeTeamTools({ threadId: 'thread-agents' });
    await run(tools.team_task_create, { title: '唤起子代理登记' });
    const sub = buildIdeTeamTools({ threadId: 'thread-agents', actorId: 'ta-7' });
    await run(sub.list_agents, {});
    const listed = JSON.parse(await run(tools.list_agents, {})) as { ok: boolean; agents: Array<{ id: string }> };
    expect(listed.ok).toBe(true);
    const ids = listed.agents.map((a) => a.id);
    expect(ids).toContain('lead');
    expect(ids).toContain('ta-7');
  });
  it('create → list → get → claim → complete 闭环，revision CAS 生效', async () => {
    const tools = buildIdeTeamTools({ threadId: 'thread-2', workspaceRoot: 'D:\\repo' });
    const created = JSON.parse(await run(tools.team_task_create, { title: '实现接口' })) as { ok: boolean; task: { id: string; revision: number } };
    expect(created.ok).toBe(true);
    expect(created.task.id).toBe('task-1');
    const listed = JSON.parse(await run(tools.team_task_list, {})) as { ok: boolean; tasks: Array<{ id: string }> };
    expect(listed.tasks.map((t) => t.id)).toEqual(['task-1']);
    const got = JSON.parse(await run(tools.team_task_get, { task_id: 'task-1' })) as { ok: boolean; task: { revision: number } };
    expect(got.task.revision).toBe(1);
    const claimed = JSON.parse(
      await run(tools.team_task_update, { action: 'claim', task_id: 'task-1', expected_revision: 1 }),
    ) as { ok: boolean; task: { status: string; revision: number } };
    expect(claimed.ok).toBe(true);
    expect(claimed.task.status).toBe('in_progress');
    expect(claimed.task.revision).toBe(2);
    // 过期 revision 被拒绝
    const stale = JSON.parse(
      await run(tools.team_task_update, { action: 'complete', task_id: 'task-1', expected_revision: 1 }),
    ) as { ok: boolean; code?: string };
    expect(stale.ok).toBe(false);
    expect(stale.code).toBe('TEAM_TASK_STALE_REVISION');
    const done = JSON.parse(
      await run(tools.team_task_update, { action: 'complete', task_id: 'task-1', expected_revision: 2 }),
    ) as { ok: boolean; task: { status: string } };
    expect(done.task.status).toBe('completed');
    const snap = JSON.parse(await run(tools.team_snapshot, {})) as { ok: boolean; snapshot: { tasks: unknown[]; workspace: string } };
    expect(snap.snapshot.tasks).toHaveLength(1);
    expect(snap.snapshot.workspace).toBe('D:\\repo');
  });

  it('Lead 派生的子代理（actorId=taskId）能认领任务；Lead 再调用不会把它踢出花名册', async () => {
    const leadTools = buildIdeTeamTools({ threadId: 'thread-4' });
    const created = JSON.parse(await run(leadTools.team_task_create, { title: '子代理任务' })) as { task: { id: string } };
    const subTools = buildIdeTeamTools({ threadId: 'thread-4', actorId: 'ta-1' });
    const claimed = JSON.parse(
      await run(subTools.team_task_update, { action: 'claim', task_id: created.task.id, expected_revision: 1 }),
    ) as { ok: boolean; task: { ownerName: string; ownerId: string } };
    expect(claimed.ok).toBe(true);
    expect(claimed.task.ownerId).toBe('ta-1');
    expect(claimed.task.ownerName).toBe('sub:ta-1');
    // Lead 再次列任务：花名册必须仍含 ta-1（否则孤儿释放会把任务清主）
    await run(leadTools.team_task_list, {});
    const got = JSON.parse(await run(leadTools.team_task_get, { task_id: created.task.id })) as {
      task: { ownerId: string };
    };
    expect(got.task.ownerId).toBe('ta-1');
  });
  it('write_scopes 非法值被拒绝，依赖未完成不可 claim', async () => {
    const tools = buildIdeTeamTools({ threadId: 'thread-3' });
    const bad = JSON.parse(await run(tools.team_task_create, { title: 'x', write_scopes: ['/abs'] })) as { ok: boolean };
    expect(bad.ok).toBe(false);
    const a = JSON.parse(await run(tools.team_task_create, { title: 'A' })) as { task: { id: string } };
    const b = JSON.parse(await run(tools.team_task_create, { title: 'B', depends_on: [a.task.id] })) as { task: { id: string; revision: number } };
    const blocked = JSON.parse(
      await run(tools.team_task_update, { action: 'claim', task_id: b.task.id, expected_revision: 1 }),
    ) as { ok: boolean };
    expect(blocked.ok).toBe(false);
  });
});
