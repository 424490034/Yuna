/**
 * relay 客户端 host/guest 双角色：发布、加入、非法帧拒绝与断线重连。
 */
import { createRoomSecrets, sealJson } from '../cryptoCore';
import {
  RELAY_RECONNECT_MAX_MS,
  CollabRelayClient,
  type RelaySocketLike,
} from '../relayClientCore';
import { buildRelayFrameMessage, type CollabRelayFrameMessage } from '../relayProtocolCore';
import type { CollabFrame, CollabHostFrame } from '../types';

/** 假 socket 记录发送内容 */
function createFakeSocket(): { socket: RelaySocketLike; sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    socket: {
      send: (data: string) => {
        sent.push(data);
      },
      close: () => undefined,
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
    },
  };
}

/** 解析最后一条发送消息 */
function lastSent(sent: string[]): CollabRelayFrameMessage {
  const parsed = JSON.parse(sent[sent.length - 1] ?? '{}') as CollabRelayFrameMessage;
  return parsed;
}

/** 欢迎帧 */
const WELCOME: CollabHostFrame = {
  v: 1,
  sessionId: 'thread-1',
  seq: 0,
  t: 'welcome',
  roomId: 'room_1',
  entryCount: 0,
  snapshotDigest: 'a'.repeat(64),
  readOnly: true,
  displayName: 'guest',
  baseSeq: 1,
};

describe('collab relay client roles', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('host publishes sealed frames with room binding', () => {
    const secrets = createRoomSecrets('pw');
    if (!secrets) {
      throw new Error('missing secrets');
    }
    const fake = createFakeSocket();
    const client = new CollabRelayClient({ url: 'wss://relay.example/r' }, () => fake.socket);
    client.setBinding({
      roomId: 'room_1',
      senderId: 'host-1',
      role: 'host',
      key: secrets.key,
      salt: secrets.salt,
      verifier: secrets.verifier,
    });
    client.connect();
    fake.socket.onopen?.();
    const join = JSON.parse(fake.sent[0] ?? '{}') as { type: string; role: string };
    expect(join.type).toBe('join');
    expect(join.role).toBe('host');
    fake.sent.length = 0;
    expect(client.publishFrame(WELCOME)).toBe(true);
    const envelope = lastSent(fake.sent);
    expect(envelope.type).toBe('frame');
    expect(envelope.roomId).toBe('room_1');
    expect(envelope.senderId).toBe('host-1');
    expect(envelope.sealed).toBe(true);
    expect(envelope.salt).toBe(secrets.salt);
    client.close();
  });

  it('guest joins and accepts sealed host frames while rejecting illegal messages', () => {
    const secrets = createRoomSecrets('pw');
    if (!secrets) {
      throw new Error('missing secrets');
    }
    const fake = createFakeSocket();
    const frames: CollabFrame[] = [];
    const errors: string[] = [];
    const client = new CollabRelayClient({ url: 'wss://relay.example/r' }, () => fake.socket, {
      onFrame: (frame) => frames.push(frame),
      onError: (code) => errors.push(code),
    });
    client.setBinding({ roomId: 'room_1', senderId: 'guest-1', role: 'guest', passphrase: 'pw' });
    client.connect();
    fake.socket.onopen?.();
    const join = JSON.parse(fake.sent[0] ?? '{}') as { type: string; role: string };
    expect(join.type).toBe('join');
    expect(join.role).toBe('guest');

    const sealed = buildRelayFrameMessage({
      roomId: 'room_1',
      senderId: 'host-1',
      role: 'host',
      sealed: true,
      salt: secrets.salt,
      verifier: secrets.verifier,
      payload: sealJson(secrets.key, WELCOME),
    });
    fake.socket.onmessage?.({ data: JSON.stringify(sealed) });
    expect(frames).toHaveLength(1);
    expect(frames[0].t).toBe('welcome');

    fake.socket.onmessage?.({ data: 'not-json' });
    expect(errors).toContain('invalid-frame');

    fake.socket.onmessage?.({
      data: JSON.stringify({ ...sealed, roomId: 'room_2' }),
    });
    expect(errors).toContain('invalid-field');

    fake.socket.onmessage?.({
      data: JSON.stringify({ ...sealed, senderId: 'host-2' }),
    });
    expect(errors).toContain('forbidden');
    expect(frames).toHaveLength(1);
    expect(client.hostFrameDropCount).toBe(1);

    // 伪造角色：非 host 发送 host 型帧同样被拒绝并计数
    fake.socket.onmessage?.({
      data: JSON.stringify({ ...sealed, senderId: 'evil', role: 'guest' }),
    });
    expect(frames).toHaveLength(1);
    expect(client.hostFrameDropCount).toBe(2);
    client.close();
  });

  it('reconnects with bounded backoff after close', () => {
    jest.useFakeTimers();
    const sockets = [createFakeSocket(), createFakeSocket()];
    let factoryCalls = 0;
    const opens: boolean[] = [];
    const client = new CollabRelayClient(
      { url: 'wss://relay.example/r' },
      () => {
        const next = sockets[factoryCalls];
        factoryCalls += 1;
        return next.socket;
      },
      { onOpen: (isReconnect) => opens.push(isReconnect) },
    );
    client.setBinding({ roomId: 'room_1', senderId: 'guest-1', role: 'guest' });
    expect(client.connect()).toBe('connecting');
    sockets[0].socket.onopen?.();
    expect(client.status).toBe('connected');
    sockets[0].socket.onclose?.();
    expect(client.status).toBe('reconnecting');
    // info 退避含 ±25% 抖动，推进到封顶值保证定时器必然触发
    jest.advanceTimersByTime(RELAY_RECONNECT_MAX_MS);
    expect(factoryCalls).toBe(2);
    sockets[1].socket.onopen?.();
    expect(client.status).toBe('connected');
    expect(opens).toEqual([false, true]);
    client.close();
  });
});
