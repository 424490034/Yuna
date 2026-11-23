/**
 * @jest-environment node
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Aria2RpcClient, Aria2RpcError } from '../core/aria2RpcClient';

/** RPC 调用记录 */
interface RpcCall {
  /** 方法名 */
  method: string;
  /** 参数 */
  params: unknown[];
}

/**
 * 创建回显 RPC 服务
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
      const result =
        payload.method === 'aria2.addMetalink'
          ? ['gid-1', 'gid-2']
          : payload.method === 'aria2.changePosition'
            ? 2
            : payload.method === 'aria2.getFiles'
              ? [{ index: '1', path: '/downloads/a.zip' }]
              : payload.method === 'aria2.getOption'
                ? { 'select-file': '1' }
                : payload.method === 'aria2.getUris'
                  ? [{ uri: 'https://example.com/a.zip', status: 'used' }]
                  : payload.method === 'system.multicall'
                    ? [['gid-1'], ['gid-2']]
                    : 'gid-1';
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({ jsonrpc: '2.0', id: payload.id, result }),
      );
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return { server, port, calls };
};

describe('aria2 RPC client torrent and batch methods', () => {
  let server: http.Server | null = null;
  let client: Aria2RpcClient;
  let calls: RpcCall[] = [];

  beforeEach(async () => {
    const fake = await createRpcServer();
    server = fake.server;
    calls = fake.calls;
    client = new Aria2RpcClient({
      url: `http://127.0.0.1:${fake.port}/jsonrpc`,
      secret: 'secret',
      timeoutMs: 2000,
    });
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
  });

  it('调用 addTorrent 与 addMetalink', async () => {
    expect(
      await client.addTorrent('dG9ycmVudA==', ['https://example.com/web'], {
        dir: '/downloads',
      }),
    ).toBe('gid-1');
    expect(
      await client.addMetalink('bWV0YWxpbms=', { dir: '/downloads' }),
    ).toEqual(['gid-1', 'gid-2']);

    expect(calls[0]).toEqual({
      method: 'aria2.addTorrent',
      params: [
        'token:secret',
        'dG9ycmVudA==',
        ['https://example.com/web'],
        { dir: '/downloads' },
      ],
    });
    expect(calls[1]).toEqual({
      method: 'aria2.addMetalink',
      params: ['token:secret', 'bWV0YWxpbms=', { dir: '/downloads' }],
    });
  });

  it('调用 changePosition、getFiles、getOption 与 getUris', async () => {
    expect(await client.changePosition('gid-1', -1, 'POS_CUR')).toBe(2);
    expect(await client.getFiles('gid-1')).toEqual([
      { index: '1', path: '/downloads/a.zip' },
    ]);
    expect(await client.getOption('gid-1')).toEqual({ 'select-file': '1' });
    expect(await client.getUris('gid-1')).toEqual([
      { uri: 'https://example.com/a.zip', status: 'used' },
    ]);

    expect(calls[0]).toEqual({
      method: 'aria2.changePosition',
      params: ['token:secret', 'gid-1', -1, 'POS_CUR'],
    });
    expect(calls[1].method).toBe('aria2.getFiles');
    expect(calls[2].method).toBe('aria2.getOption');
    expect(calls[3].method).toBe('aria2.getUris');
  });

  it('解析 HTTP 400 响应中的 JSON-RPC 错误体', async () => {
    const errorServer = http.createServer((_req, res) => {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 'error',
          error: { code: 1, message: 'GID 0123456789abcdef is not found' },
        }),
      );
    });
    await new Promise<void>((resolve) => {
      errorServer.listen(0, '127.0.0.1', () => resolve());
    });
    const port = (errorServer.address() as AddressInfo).port;
    const client = new Aria2RpcClient({
      url: `http://127.0.0.1:${port}/jsonrpc`,
      secret: 'secret',
      timeoutMs: 2000,
    });

    try {
      await expect(client.tellStatus('0123456789abcdef')).rejects.toBeInstanceOf(
        Aria2RpcError,
      );
      await expect(client.tellStatus('0123456789abcdef')).rejects.toMatchObject({
        code: 1,
        message: 'GID 0123456789abcdef is not found',
      });
    } finally {
      await new Promise<void>((resolve) => errorServer.close(() => resolve()));
    }
  });

  it('通过 system.multicall 批量调用', async () => {
    const result = await client.multicall([
      ['aria2.tellActive'],
      ['aria2.tellWaiting', 0, 10],
    ]);
    expect(result).toEqual([['gid-1'], ['gid-2']]);
    expect(calls[0]).toEqual({
      method: 'system.multicall',
      params: [
        'token:secret',
        [
          ['aria2.tellActive'],
          ['aria2.tellWaiting', 0, 10],
        ],
      ],
    });
  });
});
