/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import {
  deleteTaskFiles,
  type FileDeletionOps,
} from '../core/fileDeletion';

/** 固定时间，保证回收站目录可预测 */
const FIXED_NOW = new Date('2026-01-02T03:04:05');

/**
 * 构造带错误码的异常
 * @param code 错误码
 * @returns 异常对象
 */
const createFsError = (code: string): NodeJS.ErrnoException => {
  const error = new Error(code) as NodeJS.ErrnoException;
  error.code = code;
  return error;
};

describe('任务文件删除策略', () => {
  let base = '';
  let root = '';
  let trashDir = '';

  beforeEach(async () => {
    base = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-deletion-')),
    );
    root = path.join(base, 'downloads');
    trashDir = path.join(base, 'trash');
    await fs.mkdir(root);
  });

  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
  });

  it('回收站模式将文件移动到带时间戳和任务标识的子目录', async () => {
    const nested = path.join(root, 'sub');
    await fs.mkdir(nested);
    const first = path.join(nested, 'a.txt');
    const second = path.join(root, 'b.txt');
    await fs.writeFile(first, 'a');
    await fs.writeFile(second, 'b');

    const result = await deleteTaskFiles({
      root,
      filePaths: [first, second],
      policy: { mode: 'trash', trashDir },
      gid: 'gid-0001',
      now: FIXED_NOW,
    });

    expect(result).toMatchObject({
      removed: 2,
      trashed: 2,
      failed: 0,
      error: '',
    });
    expect(path.basename(result.trashTargetDir)).toBe(
      '20260102-030405-gid-0001',
    );
    expect(
      existsSync(path.join(result.trashTargetDir, 'sub', 'a.txt')),
    ).toBe(true);
    expect(existsSync(path.join(result.trashTargetDir, 'b.txt'))).toBe(true);
    expect(existsSync(first)).toBe(false);
    expect(existsSync(second)).toBe(false);
  });

  it('同一时间戳重复删除时创建新的任务子目录避免目标冲突', async () => {
    const firstFile = path.join(root, 'a.txt');
    await fs.writeFile(firstFile, 'a');
    const first = await deleteTaskFiles({
      root,
      filePaths: [firstFile],
      policy: { mode: 'trash', trashDir },
      gid: 'gid-0002',
      now: FIXED_NOW,
    });

    await fs.writeFile(firstFile, 'second');
    const second = await deleteTaskFiles({
      root,
      filePaths: [firstFile],
      policy: { mode: 'trash', trashDir },
      gid: 'gid-0002',
      now: FIXED_NOW,
    });

    expect(first.trashTargetDir).not.toBe(second.trashTargetDir);
    expect(path.basename(second.trashTargetDir)).toBe(
      '20260102-030405-gid-0002-2',
    );
    expect(existsSync(path.join(first.trashTargetDir, 'a.txt'))).toBe(true);
    expect(existsSync(path.join(second.trashTargetDir, 'a.txt'))).toBe(true);
  });

  it('重命名跨设备失败时降级为复制后删除源文件', async () => {
    const source = path.join(root, 'a.txt');
    await fs.writeFile(source, 'a');
    const ops: Partial<FileDeletionOps> = {
      rename: async () => {
        throw createFsError('EXDEV');
      },
    };

    const result = await deleteTaskFiles({
      root,
      filePaths: [source],
      policy: { mode: 'trash', trashDir },
      gid: 'gid-0003',
      now: FIXED_NOW,
      ops,
    });

    expect(result).toMatchObject({ removed: 1, trashed: 1, failed: 0 });
    expect(existsSync(source)).toBe(false);
    expect(existsSync(path.join(result.trashTargetDir, 'a.txt'))).toBe(true);
  });

  it('非跨设备重命名失败时明确报错并保留源文件', async () => {
    const source = path.join(root, 'a.txt');
    await fs.writeFile(source, 'a');
    const ops: Partial<FileDeletionOps> = {
      rename: async () => {
        throw createFsError('EACCES');
      },
    };

    const result = await deleteTaskFiles({
      root,
      filePaths: [source],
      policy: { mode: 'trash', trashDir },
      gid: 'gid-0004',
      now: FIXED_NOW,
      ops,
    });

    expect(result).toMatchObject({ removed: 0, trashed: 0, failed: 1 });
    expect(result.error).toContain('EACCES');
    expect(result.trashTargetDir).toBe('');
    expect(existsSync(source)).toBe(true);
  });

  it('跨设备复制失败时回滚目标并保留源文件', async () => {
    const source = path.join(root, 'a.txt');
    await fs.writeFile(source, 'a');
    const ops: Partial<FileDeletionOps> = {
      rename: async () => {
        throw createFsError('EXDEV');
      },
      copyFile: async () => {
        throw createFsError('ENOSPC');
      },
    };

    const result = await deleteTaskFiles({
      root,
      filePaths: [source],
      policy: { mode: 'trash', trashDir },
      gid: 'gid-0005',
      now: FIXED_NOW,
      ops,
    });

    expect(result).toMatchObject({ removed: 0, trashed: 0, failed: 1 });
    expect(result.error).toContain('ENOSPC');
    expect(existsSync(source)).toBe(true);
    expect(existsSync(trashDir)).toBe(true);
    expect(await fs.readdir(trashDir)).toEqual([]);
  });

  it('回收站模式跳过目录与任务目录外文件', async () => {
    const inside = path.join(root, 'a.txt');
    const folder = path.join(root, 'folder');
    const outside = path.join(base, 'outside.txt');
    await fs.mkdir(folder);
    await fs.writeFile(inside, 'a');
    await fs.writeFile(outside, 'outside');

    const result = await deleteTaskFiles({
      root,
      filePaths: [inside, folder, outside, '../outside.txt'],
      policy: { mode: 'trash', trashDir },
      gid: 'gid-0006',
      now: FIXED_NOW,
    });

    expect(result).toMatchObject({ removed: 1, trashed: 1, failed: 0 });
    expect(existsSync(inside)).toBe(false);
    expect(existsSync(outside)).toBe(true);
    expect(existsSync(folder)).toBe(true);
  });

  it('永久删除模式保持原有删除语义', async () => {
    const source = path.join(root, 'a.txt');
    await fs.writeFile(source, 'a');

    const result = await deleteTaskFiles({
      root,
      filePaths: [source],
      policy: { mode: 'permanent', trashDir: '' },
      gid: 'gid-0007',
    });

    expect(result).toMatchObject({
      removed: 1,
      trashed: 0,
      failed: 0,
      trashTargetDir: '',
    });
    expect(existsSync(source)).toBe(false);
    expect(existsSync(trashDir)).toBe(false);
  });

  it('回收站目录不可用时保留源文件并明确失败', async () => {
    const source = path.join(root, 'a.txt');
    const invalidTrash = path.join(base, 'trash-file');
    await fs.writeFile(source, 'a');
    await fs.writeFile(invalidTrash, 'not a directory');

    const result = await deleteTaskFiles({
      root,
      filePaths: [source],
      policy: { mode: 'trash', trashDir: invalidTrash },
      gid: 'gid-0008',
      now: FIXED_NOW,
    });

    expect(result.failed).toBe(1);
    expect(result.error).toContain('回收站');
    expect(existsSync(source)).toBe(true);
  });
});
