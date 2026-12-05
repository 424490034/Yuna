/**
 * relay guest 会话：host 身份固定、伪造帧拒绝与正常增量接收。
 */
import { EventEmitter } from 'node:events';
import type { RelaySocketLike, CollabRelayFrameMeta } from '../relayClientCore';
import { CollabRelayGuestSession } from '../relayGuestSession';
import { buildRelayFrameMessage } from '../relayProtocolCore';
import { entriesDigest } from '../snapshotCore';
import type { RelayRejoinTimers } from '../relayRejoinCore';
import type { CollabFrame, CollabHostFrame } from '../types';

/** 可驱动的假 socket */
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

/** 假计时器条目 */
interface FakeTimerEntry {
  /** 定时器 id */
  id: number;
  /** 延迟毫秒 */
  delayMs: number;
  /** 到点回调 */
  callback: () => void;
  /** 是否已取消或已触发 */
  cleared: boolean;
}

/** 构造可控计时器环境 */
function createTimerHarness(): {
  timers: RelayRejoinTimers;
  pending: () => number;
  firePending: () => void;
} {
  const entries: FakeTimerEntry[] = [];
  let nextId = 1;
  const timers: RelayRejoinTimers = {
    setTimeout: (callback: () => void, delayMs: number) => {
      const id = nextId;
      nextId += 1;
      entries.push({ id, delayMs, callback, cleared: false });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (handle: ReturnType<typeof setTimeout>) => {
      const id = handle as unknown as number;
      const entry = entries.find(item => item.id === id);
      if (entry) {
        entry.cleared = true;
      }
    },
  };
  return {
    timers,
    pending: () => entries.filter(item => !item.cleared).length,
    firePending: () => {
      const pending = entries.filter(item => !item.cleared);
      for (const item of pending) {
        item.cleared = true;
        item.callback();
      }
    },
  };
}

/** 解析已发送的协作帧 */
function sentFrames(sent: string[]): CollabFrame[] {
  const frames: CollabFrame[] = [];
  for (const raw of sent) {
    const envelope = JSON.parse(raw) as { type?: string; payload?: string };
    if (envelope.type !== 'frame' || typeof envelope.payload !== 'string') {
      continue;
    }
    frames.push(JSON.parse(envelope.payload) as CollabFrame);
  }
  return frames;
}

/** 统计某种帧的发送次数 */
function countFrames(sent: string[], type: CollabFrame['t']): number {
  return sentFrames(sent).filter(frame => frame.t === type).length;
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
function createSession(
  fake: { socket: RelaySocketLike },
  options?: { timers?: RelayRejoinTimers; now?: () => number },
): CollabRelayGuestSession {
  return new CollabRelayGuestSession({
    roomId: 'room_1',
    guestId: 'guest-1',
    config: { url: 'wss://relay.example/r' },
    socketFactory: () => fake.socket,
    events: new EventEmitter(),
    ...(options?.timers ? { timers: options.timers } : {}),
    ...(options?.now ? { now: options.now } : {}),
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

describe('CollabRelayGuestSession auto rejoin budget', () => {
  it('预算内收到 welcome 即视为重加入成功并保持 active', () => {
    const fake = createFakeSocket();
    const harness = createTimerHarness();
    const session = createSession(fake, { timers: harness.timers, now: () => 1_000 });
    const internals = session as unknown as {
      handleFrame: (frame: CollabFrame, meta: CollabRelayFrameMeta) => void;
    };

    fake.socket.onopen?.();
    internals.handleFrame(WELCOME, { senderId: 'host-1', role: 'host', sealed: false });

    const polled = session.poll(0);
    expect(polled.rejoinState).toBe('active');
    expect(polled.rejoinAttempts).toBe(1);
    expect(polled.rejoinRemaining).toBe(2);
    expect(polled.resync).toBe(false);
    session.dispose();
  });

  it('5 分钟内自动重加入 3 次后停止并暴露耗尽状态', () => {
    const fake = createFakeSocket();
    const harness = createTimerHarness();
    const session = createSession(fake, { timers: harness.timers, now: () => 1_000 });

    fake.socket.onopen?.();
    fake.socket.onopen?.();
    fake.socket.onopen?.();
    expect(countFrames(fake.sent, 'hello')).toBe(3);

    fake.socket.onopen?.();
    expect(countFrames(fake.sent, 'hello')).toBe(3);
    expect(session.rejoinExhausted).toBe(true);
    expect(fake.closedCount()).toBeGreaterThan(0);

    const polled = session.poll(0);
    expect(polled.resync).toBe(true);
    expect(polled.rejoinState).toBe('exhausted');
    expect(polled.rejoinRemaining).toBe(0);
    expect(polled.frames.some(frame => frame.t === 'error' && frame.code === 'rejoin-exhausted')).toBe(true);
    session.dispose();
  });

  it('welcome 超时在预算内自动重发 hello，用尽后停止', () => {
    const fake = createFakeSocket();
    const harness = createTimerHarness();
    const session = createSession(fake, { timers: harness.timers, now: () => 1_000 });

    fake.socket.onopen?.();
    expect(countFrames(fake.sent, 'hello')).toBe(1);
    harness.firePending();
    expect(countFrames(fake.sent, 'hello')).toBe(2);
    harness.firePending();
    expect(countFrames(fake.sent, 'hello')).toBe(3);
    harness.firePending();
    expect(countFrames(fake.sent, 'hello')).toBe(3);
    expect(session.rejoinExhausted).toBe(true);
    session.dispose();
  });

  it('快照分块进度超时丢弃半成品并请求重发', () => {
    const fake = createFakeSocket();
    const harness = createTimerHarness();
    const session = createSession(fake, { timers: harness.timers, now: () => 1_000 });
    const internals = session as unknown as {
      handleFrame: (frame: CollabFrame, meta: CollabRelayFrameMeta) => void;
    };

    fake.socket.onopen?.();
    internals.handleFrame(
      { ...WELCOME, entryCount: 2 },
      { senderId: 'host-1', role: 'host', sealed: false },
    );
    internals.handleFrame(
      {
        v: 1,
        sessionId: 'thread-1',
        seq: 0,
        t: 'snapshot-chunk',
        chunkIndex: 0,
        chunkCount: 2,
        entries: [],
        digest: entriesDigest([]),
        final: false,
      },
      { senderId: 'host-1', role: 'host', sealed: false },
    );
    expect(countFrames(fake.sent, 'resync')).toBe(0);

    harness.firePending();
    expect(countFrames(fake.sent, 'resync')).toBe(1);
    expect(session.rejoinAttempts).toBe(2);

    const polled = session.poll(0);
    expect(polled.resync).toBe(true);
    expect(polled.frames.some(frame => frame.t === 'error' && frame.code === 'snapshot-timeout')).toBe(true);
    session.dispose();
  });

  it('dispose 清理等待计时器，不再触发重加入', () => {
    const fake = createFakeSocket();
    const harness = createTimerHarness();
    const session = createSession(fake, { timers: harness.timers, now: () => 1_000 });

    fake.socket.onopen?.();
    expect(countFrames(fake.sent, 'hello')).toBe(1);
    expect(harness.pending()).toBe(1);

    session.dispose();
    expect(harness.pending()).toBe(0);
    harness.firePending();
    expect(countFrames(fake.sent, 'hello')).toBe(1);
  });
});
