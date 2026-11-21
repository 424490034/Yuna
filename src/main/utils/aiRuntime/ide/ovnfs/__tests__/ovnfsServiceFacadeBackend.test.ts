/**
 * OVNFS 宿主门面后端选择测试
 *
 * 覆盖 OVNFS 显式选择、不可用回退、策略拒绝与后端状态统计。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createOvnfsServiceFacade } from '../ovnfsServiceFacadeCore';
import {
  createWorkspace,
  removeWorkspace,
  writeWorkspaceFile,
} from './helpers/ovnfsServiceTestHelper';
import { createFakeWorktreeAdapter } from './helpers/taskWorkspaceTestHelper';

describe('ovnfsServiceFacadeCore 后端选择', () => {
  // 主工作区临时根
  let root: string;

  beforeEach(async () => {
    root = await createWorkspace('service-facade-backend-');
  });

  afterEach(async () => {
    await removeWorkspace(root);
  });

  it('显式启用且可用时选择 OVNFS 并完成读写列表释放', async () => {
    await writeWorkspaceFile(root, 'seed/ovnfs.txt', 'ovnfs');
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 准备结果
    const prepared = await facade.prepare({
      taskId: 'o-1',
      mainRoot: root,
      policy: { enabled: true, allowedRoots: [root], accessMode: 'write' },
      ovnfsAvailable: true,
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.backend).toBe('ovnfs');
    expect(prepared.selectionReason).toBe('ovnfs_enabled');
    expect(prepared.fallback).toBe(false);
    expect(prepared.workspace.mounted).toBe(true);
    expect(prepared.entries.map((entry) => entry.relativePath)).toContain('seed/ovnfs.txt');

    // 读取结果
    const read = await facade.read({ taskId: 'o-1', relativePath: 'seed/ovnfs.txt' });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.text).toBe('ovnfs');

    // 写入结果
    const written = await facade.write({
      taskId: 'o-1',
      relativePath: 'seed/new.txt',
      content: 'new',
    });
    expect(written.ok).toBe(true);
    // 真实文件内容
    const fileText = await fs.readFile(path.join(root, 'seed', 'new.txt'), 'utf8');
    expect(fileText).toBe('new');

    // 子目录列表结果
    const listed = await facade.list({ taskId: 'o-1', relativePath: 'seed' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.entries.map((entry) => entry.relativePath)).toEqual(['new.txt', 'ovnfs.txt']);

    // 释放结果
    const released = await facade.release({ taskId: 'o-1', success: true });
    expect(released.ok).toBe(true);
    expect(released.cleanup).toMatchObject({ ok: true, backend: 'ovnfs', mountCleared: true });
  });

  it('OVNFS 不可用时显式回退 worktree', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 注入式工作树回调
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    // 准备结果
    const prepared = await facade.prepare({
      taskId: 'f-1',
      mainRoot: root,
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: false,
      worktree,
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.backend).toBe('worktree');
    expect(prepared.selectionReason).toBe('ovnfs_unavailable');
    expect(prepared.fallback).toBe(true);
    expect(prepared.fallbackReason).toBe('ovnfs_unavailable');
  });

  it('只读策略下拒绝写入', async () => {
    await writeWorkspaceFile(root, 'readonly.txt', 'readonly');
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 准备结果
    const prepared = await facade.prepare({
      taskId: 'p-1',
      mainRoot: root,
      policy: { enabled: true, allowedRoots: [root], accessMode: 'read' },
      ovnfsAvailable: true,
    });
    expect(prepared.ok).toBe(true);
    // 写入结果
    const written = await facade.write({ taskId: 'p-1', relativePath: 'denied.txt', content: 'x' });
    expect(written.ok).toBe(false);
    if (written.ok) return;
    expect(written.code).toBe('write_denied');
    // 只读文件仍可读取
    const read = await facade.read({ taskId: 'p-1', relativePath: 'readonly.txt' });
    expect(read.ok).toBe(true);
  });

  it('backendStatus 默认 worktree，启用且可用时选择 OVNFS', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 默认后端状态
    const defaultStatus = facade.backendStatus();
    expect(defaultStatus.ok).toBe(true);
    expect(defaultStatus.backend).toBe('worktree');
    expect(defaultStatus.reason).toBe('ovnfs_disabled');
    expect(defaultStatus.ovnfsEnabled).toBe(false);
    expect(defaultStatus.activeTasks).toBe(0);
    expect(defaultStatus.worktreeTasks).toBe(0);
    expect(defaultStatus.ovnfsTasks).toBe(0);

    // 启用且可用状态
    const enabledStatus = facade.backendStatus({
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: true,
    });
    expect(enabledStatus.backend).toBe('ovnfs');
    expect(enabledStatus.reason).toBe('ovnfs_enabled');
    expect(enabledStatus.ovnfsEnabled).toBe(true);
    expect(enabledStatus.fallback).toBe(false);

    // 启用但不可用状态
    const fallbackStatus = facade.backendStatus({
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: false,
    });
    expect(fallbackStatus.backend).toBe('worktree');
    expect(fallbackStatus.reason).toBe('ovnfs_unavailable');
    expect(fallbackStatus.fallback).toBe(true);

    // 注入式工作树回调
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    await facade.prepare({ taskId: 's-1', mainRoot: root, worktree });
    // 含任务的状态
    const withTaskStatus = facade.backendStatus();
    expect(withTaskStatus.activeTasks).toBe(1);
    expect(withTaskStatus.worktreeTasks).toBe(1);
    expect(withTaskStatus.ovnfsTasks).toBe(0);
  });

  it('两个后端都不可用时 backendStatus 给出不可用结论', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 不可用状态
    const status = facade.backendStatus({
      policy: { enabled: true, allowedRoots: [root] },
      ovnfsAvailable: false,
      worktreeAvailable: false,
    });
    expect(status.ok).toBe(false);
    expect(status.reason).toBe('no_backend');
    expect(status.fallback).toBe(false);
  });
});
