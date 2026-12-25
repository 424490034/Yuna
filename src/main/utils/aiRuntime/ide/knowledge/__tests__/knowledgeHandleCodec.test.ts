/**
 * knowledgeHandleCodec 单测：句柄签发/校验、篡改、跨会话与重启失效。
 */
import {
  getKnowledgeHandleCodec,
  KnowledgeHandleCodec,
  resetKnowledgeHandleCodecForTest,
} from '../knowledgeHandleCodec';

describe('KnowledgeHandleCodec', () => {
  it('签发并校验句柄', () => {
    const codec = new KnowledgeHandleCodec();
    const handle = codec.sign('thread-1', 12, 'item-abc');
    expect(handle.startsWith('k1.')).toBe(true);
    expect(handle.split('.')).toHaveLength(3);
    const result = codec.verify(handle, 'thread-1');
    expect(result).toEqual({
      ok: true,
      payload: { v: 1, sessionId: 'thread-1', knowledgeBaseId: 12, itemId: 'item-abc' },
    });
  });

  it('密钥少于 32 字节拒绝构造', () => {
    expect(() => new KnowledgeHandleCodec(Buffer.alloc(16))).toThrow(/at least 32 bytes/);
  });

  it('错误格式拒绝', () => {
    const codec = new KnowledgeHandleCodec();
    for (const bad of ['', 'k1', 'k1.a', 'k2.abc.def', 'k1.payload.invalid-signature']) {
      const result = codec.verify(bad, 'thread-1');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('REFERENCE_FORMAT_INVALID');
        expect(result.message).toContain('重新检索');
      }
    }
  });

  it('篡改载荷或签名拒绝', () => {
    const codec = new KnowledgeHandleCodec();
    const handle = codec.sign('thread-1', 12, 'item-abc');
    const [prefix, payload, signature] = handle.split('.');
    // info 篡改载荷
    const tamperedPayload = Buffer.from(
      JSON.stringify({ v: 1, sessionId: 'thread-1', knowledgeBaseId: 12, itemId: 'item-other' }),
    ).toString('base64url');
    const resultA = codec.verify(`${prefix}.${tamperedPayload}.${signature}`, 'thread-1');
    expect(resultA.ok).toBe(false);
    if (!resultA.ok) {
      expect(resultA.code).toBe('REFERENCE_SIGNATURE_MISMATCH');
    }
    // info 篡改签名
    const flipped = `${signature.slice(0, -1)}${signature.endsWith('A') ? 'B' : 'A'}`;
    const resultB = codec.verify(`${prefix}.${payload}.${flipped}`, 'thread-1');
    expect(resultB.ok).toBe(false);
    if (!resultB.ok) {
      expect(resultB.code).toBe('REFERENCE_SIGNATURE_MISMATCH');
    }
  });

  it('跨会话使用拒绝', () => {
    const codec = new KnowledgeHandleCodec();
    const handle = codec.sign('thread-1', 12, 'item-abc');
    const result = codec.verify(handle, 'thread-2');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('REFERENCE_SESSION_MISMATCH');
    }
  });

  it('不同密钥（模拟进程重启）旧句柄失效', () => {
    const first = new KnowledgeHandleCodec();
    const handle = first.sign('thread-1', 12, 'item-abc');
    const second = new KnowledgeHandleCodec();
    const result = second.verify(handle, 'thread-1');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('REFERENCE_SIGNATURE_MISMATCH');
    }
  });

  it('进程级单例在重置后使旧句柄失效', () => {
    const codec = getKnowledgeHandleCodec();
    const handle = codec.sign('thread-1', 1, 'item-1');
    expect(getKnowledgeHandleCodec().verify(handle, 'thread-1').ok).toBe(true);
    const next = resetKnowledgeHandleCodecForTest();
    expect(next.verify(handle, 'thread-1').ok).toBe(false);
    expect(getKnowledgeHandleCodec()).toBe(next);
  });
});
