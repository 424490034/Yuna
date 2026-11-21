/** @jest-environment node */

import { DisasmBinaryError } from '../errors';
import { readBinaryMetadata } from '../metadata';
import { minimalElf, minimalFatMachO, minimalMachO, minimalPe } from './helpers/binaries';
import { makeTempDir, removeTempDir, writeTempFile } from './helpers/temp';

describe('readBinaryMetadata', () => {
  const dir = makeTempDir('metadata');

  afterAll(() => {
    removeTempDir(dir);
  });

  it('ELF 返回架构、类型与入口', async () => {
    const file = writeTempFile(dir, 'a.elf', minimalElf());
    const result = await readBinaryMetadata(file);
    expect(result.text).toContain('ELF 64-bit little-endian');
    expect(result.text).toContain('x86_64');
    expect(result.text).toContain('entry 0x401000');
    expect(result.fat).toBeUndefined();
  });

  it('PE 返回架构、文件类型与镜像基址', async () => {
    const file = writeTempFile(dir, 'a.exe', minimalPe());
    const result = await readBinaryMetadata(file);
    expect(result.text).toContain('PE32 32-bit little-endian');
    expect(result.text).toContain('x86_64');
    expect(result.text).toContain('EXECUTABLE');
    expect(result.text).toContain('image base 0x400000');
  });

  it('Mach-O 返回位宽与架构', async () => {
    const file = writeTempFile(dir, 'a.macho', minimalMachO());
    const result = await readBinaryMetadata(file);
    expect(result.text).toContain('Mach-O 64-bit little-endian');
    expect(result.text).toContain('x86_64');
  });

  it('universal 二进制返回默认切片', async () => {
    const file = writeTempFile(dir, 'a.fat', minimalFatMachO());
    const result = await readBinaryMetadata(file);
    expect(result.fat?.slice.arch).toBe('x86_64');
    expect(result.text).toContain('universal Mach-O; selected x86_64');
  });

  it('经典数据库只返回元数据，不打开分析', async () => {
    const file = writeTempFile(dir, 'a.i64', 'db');
    const result = await readBinaryMetadata(file);
    expect(result.text).toContain('IDA database (.i64)');
    expect(result.text).toContain('database not opened');
  });

  it('Binary Ninja 数据库同样只返回元数据', async () => {
    const file = writeTempFile(dir, 'a.bndb', 'db');
    const result = await readBinaryMetadata(file);
    expect(result.text).toContain('Binary Ninja database (.bndb)');
  });

  it('非可执行文件被拒绝', async () => {
    const file = writeTempFile(dir, 'a.txt', 'hello');
    await expect(readBinaryMetadata(file)).rejects.toBeInstanceOf(DisasmBinaryError);
  });

  it('截断的头被拒绝', async () => {
    const file = writeTempFile(dir, 'short.bin', Buffer.from([0x7f, 0x45]));
    await expect(readBinaryMetadata(file)).rejects.toBeInstanceOf(DisasmBinaryError);
  });

  it('对 thin 文件传切片名被拒绝', async () => {
    const file = writeTempFile(dir, 'thin2.elf', minimalElf());
    await expect(readBinaryMetadata(file, 'arm64')).rejects.toBeInstanceOf(DisasmBinaryError);
  });
});
