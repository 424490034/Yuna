/**
 * relay guest 密钥探针测试：真实密钥派生链、口令错误与取消关闭。
 */
import { createRoomSecrets, sealJson } from '../cryptoCore';
import { buildRelayFrameMessage } from '../relayProtocolCore';
import type { RelaySocketLike } from '../relayClientCore';
import { createRelayGuestKeyProbe } from '../relayGuestKeyProbe';
import type { CollabHostFrame } from '../types';

/** 假 socket */
function createFakeSocket(): { socket: RelaySocketLike; sent: string[]; closedCount: () => number } {
  const sent: string[] = [];
  let closed = 0;
  return {
    sent,
    closedCount: () => closed,
    socket: {
      send: (data: string) => {
        sent.push(data);
      },
      close: () => {
        closed += 1;
      },
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
    },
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

describe('createRelayGuestKeyProbe', () => {
  it('收到 host 密封帧后派生房间密钥', async () => {
    const secrets = createRoomSecrets('pw');
    if (!secrets) {
      throw new Error('missing secrets');
    }
    const fake = createFakeSocket();
    const probe = createRelayGuestKeyProbe(
      { roomId: 'room_1', relayUrl: 'wss://relay.example/r', passphrase: 'pw' },
      { socketFactory: () => fake.socket },
    );
    fake.socket.onopen?.();
    fake.socket.onmessage?.({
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
    const material = await probe.promise;
    expect(material.key.equals(secrets.key)).toBe(true);
    expect(material.salt).toBe(secrets.salt);
    expect(material.verifier).toBe(secrets.verifier);
  });

  it('口令与校验值不匹配时归类为 invalid-passphrase', async () => {
    const secrets = createRoomSecrets('pw');
    if (!secrets) {
      throw new Error('missing secrets');
    }
    const fake = createFakeSocket();
    const probe = createRelayGuestKeyProbe(
      { roomId: 'room_1', relayUrl: 'wss://relay.example/r', passphrase: 'wrong' },
      { socketFactory: () => fake.socket },
    );
    fake.socket.onopen?.();
    fake.socket.onmessage?.({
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
    await expect(probe.promise).rejects.toMatchObject({ code: 'invalid-passphrase' });
  });

  it('取消探针会关闭连接', () => {
    const fake = createFakeSocket();
    const probe = createRelayGuestKeyProbe(
      { roomId: 'room_1', relayUrl: 'wss://relay.example/r', passphrase: 'pw' },
      { socketFactory: () => fake.socket },
    );
    probe.promise.catch(() => undefined);
    expect(fake.closedCount()).toBe(0);
    probe.cancel();
    expect(fake.closedCount()).toBe(1);
  });
});
