import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { TorrentCache } from '../torrentAdd';

/** 默认单种子持久化上限 32 MiB */
export const DEFAULT_TORRENT_STORE_MAX_BYTES = 32 * 1024 * 1024;

/** 默认内存缓存条目数 */
const DEFAULT_MEMORY_ENTRIES = 200;

/** 种子 info hash 格式，兼容 v1 SHA1 与 v2 SHA256 */
const INFO_HASH_PATTERN = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;

/** 持久化种子存储选项 */
export interface PersistentTorrentStoreOptions {
  /** 服务数据目录 */
  dataDir: string;
  /** 单个种子字节上限 */
  maxBytes?: number;
  /** 内存缓存条目上限 */
  memoryEntries?: number;
}

/** 持久化种子存储 */
export interface PersistentTorrentStore extends TorrentCache {
  /** 种子目录 */
  getTorrentDir(): string;
  /** 计算种子文件路径 */
  getTorrentPath(infoHash: string): string;
  /** 读取种子原始字节 */
  findBytes(infoHash: string): Buffer | null;
  /** 判断种子文件是否存在 */
  has(infoHash: string): boolean;
}

/**
 * 规范化 info hash
 * @param raw 原始 info hash
 * @returns 小写 info hash
 */
const normalizeInfoHash = (raw: string): string => {
  const value = raw.trim().toLowerCase();
  if (!INFO_HASH_PATTERN.test(value)) {
    throw new Error('种子 info hash 非法');
  }
  return value;
};

/**
 * 去除 data URI 前缀
 * @param base64 原始 base64
 * @returns 纯 base64 文本
 */
const stripDataUri = (base64: string): string =>
  base64.replace(/^data:[^;]+;base64,/, '').trim();

/**
 * 严格校验 base64 文本
 * @param payload base64 文本
 * @returns 是否合法
 */
const isBase64Payload = (payload: string): boolean =>
  payload.length > 0 &&
  payload.length % 4 === 0 &&
  /^[A-Za-z0-9+/]+={0,2}$/.test(payload);

/**
 * 创建持久化种子存储
 * 内存缓存作为快速路径，磁盘文件保证重启后可读
 * @param options 存储选项
 * @returns 种子存储
 */
export const createPersistentTorrentStore = (
  options: PersistentTorrentStoreOptions,
): PersistentTorrentStore => {
  const maxBytes = Math.max(1, options.maxBytes ?? DEFAULT_TORRENT_STORE_MAX_BYTES);
  const memoryLimit = Math.max(1, options.memoryEntries ?? DEFAULT_MEMORY_ENTRIES);
  const torrentDir = path.join(options.dataDir, 'aria2', 'torrents');
  const memory = new Map<string, string>();

  /** 写入内存缓存并淘汰最旧条目 */
  const remember = (infoHash: string, base64: string): void => {
    if (memory.has(infoHash)) {
      memory.delete(infoHash);
    }
    memory.set(infoHash, base64);
    while (memory.size > memoryLimit) {
      const oldest = memory.keys().next().value;
      if (!oldest) {
        break;
      }
      memory.delete(oldest);
    }
  };

  /** 计算种子文件路径 */
  const getTorrentPath = (raw: string): string =>
    path.join(torrentDir, `${normalizeInfoHash(raw)}.torrent`);

  /** 读取种子原始字节 */
  const findBytes = (raw: string): Buffer | null => {
    let key: string;
    try {
      key = normalizeInfoHash(raw);
    } catch {
      return null;
    }
    const cached = memory.get(key);
    if (cached) {
      return Buffer.from(cached, 'base64');
    }
    const target = path.join(torrentDir, `${key}.torrent`);
    try {
      const info = statSync(target);
      if (!info.isFile() || info.size <= 0 || info.size > maxBytes) {
        return null;
      }
      const bytes = readFileSync(target);
      remember(key, bytes.toString('base64'));
      return bytes;
    } catch {
      return null;
    }
  };

  return {
    getTorrentDir(): string {
      return torrentDir;
    },
    getTorrentPath,
    save(raw: string, base64: string): void {
      const key = normalizeInfoHash(raw);
      const payload = stripDataUri(base64);
      if (!isBase64Payload(payload)) {
        throw new Error('种子内容不是合法 base64');
      }
      const bytes = Buffer.from(payload, 'base64');
      if (bytes.length === 0) {
        throw new Error('种子内容不能为空');
      }
      if (bytes.length > maxBytes) {
        throw new Error(`种子文件超过上限 ${maxBytes} 字节`);
      }
      mkdirSync(torrentDir, { recursive: true });
      const target = path.join(torrentDir, `${key}.torrent`);
      const temporary = path.join(
        torrentDir,
        `.${key}.${process.pid}.${Date.now()}.tmp`,
      );
      try {
        writeFileSync(temporary, bytes, { mode: 0o600 });
        renameSync(temporary, target);
      } catch (error) {
        rmSync(temporary, { force: true });
        throw error;
      }
      remember(key, bytes.toString('base64'));
    },
    find(raw: string): string | null {
      const bytes = findBytes(raw);
      return bytes ? bytes.toString('base64') : null;
    },
    findBytes,
    has(raw: string): boolean {
      return findBytes(raw) !== null;
    },
  };
};
