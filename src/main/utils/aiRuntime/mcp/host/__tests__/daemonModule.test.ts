/**
 * @jest-environment node
 */
// info mcp daemon 模块：真实 stdio 上游的启停、隧道请求与上游崩溃后重建

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  ModuleClient,
  ModuleContext,
  ModuleTunnel,
  ModuleUnit,
} from '../../../ide/services/daemon/unified/module';
import type { McpStdioSpec } from '../contract';
import { mcpDaemonModule } from '../daemonModule';

// info 进程环境转为字符串字典
function stringEnv(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    const value = process.env[key];
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

// info modern 夹具 spec
function fixtureSpec(): McpStdioSpec {
  return {
    transport: 'stdio',
    command: process.execPath,
    args: [path.join(__dirname, 'fixtures', 'modernStdioServer.mjs')],
    cwd: process.cwd(),
    env: { FIXTURE: 'modern' },
    spawnEnv: { ...stringEnv(), FIXTURE: 'modern' },
    timeoutMs: 10000,
    requestIdFormat: 'number',
  };
}

// info 测试客户端
const client: ModuleClient = { connectionId: 'test', pid: process.pid, build: 'test' };

// info 测试隧道：记录 unit 下行并在需要时注入上行
class TestTunnel implements ModuleTunnel {
  // info 请求来源
  readonly client = client;
  // info 已收到的下行
  readonly sent: string[] = [];
  // info 上行注入
  #onData: ((chunk: Uint8Array) => void) | undefined;
  // info 关闭回调
  #onClose: (() => void) | undefined;
  // info 是否已关闭
  closed = false;

  // info 接收 unit 下行
  send(data: string | Uint8Array): boolean {
    this.sent.push(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
    return true;
  }

  // info 无背压
  drained(): Promise<void> {
    return Promise.resolve();
  }

  // info 绑定上行回调
  start(onData: (chunk: Uint8Array) => void, onClose: () => void): void {
    this.#onData = onData;
    this.#onClose = onClose;
  }

  // info 关闭
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.#onClose?.();
  }

  // info 注入一段上行文本
  push(text: string): void {
    this.#onData?.(new TextEncoder().encode(text));
  }
}

// info 等待条件成立
async function waitFor(predicate: () => boolean, timeoutMs = 10000): Promise<void> {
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

// info 从下行中查找指定 id 的响应
function responseOf(tunnel: TestTunnel, id: number): Record<string, unknown> | undefined {
  for (const chunk of tunnel.sent) {
    for (const line of chunk.split('\n')) {
      if (line.trim() === '') continue;
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof message !== 'object' || message === null) continue;
      const record = message as Record<string, unknown>;
      if (record.id === id && record.result !== undefined) return record;
    }
  }
  return undefined;
}

// info 构造模块上下文
function contextOf(dir: string): ModuleContext {
  return {
    stateDir: dir,
    changed: () => undefined,
    unit: () => undefined,
  };
}

// info 打开一个 mcp unit
function openUnit(dir: string): ModuleUnit {
  const params = { spec: fixtureSpec(), era: 'modern', name: 'fixture', idleMs: 0 };
  return mcpDaemonModule.open(contextOf(dir), {
    unitId: 'unit-1',
    scope: { kind: 'global' },
    key: 'fixture',
    params,
    client,
  }) as ModuleUnit;
}

describe('mcp daemon module', () => {
  let dir: string;
  let unit: ModuleUnit | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mcp-module-'));
    mcpDaemonModule.init?.(contextOf(dir));
  });

  afterEach(async () => {
    await unit?.stop('test cleanup');
    unit = undefined;
    await mcpDaemonModule.dispose?.();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // info resolve 通过真实探测返回 era
  it('resolve 探测真实上游 era', async () => {
    if (!mcpDaemonModule.call) throw new Error('mcp call not implemented');
    const reply = await mcpDaemonModule.call(contextOf(dir), 'resolve', fixtureSpec(), client, undefined);
    expect(reply).toEqual({ era: 'modern' });
  });

  // info 真实请求启动上游并返回结果
  it('attach 后请求启动真实上游并返回工具列表', async () => {
    unit = openUnit(dir);
    await unit.ready;
    const tunnel = new TestTunnel();
    unit.attach(tunnel, undefined);
    tunnel.push(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) + '\n');
    await waitFor(() => responseOf(tunnel, 1) !== undefined);
    const result = responseOf(tunnel, 1)?.result as { tools?: unknown[] } | undefined;
    expect(Array.isArray(result?.tools)).toBe(true);
    expect(unit.pids().length).toBe(1);
  });

  // info 上游崩溃后下一次请求拉起新进程
  it('上游崩溃后请求触发重建', async () => {
    unit = openUnit(dir);
    const tunnel = new TestTunnel();
    unit.attach(tunnel, undefined);
    tunnel.push(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pid', arguments: {} } }) + '\n');
    await waitFor(() => responseOf(tunnel, 1) !== undefined);
    const firstPid = unit.pids()[0];
    if (firstPid === undefined) throw new Error('expected upstream pid');
    expect(isAlive(firstPid)).toBe(true);

    process.kill(firstPid, 'SIGKILL');
    await waitFor(() => unit?.pids().length === 0);

    tunnel.push(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pid', arguments: {} } }) + '\n');
    await waitFor(() => responseOf(tunnel, 2) !== undefined);
    const secondPid = unit.pids()[0];
    expect(secondPid).toBeDefined();
    expect(secondPid).not.toBe(firstPid);
    expect(isAlive(secondPid)).toBe(true);
  });

  // info 停止后子进程不遗留
  it('stop 关闭上游进程', async () => {
    unit = openUnit(dir);
    const tunnel = new TestTunnel();
    unit.attach(tunnel, undefined);
    tunnel.push(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pid', arguments: {} } }) + '\n');
    await waitFor(() => responseOf(tunnel, 1) !== undefined);
    const pid = unit.pids()[0];
    await unit.stop('test');
    await unit.exited;
    expect(isAlive(pid)).toBe(false);
    unit = undefined;
  });
});


