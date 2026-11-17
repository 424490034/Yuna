/**
 * DAP 回连套接字核心单测（真实子进程、回连配对、超时路径）
 *
 * @jest-environment node
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startDapSocketSession } from '../dapSocketCore';
import { findDapAdapter } from '../dapAdapters';

/** 假回连适配器：拨号连接宿主监听端口并在套接字上收发 DAP 帧 */
const FAKE_DIALBACK_ADAPTER_SOURCE = String.raw`
const net = require('node:net');
process.stderr.write(
  'env-guard PAGER=' + (process.env.PAGER || 'none') +
  ' GCM=' + (process.env.GCM_INTERACTIVE || 'none') + '\n'
);
const clientAddr = process.argv.find((item) => item.startsWith('--client-addr=')) || '';
const port = Number(clientAddr.split(':')[1]);
const socket = net.connect({ host: '127.0.0.1', port });
let buffer = Buffer.alloc(0);
let seq = 100;
const send = (payload) => {
  const json = JSON.stringify(payload);
  socket.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const respond = (requestSeq, command, body) => send({ seq: 0, type: 'response', request_seq: requestSeq, success: true, command, body: body || {} });
const emitStopped = (reason) => send({ seq: ++seq, type: 'event', event: 'stopped', body: { reason, threadId: 1 } });
socket.on('connect', () => send({ seq: ++seq, type: 'event', event: 'output', body: { output: 'dialback-ready\n' } }));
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
    const { seq: requestSeq, command } = message;
    if (command === 'initialize') {
      respond(requestSeq, command, { supportsConfigurationDoneRequest: true });
      send({ seq: ++seq, type: 'event', event: 'initialized' });
      continue;
    }
    if (command === 'configurationDone') {
      respond(requestSeq, command);
      emitStopped('entry');
      continue;
    }
    if (command === 'continue') {
      respond(requestSeq, command);
      emitStopped('breakpoint');
      continue;
    }
    if (command === 'threads') {
      respond(requestSeq, command, { threads: [{ id: 1, name: 'main' }] });
      continue;
    }
    respond(requestSeq, command);
  }
});
process.stderr.write('dialback-adapter-ready\n');
`;

describe('startDapSocketSession 回连模式', () => {
  let dir: string;
  let script: string;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-dialback-'));
    script = path.join(dir, 'dialback-adapter.js');
    writeFileSync(script, FAKE_DIALBACK_ADAPTER_SOURCE, 'utf8');
  });

  afterAll(() => {
    // info Windows 下子进程退出后文件句柄可能延迟释放：清理失败不影响测试结论
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // ignore
    }
  });

  it('适配器回连后完成握手并收发请求与事件', async () => {
    const session = await startDapSocketSession({
      command: process.execPath,
      args: [script],
      cwd: dir,
      timeoutMs: 5000,
    });
    try {
      expect(session.alive).toBe(true);
      expect(typeof session.port).toBe('number');
      const initialized = session.waitForEvent('initialized', 3000);
      await session.request('initialize', { adapterID: 'test' });
      await session.request('launch', { program: 'main.py', cwd: dir });
      await initialized;
      const stopped = session.waitForEvent('stopped', 3000);
      await session.request('configurationDone');
      expect((await stopped)?.body).toEqual({ reason: 'entry', threadId: 1 });
      const threads = await session.request('threads');
      expect((threads.body as { threads: unknown[] }).threads).toHaveLength(1);
      const output = session.output();
      expect(output.text).toContain('dialback-ready');
      expect(output.text).toContain('dialback-adapter-ready');
      expect(output.text).toContain('env-guard PAGER=cat');
      expect(output.text).toContain('GCM=never');
    } finally {
      session.dispose();
    }
  }, 15_000);

  it('适配器回连后终止事件等待立即结算', async () => {
    const session = await startDapSocketSession({
      command: process.execPath,
      args: [script],
      cwd: dir,
      timeoutMs: 5000,
    });
    const stopped = session.waitForEvent('stopped', 5000);
    session.dispose();
    const started = Date.now();
    expect(await stopped).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(2000);
  }, 10_000);

  it('适配器不回连时超时快速失败', async () => {
    const started = Date.now();
    await expect(
      startDapSocketSession({
        command: process.execPath,
        args: ['-e', 'setInterval(() => {}, 1000)'],
        cwd: dir,
        socketTimeoutMs: 500,
        timeoutMs: 2000,
      }),
    ).rejects.toThrow('回连');
    expect(Date.now() - started).toBeLessThan(4000);
  }, 10_000);

  it('适配器在回连前退出时启动失败', async () => {
    await expect(
      startDapSocketSession({
        command: process.execPath,
        args: ['-e', 'process.exit(2)'],
        cwd: dir,
        socketTimeoutMs: 3000,
        timeoutMs: 2000,
      }),
    ).rejects.toThrow('退出');
  }, 10_000);

  it('dlv 内置登记走回连 socket 启动形态', () => {
    expect(findDapAdapter('dlv')?.transport).toBe('reverse');
  });
});
