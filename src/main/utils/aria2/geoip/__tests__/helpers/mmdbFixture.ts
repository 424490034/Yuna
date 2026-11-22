/** MMDB 测试数据构建选项 */
export interface MmdbFixtureOptions {
  /** IP 版本 */
  ipVersion: 4 | 6;
  /** 前缀字节 */
  prefixBytes: number[];
  /** 前缀长度 */
  prefixLength: number;
  /** 国家代码 */
  countryCode: string;
  /** 使用注册国家字段而非国家字段 */
  useRegisteredCountry?: boolean;
}

/** 元数据标记 */
const METADATA_MARKER = Buffer.from([
  0xab, 0xcd, 0xef, 0x4d, 0x61, 0x78, 0x4d, 0x69, 0x6e, 0x64, 0x2e, 0x63, 0x6f,
  0x6d,
]);

/**
 * 生成尺寸编码
 * @param size 数据长度
 * @returns 尺寸编码与附加字节
 */
const encodeSize = (
  size: number,
): { code: number; extra: Buffer } => {
  if (size < 29) {
    return { code: size, extra: Buffer.alloc(0) };
  }
  if (size < 285) {
    return { code: 29, extra: Buffer.from([size - 29]) };
  }
  if (size < 65821) {
    const extra = Buffer.alloc(2);
    extra.writeUInt16BE(size - 285);
    return { code: 30, extra };
  }
  if (size <= 65821 + 0xffffff) {
    const extra = Buffer.alloc(3);
    extra.writeUIntBE(size - 65821, 0, 3);
    return { code: 31, extra };
  }
  throw new Error('测试数据长度过大');
};

/**
 * 生成控制字节
 * @param type 数据类型
 * @param size 数据长度
 * @returns 控制字节
 */
export const encodeControl = (type: number, size: number): Buffer => {
  const { code, extra } = encodeSize(size);
  if (type > 7) {
    return Buffer.concat([
      Buffer.from([code, type - 7]),
      extra,
    ]);
  }
  return Buffer.concat([
    Buffer.from([(type << 5) | code]),
    extra,
  ]);
};

/**
 * 编码字符串
 * @param value 字符串
 * @returns 缓冲区
 */
export const encodeString = (value: string): Buffer => {
  const bytes = Buffer.from(value, 'utf8');
  return Buffer.concat([encodeControl(2, bytes.length), bytes]);
};

/**
 * 编码无符号整数
 * @param type 数据类型
 * @param value 数值
 * @param size 字节数
 * @returns 缓冲区
 */
export const encodeUnsigned = (
  type: number,
  value: number,
  size: number,
): Buffer => {
  const bytes = Buffer.alloc(size);
  if (size === 8) {
    bytes.writeBigUInt64BE(BigInt(value));
  } else {
    bytes.writeUIntBE(value, 0, size);
  }
  return Buffer.concat([encodeControl(type, size), bytes]);
};

/**
 * 编码映射
 * @param entries 键值对
 * @returns 缓冲区
 */
const encodeMap = (entries: Array<[string, Buffer]>): Buffer => {
  const parts: Buffer[] = [encodeControl(7, entries.length)];
  for (const [key, value] of entries) {
    parts.push(encodeString(key), value);
  }
  return Buffer.concat(parts);
};

/**
 * 编码数组
 * @param items 元素
 * @returns 缓冲区
 */
export const encodeArray = (items: Buffer[]): Buffer =>
  Buffer.concat([encodeControl(11, items.length), ...items]);

/** 自定义数据测试选项 */
export interface MmdbDataFixtureOptions {
  /** IP 版本 */
  ipVersion: 4 | 6;
  /** 前缀字节 */
  prefixBytes: number[];
  /** 前缀长度 */
  prefixLength: number;
  /** 原始数据记录 */
  data: Buffer;
}

/**
 * 使用指定数据记录构建最小 MMDB 测试数据
 * @param options 选项
 * @returns MMDB 缓冲区
 */
export const buildMmdbFixtureFromData = (
  options: MmdbDataFixtureOptions,
): Buffer => {
  const { ipVersion, prefixBytes, prefixLength, data } = options;
  if (prefixLength <= 0 || prefixLength > (ipVersion === 4 ? 32 : 128)) {
    throw new Error('测试前缀长度非法');
  }
  const nodeCount = prefixLength;
  const recordSize = 24;
  const recordBytes = (recordSize / 4);
  const treeSize = nodeCount * recordBytes;
  const dataPointer = nodeCount + 16;
  const tree = Buffer.alloc(treeSize);
  for (let index = 0; index < prefixLength; index += 1) {
    const byte = prefixBytes[index >> 3] ?? 0;
    const bit = (byte >> (7 - (index & 7))) & 1;
    const offset = index * recordBytes;
    const child = index === prefixLength - 1 ? dataPointer : index + 1;
    const left = bit === 0 ? child : nodeCount;
    const right = bit === 0 ? nodeCount : child;
    tree.writeUIntBE(left, offset, 3);
    tree.writeUIntBE(right, offset + 3, 3);
  }
  const metadata = encodeMap([
    ['node_count', encodeUnsigned(6, nodeCount, 4)],
    ['record_size', encodeUnsigned(5, recordSize, 1)],
    ['ip_version', encodeUnsigned(5, ipVersion, 1)],
    ['database_type', encodeString('Test-Country')],
    ['languages', encodeArray([encodeString('en')])],
    ['binary_format_major_version', encodeUnsigned(5, 2, 1)],
    ['binary_format_minor_version', encodeUnsigned(5, 0, 1)],
    ['build_epoch', encodeUnsigned(9, 1700000000, 8)],
    ['description', encodeMap([['en', encodeString('test')]])],
  ]);
  return Buffer.concat([
    tree,
    Buffer.alloc(16),
    data,
    METADATA_MARKER,
    metadata,
  ]);
};

/**
 * 构建最小 MMDB 测试数据
 * @param options 选项
 * @returns MMDB 缓冲区
 */
export const buildMmdbFixture = (options: MmdbFixtureOptions): Buffer => {
  const { ipVersion, prefixBytes, prefixLength, countryCode } = options;
  const field = options.useRegisteredCountry
    ? 'registered_country'
    : 'country';
  const data = encodeMap([
    [
      field,
      encodeMap([['iso_code', encodeString(countryCode)]]),
    ],
  ]);
  return buildMmdbFixtureFromData({
    ipVersion,
    prefixBytes,
    prefixLength,
    data,
  });
};
