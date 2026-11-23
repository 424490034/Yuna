/**
 * @jest-environment node
 */
// info Browser Relay 端点测试：动态发现优先、旧固定端口回退与启动端口降级

import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import {
  resolveRelayEndpointTargets,
  selectReachableRelayEndpoint,
  startRelayWithFallback,
} from '../endpoint';
import { resolveRelayDiscoveryPath, writeRelayDiscovery } from '../nativeHost';

/** 启动返回固定响应的 HTTP 服务 */
async function startVersionServer(status: number): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer((_request, response) => {
    response.statusCode = status;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ ompRelayVersion: '19.0.0' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    port: address.port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** 写入一条可用的发现文件 */
async function writeDiscovery(sharedDir: string, port: number, token = 'token-e2e'): Promise<void> {
  await writeRelayDiscovery({
    targetPath: resolveRelayDiscoveryPath(sharedDir),
    port,
    token,
    pid: process.pid,
  });
}

describe('Browser Relay 端点选择', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-relay-endpoint-'));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('发现文件可用时优先返回动态端点并保留旧端口回退', async () => {
    const server = await startVersionServer(503);
    try {
      await writeDiscovery(tempRoot, server.port);
      const targets = await resolveRelayEndpointTargets({
        discoveryPath: resolveRelayDiscoveryPath(tempRoot),
        legacyUrl: 'http://127.0.0.1:9224',
      });
      expect(targets).toHaveLength(2);
      expect(targets[0]).toMatchObject({
        port: server.port,
        transport: 'native',
        url: `http://127.0.0.1:${server.port}`,
        token: 'token-e2e',
      });
      expect(targets[1]).toMatchObject({
        port: 9224,
        transport: 'legacy-websocket',
        url: 'http://127.0.0.1:9224',
      });
    } finally {
      await server.close();
    }
  });

  it('发现文件缺失时只保留旧固定端口', async () => {
    const targets = await resolveRelayEndpointTargets({
      discoveryPath: resolveRelayDiscoveryPath(tempRoot),
      legacyUrl: 'http://127.0.0.1:9224',
    });
    expect(targets).toEqual([
      { port: 9224, transport: 'legacy-websocket', url: 'http://127.0.0.1:9224' },
    ]);
  });

  it('动态端点不可达时自动选择仍存活的旧固定端口', async () => {
    const dead = await startVersionServer(503);
    const deadPort = dead.port;
    await dead.close();
    const legacy = await startVersionServer(503);
    try {
      await writeDiscovery(tempRoot, deadPort);
      const targets = await resolveRelayEndpointTargets({
        discoveryPath: resolveRelayDiscoveryPath(tempRoot),
        legacyUrl: `http://127.0.0.1:${legacy.port}`,
      });
      const selected = await selectReachableRelayEndpoint({ targets, timeoutMs: 500 });
      expect(selected?.target.transport).toBe('legacy-websocket');
      expect(selected?.response.status).toBe(503);
    } finally {
      await legacy.close();
    }
  });

  it('动态端点可达时选择发现端点', async () => {
    const dynamic = await startVersionServer(200);
    const legacy = await startVersionServer(503);
    try {
      await writeDiscovery(tempRoot, dynamic.port);
      const targets = await resolveRelayEndpointTargets({
        discoveryPath: resolveRelayDiscoveryPath(tempRoot),
        legacyUrl: `http://127.0.0.1:${legacy.port}`,
      });
      const selected = await selectReachableRelayEndpoint({ targets, timeoutMs: 500 });
      expect(selected?.target.transport).toBe('native');
      expect(selected?.target.port).toBe(dynamic.port);
      expect(selected?.response.status).toBe(200);
    } finally {
      await dynamic.close();
      await legacy.close();
    }
  });
});

describe('Browser Relay 启动回退', () => {
  it('动态端口启动成功后不再占用旧端口', async () => {
    const ports: number[] = [];
    const started = await startRelayWithFallback({
      legacyPort: 9224,
      start: async (port) => {
        ports.push(port);
        return { port: 43210, stop: () => undefined };
      },
    });
    expect(ports).toEqual([0]);
    expect(started).toMatchObject({ port: 43210, transport: 'native' });
  });

  it('动态端口等于旧端口时只启动旧端口并标记旧通道', async () => {
    const ports: number[] = [];
    const started = await startRelayWithFallback({
      legacyPort: 9224,
      dynamicPort: 9224,
      start: async (port) => {
        ports.push(port);
        return { port, stop: () => undefined };
      },
    });
    expect(ports).toEqual([9224]);
    expect(started.transport).toBe('legacy-websocket');
  });

  it('动态端口失败时回退旧固定端口', async () => {
    const ports: number[] = [];
    const started = await startRelayWithFallback({
      legacyPort: 9224,
      start: async (port) => {
        ports.push(port);
        if (port === 0) {
          throw new Error('dynamic port failed');
        }
        return { port, stop: () => undefined };
      },
    });
    expect(ports).toEqual([0, 9224]);
    expect(started).toMatchObject({ port: 9224, transport: 'legacy-websocket' });
  });

  it('动态与旧端口都失败时抛出合并错误', async () => {
    await expect(
      startRelayWithFallback({
        legacyPort: 9224,
        start: async () => {
          throw new Error('listen failed');
        },
      }),
    ).rejects.toThrow(/0: listen failed[\s\S]*9224: listen failed/);
  });
});
