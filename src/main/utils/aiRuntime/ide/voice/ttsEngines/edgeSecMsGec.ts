/**
 * Edge 在线语音 Sec-MS-GEC v2 令牌
 *
 * 令牌为「CS64 摘要-SHA256 摘要」拼接形式，由文本时间片与公开客户端令牌派生；
 * 算法与 Edge 朗读端点当前校验口径保持一致。
 */

/** 公开客户端令牌 */
export const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';

/** 当前令牌版本（Chromium 主版本随协议升级） */
export const EDGE_GEC_VERSION = '2-143.0.3650.75';

/** Windows 文件时间纪元（秒） */
const WIN_EPOCH_SECONDS = 11644473600n;

/** 5 分钟窗口（100ns 单位） */
const WINDOW_TICKS = 3000000000n;

/** SHA-256 初始状态 */
const SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
  0x1f83d9ab, 0x5be0cd19,
];

/** 令牌专用初始状态 */
const SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a, 0x6c006f49, 0x04bd35ab,
  0xfeb0a7e4, 0x03effbd2,
];

/** 令牌专用调度常量 */
const SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba, 0xa622ee8c, 0xd1dd9491,
  0xc0dd25a0, 0xf9e70ab6, 0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];

/** SHA-256 轮常量 */
const SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** 首块调整量 */
const SHA256_ADJUSTMENT = 0xc9dc06a7;

/** 首块轮常量（第 15 项替换为调整量） */
const SHA256_BLOCK_CONSTANTS = [
  ...SHA256_ROUND_CONSTANTS.slice(0, 14),
  SHA256_ADJUSTMENT,
  ...SHA256_ROUND_CONSTANTS.slice(15),
];

/** σ0 调整量 */
const SHA256_SIGMA0_ADJUSTMENT = 0x059c0b80;

/** σ1 调整量 */
const SHA256_SIGMA1_ADJUSTMENT = 0x000b92c0;

/** CS64 系数与偏移 */
const CS64_COEFFICIENTS: ReadonlyArray<readonly [number, number]> = [
  [0xe82e91b1, 0xb32700d0],
  [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5],
  [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6],
  [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3],
  [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1],
  [0xcb49e3c6, 0xc5626167],
];

/** CS64 因子 */
const CS64_FACTOR = 0x82893933;
/** CS64 首项调整 0 */
const CS64_ADJUSTMENT0 = 0xf2f90b1a;
/** CS64 首项调整 1 */
const CS64_ADJUSTMENT1 = 0x0b1a0000;

/** 结果保持 32 位无符号 */
const u32 = (value: number): number => value >>> 0;

/** 乘取低 32 位 */
const imul = (left: number, right: number): number =>
  Math.imul(left, right) >>> 0;

/** 32 位循环右移 */
const rotr = (value: number, bits: number): number =>
  ((value >>> bits) | (value << (32 - bits))) >>> 0;

/** 32 位循环左移 16 */
const rotl16 = (value: number): number =>
  (((value << 16) | (value >>> 16)) >>> 0) >>> 0;

/** SHA-256 σ0 */
const sigma0 = (value: number): number =>
  (rotr(value, 7) ^ rotr(value, 18) ^ (value >>> 3)) >>> 0;

/** SHA-256 σ1 */
const sigma1 = (value: number): number =>
  (rotr(value, 17) ^ rotr(value, 19) ^ (value >>> 10)) >>> 0;

/**
 * SHA-256 压缩
 * @param state 起始状态
 * @param words 消息字
 * @param firstRound 起始轮
 * @returns 压缩后的状态
 */
const sha256Rounds = (
  state: readonly number[],
  words: readonly number[],
  firstRound = 0,
): number[] => {
  let [a, b, c, d, e, f, g, h] = state;
  const constants =
    firstRound === 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
  for (let index = firstRound; index < 64; index += 1) {
    const t1 =
      (h +
        (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) +
        (g ^ (e & (f ^ g))) +
        constants[index] +
        words[index]) >>>
      0;
    const t2 =
      ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) +
        ((a & b) | (c & (a | b)))) >>>
      0;
    h = g;
    g = f;
    f = e;
    e = u32(d + t1);
    d = c;
    c = b;
    b = a;
    a = u32(t1 + t2);
  }
  return [a, b, c, d, e, f, g, h];
};

/**
 * 扩展消息调度
 * @param words 消息字
 * @param firstWord 起始下标
 */
const expandSchedule = (words: number[], firstWord: number): void => {
  for (let index = firstWord; index < 64; index += 1) {
    words[index] = u32(
      sigma1(words[index - 2]) +
        words[index - 7] +
        sigma0(words[index - 15]) +
        words[index - 16],
    );
  }
};

/**
 * 计算令牌专用初始状态
 * @param data 令牌前 7 字节
 * @returns 初始状态
 */
const sha256Init = (data: Buffer): number[] => {
  const words: number[] = new Array<number>(64).fill(0);
  words[14] = data.readUIntBE(0, 3);
  words[15] = data.readUIntBE(3, 4);
  for (let index = 16; index <= 29; index += 1) {
    let value = SHA256_SCHEDULE[index - 16];
    if (index - 2 >= 14) {
      value +=
        index === 16
          ? sigma1(words[index - 2]) ^ SHA256_SIGMA1_ADJUSTMENT
          : sigma1(words[index - 2]);
    }
    if (index - 7 >= 14) {
      value += words[index - 7];
    }
    if (index - 15 >= 14) {
      value +=
        index === 29
          ? sigma0(words[index - 15]) ^ SHA256_SIGMA0_ADJUSTMENT
          : sigma0(words[index - 15]);
    }
    words[index] = u32(value);
  }
  words[30] = u32(
    sigma1(words[28]) +
      words[23] +
      sigma0(words[15]) +
      words[14] +
      SHA256_ADJUSTMENT -
      SHA256_ROUND_CONSTANTS[14],
  );
  expandSchedule(words, 31);
  const working = sha256Rounds(SHA256_STATE, words, 14);
  return working.map((value, index) => u32(SHA256_INITIAL[index] + value));
};

/**
 * 计算令牌 SHA-256 摘要
 * @param data 令牌字节
 * @returns 摘要字节
 */
const sha256Digest = (data: Buffer): Buffer => {
  const length = 57 + data.length;
  const padLength = ((55 - length) % 64 + 64) % 64;
  const padded = Buffer.concat([
    data.subarray(7),
    Buffer.from([0x80]),
    Buffer.alloc(padLength),
    (() => {
      const buffer = Buffer.alloc(8);
      buffer.writeBigUInt64BE(BigInt(length * 8));
      return buffer;
    })(),
  ]);
  let state = sha256Init(data.subarray(0, 7));
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words: number[] = new Array<number>(64).fill(0);
    for (let index = 0; index < 16; index += 1) {
      words[index] = padded.readUInt32BE(offset + index * 4);
    }
    expandSchedule(words, 16);
    const working = sha256Rounds(state, words, 0);
    state = working.map((value, index) => u32(state[index] + value));
  }
  const digest = Buffer.alloc(32);
  state.forEach((value, index) => digest.writeUInt32BE(value >>> 0, index * 4));
  return digest;
};

/**
 * 小端 32 位字（含前导 0，长度为偶数）
 * @param data 原始字节
 * @returns 字数组
 */
const wordsLe4Even = (data: Buffer): number[] => {
  const pad = (4 - (data.length % 4)) % 4;
  const buffer = Buffer.concat([data, Buffer.alloc(pad)]);
  const words: number[] = [];
  for (let offset = 0; offset < buffer.length; offset += 4) {
    words.push(buffer.readUInt32LE(offset));
  }
  if (words.length % 2 === 1) {
    words.push(0);
  }
  return words;
};

/**
 * 计算令牌 CS64 摘要
 * @param data 令牌字节
 * @param digest SHA-256 摘要
 * @returns CS64 摘要
 */
const cs64Digest = (data: Buffer, digest: Buffer): Buffer => {
  let keyA = digest.readUInt32LE(0) | 1;
  let keyB = digest.readUInt32LE(4) | 1;
  keyA = u32(keyA);
  keyB = u32(keyB);
  const factors = [imul(keyA, CS64_FACTOR), imul(keyB, CS64_FACTOR)];
  const terms = CS64_COEFFICIENTS.map(([coefficient], index) =>
    imul(coefficient, factors[index % 2]),
  );
  const offsets: number[] = CS64_COEFFICIENTS.map(([, offset]) =>
    u32(offset),
  );
  const words = wordsLe4Even(Buffer.concat([Buffer.from([0]), data]));
  words.forEach((word, index) => {
    const even = index % 2 === 0;
    let term = imul(word, even ? keyA : keyB);
    let offset = imul(rotl16(word), even ? 0xef0569fb : 0xc31713db);
    if (index === 0) {
      term = u32(term + imul(CS64_ADJUSTMENT0, factors[0]));
      offset = u32(offset + CS64_ADJUSTMENT1);
    }
    terms.push(term);
    offsets.push(offset);
  });
  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let index = 0; index < terms.length; index += 2) {
    const x = terms[index];
    const y = terms[index + 1];
    let t = rotl16(u32(offsets[index] + x));
    let q = imul(t, 0x76f50f34);
    swapAcc = u32(swapAcc + imul(rotl16(q), 0xc3efea97) + q);
    t = rotl16(u32(offsets[index + 1] + y));
    q = imul(t, 0x1881ce3c);
    swapLast = u32(imul(rotl16(q), 0x35bd1ec9) + q);
    swapAcc = u32(swapAcc + swapLast);

    state = u32(imul(state, keyA) + x);
    state = imul(rotl16(state), 0xcf98b111);
    state = imul(rotl16(state), 0x87085b9f);
    state = imul(rotl16(state), 0x12ceb96d);
    state = imul(rotl16(state), 0x257e1d83);
    acc = u32(acc + state);
    t = u32(imul(state, keyB) + y);
    t = imul(rotl16(t), 0xa27416f5);
    t = imul(rotl16(t), 0xd38396ff);
    state = imul(rotl16(imul(rotl16(t), 0x7c932b89)), 0xbfa49f69);
    acc = u32(acc + state);
  }
  const result = Buffer.alloc(8);
  result.writeUInt32LE(u32(swapLast ^ state), 0);
  result.writeUInt32LE(u32(swapAcc ^ acc), 4);
  return result;
};

/**
 * 计算令牌双摘要
 * @param data 令牌字节
 * @returns [CS64 十六进制, SHA256 十六进制]
 */
const tokenHash = (data: Buffer): [string, string] => {
  const digest = sha256Digest(data);
  const cs64 = cs64Digest(data, digest).toString('hex').toUpperCase();
  return [cs64, digest.toString('hex').toUpperCase()];
};

/**
 * 生成 Sec-MS-GEC v2 令牌
 * @param nowMs 当前毫秒时间戳（测试可注入）
 * @returns `CS64-SHA256` 令牌
 */
export const generateSecMsGec = (nowMs = Date.now()): string => {
  const seconds = BigInt(Math.floor(nowMs / 1000));
  const ticks = (seconds + WIN_EPOCH_SECONDS) * 10000000n;
  const rounded = ticks - (ticks % WINDOW_TICKS);
  const [cs64, sha] = tokenHash(
    Buffer.from(`${rounded}${TRUSTED_CLIENT_TOKEN}`, 'ascii'),
  );
  return `${cs64}-${sha}`;
};
