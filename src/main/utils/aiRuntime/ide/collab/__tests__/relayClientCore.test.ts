/**
 * relay 配置校验与可选连接测试（不触网）。
 */
import {
  CollabRelayClient,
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
