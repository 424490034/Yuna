import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

/** 下载夹具路由 */
export interface FixtureRoute {
  /** 响应内容 */
  body?: Buffer;
  /** HTTP 状态码 */
  status?: number;
  /** 每个分片字节数，设置后按分片慢速发送 */
  chunkBytes?: number;
  /** 分片间隔毫秒 */
  delayMs?: number;
}

/** 下载夹具服务 */
export interface FixtureServer {
  /** 服务根地址 */
  baseUrl: string;
  /** 累计请求路径 */
  requests: string[];
  /** 关闭服务 */
  close: () => Promise<void>;
}

/**
 * 启动本地下载夹具服务
 * @param routes 路径到响应的映射
 * @returns 夹具服务
 */
export const startDownloadFixture = async (
  routes: Record<string, FixtureRoute>,
): Promise<FixtureServer> => {
  const requests: string[] = [];
  const sockets = new Set<Socket>();
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    requests.push(pathname);

    const route = routes[pathname];
    if (!route) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    if (route.status && route.status >= 400) {
      res.statusCode = route.status;
      res.end('fixture error');
      return;
    }

    const body = route.body ?? Buffer.alloc(0);
    const range = req.headers.range;
    let start = 0;
    let status = 200;
    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (match) {
        start = Math.min(Number(match[1]), body.length);
        status = 206;
      }
    }
    const payload = body.subarray(start);
    res.statusCode = status;
    res.setHeader('accept-ranges', 'bytes');
    res.setHeader('content-length', String(payload.length));
    res.setHeader('content-type', 'application/octet-stream');
    if (status === 206) {
      res.setHeader(
        'content-range',
        `bytes ${start}-${Math.max(start, body.length - 1)}/${body.length}`,
      );
    }
    const chunkBytes = route.chunkBytes;
    const delayMs = route.delayMs;
    if (!chunkBytes || !delayMs) {
      res.end(payload);
      return;
    }

    let offset = 0;
    const sendChunk = (): void => {
      if (res.destroyed || res.writableEnded) {
        return;
      }
      if (offset >= payload.length) {
        res.end();
        return;
      }
      const chunk = payload.subarray(offset, offset + chunkBytes);
      offset += chunk.length;
      res.write(chunk);
      setTimeout(sendChunk, delayMs);
    };
    sendChunk();
  });

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) {
          socket.destroy();
        }
        server.close(() => resolve());
      }),
  };
};
