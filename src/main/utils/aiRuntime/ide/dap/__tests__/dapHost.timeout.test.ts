/**
 * DAP 请求超时单测：自适应解析、硬上限与超时/取消后的 pending 清理
 *
 * @jest-environment node
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DAP_REQUEST_HARD_TIMEOUT_MS,
  resolveDapRequestTimeout,
  startDapSession,
} from '../dapHost';

/** 假适配器：echo 立即回包，hang 永不回包，其余默认回包 */
const FAKE_ADAPTER_SOURCE = String.raw`
let buffer = Buffer.alloc(0);
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const respond = (seq, command, body) => send({ seq: 0, type: 'response', request_seq: seq, success: true, command, body: body || {} });
const handle = (m) => {
  if (m.type !== 'request') return;
  if (m.command === 'hang') {
    return;
  }
  if (m.command === 'initialize') {
    respond(m.seq, m.command, { supportsConfigurationDoneRequest: true });
    send({ seq: 1, type: 'event', event: 'initialized' });
    return;
  }
  if (m.command === 'configurationDone') {
    respond(m.seq, m.command);
    send({ seq: 2, type: 'event', event: 'stopped', body: { reason: 'entry', threadId: 1 } });
    return;
  }
  respond(m.seq, m.command, { ok: true });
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

describe('resolveDapRequestTimeout', () => {
  it('无历史时使用基础超时并夹在下限之内', () => {
    expect(resolveDapRequestTimeout({ baseMs: 15_000 })).toBe(15_000);
    expect(resolveDapRequestTimeout({ baseMs: 100 })).toBe(1_000);
  });

  it('按历史耗时自适应放宽', () => {
    expect(
      resolveDapRequestTimeout({ baseMs: 2_000, history: { ewmaMs: 1_000, samples: 2 } }),
    ).toBe(4_000);
    expect(
      resolveDapRequestTimeout({ baseMs: 15_000, history: { ewmaMs: 100, samples: 1 } }),
    ).toBe(15_000);
  });

  it('显式超时优先且受硬上限约束', () => {
    expect(resolveDapRequestTimeout({ baseMs: 5_000, explicitMs: 150 })).toBe(150);
    expect(
      resolveDapRequestTimeout({ baseMs: 5_000, explicitMs: DAP_REQUEST_HARD_TIMEOUT_MS + 1 }),
    ).toBe(DAP_REQUEST_HARD_TIMEOUT_MS);
  });

  it('历史耗时超过硬上限时截断', () => {
    expect(
      resolveDapRequestTimeout({ baseMs: 2_000, history: { ewmaMs: 100_000, samples: 2 } }),
    ).toBe(DAP_REQUEST_HARD_TIMEOUT_MS);
  });
});

describe('startDapSession 超时与取消清理', () => {
  let dir: string;
  let script: string;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-timeout-'));
    script = path.join(dir, 'fake-adapter.js');
    writeFileSync(script, FAKE_ADAPTER_SOURCE, 'utf8');
  });

  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // info Windows 文件句柄延迟释放不影响测试结论
    }
  });

  /** 启动测试会话 */
  async function start() {
    return startDapSession({
      command: process.execPath,
      args: [script],
      program: 'main.py',
      cwd: dir,
      timeoutMs: 5000,
    });
  }

  it('请求超时后清理 pending 且会话仍可继续请求', async () => {
    const session = await start();
    try {
      await expect(session.request('hang', undefined, { timeoutMs: 150 })).rejects.toThrow(
        /超时/,
      );
      const echoed = await session.request('echo');
      expect(echoed.success).toBe(true);
      expect(session.alive).toBe(true);
    } finally {
      session.dispose();
    }
  }, 15_000);

  it('中止信号取消请求后清理 pending 且会话仍可用', async () => {
    const session = await start();
    try {
      const controller = new AbortController();
      const pending = session.request('hang', undefined, { signal: controller.signal });
      setTimeout(() => controller.abort(), 30);
      await expect(pending).rejects.toThrow(/已取消/);
      const echoed = await session.request('echo');
      expect(echoed.success).toBe(true);
    } finally {
      session.dispose();
    }
  }, 15_000);
});
