/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createFsStorage,
  FsStorageError,
  type PluginFsStorage,
} from '../fsStorage/fsStorage';

/** 创建临时根目录 */
const createRoot = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-fs-storage-'));

/** 创建存储实例 */
const createStorage = (
  root: string,
  limits: { quotaBytes?: number; maxFileBytes?: number } = {},
): PluginFsStorage => createFsStorage({ root, ...limits });

describe('插件文件存储', () => {
  let root = '';
  let storage: PluginFsStorage;

  beforeEach(async () => {
    root = await createRoot();
    storage = createStorage(root);
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('读写文本并返回 stat 信息', async () => {
    await storage.write('hello.txt', 'world');
    await expect(storage.read('hello.txt')).resolves.toBe('world');
    await expect(storage.exists('hello.txt')).resolves.toBe(true);
    const stat = await storage.stat('hello.txt');
    expect(stat.isFile).toBe(true);
    expect(stat.isDirectory).toBe(false);
    expect(stat.size).toBe(5);
    expect(typeof stat.mtimeMs).toBe('number');
  });

  it('支持 base64 二进制往返', async () => {
    const base64 = Buffer.from([0, 1, 2, 255]).toString('base64');
    await storage.write('blob.bin', base64, { encoding: 'base64' });
    await expect(
      storage.read('blob.bin', { encoding: 'base64' }),
    ).resolves.toBe(base64);
  });

  it('拒绝覆盖已有文件', async () => {
    await storage.write('once.txt', 'first');
    await expect(
      storage.write('once.txt', 'second', { overwrite: false }),
    ).rejects.toMatchObject({ code: 'fs.storage.overwrite_required' });
  });

  it('删除仅限文件，不提供递归删除', async () => {
    await storage.write('gone.txt', 'x');
    await expect(storage.delete('gone.txt')).resolves.toBe(true);
    await expect(storage.delete('gone.txt')).resolves.toBe(false);
    await storage.mkdir('dir/nested');
    await expect(storage.delete('dir')).rejects.toMatchObject({
      code: 'fs.storage.not_a_file',
    });
    await expect(storage.exists('dir/nested')).resolves.toBe(true);
  });

  it('重命名与创建目录', async () => {
    await storage.write('src.txt', 'content');
    await storage.rename('src.txt', 'deep/dst.txt');
    await expect(storage.exists('src.txt')).resolves.toBe(false);
    await expect(storage.read('deep/dst.txt')).resolves.toBe('content');
    await storage.mkdir('empty');
    await expect(storage.exists('empty')).resolves.toBe(true);
  });

  it('列出目录条目并统计用量', async () => {
    await storage.mkdir('data');
    await storage.write('data/a.txt', 'aaaa');
    await storage.write('data/b.txt', 'bb');
    const entries = await storage.list('data');
    expect(entries.map((entry) => entry.path).sort()).toEqual([
      'data/a.txt',
      'data/b.txt',
    ]);
    const usage = await storage.usage();
    expect(usage.files).toBe(2);
    expect(usage.bytes).toBe(6);
    expect(usage.quotaBytes).toBeGreaterThan(0);
  });

  it('原子写不残留临时文件', async () => {
    await storage.write('atomic.txt', 'data');
    const entries = await fsp.readdir(root);
    expect(entries).toEqual(['atomic.txt']);
  });

  it('限制单次文件大小与配额', async () => {
    const limited = createStorage(root, {
      quotaBytes: 9,
      maxFileBytes: 8,
    });
    await expect(limited.write('big.txt', 'x'.repeat(9))).rejects.toMatchObject({
      code: 'fs.storage.file_too_large',
    });
    await limited.write('a.txt', 'x'.repeat(8));
    await expect(limited.write('b.txt', 'yy')).rejects.toMatchObject({
      code: 'fs.storage.quota_exceeded',
    });
  });

  it('覆盖写入按差值计算配额', async () => {
    const limited = createStorage(root, {
      quotaBytes: 10,
      maxFileBytes: 8,
    });
    await limited.write('a.txt', 'x'.repeat(8));
    await limited.write('a.txt', 'y'.repeat(8));
    await expect(limited.read('a.txt')).resolves.toBe('y'.repeat(8));
  });

  it('拒绝目录穿越与缺失文件', async () => {
    await expect(storage.read('../escape.txt')).rejects.toBeInstanceOf(
      FsStorageError,
    );
    await expect(storage.stat('missing.txt')).rejects.toMatchObject({
      code: 'fs.storage.not_found',
    });
    await expect(storage.read('missing.txt')).rejects.toMatchObject({
      code: 'fs.storage.not_found',
    });
  });

  it('读取目录时返回 not_a_file', async () => {
    await storage.mkdir('dir');
    await expect(storage.read('dir')).rejects.toMatchObject({
      code: 'fs.storage.not_a_file',
    });
  });
});
