/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  FsStoragePathError,
  resolveStoragePath,
  resolveStorageWritePath,
  validateStoragePath,
} from '../fsStorage/pathSandbox';

/** 创建临时根目录 */
const createRoot = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-fs-storage-path-'));

/** 预期拒绝的路径列表 */
const REJECTED_PATHS = [
  '../escape.txt',
  'a/../../escape.txt',
  '/etc/passwd',
  '\\server\\share\\file',
  'C:/Windows/win.ini',
  'C:\\Windows\\win.ini',
  'a\\b.txt',
  './a.txt',
  'a//b.txt',
  'a/',
  'NUL',
  'nul.txt',
  'CON',
  'com1.log',
  'lpt9',
  'trailing.',
  'trailing ',
  'bad:name',
  'bad*name',
  'bad?name',
];

describe('fs-storage 路径沙箱', () => {
  it('接受 POSIX 相对路径并返回分段', () => {
    expect(validateStoragePath('a/b/c.txt')).toEqual(['a', 'b', 'c.txt']);
    expect(validateStoragePath('cache/数据.json')).toEqual([
      'cache',
      '数据.json',
    ]);
  });

  it('拒绝穿越、绝对路径、盘符、UNC 与保留名', () => {
    for (const candidate of REJECTED_PATHS) {
      expect(() => validateStoragePath(candidate)).toThrow(FsStoragePathError);
    }
    expect(() => validateStoragePath('')).toThrow('路径不能为空');
    expect(() => validateStoragePath('a\0b')).toThrow('非法字符');
  });

  it('拒绝超长路径', () => {
    expect(() => validateStoragePath('a'.repeat(4097))).toThrow('路径过长');
  });

  it('解析已存在路径并限制在根目录内', async () => {
    const root = await createRoot();
    try {
      await fsp.writeFile(path.join(root, 'inside.txt'), 'ok', 'utf8');
      await expect(resolveStoragePath(root, 'inside.txt')).resolves.toBe(
        path.join(root, 'inside.txt'),
      );
      await expect(resolveStoragePath(root, '../outside.txt')).rejects.toThrow(
        '路径不合法',
      );
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });

  it('允许写入尚不存在的深层路径', async () => {
    const root = await createRoot();
    try {
      await expect(
        resolveStorageWritePath(root, 'a/b/new.txt'),
      ).resolves.toBe(path.join(root, 'a', 'b', 'new.txt'));
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });

  it('拒绝符号链接逃逸', async () => {
    const root = await createRoot();
    const outside = await createRoot();
    const link = path.join(root, 'link');
    try {
      await fsp.writeFile(path.join(outside, 'secret.txt'), 'secret', 'utf8');
      try {
        await fsp.symlink(outside, link, 'junction');
      } catch {
        return;
      }
      await expect(resolveStoragePath(root, 'link/secret.txt')).rejects.toThrow(
        '符号链接',
      );
      await expect(
        resolveStorageWritePath(root, 'link/new.txt'),
      ).rejects.toThrow('符号链接');
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
      await fsp.rm(outside, { recursive: true, force: true });
    }
  });
});
