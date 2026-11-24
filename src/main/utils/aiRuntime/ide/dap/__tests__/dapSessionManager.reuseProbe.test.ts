/**
 * DAP 会话复用能力路由单测：不支持直接全量启动、声明复用、失败缓存、重建超时
 *
 * @jest-environment node
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DapSessionManager } from '../dapSessionManager';

/** 假适配器：支持多轮 launch，可按模式拒绝二次启动或挂起断点重建 */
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
const reject = (requestSeq, command, message) => send({ seq: 0, type: 'response', request_seq: requestSeq, success: false, command, message, body: {} });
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
      if (mode === 'reject' && launchCount > 1) {
        reject(m.seq, m.command, '不支持二次启动');
        return;
      }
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

describe('DapSessionManager 复用能力路由', () => {
  let dir: string;
  let script: string;
  let logPath: string;
  let program: string;
  let manager: DapSessionManager;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-reuse-probe-'));
    script = path.join(dir, 'probe-adapter.js');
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

  /** 写入工作区 dap.json 配置 */
  function writeConfig(adapterId: string, supports: boolean | undefined, mode: string): void {
    const adapter: Record<string, unknown> = {
      command: process.execPath,
      args: [script, logPath, mode],
      fileTypes: ['.py'],
      rootMarkers: [],
      ...(supports !== undefined ? { supportsConnectionReuse: supports } : {}),
    };
    writeFileSync(
      path.join(dir, 'dap.json'),
      JSON.stringify({ adapters: { [adapterId]: adapter } }),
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
  async function launch(adapterId: string, threadId = 't1'): Promise<void> {
    const summary = await manager.launch({
      threadId,
      program,
      cwd: dir,
      adapter: adapterId,
      timeoutMs: 5000,
      processApproved: true,
    });
    expect(summary.state).toBe('stopped');
  }

  /** 触发调试目标结束并等待会话关闭 */
  async function finishAndWaitClosed(threadId = 't1'): Promise<void> {
    await manager.customRequest('emitTerminated', {}, threadId);
    await waitFor(() => manager.listSessions().length === 0);
  }

  /** 触发调试目标结束并等待会话入池 */
  async function finishAndWaitParked(threadId = 't1'): Promise<void> {
    await manager.customRequest('emitTerminated', {}, threadId);
    await waitFor(
      () => manager.listSessions().length === 0 && manager.getIdleSessionCount() === 1,
    );
  }

  it('未知能力的内置形态适配器直接全量启动，不入池不复用', async () => {
    writeConfig('probe-unknown', undefined, 'normal');
    await launch('probe-unknown');
    await finishAndWaitClosed();
    expect(manager.getIdleSessionCount()).toBe(0);
    await launch('probe-unknown');
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(2);
    expect(countMarker(lines, 'INIT')).toBe(2);
  }, 20_000);

  it('声明支持复用的适配器停止后复用同一连接', async () => {
    writeConfig('probe-reuse', true, 'normal');
    await launch('probe-reuse');
    await finishAndWaitParked();
    await launch('probe-reuse');
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(1);
    expect(countMarker(lines, 'INIT')).toBe(1);
    expect(countMarker(lines, 'LAUNCH')).toBe(2);
  }, 20_000);

  it('复用被适配器拒绝后回退全量启动，并按版本记住不再试探', async () => {
    writeConfig('probe-reject', true, 'reject');
    await launch('probe-reject');
    await finishAndWaitParked();
    await launch('probe-reject');
    expect(manager.getActiveSession('t1')?.state).toBe('stopped');
    await finishAndWaitClosed();
    expect(manager.getIdleSessionCount()).toBe(0);
    await launch('probe-reject');
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(3);
    expect(countMarker(lines, 'INIT')).toBe(3);
    // info 第二次含复用被拒 + 回退全量各一次，第三次直接全量一次
    expect(countMarker(lines, 'LAUNCH')).toBe(4);
  }, 20_000);

  it('断点重建超时后回退全量启动，失败清理不影响新会话', async () => {
    writeConfig('probe-hang', true, 'hang-bp');
    await launch('probe-hang');
    await manager.setBreakpoint('main.py', 5, undefined, undefined, 't1');
    await finishAndWaitParked();
    const startedAt = Date.now();
    await launch('probe-hang');
    const elapsed = Date.now() - startedAt;
    expect(elapsed).toBeLessThan(4000);
    expect(manager.getActiveSession('t1')?.state).toBe('stopped');
    expect(manager.listSourceBreakpoints('t1').map((item) => item.line)).toEqual([5]);
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(2);
    expect(countMarker(lines, 'INIT')).toBe(2);
    expect(countMarker(lines, 'BP-HANG')).toBe(1);
    await finishAndWaitClosed();
    expect(manager.getIdleSessionCount()).toBe(0);
  }, 20_000);
});
