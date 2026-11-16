/**
 * 最小 BER 编解码，覆盖 LDAPv3 所需类型
 */

/** BER 元素定位信息 */
export interface BerElement {
  /** 标签 */
  tag: number;
  /** 内容长度 */
  length: number;
  /** 头部长度 */
  headerLength: number;
  /** 元素起始位置 */
  start: number;
  /** 内容起始位置 */
  valueStart: number;
  /** 内容结束位置 */
  valueEnd: number;
  /** 元素结束位置 */
  end: number;
}

/** LDAP 解码错误 */
export class BerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BerError';
  }
}

/**
 * 编码长度
 * @param length 内容长度
 * @returns 长度字节
 */
export const encodeLength = (length: number): Buffer => {
  if (length < 0 || !Number.isFinite(length)) {
    throw new BerError('BER 长度非法');
  }
  if (length < 0x80) {
    return Buffer.from([length]);
  }
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining = Math.floor(remaining / 256);
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
};

/**
 * 编码 TLV
 * @param tag 标签
 * @param content 内容
 * @returns 编码结果
 */
export const encodeTLV = (tag: number, content: Buffer): Buffer =>
  Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content]);

/**
 * 编码整数
 * @param value 整数
 * @param tag 标签
 * @returns 编码结果
 */
export const encodeInteger = (value: number, tag = 0x02): Buffer => {
  if (!Number.isInteger(value)) {
    throw new BerError('BER 整数非法');
  }
  const bytes: number[] = [];
  let remaining = value;
  if (remaining === 0) {
    bytes.push(0);
  }
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining = Math.floor(remaining / 256);
  }
  if ((bytes[0] & 0x80) !== 0) {
    bytes.unshift(0);
  }
  return encodeTLV(tag, Buffer.from(bytes));
};

/**
 * 编码枚举
 * @param value 枚举值
 * @returns 编码结果
 */
export const encodeEnumerated = (value: number): Buffer =>
  encodeInteger(value, 0x0a);

/**
 * 编码布尔
 * @param value 布尔值
 * @returns 编码结果
 */
export const encodeBoolean = (value: boolean): Buffer =>
  encodeTLV(0x01, Buffer.from([value ? 0xff : 0x00]));

/**
 * 编码 OCTET STRING
 * @param value 字符串或字节
 * @returns 编码结果
 */
export const encodeOctetString = (value: string | Buffer): Buffer =>
  encodeTLV(0x04, typeof value === 'string' ? Buffer.from(value, 'utf8') : value);

/**
 * 编码 SEQUENCE
 * @param items 子元素
 * @returns 编码结果
 */
export const encodeSequence = (items: Buffer[]): Buffer =>
  encodeTLV(0x30, Buffer.concat(items));

/**
 * 编码 SET
 * @param items 子元素
 * @returns 编码结果
 */
export const encodeSet = (items: Buffer[]): Buffer =>
  encodeTLV(0x31, Buffer.concat(items));

/**
 * 编码 APPLICATION 标签
 * @param tagNumber 应用标签号
 * @param content 内容
 * @param constructed 是否构造类型
 * @returns 编码结果
 */
export const encodeApplication = (
  tagNumber: number,
  content: Buffer,
  constructed = true,
): Buffer =>
  encodeTLV(0x40 | (constructed ? 0x20 : 0) | (tagNumber & 0x1f), content);

/**
 * 编码上下文标签
 * @param tagNumber 标签号
 * @param content 内容
 * @param constructed 是否构造类型
 * @returns 编码结果
 */
export const encodeContext = (
  tagNumber: number,
  content: Buffer,
  constructed = false,
): Buffer =>
  encodeTLV((constructed ? 0xa0 : 0x80) | (tagNumber & 0x1f), content);

/**
 * 解码指定偏移的 BER 元素
 * @param buffer 缓冲区
 * @param offset 起始位置
 * @returns 元素定位信息
 */
export const decodeElement = (buffer: Buffer, offset = 0): BerElement => {
  if (offset < 0 || offset >= buffer.length) {
    throw new BerError('BER 数据越界');
  }
  const tag = buffer[offset];
  let cursor = offset + 1;
  if (cursor >= buffer.length) {
    throw new BerError('BER 长度缺失');
  }
  let length = buffer[cursor];
  cursor += 1;
  if ((length & 0x80) !== 0) {
    const count = length & 0x7f;
    if (count === 0 || count > 4) {
      throw new BerError('BER 长度格式非法');
    }
    length = 0;
    for (let index = 0; index < count; index += 1) {
      if (cursor >= buffer.length) {
        throw new BerError('BER 长度越界');
      }
      length = length * 256 + buffer[cursor];
      cursor += 1;
    }
  }
  const valueStart = cursor;
  const valueEnd = valueStart + length;
  if (valueEnd > buffer.length) {
    throw new BerError('BER 内容越界');
  }
  return {
    tag,
    length,
    headerLength: cursor - offset,
    start: offset,
    valueStart,
    valueEnd,
    end: valueEnd,
  };
};

/**
 * 解码子元素
 * @param buffer 缓冲区
 * @param parent 父元素
 * @returns 子元素
 */
export const decodeChildren = (
  buffer: Buffer,
  parent: BerElement,
): BerElement[] => {
  const children: BerElement[] = [];
  let cursor = parent.valueStart;
  while (cursor < parent.valueEnd) {
    const element = decodeElement(buffer, cursor);
    children.push(element);
    cursor = element.end;
  }
  return children;
};

/**
 * 读取整数
 * @param buffer 缓冲区
 * @param element 元素
 * @returns 整数
 */
export const readInteger = (buffer: Buffer, element: BerElement): number => {
  let value = 0;
  for (let index = element.valueStart; index < element.valueEnd; index += 1) {
    value = value * 256 + buffer[index];
  }
  return value;
};

/**
 * 读取布尔
 * @param buffer 缓冲区
 * @param element 元素
 * @returns 布尔值
 */
export const readBoolean = (buffer: Buffer, element: BerElement): boolean =>
  element.valueEnd > element.valueStart && buffer[element.valueStart] !== 0;

/**
 * 读取 OCTET STRING
 * @param buffer 缓冲区
 * @param element 元素
 * @returns 文本
 */
export const readString = (buffer: Buffer, element: BerElement): string =>
  buffer.subarray(element.valueStart, element.valueEnd).toString('utf8');
