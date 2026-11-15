/**
 * relay 协议纯 core：消息边界、房间/发送者与密封载荷校验。
 */
import { createRoomSecrets, sealJson } from '../cryptoCore';
import {
  buildRelayFrameMessage,
  decodeRelayPayload,
  isRelayMessageForSelf,
  parseRelayMessage,
  validateRelayFrameScope,
  type CollabRelayFrameMessage,
} from '../relayProtocolCore';

/** 简单欢迎帧 */
const WELCOME_FRAME = {
  v: 1,
  sessionId: 'thread-1',
  seq: 0,
  t: 'welcome' as const,
  roomId: 'room_1',
  entryCount: 0,
  snapshotDigest: 'a'.repeat(64),
  readOnly: true,
  displayName: 'guest',
  baseSeq: 1,
};

describe('collab relay protocol', () => {
  it('builds and parses a host frame envelope', () => {
    const message = buildRelayFrameMessage({
      roomId: 'room_1',
      senderId: 'host-1',
      role: 'host',
      payload: JSON.stringify(WELCOME_FRAME),
    });
    const parsed = parseRelayMessage(JSON.stringify(message));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    if (parsed.value.type !== 'frame') {
      throw new Error('expected frame');
    }
    expect(parsed.value.roomId).toBe('room_1');
    expect(parsed.value.senderId).toBe('host-1');
    const decoded = decodeRelayPayload(parsed.value);
    expect(decoded.ok).toBe(true);
  });

  it('rejects malformed json, unknown types and illegal rooms', () => {
    expect(parseRelayMessage('not-json').ok).toBe(false);
    expect(parseRelayMessage(JSON.stringify({ v: 1, type: 'unknown' })).ok).toBe(false);
    expect(
      parseRelayMessage(
        JSON.stringify({
          v: 1,
          type: 'frame',
          roomId: 'bad room',
          senderId: 'host-1',
          role: 'host',
          payload: '{}',
        }),
      ).ok,
    ).toBe(false);
  });

  it('validates target routing and frame scope', () => {
    const message: CollabRelayFrameMessage = buildRelayFrameMessage({
      roomId: 'room_1',
      senderId: 'host-1',
      role: 'host',
      targetId: 'guest-2',
      payload: JSON.stringify(WELCOME_FRAME),
    });
    expect(isRelayMessageForSelf(message, 'guest-1')).toBe(false);
    expect(isRelayMessageForSelf(message, 'guest-2')).toBe(true);
    expect(validateRelayFrameScope(WELCOME_FRAME, { roomId: 'room_1' }).ok).toBe(true);
    expect(validateRelayFrameScope(WELCOME_FRAME, { roomId: 'room_2' }).ok).toBe(false);
    expect(validateRelayFrameScope(WELCOME_FRAME, { roomId: 'room_1', sessionId: 'other' }).ok).toBe(false);
  });

  it('seals and opens frame payloads with the room key', () => {
    const secrets = createRoomSecrets('pw');
    if (!secrets) {
      throw new Error('missing secrets');
    }
    const message = buildRelayFrameMessage({
      roomId: 'room_1',
      senderId: 'host-1',
      role: 'host',
      sealed: true,
      salt: secrets.salt,
      verifier: secrets.verifier,
      payload: sealJson(secrets.key, WELCOME_FRAME),
    });
    const opened = decodeRelayPayload(message, secrets.key);
    expect(opened.ok).toBe(true);
    expect(decodeRelayPayload(message).ok).toBe(false);
    expect(decodeRelayPayload(message, Buffer.alloc(32)).ok).toBe(false);
  });
});
