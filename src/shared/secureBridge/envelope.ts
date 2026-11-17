// 握手后的 AES-256-GCM 严格序号信封
// 每个方向独立计数，出现重复、跳号或认证失败都必须立即关闭连接

import { utf8ToBytes } from '@noble/hashes/utils.js';
import { concat, os2ip, u32be, u64be } from './canonical';
import { ENVELOPE_AAD_LABEL, PROTOCOL_ID } from './protocol';
import { getSubtle, toArrayBuffer } from './webcrypto';

/** 客户端到服务端方向标签 */
export const DIR_C2S = 1 as const;
/** 服务端到客户端方向标签 */
export const DIR_S2C = 2 as const;
/** 信封方向 */
export type EnvelopeDirection = typeof DIR_C2S | typeof DIR_S2C;
/** 帧格式、序号或认证失败时抛出 */
export class EnvelopeViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnvelopeViolationError';
  }
}
/** 达到用量上限、必须重连换钥时抛出 */
export class EnvelopeLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnvelopeLimitError';
  }
}
const SEQ_LENGTH = 8;
const TAG_LENGTH = 16;
const BLOCK_SIZE = 16;

/** 单帧明文上限 1 MiB */
export const MAX_ENVELOPE_PLAINTEXT_BYTES = 1024 * 1024;

/** 单帧最大字节数 */
export const MAX_ENVELOPE_FRAME_BYTES =
  MAX_ENVELOPE_PLAINTEXT_BYTES + SEQ_LENGTH + TAG_LENGTH;

/** 单方向帧数上限 */
export const MAX_ENVELOPE_FRAMES = 2 ** 24;

/** 单方向加密块上限 */
export const MAX_ENVELOPE_BLOCKS = 2 ** 30;
const AAD = concat(utf8ToBytes(PROTOCOL_ID), utf8ToBytes(ENVELOPE_AAD_LABEL));

/** 构造 12 字节随机数：4 字节方向标签 + 8 字节序号 */
function buildNonce(dir: EnvelopeDirection, seqBytes: Uint8Array): Uint8Array {
  return concat(u32be(dir), seqBytes);
}

/** 计算明文对应的 AES 块数 */
function blockCountFor(length: number): number {
  return Math.ceil(length / BLOCK_SIZE);
}

/** 校验密钥长度并导入为不可导出 AES-GCM 密钥 */
async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return getSubtle().importKey(
    'raw',
    toArrayBuffer(raw),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** 校验方向与起始计数 */
function assertStart(
  dir: EnvelopeDirection,
  seq: number,
  blockCount: number,
): void {
  if (dir !== DIR_C2S && dir !== DIR_S2C) {
    throw new EnvelopeViolationError('envelope direction is invalid');
  }
  if (
    !Number.isSafeInteger(seq) ||
    seq < 0 ||
    !Number.isSafeInteger(blockCount) ||
    blockCount < 0
  ) {
    throw new EnvelopeViolationError('envelope start counters are invalid');
  }
}

/** 帧数上限检查 */
function assertFrameBound(seq: number, side: 'outbound' | 'inbound'): void {
  if (seq >= MAX_ENVELOPE_FRAMES) {
    throw new EnvelopeLimitError(
      `envelope ${side} frame-count bound reached; reconnect required`,
    );
  }
}

/** 块数上限检查 */
function assertBlockBound(
  blockCount: number,
  blocks: number,
  side: 'outbound' | 'inbound',
): void {
  if (blockCount + blocks > MAX_ENVELOPE_BLOCKS) {
    throw new EnvelopeLimitError(
      `envelope ${side} encrypted-block bound reached; reconnect required`,
    );
  }
}

/** 按方向加密封装明文 */
export class EnvelopeSealer {
  private readonly keyBytes: Uint8Array;
  private readonly dir: EnvelopeDirection;
  private seq: number;
  private blockCount: number;
  private cryptoKeyPromise: Promise<CryptoKey> | null = null;

  constructor(
    key: Uint8Array,
    dir: EnvelopeDirection,
    startSeq = 0,
    startBlockCount = 0,
  ) {
    if (key.length !== 32) {
      throw new EnvelopeViolationError('envelope key must be 32 bytes');
    }
    assertStart(dir, startSeq, startBlockCount);
    this.keyBytes = key.slice();
    this.dir = dir;
    this.seq = startSeq;
    this.blockCount = startBlockCount;
  }

  /** 已封装的帧数 */
  get sealedFrameCount(): number {
    return this.seq;
  }

  /** 已封装的加密块数 */
  get sealedBlockCount(): number {
    return this.blockCount;
  }

  /** 封装一帧明文，成功后序号严格加一 */
  async seal(plaintext: Uint8Array): Promise<Uint8Array> {
    if (plaintext.length > MAX_ENVELOPE_PLAINTEXT_BYTES) {
      throw new EnvelopeViolationError(
        'envelope plaintext exceeds the 1 MiB frame limit',
      );
    }
    assertFrameBound(this.seq, 'outbound');
    const blocks = blockCountFor(plaintext.length);
    assertBlockBound(this.blockCount, blocks, 'outbound');
    const seqBytes = u64be(this.seq);
    const encrypted = await getSubtle().encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(buildNonce(this.dir, seqBytes)),
        additionalData: toArrayBuffer(AAD),
        tagLength: 128,
      },
      await this.cryptoKey(),
      toArrayBuffer(plaintext),
    );
    this.seq += 1;
    this.blockCount += blocks;
    return concat(seqBytes, new Uint8Array(encrypted));
  }

  /** 惰性导入并缓存 AES 密钥 */
  private cryptoKey(): Promise<CryptoKey> {
    if (this.cryptoKeyPromise === null) {
      this.cryptoKeyPromise = importAesKey(this.keyBytes);
    }
    return this.cryptoKeyPromise;
  }
}

/** 按方向校验并解密信封帧 */
export class EnvelopeOpener {
  private readonly keyBytes: Uint8Array;
  private readonly dir: EnvelopeDirection;
  private seq: number;
  private blockCount: number;
  private cryptoKeyPromise: Promise<CryptoKey> | null = null;

  constructor(
    key: Uint8Array,
    dir: EnvelopeDirection,
    startSeq = 0,
    startBlockCount = 0,
  ) {
    if (key.length !== 32) {
      throw new EnvelopeViolationError('envelope key must be 32 bytes');
    }
    assertStart(dir, startSeq, startBlockCount);
    this.keyBytes = key.slice();
    this.dir = dir;
    this.seq = startSeq;
    this.blockCount = startBlockCount;
  }

  /** 打开一帧，任何校验失败都不会推进序号 */
  async open(frame: Uint8Array): Promise<Uint8Array> {
    if (frame.length < SEQ_LENGTH + TAG_LENGTH) {
      throw new EnvelopeViolationError('envelope frame is too short');
    }
    if (frame.length - SEQ_LENGTH - TAG_LENGTH > MAX_ENVELOPE_PLAINTEXT_BYTES) {
      throw new EnvelopeViolationError(
        'envelope frame exceeds the 1 MiB plaintext limit',
      );
    }
    assertFrameBound(this.seq, 'inbound');
    const seqBytes = frame.subarray(0, SEQ_LENGTH);
    if (os2ip(seqBytes) !== BigInt(this.seq)) {
      throw new EnvelopeViolationError(
        `envelope sequence mismatch: expected ${this.seq}`,
      );
    }
    let decrypted: ArrayBuffer;
    try {
      decrypted = await getSubtle().decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(buildNonce(this.dir, seqBytes)),
          additionalData: toArrayBuffer(AAD),
          tagLength: 128,
        },
        await this.cryptoKey(),
        toArrayBuffer(frame.subarray(SEQ_LENGTH)),
      );
    } catch {
      throw new EnvelopeViolationError('envelope GCM authentication failed');
    }
    const plaintext = new Uint8Array(decrypted);
    const blocks = blockCountFor(plaintext.length);
    assertBlockBound(this.blockCount, blocks, 'inbound');
    this.seq += 1;
    this.blockCount += blocks;
    return plaintext;
  }

  /** 惰性导入并缓存 AES 密钥 */
  private cryptoKey(): Promise<CryptoKey> {
    if (this.cryptoKeyPromise === null) {
      this.cryptoKeyPromise = importAesKey(this.keyBytes);
    }
    return this.cryptoKeyPromise;
  }
}
