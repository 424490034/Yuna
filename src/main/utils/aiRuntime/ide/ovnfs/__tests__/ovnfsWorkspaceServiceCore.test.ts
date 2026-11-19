/**
 * OVNFS 工作区服务核心测试
 *
 * 覆盖真实临时目录下的挂载状态、有界列表、真实读写与路径解析。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createOvnfsWorkspaceService } from '../ovnfsWorkspaceServiceCore';
import {
  createWorkspace,
  mountWorkspace,
  removeWorkspace,
  writeWorkspaceFile,
} from './helpers/ovnfsServiceTestHelper';

describe('ovnfsWorkspaceServiceCore', () => {
  let root: string;

  beforeEach(async () => {
    root = await createWorkspace('ovnfs-svc-core-');
  });

  afterEach(async () => {
    await removeWorkspace(root);
  });

  it('挂载后可查询状态，卸载后拒绝访问', async () => {
    const service = createOvnfsWorkspaceService();
    expect(service.status().state).toBe('unmounted');
    const mounted = service.mount({
      mountId: 'm1',
      workspaceRoot: root,
      virtualRoot: '/workspace',
      policy: { enabled: true, allowedRoots: [root], accessMode: 'read', maxFileSizeBytes: 1024, allowNetwork: false },
    });
    expect(mounted.ok).toBe(true);
    expect(mounted.state).toBe('mounted');
    expect(service.status().mountId).toBe('m1');
    const removed = service.unmount('m1');
    expect(removed.ok).toBe(true);
    expect(service.status().state).toBe('unmounted');
    const after = await service.readText({ virtualPath: '/workspace/a.txt' });
    expect(after.ok).toBe(false);
    if (after.ok) return;
    expect(after.code).toBe('not_mounted');
  });

  it('列表默认跳过隐藏文件并保持稳定顺序', async () => {
    await writeWorkspaceFile(root, 'a.txt', 'aaa');
    await writeWorkspaceFile(root, 'b/x.txt', 'xxxxx');
    await writeWorkspaceFile(root, 'c.txt', 'cc');
    await writeWorkspaceFile(root, '.hidden.txt', 'secret');
    await writeWorkspaceFile(root, 'node_modules/dep.js', 'dep');
    const { service } = mountWorkspace(root);
    const first = await service.list({ ignore: ['node_modules'] });
    const second = await service.list({ ignore: ['node_modules'] });
    expect(first.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.entries.map((entry) => entry.relativePath)).toEqual(['a.txt', 'b', 'c.txt', 'b/x.txt']);
    expect(first.skipped.hidden).toBe(1);
    expect(first.skipped.ignored).toBe(1);
    expect(second.entries).toEqual(first.entries);
  });

  it('列表超过条目上限时截断', async () => {
    await writeWorkspaceFile(root, 'a.txt', 'a');
    await writeWorkspaceFile(root, 'b.txt', 'b');
    await writeWorkspaceFile(root, 'c.txt', 'c');
    const { service } = mountWorkspace(root);
    const result = await service.list({ maxEntries: 2 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entries).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(result.truncatedBy).toBe('entries');
  });

  it('列表超过字节上限时截断', async () => {
    await writeWorkspaceFile(root, 'a.txt', 'aaa');
    await writeWorkspaceFile(root, 'b.txt', 'bbb');
    const { service } = mountWorkspace(root);
    const result = await service.list({ maxBytes: 4 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entries.map((entry) => entry.relativePath)).toEqual(['a.txt']);
    expect(result.totalBytes).toBe(3);
    expect(result.truncatedBy).toBe('bytes');
  });

  it('列表超过深度上限时截断', async () => {
    await writeWorkspaceFile(root, 'a.txt', 'a');
    await writeWorkspaceFile(root, 'b/x.txt', 'x');
    const { service } = mountWorkspace(root);
    const result = await service.list({ maxDepth: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entries.map((entry) => entry.relativePath)).toEqual(['a.txt', 'b']);
    expect(result.truncatedBy).toBe('depth');
  });

  it('列表可列出子目录，缺失路径与非目录分别报错', async () => {
    await writeWorkspaceFile(root, 'b/x.txt', 'x');
    const { service } = mountWorkspace(root);
    const sub = await service.list({ virtualPath: '/workspace/b' });
    expect(sub.ok).toBe(true);
    if (!sub.ok) return;
    expect(sub.entries.map((entry) => entry.relativePath)).toEqual(['x.txt']);
    const missing = await service.list({ virtualPath: '/workspace/missing' });
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.code).toBe('not_found');
    const file = await service.list({ virtualPath: '/workspace/b/x.txt' });
    expect(file.ok).toBe(false);
    if (file.ok) return;
    expect(file.code).toBe('not_a_directory');
  });

  it('写入后可通过真实文件系统读取，再经服务读回', async () => {
    const { service } = mountWorkspace(root, { accessMode: 'write' });
    const written = await service.writeText({ virtualPath: '/workspace/notes.txt', content: 'hello ovnfs' });
    expect(written.ok).toBe(true);
    if (!written.ok) return;
    expect(written.sizeBytes).toBe(11);
    await expect(fs.readFile(path.join(root, 'notes.txt'), 'utf8')).resolves.toBe('hello ovnfs');
    const read = await service.readText({ virtualPath: '/workspace/notes.txt' });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.text).toBe('hello ovnfs');
    expect(read.relativePath).toBe('notes.txt');
  });

  it('读取缺失路径与目录时返回明确失败', async () => {
    const { service } = mountWorkspace(root);
    const missing = await service.readText({ virtualPath: '/workspace/missing.txt' });
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.code).toBe('not_found');
    const directory = await service.readText({ virtualPath: '/workspace' });
    expect(directory.ok).toBe(false);
    if (directory.ok) return;
    expect(directory.code).toBe('not_a_file');
  });

  it('解析路径返回映射结果并拒绝虚拟根之外的穿越', async () => {
    await writeWorkspaceFile(root, 'src/a.ts', 'export {};\n');
    const { service } = mountWorkspace(root);
    const resolved = await service.resolve('/workspace/src/a.ts');
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.relativePath).toBe('src/a.ts');
    expect(resolved.absolutePath).toBe(path.join(root, 'src', 'a.ts'));
    const escaped = await service.resolve('/workspace/../escape.txt');
    expect(escaped.ok).toBe(false);
    if (escaped.ok) return;
    expect(escaped.code).toBe('outside_root');
  });
});
