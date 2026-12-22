/**
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { copyPathReplacingWithAsyncValidationRetained } from '../marketplaceReplace';

/** 造源目录/目标目录（各含 version.txt） */
function makeDirs(): { root: string; source: string; target: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-replace-tx-'));
  const source = path.join(root, 'source');
  const target = path.join(root, 'target');
  fs.mkdirSync(source, { recursive: true });
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(source, 'version.txt'), 'v2', 'utf8');
  fs.writeFileSync(path.join(target, 'version.txt'), 'v1', 'utf8');
  return { root, source, target };
}

/** 读取目录内版本标记 */
function versionOf(dir: string): string {
  return fs.readFileSync(path.join(dir, 'version.txt'), 'utf8');
}

/** 列出目标目录旁的 staging/previous 残留 */
function residues(root: string): string[] {
  return fs
    .readdirSync(root)
    .filter((name) => /\.(?:staging|previous)$/.test(name));
}

describe('copyPathReplacingWithAsyncValidationRetained', () => {
  let root: string;

  afterEach(() => {
    if (root) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('新目录落位后保留旧备份，回滚时恢复旧目录并清理残留', async () => {
    const dirs = makeDirs();
    root = dirs.root;
    let validatedContent = '';
    const tx = await copyPathReplacingWithAsyncValidationRetained(
      dirs.source,
      dirs.target,
      async (stagingPath) => {
        validatedContent = versionOf(stagingPath);
      },
    );
    expect(validatedContent).toBe('v2');
    expect(tx.hadPrevious).toBe(true);
    expect(versionOf(dirs.target)).toBe('v2');
    expect(residues(root)).toHaveLength(1);

    tx.rollback();
    expect(versionOf(dirs.target)).toBe('v1');
    expect(residues(root)).toEqual([]);
  });

  it('提交后删除旧备份并保留新目录', async () => {
    const dirs = makeDirs();
    root = dirs.root;
    const tx = await copyPathReplacingWithAsyncValidationRetained(
      dirs.source,
      dirs.target,
      async () => undefined,
    );
    expect(residues(root)).toHaveLength(1);
    tx.commit();
    expect(versionOf(dirs.target)).toBe('v2');
    expect(residues(root)).toEqual([]);
  });

  it('提交前校验失败时保留旧目录且不留下副本', async () => {
    const dirs = makeDirs();
    root = dirs.root;
    await expect(
      copyPathReplacingWithAsyncValidationRetained(dirs.source, dirs.target, async () => {
        throw new Error('integrity-failed');
      }),
    ).rejects.toThrow('integrity-failed');
    expect(versionOf(dirs.target)).toBe('v1');
    expect(residues(root)).toEqual([]);
  });
});
