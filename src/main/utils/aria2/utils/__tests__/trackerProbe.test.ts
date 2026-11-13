import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  getTrackerProtocol,
  parseUdpConnectResponse,
  probeTracker,
  probeTrackers,
} from '../trackerProbe';

describe('getTrackerProtocol', () => {
  it('识别常见 Tracker 协议', () => {
    expect(getTrackerProtocol('https://a.example/announce')).toBe('https');
    expect(getTrackerProtocol('http://a.example/announce')).toBe('http');
    expect(getTrackerProtocol('udp://a.example:80/announce')).toBe('udp');
    expect(getTrackerProtocol('wss://a.example/announce')).toBe('other');
    expect(getTrackerProtocol('not-a-url')).toBe('other');
  });
});

describe('parseUdpConnectResponse', () => {
  it('校验动作与事务标识', () => {
    const buffer = Buffer.alloc(16);
    buffer.writeUInt32BE(0, 0);
    buffer.writeUInt32BE(42, 4);

    expect(parseUdpConnectResponse(buffer, 42)).toEqual({
      ok: true,
      error: '',
    });
    expect(parseUdpConnectResponse(buffer, 7).ok).toBe(false);
    expect(parseUdpConnectResponse(buffer.subarray(0, 8), 42).ok).toBe(false);
  });
});

describe('probeTracker', () => {
  let server: Server | undefined;

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      if (!server) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
    server = undefined;
  });

  it('HTTP Tracker 返回状态码即视为可达', async () => {
    server = createServer((_request, response) => {
      response.statusCode = 404;
      response.end('missing');
    });
    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => resolve());
    });
    const { port } = server.address() as AddressInfo;

    const result = await probeTracker(
      `http://127.0.0.1:${port}/announce`,
      2000,
    );

    expect(result.reachable).toBe(true);
    expect(result.statusCode).toBe(404);
    expect(result.protocol).toBe('http');
  });

  it('不支持的协议直接返回失败', async () => {
    const result = await probeTracker('wss://a.example/announce');

    expect(result.reachable).toBe(false);
    expect(result.protocol).toBe('other');
  });

  it('批量探测会去重并保持数量', async () => {
    const results = await probeTrackers(
      ['wss://a.example', 'wss://a.example', 'wss://b.example'],
      { concurrency: 2 },
    );

    expect(results).toHaveLength(2);
    expect(results.map((item) => item.url)).toEqual([
      'wss://a.example',
      'wss://b.example',
    ]);
  });
});
