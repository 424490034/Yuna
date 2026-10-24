/**
 * 假 SFTP 客户端夹具测试
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFakeSftpClient } from '../fakeSftpClient';

describe('fakeSftpClient', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'fake-sftp-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('目录列举、上传下载与重命名', async () => {
    const client = createFakeSftpClient(root);
    await client.connect({ host: 'example.test' });
    await client.mkdir('/work');
    const localFile = path.join(root, 'local.txt');
    writeFileSync(localFile, 'payload', 'utf8');
    await client.put(localFile, '/work/remote.txt');

    const entries = await client.list('/work');
    expect(entries.map((entry) => entry.name)).toEqual(['remote.txt']);
    expect(entries[0]?.type).toBe('-');

    await client.posixRename('/work/remote.txt', '/work/renamed.txt');
    const target = path.join(root, 'work', 'renamed.txt');
    expect(existsSync(target)).toBe(true);

    const download = path.join(root, 'downloaded.txt');
    await client.get('/work/renamed.txt', download);
    expect(readFileSync(download, 'utf8')).toBe('payload');
  });

  it('状态与删除反映真实文件系统', async () => {
    const client = createFakeSftpClient(root);
    await client.mkdir('/nested');
    const stats = await client.stat('/nested');
    expect(stats.isDirectory).toBe(true);
    expect(stats.isFile).toBe(false);
    await client.delete('/nested', true);
    await expect(client.stat('/nested')).rejects.toThrow();
  });

  it('记录连接与调用序列', async () => {
    const client = createFakeSftpClient(root);
    await client.connect({ host: 'h', port: 22 });
    await client.end();
    expect(client.connects).toEqual([{ host: 'h', port: 22 }]);
    expect(client.calls).toEqual(['connect', 'end']);
  });
});
