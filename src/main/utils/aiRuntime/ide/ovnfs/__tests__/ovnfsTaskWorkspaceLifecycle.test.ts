/**
 * 任务工作区清理与失败收敛测试
 *
 * 覆盖 worktree 清理成功/失败/异常、OVNFS 列表失败回收与非法挂载。
 */
import { createOvnfsWorkspaceService } from '../ovnfsWorkspaceServiceCore';
import {
  cleanupOvnfsTaskWorkspace,
  prepareOvnfsTaskWorkspace,
} from '../ovnfsTaskWorkspaceCore';
import { createWorkspace, removeWorkspace, writeWorkspaceFile } from './helpers/ovnfsServiceTestHelper';
import { createFakeWorktreeAdapter } from './helpers/taskWorkspaceTestHelper';

describe('cleanupOvnfsTaskWorkspace', () => {
  // 主工作区临时根
  let root: string;

  beforeEach(async () => {
    root = await createWorkspace('task-ws-cleanup-');
  });

  afterEach(async () => {
    await removeWorkspace(root);
  });

  it('worktree 清理成功时返回已清理状态', async () => {
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const prepared = await prepareOvnfsTaskWorkspace({ taskId: 'c-ok', mainRoot: root, worktree });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const result = await cleanupOvnfsTaskWorkspace({ handle: prepared.handle, success: true });
    expect(result).toMatchObject({
      ok: true,
      backend: 'worktree',
      mountCleared: false,
      worktreeCleaned: true,
      worktreeRetained: false,
    });
    expect(worktree.cleanupRequests).toHaveLength(1);
    expect(worktree.cleanupRequests[0]).toMatchObject({
      taskId: 'c-ok',
      dir: prepared.handle.worktreeDir,
      success: true,
    });
  });

  it('worktree 清理失败时保留并返回失败', async () => {
    const worktree = createFakeWorktreeAdapter({
      baseDir: root,
      cleanup: async (request) => ({ ok: false, message: `保留 ${request.dir}`, retained: true }),
    });
    const prepared = await prepareOvnfsTaskWorkspace({ taskId: 'c-fail', mainRoot: root, worktree });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const result = await cleanupOvnfsTaskWorkspace({ handle: prepared.handle, success: false });
    expect(result.ok).toBe(false);
    expect(result.worktreeRetained).toBe(true);
    expect(result.worktreeCleaned).toBe(false);
    expect(result.reason).toContain('保留');
  });

  it('worktree 清理抛异常时收敛为失败结果', async () => {
    const worktree = createFakeWorktreeAdapter({
      baseDir: root,
      cleanup: async () => {
        throw new Error('boom');
      },
    });
    const prepared = await prepareOvnfsTaskWorkspace({ taskId: 'c-throw', mainRoot: root, worktree });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const result = await cleanupOvnfsTaskWorkspace({ handle: prepared.handle, success: false });
    expect(result.ok).toBe(false);
    expect(result.worktreeRetained).toBe(true);
    expect(result.reason).toContain('boom');
  });

  it('OVNFS 列表失败时回收挂载并返回失败', async () => {
    await writeWorkspaceFile(root, 'a.txt', 'a');
    const service = createOvnfsWorkspaceService();
    const result = await prepareOvnfsTaskWorkspace({
      taskId: 'c-list',
      mainRoot: root,
      service,
      policy: { enabled: true, allowedRoots: [] },
      ovnfsAvailable: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('list_failed');
    expect(service.status().state).toBe('unmounted');
  });

  it('OVNFS 非法虚拟根时返回挂载失败', async () => {
    const result = await prepareOvnfsTaskWorkspace({
      taskId: 'c-mount',
      mainRoot: root,
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: true,
      virtualRoot: 'relative',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('mount_failed');
  });

  it('worktree 创建失败时返回明确失败', async () => {
    const worktree = createFakeWorktreeAdapter({
      baseDir: root,
      prepare: async () => ({ ok: false, reason: 'not-git-repo' }),
    });
    const result = await prepareOvnfsTaskWorkspace({
      taskId: 'c-prepare',
      mainRoot: root,
      worktree,
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: false,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('worktree_prepare_failed');
    expect(result.fallback).toBe(true);
    expect(result.reason).toContain('not-git-repo');
  });
});
