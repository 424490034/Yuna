/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { Aria2DownloadCore } from '../core/downloadCore';
import { MAX_TORRENT_BYTES } from '../core/payload';
import {
  createMemoryTorrentCache,
  type TorrentCache,
} from '../core/torrentAdd';
import type { Aria2RpcClient } from '../core/aria2RpcClient';
import { buildSyntheticTorrent } from '../../main/utils/aria2/utils/__tests__/helpers/torrentFactory';
import { createFakeRpc } from './helpers/fakeRpc';

/** 合成种子 */
const torrent = buildSyntheticTorrent({
  name: 'demo.bin',
  pieceLength: 16384,
  multiFile: false,
  files: [{ path: ['demo.bin'], data: Buffer.from('hello world') }],
});
/** 种子 base64 */
const torrentBase64 = torrent.torrent.toString('base64');

/**
 * 创建下载核心
 * @param rpc RPC 客户端
 * @param root 下载目录
 * @param cache 种子缓存
 * @returns 核心实例
 */
const createCore = (
  rpc: Aria2RpcClient,
  root: string,
  cache?: TorrentCache,
): Aria2DownloadCore =>
  new Aria2DownloadCore({
    rpc,
    policy: { defaultDir: root, allowedDirs: [root] },
    allowedSchemes: ['http', 'https', 'magnet'],
    maxTasksPerAdd: 10,
    torrentCache: cache,
  });

describe('torrent and metalink add', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-bt-')));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('添加种子任务并透传目录与文件选择', async () => {
    const fake = createFakeRpc({ addTorrentGid: 'bbbbbbbbbbbbbbbb' });
    const core = createCore(fake.rpc, root);

    const result = await core.addTorrentTasks({
      torrent: torrentBase64,
      dir: root,
    });

    expect(result).toMatchObject({
      gids: ['bbbbbbbbbbbbbbbb'],
      reused: false,
      infoHash: torrent.infoHash,
    });
    expect(fake.addTorrent).toHaveBeenCalledTimes(1);
    expect(fake.addTorrent.mock.calls[0][0]).toBe(torrentBase64);
    expect(fake.addTorrent.mock.calls[0][1]).toEqual([]);
    expect(fake.addTorrent.mock.calls[0][2]).toMatchObject({
      dir: root,
      'select-file': '1',
    });
  });

  it('从原始字节添加种子并保持选项校验', async () => {
    const fake = createFakeRpc();
    const core = createCore(fake.rpc, root);

    const result = await core.addTorrentBuffer({
      torrent: torrent.torrent,
      dir: root,
      name: 'renamed.bin',
    });
    expect(result).toMatchObject({
      gids: ['bbbbbbbbbbbbbbbb'],
      reused: false,
      infoHash: torrent.infoHash,
    });
    expect(fake.addTorrent.mock.calls[0][2]).toMatchObject({
      dir: root,
      out: 'renamed.bin',
    });

    await expect(
      core.addTorrentBuffer({
        torrent: torrent.torrent,
        dir: root,
        options: { dir: '/tmp' },
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'BLOCKED_OPTION' });
    await expect(
      core.addTorrentBuffer({ torrent: Buffer.alloc(0), dir: root }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'EMPTY_PAYLOAD' });
  });

  it('拒绝空值、非法 base64 与超限种子', async () => {
    const fake = createFakeRpc();
    const core = createCore(fake.rpc, root);

    await expect(
      core.addTorrentTasks({ torrent: '', dir: root }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'EMPTY_PAYLOAD' });
    await expect(
      core.addTorrentTasks({ torrent: 'not-base64!!', dir: root }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_BASE64' });
    await expect(
      core.addTorrentTasks({
        torrent: Buffer.alloc(MAX_TORRENT_BYTES + 1).toString('base64'),
        dir: root,
      }),
    ).rejects.toMatchObject({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });
  });

  it('拒绝结构非法的种子内容', async () => {
    const fake = createFakeRpc();
    const core = createCore(fake.rpc, root);
    await expect(
      core.addTorrentTasks({
        torrent: Buffer.from('not a torrent').toString('base64'),
        dir: root,
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_TORRENT' });
  });

  it('活动中的相同 info hash 返回冲突', async () => {
    const fake = createFakeRpc({
      active: [
        {
          gid: '1111111111111111',
          status: 'active',
          dir: root,
          infoHash: torrent.infoHash,
          bittorrent: { info: { name: 'demo.bin' } },
          files: [{ path: path.join(root, 'demo.bin') }],
        },
      ],
    });
    const core = createCore(fake.rpc, root);

    await expect(
      core.addTorrentTasks({ torrent: torrentBase64, dir: root }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'BT_DUPLICATE_CONFLICT',
    });
    expect(fake.addTorrent).not.toHaveBeenCalled();
  });

  it('相同目录与文件选择时复用已完成任务', async () => {
    const gid = '2222222222222222';
    const fake = createFakeRpc({
      stopped: [
        {
          gid,
          status: 'complete',
          dir: root,
          infoHash: torrent.infoHash,
          bittorrent: { info: { name: 'demo.bin' } },
          files: [{ path: path.join(root, 'demo.bin') }],
        },
      ],
      options: { [gid]: { 'select-file': '1' } },
    });
    const core = createCore(fake.rpc, root);

    const result = await core.addTorrentTasks({
      torrent: torrentBase64,
      dir: root,
      duplicatePolicy: 'reuse',
    });

    expect(result).toMatchObject({ reused: true, gids: [gid] });
    expect(fake.addTorrent).not.toHaveBeenCalled();
  });

  it('输出目录已存在同名文件时拒绝添加', async () => {
    await fs.writeFile(path.join(root, 'demo.bin'), 'existing');
    const fake = createFakeRpc();
    const core = createCore(fake.rpc, root);

    await expect(
      core.addTorrentTasks({ torrent: torrentBase64, dir: root }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'BT_OUTPUT_CONFLICT',
    });
    expect(fake.addTorrent).not.toHaveBeenCalled();
  });

  it('添加 Metalink 任务并校验载荷', async () => {
    const fake = createFakeRpc({ addMetalinkGids: ['cccccccccccccccc'] });
    const core = createCore(fake.rpc, root);
    const metalink = Buffer.from('<metalink/>').toString('base64');

    const gids = await core.addMetalinkTasks({ metalink, dir: root });
    expect(gids).toEqual(['cccccccccccccccc']);
    expect(fake.addMetalink.mock.calls[0][1]).toMatchObject({ dir: root });

    await expect(
      core.addMetalinkTasks({ metalink: '%%%', dir: root }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_BASE64' });
    await expect(
      core.addMetalinkTasks({ metalink, dir: path.join(root, '..') }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('batch task actions', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-bt-')));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('批量暂停、恢复与删除', async () => {
    const gids = ['1111111111111111', '2222222222222222'];
    const fake = createFakeRpc();
    const core = createCore(fake.rpc, root);

    expect((await core.batchPause(gids)).successCount).toBe(2);
    expect((await core.batchResume(gids)).successCount).toBe(2);
    expect((await core.batchRemove(gids)).successCount).toBe(2);
    expect(fake.forcePause).toHaveBeenCalledTimes(2);
    expect(fake.unpause).toHaveBeenCalledTimes(2);
    expect(fake.remove).toHaveBeenCalledTimes(2);
  });

  it('批量删除单项失败不影响其他任务', async () => {
    const fake = createFakeRpc();
    const core = createCore(fake.rpc, root);
    fake.remove.mockRejectedValueOnce(new Error('remove failed'));
    fake.forceRemove.mockRejectedValueOnce(new Error('force failed'));
    fake.removeDownloadResult.mockRejectedValueOnce(new Error('result failed'));

    const result = await core.batchRemove([
      '1111111111111111',
      '2222222222222222',
    ]);

    expect(result).toMatchObject({ totalCount: 2, successCount: 1, failedCount: 1 });
    expect(result.results[0]).toMatchObject({
      gid: '1111111111111111',
      success: false,
    });
    expect(result.results[1]).toMatchObject({
      gid: '2222222222222222',
      success: true,
    });
  });

  it('移动等待队列并拒绝非等待任务', async () => {
    const fake = createFakeRpc({
      waiting: [
        { gid: '1111111111111111', status: 'waiting' },
        { gid: '2222222222222222', status: 'waiting' },
      ],
    });
    const core = createCore(fake.rpc, root);

    const result = await core.moveTasks({
      gids: ['2222222222222222', '3333333333333333'],
      direction: 'up',
    });

    expect(result.moved).toEqual(['2222222222222222']);
    expect(result.failed).toEqual([
      { gid: '3333333333333333', reason: 'not-waiting' },
    ]);
    expect(fake.changePosition).toHaveBeenCalledWith(
      '2222222222222222',
      -1,
      'POS_CUR',
    );
  });

  it('停止活动任务做种并拒绝非活动任务', async () => {
    const fake = createFakeRpc({
      active: [
        {
          gid: '1111111111111111',
          status: 'active',
          infoHash: 'abcdef',
        },
      ],
      stopped: [
        {
          gid: '2222222222222222',
          status: 'complete',
          infoHash: 'abcdef',
        },
      ],
    });
    const core = createCore(fake.rpc, root);

    const result = await core.stopSeeding([
      '1111111111111111',
      '2222222222222222',
    ]);

    expect(result.results[0]).toMatchObject({
      gid: '1111111111111111',
      success: true,
      stopped: true,
    });
    // 已完成的 BT 任务属于已经停止，重复停止按幂等成功处理
    expect(result.results[1]).toMatchObject({
      gid: '2222222222222222',
      success: true,
      stopped: false,
    });
    expect(fake.forcePause).toHaveBeenCalledTimes(1);
    expect(fake.forcePause).toHaveBeenCalledWith('1111111111111111');
  });

  it('活动中的 HTTP 任务不得被停止做种暂停', async () => {
    const fake = createFakeRpc({
      active: [
        {
          gid: '5555555555555555',
          status: 'active',
          files: [{ path: path.join(root, 'http.bin') }],
        },
      ],
    });
    const core = createCore(fake.rpc, root);

    const result = await core.stopSeeding(['5555555555555555']);

    expect(result.results[0]).toMatchObject({
      gid: '5555555555555555',
      success: false,
      stopped: false,
    });
    expect(result.results[0].error).toContain('仅 BT 任务支持停止做种');
    expect(fake.forcePause).not.toHaveBeenCalled();
  });

  it('等待中的 HTTP 任务不得被停止做种暂停', async () => {
    const fake = createFakeRpc({
      waiting: [
        {
          gid: '6666666666666666',
          status: 'waiting',
          files: [{ path: path.join(root, 'http-waiting.bin') }],
        },
      ],
    });
    const core = createCore(fake.rpc, root);

    const result = await core.stopSeeding(['6666666666666666']);

    expect(result.results[0]).toMatchObject({
      gid: '6666666666666666',
      success: false,
      stopped: false,
    });
    expect(result.results[0].error).toContain('仅 BT 任务支持停止做种');
    expect(fake.forcePause).not.toHaveBeenCalled();
  });

  it('等待中的 BT 任务停止做种会执行暂停', async () => {
    const fake = createFakeRpc({
      waiting: [
        {
          gid: '4444444444444444',
          status: 'waiting',
          infoHash: 'abcdef',
        },
      ],
    });
    const core = createCore(fake.rpc, root);

    const result = await core.stopSeeding(['4444444444444444']);

    expect(result.results[0]).toMatchObject({
      gid: '4444444444444444',
      success: true,
      stopped: true,
    });
    expect(fake.forcePause).toHaveBeenCalledWith('4444444444444444');
  });

  it('重复停止已暂停做种任务不产生错误或重复暂停', async () => {
    const fake = createFakeRpc({
      waiting: [
        {
          gid: '3333333333333333',
          status: 'paused',
          infoHash: 'abcdef',
        },
      ],
    });
    const core = createCore(fake.rpc, root);

    const result = await core.stopSeeding(['3333333333333333']);

    expect(result.results[0]).toMatchObject({
      gid: '3333333333333333',
      success: true,
      stopped: false,
      error: '',
    });
    expect(fake.forcePause).not.toHaveBeenCalled();

    // 继续做种走统一恢复路径，暂停任务可正常恢复
    const resumed = await core.batchResume(['3333333333333333']);
    expect(resumed.results[0]).toMatchObject({
      gid: '3333333333333333',
      success: true,
    });
    expect(fake.unpause).toHaveBeenCalledWith('3333333333333333');
  });

  it('复用缓存种子重新添加失败任务', async () => {
    const cache = createMemoryTorrentCache();
    cache.save(torrent.infoHash, torrentBase64);
    const fake = createFakeRpc({
      stopped: [
        {
          gid: '2222222222222222',
          status: 'error',
          dir: root,
          infoHash: torrent.infoHash,
          bittorrent: { info: { name: 'demo.bin' } },
          files: [{ path: path.join(root, 'demo.bin') }],
        },
      ],
      addTorrentGid: 'bbbbbbbbbbbbbbbb',
    });
    const core = createCore(fake.rpc, root, cache);

    const result = await core.reAddTasks({
      gids: ['2222222222222222'],
      mode: 'retry',
    });

    expect(result.results[0]).toMatchObject({
      success: true,
      newGid: 'bbbbbbbbbbbbbbbb',
      source: 'torrent',
    });
    expect(fake.addTorrent).toHaveBeenCalledTimes(1);
    expect(fake.remove).toHaveBeenCalledWith('2222222222222222');
  });

  it('无种子缓存时回退到原始 URI', async () => {
    const fake = createFakeRpc({
      stopped: [
        {
          gid: '2222222222222222',
          status: 'complete',
          dir: root,
          files: [{ path: path.join(root, 'a.zip') }],
        },
      ],
      uris: {
        '2222222222222222': [{ uri: 'https://example.com/a.zip' }],
      },
      addUriGid: 'aaaaaaaaaaaaaaaa',
    });
    const core = createCore(fake.rpc, root);

    const result = await core.reAddTasks({
      gids: ['2222222222222222'],
      mode: 'redownload',
      overwrite: true,
    });

    expect(result.results[0]).toMatchObject({
      success: true,
      newGid: 'aaaaaaaaaaaaaaaa',
      source: 'uri',
    });
    expect(fake.addUri).toHaveBeenCalledWith(
      ['https://example.com/a.zip'],
      expect.objectContaining({ dir: root, 'allow-overwrite': 'true' }),
    );
  });

  it('重新下载未确认覆盖时拒绝已有文件', async () => {
    const target = path.join(root, 'a.zip');
    await fs.writeFile(target, 'existing');
    const fake = createFakeRpc({
      stopped: [
        {
          gid: '2222222222222222',
          status: 'complete',
          dir: root,
          files: [{ path: target }],
        },
      ],
    });
    const core = createCore(fake.rpc, root);

    const result = await core.reAddTasks({
      gids: ['2222222222222222'],
      mode: 'redownload',
    });

    expect(result.results[0].success).toBe(false);
    expect(result.results[0].error).toContain('目标文件已存在');
  });

  it('删除任务文件时限制在下载目录内', async () => {
    const inside = path.join(root, 'a.txt');
    const nested = path.join(root, 'sub', 'b.txt');
    await fs.mkdir(path.join(root, 'sub'));
    await fs.writeFile(inside, 'a');
    await fs.writeFile(nested, 'b');
    const outside = path.join(
      os.tmpdir(),
      `yuna-outside-${process.pid}-${Date.now()}.txt`,
    );
    await fs.writeFile(outside, 'outside');

    try {
      const fake = createFakeRpc({
        stopped: [
          {
            gid: '1111111111111111',
            status: 'complete',
            dir: root,
            files: [
              { path: inside },
              { path: nested },
              { path: outside },
              { path: '../escape.txt' },
            ],
          },
        ],
      });
      const core = createCore(fake.rpc, root);

      const result = await core.deleteFiles({
        gids: ['1111111111111111'],
        deleteFiles: true,
      });

      expect(result.successCount).toBe(1);
      expect(result.deletedFileCount).toBe(2);
      expect(existsSync(inside)).toBe(false);
      expect(existsSync(nested)).toBe(false);
      expect(existsSync(outside)).toBe(true);
    } finally {
      await fs.rm(outside, { force: true });
    }
  });

  it('回收站模式删除任务文件时移动到带任务标识的子目录并跳过目录外文件', async () => {
    const inside = path.join(root, 'a.txt');
    const outsideRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-trash-outside-')),
    );
    const outside = path.join(outsideRoot, 'outside.txt');
    const trashRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-trash-')),
    );
    await fs.writeFile(inside, 'inside');
    await fs.writeFile(outside, 'outside');

    try {
      const fake = createFakeRpc({
        stopped: [
          {
            gid: '1111111111111111',
            status: 'complete',
            dir: root,
            files: [{ path: inside }, { path: outside }],
          },
        ],
      });
      const core = new Aria2DownloadCore({
        rpc: fake.rpc,
        policy: { defaultDir: root, allowedDirs: [root] },
        allowedSchemes: ['http', 'https', 'magnet'],
        maxTasksPerAdd: 10,
        fileDeletion: { mode: 'trash', trashDir: trashRoot },
      });

      const result = await core.deleteFiles({
        gids: ['1111111111111111'],
        deleteFiles: true,
      });

      expect(result).toMatchObject({
        successCount: 1,
        failedCount: 0,
        deletedFileCount: 1,
      });
      expect(existsSync(inside)).toBe(false);
      expect(existsSync(outside)).toBe(true);
      const folders = await fs.readdir(trashRoot);
      expect(folders).toHaveLength(1);
      expect(existsSync(path.join(trashRoot, folders[0], 'a.txt'))).toBe(true);
    } finally {
      await fs.rm(outsideRoot, { recursive: true, force: true });
      await fs.rm(trashRoot, { recursive: true, force: true });
    }
  });

  it('批量删除部分任务目录越界时仅失败该项', async () => {
    const good = path.join(root, 'good.txt');
    await fs.writeFile(good, 'good');
    const outsideDir = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-outside-')),
    );

    try {
      const fake = createFakeRpc({
        stopped: [
          {
            gid: '1111111111111111',
            status: 'complete',
            dir: root,
            files: [{ path: good }],
          },
          {
            gid: '2222222222222222',
            status: 'complete',
            dir: outsideDir,
            files: [],
          },
        ],
      });
      const core = createCore(fake.rpc, root);

      const result = await core.deleteFiles({
        gids: ['1111111111111111', '2222222222222222'],
        deleteFiles: true,
      });

      expect(result.successCount).toBe(1);
      expect(result.failedCount).toBe(1);
      expect(result.results[0]).toMatchObject({
        gid: '1111111111111111',
        success: true,
      });
      expect(result.results[1]).toMatchObject({
        gid: '2222222222222222',
        success: false,
      });
      expect(result.results[1].error).toContain('不在允许范围');
      expect(existsSync(good)).toBe(false);
      expect(existsSync(outsideDir)).toBe(true);
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('任务目录越界时拒绝删除且不移除任务', async () => {
    const outsideDir = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-outside-')),
    );
    try {
      const fake = createFakeRpc({
        stopped: [
          {
            gid: '1111111111111111',
            status: 'complete',
            dir: outsideDir,
            files: [],
          },
        ],
      });
      const core = createCore(fake.rpc, root);

      const result = await core.deleteFiles({
        gids: ['1111111111111111'],
        deleteFiles: true,
      });

      expect(result.results[0].success).toBe(false);
      expect(result.results[0].error).toContain('不在允许范围');
      expect(fake.remove).not.toHaveBeenCalled();
      expect(fake.forceRemove).not.toHaveBeenCalled();
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });
});
