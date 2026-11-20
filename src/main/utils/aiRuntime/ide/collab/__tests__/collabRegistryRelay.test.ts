/**
 * 注册表 relay 集成：host 发布本地帧、guest 经 relay 加入并收到快照。
 */
import { CollabRegistry } from '../collabRegistry';
import { CollabRelayClient, type RelaySocketLike } from '../relayClientCore';
import type { CollabSessionSource } from '../sessionSource';
import type { CollabEntry, CollabHostFrame } from '../types';

/** 假 socket 记录发送内容与关闭次数 */
interface FakeSocket {
  socket: RelaySocketLike;
  sent: string[];
  closed: number;
}

/** 创建假 socket */
function createFakeSocket(): FakeSocket {
  const sent: string[] = [];
  const fake: FakeSocket = {
    sent,
    closed: 0,
    socket: {
      send: (data: string) => {
        sent.push(data);
      },
      close: () => {
        fake.closed += 1;
      },
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
    },
  };
  return fake;
}

/** 简单会话源 */
function createSource(initial: CollabEntry[]): CollabSessionSource {
  return {
    readEntries: () => initial,
    subscribe: () => () => undefined,
  };
}

describe('CollabRegistry relay integration', () => {
  it('publishes host frames and lets a guest join through relay', () => {
    const sockets = [createFakeSocket(), createFakeSocket()];
    let nextIndex = 0;
    const nextSocket = (): RelaySocketLike => {
      const current = sockets[nextIndex];
      nextIndex += 1;
      return current.socket;
    };
    const registry = new CollabRegistry({
      source: createSource([{ id: 'e1', kind: 'message', role: 'user', content: 'hello' }]),
      relayFactory: config => new CollabRelayClient(config, nextSocket),
      relaySocketFactory: nextSocket,
    });
    const created = registry.createRoom({
      hostId: 'h1',
      sessionId: 'thread-1',
      passphrase: 'pw',
      relayUrl: 'wss://relay.example/r',
    });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const hostSocket = sockets[0];
    hostSocket.socket.onopen?.();
    hostSocket.sent.length = 0;
    const roomId = created.value.room.roomId;

    const joined = registry.joinRelayRoom({
      roomId,
      guestId: 'g1',
      displayName: 'Guest',
      passphrase: 'pw',
      relayUrl: 'wss://relay.example/r',
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) {
      return;
    }
    expect(joined.value.room.relayEnabled).toBe(true);
    const guestSocket = sockets[1];
    guestSocket.socket.onopen?.();

    // 模拟 relay 通知 host：guest 已加入，host 应回发目标快照
    hostSocket.socket.onmessage?.({
      data: JSON.stringify({
        v: 1,
        type: 'peer-joined',
        roomId,
        senderId: 'g1',
        role: 'guest',
        displayName: 'Guest',
      }),
    });
    expect(hostSocket.sent.length).toBeGreaterThan(0);
    for (const raw of hostSocket.sent) {
      const envelope = JSON.parse(raw) as { type: string; targetId?: string };
      if (envelope.type === 'frame' && envelope.targetId === 'g1') {
        guestSocket.socket.onmessage?.({ data: raw });
      }
    }

    const polled = registry.pollGuest(roomId, 'g1', 0);
    expect(polled.ok).toBe(true);
    if (!polled.ok) {
      return;
    }
    const types = polled.value.frames.map(frame => frame.t);
    expect(types).toContain('welcome');
    expect(types).toContain('snapshot-chunk');
    expect(types).toContain('state');
    const snapshot = polled.value.frames.find(
      (frame): frame is CollabHostFrame & { t: 'snapshot-chunk' } => frame.t === 'snapshot-chunk',
    );
    expect(snapshot?.entries[0]?.content).toBe('hello');

    const hostStatus = registry.status(roomId, 'h1');
    expect(hostStatus.ok).toBe(true);
    if (hostStatus.ok) {
      expect(hostStatus.value.guests?.some(guest => guest.guestId === 'g1')).toBe(true);
    }
    registry.dispose();
  });

  it('换房时关闭旧 relay 连接并为新会话重建 relay', () => {
    const sockets = [createFakeSocket(), createFakeSocket()];
    let nextIndex = 0;
    const nextSocket = (): RelaySocketLike => {
      const current = sockets[nextIndex];
      nextIndex += 1;
      if (!current) {
        throw new Error('unexpected extra relay socket');
      }
      return current.socket;
    };
    const registry = new CollabRegistry({
      source: createSource([{ id: 'e1', kind: 'message', role: 'user', content: 'hello' }]),
      relayFactory: config => new CollabRelayClient(config, nextSocket),
      relaySocketFactory: nextSocket,
    });
    const created = registry.createRoom({
      hostId: 'h1',
      sessionId: 'thread-1',
      passphrase: 'pw',
      relayUrl: 'wss://relay.example/r',
    });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const hostSocket = sockets[0];
    hostSocket?.socket.onopen?.();

    const switched = registry.switchRoom(created.value.room.roomId, 'h1', {
      sessionId: 'thread-2',
    });
    expect(switched.ok).toBe(true);
    if (!switched.ok) {
      return;
    }
    expect(switched.value.room.sessionId).toBe('thread-2');
    expect(switched.value.room.relayEnabled).toBe(true);
    expect(hostSocket?.closed).toBeGreaterThan(0);
    expect(nextIndex).toBe(2);
    expect(sockets[1]?.socket.onopen).not.toBeNull();
    registry.dispose();
  });
});
