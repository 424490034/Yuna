/**
 * 五类模块端到端测试辅助：隔离目录、单位表、连接、隧道与等待工具。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { McpStdioSpec, McpUnitParams } from '../../../../../../mcp/host/contract';
import type { DaemonModule, ModuleClient, ModuleTunnel } from '../../module';
import { DAEMON_MODULES } from '../../modules';
import type { DaemonEvent, UnitSnapshot } from '../../protocol';
import { openDaemonStore, type DaemonStore } from '../../store';
import type { UnitConnection } from '../../unitEntry';
import { UnitTable } from '../../unitTable';

/** 端到端测试环境 */
export interface Harness {
  /** 隔离运行时目录 */
  dir: string;
  /** 持久化存储 */
  store: DaemonStore;
  /** 单位表 */
  table: UnitTable;
  /** 测试连接 */
  connection: UnitConnection;
  /** 已收到的板卡事件 */
  sent: DaemonEvent[];
}

/** 创建环境选项 */
export interface HarnessOptions {
  /** 复用已有目录 */
  dir?: string;
  /** 是否为换届恢复 */
  resumed?: boolean;
  /** 覆盖模块注册表 */
  modules?: readonly DaemonModule[];
}

/** 进程环境转为字符串字典 */
export function stringEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') env[key] = value;
  }
  return env;
}

/** 创建隔离的单位表环境 */
export async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
  const dir = options.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-module-e2e-'));
  const store = openDaemonStore(dir);
  const table = new UnitTable({
    dir,
    store,
    modules: options.modules ?? DAEMON_MODULES,
    resumed: options.resumed ?? false,
    onLivenessChange: () => undefined,
  });
  await table.start();
  const sent: DaemonEvent[] = [];
  const connection: UnitConnection = {
    client: { connectionId: `e2e-${Date.now()}`, pid: process.pid, build: 'test' },
    closed: false,
    send: (event) => sent.push(event),
  };
  return { dir, store, table, connection, sent };
}

/** 关闭并清理环境 */
export async function disposeHarness(harness: Harness): Promise<void> {
  await harness.table.shutdown(true);
  harness.store.close();
  fs.rmSync(harness.dir, { recursive: true, force: true });
}

/** 等待条件成立 */
export async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('条件未在超时前成立');
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 25);
    });
  }
}

/** 判断进程是否存活 */
export function isAlive(pid: number | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 按身份键取单位快照，优先返回存活实例 */
export function unitByKey(harness: Harness, key: string): UnitSnapshot | undefined {
  const units = harness.table.list({ op: 'list' }).units.filter((unit) => unit.key === key);
  return units.find((unit) => unit.state !== 'exited' && unit.state !== 'failed') ?? units[0];
}

/** 读取模块单位当前进程 id */
export function modulePids(harness: Harness, unitId: string): number[] {
  return harness.table.units.get(unitId)?.moduleRuntime?.unit?.pids() ?? [];
}

/** mcp 真实 stdio 夹具路径 */
export function mcpFixturePath(): string {
  return path.resolve(
    __dirname,
    '../../../../../../mcp/host/__tests__/fixtures/modernStdioServer.mjs',
  );
}

/** mcp 真实 stdio 规格 */
export function mcpSpec(): McpStdioSpec {
  return {
    transport: 'stdio',
    command: process.execPath,
    args: [mcpFixturePath()],
    cwd: process.cwd(),
    env: { FIXTURE: 'modern' },
    spawnEnv: { ...stringEnv(), FIXTURE: 'modern' },
    timeoutMs: 10_000,
    requestIdFormat: 'number',
  };
}

/** mcp 单位参数 */
export function mcpParams(idleMs = 0): McpUnitParams {
  return { spec: mcpSpec(), era: 'modern', name: 'fixture', idleMs };
}

/** dsm 单位参数：显式关闭后端，测试不依赖本机反汇编工具 */
export function dsmParams(dir: string): Record<string, unknown> {
  return { settings: { backend: 'none' }, storeRoot: dir, cwd: dir, idleCloseMs: 0 };
}

/** browser 单位参数：不等待扩展，确保失败分类快速返回 */
export function browserParams(): Record<string, unknown> {
  return { idleMs: 0, maxAttempts: 1, connectWaitMs: 0 };
}

/** speech 单位参数：调用方提供真实 worker 脚本 */
export function speechParams(dir: string, script: string): Record<string, unknown> {
  return { command: [process.execPath, '-e', script], cwd: dir, env: stringEnv() };
}

/** 记录下行的测试隧道 */
export class TestTunnel implements ModuleTunnel {
  /** 隧道归属客户端 */
  readonly client: ModuleClient;
  /** 已收到的文本下行 */
  readonly sent: string[] = [];
  /** 是否已关闭 */
  closed = false;
  /** 上行数据回调 */
  #onData: ((chunk: Uint8Array) => void) | undefined;
  /** 关闭回调 */
  #onClose: (() => void) | undefined;

  constructor(client: Partial<ModuleClient> = {}) {
    this.client = {
      connectionId: client.connectionId ?? `tunnel-${Date.now()}`,
      pid: client.pid ?? process.pid,
      build: client.build ?? 'test',
    };
  }

  /** 记录并接受下行 */
  send(data: string | Uint8Array): boolean {
    this.sent.push(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
    return true;
  }

  /** 无背压 */
  drained(): Promise<void> {
    return Promise.resolve();
  }

  /** 绑定上下行回调 */
  start(onData: (chunk: Uint8Array) => void, onClose: () => void): void {
    this.#onData = onData;
    this.#onClose = onClose;
  }

  /** 关闭隧道 */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.#onClose?.();
  }

  /** 模拟客户端上行文本 */
  push(text: string): void {
    this.#onData?.(new TextEncoder().encode(text));
  }

  /** 解析已收到的 JSON 行 */
  messages(): Record<string, unknown>[] {
    const result: Record<string, unknown>[] = [];
    for (const line of this.sent.join('').split('\n')) {
      if (line.trim() === '') continue;
      try {
        const parsed: unknown = JSON.parse(line);
        if (typeof parsed === 'object' && parsed !== null) {
          result.push(parsed as Record<string, unknown>);
        }
      } catch {
        // 非 JSON 行忽略
      }
    }
    return result;
  }
}
