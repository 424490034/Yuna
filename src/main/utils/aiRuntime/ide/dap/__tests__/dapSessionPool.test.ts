/**
 * DAP 空闲会话池单测：签名稳定性、引用计数保护、TTL 与崩溃剔除
 *
 * @jest-environment node
 */

import {
  DapSessionPool,
  buildDapSessionSignature,
  type DapPoolHost,
} from '../dapSessionPool';

/** 测试宿主：记录释放次数并支持模拟崩溃 */
class TestHost implements DapPoolHost {
  /** 存活标记 */
  alive = true;
  /** 释放次数 */
  disposeCount = 0;
  /** 释放宿主 */
  dispose = (): void => {
    this.disposeCount += 1;
    this.alive = false;
  };
}

/** 池载荷 */
interface TestPayload extends Record<string, unknown> {
  /** 版本标记 */
  version: number;
}

/** 创建测试池 */
function createPool(now: { value: number }): DapSessionPool<TestHost, TestPayload> {
  return new DapSessionPool<TestHost, TestPayload>({
    ttlMs: 10_000,
    sweepMs: 60_000,
    now: () => now.value,
  });
}

/** 入池载荷 */
const PAYLOAD: TestPayload = { version: 1 };

describe('DapSessionPool', () => {
  it('签名对等价配置稳定、对配置变化敏感', () => {
    const base = {
      adapterId: 'debugpy',
      command: 'C:\\Python\\python.exe',
      args: ['-m', 'debugpy.adapter'],
      cwd: 'D:\\work',
      program: 'D:\\work\\main.py',
      launch: { stopOnEntry: true, program: 'D:\\work\\main.py' },
    };
    const same = buildDapSessionSignature({
      ...base,
      launch: { program: 'D:\\work\\main.py', stopOnEntry: true },
    });
    expect(same).toBe(buildDapSessionSignature(base));
    expect(buildDapSessionSignature({ ...base, program: 'D:\\work\\other.py' })).not.toBe(
      buildDapSessionSignature(base),
    );
    expect(
      buildDapSessionSignature({ ...base, launch: { ...base.launch, stopOnEntry: false } }),
    ).not.toBe(buildDapSessionSignature(base));
  });

  it('引用计数保护在用会话，释放后才按 TTL 回收', () => {
    const now = { value: 1_000 };
    const pool = createPool(now);
    const host = new TestHost();
    pool.park({ signature: 'sig', host, payload: PAYLOAD });
    const entry = pool.acquire('sig');
    expect(entry?.refCount).toBe(1);
    now.value += 20_000;
    expect(pool.sweep(now.value)).toBe(0);
    expect(host.disposeCount).toBe(0);
    if (entry) {
      pool.release(entry, { version: 2 });
    }
    now.value += 20_000;
    expect(pool.sweep(now.value)).toBe(1);
    expect(host.disposeCount).toBe(1);
    pool.disposeAll();
  });

  it('崩溃宿主在巡检中被剔除并释放', () => {
    const now = { value: 1_000 };
    const pool = createPool(now);
    const host = new TestHost();
    pool.park({ signature: 'sig', host, payload: PAYLOAD });
    host.alive = false;
    expect(pool.sweep(now.value)).toBe(1);
    expect(pool.size()).toBe(0);
    expect(host.disposeCount).toBe(1);
    pool.disposeAll();
  });

  it('已崩溃宿主再次取用被拒绝', () => {
    const now = { value: 1_000 };
    const pool = createPool(now);
    const host = new TestHost();
    pool.park({ signature: 'sig', host, payload: PAYLOAD });
    host.alive = false;
    expect(pool.acquire('sig')).toBeUndefined();
    expect(pool.size()).toBe(0);
    pool.disposeAll();
  });

  it('回收事件携带 TTL/崩溃/退出原因', () => {
    const now = { value: 1_000 };
    const reasons: string[] = [];
    const pool = new DapSessionPool<TestHost, TestPayload>({
      ttlMs: 1_000,
      sweepMs: 60_000,
      now: () => now.value,
      onDiscard: (event) => reasons.push(event.reason),
    });
    pool.park({ signature: 'ttl', host: new TestHost(), payload: PAYLOAD });
    now.value += 2_000;
    pool.sweep(now.value);
    const crashed = new TestHost();
    pool.park({ signature: 'crash', host: crashed, payload: PAYLOAD });
    crashed.alive = false;
    pool.sweep(now.value);
    pool.park({ signature: 'shutdown', host: new TestHost(), payload: PAYLOAD });
    pool.disposeAll();
    expect(reasons).toEqual(['ttl', 'crash', 'shutdown']);
  });
});
