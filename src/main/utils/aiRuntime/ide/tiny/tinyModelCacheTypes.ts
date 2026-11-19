/**
 * Tiny 本地模型缓存共享类型：路径、清单、检查状态与删除结果。
 */

/** 缓存根环境变量 */
export const TINY_MODEL_CACHE_ENV = 'YUNA_TINY_MODEL_CACHE';

/** 模型清单文件名 */
export const TINY_MODEL_MANIFEST_FILE = 'manifest.json';

/** 清单模式版本 */
export const TINY_MODEL_MANIFEST_VERSION = 1;

/** 默认模型大小上限（字节） */
export const DEFAULT_TINY_MODEL_MAX_BYTES = 1024 * 1024 * 1024;

/** 模型大小硬上限（字节） */
export const HARD_TINY_MODEL_MAX_BYTES = 8 * 1024 * 1024 * 1024;

/** 清单文件读取硬上限（字节） */
export const MAX_MANIFEST_BYTES = 512 * 1024;

/** 清单文件条目数量上限 */
export const MAX_MANIFEST_FILES = 256;

/** 路径段最大长度 */
export const MAX_SEGMENT_LENGTH = 128;

/** 缓存错误码 */
export type TinyModelCacheErrorCode = 'invalid-path';

/** 缓存错误 */
export class TinyModelCacheError extends Error {
  /** 错误码 */
  readonly code: TinyModelCacheErrorCode;

  constructor(code: TinyModelCacheErrorCode, message: string) {
    super(message);
    this.name = 'TinyModelCacheError';
    this.code = code;
  }
}

/** 清单文件条目 */
export interface TinyModelFileEntry {
  /** 相对文件名 */
  name: string;
  /** 字节数 */
  bytes: number;
  /** 可选 SHA-256 摘要 */
  sha256?: string;
}

/** 模型清单 */
export interface TinyModelManifest {
  /** 清单模式版本 */
  schemaVersion: number;
  /** 模型键 */
  key: string;
  /** 模型版本 */
  version: string;
  /** 文件条目 */
  files: TinyModelFileEntry[];
  /** 总字节数 */
  totalBytes: number;
}

/** 缓存检查状态 */
export type TinyModelCacheStatus = 'ready' | 'missing' | 'corrupt' | 'oversize' | 'unavailable';

/** 缓存检查结果 */
export interface TinyModelCacheInspection {
  /** 状态 */
  status: TinyModelCacheStatus;
  /** 是否可直接加载 */
  ready: boolean;
  /** 是否需要下载或重建 */
  needsDownload: boolean;
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 版本目录绝对路径（路径非法时为空串） */
  versionDir: string;
  /** 已校验清单 */
  manifest: TinyModelManifest | null;
  /** 实际总字节数 */
  totalBytes: number;
  /** 原因说明 */
  reason: string | null;
}

/** 删除原因 */
export type TinyModelDeleteReason = 'missing' | 'invalid-path' | 'delete-failed' | null;

/** 删除结果 */
export interface TinyModelDeleteResult {
  /** 是否成功 */
  ok: boolean;
  /** 是否实际删除 */
  deleted: boolean;
  /** 版本目录绝对路径 */
  versionDir: string;
  /** 原因 */
  reason: TinyModelDeleteReason;
}

/** 缓存根解析选项 */
export interface TinyModelCacheRootOptions {
  /** 显式缓存根 */
  cacheRoot?: string;
  /** 环境变量来源 */
  env?: NodeJS.ProcessEnv;
  /** 用户主目录 */
  homeDir?: string;
}

/** 版本目录选项 */
export interface TinyModelVersionOptions {
  /** 缓存根 */
  cacheRoot: string;
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
}

/** 缓存检查选项 */
export interface TinyModelInspectOptions extends TinyModelVersionOptions {
  /** 模型大小上限（字节） */
  maxBytes?: number;
}

/** 清单校验选项 */
export interface TinyModelManifestExpectation {
  /** 期望模型键 */
  modelKey: string;
  /** 期望版本 */
  version: string;
  /** 模型大小上限（字节） */
  maxBytes: number;
}

/** 清单校验结果 */
export interface TinyModelManifestValidation {
  /** 校验状态 */
  status: 'ok' | 'corrupt' | 'oversize';
  /** 校验后的清单 */
  manifest: TinyModelManifest | null;
  /** 原因说明 */
  reason: string | null;
}
