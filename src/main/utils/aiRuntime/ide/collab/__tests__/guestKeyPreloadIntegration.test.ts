/**
 * guest 密钥预载与会话集成测试：预载密钥可直接注入进房会话。
 */
import { EventEmitter } from 'node:events';
import { createRoomSecrets, sealJson } from '../cryptoCore';
import { CollabRelayGuestSession } from '../relayGuestSession';
import { buildRelayFrameMessage } from '../relayProtocolCore';
import type { RelaySocketLike } from '../relayClientCore';
import type { CollabHostFrame } from '../types';

/** 假 socket */
function createFakeSocket(): RelaySocketLike {
  return {
    send: () => undefined,
    close: () => undefined,
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
  };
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

describe('guest key preload integration', () => {
  it('预载密钥直接注入会话，无需等待口令派生', () => {
    const secrets = createRoomSecrets('pw');
    if (!secrets) {
      throw new Error('missing secrets');
    }
    const socket = createFakeSocket();
    const session = new CollabRelayGuestSession({
      roomId: 'room_1',
      guestId: 'guest-1',
      config: { url: 'wss://relay.example/r' },
      socketFactory: () => socket,
      events: new EventEmitter(),
      keyMaterial: { key: secrets.key, salt: secrets.salt, verifier: secrets.verifier },
    });
    socket.onopen?.();
    socket.onmessage?.({
      data: JSON.stringify(
        buildRelayFrameMessage({
          roomId: 'room_1',
          senderId: 'host-1',
          role: 'host',
          sealed: true,
          salt: secrets.salt,
          verifier: secrets.verifier,
          payload: sealJson(secrets.key, WELCOME),
        }),
      ),
    });
    expect(session.roomView().hostId).toBe('host-1');
    session.dispose();
  });
});
