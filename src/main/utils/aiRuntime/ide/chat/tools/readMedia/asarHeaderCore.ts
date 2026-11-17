/**
 * asarHeaderCore — ASAR Pickle 头部解析纯函数。
 *
 * 校验外层/内层 Pickle 长度与 JSON 结构，返回节点树与数据区偏移；
 * 不执行 IO，成员遍历由 asarArchiveReader 负责。
 */

/** ASAR 头部最大字节数 */
export const ASAR_MAX_HEADER_BYTES = 64 * 1024 * 1024;

/** ASAR 文件节点 */
export interface AsarFileNode {
  /** 解压后大小 */
  size: number;
  /** 相对数据区偏移 */
  offset?: string;
  /** 是否解包到 `.unpacked` 目录 */
  unpacked?: boolean;
}

/** ASAR 目录节点 */
export interface AsarDirectoryNode {
  /** 子节点表 */
  files: Record<string, AsarNode>;
}

/** ASAR 链接节点 */
export interface AsarLinkNode {
  /** 链接目标 */
  link: string;
}

/** ASAR 节点 */
export type AsarNode = AsarFileNode | AsarDirectoryNode | AsarLinkNode;

/** 头部解析结果 */
export interface AsarHeader {
  /** 根目录 */
  root: AsarDirectoryNode;
  /** 数据区起始偏移 */
  dataOffset: number;
}

/** 补齐到 4 字节边界 */
function align4(size: number): number {
  return size + ((4 - (size % 4)) % 4);
}

/** 解析外层 Pickle 前缀，返回头部长度与 JSON 长度 */
export function parseAsarPrefix(prefix: Buffer): { headerSize: number; jsonSize: number } {
  if (prefix.length < 16) {
    throw new Error('asar prefix is too short');
  }
  const outerPayload = prefix.readUInt32LE(0);
  const headerSize = prefix.readUInt32LE(4);
  const innerPayload = prefix.readUInt32LE(8);
  const jsonSize = prefix.readUInt32LE(12);
  if (
    outerPayload !== 4 ||
    headerSize < 8 ||
    headerSize !== innerPayload + 4 ||
    innerPayload !== 4 + align4(jsonSize) ||
    jsonSize <= 0 ||
    headerSize > ASAR_MAX_HEADER_BYTES
  ) {
    throw new Error('invalid asar header framing');
  }
  return { headerSize, jsonSize };
}

/** 解析头部 Pickle 为节点树 */
export function parseAsarHeader(header: Buffer, jsonSize: number): AsarDirectoryNode {
  if (header.length < 8) {
    throw new Error('header pickle is too small');
  }
  const payloadSize = header.readUInt32LE(0);
  const actualJsonSize = header.readUInt32LE(4);
  const jsonEnd = 8 + actualJsonSize;
  if (payloadSize !== header.length - 4 || actualJsonSize !== jsonSize || jsonEnd > header.length) {
    throw new Error('inconsistent pickle lengths');
  }
  const parsed: unknown = JSON.parse(header.subarray(8, jsonEnd).toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || !('files' in parsed)) {
    throw new Error('root must contain a files object');
  }
  const root = (parsed as { files: unknown }).files;
  if (!root || typeof root !== 'object') {
    throw new Error('root files must be an object');
  }
  return { files: root as Record<string, AsarNode> };
}
