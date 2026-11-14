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
import type { Aria2TaskRaw } from '../core/taskMapper';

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
      if (
        payload.method === 'aria2.tellWaiting' ||
        payload.method === 'aria2.tellStopped'
      ) {
        respond({ result: [] });
        return;
      }
      if (payload.method === 'aria2.addUri') {
        respond({ result: 'fedcba9876543210' });
        return;
      }
      if (payload.method === 'aria2.forceRemove') {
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
      respond({ error: { code: 1, message: 'unknown method' } });
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return { server, port, calls };
};

describe('aria2 download core', () => {
  let root = '';
  let rpcServer: http.Server | null = null;
  let core: Aria2DownloadCore;
  let calls: RpcCall[] = [];

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-core-'));
    const fake = await createRpcServer();
    rpcServer = fake.server;
    calls = fake.calls;
    const rpc = new Aria2RpcClient({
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

  it('引擎信息在 RPC 可用时返回版本', async () => {
    const info = await core.engineInfo();
    expect(info.reachable).toBe(true);
    expect(info.version).toBe('1.37.0');
  });
});
