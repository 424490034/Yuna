import crypto from 'node:crypto';

/** MBP1 帧魔数 */
export const MBP1_MAGIC = Buffer.from('MBP1', 'ascii');

/** MBP1 协议版本 */
export const MBP1_VERSION = 1;

/** MBP1 头部长度 */
export const MBP1_HEADER_BYTES = 36;

/** MBP1 随机 nonce 长度 */
export const MBP1_NONCE_BYTES = 12;

/** MBP1 认证标签长度 */
export const MBP1_TAG_BYTES = 16;

/** MBP1 单帧明文上限 */
export const MBP1_MAX_PLAINTEXT_BYTES = 1024 * 1024;

/** MBP1 单方向帧数上限 */
export const MBP1_MAX_FRAMES = 2 ** 24;

/** MBP1 默认时钟偏移上限 */
export const MBP1_DEFAULT_CLOCK_SKEW_MS = 120_000;

/** MBP1 方向：客户端到服务端 */
export const MBP1_DIR_C2S = 1 as const;

/** MBP1 方向：服务端到客户端 */
export const MBP1_DIR_S2C = 2 as const;

/** MBP1 方向 */
export type Mbp1Direction = typeof MBP1_DIR_C2S | typeof MBP1_DIR_S2C;

/** MBP1 帧格式或认证失败 */
export class Mbp1ViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Mbp1ViolationError';
  }
}

/** MBP1 达到轮换上限 */
export class Mbp1LimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Mbp1LimitError';
  }
}

/** MBP1 信封配置 */
export interface Mbp1EnvelopeOptions {
  /** 32 字节流量密钥 */
  key: Uint8Array;
  /** 加密方向 */
  direction: Mbp1Direction;
  /** 客户端标识，用于绑定附加数据 */
  clientId: string;
  /** 密钥轮换批次 */
  epoch?: number;
  /** 单方向帧数上限 */
  maxFrames?: number;
  /** 时钟 */
  now?: () => number;
  /** 允许的时钟偏移 */
  maxClockSkewMs?: number;
}

/** 写入 8 字节大端整数 */
const writeU64 = (buffer: Buffer, offset: number, value: number): void => {
  buffer.writeBigUInt64BE(BigInt(value), offset);
};

/** 读取 8 字节大端整数 */
const readU64 = (buffer: Buffer, offset: number): number => {
  const value = buffer.readBigUInt64BE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Mbp1ViolationError('mbp1 counter exceeds safe integer');
  }
  return Number(value);
};

/** 计算客户端标识摘要 */
const clientDigest = (clientId: string): Buffer =>
  crypto.createHash('sha256').update(clientId, 'utf8').digest();

/**
 * MBP1 信封加密器
 * 头部包含版本、方向、批次、序号、时间戳与随机 nonce
 */
export class Mbp1Sealer {
  private readonly key: Buffer;
  private readonly direction: Mbp1Direction;
  private readonly digest: Buffer;
  private readonly epoch: number;
  private readonly maxFrames: number;
  private readonly now: () => number;
  private seq = 0;

  constructor(options: Mbp1EnvelopeOptions) {
    if (options.key.length !== 32) {
      throw new Mbp1ViolationError('mbp1 key must be 32 bytes');
    }
    if (options.direction !== MBP1_DIR_C2S && options.direction !== MBP1_DIR_S2C) {
      throw new Mbp1ViolationError('mbp1 direction is invalid');
    }
    this.key = Buffer.from(options.key);
    this.direction = options.direction;
    this.digest = clientDigest(options.clientId);
    this.epoch = options.epoch ?? 1;
    this.maxFrames = options.maxFrames ?? MBP1_MAX_FRAMES;
    this.now = options.now ?? Date.now;
  }

  /** 已封装帧数 */
  get frameCount(): number {
    return this.seq;
  }

  /**
   * 封装一帧明文
   * @param plaintext 明文
   * @returns MBP1 帧
   */
  seal(plaintext: Uint8Array): Buffer {
    if (this.seq >= this.maxFrames) {
      throw new Mbp1LimitError('mbp1 outbound frame limit reached');
    }
    if (plaintext.length > MBP1_MAX_PLAINTEXT_BYTES) {
      throw new Mbp1ViolationError('mbp1 plaintext exceeds frame limit');
    }
    const header = Buffer.alloc(MBP1_HEADER_BYTES);
    MBP1_MAGIC.copy(header, 0);
    header.writeUInt8(MBP1_VERSION, 4);
    header.writeUInt8(this.direction, 5);
    header.writeUInt16BE(this.epoch, 6);
    writeU64(header, 8, this.seq);
    writeU64(header, 16, this.now());
    const nonce = crypto.randomBytes(MBP1_NONCE_BYTES);
    nonce.copy(header, 24);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(Buffer.concat([header, this.digest]));
    const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    this.seq += 1;
    return Buffer.concat([header, body, cipher.getAuthTag()]);
  }
}

/**
 * MBP1 信封解密器
 * 序号必须严格连续，任何认证或时间戳失败都不会推进序号
 */
export class Mbp1Opener {
  private readonly key: Buffer;
  private readonly direction: Mbp1Direction;
  private readonly digest: Buffer;
  private readonly epoch: number;
  private readonly maxFrames: number;
  private readonly now: () => number;
  private readonly maxClockSkewMs: number;
  private seq = 0;

  constructor(options: Mbp1EnvelopeOptions) {
    if (options.key.length !== 32) {
      throw new Mbp1ViolationError('mbp1 key must be 32 bytes');
    }
    if (options.direction !== MBP1_DIR_C2S && options.direction !== MBP1_DIR_S2C) {
      throw new Mbp1ViolationError('mbp1 direction is invalid');
    }
    this.key = Buffer.from(options.key);
    this.direction = options.direction;
    this.digest = clientDigest(options.clientId);
    this.epoch = options.epoch ?? 1;
    this.maxFrames = options.maxFrames ?? MBP1_MAX_FRAMES;
    this.now = options.now ?? Date.now;
    this.maxClockSkewMs =
      options.maxClockSkewMs ?? MBP1_DEFAULT_CLOCK_SKEW_MS;
  }

  /** 已打开帧数 */
  get frameCount(): number {
    return this.seq;
  }

  /**
   * 打开一帧并校验头部
   * @param frame MBP1 帧
   * @returns 明文
   */
  open(frame: Buffer): Buffer {
    if (frame.length < MBP1_HEADER_BYTES + MBP1_TAG_BYTES) {
      throw new Mbp1ViolationError('mbp1 frame is too short');
    }
    if (this.seq >= this.maxFrames) {
      throw new Mbp1LimitError('mbp1 inbound frame limit reached');
    }
    if (!frame.subarray(0, 4).equals(MBP1_MAGIC)) {
      throw new Mbp1ViolationError('mbp1 magic mismatch');
    }
    if (frame.readUInt8(4) !== MBP1_VERSION) {
      throw new Mbp1ViolationError('mbp1 version mismatch');
    }
    if (frame.readUInt8(5) !== this.direction) {
      throw new Mbp1ViolationError('mbp1 direction mismatch');
    }
    if (frame.readUInt16BE(6) !== this.epoch) {
      throw new Mbp1ViolationError('mbp1 epoch mismatch');
    }
    const seq = readU64(frame, 8);
    if (seq !== this.seq) {
      throw new Mbp1ViolationError('mbp1 sequence mismatch');
    }
    const timestamp = readU64(frame, 16);
    if (Math.abs(this.now() - timestamp) > this.maxClockSkewMs) {
      throw new Mbp1ViolationError('mbp1 timestamp outside allowed window');
    }
    const header = frame.subarray(0, MBP1_HEADER_BYTES);
    const nonce = frame.subarray(24, MBP1_HEADER_BYTES);
    const ciphertext = frame.subarray(
      MBP1_HEADER_BYTES,
      frame.length - MBP1_TAG_BYTES,
    );
    const tag = frame.subarray(frame.length - MBP1_TAG_BYTES);
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, nonce);
      decipher.setAAD(Buffer.concat([header, this.digest]));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      this.seq += 1;
      return plaintext;
    } catch {
      throw new Mbp1ViolationError('mbp1 authentication failed');
    }
  }
}
