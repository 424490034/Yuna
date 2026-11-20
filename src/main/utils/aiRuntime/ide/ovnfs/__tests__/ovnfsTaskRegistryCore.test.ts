/**
 * 多任务工作区注册表核心测试
 *
 * 覆盖并发获取、重复拒绝、上限约束、状态列表、直接注册与后端选择。
 */
import { prepareOvnfsTaskWorkspace } from '../ovnfsTaskWorkspaceCore';
import { createOvnfsTaskRegistry } from '../ovnfsTaskRegistryCore';
import type { OvnfsTaskRegistryAcquireInput } from '../ovnfsTaskRegistryTypes';
import type { OvnfsTaskWorktreeAdapter } from '../ovnfsTaskWorkspaceTypes';
import { createWorkspace, removeWorkspace } from './helpers/ovnfsServiceTestHelper';
import { createFakeWorktreeAdapter } from './helpers/taskWorkspaceTestHelper';

describe('createOvnfsTaskRegistry', () => {
  // 主工作区临时根
  let root: string;

  beforeEach(async () => {
    root = await createWorkspace('task-registry-core-');
  });

  afterEach(async () => {
    await removeWorkspace(root);
  });

  /**
   * 构建获取任务入参
   *
   * @param taskId 任务标识
   * @param worktree 工作树适配器
   * @param overrides 准备入参覆盖
   * @returns 获取任务入参
   */
  function buildInput(
    taskId: string,
    worktree: OvnfsTaskWorktreeAdapter,
    overrides: Partial<OvnfsTaskRegistryAcquireInput['prepare']> = {},
  ): OvnfsTaskRegistryAcquireInput {
    return {
      taskId,
      owner: { id: `owner-${taskId}`, label: taskId, metadata: { slice: 'ws78' } },
      prepare: { mainRoot: root, worktree, ...overrides },
    };
  }

  it('并发获取多个任务时互不干扰', async () => {
    const registry = createOvnfsTaskRegistry({ maxTasks: 4 });
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const results = await Promise.all([
      registry.acquire(buildInput('p-1', worktree)),
      registry.acquire(buildInput('p-2', worktree)),
      registry.acquire(buildInput('p-3', worktree)),
    ]);
    expect(results.every((result) => result.ok)).toBe(true);
    const active = registry.list().active;
    expect(active).toHaveLength(3);
    expect(new Set(active.map((task) => task.workspaceRoot)).size).toBe(3);
    expect(active.map((task) => task.owner.id).sort()).toEqual([
      'owner-p-1',
      'owner-p-2',
      'owner-p-3',
    ]);
    expect(worktree.prepareRequests).toHaveLength(3);
  });

  it('并发注册同一任务时仅一次成功', async () => {
    const registry = createOvnfsTaskRegistry();
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const results = await Promise.all([
      registry.acquire(buildInput('dup-1', worktree)),
      registry.acquire(buildInput('dup-1', worktree)),
    ]);
    const successes = results.filter((result) => result.ok);
    const failures = results.filter((result) => !result.ok);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    if (!failures[0].ok) {
      expect(failures[0].code).toBe('duplicate_task');
    }
    expect(worktree.prepareRequests).toHaveLength(1);
  });

  it('超过最大任务数时拒绝注册', async () => {
    const registry = createOvnfsTaskRegistry({ maxTasks: 2 });
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    expect((await registry.acquire(buildInput('m-1', worktree))).ok).toBe(true);
    expect((await registry.acquire(buildInput('m-2', worktree))).ok).toBe(true);
    const third = await registry.acquire(buildInput('m-3', worktree));
    expect(third.ok).toBe(false);
    if (!third.ok) {
      expect(third.code).toBe('max_tasks');
    }
    expect(registry.list().active).toHaveLength(2);
  });

  it('状态与列表暴露所有者元数据和实时工作区', async () => {
    const registry = createOvnfsTaskRegistry();
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    await registry.acquire(buildInput('s-1', worktree));
    await registry.acquire(buildInput('s-2', worktree));
    const status = registry.status('s-1');
    expect(status.ok).toBe(true);
    if (!status.ok) return;
    expect(status.task.owner).toMatchObject({
      id: 'owner-s-1',
      label: 's-1',
      metadata: { slice: 'ws78' },
    });
    expect(status.task.status).toBe('active');
    expect(status.workspace.backend).toBe('worktree');
    expect(status.workspace.workspaceRoot).toBe(status.task.workspaceRoot);
    expect(status.workspace.mounted).toBe(false);
    const listed = registry.list({ includeReleased: true });
    expect(listed.active.map((task) => task.taskId).sort()).toEqual(['s-1', 's-2']);
    expect(listed.released).toHaveLength(0);
    expect(registry.status('missing').ok).toBe(false);
  });

  it('可直接注册已准备句柄并拒绝重复', async () => {
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const prepared = await prepareOvnfsTaskWorkspace({ taskId: 'r-1', mainRoot: root, worktree });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const registry = createOvnfsTaskRegistry();
    const first = registry.register({
      taskId: 'r-1',
      owner: { id: 'owner-r-1' },
      handle: prepared.handle,
    });
    expect(first.ok).toBe(true);
    const second = registry.register({
      taskId: 'r-1',
      owner: { id: 'owner-r-1' },
      handle: prepared.handle,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.code).toBe('duplicate_task');
    }
    expect(registry.list().active).toHaveLength(1);
  });

  it('未显式启用时默认使用 worktree 后端', async () => {
    const registry = createOvnfsTaskRegistry();
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const result = await registry.acquire(buildInput('d-1', worktree));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entry.backend).toBe('worktree');
    expect(result.prepared).toMatchObject({
      ok: true,
      backend: 'worktree',
      selectionReason: 'ovnfs_disabled',
      fallback: false,
    });
  });

  it('OVNFS 不可用时显式回退 worktree', async () => {
    const registry = createOvnfsTaskRegistry();
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const result = await registry.acquire(
      buildInput('f-1', worktree, {
        policy: { enabled: true, allowedRoots: [root] },
        ovnfsAvailable: false,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entry.backend).toBe('worktree');
    expect(result.prepared).toMatchObject({
      ok: true,
      backend: 'worktree',
      selectionReason: 'ovnfs_unavailable',
      fallback: true,
      fallbackReason: 'ovnfs_unavailable',
    });
  });
});
