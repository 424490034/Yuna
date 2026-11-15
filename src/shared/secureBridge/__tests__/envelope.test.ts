import { webcrypto } from 'node:crypto';
import { bytesToHex } from '@noble/hashes/utils.js';
import {
  DIR_C2S,
  DIR_S2C,
  EnvelopeOpener,
  EnvelopeSealer,
  EnvelopeViolationError,
  MAX_ENVELOPE_FRAME_BYTES,
  MAX_ENVELOPE_PLAINTEXT_BYTES,
} from '../envelope';

const cryptoImpl = webcrypto as unknown as Crypto;
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    writable: true,
    value: cryptoImpl,
  });
}

/** 生成固定测试密钥 */
function makeKey(seed: number): Uint8Array {
  return new Uint8Array(32).fill(seed);
}

/** 编码字符串 */
function text(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

describe('信封往返与序号', () => {
  it('按方向封装并解密', async () => {
    const key = makeKey(1);
    const sealer = new EnvelopeSealer(key, DIR_C2S);
    const opener = new EnvelopeOpener(key, DIR_C2S);
    const frame = await sealer.seal(text('hello'));
    expect(bytesToHex(frame.subarray(0, 8))).toBe('0000000000000000');
    expect(bytesToHex(await opener.open(frame))).toBe(bytesToHex(text('hello')));
    expect(sealer.sealedFrameCount).toBe(1);
  });

  it('序号从 0 严格递增', async () => {
    const key = makeKey(2);
    const sealer = new EnvelopeSealer(key, DIR_S2C);
    const opener = new EnvelopeOpener(key, DIR_S2C);
    const first = await sealer.seal(text('a'));
    const second = await sealer.seal(text('b'));
    expect(bytesToHex(first.subarray(0, 8))).toBe('0000000000000000');
    expect(bytesToHex(second.subarray(0, 8))).toBe('0000000000000001');
    expect(bytesToHex(await opener.open(first))).toBe(bytesToHex(text('a')));
    expect(bytesToHex(await opener.open(second))).toBe(bytesToHex(text('b')));
    expect(sealer.sealedBlockCount).toBe(2);
  });
});

describe('信封拒绝重放与跳号', () => {
  it('同一帧重复打开失败', async () => {
    const key = makeKey(3);
    const sealer = new EnvelopeSealer(key, DIR_C2S);
    const opener = new EnvelopeOpener(key, DIR_C2S);
    const frame = await sealer.seal(text('once'));
    expect(bytesToHex(await opener.open(frame))).toBe(bytesToHex(text('once')));
    await expect(opener.open(frame)).rejects.toThrow(EnvelopeViolationError);
  });

  it('跳过序号直接打开失败', async () => {
    const key = makeKey(4);
    const sealer = new EnvelopeSealer(key, DIR_C2S);
    await sealer.seal(text('first'));
    const second = await sealer.seal(text('second'));
    const opener = new EnvelopeOpener(key, DIR_C2S);
    await expect(opener.open(second)).rejects.toThrow(EnvelopeViolationError);
  });
});

describe('信封拒绝篡改与方向错误', () => {
  it('密文或认证标签被篡改时失败', async () => {
    const key = makeKey(5);
    const sealer = new EnvelopeSealer(key, DIR_C2S);
    const opener = new EnvelopeOpener(key, DIR_C2S);
    const frame = await sealer.seal(text('payload'));
    const tampered = frame.slice();
    tampered[tampered.length - 1] ^= 1;
    await expect(opener.open(tampered)).rejects.toThrow(EnvelopeViolationError);
  });

  it('序号字段被篡改时失败', async () => {
    const key = makeKey(6);
    const sealer = new EnvelopeSealer(key, DIR_C2S);
    const frame = await sealer.seal(text('payload'));
    const tampered = frame.slice();
    tampered[7] ^= 1;
    const opener = new EnvelopeOpener(key, DIR_C2S);
    await expect(opener.open(tampered)).rejects.toThrow(EnvelopeViolationError);
  });

  it('方向标签不匹配时失败', async () => {
    const key = makeKey(7);
    const sealer = new EnvelopeSealer(key, DIR_C2S);
    const opener = new EnvelopeOpener(key, DIR_S2C);
    await expect(opener.open(await sealer.seal(text('payload')))).rejects.toThrow(
      EnvelopeViolationError,
    );
  });

  it('密钥不匹配时失败', async () => {
    const sealer = new EnvelopeSealer(makeKey(8), DIR_C2S);
    const opener = new EnvelopeOpener(makeKey(9), DIR_C2S);
    await expect(opener.open(await sealer.seal(text('payload')))).rejects.toThrow(
      EnvelopeViolationError,
    );
  });
});

describe('信封尺寸上限', () => {
  it('拒绝超过 1 MiB 的明文', async () => {
    const sealer = new EnvelopeSealer(makeKey(10), DIR_C2S);
    await expect(
      sealer.seal(new Uint8Array(MAX_ENVELOPE_PLAINTEXT_BYTES + 1)),
    ).rejects.toThrow(EnvelopeViolationError);
  });

  it('拒绝超过上限的帧与过短帧', async () => {
    const opener = new EnvelopeOpener(makeKey(10), DIR_C2S);
    await expect(
      opener.open(new Uint8Array(MAX_ENVELOPE_FRAME_BYTES + 1)),
    ).rejects.toThrow(EnvelopeViolationError);
    await expect(opener.open(new Uint8Array(23))).rejects.toThrow(
      EnvelopeViolationError,
    );
  });

  it('拒绝非法密钥长度', () => {
    expect(() => new EnvelopeSealer(new Uint8Array(16), DIR_C2S)).toThrow(
      EnvelopeViolationError,
    );
    expect(() => new EnvelopeOpener(new Uint8Array(16), DIR_C2S)).toThrow(
      EnvelopeViolationError,
    );
  });
});
