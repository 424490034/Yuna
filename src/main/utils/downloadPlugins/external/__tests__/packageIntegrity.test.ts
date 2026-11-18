import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as packageDigest from '../packageDigest';
import { computePackageDigest } from '../packageDigest';
import { verifyPackageIntegrity } from '../packageIntegrity';

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-integrity-'));

/** 写入最小插件包 */
const writePackage = async (root: string): Promise<string> => {
  await fsp.mkdir(root, { recursive: true });
  await fsp.writeFile(
    path.join(root, 'plugin.json'),
    JSON.stringify({ id: 'example.integrity', version: '1.0.0' }),
    'utf8',
  );
  await fsp.writeFile(path.join(root, 'index.js'), 'module.exports = {};', 'utf8');
  return root;
};

describe('package integrity', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('包内容一致时返回 ok', async () => {
    const root = await createTempDir();
    const directory = await writePackage(path.join(root, 'pkg'));
    const digest = await computePackageDigest(directory);
    const result = await verifyPackageIntegrity(directory, digest);
    expect(result.status).toBe('ok');
    expect(result.actualDigest).toBe(digest);
    expect(result.expectedDigest).toBe(digest);
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('摘要比较不区分大小写', async () => {
    const root = await createTempDir();
    const directory = await writePackage(path.join(root, 'pkg'));
    const digest = await computePackageDigest(directory);
    const result = await verifyPackageIntegrity(directory, digest.toUpperCase());
    expect(result.status).toBe('ok');
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('包内容被篡改时返回 mismatch', async () => {
    const root = await createTempDir();
    const directory = await writePackage(path.join(root, 'pkg'));
    const digest = await computePackageDigest(directory);
    await fsp.appendFile(path.join(directory, 'index.js'), '\n// changed', 'utf8');
    const result = await verifyPackageIntegrity(directory, digest);
    expect(result.status).toBe('mismatch');
    expect(result.actualDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(result.actualDigest).not.toBe(digest);
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('目录不存在时返回 missing', async () => {
    const root = await createTempDir();
    const result = await verifyPackageIntegrity(
      path.join(root, 'missing'),
      'a'.repeat(64),
    );
    expect(result.status).toBe('missing');
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('读取异常时返回 error', async () => {
    const root = await createTempDir();
    const directory = await writePackage(path.join(root, 'pkg'));
    const digest = await computePackageDigest(directory);
    // info 摘要计算抛错即等价于包内文件读取异常，同时避免直接改写 node:fs/promises 的共享对象
    jest
      .spyOn(packageDigest, 'computePackageDigest')
      .mockRejectedValueOnce(new Error('读取失败'));
    const result = await verifyPackageIntegrity(directory, digest);
    expect(result.status).toBe('error');
    expect(result.error).toContain('读取失败');
    await fsp.rm(root, { recursive: true, force: true });
  });
});
