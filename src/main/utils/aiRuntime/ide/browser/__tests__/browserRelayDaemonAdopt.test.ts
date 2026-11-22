/**
 * @jest-environment node
 */
// info browser daemon 模块接管测试：发现文件指向的外部 relay 存活时直接接管，不重复启动

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

import type { DaemonEvent } from '../../services/daemon/unified/protocol';
import { openDaemonStore } from '../../services/daemon/unified/store';
import type { UnitConnection } from '../../services/daemon/unified/unitEntry';
import { UnitTable } from '../../services/daemon/unified/unitTable';
import { resolveRelayDiscoveryPath, writeRelayDiscovery } from '../v2/nativeHost';
import {
  browserRelayDaemonModule,
  BROWSER_RELAY_MODULE_KIND,
} from '../browserRelayDaemonModule';

/** 测试连接 */
function makeConnection(): UnitConnection {
  return {
    client: { connectionId: 'browser-adopt', pid: process.pid, build: 'test' },
    closed: false,
    send: (_event: DaemonEvent) => undefined,
  };
}

/** 启动等待扩展连接的 relay HTTP 端点 */
async function startRelayEndpoint(): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer((_request, response) => {
    response.statusCode = 503;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ error: 'relay extension is not connected' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    port: address.port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('browser relay daemon 接管', () => {
  let dir = '';
  let sharedDir = '';
  let table: UnitTable | null = null;
  let store: ReturnType<typeof openDaemonStore> | null = null;
  let previousSharedDir: string | undefined;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-browser-adopt-'));
    sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-browser-shared-'));
    previousSharedDir = process.env.YUNA_USER_DATA_DIR;
    process.env.YUNA_USER_DATA_DIR = sharedDir;
    store = openDaemonStore(dir);
    table = new UnitTable({
      dir,
      store,
      modules: [browserRelayDaemonModule],
      resumed: false,
      onLivenessChange: () => undefined,
    });
    await table.start();
  });

  afterEach(async () => {
    await table?.shutdown(true);
    store?.close();
    if (previousSharedDir === undefined) {
      delete process.env.YUNA_USER_DATA_DIR;
    } else {
      process.env.YUNA_USER_DATA_DIR = previousSharedDir;
    }
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(sharedDir, { recursive: true, force: true });
  });

  it('发现端点存活时接管已有 relay 并保持等待扩展状态', async () => {
    const endpoint = await startRelayEndpoint();
    try {
      await writeRelayDiscovery({
        targetPath: resolveRelayDiscoveryPath(sharedDir),
        port: endpoint.port,
        token: 'adopt-token',
        pid: process.pid,
      });
      const current = table;
      if (!current) {
        throw new Error('daemon 表未初始化');
      }
      const connection = makeConnection();
      const opened = await current.open(connection, {
        kind: BROWSER_RELAY_MODULE_KIND,
        scope: { kind: 'global' },
        key: 'browser-adopt-1',
        params: {
          idleMs: 0,
          options: { connectWaitMs: 20, pollIntervalMs: 0 },
        },
        awaitReady: true,
      });
      const result = await current.call(connection, {
        op: 'call',
        module: BROWSER_RELAY_MODULE_KIND,
        method: 'ensure',
        unit: opened.unit.id,
      });
      expect(result.result).toMatchObject({
        running: true,
        connected: false,
        status: 'awaiting-extension',
        source: 'adopted',
        adopted: true,
      });
      await current.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 1000 });
    } finally {
      await endpoint.close();
    }
  });
});
