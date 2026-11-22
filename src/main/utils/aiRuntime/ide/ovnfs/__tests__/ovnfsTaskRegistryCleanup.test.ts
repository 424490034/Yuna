/**
 * 多任务工作区注册表清理测试
 *
 * 覆盖单任务释放、全量清理、失败隔离、历史边界与 OVNFS 卸载。
 */
import fs from 'node:fs/promises';
import { createOvnfsTaskRegistry } from '../ovnfsTaskRegistryCore';
import type { OvnfsTaskRegistryAcquireInput } from '../ovnfsTaskRegistryTypes';
import type { OvnfsTaskWorktreeAdapter } from '../ovnfsTaskWorkspaceTypes';
import { createOvnfsWorkspaceService } from '../ovnfsWorkspaceServiceCore';
import {
  createWorkspace,
  removeWorkspace,
  writeWorkspaceFile,
} from './helpers/ovnfsServiceTestHelper';
import { createFakeWorktreeAdapter } from './helpers/taskWorkspaceTestHelper';

describe('OvnfsTaskRegistry 清理', () => {
  // 主工作区临时根
  let root: string;

  beforeEach(async () => {
    root = await createWorkspace('task-registry-cleanup-');
  });

  afterEach(async () => {
    await removeWorkspace(root);
  });

  /**
   * 构建获取任务入参
   *
   * @param taskId 任务标识
   * @param worktree 工作树适配器
   * @returns 获取任务入参
   */
  function buildInput(
    taskId: string,
    worktree: OvnfsTaskWorktreeAdapter,
  ): OvnfsTaskRegistryAcquireInput {
    return {
      taskId,
      owner: { id: `owner-${taskId}` },
      prepare: { mainRoot: root, worktree },
    };
  }

  it('释放单个任务后进入完成历史', async () => {
    const registry = createOvnfsTaskRegistry();
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    await registry.acquire(buildInput('c-1', worktree));
    await registry.acquire(buildInput('c-2', worktree));
    const released = await registry.release({ taskId: 'c-1', success: true });
    expect(released.ok).toBe(true);
    expect(released.task?.status).toBe('released');
    expect(released.cleanup).toMatchObject({
      ok: true,
      backend: 'worktree',
      worktreeCleaned: true,
    });
    expect(registry.list().active.map((task) => task.taskId)).toEqual(['c-2']);
    expect(registry.list({ includeReleased: true }).released.map((task) => task.taskId)).toEqual([
      'c-1',
    ]);
    expect(worktree.cleanupRequests).toHaveLength(1);
    expect(worktree.cleanupRequests[0]).toMatchObject({ taskId: 'c-1', success: true });
  });

  it('全量清理会回收全部活跃任务', async () => {
    const registry = createOvnfsTaskRegistry();
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    await registry.acquire(buildInput('a-1', worktree));
    await registry.acquire(buildInput('a-2', worktree));
    await registry.acquire(buildInput('a-3', worktree));
    const result = await registry.cleanupAll({ success: true });
    expect(result).toMatchObject({ ok: true, total: 3, cleaned: 3, failed: 0 });
    expect(registry.list().active).toHaveLength(0);
    expect(registry.list({ includeReleased: true }).released).toHaveLength(3);
    expect(worktree.cleanupRequests).toHaveLength(3);
  });

  it('单个任务清理失败不影响其他任务', async () => {
    const registry = createOvnfsTaskRegistry();
    const worktree = createFakeWorktreeAdapter({
      baseDir: root,
      cleanup: async (request) => {
        if (request.taskId === 'b-2') {
          throw new Error('cleanup-boom');
        }
        await fs.rm(request.dir, { recursive: true, force: true });
        return { ok: true, message: `已清理 ${request.dir}`, retained: false };
      },
    });
    await registry.acquire(buildInput('b-1', worktree));
    await registry.acquire(buildInput('b-2', worktree));
    await registry.acquire(buildInput('b-3', worktree));
    const result = await registry.cleanupAll();
    expect(result).toMatchObject({ ok: false, total: 3, cleaned: 2, failed: 1 });
    const failed = result.results.find((item) => !item.ok);
    expect(failed?.taskId).toBe('b-2');
    expect(failed?.reason).toContain('cleanup-boom');
    expect(registry.list().active.map((task) => task.taskId)).toEqual(['b-2']);
    expect(registry.list({ includeReleased: true }).released).toHaveLength(2);
  });

  it('完成历史超过上限时丢弃最旧记录', async () => {
    const registry = createOvnfsTaskRegistry({ maxHistory: 1 });
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    await registry.acquire(buildInput('h-1', worktree));
    await registry.acquire(buildInput('h-2', worktree));
    await registry.release({ taskId: 'h-1', success: true });
    await registry.release({ taskId: 'h-2', success: true });
    expect(registry.list({ includeReleased: true }).released.map((task) => task.taskId)).toEqual([
      'h-2',
    ]);
  });

  it('OVNFS 任务清理时卸载虚拟挂载', async () => {
    await writeWorkspaceFile(root, 'a.txt', 'a');
    const service = createOvnfsWorkspaceService();
    const registry = createOvnfsTaskRegistry();
    const acquired = await registry.acquire({
      taskId: 'o-1',
      owner: { id: 'owner-o-1' },
      prepare: {
        mainRoot: root,
        service,
        policy: { enabled: true, allowedRoots: [root] },
        ovnfsAvailable: true,
      },
    });
    expect(acquired.ok).toBe(true);
    if (!acquired.ok) return;
    expect(acquired.entry.backend).toBe('ovnfs');
    const status = registry.status('o-1');
    expect(status.ok).toBe(true);
    if (!status.ok) return;
    expect(status.workspace.mounted).toBe(true);
    const released = await registry.cleanupOne({ taskId: 'o-1' });
    expect(released.ok).toBe(true);
    expect(released.cleanup).toMatchObject({
      ok: true,
      backend: 'ovnfs',
      mountCleared: true,
    });
    expect(registry.status('o-1').ok).toBe(false);
    expect(service.status().state).toBe('unmounted');
  });
});
