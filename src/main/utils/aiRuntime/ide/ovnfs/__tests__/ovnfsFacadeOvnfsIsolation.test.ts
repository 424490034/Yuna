/**
 * OVNFS 宿主门面多任务隔离测试
 *
 * 覆盖两个 OVNFS 任务并发准备、独立挂载与读写释放、重复标识与并发上限。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createOvnfsServiceFacade } from '../ovnfsServiceFacadeCore';
import { createOvnfsWorkspaceService } from '../ovnfsWorkspaceServiceCore';
import {
  createWorkspace,
  removeWorkspace,
  writeWorkspaceFile,
} from './helpers/ovnfsServiceTestHelper';

describe('ovnfsServiceFacadeCore OVNFS 多任务隔离', () => {
  // 任务 A 的真实根目录
  let rootA: string;
  // 任务 B 的真实根目录
  let rootB: string;

  beforeEach(async () => {
    rootA = await createWorkspace('facade-ovnfs-a-');
    rootB = await createWorkspace('facade-ovnfs-b-');
    await writeWorkspaceFile(rootA, 'a.txt', 'alpha');
    await writeWorkspaceFile(rootB, 'b.txt', 'beta');
  });

  afterEach(async () => {
    await removeWorkspace(rootA);
    await removeWorkspace(rootB);
  });

  it('两个 OVNFS 任务并发挂载并独立读写释放', async () => {
    // 宿主门面实例
    const facade = createOvnfsServiceFacade({ maxTasks: 4, maxOvnfsTasks: 4 });
    // 并发准备结果
    const [first, second] = await Promise.all([
      facade.prepare({
        taskId: 'iso-a',
        mainRoot: rootA,
        policy: { enabled: true, allowedRoots: [rootA], accessMode: 'write' },
        ovnfsAvailable: true,
      }),
      facade.prepare({
        taskId: 'iso-b',
        mainRoot: rootB,
        policy: { enabled: true, allowedRoots: [rootB], accessMode: 'write' },
        ovnfsAvailable: true,
      }),
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.workspace.mountId).not.toBe(second.workspace.mountId);
    expect(first.workspace.mounted).toBe(true);
    expect(second.workspace.mounted).toBe(true);
    expect(facade.list().active).toHaveLength(2);
    expect(facade.backendStatus().ovnfsTasks).toBe(2);

    // 任务 A 写入结果
    const writtenA = await facade.write({ taskId: 'iso-a', relativePath: 'own-a.txt', content: 'A' });
    // 任务 B 写入结果
    const writtenB = await facade.write({ taskId: 'iso-b', relativePath: 'own-b.txt', content: 'B' });
    expect(writtenA.ok).toBe(true);
    expect(writtenB.ok).toBe(true);
    expect(await fs.readFile(path.join(rootA, 'own-a.txt'), 'utf8')).toBe('A');
    expect(await fs.readFile(path.join(rootB, 'own-b.txt'), 'utf8')).toBe('B');

    // 任务 A 列表结果
    const listedA = await facade.list({ taskId: 'iso-a' });
    // 任务 B 列表结果
    const listedB = await facade.list({ taskId: 'iso-b' });
    expect(listedA.ok).toBe(true);
    expect(listedB.ok).toBe(true);
    if (!listedA.ok || !listedB.ok) return;
    // A 的相对路径集合
    const pathsA = listedA.entries.map((entry) => entry.relativePath);
    // B 的相对路径集合
    const pathsB = listedB.entries.map((entry) => entry.relativePath);
    expect(pathsA).toEqual(expect.arrayContaining(['a.txt', 'own-a.txt']));
    expect(pathsB).toEqual(expect.arrayContaining(['b.txt', 'own-b.txt']));
    expect(pathsA).not.toContain('b.txt');
    expect(pathsB).not.toContain('a.txt');

    // 跨任务读取结果
    const crossed = await facade.read({ taskId: 'iso-b', relativePath: 'a.txt' });
    expect(crossed.ok).toBe(false);
    if (crossed.ok) return;
    expect(crossed.code).toBe('not_found');

    // 任务 A 释放结果
    const releasedA = await facade.release({ taskId: 'iso-a', success: true });
    expect(releasedA.ok).toBe(true);
    expect(releasedA.cleanup).toMatchObject({ ok: true, mountCleared: true });
    expect(facade.status('iso-a').ok).toBe(false);

    // 释放后任务 B 的状态
    const statusB = facade.status('iso-b');
    expect(statusB.ok).toBe(true);
    if (!statusB.ok) return;
    expect(statusB.workspace.mounted).toBe(true);
    expect(statusB.workspace.mountId).toBe(second.workspace.mountId);

    // 释放后任务 B 读取结果
    const readB = await facade.read({ taskId: 'iso-b', relativePath: 'own-b.txt' });
    expect(readB.ok).toBe(true);
    if (!readB.ok) return;
    expect(readB.text).toBe('B');

    // 任务 B 释放结果
    const releasedB = await facade.release({ taskId: 'iso-b', success: true });
    expect(releasedB.ok).toBe(true);
    expect(facade.list().active).toHaveLength(0);
  });

  it('重复 OVNFS 任务标识被拒绝且不额外创建服务', async () => {
    // 服务工厂创建次数
    let created = 0;
    // 宿主门面实例
    const facade = createOvnfsServiceFacade({
      maxOvnfsTasks: 4,
      serviceFactory: () => {
        created += 1;
        return createOvnfsWorkspaceService();
      },
    });
    // 首次准备结果
    const first = await facade.prepare({
      taskId: 'dup-ovnfs',
      mainRoot: rootA,
      policy: { enabled: true, allowedRoots: [rootA] },
      ovnfsAvailable: true,
    });
    // 重复准备结果
    const second = await facade.prepare({
      taskId: 'dup-ovnfs',
      mainRoot: rootA,
      policy: { enabled: true, allowedRoots: [rootA] },
      ovnfsAvailable: true,
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.code).toBe('duplicate_task');
    expect(created).toBe(1);
    expect(facade.list().active).toHaveLength(1);
    expect(facade.status('dup-ovnfs').ok).toBe(true);
  });

  it('达到 OVNFS 并发上限时拒绝，释放后恢复容量', async () => {
    // 服务工厂创建次数
    let created = 0;
    // 宿主门面实例
    const facade = createOvnfsServiceFacade({
      maxTasks: 4,
      maxOvnfsTasks: 1,
      serviceFactory: () => {
        created += 1;
        return createOvnfsWorkspaceService();
      },
    });
    // 首个任务准备结果
    const first = await facade.prepare({
      taskId: 'cap-a',
      mainRoot: rootA,
      policy: { enabled: true, allowedRoots: [rootA] },
      ovnfsAvailable: true,
    });
    // 超限准备结果
    const rejected = await facade.prepare({
      taskId: 'cap-b',
      mainRoot: rootB,
      policy: { enabled: true, allowedRoots: [rootB] },
      ovnfsAvailable: true,
    });
    expect(first.ok).toBe(true);
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.code).toBe('max_ovnfs_tasks');
    expect(rejected.backend).toBe('ovnfs');
    expect(created).toBe(1);
    expect(
      facade.backendStatus({
        policy: { enabled: true, allowedRoots: [rootA] },
        ovnfsAvailable: true,
      }).maxOvnfsTasks,
    ).toBe(1);

    // 释放后重新准备结果
    await facade.release({ taskId: 'cap-a', success: true });
    const retried = await facade.prepare({
      taskId: 'cap-b',
      mainRoot: rootB,
      policy: { enabled: true, allowedRoots: [rootB] },
      ovnfsAvailable: true,
    });
    expect(retried.ok).toBe(true);
    expect(created).toBe(2);
  });
});
