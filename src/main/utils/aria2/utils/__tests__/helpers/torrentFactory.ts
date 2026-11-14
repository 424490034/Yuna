import { createHash } from 'node:crypto';

/** bencode 可编码值 */
export type BencodeValue =
  | number
  | string
  | Buffer
  | BencodeValue[]
  | { [key: string]: BencodeValue };

/** 合成种子文件输入 */
export interface SyntheticTorrentFile {
  /** 完整路径组件 */
  path: string[];
  /** 文件内容 */
  data: Buffer;
  /** 文件属性 */
  attr?: string;
}

/** 合成种子参数 */
export interface SyntheticTorrentOptions {
  /** 任务名称 */
  name: string;
  /** 分片大小 */
  pieceLength: number;
  /** 是否多文件 */
  multiFile: boolean;
  /** 文件内容 */
  files: SyntheticTorrentFile[];
  /** 是否私有 */
  privateFlag?: boolean;
}

/** 合成种子结果 */
export interface SyntheticTorrentResult {
  /** 种子字节 */
  torrent: Buffer;
  /** info 原始字节 */
  infoBuffer: Buffer;
  /** info hash */
  infoHash: string;
  /** 分片哈希 */
  pieces: Buffer;
}

/** 编码 bencode 字典键 */
const encodeKey = (key: string): Buffer => encodeBencode(key);

/** 编码 bencode 值 */
export const encodeBencode = (value: BencodeValue): Buffer => {
  if (typeof value === 'number') {
    return Buffer.from(`i${value}e`);
  }
  if (typeof value === 'string' || Buffer.isBuffer(value)) {
    const data = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
    return Buffer.concat([Buffer.from(`${data.length}:`), data]);
  }
  if (Array.isArray(value)) {
    return Buffer.concat([
      Buffer.from('l'),
      ...value.map((item) => encodeBencode(item)),
      Buffer.from('e'),
    ]);
  }
  const entries = Object.keys(value).sort();
  return Buffer.concat([
    Buffer.from('d'),
    ...entries.flatMap((key) => [encodeKey(key), encodeBencode(value[key])]),
    Buffer.from('e'),
  ]);
};

/** 按分片大小计算哈希 */
export const buildPieces = (data: Buffer, pieceLength: number): Buffer => {
  const hashes: Buffer[] = [];
  for (let offset = 0; offset < data.length; offset += pieceLength) {
    const chunk = data.subarray(offset, Math.min(offset + pieceLength, data.length));
    hashes.push(createHash('sha1').update(chunk).digest());
  }
  return Buffer.concat(hashes);
};

/** 由 info 字典构建种子 */
export const buildTorrentFromInfo = (
  info: Record<string, BencodeValue>,
): SyntheticTorrentResult => {
  const infoBuffer = encodeBencode(info);
  const torrent = Buffer.concat([
    Buffer.from('d4:info'),
    infoBuffer,
    Buffer.from('e'),
  ]);
  return {
    torrent,
    infoBuffer,
    infoHash: createHash('sha1').update(infoBuffer).digest('hex'),
    pieces: Buffer.isBuffer(info.pieces) ? info.pieces : Buffer.alloc(0),
  };
};

/** 构建合成种子 */
export const buildSyntheticTorrent = (
  options: SyntheticTorrentOptions,
): SyntheticTorrentResult => {
  const pieces = buildPieces(
    Buffer.concat(options.files.map((file) => file.data)),
    options.pieceLength,
  );
  const info: Record<string, BencodeValue> = {
    name: options.name,
    'piece length': options.pieceLength,
    pieces,
  };
  if (options.privateFlag) {
    info.private = 1;
  }
  if (options.multiFile) {
    info.files = options.files.map((file) => {
      const entry: Record<string, BencodeValue> = {
        length: file.data.length,
        path: file.path,
      };
      if (file.attr) {
        entry.attr = file.attr;
      }
      return entry;
    });
  } else {
    info.length = options.files[0].data.length;
  }
  return buildTorrentFromInfo(info);
};
