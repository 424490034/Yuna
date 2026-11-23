/** @jest-environment node */

import path from 'node:path';

import { DISASM_BACKENDS } from '../backend';
import {
  isExecutableFile,
  isExecutableHeader,
  locateDatabase,
  parseFatSlices,
  sanitizeDatabaseName,
  selectSlice,
  splitSliceRef,
} from '../store';
import { minimalElf, minimalFatMachO, minimalMachO, minimalPe } from './helpers/binaries';
import { makeTempDir, removeTempDir, writeTempFile } from './helpers/temp';

describe('二进制判定与切片', () => {
  it('识别 ELF、PE、Mach-O 头', () => {
    expect(isExecutableHeader(minimalElf())).toBe(true);
    expect(isExecutableHeader(minimalPe())).toBe(true);
    expect(isExecutableHeader(minimalMachO())).toBe(true);
    expect(isExecutableHeader(Buffer.from('not a binary'))).toBe(false);
  });

  it('拆分 universal 切片引用', () => {
    expect(splitSliceRef('/tmp/a')).toEqual({ path: '/tmp/a' });
    expect(splitSliceRef('/tmp/a:@x86_64')).toEqual({ path: '/tmp/a', arch: 'x86_64' });
    expect(() => splitSliceRef('/tmp/a:@')).toThrow();
  });

  it('解析 fat 切片并选择指定架构', () => {
    const slices = parseFatSlices(minimalFatMachO());
    expect(slices).toHaveLength(2);
    expect(slices?.[0].arch).toBe('x86_64');
    expect(slices?.[1].arch).toBe('arm64');
    expect(selectSlice(slices ?? [], 'arm64').arch).toBe('arm64');
    expect(() => selectSlice(slices ?? [], 'ppc')).toThrow();
  });

  it('清理数据库名', () => {
    expect(sanitizeDatabaseName('a b/c:d')).toBe('a_b_c_d');
    expect(sanitizeDatabaseName('x'.repeat(100)).length).toBe(64);
  });
});

describe('数据库定位', () => {
  const dirs: string[] = [];

  afterAll(() => {
    for (const dir of dirs) {
      removeTempDir(dir);
    }
  });

  function temp(prefix: string): string {
    const dir = makeTempDir(prefix);
    dirs.push(dir);
    return dir;
  }

  it('可执行文件进入内容寻址托管存储', async () => {
    const root = temp('store');
    const binary = writeTempFile(root, 'sample.bin', minimalElf());
    expect(await isExecutableFile(binary)).toBe(true);
    const loc = await locateDatabase(DISASM_BACKENDS.ida, binary, {}, path.join(root, 'data'));
    expect(loc.kind).toBe('store');
    expect(loc.id.endsWith('-sample.bin')).toBe(true);
    expect(loc.dir.startsWith(path.join(root, 'data', 'idbs'))).toBe(true);
    expect(loc.openPath).toBe(loc.stagedPath);
    expect(loc.isNew).toBe(true);
  });

  it('原有 .i64 数据库原地打开', async () => {
    const root = temp('inplace');
    const db = writeTempFile(root, 'sample.i64', 'db');
    const loc = await locateDatabase(DISASM_BACKENDS.ida, db, {}, path.join(root, 'data'));
    expect(loc.kind).toBe('inplace');
    expect(loc.openPath).toBe(db);
    expect(loc.isNew).toBe(false);
    expect(loc.id.startsWith('sample.i64-')).toBe(true);
  });

  it('universal 二进制按切片生成独立 id', async () => {
    const root = temp('fat');
    const binary = writeTempFile(root, 'fat.bin', minimalFatMachO());
    const x64 = await locateDatabase(DISASM_BACKENDS.ida, binary, { arch: 'x86_64' }, path.join(root, 'data'));
    const arm = await locateDatabase(DISASM_BACKENDS.ida, binary, { arch: 'arm64' }, path.join(root, 'data'));
    expect(x64.fat?.slice.arch).toBe('x86_64');
    expect(arm.fat?.slice.arch).toBe('arm64');
    expect(x64.id).not.toBe(arm.id);
    expect(x64.id.endsWith('.x86_64')).toBe(true);
  });

  it('thin 文件或数据库传 arch 时报错', async () => {
    const root = temp('thinfail');
    const binary = writeTempFile(root, 'thin.bin', minimalElf());
    await expect(
      locateDatabase(DISASM_BACKENDS.ida, binary, { arch: 'x86_64' }, path.join(root, 'data')),
    ).rejects.toThrow();
  });
});
