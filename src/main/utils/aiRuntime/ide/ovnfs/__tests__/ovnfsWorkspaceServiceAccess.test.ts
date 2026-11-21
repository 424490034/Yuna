/**
 * OVNFS 工作区服务访问控制测试
 *
 * 覆盖只读拒绝、大小上限、路径穿越、符号链接逃逸、禁用与允许根。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeOvnfsPolicy } from '../ovnfsPolicyCore';
import { createOvnfsWorkspaceService } from '../ovnfsWorkspaceServiceCore';
import {
  createDirectoryLink,
  createWorkspace,
  mountWorkspace,
  removeWorkspace,
  writeWorkspaceFile,
} from './helpers/ovnfsServiceTestHelper';

describe('ovnfsWorkspaceServiceAccess', () => {
  let root: string;
  let outsideRoot: string;

  beforeEach(async () => {
    root = await createWorkspace('ovnfs-svc-access-');
    outsideRoot = await createWorkspace('ovnfs-svc-access-out-');
  });

  afterEach(async () => {
    await removeWorkspace(root);
    await removeWorkspace(outsideRoot);
  });

  it('只读策略拒绝写入且不产生文件', async () => {
    const { service } = mountWorkspace(root);
    const denied = await service.writeText({ virtualPath: '/workspace/blocked.txt', content: 'nope' });
    expect(denied.ok).toBe(false);
    if (denied.ok) return;
    expect(denied.code).toBe('write_denied');
    await expect(fs.access(path.join(root, 'blocked.txt'))).rejects.toBeDefined();
  });

  it('读取超过大小上限的文件被拒绝', async () => {
    await writeWorkspaceFile(root, 'big.txt', '0123456789');
    const { service } = mountWorkspace(root, { maxFileSizeBytes: 4 });
    const result = await service.readText({ virtualPath: '/workspace/big.txt' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('file_too_large');
  });

  it('写入超过大小上限的内容被拒绝且不落盘', async () => {
    const { service } = mountWorkspace(root, { accessMode: 'write', maxFileSizeBytes: 4 });
    const result = await service.writeText({ virtualPath: '/workspace/big.txt', content: '0123456789' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('file_too_large');
    await expect(fs.access(path.join(root, 'big.txt'))).rejects.toBeDefined();
  });

  it('路径穿越在读取与写入时均被拒绝', async () => {
    const { service } = mountWorkspace(root, { accessMode: 'write' });
    const read = await service.readText({ virtualPath: '/workspace/../escape.txt' });
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.code).toBe('outside_root');
    const write = await service.writeText({ virtualPath: '/workspace/../escape.txt', content: 'x' });
    expect(write.ok).toBe(false);
    if (write.ok) return;
    expect(write.code).toBe('outside_root');
  });

  it('符号链接指向工作区外时读写均被拒绝', async () => {
    await writeWorkspaceFile(outsideRoot, 'secret.txt', 'secret');
    const created = await createDirectoryLink(outsideRoot, path.join(root, 'outside-link'));
    if (!created) return;
    const { service } = mountWorkspace(root, { accessMode: 'write' });
    const read = await service.readText({ virtualPath: '/workspace/outside-link/secret.txt' });
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.code).toBe('symlink_escape');
    const write = await service.writeText({ virtualPath: '/workspace/outside-link/new.txt', content: 'x' });
    expect(write.ok).toBe(false);
    if (write.ok) return;
    expect(write.code).toBe('symlink_escape');
    await expect(fs.access(path.join(outsideRoot, 'new.txt'))).rejects.toBeDefined();
  });

  it('禁用服务对解析、列表、读写统一返回 disabled', async () => {
    const service = createOvnfsWorkspaceService();
    const mounted = service.mount({
      mountId: 'off',
      workspaceRoot: root,
      virtualRoot: '/workspace',
      policy: normalizeOvnfsPolicy({ enabled: false, allowedRoots: [root] }),
    });
    expect(mounted.ok).toBe(true);
    const resolve = await service.resolve('/workspace/a.txt');
    const list = await service.list();
    const read = await service.readText({ virtualPath: '/workspace/a.txt' });
    const write = await service.writeText({ virtualPath: '/workspace/a.txt', content: 'x' });
    for (const outcome of [resolve, list, read, write]) {
      expect(outcome.ok).toBe(false);
      if (outcome.ok) continue;
      expect(outcome.code).toBe('disabled');
    }
  });

  it('未挂载时所有操作返回 not_mounted', async () => {
    const service = createOvnfsWorkspaceService();
    const resolve = await service.resolve('/workspace/a.txt');
    const list = await service.list();
    const read = await service.readText({ virtualPath: '/workspace/a.txt' });
    const write = await service.writeText({ virtualPath: '/workspace/a.txt', content: 'x' });
    for (const outcome of [resolve, list, read, write]) {
      expect(outcome.ok).toBe(false);
      if (outcome.ok) continue;
      expect(outcome.code).toBe('not_mounted');
    }
  });

  it('允许根之外的路径返回 root_escape', async () => {
    await writeWorkspaceFile(root, 'allowed/a.txt', 'ok');
    await writeWorkspaceFile(root, 'other/b.txt', 'no');
    const { service } = mountWorkspace(root, { allowedRoots: [path.join(root, 'allowed')] });
    const inside = await service.readText({ virtualPath: '/workspace/allowed/a.txt' });
    expect(inside.ok).toBe(true);
    const outside = await service.readText({ virtualPath: '/workspace/other/b.txt' });
    expect(outside.ok).toBe(false);
    if (outside.ok) return;
    expect(outside.code).toBe('root_escape');
  });

  it('工作区根不可访问时返回 workspace_missing', async () => {
    const service = createOvnfsWorkspaceService();
    const mounted = service.mount({
      mountId: 'missing',
      workspaceRoot: path.join(root, 'not-created'),
      virtualRoot: '/workspace',
      policy: normalizeOvnfsPolicy({ enabled: true, allowedRoots: [path.join(root, 'not-created')] }),
    });
    expect(mounted.ok).toBe(true);
    const result = await service.resolve('/workspace/a.txt');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('workspace_missing');
  });
});
