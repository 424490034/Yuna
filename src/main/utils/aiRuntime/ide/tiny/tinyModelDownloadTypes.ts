/**
 * Tiny 模型下载共享类型：选项、进度、结果与错误定义。
 */

import type { TinyModelManifest } from './tinyModelCacheTypes';

/** 下载错误码 */
export type TinyModelDownloadErrorCode =
  | 'invalid-path'
  | 'invalid-manifest'
  | 'oversize'
  | 'cancelled'
  | 'download-failed'
  | 'publish-failed';

/** 下载错误 */
export class TinyModelDownloadError extends Error {
  /** 错误码 */
  readonly code: TinyModelDownloadErrorCode;

  constructor(code: TinyModelDownloadErrorCode, message: string) {
    super(message);
    this.name = 'TinyModelDownloadError';
    this.code = code;
  }
}

/** 下载进度 */
export interface TinyModelDownloadProgress {
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 已接收字节数 */
  receivedBytes: number;
  /** 总字节数 */
  totalBytes: number;
  /** 已完成的文件数 */
  completedFiles: number;
  /** 文件总数 */
  totalFiles: number;
  /** 当前文件名 */
  file: string | null;
}

/** 下载选项 */
export interface TinyModelDownloadOptions {
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 下载基地址 */
  baseUrl: string;
  /** 原始清单（运行时校验） */
  manifest: unknown;
  /** 缓存根 */
  cacheRoot: string;
  /** 模型总大小上限（字节） */
  maxBytes?: number;
  /** 并发下载数 */
  concurrency?: number;
  /** 是否覆盖已就绪版本 */
  force?: boolean;
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 进度回调 */
  onProgress?: (progress: TinyModelDownloadProgress) => void;
}

/** 下载结果 */
export interface TinyModelDownloadResult {
  /** 安装状态（installed 实际安装，skipped 已就绪跳过） */
  status: 'installed' | 'skipped';
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 版本目录绝对路径 */
  versionDir: string;
  /** 实际生效的清单 */
  manifest: TinyModelManifest;
  /** 总字节数 */
  totalBytes: number;
}
