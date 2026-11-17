/** 默认单次读写上限（8 MiB） */
export const DEFAULT_FS_STORAGE_FILE_BYTES = 8 * 1024 * 1024;

/** 默认每插件配额（32 MiB） */
export const DEFAULT_FS_STORAGE_QUOTA_BYTES = 32 * 1024 * 1024;

/** 默认单目录条目上限 */
export const DEFAULT_FS_STORAGE_ENTRIES = 1000;

/** 文件存储错误 */
export class FsStorageError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'FsStorageError';
    this.code = code;
  }
}

/** 文件信息 */
export interface FsStorageStat {
  size: number;
  isFile: boolean;
  isDirectory: boolean;
  mtimeMs: number;
}

/** 目录条目 */
export interface FsStorageEntry extends FsStorageStat {
  path: string;
  name: string;
}

/** 存储用量 */
export interface FsStorageUsage {
  bytes: number;
  files: number;
  quotaBytes: number;
}

/** 读取选项 */
export interface FsStorageReadOptions {
  encoding?: 'utf8' | 'base64';
}

/** 写入选项 */
export interface FsStorageWriteOptions extends FsStorageReadOptions {
  overwrite?: boolean;
}

/** 插件文件存储接口 */
export interface PluginFsStorage {
  exists(relPath: string): Promise<boolean>;
  stat(relPath: string): Promise<FsStorageStat>;
  read(relPath: string, options?: FsStorageReadOptions): Promise<string>;
  write(
    relPath: string,
    data: string | Uint8Array,
    options?: FsStorageWriteOptions,
  ): Promise<void>;
  delete(relPath: string): Promise<boolean>;
  rename(source: string, target: string): Promise<void>;
  mkdir(relPath: string): Promise<void>;
  list(relPath?: string): Promise<FsStorageEntry[]>;
  usage(): Promise<FsStorageUsage>;
}

/** 文件存储参数 */
export interface FsStorageOptions {
  root: string;
  quotaBytes?: number;
  maxFileBytes?: number;
  maxEntries?: number;
}
