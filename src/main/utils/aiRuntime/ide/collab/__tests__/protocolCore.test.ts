/**
 * 协议帧编解码与字段边界拒绝测试。
 */
import { COLLAB_MAX_FRAME_BYTES, COLLAB_PROTOCOL_VERSION, type CollabFrame } from '../types';
import { decodeFrame, encodeFrame } from '../protocolCore';

/** 构造合法欢迎帧 */
function welcomeFrame(): CollabFrame {
  return {
    v: COLLAB_PROTOCOL_VERSION,
    sessionId: 'thread-1',
    seq: 0,
    t: 'welcome',
    roomId: 'room_1',
    entryCount: 2,
    snapshotDigest: 'a'.repeat(64),
    readOnly: true,
    displayName: 'guest',
    baseSeq: 1,
  };
}

describe('collab protocol', () => {
  it('encodes and decodes a welcome frame', () => {
    const frame = welcomeFrame();
    const encoded = encodeFrame(frame);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) {
      return;
    }
    const decoded = decodeFrame(encoded.value);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.value.t).toBe('welcome');
      expect(decoded.value.sessionId).toBe('thread-1');
    }
  });

  it('rejects unsupported protocol version', () => {
    const frame = { ...welcomeFrame(), v: 99 };
    const result = encodeFrame(frame as CollabFrame);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('unsupported-version');
    }
  });

  it('rejects overlong session id', () => {
    const frame = { ...welcomeFrame(), sessionId: 'x'.repeat(200) };
    const result = encodeFrame(frame as CollabFrame);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('invalid-field');
    }
  });

  it('rejects snapshot chunk with bad digest length', () => {
    const frame: CollabFrame = {
      v: COLLAB_PROTOCOL_VERSION,
      sessionId: 'thread-1',
      seq: 0,
      t: 'snapshot-chunk',
      chunkIndex: 0,
      chunkCount: 1,
      entries: [],
      digest: 'short',
      final: true,
    };
    const result = encodeFrame(frame);
    expect(result.ok).toBe(false);
  });

  it('rejects unknown frame tag and malformed json', () => {
    const unknown = { v: COLLAB_PROTOCOL_VERSION, sessionId: 'thread-1', seq: 0, t: 'nope' };
    expect(encodeFrame(unknown as CollabFrame).ok).toBe(false);
    expect(decodeFrame('{bad json').ok).toBe(false);
  });

  it('rejects frames above the byte ceiling', () => {
    const frame = {
      ...welcomeFrame(),
      extra: 'x'.repeat(COLLAB_MAX_FRAME_BYTES + 16),
    };
    const result = encodeFrame(frame as CollabFrame);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('frame-too-large');
    }
  });
});
