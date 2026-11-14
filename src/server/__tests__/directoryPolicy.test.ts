/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  ensureDirectory,
  isPathInside,
  normalizeDirectory,
} from '../core/directoryPolicy';
import type { DirectoryPolicy } from '../core/types';

/** 测试根目录 */
let root = '';
/** 允许目录 */
let allowed = '';
/** 允许范围外的目录 */
let outside = '';
/** 目录策略 */
let policy: DirectoryPolicy;

describe('directory policy', () => {
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-dir-policy-'));
    allowed = path.join(root, 'downloads');
    outside = path.join(root, 'outside');
    await fs.mkdir(allowed, { recursive: true });
    policy = { defaultDir: allowed, allowedDirs: [allowed] };
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('默认使用允许目录并放行子目录', () => {
    expect(normalizeDirectory(policy)).toBe(path.resolve(allowed));
    const nested = path.join(allowed, 'sub', 'dir');
    expect(normalizeDirectory(policy, nested)).toBe(path.resolve(nested));
  });

  it('拒绝越界路径与相对路径', () => {
    expect(() =>
      normalizeDirectory(policy, path.join(allowed, '..', 'outside')),
    ).toThrow('下载目录不在允许范围内');
    expect(() => normalizeDirectory(policy, 'relative/dir')).toThrow(
      '下载目录必须为绝对路径',
    );
    expect(isPathInside(allowed, outside)).toBe(false);
  });

  it('创建目录并返回真实路径', async () => {
    const target = path.join(allowed, 'nested', 'task');
    const real = await ensureDirectory(policy, target);
    expect(real).toBe(await fs.realpath(target));
    const stat = await fs.stat(target);
    expect(stat.isDirectory()).toBe(true);
  });

  it('拒绝通过符号链接逃逸白名单', async () => {
    const link = path.join(allowed, 'escape');
    try {
      await fs.mkdir(outside, { recursive: true });
      await fs.symlink(
        outside,
        link,
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    } catch {
      return;
    }
    await expect(ensureDirectory(policy, link)).rejects.toThrow(
      '下载目录真实路径不在允许范围内',
    );
  });
});
