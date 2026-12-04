/**
 * collab v3 写令牌/追问帧：编解码往返、v1 拒收、畸形帧与状态机去重/过期。
 */
import { COLLAB_PROTOCOL_VERSION_V1, COLLAB_PROTOCOL_VERSION_V3 } from '../protocolVersionCore';
import { decodeFrame, encodeFrame } from '../protocolCore';
import type { CollabFollowUpFrame, CollabFrame, CollabWriteTokenFrame } from '../types';
import { CollabV3FrameState, buildFollowUpFrame, buildWriteTokenFrame } from '../v3FrameCore';

/** 构造合法写令牌帧 */
function writeTokenFrame(token = 'write-secret'): CollabWriteTokenFrame {
  return buildWriteTokenFrame({ sessionId: 'thread-1', seq: 1, token });
}

/** 构造合法追问帧 */
function followUpFrame(overrides?: Partial<CollabFollowUpFrame>): CollabFollowUpFrame {
  return {
    ...buildFollowUpFrame({ sessionId: 'thread-1', seq: 2, followUpId: 'f1', text: '继续', createdAt: 1_000, expiresAt: 60_000 }),
    ...overrides,
  };
}

describe('collab v3 frame encoding', () => {
  it('写令牌帧与追问帧 v3 序列化往返保持一致', () => {
    const write = writeTokenFrame();
    const encodedWrite = encodeFrame(write);
    expect(encodedWrite.ok).toBe(true);
    if (encodedWrite.ok) {
      const decoded = decodeFrame(encodedWrite.value);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) {
        expect(decoded.value).toEqual(write);
      }
    }
    const follow = followUpFrame();
    const encodedFollow = encodeFrame(follow);
    expect(encodedFollow.ok).toBe(true);
    if (encodedFollow.ok) {
      const decoded = decodeFrame(encodedFollow.value);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) {
        expect(decoded.value).toEqual(follow);
      }
    }
  });

  it('v1 帧携带 v3 专属类型一律拒收', () => {
    const write = { ...writeTokenFrame(), v: COLLAB_PROTOCOL_VERSION_V1 };
    const writeResult = encodeFrame(write as CollabFrame);
    expect(writeResult.ok).toBe(false);
    if (!writeResult.ok) {
      expect(writeResult.code).toBe('unsupported-version');
    }
    const follow = { ...followUpFrame(), v: COLLAB_PROTOCOL_VERSION_V1 };
    const followResult = encodeFrame(follow as CollabFrame);
    expect(followResult.ok).toBe(false);
    if (!followResult.ok) {
      expect(followResult.code).toBe('unsupported-version');
    }
  });

  it('畸形写令牌帧被拒绝且错误文案不回显令牌', () => {
    const missing = { v: COLLAB_PROTOCOL_VERSION_V3, sessionId: 'thread-1', seq: 1, t: 'write-token' };
    const missingResult = encodeFrame(missing as CollabFrame);
    expect(missingResult.ok).toBe(false);

    const badChars = writeTokenFrame('secret with space');
    const badResult = encodeFrame(badChars);
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) {
      expect(badResult.code).toBe('invalid-field');
      expect(badResult.message).not.toContain('secret with space');
    }
  });

  it('畸形追问帧拒绝缺字段、空内容与倒挂的过期时间', () => {
    const missingId = { v: COLLAB_PROTOCOL_VERSION_V3, sessionId: 'thread-1', seq: 2, t: 'follow-up', text: 'x', createdAt: 1, expiresAt: 2 };
    expect(encodeFrame(missingId as CollabFrame).ok).toBe(false);

    expect(encodeFrame(followUpFrame({ text: '' }) as CollabFrame).ok).toBe(false);
    expect(encodeFrame(followUpFrame({ createdAt: 5_000, expiresAt: 5_000 }) as CollabFrame).ok).toBe(false);
    expect(encodeFrame(followUpFrame({ createdAt: 5_000, expiresAt: 4_000 }) as CollabFrame).ok).toBe(false);
  });
});

describe('collab v3 frame state', () => {
  it('写令牌只与内存期望值比较，错误文案不含任何令牌', () => {
    const state = new CollabV3FrameState();
    const denied = state.acceptWriteToken(writeTokenFrame('wrong-secret'), 'expected-secret');
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.code).toBe('forbidden');
      expect(denied.message).not.toContain('wrong-secret');
      expect(denied.message).not.toContain('expected-secret');
    }
    expect(state.writeAccessGranted).toBe(false);

    const granted = state.acceptWriteToken(writeTokenFrame('expected-secret'), 'expected-secret');
    expect(granted.ok).toBe(true);
    expect(state.writeAccessGranted).toBe(true);
  });

  it('未配置期望令牌时拒绝写令牌帧', () => {
    const state = new CollabV3FrameState();
    expect(state.acceptWriteToken(writeTokenFrame()).ok).toBe(false);
  });

  it('重复追问拒绝、过期追问拒绝、重置后可重新登记', () => {
    let now = 1_000;
    const state = new CollabV3FrameState({ now: () => now });
    const frame = followUpFrame({ createdAt: 900, expiresAt: 2_000 });
    expect(state.acceptFollowUp(frame).ok).toBe(true);
    const duplicate = state.acceptFollowUp(frame);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.code).toBe('invalid-field');
    }

    now = 3_000;
    const expired = state.acceptFollowUp(followUpFrame({ followUpId: 'f2', createdAt: 2_000, expiresAt: 2_500 }));
    expect(expired.ok).toBe(false);
    if (!expired.ok) {
      expect(expired.code).toBe('forbidden');
    }
    expect(state.hasFollowUp('f1')).toBe(false);

    state.reset();
    expect(state.acceptFollowUp(followUpFrame({ createdAt: 3_000, expiresAt: 30_000 })).ok).toBe(true);
  });
});
