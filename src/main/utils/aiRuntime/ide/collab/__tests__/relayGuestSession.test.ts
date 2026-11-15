/**
 * relay guest 会话：host 身份固定、伪造帧拒绝与正常增量接收。
 */
import { EventEmitter } from 'node:events';
import type { RelaySocketLike, CollabRelayFrameMeta } from '../relayClientCore';
import { CollabRelayGuestSession } from '../relayGuestSession';
import { buildRelayFrameMessage } from '../relayProtocolCore';
import { entriesDigest } from '../snapshotCore';
import type { CollabFrame, CollabHostFrame } from '../types';

/** 可驱动的假 socket */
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

/** 构造增量帧 */
function opFrame(seq: number, content: string): CollabHostFrame {
  return {
    v: 1,
    sessionId: 'thread-1',
    seq,
    t: 'op',
    op: {
      seq,
      kind: 'entry-append',
      entryId: `m${seq}`,
      entry: { id: `m${seq}`, kind: 'message', role: 'user', content },
    },
  };
}

/** 创建 guest 会话 */
function createSession(fake: { socket: RelaySocketLike }): CollabRelayGuestSession {
  return new CollabRelayGuestSession({
    roomId: 'room_1',
    guestId: 'guest-1',
    config: { url: 'wss://relay.example/r' },
    socketFactory: () => fake.socket,
    events: new EventEmitter(),
  });
}

describe('CollabRelayGuestSession host identity', () => {
  it('首个合法 host 帧固定身份，伪造角色与漂移发送者均被丢弃', () => {
    const fake = createFakeSocket();
    const session = createSession(fake);
    /** 会话内部帧处理入口（用于直接校验身份守卫） */
    const internals = session as unknown as {
      handleFrame: (frame: CollabFrame, meta: CollabRelayFrameMeta) => void;
    };

    internals.handleFrame(WELCOME, { senderId: 'host-1', role: 'host', sealed: false });
    expect(session.roomView().hostId).toBe('host-1');

    // 伪造角色：非 host 发送 host 型帧被拒
    internals.handleFrame(opFrame(1, 'bad'), { senderId: 'evil', role: 'guest', sealed: false });
    expect(session.hostFrameDropCount).toBe(1);
    expect(session.guestView().lastSeq).toBe(0);

    // 固定后更换 sender 被拒
    internals.handleFrame(opFrame(1, 'bad2'), { senderId: 'host-2', role: 'host', sealed: false });
    expect(session.hostFrameDropCount).toBe(2);
    expect(session.guestView().lastSeq).toBe(0);

    // 正常 host 增量通过
    internals.handleFrame(opFrame(1, 'ok'), { senderId: 'host-1', role: 'host', sealed: false });
    expect(session.guestView().lastSeq).toBe(1);
    expect(session.roomView().hostId).toBe('host-1');
    session.dispose();
  });

  it('relay 链路上的伪造 host 帧不会改写 guest 视图', () => {
    const fake = createFakeSocket();
    const session = createSession(fake);
    fake.socket.onopen?.();

    fake.socket.onmessage?.({
      data: JSON.stringify(
        buildRelayFrameMessage({
          roomId: 'room_1',
          senderId: 'host-1',
          role: 'host',
          payload: JSON.stringify(WELCOME),
        }),
      ),
    });
    expect(session.roomView().hostId).toBe('host-1');

    // 伪造角色帧在 relay 客户端层即被拒绝
    fake.socket.onmessage?.({
      data: JSON.stringify(
        buildRelayFrameMessage({
          roomId: 'room_1',
          senderId: 'evil',
          role: 'guest',
          payload: JSON.stringify(opFrame(1, 'bad')),
        }),
      ),
    });
    // 固定后更换 sender 同样被拒绝
    fake.socket.onmessage?.({
      data: JSON.stringify(
        buildRelayFrameMessage({
          roomId: 'room_1',
          senderId: 'host-2',
          role: 'host',
          payload: JSON.stringify(opFrame(1, 'bad2')),
        }),
      ),
    });
    expect(session.guestView().lastSeq).toBe(0);
    expect(session.roomView().hostId).toBe('host-1');

    fake.socket.onmessage?.({
      data: JSON.stringify(
        buildRelayFrameMessage({
          roomId: 'room_1',
          senderId: 'host-1',
          role: 'host',
          payload: JSON.stringify(opFrame(1, 'ok')),
        }),
      ),
    });
    expect(session.guestView().lastSeq).toBe(1);
    session.dispose();
  });

  it('整体快照摘要不匹配时丢弃内容并标记重同步', () => {
    const fake = createFakeSocket();
    const session = createSession(fake);
    const internals = session as unknown as {
      handleFrame: (frame: CollabFrame, meta: CollabRelayFrameMeta) => void;
    };
    const entries = [{ id: 'm1', kind: 'message', role: 'user', content: 'untrusted' }];
    internals.handleFrame(
      { ...WELCOME, snapshotDigest: 'f'.repeat(64) },
      { senderId: 'host-1', role: 'host', sealed: false },
    );
    internals.handleFrame(
      {
        v: 1,
        sessionId: 'thread-1',
        seq: 0,
        t: 'snapshot-chunk',
        chunkIndex: 0,
        chunkCount: 1,
        entries,
        digest: entriesDigest(entries),
        final: true,
      },
      { senderId: 'host-1', role: 'host', sealed: false },
    );
    const polled = session.poll(0);
    expect(polled.resync).toBe(true);
    expect(polled.frames.some(frame => frame.t === 'error' && frame.code === 'digest-mismatch')).toBe(true);
    expect(session.guestView().entryCount).toBe(0);
    session.dispose();
  });
});
