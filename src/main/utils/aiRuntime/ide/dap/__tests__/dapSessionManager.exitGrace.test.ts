/**
 * DAP 退出宽限单测：debuggee exit / terminated 后短窗口收尾再强制清理
 *
 * @jest-environment node
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DapSessionManager } from '../dapSessionManager';

/** 假适配器：支持 exited/terminated 事件触发 */
const FAKE_ADAPTER_SOURCE = String.raw`
let buffer = Buffer.alloc(0);
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const respond = (seq, command, body) => send({ seq: 0, type: 'response', request_seq: seq, success: true, command, body: body || {} });
const emitStopped = () => send({ seq: 90, type: 'event', event: 'stopped', body: { reason: 'breakpoint', threadId: 1, stackFrames: [{ id: 7, name: 'main', line: 3, column: 1 }] } });
const handle = (m) => {
  if (m.type !== 'request') return;
  switch (m.command) {
    case 'initialize':
      respond(m.seq, m.command, { supportsConfigurationDoneRequest: true });
      send({ seq: 1, type: 'event', event: 'initialized' });
      return;
    case 'configurationDone':
      respond(m.seq, m.command);
      emitStopped();
      return;
    case 'emitExited':
      respond(m.seq, m.command);
      send({ seq: 91, type: 'event', event: 'exited', body: { exitCode: 5 } });
      return;
    case 'emitTerminated':
      respond(m.seq, m.command);
      send({ seq: 92, type: 'event', event: 'terminated', body: {} });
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

/** 轮询等待条件成立 */
async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('等待条件超时');
}

describe('DapSessionManager 退出宽限清理', () => {
  let dir: string;
  let script: string;
  let program: string;
  let manager: DapSessionManager;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-exit-grace-'));
    script = path.join(dir, 'fake-adapter.js');
    program = path.join(dir, 'main.py');
    writeFileSync(script, FAKE_ADAPTER_SOURCE, 'utf8');
    writeFileSync(program, 'print(1)\n', 'utf8');
  });

  beforeEach(() => {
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

  /** 启动测试会话 */
  async function launch(): Promise<void> {
    const summary = await manager.launch({
      threadId: 't1',
      program,
      cwd: dir,
      customAdapter: { command: process.execPath, args: [script] },
      timeoutMs: 5000,
      processApproved: true,
    });
    expect(summary.state).toBe('stopped');
  }

  it('debuggee 退出后宽限窗口内保留会话，随后强制清理', async () => {
    await launch();
    await manager.customRequest('emitExited', {}, 't1');
    await new Promise((resolve) => setTimeout(resolve, 80));
    const duringGrace = manager.getActiveSession('t1');
    expect(duringGrace?.state).toBe('terminated');
    expect(duringGrace?.exitCode).toBe(5);
    await waitFor(() => manager.getActiveSession('t1') === null);
    expect(manager.listSessions()).toHaveLength(0);
  }, 15_000);

  it('terminated 事件触发更短窗口后清理', async () => {
    await launch();
    await manager.customRequest('emitTerminated', {}, 't1');
    // info terminated 事件异步到达，收尾窗口很短，直接等待会话被回收
    await waitFor(() => manager.getActiveSession('t1') === null);
    expect(manager.listSessions()).toHaveLength(0);
  }, 15_000);

  it('手工终止会取消待触发的退出宽限', async () => {
    await launch();
    await manager.customRequest('emitExited', {}, 't1');
    await manager.terminate('t1');
    expect(manager.getActiveSession('t1')).toBeNull();
    // info 等待超过原宽限窗口，确认无重复清理副作用
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(manager.listSessions()).toHaveLength(0);
  }, 15_000);
});
