/**
 * DAP 长时复用 soak（真实 stdio 传输边界，确定性假适配器）
 *
 * @jest-environment node
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DapSessionManager } from '../dapSessionManager';
import { isProcessAlive } from '../../__tests__/helpers/processProbe';
import {
  assertBoundedHeapTrend,
  createHeapTrendSampler,
  createTimerLeakProbe,
  readSoakLimits,
  runSoakStage,
  SoakStageTracker,
} from '../../__tests__/helpers/soakHarness';

/** 确定性适配器：支持多轮 launch/attach、断点、自然结束与崩溃 */
const SOAK_ADAPTER_SOURCE = String.raw`
const fs = require('node:fs');
const logPath = process.argv[2];
const pidFile = process.argv[3];
const mode = process.argv[4] || 'normal';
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
let launchCount = 0;
let attachCount = 0;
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
      respond(m.seq, m.command, {
        supportsConfigurationDoneRequest: true,
        supportsFunctionBreakpoints: true,
      });
      emit('initialized');
      return;
    case 'launch':
      launchCount += 1;
      append('LAUNCH ' + launchCount);
      if (mode === 'reject-launch' && launchCount > 1) {
        reject(m.seq, m.command, '不支持二次启动');
        return;
      }
      respond(m.seq, m.command);
      return;
    case 'attach':
      attachCount += 1;
      append('ATTACH ' + attachCount);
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
    case 'terminate':
      respond(m.seq, m.command);
      append('TERMINATE');
      return;
    case 'disconnect':
      respond(m.seq, m.command);
      append('DISCONNECT');
      setTimeout(() => process.exit(0), 5);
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

describe('DapSessionManager 长时复用 soak', () => {
  let dir: string;
  let script: string;
  let logPath: string;
  let pidFile: string;
  let program: string;
  let manager: DapSessionManager;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-soak-'));
    script = path.join(dir, 'soak-adapter.js');
    logPath = path.join(dir, 'events.log');
    pidFile = path.join(dir, 'adapter.pid');
    program = path.join(dir, 'main.py');
    writeFileSync(script, SOAK_ADAPTER_SOURCE, 'utf8');
    writeFileSync(program, 'print(1)\n', 'utf8');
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

  /** 写入工作区适配器配置 */
  function writeConfig(adapterId: string, mode: string, supportsReuse: boolean): void {
    writeFileSync(
      path.join(dir, 'dap.json'),
      JSON.stringify({
        adapters: {
          [adapterId]: {
            command: process.execPath,
            args: [script, logPath, pidFile, mode],
            fileTypes: ['.py'],
            supportsConnectionReuse: supportsReuse,
          },
        },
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

  /** 读取当前适配器进程号 */
  function readPid(): number {
    return Number(readFileSync(pidFile, 'utf8'));
  }

  /** 启动调试会话 */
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

  /** 触发调试目标结束并等待会话入池 */
  async function finishAndWaitParked(threadId = 't1'): Promise<void> {
    await manager.customRequest('emitTerminated', {}, threadId);
    await waitFor(
      () => manager.listSessions().length === 0 && manager.getIdleSessionCount() === 1,
    );
  }

  /** 触发调试目标结束并等待会话关闭 */
  async function finishAndWaitClosed(threadId = 't1'): Promise<void> {
    await manager.customRequest('emitTerminated', {}, threadId);
    await waitFor(() => manager.listSessions().length === 0);
  }

  it('连续 launch/断点/自然结束循环复用同一连接且断点不丢', async () => {
    writeConfig('soak', 'normal', true);
    const cycles = 4;
    await launch('soak');
    const firstPid = readPid();
    expect(manager.isIdleCleanupScheduled()).toBe(true);

    for (let index = 0; index < cycles; index += 1) {
      await manager.setBreakpoint('main.py', 5 + index, undefined, undefined, 't1');
      expect(manager.listSessions()).toHaveLength(1);
      expect(manager.getIdleSessionCount()).toBe(0);
      await finishAndWaitParked();
      await launch('soak');
      expect(readPid()).toBe(firstPid);
      expect(manager.listSessions()).toHaveLength(1);
      expect(manager.getIdleSessionCount()).toBe(0);
      expect(manager.getReuseSnapshot().idleSessions).toBe(0);
      expect(manager.listSourceBreakpoints('t1').map((item) => item.line)).toEqual(
        Array.from({ length: index + 1 }, (_item, offset) => 5 + offset),
      );
    }

    await finishAndWaitParked();
    expect(manager.listPendingBreakpoints('t1').map((item) => item.line)).toEqual([5, 6, 7, 8]);
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(1);
    expect(countMarker(lines, 'INIT')).toBe(1);
    expect(countMarker(lines, 'LAUNCH')).toBe(cycles + 1);
    expect(manager.getReuseSnapshot().counters).toMatchObject({
      hit: cycles,
      miss: 1,
      fallback: 0,
      timeout: 0,
      cleanup: 0,
    });
    expect(manager.getReuseSnapshot().idleSessions).toBe(1);
  }, 30_000);

  it('空闲适配器崩溃后巡检剔除并回退全量启动，计数与计时器正确', async () => {
    // info 缩短崩溃巡检间隔，保证 soak 在有限时间内观察到池剔除
    manager = new DapSessionManager({ idlePoolOptions: { sweepMs: 50 } });
    writeConfig('soak-crash', 'normal', true);
    await launch('soak-crash');
    const firstPid = readPid();
    await finishAndWaitParked();
    expect(manager.getIdleSessionCount()).toBe(1);

    process.kill(firstPid);
    await waitFor(() => manager.getIdleSessionCount() === 0, 5000);
    expect(manager.getReuseSnapshot().counters).toMatchObject({ miss: 1, hit: 0, cleanup: 1 });
    expect(manager.getReuseSnapshot().cleanupByReason).toEqual({ crash: 1 });

    await launch('soak-crash');
    const secondPid = readPid();
    expect(secondPid).not.toBe(firstPid);
    expect(manager.listSessions()).toHaveLength(1);
    expect(manager.getIdleSessionCount()).toBe(0);
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(2);
    expect(countMarker(lines, 'INIT')).toBe(2);
    expect(manager.getReuseSnapshot().counters).toMatchObject({ miss: 2, hit: 0 });

    await manager.terminateAll();
    expect(manager.listSessions()).toHaveLength(0);
    expect(manager.getIdleSessionCount()).toBe(0);
    expect(manager.isIdleCleanupScheduled()).toBe(false);
  }, 30_000);

  it('复用被拒后回退全量启动，后续按缓存不再试探且无重复会话', async () => {
    writeConfig('soak-reject', 'reject-launch', true);
    await launch('soak-reject');
    await finishAndWaitParked();
    await launch('soak-reject');
    expect(manager.getReuseSnapshot().counters).toMatchObject({
      hit: 0,
      miss: 1,
      fallback: 1,
      timeout: 0,
    });
    expect(manager.getReuseSnapshot().lastFailure?.reason).toContain('不支持二次启动');
    expect(manager.listSessions()).toHaveLength(1);
    await finishAndWaitClosed();
    // info 回退后的会话按不支持复用处理，自然结束不入池
    expect(manager.getIdleSessionCount()).toBe(0);

    await launch('soak-reject');
    expect(manager.listSessions()).toHaveLength(1);
    expect(manager.getIdleSessionCount()).toBe(0);
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(3);
    expect(countMarker(lines, 'INIT')).toBe(3);
    expect(countMarker(lines, 'LAUNCH')).toBe(4);
    await manager.terminateAll();
    expect(manager.isIdleCleanupScheduled()).toBe(false);
  }, 30_000);

  it('连续 attach/断点/terminate 循环不残留会话与空闲池', async () => {
    writeConfig('soak-attach', 'normal', false);
    const cycles = 3;
    for (let index = 0; index < cycles; index += 1) {
      const summary = await manager.attach({
        threadId: 't1',
        adapter: 'soak-attach',
        cwd: dir,
        timeoutMs: 5000,
        processApproved: true,
      });
      expect(summary.state).toBe('stopped');
      expect(manager.listSessions()).toHaveLength(1);
      expect(manager.getIdleSessionCount()).toBe(0);
      await manager.setBreakpoint('main.py', 10 + index, undefined, undefined, 't1');
      await manager.terminate('t1');
      expect(manager.listSessions()).toHaveLength(0);
      expect(manager.getIdleSessionCount()).toBe(0);
    }
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(cycles);
    expect(countMarker(lines, 'INIT')).toBe(cycles);
    expect(countMarker(lines, 'ATTACH')).toBe(cycles);
    expect(countMarker(lines, 'TERMINATE')).toBe(cycles);
    await manager.terminateAll();
    expect(manager.isIdleCleanupScheduled()).toBe(false);
  }, 30_000);

  it('复用会话被显式 terminate 后释放连接，下一次 launch 全量重建', async () => {
    writeConfig('soak-terminate', 'normal', true);
    await launch('soak-terminate');
    const firstPid = readPid();
    await finishAndWaitParked();
    await launch('soak-terminate');
    expect(readPid()).toBe(firstPid);
    await manager.terminate('t1');
    expect(manager.listSessions()).toHaveLength(0);
    expect(manager.getIdleSessionCount()).toBe(0);

    await launch('soak-terminate');
    expect(readPid()).not.toBe(firstPid);
    const lines = readLog();
    expect(countMarker(lines, 'BOOT')).toBe(2);
    expect(countMarker(lines, 'INIT')).toBe(2);
    expect(manager.listSessions()).toHaveLength(1);
    await finishAndWaitClosed();
    const snapshot = manager.getReuseSnapshot();
    expect(snapshot.counters).toMatchObject({ hit: 1, miss: 2, fallback: 0 });
    await manager.terminateAll();
    expect(manager.getIdleSessionCount()).toBe(0);
    expect(manager.isIdleCleanupScheduled()).toBe(false);
  }, 30_000);

  it('多轮复用后空闲池、子进程与计时器全部收敛', async () => {
    const limits = readSoakLimits(3);
    const tracker = new SoakStageTracker('dap-reuse');
    const probe = createTimerLeakProbe();
    const heap = createHeapTrendSampler();
    manager = new DapSessionManager({ idlePoolOptions: { sweepMs: 50 } });
    writeConfig('soak-rounds', 'normal', true);
    let firstPid = 0;

    try {
      await runSoakStage(tracker, 'bootstrap', async () => {
        await launch('soak-rounds');
        firstPid = readPid();
        expect(isProcessAlive(firstPid)).toBe(true);
      });

      for (let index = 0; index < limits.rounds; index += 1) {
        await runSoakStage(tracker, `round-${index + 1}`, async () => {
          await manager.setBreakpoint('main.py', 5 + index, undefined, undefined, 't1');
          await finishAndWaitParked();
          expect(manager.getIdleSessionCount()).toBe(1);
          await launch('soak-rounds');
          expect(readPid()).toBe(firstPid);
          expect(manager.listSessions()).toHaveLength(1);
          expect(manager.getIdleSessionCount()).toBe(0);
        });

        // info 结构有界：复用轮次不放大适配器进程与空闲池条目
        expect(readPid()).toBe(firstPid);
        expect(manager.getIdleSessionCount()).toBeLessThanOrEqual(1);
      }

      await finishAndWaitParked();
      await runSoakStage(tracker, 'assert-reuse', async () => {
        const snapshot = manager.getReuseSnapshot();
        expect(snapshot.idleSessions).toBe(1);
        expect(snapshot.counters.hit).toBe(limits.rounds);
        expect(snapshot.counters.miss).toBe(1);
        expect(countMarker(readLog(), 'BOOT')).toBe(1);
        expect(manager.listPendingBreakpoints('t1')).toHaveLength(limits.rounds);
      });

      await runSoakStage(tracker, 'terminate-all', async () => {
        await manager.terminateAll();
        expect(manager.listSessions()).toHaveLength(0);
        expect(manager.getIdleSessionCount()).toBe(0);
        expect(manager.isIdleCleanupScheduled()).toBe(false);
        await waitFor(() => !isProcessAlive(firstPid), limits.waitTimeoutMs);
      });

      tracker.mark('assert-timers');
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 25);
      });
      expect(probe.active()).toBeLessThanOrEqual(1);

      heap.sample();
      assertBoundedHeapTrend(limits, tracker, heap);
    } catch (error) {
      throw tracker.wrap(error);
    } finally {
      await manager.terminateAll().catch(() => undefined);
      probe.restore();
    }
  }, 60_000);
});
