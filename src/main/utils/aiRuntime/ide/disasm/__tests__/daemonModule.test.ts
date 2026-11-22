/**
 * @jest-environment node
 */
// info disasm daemon 模块：单位启停、租约空闲与换届恢复

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DaemonEvent } from '../../services/daemon/unified/protocol';
import { openDaemonStore } from '../../services/daemon/unified/store';
import type { UnitConnection } from '../../services/daemon/unified/unitEntry';
import { UnitTable } from '../../services/daemon/unified/unitTable';
import { disasmDaemonModule, DISASM_MODULE_KIND } from '../daemonModule';

// info 测试连接
function makeConnection(): UnitConnection {
  return {
    client: { connectionId: 'dsm-test', pid: process.pid, build: 'test' },
    closed: false,
    send: (_event: DaemonEvent) => undefined,
  };
}

// info 等待条件成立
async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('condition not met before timeout');
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
}

// info 单位参数：显式关闭后端，避免测试依赖本机反汇编工具
function unitParams(dir: string): Record<string, unknown> {
  return { settings: { backend: 'none' }, storeRoot: dir, cwd: dir, idleCloseMs: 0 };
}

// info 构造单位表
function makeTable(dir: string, resumed: boolean): { table: UnitTable; store: ReturnType<typeof openDaemonStore> } {
  const store = openDaemonStore(dir);
  const table = new UnitTable({
    dir,
    store,
    modules: [disasmDaemonModule],
    resumed,
    onLivenessChange: () => undefined,
  });
  return { table, store };
}

describe('disasm daemon module', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dsm-module-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // info 打开单位并分发 dsm 动作
  it('打开单位后可调用 status 与 prelude', async () => {
    const { table, store } = makeTable(dir, false);
    await table.start();
    const connection = makeConnection();
    try {
      const opened = await table.open(connection, {
        kind: DISASM_MODULE_KIND,
        scope: { kind: 'global' },
        key: 'dsm-1',
        params: unitParams(dir),
        awaitReady: true,
      });
      expect(opened.created).toBe(true);
      expect(opened.unit.state).toBe('ready');
      const status = await table.call(connection, {
        op: 'call',
        module: DISASM_MODULE_KIND,
        method: 'status',
        unit: opened.unit.id,
      });
      const statusResult = status.result as { backend?: unknown; openCount?: unknown };
      expect(statusResult.backend).toBeNull();
      expect(statusResult.openCount).toBe(0);
      const prelude = await table.call(connection, {
        op: 'call',
        module: DISASM_MODULE_KIND,
        method: 'prelude',
        unit: opened.unit.id,
      });
      const preludeResult = prelude.result as { javascript?: unknown };
      expect(String(preludeResult.javascript)).toContain('scope.dsm');
    } finally {
      await table.shutdown(true);
      store.close();
    }
  });

  // info 释放租约后按空闲策略停止单位
  it('释放租约后空闲停止单位', async () => {
    const { table, store } = makeTable(dir, false);
    await table.start();
    const connection = makeConnection();
    try {
      const opened = await table.open(connection, {
        kind: DISASM_MODULE_KIND,
        scope: { kind: 'global' },
        key: 'dsm-idle',
        params: unitParams(dir),
        policy: { hold: 'leases', idleMs: 50 },
        awaitReady: true,
      });
      if (!opened.lease) throw new Error('expected lease');
      await table.release(connection, opened.lease);
      await waitFor(
        () => table.list({ op: 'list' }).units[0]?.state === 'exited',
      );
    } finally {
      await table.shutdown(true);
      store.close();
    }
  });

  // info 换届后从快照重建单位
  it('resume 时从快照恢复单位', async () => {
    const first = makeTable(dir, false);
    await first.table.start();
    const connection = makeConnection();
    const opened = await first.table.open(connection, {
      kind: DISASM_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'dsm-restore',
      params: unitParams(dir),
      awaitReady: true,
    });
    expect(opened.unit.state).toBe('ready');
    first.store.close();

    const second = makeTable(dir, true);
    await second.table.start();
    try {
      const restored = second.table.list({ op: 'list' }).units.find((unit) => unit.key === 'dsm-restore');
      expect(restored?.state).toBe('ready');
      const prelude = await second.table.call(connection, {
        op: 'call',
        module: DISASM_MODULE_KIND,
        method: 'prelude',
        unit: { kind: DISASM_MODULE_KIND, scope: { kind: 'global' }, key: 'dsm-restore' },
      });
      const result = prelude.result as { python?: unknown };
      expect(String(result.python)).toContain('dsm');
    } finally {
      await second.table.shutdown(true);
      second.store.close();
      await first.table.shutdown(true);
    }
  });
});
