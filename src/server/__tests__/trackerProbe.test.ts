/**
 * @jest-environment node
 */
import dgram from 'node:dgram';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { probeTrackers } from '../core/tracker';

/**
 * 启动 HTTP 服务
 * @param handler 请求处理
 * @returns 服务与端口
 */
const startHttp = async (
  handler: http.RequestListener,
): Promise<{ server: http.Server; port: number }> => {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return { server, port: (server.address() as AddressInfo).port };
};

/**
 * 关闭 HTTP 服务
 * @param server 服务
 */
const closeHttp = (server: http.Server): Promise<void> =>
  new Promise<void>((resolve) => server.close(() => resolve()));

/**
 * 启动 UDP 服务
 * @param respond 是否响应连接请求
 * @returns 套接字与端口
 */
const startUdp = async (
  respond: boolean,
): Promise<{ socket: dgram.Socket; port: number }> => {
  const socket = dgram.createSocket('udp4');
  socket.on('message', (message, info) => {
    if (!respond || message.length < 16) {
      return;
    }
    const transactionId = message.readUInt32BE(12);
    const reply = Buffer.alloc(16);
    reply.writeUInt32BE(0, 0);
    reply.writeUInt32BE(transactionId, 4);
    reply.writeBigUInt64BE(0x1122334455667788n, 8);
    socket.send(reply, info.port, info.address);
  });
  await new Promise<void>((resolve) => {
    socket.bind(0, '127.0.0.1', () => resolve());
  });
  return { socket, port: socket.address().port };
};

/**
 * 关闭 UDP 服务
 * @param socket 套接字
 */
const closeUdp = (socket: dgram.Socket): Promise<void> =>
  new Promise<void>((resolve) => socket.close(() => resolve()));

describe('tracker probe', () => {
  it('HTTP Tracker 可达时记录状态与耗时', async () => {
    const { server, port } = await startHttp((_req, res) => {
      res.statusCode = 200;
      res.end('ok');
    });
    try {
      const [result] = await probeTrackers([
        `http://127.0.0.1:${port}/announce`,
      ]);
      expect(result.reachable).toBe(true);
      expect(result.status).toBe(200);
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
      expect(result.error).toBe('');
    } finally {
      await closeHttp(server);
    }
  });

  it('HTTP Tracker 5xx 视为不可达', async () => {
    const { server, port } = await startHttp((_req, res) => {
      res.statusCode = 503;
      res.end('busy');
    });
    try {
      const [result] = await probeTrackers(
        [`http://127.0.0.1:${port}/announce`],
        { timeoutMs: 1000 },
      );
      expect(result.reachable).toBe(false);
      expect(result.status).toBe(503);
      expect(result.error).toContain('503');
    } finally {
      await closeHttp(server);
    }
  });

  it('HTTP Tracker 超时不会挂起', async () => {
    const { server, port } = await startHttp((_req, res) => {
      setTimeout(() => {
        res.end('late');
      }, 300);
    });
    try {
      const [result] = await probeTrackers(
        [`http://127.0.0.1:${port}/announce`],
        { timeoutMs: 100 },
      );
      expect(result.reachable).toBe(false);
      expect(result.error).toContain('超时');
    } finally {
      await closeHttp(server);
    }
  });

  it('HTTP Tracker 跟随合法重定向', async () => {
    const target = await startHttp((_req, res) => {
      res.statusCode = 200;
      res.end('ok');
    });
    const source = await startHttp((_req, res) => {
      res.statusCode = 302;
      res.setHeader(
        'location',
        `http://127.0.0.1:${target.port}/announce`,
      );
      res.end();
    });
    try {
      const [result] = await probeTrackers([
        `http://127.0.0.1:${source.port}/announce`,
      ]);
      expect(result.reachable).toBe(true);
      expect(result.status).toBe(200);
    } finally {
      await closeHttp(source.server);
      await closeHttp(target.server);
    }
  });

  it('UDP Tracker 连接成功后记录耗时', async () => {
    const { socket, port } = await startUdp(true);
    try {
      const [result] = await probeTrackers([
        `udp://127.0.0.1:${port}/announce`,
      ]);
      expect(result.transport).toBe('udp');
      expect(result.reachable).toBe(true);
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    } finally {
      await closeUdp(socket);
    }
  });

  it('UDP Tracker 无响应时超时返回失败', async () => {
    const { socket, port } = await startUdp(false);
    try {
      const [result] = await probeTrackers(
        [`udp://127.0.0.1:${port}/announce`],
        { timeoutMs: 100 },
      );
      expect(result.reachable).toBe(false);
      expect(result.error).toContain('超时');
    } finally {
      await closeUdp(socket);
    }
  });

  it('批量探测去重并拒绝非法协议', async () => {
    const results = await probeTrackers([
      'ftp://tracker.example/announce',
      'ftp://tracker.example/announce',
    ]);
    expect(results).toHaveLength(1);
    expect(results[0].reachable).toBe(false);
    expect(results[0].error).toContain('协议');
  });
});
