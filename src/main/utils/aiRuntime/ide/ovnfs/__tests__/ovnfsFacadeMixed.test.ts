/**
 * OVNFS 宿主门面混合后端与清理隔离测试
 *
 * 覆盖 worktree 与 OVNFS 任务并存、相互独立释放，以及全量清理的单任务失败隔离。
 */
import { createOvnfsServiceFacade } from '../ovnfsServiceFacadeCore';
import { createOvnfsWorkspaceService } from '../ovnfsWorkspaceServiceCore';
import type { OvnfsWorkspaceService } from '../ovnfsWorkspaceServiceTypes';
import {
  createWorkspace,
  removeWorkspace,
  writeWorkspaceFile,
} from './helpers/ovnfsServiceTestHelper';
import { createFakeWorktreeAdapter } from './helpers/taskWorkspaceTestHelper';

/** 构建卸载总是抛错的服务，模拟单任务清理异常 */
function createFailingUnmountService(): OvnfsWorkspaceService {
  // 真实工作区服务
  const service = createOvnfsWorkspaceService();
  return {
    ...service,
    unmount: () => {
      throw new Error('unmount boom');
    },
  };
}

describe('ovnfsServiceFacadeCore 混合后端与清理隔离', () => {
  // 工作树基础目录
  let rootWorktree: string;
  // OVNFS 任务 A 根目录
  let rootA: string;
  // OVNFS 任务 B 根目录
  let rootB: string;

  beforeEach(async () => {
    rootWorktree = await createWorkspace('facade-mixed-wt-');
    rootA = await createWorkspace('facade-mixed-a-');
    rootB = await createWorkspace('facade-mixed-b-');
    await writeWorkspaceFile(rootA, 'a.txt', 'alpha');
    await writeWorkspaceFile(rootB, 'b.txt', 'beta');
  });

  afterEach(async () => {
    await removeWorkspace(rootWorktree);
    await removeWorkspace(rootA);
    await removeWorkspace(rootB);
  });

  it('worktree 与 OVNFS 任务并存且释放互不影响', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade({ maxTasks: 4, maxOvnfsTasks: 2 });
    // 注入式工作树回调
    const worktree = createFakeWorktreeAdapter({ baseDir: rootWorktree });
    // 工作树任务准备结果
    const worktreeTask = await facade.prepare({
      taskId: 'mix-wt',
      mainRoot: rootWorktree,
      worktree,
    });
    // OVNFS 任务准备结果
    const ovnfsTask = await facade.prepare({
      taskId: 'mix-ovnfs',
      mainRoot: rootA,
      policy: { enabled: true, allowedRoots: [rootA], accessMode: 'write' },
      ovnfsAvailable: true,
    });
    expect(worktreeTask.ok).toBe(true);
    expect(ovnfsTask.ok).toBe(true);
    if (!worktreeTask.ok || !ovnfsTask.ok) return;
    expect(worktreeTask.backend).toBe('worktree');
    expect(ovnfsTask.backend).toBe('ovnfs');
    expect(facade.backendStatus().worktreeTasks).toBe(1);
    expect(facade.backendStatus().ovnfsTasks).toBe(1);

    // 工作树写入结果
    const writtenWorktree = await facade.write({
      taskId: 'mix-wt',
      relativePath: 'wt.txt',
      content: 'worktree',
    });
    // OVNFS 写入结果
    const writtenOvnfs = await facade.write({
      taskId: 'mix-ovnfs',
      relativePath: 'ovnfs.txt',
      content: 'ovnfs',
    });
    expect(writtenWorktree.ok).toBe(true);
    expect(writtenOvnfs.ok).toBe(true);

    // 工作树释放结果
    const releasedWorktree = await facade.release({ taskId: 'mix-wt', success: true });
    expect(releasedWorktree.ok).toBe(true);
    expect(facade.status('mix-wt').ok).toBe(false);

    // 释放工作树后的 OVNFS 状态
    const ovnfsStatus = facade.status('mix-ovnfs');
    expect(ovnfsStatus.ok).toBe(true);
    if (!ovnfsStatus.ok) return;
    expect(ovnfsStatus.workspace.mounted).toBe(true);

    // 释放工作树后的 OVNFS 读取结果
    const readOvnfs = await facade.read({ taskId: 'mix-ovnfs', relativePath: 'ovnfs.txt' });
    expect(readOvnfs.ok).toBe(true);
    if (!readOvnfs.ok) return;
    expect(readOvnfs.text).toBe('ovnfs');

    // OVNFS 释放结果
    const releasedOvnfs = await facade.release({ taskId: 'mix-ovnfs', success: true });
    expect(releasedOvnfs.ok).toBe(true);
    expect(facade.list().active).toHaveLength(0);
  });

  it('cleanupAll 隔离单个 OVNFS 任务清理异常', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade({ maxTasks: 4, maxOvnfsTasks: 4 });
    // 卸载会抛错的任务准备结果
    const failing = await facade.prepare({
      taskId: 'clean-fail',
      mainRoot: rootA,
      policy: { enabled: true, allowedRoots: [rootA] },
      ovnfsAvailable: true,
      service: createFailingUnmountService(),
    });
    // 正常任务准备结果
    const healthy = await facade.prepare({
      taskId: 'clean-ok',
      mainRoot: rootB,
      policy: { enabled: true, allowedRoots: [rootB] },
      ovnfsAvailable: true,
    });
    expect(failing.ok).toBe(true);
    expect(healthy.ok).toBe(true);

    // 全量清理结果
    const cleaned = await facade.cleanupAll({ success: true });
    expect(cleaned.total).toBe(2);
    expect(cleaned.cleaned).toBe(1);
    expect(cleaned.failed).toBe(1);
    expect(cleaned.ok).toBe(false);
    // 失败任务清理结果
    const failedResult = cleaned.results.find((item) => item.taskId === 'clean-fail');
    // 成功任务清理结果
    const okResult = cleaned.results.find((item) => item.taskId === 'clean-ok');
    expect(failedResult?.ok).toBe(false);
    expect(failedResult?.reason).toContain('任务清理异常');
    expect(okResult?.ok).toBe(true);

    // 清理失败任务仍保持挂载
    const failedStatus = facade.status('clean-fail');
    expect(failedStatus.ok).toBe(true);
    if (!failedStatus.ok) return;
    expect(failedStatus.workspace.mounted).toBe(true);
    expect(facade.status('clean-ok').ok).toBe(false);
    expect(facade.list().active.map((task) => task.taskId)).toEqual(['clean-fail']);
  });
});
