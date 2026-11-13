/**
 * @jest-environment node
 */
/**
 * atomicFile 单测 — 原子写入与 Windows 覆盖失败回退。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { replacePathAtomicallySync, writeFileAtomicallySync } from '../atomicFile';

/** rename 的简化签名（测试注入用） */
type RenameFn = (oldPath: string, newPath: string) => void;

describe('atomicFile 原子替换', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-atomic-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('已有目标时直接覆盖且内容完整', () => {
    const target = path.join(tmpDir, 'meta.json');
    const temp = path.join(tmpDir, 'meta.tmp');
    fs.writeFileSync(target, 'old', 'utf8');
    fs.writeFileSync(temp, 'new', 'utf8');

    replacePathAtomicallySync(temp, target);

    expect(fs.readFileSync(target, 'utf8')).toBe('new');
    expect(fs.existsSync(temp)).toBe(false);
  });

  it('Windows 覆盖被拒时备份旧目标并完成替换', () => {
    const target = path.join(tmpDir, 'meta.json');
    const temp = path.join(tmpDir, 'meta.tmp');
    fs.writeFileSync(target, 'old', 'utf8');
    fs.writeFileSync(temp, 'new', 'utf8');
    const originalRename = fs.renameSync as RenameFn;
    let directAttempts = 0;
    const spy = jest.spyOn(fs, 'renameSync').mockImplementation(((
      oldPath: string,
      newPath: string,
    ) => {
      if (newPath === target && directAttempts === 0) {
        directAttempts += 1;
        const error = new Error('denied') as NodeJS.ErrnoException;
        error.code = 'EPERM';
        throw error;
      }
      originalRename(oldPath, newPath);
    }) as typeof fs.renameSync);

    replacePathAtomicallySync(temp, target, {
      platform: 'win32',
      retryBudgetMs: 0,
      sleep: () => undefined,
    });

    spy.mockRestore();
    expect(fs.readFileSync(target, 'utf8')).toBe('new');
    expect(fs.existsSync(temp)).toBe(false);
  });

  it('写入失败时保留旧目标并清理临时文件', () => {
    const target = path.join(tmpDir, 'meta.json');
    fs.writeFileSync(target, 'old', 'utf8');
    const spy = jest.spyOn(fs, 'renameSync').mockImplementation((() => {
      const error = new Error('io error') as NodeJS.ErrnoException;
      error.code = 'EIO';
      throw error;
    }) as typeof fs.renameSync);

    expect(() => writeFileAtomicallySync(target, 'new')).toThrow('io error');

    spy.mockRestore();
    expect(fs.readFileSync(target, 'utf8')).toBe('old');
    expect(fs.readdirSync(tmpDir).filter((name) => name.endsWith('.tmp'))).toHaveLength(0);
  });
});
