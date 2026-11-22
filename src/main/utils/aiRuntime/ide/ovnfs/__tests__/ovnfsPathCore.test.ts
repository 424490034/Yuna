/**
 * OVNFS 虚拟路径映射核心测试
 *
 * 覆盖真实目录映射、分隔符归一、根目录逃逸与符号链接逃逸。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createVirtualMount,
  isPathInsideRoot,
  resolveWorkspaceVirtualPath,
  toVirtualPath,
  toWorkspaceRelative,
  type OvnfsVirtualMount,
} from '../ovnfsPathCore';

/** 创建符号链接，Windows 目录使用 junction 以避开权限要求 */
async function createDirectoryLink(target: string, linkPath: string): Promise<boolean> {
  try {
    await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES' || code === 'ENOSYS') return false;
    throw error;
  }
}

describe('ovnfsPathCore', () => {
  let workspaceRoot: string;
  let outsideRoot: string;
  let mount: OvnfsVirtualMount;

  beforeEach(async () => {
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ovnfs-path-ws-'));
    outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ovnfs-path-out-'));
    await fs.mkdir(path.join(workspaceRoot, 'src'), { recursive: true });
    await fs.writeFile(path.join(workspaceRoot, 'src', 'a.ts'), 'export const a = 1;\n', 'utf8');
    mount = createVirtualMount({ workspaceRoot, virtualRoot: '/workspace' });
  });

  afterEach(async () => {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  });

  it('工作区相对路径映射为虚拟路径并可反向还原', () => {
    const forward = toVirtualPath({ mount, relativePath: 'src/a.ts' });
    expect(forward.ok).toBe(true);
    if (!forward.ok) return;
    expect(forward.virtualPath).toBe('/workspace/src/a.ts');
    expect(forward.absolutePath).toBe(path.join(workspaceRoot, 'src', 'a.ts'));

    const backward = toWorkspaceRelative({ mount, virtualPath: '/workspace/src/a.ts' });
    expect(backward.ok).toBe(true);
    if (!backward.ok) return;
    expect(backward.relativePath).toBe('src/a.ts');
    expect(backward.absolutePath).toBe(path.join(workspaceRoot, 'src', 'a.ts'));
  });

  it('Windows 与 POSIX 分隔符统一归一', () => {
    const forward = toVirtualPath({ mount, relativePath: 'src\\a.ts' });
    expect(forward.ok && forward.virtualPath).toBe('/workspace/src/a.ts');

    const backward = toWorkspaceRelative({ mount, virtualPath: '\\workspace\\src\\a.ts' });
    expect(backward.ok && backward.relativePath).toBe('src/a.ts');
  });

  it('根目录自身映射为空相对路径', () => {
    const forward = toVirtualPath({ mount, relativePath: '' });
    expect(forward.ok && forward.virtualPath).toBe('/workspace');
    const backward = toWorkspaceRelative({ mount, virtualPath: '/workspace' });
    expect(backward.ok && backward.relativePath).toBe('');
  });

  it('相对路径跨越 .. 返回确定错误', () => {
    const result = toVirtualPath({ mount, relativePath: '../secret.txt' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('parent_escape');
    expect(result.reason).toBe('相对路径包含越界的 .. 片段');
  });

  it('绝对相对路径被拒绝', () => {
    const result = toVirtualPath({ mount, relativePath: '/etc/passwd' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('invalid_relative');
  });

  it('虚拟路径越出虚拟根返回确定错误', () => {
    const result = toWorkspaceRelative({ mount, virtualPath: '/other/src/a.ts' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('outside_root');
    expect(result.reason).toBe('虚拟路径越出虚拟根目录');
  });

  it('空虚拟根与越界虚拟根无法创建挂载', () => {
    expect(() => createVirtualMount({ workspaceRoot, virtualRoot: 'workspace' })).toThrow('虚拟根目录必须是');
    expect(() => createVirtualMount({ workspaceRoot, virtualRoot: '/workspace/../escape' })).toThrow('越界');
  });

  it('符号链接指向工作区外时真实路径解析被拒绝', async () => {
    const linkPath = path.join(workspaceRoot, 'outside-link');
    const created = await createDirectoryLink(outsideRoot, linkPath);
    if (!created) return;
    await fs.writeFile(path.join(outsideRoot, 'secret.txt'), 'secret\n', 'utf8');

    const result = await resolveWorkspaceVirtualPath({
      mount,
      virtualPath: '/workspace/outside-link/secret.txt',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('symlink_escape');
  });

  it('根目录约束比较对同根与外部目录给出稳定结论', () => {
    expect(isPathInsideRoot(workspaceRoot, path.join(workspaceRoot, 'src'))).toBe(true);
    expect(isPathInsideRoot(workspaceRoot, workspaceRoot)).toBe(true);
    expect(isPathInsideRoot(workspaceRoot, outsideRoot)).toBe(false);
  });
});
