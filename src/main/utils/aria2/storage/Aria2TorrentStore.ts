import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getUserDataPath } from '../utils/index';

/** 种子缓存目录名 */
const TORRENT_DIR_NAME = 'torrents';
/** 种子文件扩展名 */
const TORRENT_EXTENSION = '.torrent';

/** 种子缓存构造参数 */
export interface Aria2TorrentStoreOptions {
  /** 可注入的 aria2 数据根目录 */
  rootDir?: string;
}

/**
 * 种子缓存
 * 按 info hash 保存和查找 torrent 字节，供重新添加与存储变更复用
 */
export default class Aria2TorrentStore {
  /** aria2 数据根目录 */
  private readonly rootDir: string;

  constructor(options: Aria2TorrentStoreOptions = {}) {
    this.rootDir = options.rootDir ?? resolve(getUserDataPath(), './aria2');
  }

  /**
   * 获取种子缓存目录
   * @returns 种子缓存目录路径
   */
  getTorrentDir(): string {
    return resolve(this.rootDir, TORRENT_DIR_NAME);
  }

  /**
   * 生成 info hash 的大小写候选
   * @param infoHash 种子 info hash
   * @returns 去重后的候选列表
   */
  private getHashCandidates(infoHash: string): string[] {
    // 去除空白后生成大小写兼容候选
    const value = infoHash.trim();
    if (!value) {
      return [];
    }
    return [...new Set([value, value.toLowerCase(), value.toUpperCase()])];
  }

  /**
   * 生成缓存文件路径
   * @param infoHash 种子 info hash
   * @returns 缓存文件路径
   */
  private getTorrentPath(infoHash: string): string {
    return resolve(this.getTorrentDir(), `${infoHash}${TORRENT_EXTENSION}`);
  }

  /**
   * 保存种子字节
   * @param infoHash 种子 info hash
   * @param data 种子字节
   * @returns 缓存文件路径
   */
  save(infoHash: string, data: Buffer): string {
    // 取首个候选作为缓存文件名
    const [name] = this.getHashCandidates(infoHash);
    if (!name) {
      throw new Error('种子 info hash 不能为空');
    }
    mkdirSync(this.getTorrentDir(), { recursive: true });
    const target = this.getTorrentPath(name);
    writeFileSync(target, data);
    return target;
  }

  /**
   * 保存 base64 种子
   * @param infoHash 种子 info hash
   * @param base64 base64 种子内容
   * @returns 缓存文件路径
   */
  saveBase64(infoHash: string, base64: string): string {
    // 去除 data URI 前缀后写入原始字节
    const payload = base64.replace(/^data:[^;]+;base64,/, '').trim();
    if (!payload) {
      throw new Error('种子内容不能为空');
    }
    return this.save(infoHash, Buffer.from(payload, 'base64'));
  }

  /**
   * 从指定目录读取种子
   * @param infoHash 种子 info hash
   * @param dir 种子所在目录
   * @returns 种子字节或空
   */
  readFromDirectory(infoHash: string, dir: string): Buffer | null {
    if (!dir) {
      return null;
    }
    // 依次尝试大小写变体
    for (const hash of this.getHashCandidates(infoHash)) {
      const target = resolve(dir, `${hash}${TORRENT_EXTENSION}`);
      if (existsSync(target)) {
        return readFileSync(target);
      }
    }
    return null;
  }

  /**
   * 读取缓存种子
   * @param infoHash 种子 info hash
   * @returns 种子字节或空
   */
  read(infoHash: string): Buffer | null {
    return this.readFromDirectory(infoHash, this.getTorrentDir());
  }

  /**
   * 判断种子缓存是否存在
   * @param infoHash 种子 info hash
   * @param extraDirs 额外查找目录
   * @returns 是否存在
   */
  has(infoHash: string, extraDirs: string[] = []): boolean {
    // 依次检查缓存目录与附加目录
    const dirs = [this.getTorrentDir(), ...extraDirs];
    for (const dir of dirs) {
      if (!dir) {
        continue;
      }
      for (const hash of this.getHashCandidates(infoHash)) {
        if (existsSync(resolve(dir, `${hash}${TORRENT_EXTENSION}`))) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * 查找种子字节
   * @param infoHash 种子 info hash
   * @param extraDirs 额外查找目录
   * @returns 种子字节或空
   */
  find(infoHash: string, extraDirs: string[] = []): Buffer | null {
    // 优先读取缓存目录
    const cached = this.read(infoHash);
    if (cached) {
      return cached;
    }
    // 再依次查找任务目录等附加目录
    for (const dir of extraDirs) {
      const data = this.readFromDirectory(infoHash, dir);
      if (data) {
        return data;
      }
    }
    return null;
  }
}

/** 默认种子缓存实例 */
let defaultStore: Aria2TorrentStore | null = null;

/**
 * 获取默认种子缓存
 * @returns 种子缓存实例
 */
export const getAria2TorrentStore = (): Aria2TorrentStore => {
  if (!defaultStore) {
    defaultStore = new Aria2TorrentStore();
  }
  return defaultStore;
};
