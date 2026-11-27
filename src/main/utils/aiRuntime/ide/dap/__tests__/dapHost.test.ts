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
process.stderr.write(
  'env-guard PAGER=' + (process.env.PAGER || 'none') +
  ' GCM=' + (process.env.GCM_INTERACTIVE || 'none') +
  ' SEQ=' + (process.env.GIT_SEQUENCE_EDITOR || 'none') +
  ' TERM=' + (process.env.TERM || 'none') + '\n'
);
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

  it('适配器子进程注入非交互环境（分页器/GCM/序列编辑器）', async () => {
    const session = await startDapSession({
      command: process.execPath,
      args: [script],
      program: 'main.py',
      cwd: dir,
      timeoutMs: 5000,
    });
    try {
      await session.request('initialize', { adapterID: 'test' });
      await new Promise((resolve) => setTimeout(resolve, 150));
      const output = session.output().text;
      expect(output).toContain('env-guard PAGER=cat');
      expect(output).toContain('GCM=never');
      expect(output).toContain('SEQ=true');
      expect(output).toContain('TERM=dumb');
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
process.stderr.write(
  'env-guard PAGER=' + (process.env.PAGER || 'none') +
  ' GCM=' + (process.env.GCM_INTERACTIVE || 'none') + '\n'
);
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
      await new Promise((resolve) => setTimeout(resolve, 150));
      const output = session.output().text;
      expect(output).toContain('env-guard PAGER=cat');
      expect(output).toContain('GCM=never');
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

describe('DAP 生命周期', () => {
  it('适配器退出时等待者立即结算', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dap-exit-'));
    const session = await startDapSession({
      command: process.execPath,
      args: ['-e', 'setTimeout(() => process.exit(0), 80)'],
      program: 'main.js',
      cwd: dir,
      autoHandshake: false,
      timeoutMs: 1000,
    });
    try {
      const started = Date.now();
      const result = await Promise.race([
        session.waitForEvent('initialized', 5000),
        new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 2000)),
      ]);
      expect(result).not.toBe('timeout');
      expect(result).toBeUndefined();
      expect(Date.now() - started).toBeLessThan(1500);
    } finally {
      session.dispose();
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  }, 10_000);

  // info Windows 下子进程关闭 stdout 管道不会在存活期间通知父进程，仅在进程退出后触发 end，故跳过
  (process.platform === 'win32' ? it.skip : it)('stdout 正常结束后宽限结算挂起请求，不等自身超时', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dap-stdout-end-'));
    const script = path.join(dir, 'stdout-end-adapter.js');
    writeFileSync(
      script,
      String.raw`
let buffer = Buffer.alloc(0);
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const handle = (message) => {
  if (message.type !== 'request') return;
  if (message.command === 'hang') return;
  send({ seq: 1, type: 'response', request_seq: message.seq, success: true, command: message.command, body: {} });
  if (message.command === 'closeStdout') setImmediate(() => process.stdout.end());
};
process.stdin.on('data', (chunk) => {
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
    handle(JSON.parse(body));
  }
});
setInterval(() => {}, 1000);
`,
      'utf8',
    );
    const session = await startDapSession({
      command: process.execPath,
      args: [script],
      program: 'main.js',
      cwd: dir,
      autoHandshake: false,
      timeoutMs: 5000,
    });
    try {
      const pending = session.request('hang', undefined, { timeoutMs: 10_000 });
      await session.request('closeStdout');
      const started = Date.now();
      await expect(pending).rejects.toThrow(/输出流|连接已关闭/);
      expect(Date.now() - started).toBeLessThan(1500);
    } finally {
      session.dispose();
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  }, 10_000);

  it('socket 启动失败快速拒绝', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dap-socket-fail-'));
    try {
      await expect(
        startDapSession({
          command: process.execPath,
          args: ['-e', 'setInterval(() => {}, 1000)'],
          program: 'main.js',
          cwd: dir,
          transport: 'socket',
          socketTimeoutMs: 300,
          autoHandshake: false,
          timeoutMs: 1000,
        }),
      ).rejects.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  }, 10_000);
});
