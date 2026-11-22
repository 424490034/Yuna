/**
 * @jest-environment node
 */
// info 模块注册表：五个内建模块并集注册，且核心可统一启停

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { AGENT_MESH_KIND, AGENT_MESH_ROOM_KEY } from '../../../../irc/meshProtocolCore';
import { SPEECH_MODULE_KIND } from '../../../../voice/speechFrames';
import { BROWSER_RELAY_MODULE_KIND } from '../../../../browser/browserRelayDaemonModule';
import { DISASM_MODULE_KIND } from '../../../../disasm/daemonModule';
import { MCP_MODULE_KIND } from '../../../../../mcp/host/contract';
import type { DaemonEvent } from '../protocol';
import { openDaemonStore } from '../store';
import type { UnitConnection } from '../unitEntry';
import { UnitTable } from '../unitTable';
import { DAEMON_MODULES } from '../modules';

// info 进程环境转为字符串字典
function stringEnv(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    const value = process.env[key];
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

// info 测试连接
function makeConnection(): UnitConnection {
  return {
    client: { connectionId: 'registry-test', pid: process.pid, build: 'test' },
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

// info 进程是否存活
function isAlive(pid: number | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('daemon module registry', () => {
  let dir: string;
  let store: ReturnType<typeof openDaemonStore>;
  let table: UnitTable;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-registry-'));
    store = openDaemonStore(dir);
    table = new UnitTable({
      dir,
      store,
      modules: DAEMON_MODULES,
      resumed: false,
      onLivenessChange: () => undefined,
    });
    await table.start();
  });

  afterEach(async () => {
    await table.shutdown(true);
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // info 注册表并集包含全部模块且无重复
  it('注册表包含五个模块且无重复', () => {
    const kinds = DAEMON_MODULES.map((module) => module.kind);
    expect(new Set(kinds)).toEqual(
      new Set([
        AGENT_MESH_KIND,
        BROWSER_RELAY_MODULE_KIND,
        DISASM_MODULE_KIND,
        MCP_MODULE_KIND,
        SPEECH_MODULE_KIND,
      ]),
    );
    expect(kinds.length).toBe(5);
    expect(table.caps()).toEqual({
      [AGENT_MESH_KIND]: DAEMON_MODULES.find((m) => m.kind === AGENT_MESH_KIND)?.version,
      [BROWSER_RELAY_MODULE_KIND]: 1,
      [DISASM_MODULE_KIND]: 1,
      [MCP_MODULE_KIND]: 1,
      [SPEECH_MODULE_KIND]: 1,
    });
  });

  // info agents room 释放租约后按策略停止
  it('agents room 释放租约后停止', async () => {
    const connection = makeConnection();
    const opened = await table.open(connection, {
      kind: AGENT_MESH_KIND,
      scope: { kind: 'project', dir },
      key: AGENT_MESH_ROOM_KEY,
      awaitReady: true,
    });
    expect(opened.unit.state).toBe('ready');
    if (!opened.lease) throw new Error('expected lease');
    await table.release(connection, opened.lease);
    await waitFor(() => table.list({ op: 'list' }).units[0]?.state === 'exited');
  });

  // info speech 单位启动真实子进程并可停止
  it('speech 单位启动子进程并可停止', async () => {
    const connection = makeConnection();
    const opened = await table.open(connection, {
      kind: SPEECH_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'tts:test',
      params: {
        command: [process.execPath, '-e', 'setInterval(() => {}, 1000)'],
        cwd: dir,
        env: stringEnv(),
      },
      awaitReady: true,
    });
    const pid = opened.unit.pids[0];
    expect(pid).toBeDefined();
    expect(isAlive(pid)).toBe(true);
    await table.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 3000 });
    await waitFor(() => !isAlive(pid));
  });
});
