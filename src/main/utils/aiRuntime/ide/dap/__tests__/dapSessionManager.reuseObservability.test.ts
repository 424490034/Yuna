/**
 * DAP 复用可观测与策略配置集成单测（真实子进程适配器）
 *
 * @jest-environment node
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DapSessionManager } from '../dapSessionManager';
import { DAP_IDLE_SESSION_TTL_MS } from '../dapSessionPool';

/** 假适配器：支持多轮 launch，可按模式挂起断点重建 */
const FAKE_ADAPTER_SOURCE = String.raw`
const fs = require('node:fs');
const logPath = process.argv[2];
const mode = process.argv[3] || 'normal';
const append = (line) => {
  try {
    fs.appendFileSync(logPath, line + '\n');
  } catch {
    // info 日志写入失败不影响协议
  }
};
append('BOOT');
let buffer = Buffer.alloc(0);
let seq = 1000;
let launchCount = 0;
let bpCount = 0;
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const respond = (requestSeq, command, body) => send({ seq: 0, type: 'response', request_seq: requestSeq, success: true, command, body: body || {} });
const emit = (event, body) => send({ seq: ++seq, type: 'event', event, body: body || {} });
const emitStopped = () => emit('stopped', { reason: 'breakpoint', threadId: 1, stackFrames: [{ id: 7, name: 'main', line: 3, column: 1 }] });
const handle = (m) => {
  if (m.type !== 'request') return;
  switch (m.command) {
    case 'initialize':
      append('INIT');
      respond(m.seq, m.command, { supportsConfigurationDoneRequest: true });
      emit('initialized');
      return;
    case 'launch':
      launchCount += 1;
      append('LAUNCH ' + launchCount);
      respond(m.seq, m.command);
      return;
    case 'configurationDone':
      respond(m.seq, m.command);
      emitStopped();
      return;
    case 'setBreakpoints': {
      bpCount += 1;
      if (mode === 'hang-bp' && bpCount > 1) {
        append('BP-HANG');
        return;
      }
      const lines = (m.arguments.breakpoints || []).map((item) => item.line);
      append('BP ' + lines.join(','));
      respond(m.seq, m.command, {
        breakpoints: lines.map((line, index) => ({ id: index + 1, verified: true, line })),
      });
      return;
    }
    case 'emitTerminated':
      respond(m.seq, m.command);
      append('TERMINATED');
      emit('exited', { exitCode: 0 });
      emit('terminated', {});
      return;
    default:
      respond(m.seq, m.command, {});
  }
};
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const sep = buffer.indexOf('\r\n\r\n');
    if (sep < 0) break;
    const header = buffer.subarray(0, sep).toString('ascii');
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) break;
    const length = Number(match[1]);
    const start = sep + 4;
    if (buffer.length < start + length) break;
    const body = buffer.subarray(start, start + length).toString('utf8');
    buffer = buffer.subarray(start + length);
    handle(JSON.parse(body));
  }
});
`;

/** 统计日志标记出现次数 */
function countMarker(lines: readonly string[], marker: string): number {
  return lines.filter((line) => line === marker || line.startsWith(`${marker} `)).length;
}

/** 轮询等待条件成立 */
async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('等待条件超时');
}

describe('DapSessionManager 复用可观测与策略', () => {
  let dir: string;
  let script: string;
  let logPath: string;
  let program: string;
  let manager: DapSessionManager;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-reuse-obs-'));
    script = path.join(dir, 'obs-adapter.js');
    logPath = path.join(dir, 'events.log');
    program = path.join(dir, 'main.py');
    writeFileSync(script, FAKE_ADAPTER_SOURCE, 'utf8');
    writeFileSync(program, 'print(1)\n', 'utf8');
  });

  beforeEach(() => {
    writeFileSync(logPath, '', 'utf8');
    manager = new DapSessionManager();
  });

  afterEach(async () => {
    await manager.terminateAll();
  });

  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // info Windows 文件句柄延迟释放不影响测试结论
    }
  });

  /** 写入工作区 dap.json（适配器声明复用 + 可选 reuse 策略段） */
  function writeConfig(input: {
    adapterId: string;
    mode: string;
    reuse?: Record<string, unknown>;
  }): void {
    writeFileSync(
      path.join(dir, 'dap.json'),
      JSON.stringify({
        adapters: {
          [input.adapterId]: {
            command: process.execPath,
            args: [script, logPath, input.mode],
            fileTypes: ['.py'],
            supportsConnectionReuse: true,
          },
        },
        ...(input.reuse ? { reuse: input.reuse } : {}),
      }),
      'utf8',
    );
  }

  /** 读取当前事件日志 */
  function readLog(): string[] {
    return readFileSync(logPath, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.length > 0);
  }

  /** 启动一个调试会话 */
  async function launch(adapterId: string): Promise<void> {
    const summary = await manager.launch({
      threadId: 't1',
      program,
      cwd: dir,
      adapter: adapterId,
      timeoutMs: 5000,
      processApproved: true,
    });
    expect(summary.state).toBe('stopped');
  }

  /** 触发调试目标结束并等待会话入池 */
  async function finishAndWaitParked(): Promise<void> {
    await manager.customRequest('emitTerminated', {}, 't1');
    await waitFor(
      () => manager.listSessions().length === 0 && manager.getIdleSessionCount() === 1,
    );
  }

  /** 触发调试目标结束并等待会话关闭 */
  async function finishAndWaitClosed(): Promise<void> {
    await manager.customRequest('emitTerminated', {}, 't1');
    await waitFor(() => manager.listSessions().length === 0);
  }

  it('记录命中/未命中/清理计数并暴露生效策略', async () => {
    writeConfig({
      adapterId: 'obs-normal',
      mode: 'normal',
      reuse: { capabilityCacheTtlMs: 60_000, capabilityCacheMax: 2 },
    });
    await launch('obs-normal');
    expect(manager.getReuseSnapshot().counters).toMatchObject({ miss: 1, hit: 0 });
    await finishAndWaitParked();
    await launch('obs-normal');
    await finishAndWaitParked();
    const snapshot = manager.getReuseSnapshot();
    expect(snapshot.counters).toMatchObject({ hit: 1, miss: 1, fallback: 0, timeout: 0 });
    expect(snapshot.idleSessions).toBe(1);
    expect(snapshot.capabilityCacheEntries).toBeGreaterThanOrEqual(1);
    expect(snapshot.policy).toEqual({
      enabled: true,
      capabilityCacheTtlMs: 60_000,
      capabilityCacheMax: 2,
    });
    const closed = manager.cleanupIdlePool(Date.now() + DAP_IDLE_SESSION_TTL_MS + 1);
    expect(closed).toBe(1);
    const cleaned = manager.getReuseSnapshot();
    expect(cleaned.counters.cleanup).toBe(1);
    expect(cleaned.cleanupByReason).toEqual({ ttl: 1 });
    expect(cleaned.idleSessions).toBe(0);
  }, 25_000);

  it('复用超时回退时记录失败原因与超时计数', async () => {
    writeConfig({ adapterId: 'obs-hang', mode: 'hang-bp' });
    await launch('obs-hang');
    await manager.setBreakpoint('main.py', 5, undefined, undefined, 't1');
    await finishAndWaitParked();
    await launch('obs-hang');
    const snapshot = manager.getReuseSnapshot();
    expect(snapshot.counters).toMatchObject({ hit: 0, miss: 1, fallback: 1, timeout: 1 });
    expect(snapshot.lastFailure?.kind).toBe('timeout');
    expect(snapshot.lastFailure?.reason).toContain('超时');
    expect(manager.getActiveSession('t1')?.state).toBe('stopped');
    expect(countMarker(readLog(), 'BOOT')).toBe(2);
  }, 25_000);

  it('配置关闭复用时即使适配器声明支持也不入池', async () => {
    writeConfig({
      adapterId: 'obs-disabled',
      mode: 'normal',
      reuse: { enabled: false },
    });
    await launch('obs-disabled');
    await finishAndWaitClosed();
    expect(manager.getIdleSessionCount()).toBe(0);
    const snapshot = manager.getReuseSnapshot();
    expect(snapshot.policy.enabled).toBe(false);
    expect(snapshot.counters).toMatchObject({ hit: 0, miss: 0, fallback: 0, timeout: 0 });
    await launch('obs-disabled');
    expect(countMarker(readLog(), 'BOOT')).toBe(2);
    expect(countMarker(readLog(), 'INIT')).toBe(2);
  }, 25_000);
});
