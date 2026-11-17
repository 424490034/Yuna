/**
 * isoDirRecordCore — ISO9660 目录记录与卷描述符解析纯函数。
 *
 * 仅处理字节布局与标识解码，不执行 IO；
 * 目录遍历与成员读取由 isoArchiveReader 负责。
 */

/** ISO 扇区大小 */
export const ISO_SECTOR_SIZE = 2048;

/** 卷描述符起始偏移 */
export const ISO_DESCRIPTOR_START = 16 * ISO_SECTOR_SIZE;

/** ISO 目录记录 */
export interface IsoRecord {
  /** 数据起始扇区 */
  extent: number;
  /** 字节数 */
  size: number;
  /** 扩展属性扇区数 */
  extendedAttributeBlocks: number;
  /** 标志位（0x02 为目录） */
  flags: number;
  /** 交错单元大小 */
  fileUnitSize: number;
  /** 交错间隔大小 */
  interleaveGapSize: number;
  /** 原始标识 */
  identifier: Buffer;
}

/** 解析目录记录（小端字段） */
export function parseIsoRecord(bytes: Buffer, offset: number, available: number): IsoRecord {
  if (available < 34) {
    throw new Error('directory record is too short');
  }
  const length = bytes[offset];
  if (length < 34 || length > available) {
    throw new Error('directory record has an invalid length');
  }
  const identifierLength = bytes[offset + 32];
  const padding = identifierLength % 2 === 0 ? 1 : 0;
  if (identifierLength === 0 || 33 + identifierLength + padding > length) {
    throw new Error('directory record has an invalid identifier');
  }
  const fileUnitSize = bytes[offset + 26];
  const interleaveGapSize = bytes[offset + 27];
  if ((fileUnitSize === 0) !== (interleaveGapSize === 0)) {
    throw new Error('directory record has an invalid interleave configuration');
  }
  return {
    extent: bytes.readUInt32LE(offset + 2),
    size: bytes.readUInt32LE(offset + 10),
    extendedAttributeBlocks: bytes[offset + 1],
    flags: bytes[offset + 25],
    fileUnitSize,
    interleaveGapSize,
    identifier: bytes.subarray(offset + 33, offset + 33 + identifierLength),
  };
}

/** 解析卷描述符中的根目录记录与块大小 */
export function parseIsoVolume(descriptor: Buffer): { root: IsoRecord; blockSize: number } {
  const blockSize = descriptor.readUInt16LE(128);
  if (blockSize !== ISO_SECTOR_SIZE) {
    throw new Error(`unsupported logical block size ${blockSize}`);
  }
  const root = parseIsoRecord(descriptor, 156, descriptor.length - 156);
  if ((root.flags & 0x02) === 0 || root.identifier.length !== 1 || root.identifier[0] !== 0) {
    throw new Error('invalid root directory record');
  }
  return { root, blockSize };
}

/** 解码 ISO 标识为成员名 */
export function decodeIsoIdentifier(identifier: Buffer, joliet: boolean): string {
  let name: string;
  if (joliet) {
    if (identifier.length % 2 !== 0) {
      throw new Error('Joliet identifier has an odd byte length');
    }
    const units: string[] = [];
    for (let offset = 0; offset < identifier.length; offset += 2) {
      units.push(String.fromCharCode(identifier.readUInt16BE(offset)));
    }
    name = units.join('');
  } else {
    name = identifier.toString('utf8');
  }
  return name.endsWith(';1') ? name.slice(0, -2) : name;
}
