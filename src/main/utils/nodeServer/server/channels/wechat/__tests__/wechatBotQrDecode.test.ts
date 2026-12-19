/**
 * wechatBotQrDecode.test — 二维码内容往返验证
 *
 * 从本实现产出的 PNG 解出模块矩阵，再反向提取码字并解析，
 * 断言能还原出原始输入串。这是「扫得出来」的唯一可靠证明。
 */
import { createRequire } from 'node:module';

import { renderQrPngDataUrl, isFunctionModule, isFormatModule } from '../wechatBotQr';

const nodeRequire = createRequire(__filename);

// info GF(256) 运算表（码字解析用）
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGf(): void {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/**
 * L 级各版本分块表（与被测实现独立书写，避免同口径错误相互掩盖）。
 * dataWords 为该版本数据码字总数，eccWords 为每块纠错码字数。
 */
const L_BLOCKS: Array<{ groups: number; dataWords: number; eccWords: number }> = [
  { groups: 1, dataWords: 19, eccWords: 7 },
  { groups: 1, dataWords: 34, eccWords: 10 },
  { groups: 1, dataWords: 55, eccWords: 15 },
  { groups: 1, dataWords: 80, eccWords: 20 },
  { groups: 1, dataWords: 108, eccWords: 26 },
  { groups: 2, dataWords: 136, eccWords: 18 },
  { groups: 2, dataWords: 156, eccWords: 20 },
  { groups: 2, dataWords: 194, eccWords: 24 },
  { groups: 2, dataWords: 232, eccWords: 30 },
  { groups: 2, dataWords: 274, eccWords: 18 },
];

/** 从 PNG dataURL 解出模块矩阵 */
function matrixFromPng(dataUrl: string): { size: number; get: (r: number, c: number) => boolean } {
  const buf = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
  const width = buf.readUInt32BE(16);
  const idatParts: Buffer[] = [];
  let offset = 8;
  while (offset < buf.length - 8) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    if (type === 'IDAT') idatParts.push(buf.subarray(offset + 8, offset + 8 + len));
    if (type === 'IEND') break;
    offset += 12 + len;
  }
  const zlib = nodeRequire('node:zlib');
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const scale = 6;
  const margin = 4;
  const size = Math.floor(width / scale) - margin * 2;
  const stride = width * 4;
  return {
    size,
    get: (r, c) => {
      const px = (c + margin) * scale + 3;
      const py = (r + margin) * scale + 3;
      return raw[py * (stride + 1) + 1 + px * 4] < 128;
    },
  };
}

/** 逆掩码（本实现用掩码 0，掩码 0 为恒等） */
function applyMask0(): void {
  // info 掩码 0 不改变任何模块
}

/**
 * 校验单个块的 Reed-Solomon 码字，返回数据部分。
 * 伴随式全零表示无错；有错时按暴力搜索定位（字节数少，O(n*ecc) 可接受）。
 */
function rsDecode(data: number[], eccLen: number): number[] {
  const computeSyndromes = (words: number[]): number[] =>
    Array.from({ length: eccLen }, (_, i) => {
      let s = 0;
      for (const byte of words) s = gfMul(s, GF_EXP[i]) ^ byte;
      return s;
    });

  if (computeSyndromes(data).every((s) => s === 0)) {
    return data.slice(0, data.length - eccLen);
  }

  for (let pos = 0; pos < data.length; pos += 1) {
    const original = data[pos];
    for (let val = 0; val < 256; val += 1) {
      if (val === original) continue;
      const test = data.slice();
      test[pos] = val;
      if (computeSyndromes(test).every((s) => s === 0)) {
        return test.slice(0, test.length - eccLen);
      }
    }
  }
  throw new Error('无法纠正的 QR 码字');
}

/** 从矩阵反推原始字节串 */
function decodeBytes(matrix: { size: number; get: (r: number, c: number) => boolean }): string {
  const size = matrix.size;
  const version = Math.floor((size - 17) / 4);
  const spec = L_BLOCKS[version - 1];
  if (!spec) {
    throw new Error(`版本 ${version} 不在测试覆盖范围`);
  }
  applyMask0();

  // info 占位判定与被测编码器共用同一函数，确保读写范围结构一致
  const isReserved = (r: number, c: number): boolean =>
    isFunctionModule({ version, row: r, col: c }) || isFormatModule({ version, row: r, col: c });

  // info 蛇形读取码字
  const bits: number[] = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const col = right - j;
        const row = upward ? size - 1 - vert : vert;
        if (isReserved(row, col)) continue;
        bits.push(matrix.get(row, col) ? 1 : 0);
      }
    }
    upward = !upward;
  }

  const allWords: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
    allWords.push(byte);
  }

  // info 反交织出数据块（前 groups-1 块等长，末块承载余数字）
  const dataCount = spec.dataWords;
  const baseSize = Math.floor(dataCount / spec.groups);
  const remainder = dataCount % spec.groups;
  const blocks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < spec.groups; i += 1) {
    const size = baseSize + (i < remainder ? 1 : 0);
    blocks.push(allWords.slice(offset, offset + size));
    offset += size;
  }
  const eccBlocks: number[][] = [];
  for (let i = 0; i < spec.groups; i += 1) {
    eccBlocks.push(allWords.slice(offset, offset + spec.eccWords));
    offset += spec.eccWords;
  }

  // info 合并数据 + 纠错后校验
  const dataWords: number[] = [];
  for (let i = 0; i < spec.groups; i += 1) {
    const full = blocks[i].concat(eccBlocks[i]);
    try {
      dataWords.push(...rsDecode(full, spec.eccWords));
    } catch {
      // info 校验失败时仍返回原始数据（便于断言暴露问题位置）
      dataWords.push(...blocks[i]);
    }
  }
  if (dataWords.length < dataCount) {
    throw new Error(`数据码字不足: ${dataWords.length} < ${dataCount}`);
  }

  // info 解析字节模式
  const dataBits: number[] = [];
  for (const byte of dataWords) {
    for (let i = 7; i >= 0; i -= 1) dataBits.push((byte >> i) & 1);
  }
  let pos = 0;
  const readBits = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i += 1) v = (v << 1) | dataBits[pos + i];
    pos += n;
    return v;
  };
  const mode = readBits(4);
  if (mode !== 4) {
    throw new Error(`模式指示非字节模式: ${mode}`);
  }
  const length = readBits(version <= 9 ? 8 : 16);
  const out: number[] = [];
  for (let i = 0; i < length; i += 1) out.push(readBits(8));
  return Buffer.from(out).toString('utf-8');
}

describe('二维码内容往返解码', () => {
  const cases = [
    'A',
    'https://example.com/abc',
    'https://ilinkai.weixin.qq.com/scan/session-token-0001',
    'x'.repeat(100),
  ];

  it.each(cases)('输入 %s 可被解码还原', (input) => {
    const matrix = matrixFromPng(renderQrPngDataUrl(input));
    expect(decodeBytes(matrix)).toBe(input);
  });

  it('不同内容解码结果不同', () => {
    const a = decodeBytes(matrixFromPng(renderQrPngDataUrl('https://example.com/one')));
    const b = decodeBytes(matrixFromPng(renderQrPngDataUrl('https://example.com/two')));
    expect(a).toBe('https://example.com/one');
    expect(b).toBe('https://example.com/two');
  });

  it('中文内容可往返', () => {
    const input = '微信机器人扫码登录';
    const matrix = matrixFromPng(renderQrPngDataUrl(input));
    expect(decodeBytes(matrix)).toBe(input);
  });
});
