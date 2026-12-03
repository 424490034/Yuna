/**
 * relay 配置校验与可选连接测试（不触网）。
 */
import {
  CollabRelayClient,
  RelayBackoff,
  normalizeRelayConfig,
  relayDisabledStatus,
  type RelaySocketLike,
} from '../relayClientCore';

/** 可观测的假 socket */
function fakeSocket(): { socket: RelaySocketLike; sent: string[]; closed: boolean } {
  const sent: string[] = [];
  const state = { closed: false };
  const socket: RelaySocketLike = {
    send: (data: string) => {
      sent.push(data);
    },
    close: () => {
      state.closed = true;
    },
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
  };
  return { socket, sent, get closed() {
    return state.closed;
  } };
}

describe('collab relay client', () => {
  it('treats empty url as disabled without connecting', () => {
    const parsed = normalizeRelayConfig({ url: '   ' });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value).toBeUndefined();
    }
    expect(relayDisabledStatus()).toEqual({ enabled: false, status: 'disabled', origin: '' });
  });

  it('rejects non ws schemes and insecure remote urls', () => {
    expect(normalizeRelayConfig({ url: 'https://relay.example' }).ok).toBe(false);
    expect(normalizeRelayConfig({ url: 'ws://relay.example/r' }).ok).toBe(false);
    expect(normalizeRelayConfig({ url: 'ws://localhost:8080/r' }).ok).toBe(true);
    expect(normalizeRelayConfig({ url: 'wss://relay.example/r' }).ok).toBe(true);
  });

  it('connects through the injected socket and sends the token once', () => {
    const fake = fakeSocket();
    const client = new CollabRelayClient(
      { url: 'wss://relay.example/r', token: 'secret-token' },
      () => fake.socket
    );
    expect(client.connect()).toBe('connecting');
    fake.socket.onopen?.();
    expect(client.status).toBe('connected');
    expect(fake.sent).toEqual([JSON.stringify({ type: 'auth', token: 'secret-token' })]);
    expect(client.send({ type: 'frame' })).toBe(true);
    client.close();
    expect(client.status).toBe('disabled');
    expect(fake.closed).toBe(true);
  });

  it('never exposes the token in describe()', () => {
    const client = new CollabRelayClient({ url: 'wss://relay.example/r?token=x', token: 'top-secret' }, () => fakeSocket().socket);
    const described = client.describe();
    expect(described.origin).toBe('wss://relay.example');
    expect(JSON.stringify(described)).not.toContain('top-secret');
  });

  it('reports unsupported when the socket factory throws', () => {
    const client = new CollabRelayClient({ url: 'wss://relay.example/r' }, () => {
      throw new Error('no websocket');
    });
    expect(client.connect()).toBe('unsupported');
  });
});

describe('RelayBackoff', () => {
  /** 采集调度延迟的假定时器 */
  function createDelayHarness(random: () => number): {
    delays: number[];
    deps: {
      setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
      clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
      random: () => number;
    };
  } {
    const delays: number[] = [];
    return {
      delays,
      deps: {
        setTimeout: (_callback: () => void, delayMs: number) => {
          delays.push(delayMs);
          return delays.length as unknown as ReturnType<typeof setTimeout>;
        },
        clearTimeout: (_handle: ReturnType<typeof setTimeout>) => undefined,
        random,
      },
    };
  }

  it('attempt 递增且抖动落在 ±25% 区间', () => {
    const low = createDelayHarness(() => 0);
    const lowBackoff = new RelayBackoff(low.deps);
    lowBackoff.schedule(0, () => undefined);
    lowBackoff.schedule(1, () => undefined);
    lowBackoff.schedule(2, () => undefined);
    expect(low.delays).toEqual([750, 1_500, 3_000]);

    const high = createDelayHarness(() => 1);
    const highBackoff = new RelayBackoff(high.deps);
    highBackoff.schedule(0, () => undefined);
    highBackoff.schedule(1, () => undefined);
    expect(high.delays).toEqual([1_250, 2_500]);
  });

  it('maxMs 覆盖本次退避上限', () => {
    const harness = createDelayHarness(() => 0.5);
    const backoff = new RelayBackoff(harness.deps);
    backoff.schedule(10, () => undefined, 2_000);
    expect(harness.delays).toEqual([2_000]);
  });
});
