/**
 * DAP 宿主单测（真实子进程、帧配对、事件等待）
 *
 * @jest-environment node
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startDapSession } from '../dapHost';

/** 假适配器脚本：按字节帧解析请求并回包 */
const FAKE_ADAPTER_SOURCE = String.raw`
const frames = require('node:buffer');
let buffer = Buffer.alloc(0);
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const handle = (message) => {
  if (message.type !== 'request') return;
  const { seq, command } = message;
  if (command === 'initialize') {
    send({ seq: 1, type: 'response', request_seq: seq, success: true, command, body: { supportsConfigurationDoneRequest: true } });
    send({ seq: 2, type: 'event', event: 'initialized' });
    return;
  }
  if (command === 'launch') {
    send({ seq: 3, type: 'response', request_seq: seq, success: true, command, body: {} });
    return;
  }
  if (command === 'configurationDone') {
    send({ seq: 4, type: 'response', request_seq: seq, success: true, command, body: {} });
    return;
  }
  if (command === 'continue') {
    send({ seq: 5, type: 'response', request_seq: seq, success: true, command, body: {} });
    send({ seq: 9, type: 'event', event: 'stopped', body: { reason: 'breakpoint', threadId: 1 } });
    return;
  }
  if (command === 'setBreakpoints') {
    const lines = (message.arguments.breakpoints || []).map((item, index) => ({ id: index + 1, verified: true, line: item.line }));
    send({ seq: 6, type: 'response', request_seq: seq, success: true, command, body: { breakpoints: lines } });
    return;
  }
  if (command === 'stackTrace') {
    send({ seq: 7, type: 'response', request_seq: seq, success: true, command, body: { stackFrames: [{ id: 1, name: 'main', line: 3, column: 1 }] } });
    return;
  }
  send({ seq: 8, type: 'response', request_seq: seq, success: true, command, body: {} });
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

describe('startDapSession', () => {
  let dir: string;
  let script: string;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-host-'));
    script = path.join(dir, 'fake-adapter.js');
    writeFileSync(script, FAKE_ADAPTER_SOURCE, 'utf8');
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('完成握手、断点、继续执行、停止事件与调用栈', async () => {
    const session = await startDapSession({
      command: process.execPath,
      args: [script],
      program: 'main.py',
      cwd: dir,
      timeoutMs: 5000,
    });
    try {
      expect(session.alive).toBe(true);
      const breakpoints = await session.setBreakpoints(path.join(dir, 'main.py'), [3, 5]);
      expect(breakpoints?.breakpoints).toHaveLength(2);
      const frames = await session.stackTrace(1);
      expect(frames[0]).toMatchObject({ name: 'main', line: 3 });
      const stoppedPromise = session.waitForEvent('stopped', 2000);
      await session.continue(1);
      const stopped = await stoppedPromise;
      expect(stopped?.body).toEqual({ reason: 'breakpoint', threadId: 1 });
    } finally {
      session.dispose();
    }
  }, 15_000);

  it('适配器不存在时启动失败', async () => {
    await expect(
      startDapSession({
        command: path.join(dir, 'missing-adapter'),
        program: 'main.py',
        cwd: dir,
        timeoutMs: 2000,
      }),
    ).rejects.toThrow();
  });
});

/** 假 socket 适配器：监听指定端口并在套接字上收发 DAP 帧 */
const FAKE_SOCKET_ADAPTER_SOURCE = String.raw`
const net = require('node:net');
const port = Number(process.argv[2]);
const server = net.createServer((socket) => {
  let buffer = Buffer.alloc(0);
  const send = (payload) => {
    const json = JSON.stringify(payload);
    socket.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
  };
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const sep = buffer.indexOf('\r\n\r\n');
      if (sep < 0) break;
      const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, sep).toString('ascii'));
      if (!match) break;
      const length = Number(match[1]);
      const start = sep + 4;
      if (buffer.length < start + length) break;
      const body = buffer.subarray(start, start + length).toString('utf8');
      buffer = buffer.subarray(start + length);
      const message = JSON.parse(body);
      if (message.type !== 'request') continue;
      const { seq, command } = message;
      send({ seq: 0, type: 'response', request_seq: seq, success: true, command, body: { supportsConfigurationDoneRequest: true } });
      if (command === 'initialize') {
        send({ seq: 0, type: 'event', event: 'initialized' });
      }
      if (command === 'configurationDone') {
        send({ seq: 0, type: 'event', event: 'stopped', body: { reason: 'entry', threadId: 1 } });
      }
    }
  });
});
server.listen(port, '127.0.0.1');
`;

describe('startDapSession socket 模式', () => {
  it('通过 TCP 完成握手并接收停止事件', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dap-socket-'));
    const script = path.join(dir, 'socket-adapter.js');
    writeFileSync(script, FAKE_SOCKET_ADAPTER_SOURCE, 'utf8');
    const session = await startDapSession({
      command: process.execPath,
      args: [script],
      program: 'main.py',
      cwd: dir,
      transport: 'socket',
      socketArgs: (port) => [script, String(port)],
      timeoutMs: 5000,
    });
    try {
      const stopped = await session.waitForEvent('stopped', 3000);
      expect(stopped?.body).toEqual({ reason: 'entry', threadId: 1 });
    } finally {
      session.dispose();
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch {
        // ignore
      }
    }
  }, 20_000);
});
