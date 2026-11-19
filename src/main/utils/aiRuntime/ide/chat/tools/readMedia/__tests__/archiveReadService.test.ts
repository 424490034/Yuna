/**
 * archiveReadService 测试 — zip/tar 清单与单成员读取。
 * 使用临时目录构造真实归档文件。
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import JSZip from 'jszip';
import { create as tarCreate } from 'tar';

import { archiveIndexCache } from '../archiveIndexCache';
import { listArchiveMembers, readArchiveMember } from '../archiveReadService';
import { buildAsarFixture, buildIsoFixture } from './helpers/archiveFixtures';

/** 临时工作目录 */
let workDir = '';

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'yuna-archive-'));
  archiveIndexCache.clear();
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

/** 构造 asar 归档 */
async function createAsar(): Promise<string> {
  const filePath = join(workDir, 'bundle.asar');
  await writeFile(
    filePath,
    buildAsarFixture([
      { name: 'hello.txt', content: Buffer.from('asar hello') },
      { name: 'nested/data.json', content: Buffer.from('{"ok":true}') },
      { name: 'bin.dat', content: Buffer.from([0, 1, 2, 3]) },
    ]),
  );
  return filePath;
}

/** 构造 ISO 归档 */
async function createIso(): Promise<string> {
  const filePath = join(workDir, 'bundle.iso');
  await writeFile(
    filePath,
    buildIsoFixture([
      { name: 'hello.txt', content: Buffer.from('iso hello') },
      { name: 'bin.dat', content: Buffer.from([0, 1, 2, 3]) },
    ]),
  );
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

describe('asar 归档读取', () => {
  it('列出成员并按 basename 读取', async () => {
    const filePath = await createAsar();
    const list = await listArchiveMembers({ filePath, format: 'asar' });
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.value.members.map((member) => member.name)).toEqual(
      expect.arrayContaining(['hello.txt', 'nested/data.json', 'bin.dat']),
    );
    const read = await readArchiveMember({
      filePath,
      format: 'asar',
      memberName: 'data.json',
    });
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.value.buffer.toString('utf8')).toBe('{"ok":true}');
    }
  });

  it('损坏 asar 返回解析错误', async () => {
    const filePath = join(workDir, 'broken.asar');
    await writeFile(filePath, Buffer.from('not an asar'));
    const result = await listArchiveMembers({ filePath, format: 'asar' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('parse_failed');
    }
  });
});

describe('iso 归档读取', () => {
  it('列出成员并读取文件内容', async () => {
    const filePath = await createIso();
    const list = await listArchiveMembers({ filePath, format: 'iso' });
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.value.members.map((member) => member.name)).toEqual(
      expect.arrayContaining(['hello.txt', 'bin.dat']),
    );
    const read = await readArchiveMember({
      filePath,
      format: 'iso',
      memberName: 'hello.txt',
    });
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.value.buffer.toString('utf8')).toBe('iso hello');
    }
  });

  it('损坏 iso 返回解析错误', async () => {
    const filePath = join(workDir, 'broken.iso');
    await writeFile(filePath, Buffer.from('not an iso image'));
    const result = await listArchiveMembers({ filePath, format: 'iso' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('parse_failed');
    }
  });
});

describe('归档索引缓存', () => {
  it('重复读取命中缓存，文件改写后失效', async () => {
    const filePath = await createZip();
    const first = await listArchiveMembers({ filePath, format: 'zip' });
    const second = await listArchiveMembers({ filePath, format: 'zip' });
    expect(first.ok && second.ok).toBe(true);
    const stats = archiveIndexCache.stats();
    expect(stats.hits).toBeGreaterThan(0);

    const zip = new JSZip();
    zip.file('fresh.txt', 'fresh content');
    await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
    const third = await listArchiveMembers({ filePath, format: 'zip' });
    expect(third.ok).toBe(true);
    if (third.ok) {
      expect(third.value.members.map((member) => member.name)).toEqual(['fresh.txt']);
    }
  });

  it('超过条目上限时淘汰最久未使用项', async () => {
    const paths: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const zip = new JSZip();
      zip.file(`f${index}.txt`, `payload ${index}`);
      const filePath = join(workDir, `cache-${index}.zip`);
      await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
      paths.push(filePath);
    }
    await listArchiveMembers({ filePath: paths[0], format: 'zip' });
    await listArchiveMembers({ filePath: paths[1], format: 'zip' });
    await listArchiveMembers({ filePath: paths[2], format: 'zip' });
    expect(archiveIndexCache.stats().size).toBeLessThanOrEqual(archiveIndexCache.capacity());
  });
});
