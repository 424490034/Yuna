/**
 * 任务工作区准备测试
 *
 * 覆盖默认 worktree、OVNFS 选择、不可用回退、策略关闭与后端状态。
 */
import path from 'node:path';
import { createOvnfsWorkspaceService } from '../ovnfsWorkspaceServiceCore';
import {
  cleanupOvnfsTaskWorkspace,
  getOvnfsTaskWorkspaceStatus,
  prepareOvnfsTaskWorkspace,
} from '../ovnfsTaskWorkspaceCore';
import {
  createWorkspace,
  removeWorkspace,
  writeWorkspaceFile,
} from './helpers/ovnfsServiceTestHelper';
import { createFakeWorktreeAdapter } from './helpers/taskWorkspaceTestHelper';

describe('prepareOvnfsTaskWorkspace', () => {
  // 主工作区临时根
  let root: string;

  beforeEach(async () => {
    root = await createWorkspace('task-ws-prepare-');
  });

  afterEach(async () => {
    await removeWorkspace(root);
  });

  it('默认使用 worktree 并通过真实回调创建工作区', async () => {
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const result = await prepareOvnfsTaskWorkspace({ taskId: 't-default', mainRoot: root, worktree });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backend).toBe('worktree');
    expect(result.selectionReason).toBe('ovnfs_disabled');
    expect(result.fallback).toBe(false);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.handle.backend).toBe('worktree');
    expect(path.resolve(result.handle.workspaceRoot)).toContain(path.resolve(root));
    expect(result.entries.map((entry) => entry.relativePath)).toContain('seed.txt');
    expect(worktree.prepareRequests).toHaveLength(1);
  });

  it('显式启用且可用时选择 OVNFS 并挂载列表', async () => {
    await writeWorkspaceFile(root, 'src/a.ts', 'export {};\n');
    const result = await prepareOvnfsTaskWorkspace({
      taskId: 't-ovnfs',
      mainRoot: root,
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backend).toBe('ovnfs');
    expect(result.selectionReason).toBe('ovnfs_enabled');
    expect(result.fallback).toBe(false);
    expect(result.handle.workspaceRoot).toBe(path.resolve(root));
    expect(result.entries.map((entry) => entry.relativePath)).toEqual(
      expect.arrayContaining(['src', 'src/a.ts']),
    );
    const status = getOvnfsTaskWorkspaceStatus(result.handle);
    expect(status.mounted).toBe(true);
    expect(status.mountState).toBe('mounted');
    const cleanup = await cleanupOvnfsTaskWorkspace({ handle: result.handle, success: true });
    expect(cleanup.ok).toBe(true);
    expect(cleanup.mountCleared).toBe(true);
    expect(getOvnfsTaskWorkspaceStatus(result.handle).mounted).toBe(false);
  });

  it('OVNFS 不可用时显式回退 worktree', async () => {
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const result = await prepareOvnfsTaskWorkspace({
      taskId: 't-fallback',
      mainRoot: root,
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: false,
      worktree,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backend).toBe('worktree');
    expect(result.selectionReason).toBe('ovnfs_unavailable');
    expect(result.fallback).toBe(true);
    expect(result.fallbackReason).toBe('ovnfs_unavailable');
  });

  it('策略关闭时保持 worktree 且不创建挂载', async () => {
    const service = createOvnfsWorkspaceService();
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const result = await prepareOvnfsTaskWorkspace({
      taskId: 't-disabled',
      mainRoot: root,
      policy: { enabled: false, allowedRoots: [root] },
      ovnfsAvailable: true,
      service,
      worktree,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backend).toBe('worktree');
    expect(result.selectionReason).toBe('ovnfs_disabled');
    expect(result.fallback).toBe(false);
    expect(service.status().state).toBe('unmounted');
  });

  it('两个后端都不可用时返回明确失败', async () => {
    const result = await prepareOvnfsTaskWorkspace({
      taskId: 't-none',
      mainRoot: root,
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: false,
      worktreeAvailable: false,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('no_backend');
    expect(result.selectionReason).toBe('no_backend');
    expect(result.fallback).toBe(false);
  });

  it('任务标识为空时拒绝准备', async () => {
    const result = await prepareOvnfsTaskWorkspace({ taskId: '   ', mainRoot: root });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('invalid_task');
  });
});
