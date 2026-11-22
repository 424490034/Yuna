/**
 * OVNFS 工作区有界遍历核心测试
 *
 * 覆盖真实临时目录、忽略列表、隐藏文件、符号链接与各类上限。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { walkOvnfsWorkspace } from '../ovnfsWorkspaceWalkCore';

/** 写入文件并自动创建父目录 */
async function writeFile(root: string, relativePath: string, content: string): Promise<void> {
  const target = path.join(root, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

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

describe('walkOvnfsWorkspace', () => {
  let root: string;
  let outsideRoot: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ovnfs-walk-'));
    outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ovnfs-walk-out-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  });

  it('默认跳过隐藏文件并保持稳定顺序', async () => {
    await writeFile(root, 'a.txt', 'aaa');
    await writeFile(root, 'b/x.txt', 'xxxxx');
    await writeFile(root, 'c.txt', 'cc');
    await writeFile(root, '.hidden.txt', 'secret');
    const first = await walkOvnfsWorkspace({ root });
    const second = await walkOvnfsWorkspace({ root });
    expect(first.entries.map((entry) => entry.relativePath)).toEqual(['a.txt', 'b', 'c.txt', 'b/x.txt']);
    expect(first.skipped.hidden).toBe(1);
    expect(second.entries).toEqual(first.entries);
  });

  it('忽略列表按名称与相对路径生效', async () => {
    await writeFile(root, 'keep.ts', 'keep');
    await writeFile(root, 'node_modules/dep.js', 'dep');
    await writeFile(root, 'src/cache/tmp.txt', 'tmp');
    await writeFile(root, 'src/keep.ts', 'keep');
    const result = await walkOvnfsWorkspace({ root, ignore: ['node_modules', 'src/cache'] });
    const paths = result.entries.map((entry) => entry.relativePath);
    expect(paths).toContain('src/keep.ts');
    expect(paths).not.toContain('node_modules');
    expect(paths).not.toContain('node_modules/dep.js');
    expect(paths).not.toContain('src/cache/tmp.txt');
    expect(result.skipped.ignored).toBe(2);
  });

  it('超过最大条目数时截断并停止', async () => {
    await writeFile(root, 'a.txt', 'a');
    await writeFile(root, 'b.txt', 'b');
    await writeFile(root, 'c.txt', 'c');
    const result = await walkOvnfsWorkspace({ root, maxEntries: 2 });
    expect(result.entries).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(result.truncatedBy).toBe('entries');
  });

  it('超过最大字节数时截断并停止', async () => {
    await writeFile(root, 'a.txt', 'aaa');
    await writeFile(root, 'b.txt', 'bbb');
    const result = await walkOvnfsWorkspace({ root, maxBytes: 4 });
    expect(result.entries.map((entry) => entry.relativePath)).toEqual(['a.txt']);
    expect(result.totalBytes).toBe(3);
    expect(result.truncatedBy).toBe('bytes');
  });

  it('超过最大深度时截断且不进入更深目录', async () => {
    await writeFile(root, 'a.txt', 'a');
    await writeFile(root, 'b/x.txt', 'x');
    const result = await walkOvnfsWorkspace({ root, maxDepth: 1 });
    expect(result.entries.map((entry) => entry.relativePath)).toEqual(['a.txt', 'b']);
    expect(result.truncatedBy).toBe('depth');
  });

  it('默认不跟随符号链接并记录跳过数量', async () => {
    await writeFile(outsideRoot, 'secret.txt', 'secret');
    const created = await createDirectoryLink(outsideRoot, path.join(root, 'link'));
    if (!created) return;
    const result = await walkOvnfsWorkspace({ root });
    expect(result.entries.map((entry) => entry.relativePath)).toEqual(['link']);
    expect(result.entries[0].kind).toBe('symlink');
    expect(result.entries.some((entry) => entry.relativePath.startsWith('link/'))).toBe(false);
    expect(result.skipped.symlinks).toBe(1);
  });

  it('跟随符号链接时不进入工作区外目录', async () => {
    await writeFile(outsideRoot, 'secret.txt', 'secret');
    const created = await createDirectoryLink(outsideRoot, path.join(root, 'link'));
    if (!created) return;
    const result = await walkOvnfsWorkspace({ root, followSymlinks: true });
    expect(result.entries.some((entry) => entry.relativePath.startsWith('link/'))).toBe(false);
    expect(result.skipped.escapes).toBe(1);
  });
});
