/**
 * OVNFS 宿主门面工作区生命周期测试
 *
 * 覆盖默认 worktree 下的准备、读写、列表、释放、全量清理与重复标识。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createOvnfsServiceFacade } from '../ovnfsServiceFacadeCore';
import { createWorkspace, removeWorkspace } from './helpers/ovnfsServiceTestHelper';
import { createFakeWorktreeAdapter } from './helpers/taskWorkspaceTestHelper';

describe('ovnfsServiceFacadeCore worktree 生命周期', () => {
  // 主工作区临时根
  let root: string;

  beforeEach(async () => {
    root = await createWorkspace('service-facade-worktree-');
  });

  afterEach(async () => {
    await removeWorkspace(root);
  });

  it('默认 worktree 下完成准备、写入、读取、列表与释放', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade({ maxTasks: 4 });
    // 注入式工作树回调
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    // 准备结果
    const prepared = await facade.prepare({ taskId: 'w-1', mainRoot: root, worktree });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.backend).toBe('worktree');
    expect(prepared.selectionReason).toBe('ovnfs_disabled');
    expect(prepared.fallback).toBe(false);
    expect(prepared.task.owner.id).toBe('w-1');
    expect(prepared.workspace.backend).toBe('worktree');
    expect(prepared.entries.map((entry) => entry.relativePath)).toContain('seed.txt');

    // 写入结果
    const written = await facade.write({ taskId: 'w-1', relativePath: 'notes.txt', content: 'hello' });
    expect(written.ok).toBe(true);
    if (!written.ok) return;
    expect(written.sizeBytes).toBe(5);
    // 真实工作区文件内容
    const fileText = await fs.readFile(path.join(prepared.workspace.workspaceRoot, 'notes.txt'), 'utf8');
    expect(fileText).toBe('hello');

    // 读取结果
    const read = await facade.read({ taskId: 'w-1', relativePath: 'notes.txt' });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.text).toBe('hello');
    expect(read.relativePath).toBe('notes.txt');

    // 列表结果
    const listed = await facade.list({ taskId: 'w-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.entries.map((entry) => entry.relativePath)).toEqual(
      expect.arrayContaining(['notes.txt', 'seed.txt']),
    );

    // 释放结果
    const released = await facade.release({ taskId: 'w-1', success: true });
    expect(released.ok).toBe(true);
    expect(facade.list().active).toHaveLength(0);
    expect(facade.list({ includeReleased: true }).released.map((task) => task.taskId)).toEqual(['w-1']);

    // 释放后的读取结果
    const afterRelease = await facade.read({ taskId: 'w-1', relativePath: 'notes.txt' });
    expect(afterRelease.ok).toBe(false);
    if (afterRelease.ok) return;
    expect(afterRelease.code).toBe('not_found');
  });

  it('无 taskId 时 list 返回任务注册表视图', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 注入式工作树回调
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    await facade.prepare({ taskId: 'l-1', mainRoot: root, worktree });
    await facade.prepare({ taskId: 'l-2', mainRoot: root, worktree });
    expect(facade.list().active.map((task) => task.taskId).sort()).toEqual(['l-1', 'l-2']);
    await facade.release({ taskId: 'l-1', success: true });
    expect(facade.list({ includeReleased: true }).released.map((task) => task.taskId)).toEqual([
      'l-1',
    ]);
  });

  it('重复任务标识被拒绝且不重复准备工作树', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 注入式工作树回调
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const first = await facade.prepare({ taskId: 'd-1', mainRoot: root, worktree });
    expect(first.ok).toBe(true);
    const second = await facade.prepare({ taskId: 'd-1', mainRoot: root, worktree });
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.code).toBe('duplicate_task');
    expect(worktree.prepareRequests).toHaveLength(1);
    expect(facade.list().active).toHaveLength(1);
  });

  it('cleanupAll 回收全部任务并清除门面句柄', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 注入式工作树回调
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    await facade.prepare({ taskId: 'a-1', mainRoot: root, worktree });
    await facade.prepare({ taskId: 'a-2', mainRoot: root, worktree });
    // 全量清理结果
    const cleaned = await facade.cleanupAll({ success: true });
    expect(cleaned).toMatchObject({ ok: true, total: 2, cleaned: 2, failed: 0 });
    expect(facade.list().active).toHaveLength(0);
    expect(facade.list({ includeReleased: true }).released).toHaveLength(2);
    // 清理后的读取结果
    const afterCleanup = await facade.read({ taskId: 'a-1', relativePath: 'seed.txt' });
    expect(afterCleanup.ok).toBe(false);
    if (afterCleanup.ok) return;
    expect(afterCleanup.code).toBe('not_found');
  });

  it('拒绝越出工作区根的相对路径', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade();
    // 注入式工作树回调
    const worktree = createFakeWorktreeAdapter({ baseDir: root });
    const prepared = await facade.prepare({ taskId: 'e-1', mainRoot: root, worktree });
    expect(prepared.ok).toBe(true);
    // 越界读取结果
    const escaped = await facade.read({ taskId: 'e-1', relativePath: '../escape.txt' });
    expect(escaped.ok).toBe(false);
    if (escaped.ok) return;
    expect(escaped.code).toBe('parent_escape');
  });
});
