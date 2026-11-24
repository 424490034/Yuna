/**
 * DAP 会话复用与空闲回收单测（真实子进程适配器）
 *
 * @jest-environment node
 */

import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DapSessionManager } from '../dapSessionManager';
import { DAP_IDLE_SESSION_TTL_MS } from '../dapSessionPool';

/** 假适配器：支持多轮 launch，记录启动/握手/终止轨迹 */
const FAKE_REUSE_ADAPTER_SOURCE = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const logPath = process.argv[2];
const pidFile = process.argv[3];
const append = (line) => {
  try {
    fs.appendFileSync(logPath, line + '\n');
  } catch {
    // info 日志写入失败不影响协议
  }
};
append('BOOT');
if (pidFile) {
  try {
    fs.writeFileSync(pidFile, String(process.pid));
  } catch {
    // info pid 写入失败不影响协议
  }
}
let buffer = Buffer.alloc(0);
let seq = 1000;
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const respond = (requestSeq, command, body) => send({ seq: 0, type: 'response', request_seq: requestSeq, success: true, command, body: body || {} });
const emit = (event, body) => send({ seq: ++seq, type: 'event', event, body: body || {} });
const emitStopped = () => emit('stopped', { reason: 'breakpoint', threadId: 1, stackFrames: [{ id: 7, name: 'main', line: 3, column: 1, instructionPointerReference: '0x401000' }] });
const handle = (m) => {
  if (m.type !== 'request') return;
  switch (m.command) {
    case 'initialize':
      append('INIT');
      respond(m.seq, m.command, {
        supportsConfigurationDoneRequest: true,
        supportsFunctionBreakpoints: true,
      });
      emit('initialized');
      return;
    case 'launch':
      append('LAUNCH');
      respond(m.seq, m.command);
      return;
    case 'configurationDone':
      respond(m.seq, m.command);
      emitStopped();
      return;
    case 'setBreakpoints': {
      const lines = (m.arguments.breakpoints || []).map((item) => item.line);
      append('BP ' + lines.join(','));
      respond(m.seq, m.command, {
        breakpoints: lines.map((line, index) => ({ id: index + 1, verified: true, line })),
      });
      return;
    }
    case 'setFunctionBreakpoints':
      respond(m.seq, m.command, { breakpoints: [] });
      return;
    case 'stackTrace':
      respond(m.seq, m.command, { stackFrames: [{ id: 7, name: 'main', line: 3, column: 1, source: { path: 'main.py' } }] });
      return;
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

describe('DapSessionManager 会话复用与空闲回收', () => {
  let dir: string;
  let script: string;
  let logPath: string;
  let pidFile: string;
  let programA: string;
  let programB: string;
  let manager: DapSessionManager;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-reuse-'));
    script = path.join(dir, 'reuse-adapter.js');
    logPath = path.join(dir, 'events.log');
    pidFile = path.join(dir, 'adapter.pid');
    programA = path.join(dir, 'main.py');
    programB = path.join(dir, 'other.py');
    writeFileSync(script, FAKE_REUSE_ADAPTER_SOURCE, 'utf8');
    writeFileSync(programA, 'print(1)\n', 'utf8');
    writeFileSync(programB, 'print(2)\n', 'utf8');
  });

  beforeEach(() => {
    writeFileSync(logPath, '', 'utf8');
    if (existsSync(pidFile)) {
      rmSync(pidFile, { force: true });
    }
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

  /** 读取当前事件日志 */
  function readLog(): string[] {
    return readFileSync(logPath, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.length > 0);
  }

  /** 启动一个调试会话 */
  async function launch(options: {
    threadId?: string;
    program?: string;
    withPidFile?: boolean;
  } = {}): Promise<void> {
    const summary = await manager.launch({
      threadId: options.threadId ?? 't1',
      program: options.program ?? programA,
      cwd: dir,
      customAdapter: {
        command: process.execPath,
        args: options.withPidFile ? [script, logPath, pidFile] : [script, logPath],
      },
      timeoutMs: 5000,
      processApproved: true,
    });
    expect(summary.state).toBe('stopped');
  }

  /** 触发调试目标结束并等待会话入池 */
  async function finishAndWaitParked(threadId = 't1'): Promise<void> {
    await manager.customRequest('emitTerminated', {}, threadId);
    await waitFor(
      () => manager.listSessions().length === 0 && manager.getIdleSessionCount() === 1,
    );
  }

  it('相同配置停止后复用连接，不重复拉起与初始化', async () => {
    await launch();
    await manager.setBreakpoint('main.py', 5, undefined, undefined, 't1');
    await finishAndWaitParked();
    await launch();
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(1);
    expect(countMarker(lines, 'INIT')).toBe(1);
    expect(countMarker(lines, 'LAUNCH')).toBe(2);
    // info 断点随会话重建：首次设置与复用重建各一次
    expect(countMarker(lines, 'BP')).toBe(2);
    expect(manager.listSourceBreakpoints('t1').map((item) => item.line)).toEqual([5]);
    expect(manager.getActiveSession('t1')?.state).toBe('stopped');
  }, 20_000);

  it('调试配置变化时重建会话（重新拉起并初始化）', async () => {
    await launch({ program: programA });
    await finishAndWaitParked();
    await launch({ program: programB });
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(2);
    expect(countMarker(lines, 'INIT')).toBe(2);
    expect(countMarker(lines, 'LAUNCH')).toBe(2);
    expect(manager.getActiveSession('t1')?.program).toBe(programB);
  }, 20_000);

  it('空闲会话超过 TTL 被强制回收', async () => {
    await launch();
    await finishAndWaitParked();
    const closed = manager.cleanupIdlePool(Date.now() + DAP_IDLE_SESSION_TTL_MS + 1);
    expect(closed).toBe(1);
    expect(manager.getIdleSessionCount()).toBe(0);
    // info 回收后再次启动必须重新拉起适配器
    await launch();
    expect(countMarker(readLog(), 'BOOT')).toBe(2);
  }, 20_000);

  it('池化适配器崩溃后巡检剔除并回退全量启动', async () => {
    await launch({ withPidFile: true });
    await finishAndWaitParked();
    const pid = Number(readFileSync(pidFile, 'utf8'));
    expect(Number.isInteger(pid)).toBe(true);
    try {
      process.kill(pid);
    } catch {
      // info 适配器可能已退出
    }
    await waitFor(
      () => manager.cleanupIdlePool() >= 1 || manager.getIdleSessionCount() === 0,
      5000,
    );
    expect(manager.getIdleSessionCount()).toBe(0);
    // info 崩溃后再次启动走全量重建，功能不受影响
    await launch({ withPidFile: true });
    expect(countMarker(readLog(), 'BOOT')).toBe(2);
    expect(manager.getActiveSession('t1')?.state).toBe('stopped');
  }, 20_000);
});
