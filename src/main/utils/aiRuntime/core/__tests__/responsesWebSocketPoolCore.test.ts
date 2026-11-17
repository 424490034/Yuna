/**
 * @jest-environment node
 */
// info responsesWebSocketPoolCore 单元测试 — 复用、空闲回收、失败冷却与熔断

import {
  ResponsesWebSocketPool,
  responsesWebSocketAuthFingerprint,
  responsesWebSocketPoolKey,
} from '../responsesWebSocketPoolCore';
import type { ResponsesSocketLike } from '../responsesWebSocketTransportCore';

/** 假 socket（构造后自动完成握手） */
class FakeSocket implements ResponsesSocketLike {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  closed = false;

  constructor() {
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }

  send(): void {}

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }
}

/** 构造连接池（短窗口便于真实计时） */
function createPool(
  overrides?: Partial<{ idleReuseMs: number; cooldownMs: number; maxReconnect: number }>,
): ResponsesWebSocketPool {
  return new ResponsesWebSocketPool({
    createSocket: () => new FakeSocket(),
    connectTimeoutMs: 1000,
    firstEventTimeoutMs: 1000,
    idleTimeoutMs: 1000,
    idleReuseMs: overrides?.idleReuseMs ?? 30,
    cooldownMs: overrides?.cooldownMs ?? 50,
    maxReconnect: overrides?.maxReconnect ?? 2,
  });
}

/** 等待若干毫秒 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

const SCOPE = {
  provider: 'openai',
  url: 'wss://example.com/v1/responses',
  modelId: 'gpt-5',
  sessionId: 's1',
  authFingerprint: 'fp-primary',
  headers: { Authorization: 'Bearer test' },
};

describe('ResponsesWebSocketPool', () => {
  it('空闲窗口内复用同一连接', async () => {
    const pool = createPool();
    const key = responsesWebSocketPoolKey(SCOPE);
    const first = pool.acquire(key, SCOPE);
    await first.connect();
    pool.release(key, first, true);
    const second = pool.acquire(key, SCOPE);
    expect(second).toBe(first);
  });

  it('空闲超时后回收连接', async () => {
    const pool = createPool({ idleReuseMs: 20 });
    const key = responsesWebSocketPoolKey(SCOPE);
    const connection = pool.acquire(key, SCOPE);
    await connection.connect();
    pool.release(key, connection, true);
    await delay(40);
    expect(pool.size).toBe(0);
    const next = pool.acquire(key, SCOPE);
    expect(next).not.toBe(connection);
  });

  it('失败进入冷却，成功清零冷却', () => {
    const pool = createPool({ cooldownMs: 1000, maxReconnect: 3 });
    const key = responsesWebSocketPoolKey(SCOPE);
    pool.recordFailure(key);
    expect(pool.isAvailable(key)).toBe(false);
    pool.recordSuccess(key);
    expect(pool.isAvailable(key)).toBe(true);
  });

  it('连续失败达上限后固定 HTTP+SSE', () => {
    const pool = createPool({ cooldownMs: 1, maxReconnect: 2 });
    const key = responsesWebSocketPoolKey(SCOPE);
    pool.recordFailure(key, 0);
    pool.recordFailure(key, 0);
    expect(pool.isAvailable(key, 10_000)).toBe(false);
  });

  it('参数变化时清空连接并替换参数', async () => {
    const pool = createPool({ cooldownMs: 50 });
    const key = responsesWebSocketPoolKey(SCOPE);
    const connection = pool.acquire(key, SCOPE);
    await connection.connect();
    pool.release(key, connection, true);
    expect(pool.size).toBe(1);
    const changed = pool.configure({
      createSocket: () => new FakeSocket(),
      connectTimeoutMs: 1000,
      firstEventTimeoutMs: 1000,
      idleTimeoutMs: 1000,
      idleReuseMs: 30,
      cooldownMs: 1000,
      maxReconnect: 2,
    });
    expect(changed).toBe(true);
    expect(pool.size).toBe(0);
    pool.recordFailure(key, 0);
    expect(pool.isAvailable(key, 100)).toBe(false);
  });

  it('参数不变时保留既有连接', async () => {
    const pool = createPool();
    const key = responsesWebSocketPoolKey(SCOPE);
    const connection = pool.acquire(key, SCOPE);
    await connection.connect();
    pool.release(key, connection, true);
    const changed = pool.configure({
      createSocket: () => new FakeSocket(),
      connectTimeoutMs: 1000,
      firstEventTimeoutMs: 1000,
      idleTimeoutMs: 1000,
      idleReuseMs: 30,
      cooldownMs: 50,
      maxReconnect: 2,
    });
    expect(changed).toBe(false);
    expect(pool.size).toBe(1);
    expect(pool.acquire(key, SCOPE)).toBe(connection);
  });

  it('不同会话键互不影响', () => {
    const pool = createPool();
    const keyA = responsesWebSocketPoolKey(SCOPE);
    const keyB = responsesWebSocketPoolKey({ ...SCOPE, sessionId: 's2' });
    pool.recordFailure(keyA, 0);
    pool.recordFailure(keyA, 0);
    expect(pool.isAvailable(keyA, 10_000)).toBe(false);
    expect(pool.isAvailable(keyB, 10_000)).toBe(true);
  });
});

describe('responsesWebSocketAuthFingerprint', () => {
  it('不同 API Key 生成不同指纹（连接池键隔离账户）', () => {
    const base = { provider: 'openai', headers: { Authorization: 'Bearer key-a' } };
    const first = responsesWebSocketAuthFingerprint({ ...base, accountKey: 'key-a' });
    const second = responsesWebSocketAuthFingerprint({
      provider: 'openai',
      accountKey: 'key-b',
      headers: { Authorization: 'Bearer key-b' },
    });
    expect(first).not.toBe(second);
    // info 不可逆 hash：不泄露原始 Key
    expect(first).not.toContain('key-a');
    expect(first).toHaveLength(32);
  });

  it('同 Key 但鉴权头变体不同 → 不同指纹', () => {
    const first = responsesWebSocketAuthFingerprint({
      provider: 'openai',
      accountKey: 'key-a',
      headers: { Authorization: 'Bearer key-a', 'OpenAI-Organization': 'org-1' },
    });
    const second = responsesWebSocketAuthFingerprint({
      provider: 'openai',
      accountKey: 'key-a',
      headers: { Authorization: 'Bearer key-a', 'OpenAI-Organization': 'org-2' },
    });
    expect(first).not.toBe(second);
  });

  it('相同 provider/Key/鉴权头 → 指纹稳定（可复用连接）', () => {
    const input = {
      provider: 'openai',
      accountKey: 'key-a',
      headers: { Authorization: 'Bearer key-a' },
    };
    expect(responsesWebSocketAuthFingerprint(input)).toBe(
      responsesWebSocketAuthFingerprint(input),
    );
  });

  it('池键包含 provider 与鉴权指纹：不同账户不共享连接', () => {
    const keyA = responsesWebSocketPoolKey(SCOPE);
    const keyB = responsesWebSocketPoolKey({ ...SCOPE, authFingerprint: 'fp-secondary' });
    const keyC = responsesWebSocketPoolKey({ ...SCOPE, provider: 'openai-compatible' });
    expect(keyA).not.toBe(keyB);
    expect(keyA).not.toBe(keyC);
    expect(keyA).toContain('openai');
    expect(keyA).toContain('fp-primary');
  });
});
