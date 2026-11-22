/**
 * @jest-environment node
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { Aria2RpcClient } from '../core/aria2RpcClient';
import { Aria2DownloadCore } from '../core/downloadCore';
import { createDefaultSettings } from '../core/settings';
import type { ServerSettings, SettingsPersistence } from '../core/settings';
import type { HistoryPersistence, HistoryRecord } from '../core/history';
import type { TaskDto } from '../core/types';
import { mapAria2Task, type Aria2TaskRaw } from '../core/taskMapper';

/** 原始任务 */
const rawTask: Aria2TaskRaw = {
  gid: '0123456789abcdef',
  status: 'active',
  totalLength: '100',
  completedLength: '50',
  downloadSpeed: '10',
  connections: '2',
  dir: '/downloads',
  files: [{ index: '1', path: '/downloads/a.zip', selected: 'true' }],
};

/** BT 原始任务 */
const btTask: Aria2TaskRaw = {
  gid: '1111111111111111',
  status: 'active',
  totalLength: '2000',
  completedLength: '500',
  downloadSpeed: '128',
  connections: '12',
  dir: '/downloads',
  infoHash: 'abcdef1234567890abcdef1234567890abcdef12',
  bittorrent: { info: { name: 'ubuntu.iso' } },
  numSeeders: '7',
  seeder: 'true',
  verifiedLength: '256',
  verifyIntegrityPending: 'false',
  trackers: [{ announce: 'udp://tracker.example:6969/announce', tier: '0' }],
  uris: [{ uri: 'https://example.com/ubuntu.iso', status: 'used' }],
  pieceLength: '16384',
  numPieces: '4',
  bitfield: 'e0',
  files: [{ index: '1', path: '/downloads/ubuntu.iso', selected: 'true' }],
};

/** 默认调优下发选项 */
const defaultTuningOptions = {
  'max-concurrent-downloads': '5',
  split: '5',
  'max-connection-per-server': '1',
  'min-split-size': '20971520',
  'disk-cache': '16777216',
  'file-allocation': 'prealloc',
  'bt-max-peers': '55',
  'bt-request-peer-speed-limit': '51200',
  'seed-ratio': '1',
  'seed-time': '0',
  'max-overall-download-limit': '0',
  'max-overall-upload-limit': '0',
};

/** RPC 调用记录 */
interface RpcCall {
  /** 方法名 */
  method: string;
  /** 参数 */
  params: unknown[];
}

/**
 * 创建假 aria2 RPC 服务
 * @returns 服务、端口与调用记录
 */
const createRpcServer = async () => {
  const calls: RpcCall[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      raw += chunk;
    });
    req.on('end', () => {
      const payload = JSON.parse(raw) as {
        id: string;
        method: string;
        params: unknown[];
      };
      calls.push({ method: payload.method, params: payload.params });
      const respond = (body: Record<string, unknown>): void => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ jsonrpc: '2.0', id: payload.id, ...body }));
      };

      if (payload.method === 'aria2.getVersion') {
        respond({ result: { version: '1.37.0' } });
        return;
      }
      if (payload.method === 'aria2.tellActive') {
        respond({ result: [rawTask] });
        return;
      }
      if (payload.method === 'aria2.tellWaiting') {
        respond({ result: [] });
        return;
      }
      if (payload.method === 'aria2.tellStopped') {
        respond({ result: [rawTask] });
        return;
      }
      if (payload.method === 'aria2.changeGlobalOption') {
        respond({ result: 'OK' });
        return;
      }
      if (payload.method === 'aria2.addUri') {
        respond({ result: 'fedcba9876543210' });
        return;
      }
      if (payload.method === 'aria2.tellStatus') {
        const gid = payload.params[1];
        if (gid === '0000000000000000') {
          respond({ error: { code: 1, message: 'GID is not found' } });
          return;
        }
        if (gid === '0123456789abcdef') {
          respond({
            result: {
              ...btTask,
              files: [
                { index: '1', path: '/downloads/a.bin', selected: 'true' },
                { index: '2', path: '/downloads/b.bin', selected: 'false' },
                { index: '3', path: '/downloads/c.bin', selected: 'true' },
              ],
            },
          });
          return;
        }
        if (gid === '2222222222222222') {
          respond({ result: { ...btTask, gid, status: 'complete' } });
          return;
        }
        if (gid === '3333333333333333') {
          respond({
            result: { ...btTask, gid, infoHash: '', bittorrent: undefined },
          });
          return;
        }
        respond({ result: btTask });
        return;
      }
      if (payload.method === 'aria2.getOption') {
        respond({
          result: {
            dir: '/downloads',
            'max-tries': '3',
            header: 'Authorization: secret',
            'input-file': '/tmp/a.torrent',
          },
        });
        return;
      }
      if (payload.method === 'aria2.getUris') {
        respond({
          result: [{ uri: 'https://example.com/ubuntu.iso', status: 'used' }],
        });
        return;
      }
      if (payload.method === 'aria2.getPeers') {
        if (payload.params[1] === '9999999999999999') {
          respond({ error: { code: 1, message: 'not BT task' } });
          return;
        }
        respond({
          result: [
            {
              peerId: 'peer-1',
              ip: '127.0.0.2',
              port: '6881',
              amChoking: 'false',
              peerChoking: 'false',
              downloadSpeed: '11',
              uploadSpeed: '22',
              seeder: 'true',
            },
          ],
        });
        return;
      }
      if (payload.method === 'aria2.getServers') {
        if (payload.params[1] === '9999999999999999') {
          respond({ error: { code: 1, message: 'unsupported' } });
          return;
        }
        respond({
          result: [
            {
              index: '1',
              servers: [
                {
                  uri: 'https://example.com/ubuntu.iso',
                  currentUri: 'https://example.com/ubuntu.iso',
                  downloadSpeed: '33',
                },
              ],
            },
          ],
        });
        return;
      }
      if (payload.method === 'aria2.changeOption') {
        const gid = payload.params[1];
        if (gid === '0000000000000000') {
          respond({ error: { code: 1, message: 'GID is not found' } });
          return;
        }
        respond({ result: 'OK' });
        return;
      }
      if (
        payload.method === 'aria2.forceRemove' ||
        payload.method === 'aria2.remove' ||
        payload.method === 'aria2.forcePause' ||
        payload.method === 'aria2.unpause'
      ) {
        const gid = payload.params[1];
        if (gid === '0000000000000000') {
          respond({ error: { code: 1, message: 'GID is not found' } });
          return;
        }
        respond({ result: gid });
        return;
      }
      if (payload.method === 'aria2.removeDownloadResult') {
        respond({ result: 'OK' });
        return;
      }
      if (
        payload.method === 'aria2.pauseAll' ||
        payload.method === 'aria2.unpauseAll' ||
        payload.method === 'aria2.purgeDownloadResult'
      ) {
        respond({ result: 'OK' });
        return;
      }
      if (payload.method === 'aria2.getGlobalStat') {
        respond({
          result: {
            downloadSpeed: '1024',
            uploadSpeed: '32',
            numActive: '2',
            numWaiting: '3',
            numStopped: '4',
            numStoppedTotal: '5',
          },
        });
        return;
      }
      respond({ error: { code: 1, message: 'unknown method' } });
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return { server, port, calls };
};

/**
 * 创建内存设置存储
 * @param initial 初始设置
 * @returns 存储与调用记录
 */
const createMemoryStore = (initial: ServerSettings = createDefaultSettings()) => {
  let current: ServerSettings = initial;
  const read = jest.fn(async () => current);
  const write = jest.fn(async (next: ServerSettings) => {
    current = next;
  });
  const store: SettingsPersistence = { read, write };
  return { store, read, write, current: () => current };
};

/**
 * 创建内存历史存储
 * @param initial 初始历史
 * @returns 存储与调用记录
 */
const createMemoryHistory = (initial: HistoryRecord[] = []) => {
  let current = initial;
  const read = jest.fn(async () => current);
  const write = jest.fn(async (next: HistoryRecord[]) => {
    current = next;
  });
  const remove = jest.fn(async (gid: string) => {
    current = current.filter((record) => record.task.gid !== gid);
  });
  const clear = jest.fn(async () => {
    current = [];
  });
  const store: HistoryPersistence = { read, write, remove, clear };
  return { store, read, write, remove, clear, current: () => current };
};

describe('aria2 download core', () => {
  let root = '';
  let rpcServer: http.Server | null = null;
  let rpc: Aria2RpcClient;
  let core: Aria2DownloadCore;
  let calls: RpcCall[] = [];

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-core-'));
    const fake = await createRpcServer();
    rpcServer = fake.server;
    calls = fake.calls;
    rpc = new Aria2RpcClient({
      url: `http://127.0.0.1:${fake.port}/jsonrpc`,
      secret: 'secret',
      timeoutMs: 2000,
    });
    core = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
    });
  });

  afterEach(async () => {
    if (rpcServer) {
      await new Promise<void>((resolve) => rpcServer?.close(() => resolve()));
      rpcServer = null;
    }
    await fs.rm(root, { recursive: true, force: true });
  });

  it('通过 JSON-RPC 查询任务并携带密钥', async () => {
    const tasks = await core.listTasks({
      status: 'all',
      offset: 0,
      limit: 10,
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].name).toBe('a.zip');
    expect(calls[0].params[0]).toBe('token:secret');
  });

  it('添加任务时创建目录并追加 dir 选项', async () => {
    const target = path.join(root, 'nested');
    const gids = await core.addTasks({
      uris: ['https://example.com/a.zip'],
      dir: target,
      options: { 'max-tries': '3' },
    });
    expect(gids).toEqual(['fedcba9876543210']);
    const call = calls.find((item) => item.method === 'aria2.addUri');
    expect(call?.params[0]).toBe('token:secret');
    expect(call?.params[1]).toEqual(['https://example.com/a.zip']);
    expect(call?.params[2]).toEqual({
      'max-tries': '3',
      dir: await fs.realpath(target),
    });
  });

  it('取消活动任务与清理已停止任务', async () => {
    await core.cancelTask('0123456789abcdef');
    expect(
      calls.some((item) => item.method === 'aria2.forceRemove'),
    ).toBe(true);

    await core.cancelTask('0000000000000000');
    expect(
      calls.some((item) => item.method === 'aria2.removeDownloadResult'),
    ).toBe(true);
  });

  it('暂停、恢复并删除任务', async () => {
    await core.pauseTask('0123456789abcdef');
    await core.resumeTask('0123456789abcdef');
    await core.removeTask('0123456789abcdef');

    expect(
      calls.some((item) => item.method === 'aria2.forcePause'),
    ).toBe(true);
    expect(calls.some((item) => item.method === 'aria2.unpause')).toBe(true);
    expect(calls.some((item) => item.method === 'aria2.remove')).toBe(true);
  });

  it('删除已停止任务时清理下载记录', async () => {
    await core.removeTask('0000000000000000');
    expect(
      calls.some((item) => item.method === 'aria2.removeDownloadResult'),
    ).toBe(true);
  });

  it('全局暂停、恢复并清理已停止记录', async () => {
    await core.pauseAll();
    await core.resumeAll();
    await core.clearStopped();

    expect(calls.some((item) => item.method === 'aria2.pauseAll')).toBe(true);
    expect(calls.some((item) => item.method === 'aria2.unpauseAll')).toBe(
      true,
    );
    expect(
      calls.some((item) => item.method === 'aria2.purgeDownloadResult'),
    ).toBe(true);
  });

  it('查询全局统计并转换为数字', async () => {
    const stats = await core.getStats();
    expect(stats).toEqual({
      downloadSpeed: 1024,
      uploadSpeed: 32,
      numActive: 2,
      numWaiting: 3,
      numStopped: 4,
      numStoppedTotal: 5,
    });
  });

  it('引擎信息在 RPC 可用时返回版本', async () => {
    const info = await core.engineInfo();
    expect(info.reachable).toBe(true);
    expect(info.version).toBe('1.37.0');
  });

  it('查询任务详情并映射 BT 字段', async () => {
    const detail = await core.getTask('1111111111111111');
    expect(detail.name).toBe('ubuntu.iso');
    expect(detail.isBt).toBe(true);
    expect(detail.infoHash).toBe(
      'abcdef1234567890abcdef1234567890abcdef12',
    );
    expect(detail.bittorrentName).toBe('ubuntu.iso');
    expect(detail.numSeeders).toBe(7);
    expect(detail.seeder).toBe(true);
    expect(detail.verifiedLength).toBe(256);
    expect(detail.verifyIntegrityPending).toBe(false);
    const call = calls.find((item) => item.method === 'aria2.tellStatus');
    expect(call?.params[0]).toBe('token:secret');
    expect(call?.params[1]).toBe('1111111111111111');
  });

  it('查询不存在的任务详情返回 404', async () => {
    await expect(core.getTask('0000000000000000')).rejects.toMatchObject({
      statusCode: 404,
      code: 'TASK_NOT_FOUND',
    });
  });

  it('查询任务检查器并聚合 RPC 数据', async () => {
    const detail = await core.getTaskInspector('1111111111111111');
    expect(detail.gid).toBe('1111111111111111');
    expect(detail.trackers).toEqual([
      { uri: 'udp://tracker.example:6969/announce', tier: 0 },
    ]);
    expect(detail.peers).toHaveLength(1);
    expect(detail.peers?.[0].ip).toBe('127.0.0.2');
    expect(detail.servers).toHaveLength(1);
    expect(detail.servers?.[0].downloadSpeed).toBe(33);
    expect(detail.options).toEqual({
      dir: '/downloads',
      'max-tries': '3',
    });
    expect(detail.uris).toEqual([
      { uri: 'https://example.com/ubuntu.iso', status: 'used' },
    ]);
    expect(detail.pieces).toMatchObject({
      pieceLength: 16384,
      numPieces: 4,
      bitfield: 'e0',
      bitfieldTruncated: false,
      completedPieces: 3,
    });
    expect(calls.some((item) => item.method === 'aria2.getPeers')).toBe(true);
    expect(calls.some((item) => item.method === 'aria2.getServers')).toBe(true);
    const statusCall = calls
      .filter((item) => item.method === 'aria2.tellStatus')
      .pop();
    expect(statusCall?.params[2]).toEqual(
      expect.arrayContaining(['trackers', 'uris', 'bitfield']),
    );
  });

  it('检查器方法不可用时优雅降级', async () => {
    const detail = await core.getTaskInspector('9999999999999999');
    expect(detail.gid).toBe('1111111111111111');
    expect(detail.peers).toEqual([]);
    expect(detail.servers).toEqual([]);
    expect(detail.trackers).toHaveLength(1);
  });

  it('检查器任务不存在返回 404', async () => {
    await expect(
      core.getTaskInspector('0000000000000000'),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'TASK_NOT_FOUND',
    });
  });

  it('设置任务文件时去重并传入 select-file', async () => {
    await core.setTaskFiles('0123456789abcdef', [3, 1, 3]);
    const call = calls.find((item) => item.method === 'aria2.changeOption');
    expect(call?.params[0]).toBe('token:secret');
    expect(call?.params[1]).toBe('0123456789abcdef');
    expect(call?.params[2]).toEqual({ 'select-file': '3,1' });
  });

  it('设置任务文件时拒绝非法索引', async () => {
    await expect(
      core.setTaskFiles('0123456789abcdef', []),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      core.setTaskFiles('0123456789abcdef', [0]),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      core.setTaskFiles('0123456789abcdef', [1.5]),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('设置任务文件时拒绝越界索引', async () => {
    await expect(
      core.setTaskFiles('0123456789abcdef', [4]),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'FILE_INDEX_OUT_OF_RANGE',
    });
  });

  it('设置任务文件时拒绝非 BT 与不支持的状态', async () => {
    await expect(
      core.setTaskFiles('3333333333333333', [1]),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'BT_FILE_SELECTION_NOT_BT',
    });
    await expect(
      core.setTaskFiles('2222222222222222', [1]),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'BT_FILE_SELECTION_STATUS_UNSUPPORTED',
    });
  });

  it('为不存在的任务设置文件返回 404', async () => {
    await expect(
      core.setTaskFiles('0000000000000000', [1]),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'TASK_NOT_FOUND',
    });
  });

  it('未配置存储时读取默认设置', async () => {
    expect(await core.getSettings()).toEqual(createDefaultSettings());
  });

  it('更新设置时调用 changeGlobalOption 并在成功后持久化', async () => {
    const memory = createMemoryStore();
    const settingsCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      settingsStore: memory.store,
    });

    const updated = await settingsCore.updateSettings({
      proxyUrl: 'http://127.0.0.1:7890',
      noProxy: 'localhost,10.0.0.0/8',
      trackers: [
        'udp://tracker.example:6969/announce',
        'udp://tracker.example:6969/announce',
      ],
    });

    expect(updated).toEqual({
      ...createDefaultSettings(),
      proxyUrl: 'http://127.0.0.1:7890',
      noProxy: 'localhost,10.0.0.0/8',
      trackers: ['udp://tracker.example:6969/announce'],
    });
    const call = calls.find(
      (item) => item.method === 'aria2.changeGlobalOption',
    );
    expect(call?.params).toEqual([
      'token:secret',
      {
        'all-proxy': 'http://127.0.0.1:7890',
        'no-proxy': 'localhost,10.0.0.0/8',
        'bt-tracker': 'udp://tracker.example:6969/announce',
        'bt-exclude-tracker': '',
        ...defaultTuningOptions,
      },
    ]);
    expect(memory.write).toHaveBeenCalledWith(updated);
    expect(await settingsCore.getSettings()).toEqual(updated);
  });

  it('代理凭据拆分下发 aria2 user/pass，all-proxy 不含凭据', async () => {
    const memory = createMemoryStore();
    const settingsCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      settingsStore: memory.store,
    });

    const updated = await settingsCore.updateSettings({
      proxyUrl: 'http://user:pass@127.0.0.1:7890',
    });

    expect(updated).toMatchObject({
      proxyUrl: 'http://127.0.0.1:7890',
      proxyUsername: 'user',
      proxyPassword: 'pass',
    });
    const call = calls.find(
      (item) => item.method === 'aria2.changeGlobalOption',
    );
    expect(call?.params[1]).toEqual(
      expect.objectContaining({
        'all-proxy': 'http://127.0.0.1:7890',
        'all-proxy-user': 'user',
        'all-proxy-passwd': 'pass',
      }),
    );
    expect(JSON.stringify(call?.params[1])).not.toContain('pass@');
    expect(memory.write).toHaveBeenCalledWith(updated);
  });

  it('应用黑名单时同时下发 bt-tracker 与 bt-exclude-tracker', async () => {
    const memory = createMemoryStore();
    const settingsCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      settingsStore: memory.store,
    });

    const updated = await settingsCore.updateSettings({
      trackers: [
        'udp://tracker.example:6969/announce',
        'http://blocked.example/announce',
      ],
      blacklist: ['http://blocked.example/announce'],
    });

    expect(updated.blacklist).toEqual(['http://blocked.example/announce']);
    const call = calls.find(
      (item) => item.method === 'aria2.changeGlobalOption',
    );
    expect(call?.params[1]).toEqual({
      'all-proxy': '',
      'no-proxy': '',
      'bt-tracker': 'udp://tracker.example:6969/announce',
      'bt-exclude-tracker': 'http://blocked.example/announce',
      ...defaultTuningOptions,
    });
  });

  it('设置校验失败时返回 400 且不持久化', async () => {
    const memory = createMemoryStore();
    const settingsCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      settingsStore: memory.store,
    });

    await expect(
      settingsCore.updateSettings({ proxyUrl: 'ftp://127.0.0.1:21' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      settingsCore.updateSettings({ proxyUrl: 'socks5://127.0.0.1:1080' }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'PROXY_UNSUPPORTED',
    });
    await expect(
      settingsCore.updateSettings({ trackers: ['ftp://tracker/announce'] }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(memory.write).not.toHaveBeenCalled();
    expect(calls.some((item) => item.method === 'aria2.changeGlobalOption')).toBe(
      false,
    );
  });

  it('aria2 应用失败时返回 502 且不持久化', async () => {
    const memory = createMemoryStore();
    const offlineRpc = new Aria2RpcClient({
      url: 'http://127.0.0.1:1/jsonrpc',
      timeoutMs: 500,
    });
    const settingsCore = new Aria2DownloadCore({
      rpc: offlineRpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      settingsStore: memory.store,
    });

    await expect(
      settingsCore.updateSettings({ proxyUrl: 'http://127.0.0.1:7890' }),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: 'PROXY_APPLY_FAILED',
    });
    expect(memory.write).not.toHaveBeenCalled();
  });

  it('从本地 HTTP 源同步 Tracker 并应用', async () => {
    const memory = createMemoryStore();
    const settingsCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      settingsStore: memory.store,
    });
    const trackerServer = http.createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/plain');
      res.end(
        [
          'udp://tracker.example:6969/announce',
          'http://tracker.example/announce,udp://tracker.example:6969/announce',
        ].join('\n'),
      );
    });
    await new Promise<void>((resolve) => {
      trackerServer.listen(0, '127.0.0.1', () => resolve());
    });
    const trackerPort = (trackerServer.address() as AddressInfo).port;

    try {
      const updated = await settingsCore.syncTrackers(
        `http://127.0.0.1:${trackerPort}/trackers.txt`,
      );
      expect(updated.trackers).toEqual([
        'udp://tracker.example:6969/announce',
        'http://tracker.example/announce',
      ]);
      expect(memory.write).toHaveBeenCalledWith(updated);
      const call = calls.find(
        (item) => item.method === 'aria2.changeGlobalOption',
      );
      expect(call?.params[1]).toEqual({
        'all-proxy': '',
        'no-proxy': '',
        'bt-tracker': [
          'udp://tracker.example:6969/announce',
          'http://tracker.example/announce',
        ].join(','),
        'bt-exclude-tracker': '',
        ...defaultTuningOptions,
      });
    } finally {
      await new Promise<void>((resolve) => trackerServer.close(() => resolve()));
    }
  });

  it('Tracker 同步拒绝非 http(s) 地址与空列表', async () => {
    await expect(core.syncTrackers('ftp://tracker.example/list')).rejects.toMatchObject(
      { statusCode: 400 },
    );

    const emptyServer = http.createServer((_req, res) => {
      res.end('   \n  ');
    });
    await new Promise<void>((resolve) => {
      emptyServer.listen(0, '127.0.0.1', () => resolve());
    });
    const emptyPort = (emptyServer.address() as AddressInfo).port;
    try {
      await expect(
        core.syncTrackers(`http://127.0.0.1:${emptyPort}/empty.txt`),
      ).rejects.toMatchObject({ statusCode: 400 });
    } finally {
      await new Promise<void>((resolve) => emptyServer.close(() => resolve()));
    }
  });

  it('Tracker 同步网络失败返回 502', async () => {
    await expect(
      core.syncTrackers('http://127.0.0.1:1/trackers.txt'),
    ).rejects.toMatchObject({ statusCode: 502 });
  });

  it('历史记录使用 tellStopped 并复用分页参数', async () => {
    const history = await core.listHistory({
      status: 'all',
      offset: 2,
      limit: 5,
    });
    expect(history).toHaveLength(1);
    expect(history[0].gid).toBe('0123456789abcdef');
    const call = calls.find((item) => item.method === 'aria2.tellStopped');
    expect(call?.params).toEqual(['token:secret', 2, 5]);
  });

  it('配置历史存储后采集并持久化已停止任务', async () => {
    const memory = createMemoryHistory();
    const historyCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: memory.store,
      maxHistory: 10,
    });

    await historyCore.captureHistory();
    expect(memory.write).toHaveBeenCalled();
    expect(memory.current()).toHaveLength(1);
    expect(memory.current()[0].task.gid).toBe('0123456789abcdef');
    const call = calls.find((item) => item.method === 'aria2.tellStopped');
    expect(call?.params).toEqual(['token:secret', 0, 10]);
  });

  it('采集历史时先执行终态终结器并持久化插件路径', async () => {
    const memory = createMemoryHistory();
    const finalizer = jest.fn(
      async (task: TaskDto): Promise<TaskDto> => ({
        ...task,
        files: task.files.map((file, index) =>
          index === 0 ? { ...file, path: '/plugin/out/a.zip' } : file,
        ),
      }),
    );
    const historyCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: memory.store,
      maxHistory: 10,
      onTerminalTask: finalizer,
    });

    await historyCore.captureHistory();
    await historyCore.captureHistory();

    expect(finalizer).toHaveBeenCalledTimes(1);
    expect(memory.current()).toHaveLength(1);
    expect(memory.current()[0].task.files[0].path).toBe('/plugin/out/a.zip');
  });

  it('终态终结器异常时仍记录原始任务', async () => {
    const memory = createMemoryHistory();
    const finalizer = jest.fn(async () => {
      throw new Error('hook failed');
    });
    const historyCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: memory.store,
      maxHistory: 10,
      onTerminalTask: finalizer,
    });

    await historyCore.captureHistory();

    expect(memory.current()).toHaveLength(1);
    expect(memory.current()[0].task.files[0].path).toBe('/downloads/a.zip');
  });

  it('外部历史任务按 GID 合并去重', async () => {
    const memory = createMemoryHistory();
    const historyCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: memory.store,
      maxHistory: 10,
    });
    const base = mapAria2Task(rawTask);

    await historyCore.recordHistoryTask({
      ...base,
      status: 'error',
      errorMessage: 'first',
    });
    await historyCore.recordHistoryTask({
      ...base,
      status: 'complete',
      errorMessage: '',
    });

    expect(memory.current()).toHaveLength(1);
    expect(memory.current()[0].task.gid).toBe(base.gid);
    expect(memory.current()[0].task.status).toBe('complete');
  });

  it('历史存储更新同 GID 快照并保留首次采集时间', async () => {
    const initial: HistoryRecord[] = [
      {
        task: { ...mapAria2Task(rawTask), name: 'old.zip' },
        recordedAt: 1,
      },
    ];
    const memory = createMemoryHistory(initial);
    const historyCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: memory.store,
      maxHistory: 10,
    });

    const history = await historyCore.listHistory({
      status: 'all',
      offset: 0,
      limit: 10,
    });
    expect(history).toHaveLength(1);
    expect(history[0].name).toBe('a.zip');
    expect(memory.current()[0].recordedAt).toBe(1);
  });

  it('aria2 不可用时历史接口回退到持久化记录', async () => {
    const initial: HistoryRecord[] = [
      { task: mapAria2Task(rawTask), recordedAt: 1 },
    ];
    const memory = createMemoryHistory(initial);
    const offlineRpc = new Aria2RpcClient({
      url: 'http://127.0.0.1:1/jsonrpc',
      timeoutMs: 500,
    });
    const historyCore = new Aria2DownloadCore({
      rpc: offlineRpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: memory.store,
      maxHistory: 10,
    });

    const history = await historyCore.listHistory({
      status: 'all',
      offset: 0,
      limit: 10,
    });
    expect(history).toHaveLength(1);
    expect(history[0].gid).toBe('0123456789abcdef');
  });

  it('清理已停止任务时同步清空历史', async () => {
    const memory = createMemoryHistory([
      { task: mapAria2Task(rawTask), recordedAt: 1 },
    ]);
    const historyCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: memory.store,
      maxHistory: 10,
    });

    await historyCore.clearStopped();
    expect(memory.clear).toHaveBeenCalled();
  });

  it('删除已停止任务时同步删除历史', async () => {
    const memory = createMemoryHistory([
      { task: mapAria2Task(rawTask), recordedAt: 1 },
    ]);
    const historyCore = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['http', 'https', 'magnet'],
      maxTasksPerAdd: 5,
      historyStore: memory.store,
      maxHistory: 10,
    });

    await historyCore.removeTask('0000000000000000');
    expect(memory.remove).toHaveBeenCalledWith('0000000000000000');
  });

  it('附加请求头与 Cookie 合并到 aria2 选项', async () => {
    await core.addTasks({
      uris: ['https://example.com/a.zip'],
      headers: {
        Accept: 'application/zip',
        'X-Ignored': 'no',
        Authorization: 'Bearer token',
      },
      cookies: [
        { name: 'sid', value: 'abc' },
        { name: 'bad;name', value: 'x' },
      ],
      referrer: 'https://example.com/page',
      userAgent: 'Agent/1.0',
    });
    const call = calls.find((item) => item.method === 'aria2.addUri');
    expect(call?.params[2]).toEqual(
      expect.objectContaining({
        referer: 'https://example.com/page',
        'user-agent': 'Agent/1.0',
        header: [
          'Accept: application/zip',
          'Authorization: Bearer token',
          'Cookie: sid=abc',
        ],
      }),
    );
  });

});
