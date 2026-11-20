import { ipv4ToNumber, ipv6ToHex } from './parser';

/** MMDB 元数据标记 */
const METADATA_MARKER = Buffer.from([
  0xab, 0xcd, 0xef, 0x4d, 0x61, 0x78, 0x4d, 0x69, 0x6e, 0x64, 0x2e, 0x63, 0x6f,
  0x6d,
]);

/** 数据段与搜索树之间的分隔长度 */
const DATA_SECTION_SEPARATOR_SIZE = 16;

/** 解码递归上限 */
const MAX_DECODE_DEPTH = 128;

/** 单次解码值数量上限 */
export const MMDB_MAX_DECODE_VALUES = 100000;

/** 单次解码展开字节上限 */
export const MMDB_MAX_DECODED_BYTES = 4 * 1024 * 1024;

/** 支持的数据记录宽度 */
const SUPPORTED_RECORD_SIZES = [24, 28, 32];

/** 国家代码格式 */
const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

/** MMDB 值 */
type MmdbValue =
  | string
  | number
  | bigint
  | boolean
  | Buffer
  | MmdbValue[]
  | { [key: string]: MmdbValue }
  | null;

/** MMDB 元数据 */
export interface MmdbMetadata {
  /** 搜索树节点数 */
  nodeCount: number;
  /** 记录宽度 */
  recordSize: number;
  /** IP 版本 */
  ipVersion: 4 | 6;
  /** 数据库类型 */
  databaseType: string;
  /** 构建时间戳 */
  buildEpoch: number;
  /** 描述信息 */
  description: Record<string, string>;
}

/** 解码资源预算 */
interface DecodeBudget {
  /** 已解码值数量 */
  values: number;
  /** 已展开字节数 */
  bytes: number;
}

/** 判断值是否为普通对象 */
const isRecord = (
  value: MmdbValue | undefined,
): value is { [key: string]: MmdbValue } =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !Buffer.isBuffer(value);

/**
 * 判断缓冲区是否为 MMDB
 * @param buffer 原始数据
 * @returns 是否为 MMDB
 */
export const isMmdbBuffer = (buffer: Buffer): boolean =>
  buffer.length > METADATA_MARKER.length &&
  buffer.lastIndexOf(METADATA_MARKER) >= 0;

/**
 * 读取无符号大整数
 * @param buffer 缓冲区
 * @param offset 起始位置
 * @param size 字节数
 * @returns 数值
 */
const readBigUnsigned = (
  buffer: Buffer,
  offset: number,
  size: number,
): bigint => {
  let value = 0n;
  for (let index = 0; index < size; index += 1) {
    value = (value << 8n) | BigInt(buffer[offset + index]);
  }
  return value;
};

/**
 * 将 MMDB 数值转为安全整数
 * @param value 原始值
 * @param fallback 默认值
 * @returns 数值
 */
const toNumber = (
  value: MmdbValue | undefined,
  fallback: number,
): number => {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === 'bigint') {
    return value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : fallback;
  }
  return fallback;
};

/**
 * 读取字符串字段
 * @param value 原始值
 * @param fallback 默认值
 * @returns 字符串
 */
const toStringValue = (value: MmdbValue | undefined, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/** MMDB 数据解码器 */
class MmdbDecoder {
  constructor(
    private readonly buffer: Buffer,
    private readonly dataSectionStart: number,
  ) {}

  /**
   * 读取控制字节后的长度
   * @param size 初始长度
   * @param offset 当前偏移
   * @returns 长度与新偏移
   */
  private readSize(
    size: number,
    offset: number,
  ): { size: number; offset: number } {
    if (size < 29) {
      return { size, offset };
    }
    if (size === 29) {
      this.assertRange(offset, 1);
      return { size: 29 + this.buffer[offset], offset: offset + 1 };
    }
    if (size === 30) {
      this.assertRange(offset, 2);
      return {
        size: 285 + this.buffer.readUInt16BE(offset),
        offset: offset + 2,
      };
    }
    this.assertRange(offset, 3);
    return {
      size: 65821 + this.buffer.readUIntBE(offset, 3),
      offset: offset + 3,
    };
  }

  /**
   * 校验读取范围
   * @param offset 起始位置
   * @param size 字节数
   */
  private assertRange(offset: number, size: number): void {
    if (offset < 0 || size < 0 || offset + size > this.buffer.length) {
      throw new Error('MMDB 数据越界');
    }
  }

  /**
   * 累计解码预算并校验上限
   * @param budget 当前预算
   * @param values 新增值数量
   * @param bytes 新增展开字节数
   */
  private consume(
    budget: DecodeBudget,
    values: number,
    bytes: number,
  ): void {
    budget.values += values;
    budget.bytes += bytes;
    if (
      budget.values > MMDB_MAX_DECODE_VALUES ||
      budget.bytes > MMDB_MAX_DECODED_BYTES
    ) {
      throw new Error('MMDB 解码超出资源上限');
    }
  }

  /**
   * 解码指定位置的数据
   * @param offset 绝对偏移
   * @param depth 递归深度
   * @param budget 解码预算
   * @returns 值与下一个偏移
   */
  decode(
    offset: number,
    depth = 0,
    budget: DecodeBudget = { values: 0, bytes: 0 },
  ): { value: MmdbValue; next: number } {
    if (depth > MAX_DECODE_DEPTH) {
      throw new Error('MMDB 解码层级过深');
    }
    this.consume(budget, 1, 0);
    this.assertRange(offset, 1);
    let cursor = offset;
    const control = this.buffer[cursor];
    cursor += 1;
    let type = control >>> 5;
    if (type === 0) {
      this.assertRange(cursor, 1);
      type = this.buffer[cursor] + 7;
      cursor += 1;
    }
    if (type === 1) {
      return this.decodePointer(control, cursor, depth, budget);
    }
    const sized = this.readSize(control & 0x1f, cursor);
    const size = sized.size;
    cursor = sized.offset;

    switch (type) {
      case 2:
        this.assertRange(cursor, size);
        this.consume(budget, 0, size);
        return {
          value: this.buffer.toString('utf8', cursor, cursor + size),
          next: cursor + size,
        };
      case 3:
        this.assertRange(cursor, 8);
        this.consume(budget, 0, 8);
        return { value: this.buffer.readDoubleBE(cursor), next: cursor + 8 };
      case 4:
        this.assertRange(cursor, size);
        this.consume(budget, 0, size);
        return {
          value: Buffer.from(this.buffer.subarray(cursor, cursor + size)),
          next: cursor + size,
        };
      case 5:
      case 6: {
        this.assertRange(cursor, size);
        this.consume(budget, 0, size);
        return {
          value: Number(readBigUnsigned(this.buffer, cursor, size)),
          next: cursor + size,
        };
      }
      case 7: {
        const map: { [key: string]: MmdbValue } = {};
        let current = cursor;
        for (let index = 0; index < size; index += 1) {
          const key = this.decode(current, depth + 1, budget);
          current = key.next;
          if (typeof key.value !== 'string' || key.value === '__proto__') {
            throw new Error('MMDB 映射键非法');
          }
          const item = this.decode(current, depth + 1, budget);
          current = item.next;
          map[key.value] = item.value;
        }
        return { value: map, next: current };
      }
      case 8: {
        this.assertRange(cursor, size);
        this.consume(budget, 0, size);
        const raw = Number(readBigUnsigned(this.buffer, cursor, size));
        const signBit = 2 ** (size * 8 - 1);
        return {
          value: size > 0 && raw >= signBit ? raw - 2 ** (size * 8) : raw,
          next: cursor + size,
        };
      }
      case 9:
      case 10:
        this.assertRange(cursor, size);
        this.consume(budget, 0, size);
        return {
          value: readBigUnsigned(this.buffer, cursor, size),
          next: cursor + size,
        };
      case 11: {
        const list: MmdbValue[] = [];
        let current = cursor;
        for (let index = 0; index < size; index += 1) {
          const item = this.decode(current, depth + 1, budget);
          current = item.next;
          list.push(item.value);
        }
        return { value: list, next: current };
      }
      case 13:
        return { value: null, next: cursor };
      case 14:
        return { value: size !== 0, next: cursor };
      case 15:
        this.assertRange(cursor, 4);
        this.consume(budget, 0, 4);
        return { value: this.buffer.readFloatBE(cursor), next: cursor + 4 };
      default:
        throw new Error(`MMDB 不支持的数据类型：${type}`);
    }
  }

  /**
   * 解码指针
   * @param control 控制字节
   * @param offset 指针数据偏移
   * @param depth 递归深度
   * @param budget 解码预算
   * @returns 值与原指针后的偏移
   */
  private decodePointer(
    control: number,
    offset: number,
    depth: number,
    budget: DecodeBudget,
  ): { value: MmdbValue; next: number } {
    const pointerSize = (control >>> 3) & 0x3;
    let value = 0;
    let next = offset;
    switch (pointerSize) {
      case 0:
        this.assertRange(offset, 1);
        value = ((control & 0x7) << 8) | this.buffer[offset];
        next = offset + 1;
        break;
      case 1:
        this.assertRange(offset, 2);
        value =
          2048 +
          (((control & 0x7) << 16) | this.buffer.readUInt16BE(offset));
        next = offset + 2;
        break;
      case 2:
        this.assertRange(offset, 3);
        value =
          526336 +
          (((control & 0x7) << 24) | this.buffer.readUIntBE(offset, 3));
        next = offset + 3;
        break;
      default:
        this.assertRange(offset, 4);
        value = this.buffer.readUInt32BE(offset);
        next = offset + 4;
        break;
    }
    const target = this.dataSectionStart + value;
    this.assertRange(target, 1);
    return { value: this.decode(target, depth + 1, budget).value, next };
  }
}

/**
 * 查找元数据起点
 * @param buffer 原始数据
 * @returns 起点
 */
const findMetadataStart = (buffer: Buffer): number => {
  const index = buffer.lastIndexOf(METADATA_MARKER);
  if (index < 0) {
    throw new Error('MMDB 缺少元数据标记');
  }
  return index + METADATA_MARKER.length;
};

/**
 * 解析 MMDB 元数据
 * @param buffer 原始数据
 * @returns 元数据与数据段起点
 */
const parseMetadata = (
  buffer: Buffer,
): { metadata: MmdbMetadata; dataSectionStart: number } => {
  const metadataStart = findMetadataStart(buffer);
  const decoded = new MmdbDecoder(buffer, 0).decode(metadataStart).value;
  if (!isRecord(decoded)) {
    throw new Error('MMDB 元数据格式非法');
  }
  const nodeCount = toNumber(decoded.node_count, 0);
  const recordSize = toNumber(decoded.record_size, 0);
  const ipVersion = toNumber(decoded.ip_version, 0);
  const databaseType = toStringValue(decoded.database_type, 'unknown');
  const buildEpoch = toNumber(decoded.build_epoch, 0);
  if (
    nodeCount <= 0 ||
    !SUPPORTED_RECORD_SIZES.includes(recordSize) ||
    (ipVersion !== 4 && ipVersion !== 6) ||
    !databaseType ||
    databaseType.length > 128
  ) {
    throw new Error('MMDB 元数据内容非法');
  }
  const description: Record<string, string> = {};
  if (isRecord(decoded.description)) {
    for (const [key, value] of Object.entries(decoded.description)) {
      if (typeof value === 'string') {
        description[key] = value;
      }
    }
  }
  const treeSize = (nodeCount * recordSize) / 4;
  const dataSectionStart = treeSize + DATA_SECTION_SEPARATOR_SIZE;
  if (
    !Number.isSafeInteger(treeSize) ||
    treeSize <= 0 ||
    dataSectionStart > metadataStart ||
    dataSectionStart > buffer.length
  ) {
    throw new Error('MMDB 搜索树长度非法');
  }
  return {
    metadata: {
      nodeCount,
      recordSize,
      ipVersion: ipVersion === 4 ? 4 : 6,
      databaseType,
      buildEpoch,
      description,
    },
    dataSectionStart,
  };
};

/**
 * 读取搜索树记录
 * @param buffer 原始数据
 * @param recordSize 记录宽度
 * @param node 节点序号
 * @param index 分支，0 为左，1 为右
 * @returns 记录值
 */
const readRecord = (
  buffer: Buffer,
  recordSize: number,
  node: number,
  index: 0 | 1,
): number => {
  const nodeByteSize = recordSize / 4;
  const offset = node * nodeByteSize;
  if (recordSize === 24) {
    return buffer.readUIntBE(offset + index * 3, 3);
  }
  if (recordSize === 28) {
    const middle = buffer[offset + 3];
    return index === 0
      ? ((middle & 0xf0) << 20) | buffer.readUIntBE(offset, 3)
      : ((middle & 0x0f) << 24) | buffer.readUIntBE(offset + 4, 3);
  }
  return buffer.readUInt32BE(offset + index * 4);
};

/**
 * 读取记录中的国家代码
 * @param value 原始记录
 * @returns 国家代码
 */
const readCountryCode = (value: MmdbValue): string => {
  if (!isRecord(value)) {
    return '';
  }
  for (const key of [
    'country',
    'registered_country',
    'represented_country',
  ]) {
    const node = value[key];
    if (!isRecord(node)) {
      continue;
    }
    const code = node.iso_code;
    if (typeof code !== 'string') {
      continue;
    }
    const normalized = code.trim().toUpperCase();
    if (COUNTRY_CODE_PATTERN.test(normalized)) {
      return normalized;
    }
  }
  return '';
};

/** MMDB 查询器 */
export interface MmdbReader {
  /** 元数据 */
  readonly metadata: MmdbMetadata;
  /** 查询 IP 国家代码 */
  lookup(ip: string): string;
}

/** 地址位数据 */
interface AddressBits {
  /** IP 版本 */
  version: 4 | 6;
  /** 位序列 */
  bits: number[];
}

/**
 * 将 IPv4 数值转为位序列
 * @param value IPv4 数值
 * @returns 位序列
 */
const ipv4Bits = (value: number): number[] =>
  Array.from({ length: 32 }, (_, index) => (value >>> (31 - index)) & 1);

/**
 * 解析地址位序列
 * @param ip IP 地址
 * @returns 位序列，非法时返回 null
 */
const parseAddressBits = (ip: string): AddressBits | null => {
  const v6 = ipv6ToHex(ip);
  if (v6) {
    if (v6.startsWith('00000000000000000000ffff')) {
      return {
        version: 4,
        bits: ipv4Bits(Number.parseInt(v6.slice(24), 16)),
      };
    }
    const bits: number[] = [];
    for (let index = 0; index < 128; index += 1) {
      const nibble = Number.parseInt(v6[Math.floor(index / 4)], 16);
      bits.push((nibble >> (3 - (index % 4))) & 1);
    }
    return { version: 6, bits };
  }
  const v4 = ipv4ToNumber(ip);
  if (v4 === null) {
    return null;
  }
  return { version: 4, bits: ipv4Bits(v4) };
};

/**
 * 创建 MMDB 查询器
 * @param buffer 原始数据
 * @returns 查询器
 */
export const createMmdbReader = (buffer: Buffer): MmdbReader => {
  const { metadata, dataSectionStart } = parseMetadata(buffer);
  const decoder = new MmdbDecoder(buffer, dataSectionStart);
  const cache = new Map<number, string>();

  /**
   * 读取数据指针对应的国家代码
   * @param pointer 数据指针
   * @returns 国家代码
   */
  const readCountry = (pointer: number): string => {
    const dataOffset =
      pointer - metadata.nodeCount - DATA_SECTION_SEPARATOR_SIZE;
    if (dataOffset < 0) {
      return '';
    }
    const absolute = dataSectionStart + dataOffset;
    let countryCode = cache.get(absolute);
    if (countryCode === undefined) {
      countryCode = readCountryCode(decoder.decode(absolute).value);
      cache.set(absolute, countryCode);
    }
    return countryCode;
  };

  let ipv4Start:
    | { node: number }
    | { pointer: number }
    | null
    | undefined;

  /**
   * 查找 IPv4 起始节点
   * @returns 起始节点或数据指针
   */
  const findIpv4Start = ():
    | { node: number }
    | { pointer: number }
    | null => {
    if (ipv4Start !== undefined) {
      return ipv4Start;
    }
    let current = 0;
    for (let index = 0; index < 96; index += 1) {
      const record = readRecord(buffer, metadata.recordSize, current, 0);
      if (record === metadata.nodeCount) {
        ipv4Start = null;
        return ipv4Start;
      }
      if (record > metadata.nodeCount) {
        ipv4Start = { pointer: record };
        return ipv4Start;
      }
      current = record;
    }
    ipv4Start = { node: current };
    return ipv4Start;
  };

  return {
    metadata,
    lookup(ip: string): string {
      const address = parseAddressBits(ip);
      if (!address) {
        return '';
      }
      if (metadata.ipVersion === 4 && address.version === 6) {
        return '';
      }
      let current = 0;
      if (metadata.ipVersion === 6 && address.version === 4) {
        const start = findIpv4Start();
        if (!start) {
          return '';
        }
        if ('pointer' in start) {
          return readCountry(start.pointer);
        }
        current = start.node;
      }
      for (const bit of address.bits) {
        const record = readRecord(
          buffer,
          metadata.recordSize,
          current,
          bit === 0 ? 0 : 1,
        );
        if (record === metadata.nodeCount) {
          return '';
        }
        if (record > metadata.nodeCount) {
          return readCountry(record);
        }
        current = record;
      }
      return '';
    },
  };
};