import { createServer, request as httpRequest, Server } from 'node:http';
import { connect, createServer as createTcpServer, Server as TcpServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import Socks5Bridge, {
  isSocks5ProxyUrl,
  parseSocks5ProxyUrl,
} from '../Socks5Bridge';

/**
 * 构造代理认证头
 * @param proxyUrl 本地代理地址
 * @returns 认证头
 */
const createAuthHeader = (proxyUrl: string): string => {
  const url = new URL(proxyUrl);
  const raw = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
  return `Basic ${Buffer.from(raw).toString('base64')}`;
};

/**
 * 创建最小 SOCKS5 服务
 * @returns 服务与端口
 */
const createMockSocksServer = async (): Promise<{
  server: TcpServer;
  port: number;
}> => {
  const server = createTcpServer((socket) => {
    socket.once('data', (greeting) => {
      if (greeting[0] !== 0x05) {
        socket.destroy();
        return;
      }
      socket.write(Buffer.from([0x05, 0x00]));
      socket.once('data', (request) => {
        const addressType = request[3];
        let host = '';
        let offset = 4;
        if (addressType === 0x01) {
          host = `${request[4]}.${request[5]}.${request[6]}.${request[7]}`;
          offset = 8;
        } else if (addressType === 0x03) {
          const length = request[4];
          host = request.subarray(5, 5 + length).toString('utf8');
          offset = 5 + length;
        }
        const port = request.readUInt16BE(offset);
        const upstream = connect(port, host, () => {
          socket.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          socket.pipe(upstream).pipe(socket);
        });
        upstream.on('error', () => socket.destroy());
      });
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return { server, port: (server.address() as AddressInfo).port };
};

/**
 * 创建 HTTP 目标服务
 * @returns 服务与端口
 */
const createTargetServer = async (): Promise<{ server: Server; port: number }> => {
  const server = createServer((_request, response) => {
    response.statusCode = 200;
    response.end('bridge-ok');
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return { server, port: (server.address() as AddressInfo).port };
};

describe('parseSocks5ProxyUrl', () => {
  it('解析地址与认证信息', () => {
    expect(parseSocks5ProxyUrl('socks5://user:pass@127.0.0.1:1080')).toEqual({
      host: '127.0.0.1',
      port: 1080,
      username: 'user',
      password: 'pass',
    });
    expect(parseSocks5ProxyUrl('http://127.0.0.1:1080')).toBeNull();
    expect(isSocks5ProxyUrl('socks5h://127.0.0.1:1080')).toBe(true);
  });
});

describe('Socks5Bridge', () => {
  let socksServer: TcpServer | undefined;
  let targetServer: Server | undefined;
  let bridge: Socks5Bridge | undefined;

  afterEach(async () => {
    await bridge?.stop();
    bridge = undefined;
    await new Promise<void>((resolve) => {
      if (!socksServer) {
        resolve();
        return;
      }
      socksServer.close(() => resolve());
    });
    socksServer = undefined;
    await new Promise<void>((resolve) => {
      if (!targetServer) {
        resolve();
        return;
      }
      targetServer.close(() => resolve());
    });
    targetServer = undefined;
  });

  it('通过本地 HTTP 代理转发普通请求', async () => {
    const socks = await createMockSocksServer();
    socksServer = socks.server;
    const target = await createTargetServer();
    targetServer = target.server;
    bridge = new Socks5Bridge();
    const proxyUrl = await bridge.start(
      `socks5://127.0.0.1:${socks.port}`,
    );
    const proxyPort = Number(new URL(proxyUrl).port);

    const body = await new Promise<string>((resolve, reject) => {
      const request = httpRequest(
        {
          host: '127.0.0.1',
          port: proxyPort,
          method: 'GET',
          path: `http://127.0.0.1:${target.port}/hello`,
          headers: {
            host: `127.0.0.1:${target.port}`,
            'proxy-authorization': createAuthHeader(proxyUrl),
          },
        },
        (response) => {
          let data = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            data += chunk;
          });
          response.on('end', () => resolve(data));
        },
      );
      request.on('error', reject);
      request.end();
    });

    expect(body).toBe('bridge-ok');
  });

  it('通过 CONNECT 建立隧道', async () => {
    const socks = await createMockSocksServer();
    socksServer = socks.server;
    const target = await createTargetServer();
    targetServer = target.server;
    bridge = new Socks5Bridge();
    const proxyUrl = await bridge.start(
      `socks5://127.0.0.1:${socks.port}`,
    );
    const proxyPort = Number(new URL(proxyUrl).port);

    const response = await new Promise<string>((resolve, reject) => {
      const socket = connect(proxyPort, '127.0.0.1', () => {
        socket.write(
          `CONNECT 127.0.0.1:${target.port} HTTP/1.1\r\nHost: 127.0.0.1:${target.port}\r\nProxy-Authorization: ${createAuthHeader(proxyUrl)}\r\n\r\n`,
        );
      });
      let data = '';
      let requestSent = false;
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => {
        data += chunk;
        if (!requestSent && data.includes('200 Connection Established')) {
          requestSent = true;
          socket.write(
            `GET / HTTP/1.1\r\nHost: 127.0.0.1:${target.port}\r\nConnection: close\r\n\r\n`,
          );
        }
        if (data.includes('bridge-ok')) {
          socket.end();
        }
      });
      socket.on('end', () => resolve(data));
      socket.on('error', reject);
    });

    expect(response).toContain('200 Connection Established');
    expect(response).toContain('bridge-ok');
  });

  it('拒绝未携带本地认证的连接', async () => {
    const socks = await createMockSocksServer();
    socksServer = socks.server;
    bridge = new Socks5Bridge();
    const proxyUrl = await bridge.start(
      `socks5://127.0.0.1:${socks.port}`,
    );
    const proxyPort = Number(new URL(proxyUrl).port);

    const response = await new Promise<string>((resolve, reject) => {
      const socket = connect(proxyPort, '127.0.0.1', () => {
        socket.write(
          'CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n',
        );
      });
      let data = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => {
        data += chunk;
      });
      socket.on('end', () => resolve(data));
      socket.on('error', reject);
    });

    expect(response).toContain('407 Proxy Authentication Required');
  });

  it('切换上游时保持本地端口稳定', async () => {
    const first = await createMockSocksServer();
    socksServer = first.server;
    const second = await createMockSocksServer();
    bridge = new Socks5Bridge();
    const firstUrl = await bridge.start(
      `socks5://127.0.0.1:${first.port}`,
    );
    const secondUrl = await bridge.start(
      `socks5://127.0.0.1:${second.port}`,
    );
    expect(new URL(secondUrl).port).toBe(new URL(firstUrl).port);
    expect(bridge.getStatus().upstream).toBe(`127.0.0.1:${second.port}`);
    await new Promise<void>((resolve) => {
      second.server.close(() => resolve());
    });
  });

  it('上游连接失败时记录可读错误状态', async () => {
    bridge = new Socks5Bridge();
    const proxyUrl = await bridge.start('socks5://127.0.0.1:1');
    const proxyPort = Number(new URL(proxyUrl).port);

    await new Promise<void>((resolve, reject) => {
      const socket = connect(proxyPort, '127.0.0.1', () => {
        socket.write(
          `CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\nProxy-Authorization: ${createAuthHeader(proxyUrl)}\r\n\r\n`,
        );
      });
      let data = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => {
        data += chunk;
      });
      socket.on('end', () => {
        expect(data).toContain('502 Bad Gateway');
        resolve();
      });
      socket.on('error', reject);
    });

    expect(bridge.getStatus().lastError.length).toBeGreaterThan(0);
  });
});
