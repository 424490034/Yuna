/**
 * collab v3 帧在 relay client/guest 路径的收发门槛、协商失败拒收与令牌脱敏。
 */
import { EventEmitter } from 'node:events';
import { CollabRelayClient, type RelaySocketLike } from '../relayClientCore';
import { CollabRelayGuestSession } from '../relayGuestSession';
import { buildRelayFrameMessage } from '../relayProtocolCore';
import {
  COLLAB_PROTOCOL_VERSION_V1,
  COLLAB_PROTOCOL_VERSION_V3,
} from '../protocolVersionCore';
import type { CollabFrame, CollabFollowUpFrame, CollabHostFrame, CollabWriteTokenFrame } from '../types';
import { buildFollowUpFrame, buildWriteTokenFrame } from '../v3FrameCore';

/** 错误事件记录 */
interface CapturedError {
  /** 错误码 */
  code: string;
  /** 错误描述 */
  message: string;
}

/** 假 socket */
function createFakeSocket(): { socket: RelaySocketLike; sent: string[] } {
  const sent: string[] = [];
  const socket: RelaySocketLike = {
    send: (data: string) => {
      sent.push(data);
    },
    close: () => undefined,
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
  };
  return { socket, sent };
}

/** 发送对端加入消息（relay 传输版本固定为 1） */
function sendPeerJoined(
  socket: RelaySocketLike,
  fields: {
    /** 对端标识 */
    senderId: string;
    /** 对端角色 */
    role: 'host' | 'guest';
    /** 对端协作协议版本 */
    protocolVersion?: number;
    /** 对端声明能力 */
    capabilities?: string[];
  },
): void {
  socket.onmessage?.({
    data: JSON.stringify({
      v: 1,
      type: 'peer-joined',
      roomId: 'room_1',
      senderId: fields.senderId,
      role: fields.role,
      displayName: 'peer',
      ...(fields.protocolVersion !== undefined ? { protocolVersion: fields.protocolVersion } : {}),
      ...(fields.capabilities !== undefined ? { capabilities: fields.capabilities } : {}),
    }),
  });
}

/** 发送协作帧信封 */
function sendFrame(input: {
  /** 假 socket */
  socket: RelaySocketLike;
  /** 协作帧 */
  frame: CollabFrame;
  /** 发送者标识 */
  senderId: string;
  /** 发送者角色 */
  role: 'host' | 'guest';
}): void {
  input.socket.onmessage?.({
    data: JSON.stringify(
      buildRelayFrameMessage({
        roomId: 'room_1',
        senderId: input.senderId,
        role: input.role,
        payload: JSON.stringify(input.frame),
      }),
    ),
  });
}

/** 创建客户端并收集事件 */
function createClient(options: {
  /** 角色 */
  role: 'host' | 'guest';
  /** 本端标识 */
  senderId: string;
  /** 期望写令牌 */
  writeToken?: string;
}): {
  client: CollabRelayClient;
  fake: ReturnType<typeof createFakeSocket>;
  frames: CollabFrame[];
  errors: CapturedError[];
} {
  const fake = createFakeSocket();
  const frames: CollabFrame[] = [];
  const errors: CapturedError[] = [];
  const client = new CollabRelayClient({ url: 'wss://relay.example/r' }, () => fake.socket, {
    onFrame: frame => frames.push(frame),
    onError: (code, message) => errors.push({ code, message }),
  });
  client.setBinding({
    roomId: 'room_1',
    senderId: options.senderId,
    role: options.role,
    ...(options.writeToken ? { writeToken: options.writeToken } : {}),
  });
  client.connect();
  fake.socket.onopen?.();
  return { client, fake, frames, errors };
}

/** 解析已发送的协作帧 */
function sentFrames(sent: string[]): CollabFrame[] {
  const frames: CollabFrame[] = [];
  for (const raw of sent) {
    const envelope = JSON.parse(raw) as { type?: string; payload?: string };
    if (envelope.type === 'frame' && typeof envelope.payload === 'string') {
      frames.push(JSON.parse(envelope.payload) as CollabFrame);
    }
  }
  return frames;
}

describe('collab v3 relay client send gating', () => {
  it('未协商前拒绝发送写令牌与追问帧', () => {
    const { client } = createClient({ role: 'guest', senderId: 'guest-1' });
    expect(client.sendWriteToken('write-secret').ok).toBe(false);
    expect(client.sendFollowUp({ followUpId: 'f1', text: '继续' }).ok).toBe(false);
    client.close();
  });

  it('v3 对端协商成功后可发送 v3 帧并携带 v3 版本', () => {
    const { client, fake } = createClient({ role: 'guest', senderId: 'guest-1' });
    sendPeerJoined(fake.socket, {
      senderId: 'host-1',
      role: 'host',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V3,
    });
    expect(client.protocolVersion).toBe(COLLAB_PROTOCOL_VERSION_V3);

    expect(client.sendWriteToken('write-secret').ok).toBe(true);
    expect(client.sendFollowUp({ followUpId: 'f1', text: '继续' }).ok).toBe(true);
    const frames = sentFrames(fake.sent);
    const write = frames.find((frame): frame is CollabWriteTokenFrame => frame.t === 'write-token');
    const follow = frames.find((frame): frame is CollabFollowUpFrame => frame.t === 'follow-up');
    expect(write?.v).toBe(COLLAB_PROTOCOL_VERSION_V3);
    expect(write?.token).toBe('write-secret');
    expect(follow?.v).toBe(COLLAB_PROTOCOL_VERSION_V3);
    expect(follow?.followUpId).toBe('f1');
    client.close();
  });

  it('v1 对端拒绝发送 v3 帧', () => {
    const { client, fake } = createClient({ role: 'guest', senderId: 'guest-1' });
    sendPeerJoined(fake.socket, {
      senderId: 'host-1',
      role: 'host',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V1,
    });
    const result = client.sendWriteToken('write-secret');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('unsupported-version');
    }
    client.close();
  });

  it('同一追问标识重复发送在本地被拒绝', () => {
    const { client, fake } = createClient({ role: 'guest', senderId: 'guest-1' });
    sendPeerJoined(fake.socket, {
      senderId: 'host-1',
      role: 'host',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V3,
    });
    expect(client.sendFollowUp({ followUpId: 'dup', text: '第一次' }).ok).toBe(true);
    const duplicate = client.sendFollowUp({ followUpId: 'dup', text: '第二次' });
    expect(duplicate.ok).toBe(false);
    expect(sentFrames(fake.sent).filter(frame => frame.t === 'follow-up')).toHaveLength(1);
    client.close();
  });
});

describe('collab v3 relay client receive gating', () => {
  it('未协商时收到的 v3 帧被拒收', () => {
    const { fake, frames, errors, client } = createClient({
      role: 'host',
      senderId: 'host-1',
      writeToken: 'write-secret',
    });
    sendFrame({
      socket: fake.socket,
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'write-secret' }),
      senderId: 'guest-1',
      role: 'guest',
    });
    expect(frames).toHaveLength(0);
    expect(errors.some(item => item.code === 'unsupported-version')).toBe(true);
    client.close();
  });

  it('v3 对端出示正确写令牌后放行，错误令牌拒绝且错误文案脱敏', () => {
    const { fake, frames, errors, client } = createClient({
      role: 'host',
      senderId: 'host-1',
      writeToken: 'expected-secret',
    });
    sendPeerJoined(fake.socket, {
      senderId: 'guest-1',
      role: 'guest',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V3,
    });
    sendFrame({
      socket: fake.socket,
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'expected-secret' }),
      senderId: 'guest-1',
      role: 'guest',
    });
    expect(frames).toHaveLength(1);

    sendFrame({
      socket: fake.socket,
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 2, token: 'wrong-secret' }),
      senderId: 'guest-1',
      role: 'guest',
    });
    expect(frames).toHaveLength(1);
    expect(errors.some(item => item.code === 'forbidden')).toBe(true);
    const serialized = JSON.stringify(errors);
    expect(serialized).not.toContain('expected-secret');
    expect(serialized).not.toContain('wrong-secret');
    expect(JSON.stringify(client.describe())).not.toContain('expected-secret');
    client.close();
  });

  it('v1 对端降级后收到 v3 帧被拒收', () => {
    const { fake, frames, errors, client } = createClient({ role: 'guest', senderId: 'guest-1' });
    sendPeerJoined(fake.socket, {
      senderId: 'host-1',
      role: 'host',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V1,
    });
    sendFrame({
      socket: fake.socket,
      frame: buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token: 'write-secret' }),
      senderId: 'host-1',
      role: 'host',
    });
    expect(frames).toHaveLength(0);
    expect(errors.some(item => item.code === 'unsupported-version')).toBe(true);
    client.close();
  });

  it('v1 对端仍按基线接收 welcome 帧（v1 回归）', () => {
    const { fake, frames, errors, client } = createClient({ role: 'guest', senderId: 'guest-1' });
    sendPeerJoined(fake.socket, {
      senderId: 'host-1',
      role: 'host',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V1,
    });
    const welcome: CollabHostFrame = {
      v: COLLAB_PROTOCOL_VERSION_V1,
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
    sendFrame({ socket: fake.socket, frame: welcome, senderId: 'host-1', role: 'host' });
    expect(frames).toHaveLength(1);
    expect(frames[0].t).toBe('welcome');
    expect(errors).toHaveLength(0);
    client.close();
  });

  it('重复与过期追问被拒收，合法追问只放行一次', () => {
    const { fake, frames, errors, client } = createClient({ role: 'host', senderId: 'host-1' });
    sendPeerJoined(fake.socket, {
      senderId: 'guest-1',
      role: 'guest',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V3,
    });
    const now = Date.now();
    const frame = buildFollowUpFrame({
      sessionId: 'thread-1',
      seq: 1,
      followUpId: 'f1',
      text: '继续',
      createdAt: now,
      expiresAt: now + 60_000,
    });
    sendFrame({ socket: fake.socket, frame, senderId: 'guest-1', role: 'guest' });
    sendFrame({ socket: fake.socket, frame: { ...frame, seq: 2 }, senderId: 'guest-1', role: 'guest' });
    expect(frames).toHaveLength(1);
    expect(errors.some(item => item.code === 'invalid-field')).toBe(true);

    const expired = buildFollowUpFrame({
      sessionId: 'thread-1',
      seq: 3,
      followUpId: 'f2',
      text: '过期',
      createdAt: now - 10_000,
      expiresAt: now - 5_000,
    });
    sendFrame({ socket: fake.socket, frame: expired, senderId: 'guest-1', role: 'guest' });
    expect(frames).toHaveLength(1);
    expect(errors.some(item => item.code === 'forbidden')).toBe(true);
    client.close();
  });
});

describe('collab v3 relay guest session path', () => {
  /** 创建 guest 会话 */
  function createGuest(fake: { socket: RelaySocketLike }): CollabRelayGuestSession {
    return new CollabRelayGuestSession({
      roomId: 'room_1',
      guestId: 'guest-1',
      config: { url: 'wss://relay.example/r' },
      socketFactory: () => fake.socket,
      events: new EventEmitter(),
    });
  }

  it('协商前拒发，v3 协商后写令牌与追问走真实 guest 发送路径', () => {
    const fake = createFakeSocket();
    const session = createGuest(fake);
    fake.socket.onopen?.();

    expect(session.sendFollowUp({ followUpId: 'f1', text: '继续' }).ok).toBe(false);
    sendPeerJoined(fake.socket, {
      senderId: 'host-1',
      role: 'host',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V3,
    });
    expect(session.protocolVersion).toBe(COLLAB_PROTOCOL_VERSION_V3);
    expect(session.sendFollowUp({ followUpId: 'f1', text: '继续' }).ok).toBe(true);
    expect(session.submitWriteToken('write-secret').ok).toBe(true);

    const frames = sentFrames(fake.sent);
    expect(frames.some(frame => frame.t === 'follow-up')).toBe(true);
    expect(frames.some(frame => frame.t === 'write-token')).toBe(true);
    session.dispose();
  });

  it('v1 协商后 guest 拒发 v3 帧', () => {
    const fake = createFakeSocket();
    const session = createGuest(fake);
    fake.socket.onopen?.();
    sendPeerJoined(fake.socket, {
      senderId: 'host-1',
      role: 'host',
      protocolVersion: COLLAB_PROTOCOL_VERSION_V1,
    });
    const result = session.sendFollowUp({ followUpId: 'f1', text: '继续' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('unsupported-version');
    }
    session.dispose();
  });
});
