/**
 * @jest-environment node
 */
/**
 * atomicFile 单测 — 原子写入与 Windows 覆盖失败回退。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
import { replacePathAtomically, replacePathAtomicallySync, writeFileAtomically, writeFileAtomicallySync } from '../atomicFile';

// info 隔离 DSH 原子写实现，验证外层参数契约
jest.mock('@deepseek-ai/dsh-atomic-write', () => ({ writeFileAtomic: jest.fn() }));

const dshWriteFileAtomic = writeFileAtomic as jest.MockedFunction<typeof writeFileAtomic>;

/** rename 的简化签名（测试注入用） */
type RenameFn = (oldPath: string, newPath: string) => void;

describe('atomicFile 原子替换', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-atomic-'));
    dshWriteFileAtomic.mockReset();
    dshWriteFileAtomic.mockResolvedValue(undefined);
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
      syncRetryBudgetMs: 0,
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

  it('异步写入委托 DSH 原子写并使用默认权限', async () => {
    const target = path.join(tmpDir, 'meta.json');
    await writeFileAtomically(target, 'new');
    expect(dshWriteFileAtomic).toHaveBeenCalledWith(target, 'new', { mode: 0o666 });
  });

  it('显式文件权限会透传给 DSH 原子写', async () => {
    const target = path.join(tmpDir, 'credentials.json');
    await writeFileAtomically(target, 'secret', { mode: 0o600, dirMode: 0o700 });
    expect(dshWriteFileAtomic).toHaveBeenCalledWith(target, 'secret', {
      mode: 0o600,
      dirMode: 0o700,
    });
  });

  it('回滚使用独立预算，首轮预算耗尽后仍能恢复旧目标', async () => {
    const target = path.join(tmpDir, 'meta.json');
    const temp = path.join(tmpDir, 'meta.tmp');
    fs.writeFileSync(target, 'old', 'utf8');
    fs.writeFileSync(temp, 'new', 'utf8');
    const originalRename = fs.promises.rename.bind(fs.promises);
    let clock = 0;
    let rollbackAttempts = 0;
    const spy = jest.spyOn(fs.promises, 'rename').mockImplementation((async (oldPath, newPath) => {
      // info 直接发布与备份后的二次发布都持续被拒，耗尽各自预算
      if (newPath === target && String(oldPath).endsWith('.tmp')) {
        const error = new Error('denied') as NodeJS.ErrnoException;
        error.code = 'EPERM';
        throw error;
      }
      // info 回滚首次被拒，用于验证其拥有独立预算
      if (newPath === target && String(oldPath).endsWith('.bak')) {
        rollbackAttempts += 1;
        if (rollbackAttempts === 1) {
          const error = new Error('denied') as NodeJS.ErrnoException;
          error.code = 'EPERM';
          throw error;
        }
      }
      await originalRename(oldPath, newPath);
    }) as typeof fs.promises.rename);

    await expect(
      replacePathAtomically(temp, target, {
        platform: 'win32',
        retryBudgetMs: 20,
        now: () => clock,
        sleepAsync: async (ms) => {
          clock += ms;
        },
      }),
    ).rejects.toThrow('denied');

    spy.mockRestore();
    expect(rollbackAttempts).toBe(2);
    expect(fs.readFileSync(target, 'utf8')).toBe('old');
  });

  it('同步封装只做短重试，不耗尽长预算', () => {
    const target = path.join(tmpDir, 'meta.json');
    const temp = path.join(tmpDir, 'meta.tmp');
    fs.writeFileSync(target, 'old', 'utf8');
    fs.writeFileSync(temp, 'new', 'utf8');
    const spy = jest.spyOn(fs, 'renameSync').mockImplementation((() => {
      const error = new Error('denied') as NodeJS.ErrnoException;
      error.code = 'EPERM';
      throw error;
    }) as typeof fs.renameSync);
    let clock = 0;

    expect(() =>
      replacePathAtomicallySync(temp, target, {
        platform: 'win32',
        retryBudgetMs: 2_000,
        syncRetryBudgetMs: 20,
        now: () => clock,
        sleep: (ms) => {
          clock += ms;
        },
      }),
    ).toThrow('denied');

    spy.mockRestore();
    expect(clock).toBeLessThanOrEqual(40);
  });
});
