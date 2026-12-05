/**
 * guest 密钥预载核心测试：成功、超时、失败降级、取消、去重与缓存。
 */
import {
  GuestKeyPreloadService,
  GuestKeyProbeError,
  type GuestKeyMaterial,
  type GuestKeyPreloadInput,
  type GuestKeyPreloadTimers,
  type GuestKeyProbe,
} from '../guestKeyPreloadCore';

/** 可控探针 */
interface DeferredProbe {
  /** 探针 */
  probe: GuestKeyProbe;
  /** 完成 */
  resolve: (material: GuestKeyMaterial) => void;
  /** 失败 */
  reject: (error: Error) => void;
  /** 取消次数 */
  cancelCount: () => number;
}

/** 创建可控探针 */
function createDeferredProbe(): DeferredProbe {
  let cancelCount = 0;
  let resolveProbe: (material: GuestKeyMaterial) => void = () => undefined;
  let rejectProbe: (error: Error) => void = () => undefined;
  const promise = new Promise<GuestKeyMaterial>((resolve, reject) => {
    resolveProbe = resolve;
    rejectProbe = reject;
  });
  return {
    probe: {
      promise,
      cancel: () => {
        cancelCount += 1;
      },
    },
    resolve: material => resolveProbe(material),
    reject: error => rejectProbe(error),
    cancelCount: () => cancelCount,
  };
}

/** 计时器条目 */
interface TimerEntry {
  /** 标识 */
  id: number;
  /** 回调 */
  callback: () => void;
  /** 是否已清理 */
  cleared: boolean;
}

/** 可控计时器 */
function createTimerHarness(): {
  timers: GuestKeyPreloadTimers;
  firePending: () => void;
} {
  const entries: TimerEntry[] = [];
  let nextId = 1;
  return {
    timers: {
      setTimeout: (callback: () => void) => {
        const id = nextId;
        nextId += 1;
        entries.push({ id, callback, cleared: false });
        return id as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimeout: handle => {
        const id = handle as unknown as number;
        const entry = entries.find(item => item.id === id);
        if (entry) {
          entry.cleared = true;
        }
      },
    },
    firePending: () => {
      for (const entry of entries.filter(item => !item.cleared)) {
        entry.cleared = true;
        entry.callback();
      }
    },
  };
}

/** 预载入参 */
const INPUT: GuestKeyPreloadInput = {
  roomId: 'room_1',
  relayUrl: 'wss://relay.example/r',
  passphrase: 'pw',
};

/** 密钥材料 */
const MATERIAL: GuestKeyMaterial = { key: Buffer.from('room-key'), salt: 'salt', verifier: 'verifier' };

describe('GuestKeyPreloadService', () => {
  it('预取成功后缓存并可被进房会话取出', async () => {
    const harness = createTimerHarness();
    const queue: DeferredProbe[] = [];
    let now = 1_000;
    const service = new GuestKeyPreloadService({
      probeFactory: () => {
        const deferred = createDeferredProbe();
        queue.push(deferred);
        return deferred.probe;
      },
      timers: harness.timers,
      now: () => now,
      ttlMs: 60_000,
    });
    const first = service.preload(INPUT);
    queue[0].resolve(MATERIAL);
    await expect(first).resolves.toEqual({ ok: true, status: 'ready', cached: false });

    const second = await service.preload(INPUT);
    expect(second).toEqual({ ok: true, status: 'ready', cached: true });
    expect(queue).toHaveLength(1);

    now += 120_000;
    const third = service.preload(INPUT);
    expect(queue).toHaveLength(2);
    queue[1].resolve(MATERIAL);
    await expect(third).resolves.toEqual({ ok: true, status: 'ready', cached: false });

    expect(service.take(INPUT)).toEqual(MATERIAL);
    expect(service.take(INPUT)).toBeNull();
  });

  it('超时后归类为 timeout 并取消探针', async () => {
    const harness = createTimerHarness();
    const deferred = createDeferredProbe();
    const service = new GuestKeyPreloadService({
      probeFactory: () => deferred.probe,
      timers: harness.timers,
    });
    const promise = service.preload(INPUT);
    harness.firePending();
    await expect(promise).resolves.toMatchObject({ ok: false, code: 'timeout' });
    expect(deferred.cancelCount()).toBe(1);
  });

  it('预取失败降级，可重试成功', async () => {
    const harness = createTimerHarness();
    const queue: DeferredProbe[] = [];
    const service = new GuestKeyPreloadService({
      probeFactory: () => {
        const deferred = createDeferredProbe();
        queue.push(deferred);
        return deferred.probe;
      },
      timers: harness.timers,
    });
    const first = service.preload(INPUT);
    queue[0].reject(new GuestKeyProbeError('invalid-passphrase', '口令错误'));
    await expect(first).resolves.toMatchObject({ ok: false, code: 'invalid-passphrase' });

    const retry = service.preload(INPUT);
    expect(queue).toHaveLength(2);
    queue[1].resolve(MATERIAL);
    await expect(retry).resolves.toEqual({ ok: true, status: 'ready', cached: false });
  });

  it('取消进行中的预取返回 cancelled 并清理在途请求', async () => {
    const harness = createTimerHarness();
    const deferred = createDeferredProbe();
    const service = new GuestKeyPreloadService({
      probeFactory: () => deferred.probe,
      timers: harness.timers,
    });
    const promise = service.preload(INPUT);
    expect(service.cancel(INPUT)).toBe(true);
    await expect(promise).resolves.toMatchObject({ ok: false, code: 'cancelled' });
    expect(deferred.cancelCount()).toBe(1);
    expect(service.cancel(INPUT)).toBe(false);
  });

  it('相同凭证并发预取复用同一 Promise 且只发起一次探针', async () => {
    const harness = createTimerHarness();
    const queue: DeferredProbe[] = [];
    const service = new GuestKeyPreloadService({
      probeFactory: () => {
        const deferred = createDeferredProbe();
        queue.push(deferred);
        return deferred.probe;
      },
      timers: harness.timers,
    });
    const first = service.preload(INPUT);
    const second = service.preload(INPUT);
    expect(first).toBe(second);
    expect(queue).toHaveLength(1);
    queue[0].resolve(MATERIAL);
    await expect(first).resolves.toMatchObject({ ok: true });
  });

  it('缺少口令直接成功且不发起探针', async () => {
    const harness = createTimerHarness();
    let calls = 0;
    const service = new GuestKeyPreloadService({
      probeFactory: () => {
        calls += 1;
        return createDeferredProbe().probe;
      },
      timers: harness.timers,
    });
    await expect(service.preload({ ...INPUT, passphrase: '  ' })).resolves.toEqual({
      ok: true,
      status: 'ready',
      cached: false,
    });
    expect(calls).toBe(0);
  });

  it('缺少 relay 地址归类为 relay-invalid', async () => {
    const harness = createTimerHarness();
    const service = new GuestKeyPreloadService({
      probeFactory: () => createDeferredProbe().probe,
      timers: harness.timers,
    });
    await expect(service.preload({ ...INPUT, relayUrl: ' ' })).resolves.toMatchObject({
      ok: false,
      code: 'relay-invalid',
    });
  });
});
