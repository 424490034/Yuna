/**
 * @jest-environment node
 */
// info browser daemon 模块：单位启停、策略与 call 分发（不启动真实浏览器）

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DaemonEvent } from '../../services/daemon/unified/protocol';
import { openDaemonStore } from '../../services/daemon/unified/store';
import type { UnitConnection } from '../../services/daemon/unified/unitEntry';
import { UnitTable } from '../../services/daemon/unified/unitTable';
import {
  browserRelayDaemonModule,
  BROWSER_RELAY_MODULE_KIND,
} from '../browserRelayDaemonModule';

// info 测试连接
function makeConnection(): UnitConnection {
  return {
    client: { connectionId: 'browser-test', pid: process.pid, build: 'test' },
    closed: false,
    send: (_event: DaemonEvent) => undefined,
  };
}

describe('browser relay daemon module', () => {
  let dir: string;
  let item: { table: UnitTable; store: ReturnType<typeof openDaemonStore> };

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-browser-module-'));
    const store = openDaemonStore(dir);
    const table = new UnitTable({
      dir,
      store,
      modules: [browserRelayDaemonModule],
      resumed: false,
      onLivenessChange: () => undefined,
    });
    await table.start();
    item = { table, store };
  });

  afterEach(async () => {
    await item.table.shutdown(true);
    item.store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // info 策略按参数生效
  it('policy 返回租约与空闲配置', () => {
    expect(browserRelayDaemonModule.policy({ idleMs: 100 })).toMatchObject({
      hold: 'leases',
      idleMs: 100,
      onIdle: 'stop',
    });
  });

  // info 打开单位后查询 status，再停止
  it('打开单位后 status 为未启动并停止', async () => {
    const connection = makeConnection();
    const opened = await item.table.open(connection, {
      kind: BROWSER_RELAY_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'browser-1',
      params: { idleMs: 0 },
      awaitReady: true,
    });
    expect(opened.created).toBe(true);
    expect(opened.unit.state).toBe('ready');
    const status = await item.table.call(connection, {
      op: 'call',
      module: BROWSER_RELAY_MODULE_KIND,
      method: 'status',
      unit: opened.unit.id,
    });
    expect(status.result).toBeNull();
    await item.table.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 1000 });
    expect(item.table.list({ op: 'list' }).units[0]?.state).toBe('exited');
  });

  // info 无单位时拒绝 call
  it('无单位时拒绝 call', async () => {
    const connection = makeConnection();
    await expect(
      item.table.call(connection, {
        op: 'call',
        module: BROWSER_RELAY_MODULE_KIND,
        method: 'status',
      }),
    ).rejects.toThrow('browser unit');
  });
});
