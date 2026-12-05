/**
 * relay 握手协议协商：join 声明、对端版本降级、未知版本拒绝与降级绕过防护。
 */
import { CollabRelayClient, type RelaySocketLike } from '../relayClientCore';
import { buildRelayFrameMessage } from '../relayProtocolCore';
import {
  COLLAB_PROTOCOL_VERSION_V1,
  COLLAB_PROTOCOL_VERSION_V3,
} from '../protocolVersionCore';
import type { CollabFrame, CollabHostFrame } from '../types';

/** 假 socket 记录发送内容 */
function createFakeSocket(): { socket: RelaySocketLike; sent: string[]; closed: () => number } {
  const sent: string[] = [];
  let closedCount = 0;
  return {
    sent,
    closed: () => closedCount,
    socket: {
      send: (data: string) => {
        sent.push(data);
      },
      close: () => {
        closedCount += 1;
      },
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
    },
  };
}

/** 构造指定版本的欢迎帧 */
function welcomeFrame(version: number): CollabHostFrame {
  return {
    v: version,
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
}

/** 发送 host 帧信封 */
function sendHostFrame(
  socket: RelaySocketLike,
  frame: CollabFrame,
  senderId = 'host-1',
): void {
  socket.onmessage?.({
    data: JSON.stringify(
      buildRelayFrameMessage({
        roomId: 'room_1',
        senderId,
        role: 'host',
        payload: JSON.stringify(frame),
      }),
    ),
  });
}

/** 发送对端加入消息 */
function sendPeerJoined(
  socket: RelaySocketLike,
  fields: { protocolVersion?: number; capabilities?: string[]; senderId?: string },
): void {
  socket.onmessage?.({
    data: JSON.stringify({
      v: 1,
      type: 'peer-joined',
      roomId: 'room_1',
      senderId: fields.senderId ?? 'host-1',
      role: 'host',
      displayName: 'Host',
      ...(fields.protocolVersion !== undefined ? { protocolVersion: fields.protocolVersion } : {}),
      ...(fields.capabilities !== undefined ? { capabilities: fields.capabilities } : {}),
    }),
  });
}

/** 创建 guest 客户端 */
function createClient(): {
  client: CollabRelayClient;
  fake: ReturnType<typeof createFakeSocket>;
  frames: CollabFrame[];
  errors: string[];
  peers: string[];
} {
  const fake = createFakeSocket();
  const frames: CollabFrame[] = [];
  const errors: string[] = [];
  const peers: string[] = [];
  const client = new CollabRelayClient({ url: 'wss://relay.example/r' }, () => fake.socket, {
    onFrame: frame => frames.push(frame),
    onError: code => errors.push(code),
    onPeer: peer => peers.push(peer.peerId),
  });
  client.setBinding({ roomId: 'room_1', senderId: 'guest-1', role: 'guest' });
  client.connect();
  fake.socket.onopen?.();
  return { client, fake, frames, errors, peers };
}

describe('collab relay handshake negotiation', () => {
  it('join 声明首选 v3 与完整能力集', () => {
    const { client, fake } = createClient();
    const join = JSON.parse(fake.sent[0] ?? '{}') as {
      type?: string;
      protocolVersion?: number;
      capabilities?: string[];
    };
    expect(join.type).toBe('join');
    expect(join.protocolVersion).toBe(COLLAB_PROTOCOL_VERSION_V3);
    expect(join.capabilities).toContain('snapshot-chunk');
    expect(join.capabilities).toContain('writeToken');
    client.close();
  });

  it('v3 对端协商为 v3 并接受 v3 帧', () => {
    const { client, fake, frames, errors } = createClient();
    sendPeerJoined(fake.socket, { protocolVersion: COLLAB_PROTOCOL_VERSION_V3 });
    expect(client.negotiatedProtocol?.version).toBe(COLLAB_PROTOCOL_VERSION_V3);
    sendHostFrame(fake.socket, welcomeFrame(COLLAB_PROTOCOL_VERSION_V3));
    expect(frames).toHaveLength(1);
    expect(errors).not.toContain('unsupported-version');
    client.close();
  });

  it('v1 对端降级到 v1 并裁剪 v3 能力', () => {
    const { client, fake, peers } = createClient();
    sendPeerJoined(fake.socket, {
      protocolVersion: COLLAB_PROTOCOL_VERSION_V1,
      capabilities: ['snapshot-chunk', 'resume', 'writeToken'],
    });
    expect(peers).toContain('host-1');
    expect(client.negotiatedProtocol?.version).toBe(COLLAB_PROTOCOL_VERSION_V1);
    expect(client.protocolVersion).toBe(COLLAB_PROTOCOL_VERSION_V1);
    expect(client.protocolCapabilities).toContain('snapshot-chunk');
    expect(client.protocolCapabilities).not.toContain('writeToken');
    client.close();
  });

  it('v3 对端仅声明部分能力时按交集裁剪', () => {
    const { client, fake } = createClient();
    sendPeerJoined(fake.socket, {
      protocolVersion: COLLAB_PROTOCOL_VERSION_V3,
      capabilities: ['snapshot-chunk'],
    });
    expect(client.negotiatedProtocol?.version).toBe(COLLAB_PROTOCOL_VERSION_V3);
    expect(client.protocolCapabilities).toEqual(['snapshot-chunk']);
    client.close();
  });

  it('未知对端版本拒绝握手并丢弃其后续帧', () => {
    const { client, fake, frames, errors, peers } = createClient();
    sendPeerJoined(fake.socket, { protocolVersion: 2 });
    expect(errors).toContain('unsupported-version');
    expect(peers).toEqual([]);
    sendHostFrame(fake.socket, welcomeFrame(COLLAB_PROTOCOL_VERSION_V3));
    expect(frames).toEqual([]);
    client.close();
  });

  it('已降级到 v1 后拒绝 v3 帧，防止绕过协商', () => {
    const { client, fake, frames, errors } = createClient();
    sendPeerJoined(fake.socket, { protocolVersion: COLLAB_PROTOCOL_VERSION_V1 });
    sendHostFrame(fake.socket, welcomeFrame(COLLAB_PROTOCOL_VERSION_V3));
    expect(frames).toEqual([]);
    expect(errors).toContain('unsupported-version');
    client.close();
  });
});
