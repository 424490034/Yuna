/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { Aria2DownloadCore } from '../core/downloadCore';
import type { Aria2RpcClient } from '../core/aria2RpcClient';
import { createFakeRpc } from './helpers/fakeRpc';

/** 创建使用临时目录的下载核心 */
const createCore = (
  rpc: Aria2RpcClient,
  root: string,
): Aria2DownloadCore =>
  new Aria2DownloadCore({
    rpc,
    policy: { defaultDir: root, allowedDirs: [root] },
    allowedSchemes: ['http', 'https', 'magnet'],
    maxTasksPerAdd: 10,
  });

describe('多 URI 任务创建', () => {
  /** 临时下载目录 */
  let root = '';

  beforeEach(async () => {
    root = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-add-uri-')),
    );
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('相同归一化地址只创建一个任务', async () => {
    const fake = createFakeRpc({ addUriGid: 'gid-1' });
    const core = createCore(fake.rpc, root);

    const gids = await core.addTasks({
      uris: [
        'https://Example.com:443/a.zip',
        'https://example.com/a.zip',
      ],
      dir: root,
    });

    expect(gids).toEqual(['gid-1']);
    expect(fake.addUri).toHaveBeenCalledTimes(1);
    expect(fake.addUri.mock.calls[0][0]).toEqual([
      'https://example.com/a.zip',
    ]);
  });

  it('不同地址仍创建独立任务并保持输入顺序', async () => {
    const fake = createFakeRpc();
    fake.addUri
      .mockResolvedValueOnce('gid-a')
      .mockResolvedValueOnce('gid-b');
    const core = createCore(fake.rpc, root);

    const gids = await core.addTasks({
      uris: ['https://example.com/a.zip', 'https://example.com/b.zip'],
      dir: root,
    });

    expect(gids).toEqual(['gid-a', 'gid-b']);
    expect(fake.addUri.mock.calls.map((call) => call[0])).toEqual([
      ['https://example.com/a.zip'],
      ['https://example.com/b.zip'],
    ]);
  });

  it('指定输出文件名时多个地址合并为单任务镜像', async () => {
    const fake = createFakeRpc({ addUriGid: 'gid-mirror' });
    const core = createCore(fake.rpc, root);

    const gids = await core.addTasks({
      uris: ['https://a.example.com/file.bin', 'https://b.example.com/file.bin'],
      out: 'file.bin',
      dir: root,
    });

    expect(gids).toEqual(['gid-mirror']);
    expect(fake.addUri).toHaveBeenCalledTimes(1);
    expect(fake.addUri.mock.calls[0][0]).toEqual([
      'https://a.example.com/file.bin',
      'https://b.example.com/file.bin',
    ]);
    expect(fake.addUri.mock.calls[0][1]).toMatchObject({ out: 'file.bin' });
  });

  it('后续任务失败时保留逐项失败定位', async () => {
    const fake = createFakeRpc();
    fake.addUri
      .mockResolvedValueOnce('gid-a')
      .mockRejectedValueOnce(new Error('engine down'));
    const core = createCore(fake.rpc, root);

    await expect(
      core.addTasks({
        uris: ['https://example.com/a.zip', 'https://example.com/b.zip'],
        dir: root,
      }),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: 'ARIA2_ADD_FAILED',
      message: expect.stringContaining('第 2 个任务添加失败'),
    });
    expect(fake.addUri).toHaveBeenCalledTimes(2);
  });

  it('重复 magnet 地址只提交一次', async () => {
    const fake = createFakeRpc({ addUriGid: 'gid-magnet' });
    const core = createCore(fake.rpc, root);
    const magnet =
      'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567';

    const gids = await core.addTasks({
      uris: [magnet, magnet],
      dir: root,
    });

    expect(gids).toEqual(['gid-magnet']);
    expect(fake.addUri).toHaveBeenCalledTimes(1);
    expect(fake.addUri.mock.calls[0][0]).toEqual([magnet]);
  });
});
