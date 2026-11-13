/**
 * archiveReadService 测试 — zip/tar 清单与单成员读取。
 * 使用临时目录构造真实归档文件。
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import JSZip from 'jszip';
import { create as tarCreate } from 'tar';

import { listArchiveMembers, readArchiveMember } from '../archiveReadService';

/** 临时工作目录 */
let workDir = '';

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'yuna-archive-'));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/** 构造 zip 归档 */
async function createZip(): Promise<string> {
  const zip = new JSZip();
  zip.file('hello.txt', 'hello world\nsecond line');
  zip.file('dir/nested.txt', 'nested content');
  zip.file('bin.dat', Buffer.from([0, 1, 2, 3, 4]));
  zip.file('../evil.txt', 'evil');
  const filePath = join(workDir, 'bundle.zip');
  await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
  return filePath;
}

/** 构造 tar 归档 */
async function createTar(): Promise<string> {
  const source = join(workDir, 'src');
  await mkdir(join(source, 'dir'), { recursive: true });
  await writeFile(join(source, 'hello.txt'), 'tar hello');
  await writeFile(join(source, 'dir', 'nested.txt'), 'tar nested');
  const filePath = join(workDir, 'bundle.tar');
  await tarCreate({ file: filePath, cwd: source }, ['hello.txt', 'dir']);
  return filePath;
}

describe('zip 归档读取', () => {
  it('列出成员', async () => {
    const filePath = await createZip();
    const result = await listArchiveMembers({ filePath, format: 'zip' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const names = result.value.members.map((member) => member.name);
      expect(names).toContain('hello.txt');
      expect(names).toContain('dir/nested.txt');
      expect(result.value.truncated).toBe(false);
    }
  });

  it('按完整路径与唯一 basename 读取成员', async () => {
    const filePath = await createZip();
    const exact = await readArchiveMember({
      filePath,
      format: 'zip',
      memberName: 'dir/nested.txt',
    });
    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(exact.value.buffer.toString('utf8')).toBe('nested content');
    }
    const byBase = await readArchiveMember({
      filePath,
      format: 'zip',
      memberName: 'nested.txt',
    });
    expect(byBase.ok).toBe(true);
  });

  it('拒绝穿越成员名', async () => {
    const filePath = await createZip();
    const result = await readArchiveMember({
      filePath,
      format: 'zip',
      memberName: '../evil.txt',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('unsafe_member');
    }
  });

  it('成员超过上限时明确报错', async () => {
    const filePath = await createZip();
    const result = await readArchiveMember({
      filePath,
      format: 'zip',
      memberName: 'hello.txt',
      maxBytes: 3,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('member_too_large');
    }
  });
});

describe('tar 归档读取', () => {
  it('列出成员并读取单成员', async () => {
    const filePath = await createTar();
    const list = await listArchiveMembers({ filePath, format: 'tar' });
    expect(list.ok).toBe(true);
    if (list.ok) {
      expect(list.value.members.map((member) => member.name)).toContain('hello.txt');
    }
    const read = await readArchiveMember({
      filePath,
      format: 'tar',
      memberName: 'dir/nested.txt',
    });
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.value.buffer.toString('utf8')).toBe('tar nested');
    }
  });

  it('缺失成员返回可读错误', async () => {
    const filePath = await createTar();
    const result = await readArchiveMember({
      filePath,
      format: 'tar',
      memberName: 'missing.txt',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('member_not_found');
    }
  });
});
