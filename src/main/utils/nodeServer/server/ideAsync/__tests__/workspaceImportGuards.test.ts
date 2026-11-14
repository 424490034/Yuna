/**
 * workspaceImportGuards 单测 — 覆盖导入的安全落盘语义：
 * 白名单解析、同路径判定、复制失败保留原目标、成功后原子替换（文件/目录）。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildImportTempPath,
  copyEntryWithAtomicReplace,
  isSameResolvedPath,
  parseOverwriteNames,
} from '../workspaceImportGuards';

/** 临时根目录 */
let base = '';

beforeAll(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-import-guards-'));
});

afterAll(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

/** 读取目录条目名（断言无临时/备份残留） */
async function listNames(dirAbs: string): Promise<string[]> {
  return (await fs.readdir(dirAbs)).sort();
}

describe('parseOverwriteNames', () => {
  it('仅保留非空字符串并去重', () => {
    expect([...parseOverwriteNames(['a.ts', ' a.ts ', 1, null, '', 'b.ts'])]).toEqual(['a.ts', 'b.ts']);
  });

  it('非数组入参返回空集合', () => {
    expect(parseOverwriteNames(undefined).size).toBe(0);
    expect(parseOverwriteNames('a.ts').size).toBe(0);
  });
});

describe('isSameResolvedPath', () => {
  it('识别归一化后的同一路径', () => {
    const target = path.join(base, 'same.txt');
    expect(isSameResolvedPath(target, target)).toBe(true);
    expect(isSameResolvedPath(target, path.join(base, 'a', '..', 'same.txt'))).toBe(true);
    expect(isSameResolvedPath(target, path.join(base, 'other.txt'))).toBe(false);
  });
});

describe('buildImportTempPath', () => {
  it('文件临时产物保留扩展名，目录与备份不带扩展名', () => {
    expect(buildImportTempPath(base, 'a.ts', 'temp', 'tok')).toBe(
      path.join(base, '.yuna-import-work-tok.ts'),
    );
    expect(buildImportTempPath(base, 'dir', 'temp', 'tok')).toBe(
      path.join(base, '.yuna-import-work-tok'),
    );
    expect(buildImportTempPath(base, 'a.ts', 'backup', 'tok')).toBe(
      path.join(base, '.yuna-import-old-tok'),
    );
  });
});

describe('copyEntryWithAtomicReplace', () => {
  it('复制失败时保留原目标且不残留临时产物', async () => {
    /** 目标文件（原始内容） */
    const targetAbs = path.join(base, 'keep.txt');
    await fs.writeFile(targetAbs, 'old\n');
    await expect(
      copyEntryWithAtomicReplace({
        targetAbs,
        token: 'fail',
        copyTo: async () => {
          throw new Error('copy-boom');
        },
      }),
    ).rejects.toThrow('copy-boom');
    await expect(fs.readFile(targetAbs, 'utf-8')).resolves.toBe('old\n');
    expect(await listNames(base)).not.toContain('.yuna-import-work-fail.txt');
  });

  it('文件覆盖：原目标被替换，备份与临时产物均清理', async () => {
    /** 目标文件 */
    const targetAbs = path.join(base, 'replace.txt');
    await fs.writeFile(targetAbs, 'old\n');
    /** 替换结果 */
    const result = await copyEntryWithAtomicReplace({
      targetAbs,
      token: 'ok',
      copyTo: async (tempAbs) => {
        await fs.writeFile(tempAbs, 'new\n');
      },
    });
    expect(result.replacedExisting).toBe(true);
    await expect(fs.readFile(targetAbs, 'utf-8')).resolves.toBe('new\n');
    expect((await listNames(base)).filter((name) => name.startsWith('.yuna-import-'))).toEqual([]);
  });

  it('目标不存在：直接生成目标且不产生备份', async () => {
    /** 新目标文件 */
    const targetAbs = path.join(base, 'fresh.txt');
    /** 替换结果 */
    const result = await copyEntryWithAtomicReplace({
      targetAbs,
      token: 'fresh',
      copyTo: async (tempAbs) => {
        await fs.writeFile(tempAbs, 'body\n');
      },
    });
    expect(result.replacedExisting).toBe(false);
    await expect(fs.readFile(targetAbs, 'utf-8')).resolves.toBe('body\n');
  });

  it('目录覆盖：旧目录内文件整体替换，无残留', async () => {
    /** 目标目录 */
    const targetAbs = path.join(base, 'dir-replace');
    await fs.mkdir(targetAbs, { recursive: true });
    await fs.writeFile(path.join(targetAbs, 'stale.txt'), 'stale\n');
    /** 替换结果 */
    const result = await copyEntryWithAtomicReplace({
      targetAbs,
      token: 'dir',
      copyTo: async (tempAbs) => {
        await fs.mkdir(tempAbs, { recursive: true });
        await fs.writeFile(path.join(tempAbs, 'fresh.txt'), 'fresh\n');
      },
    });
    expect(result.replacedExisting).toBe(true);
    expect(await listNames(targetAbs)).toEqual(['fresh.txt']);
    expect((await listNames(base)).filter((name) => name.startsWith('.yuna-import-'))).toEqual([]);
  });
});
