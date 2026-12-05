/**
 * collab host 消费 v3 写令牌/追问：协商门槛、写权限、去重过期、目标房间与令牌脱敏。
 */
import { CollabRegistry } from '../collabRegistry';
import { CollabRelayClient, type RelaySocketLike } from '../relayClientCore';
import { buildRelayFrameMessage } from '../relayProtocolCore';
import { createRoomRecord } from '../roomCore';
import type { CollabRoomRecord } from '../roomTypes';
import { negotiateCollabProtocol, type CollabNegotiatedProtocol } from '../protocolVersionCore';
import { buildFollowUpFrame, buildWriteTokenFrame } from '../v3FrameCore';
import { CollabRelayHostV3Core } from '../relayHostV3Core';
import { handleRelayGuestFrame, type RelayFramePublisher } from '../relayHostCore';
import type { CollabFollowUpFrame, CollabHostFrame } from '../types';
import type { CollabSessionSource } from '../sessionSource';

/** 已回发帧记录 */
interface PublishedFrame {
  /** 回发帧 */
  frame: CollabHostFrame;
  /** 目标标识 */
  targetId: string;
}

/** 创建发布收集器 */
function createPublisher(): { frames: PublishedFrame[]; publish: RelayFramePublisher } {
  const frames: PublishedFrame[] = [];
  const publish: RelayFramePublisher = (frame, targetId) => {
    frames.push({ frame, targetId });
    return true;
  };
  return { frames, publish };
}

/** 创建测试房间 */
function createRoom(): CollabRoomRecord {
  return createRoomRecord({
    hostId: 'host-1',
    sessionId: 'thread-1',
    readOnly: true,
    writeToken: 'expected-secret',
    now: 1_000,
  });
}

/** 生成 v3 协商结果 */
function v3Negotiated(): CollabNegotiatedProtocol {
  const result = negotiateCollabProtocol({ localVersion: 3, peerVersion: 3 });
  if (!result.ok) {
    throw new Error('v3 negotiation failed');
  }
  return result.value;
}

/** 生成 v1 协商结果 */
function v1Negotiated(): CollabNegotiatedProtocol {
  const result = negotiateCollabProtocol({ localVersion: 3, peerVersion: 1 });
  if (!result.ok) {
    throw new Error('v1 negotiation failed');
  }
  return result.value;
}

/** guest 帧元信息 */
const guestMeta = { senderId: 'guest-1', role: 'guest' as const, sealed: false };

/** 构造追问帧 */
function followUp(overrides?: Partial<CollabFollowUpFrame>): CollabFollowUpFrame {
  return {
    ...buildFollowUpFrame({
      sessionId: 'thread-1',
      seq: 2,
      followUpId: 'f1',
      text: '继续',
      createdAt: 1_000,
      expiresAt: 60_000,
    }),
    ...overrides,
  };
}

describe('collab host v3 frame handling', () => {
  it('合法写令牌后接受追问并返回待投递帧', () => {
    const room = createRoom();
    const v3 = new CollabRelayHostV3Core({ now: () => 2_000 });
    const { frames, publish } = createPublisher();
    const tokenFrame = buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'expected-secret' });

    const write = handleRelayGuestFrame({
      room,
      frame: tokenFrame,
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      writeToken: 'expected-secret',
      v3,
    });
    expect(write.handled).toBe(true);
    expect(write.rejected).toBeUndefined();
    expect(v3.hasWriteAccess('guest-1')).toBe(true);

    const result = handleRelayGuestFrame({
      room,
      frame: followUp(),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      v3,
    });
    expect(result.handled).toBe(true);
    expect(result.rejected).toBeUndefined();
    expect(result.followUp?.followUpId).toBe('f1');
    expect(frames).toHaveLength(0);
  });

  it('未获得写权限的 guest 追问被拒绝并回发错误帧', () => {
    const room = createRoom();
    const v3 = new CollabRelayHostV3Core({ now: () => 2_000 });
    const { frames, publish } = createPublisher();

    const result = handleRelayGuestFrame({
      room,
      frame: followUp(),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      v3,
    });
    expect(result.handled).toBe(true);
    expect(result.rejected).toBe(true);
    expect(result.code).toBe('forbidden');
    expect(result.followUp).toBeUndefined();
    expect(frames).toHaveLength(1);
    expect(frames[0].frame.t).toBe('error');
  });

  it('重复与过期追问被拒绝，合法追问只登记一次', () => {
    const room = createRoom();
    const v3 = new CollabRelayHostV3Core({ now: () => 2_000 });
    const { frames, publish } = createPublisher();
    handleRelayGuestFrame({
      room,
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'expected-secret' }),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      writeToken: 'expected-secret',
      v3,
    });

    const accepted = handleRelayGuestFrame({
      room,
      frame: followUp(),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      v3,
    });
    expect(accepted.followUp).toBeDefined();

    const duplicate = handleRelayGuestFrame({
      room,
      frame: followUp({ seq: 3 }),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      v3,
    });
    expect(duplicate.rejected).toBe(true);
    expect(duplicate.code).toBe('invalid-field');

    const expired = handleRelayGuestFrame({
      room,
      frame: followUp({ followUpId: 'f2', seq: 4, createdAt: 1_000, expiresAt: 1_500 }),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      v3,
    });
    expect(expired.rejected).toBe(true);
    expect(expired.code).toBe('forbidden');
    expect(frames).toHaveLength(2);
  });

  it('v1 协商下拒绝 v3 写令牌与追问', () => {
    const room = createRoom();
    const v3 = new CollabRelayHostV3Core({ now: () => 2_000 });
    const { frames, publish } = createPublisher();

    const write = handleRelayGuestFrame({
      room,
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'expected-secret' }),
      meta: guestMeta,
      publish,
      negotiated: v1Negotiated(),
      writeToken: 'expected-secret',
      v3,
    });
    expect(write.rejected).toBe(true);
    expect(write.code).toBe('unsupported-version');

    const follow = handleRelayGuestFrame({
      room,
      frame: followUp(),
      meta: guestMeta,
      publish,
      negotiated: v1Negotiated(),
      v3,
    });
    expect(follow.rejected).toBe(true);
    expect(follow.code).toBe('unsupported-version');
    expect(frames).toHaveLength(2);
  });

  it('目标会话不匹配的追问被拒绝', () => {
    const room = createRoom();
    const v3 = new CollabRelayHostV3Core({ now: () => 2_000 });
    const { frames, publish } = createPublisher();
    handleRelayGuestFrame({
      room,
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'expected-secret' }),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      writeToken: 'expected-secret',
      v3,
    });

    const result = handleRelayGuestFrame({
      room,
      frame: followUp({ sessionId: 'thread-2' }),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      v3,
    });
    expect(result.rejected).toBe(true);
    expect(result.code).toBe('forbidden');
    expect(frames).toHaveLength(1);
  });

  it('错误令牌被拒绝且任何返回内容都不回显令牌', () => {
    const room = createRoom();
    const v3 = new CollabRelayHostV3Core({ now: () => 2_000 });
    const { frames, publish } = createPublisher();

    const result = handleRelayGuestFrame({
      room,
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'wrong-secret' }),
      meta: guestMeta,
      publish,
      negotiated: v3Negotiated(),
      writeToken: 'expected-secret',
      v3,
    });
    expect(result.rejected).toBe(true);
    expect(v3.hasWriteAccess('guest-1')).toBe(false);
    const serialized = JSON.stringify({ result, frames });
    expect(serialized).not.toContain('wrong-secret');
    expect(serialized).not.toContain('expected-secret');
  });
});

/** 假 socket */
interface FakeSocket {
  /** socket 抽象 */
  socket: RelaySocketLike;
  /** 已发送文本 */
  sent: string[];
}

/** 创建假 socket */
function createFakeSocket(): FakeSocket {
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

/** 简单会话源 */
function createSource(): CollabSessionSource {
  return { readEntries: () => [], subscribe: () => () => undefined };
}

/** 向 host 注入 relay 下行消息 */
function inject(socket: RelaySocketLike, message: unknown): void {
  socket.onmessage?.({ data: JSON.stringify(message) });
}

/** 向 host 注入协作帧 */
function injectFrame(input: {
  /** host socket */
  socket: RelaySocketLike;
  /** 房间标识 */
  roomId: string;
  /** 发送者标识 */
  senderId: string;
  /** 协作帧 */
  frame: unknown;
}): void {
  inject(
    input.socket,
    buildRelayFrameMessage({
      roomId: input.roomId,
      senderId: input.senderId,
      role: 'guest',
      payload: JSON.stringify(input.frame),
    }),
  );
}

describe('collab host v3 follow-up delivery', () => {
  it('合法追问按到达顺序投递到宿主后续轮队列', () => {
    const fake = createFakeSocket();
    const delivered: string[] = [];
    const registry = new CollabRegistry({
      source: createSource(),
      relayFactory: config => new CollabRelayClient(config, () => fake.socket),
      hostFollowUpSink: ({ frame }) => {
        delivered.push(frame.followUpId);
        return true;
      },
    });
    const created = registry.createRoom({
      hostId: 'host-1',
      sessionId: 'thread-1',
      relayUrl: 'wss://relay.example/r',
      writeToken: 'expected-secret',
    });
    if (!created.ok) {
      throw new Error('create room failed');
    }
    const roomId = created.value.room.roomId;
    fake.socket.onopen?.();

    inject(fake.socket, {
      v: 1,
      type: 'peer-joined',
      roomId,
      senderId: 'guest-1',
      role: 'guest',
      displayName: 'Guest',
      protocolVersion: 3,
    });
    injectFrame({
      socket: fake.socket,
      roomId,
      senderId: 'guest-1',
      frame: { v: 1, sessionId: 'thread-1', seq: 0, t: 'hello', roomId, displayName: 'Guest' },
    });
    injectFrame({
      socket: fake.socket,
      roomId,
      senderId: 'guest-1',
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'expected-secret' }),
    });
    const now = Date.now();
    for (const followUpId of ['f1', 'f2', 'f3']) {
      injectFrame({
        socket: fake.socket,
        roomId,
        senderId: 'guest-1',
        frame: buildFollowUpFrame({
          sessionId: 'thread-1',
          seq: 2,
          followUpId,
          text: `追问 ${followUpId}`,
          createdAt: now,
          expiresAt: now + 60_000,
        }),
      });
    }

    expect(delivered).toEqual(['f1', 'f2', 'f3']);
    registry.dispose();
  });
});
