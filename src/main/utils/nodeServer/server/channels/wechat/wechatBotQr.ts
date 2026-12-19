/**
 * wechatBotQr — 微信机器人二维码 PNG 渲染
 *
 * 说明：仓库内已有相同 QR 矩阵渲染实现（openclaw 侧 wechat-login.ts 通过
 * createRequire 解析 openclaw 依赖目录的 qrcode-terminal 内部模块）。
 * 此处独立实现一份等价渲染，避免依赖外部目录布局，渲染产物为 PNG dataURL 供 UI 展示。
 */
import { deflateSync } from 'node:zlib';

// info QR 纠错等级：L（最低纠错，容量最大，扫码端容错足够）
const ECC_L = 1;

// info 容量表：每个纠错等级与版本对应的最大数据码字数下标
// info L 级：0..9, 10..26, 27..49, 50..79
// info 每级容量（字节）为该表索引项，版本 1-40
const ECC_L_CAPACITY: readonly number[] = [
  17, 32, 53, 78, 106, 134, 154, 192, 230, 271,
  321, 367, 425, 458, 520, 586, 644, 718, 792, 858,
  929, 1003, 1091, 1171, 1273, 1367, 1465, 1528, 1628, 1732,
  1840, 1952, 2068, 2188, 2303, 2431, 2563, 2699, 2809, 2953,
];

/** QR 码字块参数：每版本的总码字数与分块描述 */
type BlockSpec = {
  /** 数据块组数 */
  groups: number;
  /** 该版本数据码字总数（不含纠错码字） */
  dataWords: number;
  /** 每块纠错码字数 */
  eccWords: number;
};

/**
 * 版本 1-40 的 L 级分块参数。
 *
 * totalCodewords 为权威总码字数（数据 + 纠错），
 * groups 与 eccWords 取自标准 L 级表，
 * 数据码字总数 = totalCodewords - groups * eccWords。
 */
const BLOCK_TABLE: readonly BlockSpec[] = [
  { groups: 1, dataWords: 19, eccWords: 7 },
  { groups: 1, dataWords: 34, eccWords: 10 },
  { groups: 1, dataWords: 55, eccWords: 15 },
  { groups: 1, dataWords: 80, eccWords: 20 },
  { groups: 1, dataWords: 108, eccWords: 26 },
  { groups: 2, dataWords: 136, eccWords: 18 },
  { groups: 2, dataWords: 156, eccWords: 20 },
  { groups: 2, dataWords: 194, eccWords: 24 },
  { groups: 2, dataWords: 232, eccWords: 30 },
  { groups: 2, dataWords: 310, eccWords: 18 },
  { groups: 4, dataWords: 324, eccWords: 20 },
  { groups: 4, dataWords: 370, eccWords: 24 },
  { groups: 4, dataWords: 428, eccWords: 26 },
  { groups: 4, dataWords: 461, eccWords: 30 },
  { groups: 2, dataWords: 611, eccWords: 22 },
  { groups: 4, dataWords: 637, eccWords: 24 },
  { groups: 4, dataWords: 703, eccWords: 28 },
  { groups: 4, dataWords: 781, eccWords: 30 },
  { groups: 3, dataWords: 907, eccWords: 28 },
  { groups: 3, dataWords: 1001, eccWords: 28 },
  { groups: 3, dataWords: 1072, eccWords: 28 },
  { groups: 4, dataWords: 1146, eccWords: 28 },
  { groups: 4, dataWords: 1252, eccWords: 28 },
  { groups: 4, dataWords: 1362, eccWords: 28 },
  { groups: 4, dataWords: 1476, eccWords: 28 },
  { groups: 4, dataWords: 1594, eccWords: 28 },
  { groups: 4, dataWords: 1716, eccWords: 28 },
  { groups: 4, dataWords: 1809, eccWords: 28 },
  { groups: 6, dataWords: 1883, eccWords: 28 },
  { groups: 6, dataWords: 2017, eccWords: 28 },
  { groups: 6, dataWords: 2167, eccWords: 26 },
  { groups: 6, dataWords: 2309, eccWords: 26 },
  { groups: 7, dataWords: 2429, eccWords: 26 },
  { groups: 8, dataWords: 2553, eccWords: 26 },
  { groups: 8, dataWords: 2668, eccWords: 26 },
  { groups: 9, dataWords: 2800, eccWords: 26 },
  { groups: 9, dataWords: 2962, eccWords: 26 },
  { groups: 10, dataWords: 3102, eccWords: 26 },
  { groups: 12, dataWords: 3220, eccWords: 26 },
  { groups: 12, dataWords: 3394, eccWords: 26 },
  { groups: 12, dataWords: 3564, eccWords: 26 },
  { groups: 13, dataWords: 3730, eccWords: 26 },
  { groups: 14, dataWords: 3907, eccWords: 26 },
  { groups: 15, dataWords: 4088, eccWords: 26 },
  { groups: 16, dataWords: 4275, eccWords: 26 },
  { groups: 17, dataWords: 4468, eccWords: 26 },
  { groups: 18, dataWords: 4667, eccWords: 26 },
  { groups: 19, dataWords: 4873, eccWords: 26 },
  { groups: 19, dataWords: 5085, eccWords: 26 },
  { groups: 20, dataWords: 5303, eccWords: 26 },
  { groups: 21, dataWords: 5527, eccWords: 26 },
  { groups: 22, dataWords: 5757, eccWords: 26 },
  { groups: 24, dataWords: 5997, eccWords: 26 },
  { groups: 25, dataWords: 6241, eccWords: 26 },
  { groups: 25, dataWords: 6491, eccWords: 26 },
  { groups: 26, dataWords: 6749, eccWords: 26 },
  { groups: 28, dataWords: 7013, eccWords: 26 },
  { groups: 29, dataWords: 7283, eccWords: 26 },
  { groups: 31, dataWords: 7559, eccWords: 26 },
  { groups: 33, dataWords: 7841, eccWords: 26 },
  { groups: 35, dataWords: 8129, eccWords: 26 },
  { groups: 37, dataWords: 8423, eccWords: 26 },
  { groups: 38, dataWords: 8723, eccWords: 26 },
];

/** QR 矩阵（模块坐标 → 是否深色） */
type QrMatrix = {
  modules: number;
  isDark: (row: number, col: number) => boolean;
};

/** QR 标准最大版本号 */
const MAX_QR_VERSION = 40;

/** 指定版本的总码字数（数据码字 + 纠错码字）；版本越界返回 0 */
export function getTotalCodewords(version: number): number {
  if (!Number.isInteger(version) || version < 1 || version > MAX_QR_VERSION) {
    return 0;
  }
  const spec = BLOCK_TABLE[version - 1];
  if (!spec) {
    return 0;
  }
  return spec.dataWords + spec.eccWords * spec.groups;
}

// info GF(256) 对数表与指数表
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGfTables(): void {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

/** GF(256) 乘法 */
function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) {
    return 0;
  }
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** 生成 Reed-Solomon 纠错码字 */
function rsEncode(data: number[], eccLen: number): number[] {
  // info 生成多项式系数（按 eccLen 递推）
  const gen: number[] = [1];
  for (let i = 0; i < eccLen; i += 1) {
    const next = new Array<number>(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j += 1) {
      next[j] ^= gfMul(gen[j], 1);
      next[j + 1] ^= gfMul(gen[j], GF_EXP[i]);
    }
    gen.length = next.length;
    for (let j = 0; j < next.length; j += 1) {
      gen[j] = next[j];
    }
  }
  const genNoLead = gen.slice(1);

  const res = new Array<number>(eccLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ res[0];
    res.shift();
    res.push(0);
    if (factor !== 0) {
      for (let i = 0; i < genNoLead.length; i += 1) {
        res[i] ^= gfMul(genNoLead[i], factor);
      }
    }
  }
  return res;
}

/** 按内容长度选择最小可用版本；无可用版本返回 0 */
function pickVersion(byteLength: number): number {
  for (let version = 1; version <= BLOCK_TABLE.length; version += 1) {
    const capacity = ECC_L_CAPACITY[version - 1];
    const spec = BLOCK_TABLE[version - 1];
    // info 容量为可编码字节数；数据码字需容纳「模式 + 长度 + 内容 + 终止符」
    if (byteLength <= capacity && spec.dataWords * 8 >= bytesToBits(byteLength, version)) {
      return version;
    }
  }
  return 0;
}

/** 计算内容编码后的位长度（4bit 模式 + 长度字段 + 内容位） */
function bytesToBits(byteLength: number, version: number): number {
  return 4 + (version <= 9 ? 8 : 16) + byteLength * 8;
}

/** 字节数组转数据码字（模式 4 = 字节模式） */
function buildDataCodewords(bytes: number[], version: number): number[] {
  const capacity = ECC_L_CAPACITY[version - 1];
  const bits: number[] = [];
  const pushBits = (value: number, len: number): void => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((value >> i) & 1);
    }
  };

  // info 模式指示（4 bit）+ 字符计数（字节模式：版本 1-9 为 8bit，10-40 为 16bit）
  pushBits(4, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const byte of bytes) {
    pushBits(byte, 8);
  }

  // info 终止符（最多 4 bit）
  const capacityBits = BLOCK_TABLE[version - 1].dataWords * 8;
  const terminator = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminator);
  // info 补齐到字节边界
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) {
      byte = (byte << 1) | bits[i + j];
    }
    codewords.push(byte);
  }

  // info 交替填充字节（0xEC / 0x11）
  const pads = [0xec, 0x11];
  let padIndex = 0;
  while (codewords.length < capacity) {
    codewords.push(pads[padIndex % 2]);
    padIndex += 1;
  }
  return codewords;
}

/** 交错数据块与纠错块，输出最终码字序列 */
function interleaveBlocks(dataCodewords: number[], version: number): number[] {
  const spec = BLOCK_TABLE[version - 1];
  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let offset = 0;

  // info 按标准规则切分：前 groups-1 块等长，末块承载余数字
  const baseSize = Math.floor(spec.dataWords / spec.groups);
  const remainder = spec.dataWords % spec.groups;
  for (let i = 0; i < spec.groups; i += 1) {
    const size = baseSize + (i < remainder ? 1 : 0);
    const block = dataCodewords.slice(offset, offset + size);
    offset += size;
    dataBlocks.push(block);
    eccBlocks.push(rsEncode(block, spec.eccWords));
  }

  const result: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        result.push(block[i]);
      }
    }
  }
  for (let i = 0; i < spec.eccWords; i += 1) {
    for (const block of eccBlocks) {
      result.push(block[i]);
    }
  }
  return result;
}

/** 模块坐标访问器（行优先存储） */
function buildMatrix(codewords: number[], version: number): QrMatrix {
  const size = version * 4 + 17;
  const modules: Array<0 | 1 | undefined> = new Array(size * size).fill(undefined);

  const setFn = (row: number, col: number, dark: boolean): void => {
    if (row < 0 || col < 0 || row >= size || col >= size) {
      return;
    }
    modules[row * size + col] = dark ? 1 : 0;
  };

  // info 定位图案（finder pattern）三个角：7×7 图案 + 外侧 1 圈分隔符，共 8×8
  const drawFinder = (row: number, col: number): void => {
    for (let r = -1; r <= 6; r += 1) {
      for (let c = -1; c <= 6; c += 1) {
        const inRing =
          (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
          (c >= 0 && c <= 6 && (r === 0 || r === 6));
        const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFn(row + r, col + c, inRing || inCore);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // info 分隔符（定位角周围的空白，画法已含于 drawFinder 的 -1 圈，此处仅补齐内侧边）
  for (let i = 0; i < 7; i += 1) {
    setFn(7, i, false);
    setFn(i, 7, false);
    setFn(7, size - 1 - i, false);
    setFn(size - 1 - i, 7, false);
  }

  // info 校正图案（alignment pattern）
  const alignPositions = getAlignmentPositions(version);
  for (const row of alignPositions) {
    for (const col of alignPositions) {
      const nearFinder =
        (row === 6 && col === 6) ||
        (row === 6 && col === size - 7) ||
        (row === size - 7 && col === 6);
      if (nearFinder) {
        continue;
      }
      for (let r = -2; r <= 2; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
          setFn(row + r, col + c, dark);
        }
      }
    }
  }

  // info 定时图案
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    setFn(6, i, dark);
    setFn(i, 6, dark);
  }

  // info 格式信息占位（先标记为已占位，随后写入）
  for (let i = 0; i < 9; i += 1) {
    if (modules[i * size + 8] === undefined) {
      setFn(i, 8, false);
    }
    if (modules[8 * size + i] === undefined) {
      setFn(8, i, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    if (modules[8 * size + (size - 1 - i)] === undefined) {
      setFn(8, size - 1 - i, false);
    }
    if (modules[(size - 1 - i) * size + 8] === undefined) {
      setFn(size - 1 - i, 8, false);
    }
  }

  // info 暗模块（固定深色，位于格式信息区）
  setFn(size - 8, 8, true);

  // info 预留数据区：从右下角开始蛇形填充，写入范围与测试解码器共用同一判定函数
  const isReserved = (row: number, col: number): boolean =>
    isFunctionModule({ version, row, col }) || isFormatModule({ version, row, col });

  // info 放置数据位：列对自右向左，成对上下交替蛇形填充
  let bitIndex = 0;
  const totalDataBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    // info 第 6 列为定时图案，整列跳过（改用第 5 列继续成对）
    if (right === 6) {
      right = 5;
    }
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const col = right - j;
        const row = upward ? size - 1 - vert : vert;
        if (isReserved(row, col) || bitIndex >= totalDataBits) {
          continue;
        }
        const byte = codewords[bitIndex >> 3];
        const bit = (byte >> (7 - (bitIndex & 7))) & 1;
        setFn(row, col, bit === 1);
        bitIndex += 1;
      }
    }
    upward = !upward;
  }

  // info 写格式信息（ECC L + 掩码 0；BCH(15,5) + 异或掩码 0x5412）
  const formatBits = (ECC_L << 3) | 0;
  let bch = formatBits << 10;
  for (let i = 4; i >= 0; i -= 1) {
    if (bch & (1 << (i + 10))) {
      bch ^= 0b10100110111 << i;
    }
  }
  const formatValue = ((formatBits << 10) | bch) ^ 0b101010000010010;

  for (let i = 0; i < 15; i += 1) {
    const dark = ((formatValue >> i) & 1) === 1;
    // 左上角
    if (i < 6) {
      setFn(i, 8, dark);
    } else if (i === 6) {
      setFn(7, 8, dark);
    } else if (i === 7) {
      setFn(8, 8, dark);
    } else if (i === 8) {
      setFn(8, 7, dark);
    } else {
      setFn(8, 14 - i, dark);
    }
    // 右上 + 左下
    if (i < 8) {
      setFn(8, size - 1 - i, dark);
    } else {
      setFn(size - 15 + i, 8, dark);
    }
  }

  return {
    modules: size,
    isDark: (row: number, col: number): boolean => modules[row * size + col] === 1,
  };
}

/** 各版本校正图案坐标 */
function getAlignmentPositions(version: number): number[] {
  if (version === 1) {
    return [];
  }
  const count = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  const first = 6;
  const step = version === 32 ? 26 : Math.ceil((size - first - 6) / (count - 1) / 2) * 2;
  const positions: number[] = [first];
  for (let i = 1; i < count - 1; i += 1) {
    positions.push(size - 7 - (count - 2 - i) * step);
  }
  positions.push(size - 7);
  return positions;
}

/**
 * 判定某模块是否被功能图案占用（不含数据位与格式信息）。
 * 编码器写数据位与测试解码器读数据位共用此函数，从结构上消除读写范围不一致。
 */
export function isFunctionModule(args: {
  version: number;
  row: number;
  col: number;
}): boolean {
  const { version, row, col } = args;
  const size = version * 4 + 17;
  if (row < 0 || col < 0 || row >= size || col >= size) {
    return true;
  }

  // info 三个定位角及其分隔符（各占 8×8：7×7 图案 + 环外侧 1 圈空白）
  for (const [br, bc] of [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ]) {
    if (row >= br - 1 && row <= br + 6 && col >= bc - 1 && col <= bc + 6) {
      return true;
    }
  }

  // info 定时图案：第 6 行与第 6 列
  if (row === 6 || col === 6) {
    return true;
  }

  // info 校正图案（5×5）
  for (const ar of getAlignmentPositions(version)) {
    for (const ac of getAlignmentPositions(version)) {
      const nearFinder =
        (ar === 6 && ac === 6) ||
        (ar === 6 && ac === size - 7) ||
        (ar === size - 7 && ac === 6);
      if (nearFinder) {
        continue;
      }
      if (Math.abs(row - ar) <= 2 && Math.abs(col - ac) <= 2) {
        return true;
      }
    }
  }

  return false;
}

/** 判定是否为格式信息 / 暗模块占位 */
export function isFormatModule(args: { version: number; row: number; col: number }): boolean {
  const { version, row, col } = args;
  const size = version * 4 + 17;
  if (row < 0 || col < 0 || row >= size || col >= size) {
    return true;
  }
  // info 左上角格式信息：第 8 行的 0..8 列与第 8 列的 0..8 行
  if (row === 8 && col <= 8) {
    return true;
  }
  if (col === 8 && row <= 8) {
    return true;
  }
  // info 右上角格式信息副本：第 8 行的 size-8..size-1 列
  if (row === 8 && col >= size - 8) {
    return true;
  }
  // info 左下角格式信息副本：第 8 列的 size-8..size-1 行（含 size-8 行的暗模块）
  if (col === 8 && row >= size - 8) {
    return true;
  }
  return false;
}

/** 逐像素填充 RGBA 缓冲 */
function fillPixel(
  buf: Buffer,
  x: number,
  y: number,
  width: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  const idx = (y * width + x) * 4;
  buf[idx] = r;
  buf[idx + 1] = g;
  buf[idx + 2] = b;
  buf[idx + 3] = a;
}

/** CRC32 表 */
function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = buildCrcTable();

/** CRC32 */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** 写 PNG chunk */
function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = crc32(Buffer.concat([typeBuf, data]));
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/** RGBA 缓冲编码为 PNG */
function encodePng(buffer: Buffer, width: number, height: number): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row += 1) {
    const rawOffset = row * (stride + 1);
    raw[rawOffset] = 0;
    buffer.copy(raw, rawOffset + 1, row * stride, row * stride + stride);
  }
  const compressed = deflateSync(raw);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * 把字符串渲染为 QR PNG dataURL。
 * 内容超出 L 级最大容量时返回空串（调用方提示二维码生成失败）。
 */
export function renderQrPngDataUrl(
  input: string,
  opts: { scale?: number; marginModules?: number } = {},
): string {
  const bytes = Array.from(Buffer.from(input, 'utf-8'));
  const version = pickVersion(bytes.length);
  if (version === 0) {
    return '';
  }
  const codewords = interleaveBlocks(buildDataCodewords(bytes, version), version);
  const matrix = buildMatrix(codewords, version);

  const { scale = 6, marginModules = 4 } = opts;
  const total = matrix.modules + marginModules * 2;
  const size = total * scale;
  const buf = Buffer.alloc(size * size * 4, 255);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const moduleRow = Math.floor(y / scale) - marginModules;
      const moduleCol = Math.floor(x / scale) - marginModules;
      if (matrix.isDark(moduleRow, moduleCol)) {
        fillPixel(buf, x, y, size, 0, 0, 0, 255);
      }
    }
  }
  return `data:image/png;base64,${encodePng(buf, size, size).toString('base64')}`;
}
