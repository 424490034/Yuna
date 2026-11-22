/**
 * Tiny 模型目录共享类型：目录条目、来源、校验问题、查询选择、计划与服务契约。
 */

import type { TinyModelManifest } from './tinyModelCacheTypes';
import type { TinyModelDownloadProgress, TinyModelDownloadResult } from './tinyModelDownloadTypes';
import type { TinyModelManagerPlan } from './tinyModelManagerTypes';

/** 目录模式版本 */
export const TINY_MODEL_CATALOG_SCHEMA_VERSION = 1;

/** 目录条目数量上限 */
export const MAX_TINY_MODEL_CATALOG_ENTRIES = 512;

/** 目录文本字段最大长度 */
export const MAX_TINY_MODEL_CATALOG_TEXT = 256;

/** 目录校验问题码 */
export type TinyModelCatalogIssueCode =
  | 'invalid-root'
  | 'unsupported-schema'
  | 'empty-catalog'
  | 'invalid-entry'
  | 'duplicate-entry';

/** 目录校验问题 */
export interface TinyModelCatalogIssue {
  /** 字段路径 */
  path: string;
  /** 问题码 */
  code: TinyModelCatalogIssueCode;
  /** 问题说明 */
  message: string;
}

/** 目录文件条目 */
export interface TinyModelCatalogFile {
  /** 相对文件名 */
  name: string;
  /** 字节数 */
  bytes: number;
  /** SHA-256 摘要 */
  sha256: string;
}

/** 目录版本条目 */
export interface TinyModelCatalogEntry {
  /** 模型键 */
  key: string;
  /** 模型版本 */
  version: string;
  /** 展示名称 */
  displayName: string;
  /** 文件总字节数 */
  totalBytes: number;
  /** 文件条目 */
  files: TinyModelCatalogFile[];
  /** 许可证标识 */
  license: string;
  /** 来源标识（由调用方提供） */
  sourceId: string;
  /** 最低兼容运行时版本 */
  minRuntimeVersion?: string;
  /** 最高兼容运行时版本 */
  maxRuntimeVersion?: string;
  /** 是否已弃用 */
  deprecated?: boolean;
}

/** 模型目录根 */
export interface TinyModelCatalog {
  /** 目录模式版本 */
  schemaVersion: number;
  /** 版本条目 */
  entries: TinyModelCatalogEntry[];
}

/** 目录校验结果 */
export interface TinyModelCatalogValidation {
  /** 是否通过 */
  ok: boolean;
  /** 校验后的目录（失败为空） */
  catalog: TinyModelCatalog | null;
  /** 问题列表 */
  issues: TinyModelCatalogIssue[];
}

/** 目录来源 */
export interface TinyModelCatalogSource {
  /** 来源标识 */
  id: string;
  /** 下载基地址（由调用方提供） */
  baseUrl: string;
}

/** 版本查询选项 */
export interface TinyModelCatalogQueryOptions {
  /** 模型键 */
  modelKey: string;
  /** 指定版本（缺省自动选择） */
  version?: string;
  /** 运行时版本（用于兼容过滤） */
  runtimeVersion?: string;
  /** 是否允许选择弃用版本 */
  allowDeprecated?: boolean;
}

/** 版本选择结果 */
export interface TinyModelCatalogSelection {
  /** 选中条目 */
  entry: TinyModelCatalogEntry | null;
  /** 兼容版本列表（按版本倒序） */
  compatibleVersions: string[];
  /** 未选中原因 */
  reason: string | null;
}

/** 目录计划选项 */
export interface TinyModelCatalogPlanOptions extends TinyModelCatalogQueryOptions {
  /** 目录根 */
  catalog: TinyModelCatalog;
  /** 缓存根 */
  cacheRoot: string;
  /** 模型大小上限（字节） */
  maxBytes?: number;
}

/** 目录计划（在管理器计划上附加目录信息） */
export interface TinyModelCatalogPlan extends TinyModelManagerPlan {
  /** 目标目录条目 */
  entry: TinyModelCatalogEntry | null;
  /** 来源标识 */
  sourceId: string | null;
  /** 展示名称 */
  displayName: string | null;
  /** 目录选择说明 */
  catalogReason: string | null;
}

/** 目录解析结果 */
export interface TinyModelCatalogResolution {
  /** 命中的目录条目 */
  entry: TinyModelCatalogEntry;
  /** 下载清单 */
  manifest: TinyModelManifest;
  /** 解析到的来源（未提供时为空） */
  source: TinyModelCatalogSource | null;
  /** 是否允许联网 */
  networkAllowed: boolean;
}

/** 目录服务选项 */
export interface TinyModelCatalogServiceOptions {
  /** 缓存根 */
  cacheRoot: string;
  /** 原始目录（运行时校验） */
  catalog: unknown;
  /** 调用方提供的来源列表 */
  sources?: TinyModelCatalogSource[];
  /** 模型大小上限（字节） */
  maxBytes?: number;
  /** 并发下载数 */
  concurrency?: number;
}

/** 目录服务计划选项 */
export interface TinyModelCatalogServicePlanOptions extends TinyModelCatalogQueryOptions {
  /** 模型大小上限（字节） */
  maxBytes?: number;
}

/** 目录服务下载选项 */
export interface TinyModelCatalogDownloadOptions extends TinyModelCatalogQueryOptions {
  /** 是否覆盖已就绪版本 */
  force?: boolean;
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 进度回调 */
  onProgress?: (progress: TinyModelDownloadProgress) => void;
}

/** 目录服务契约 */
export interface TinyModelCatalogService {
  /** 列出目录条目 */
  list(): TinyModelCatalogEntry[];
  /** 获取单个条目 */
  get(options: TinyModelCatalogQueryOptions): TinyModelCatalogEntry | null;
  /** 生成安装或升级计划 */
  plan(options: TinyModelCatalogServicePlanOptions): TinyModelCatalogPlan;
  /** 解析条目、清单与来源 */
  resolve(options: TinyModelCatalogQueryOptions): TinyModelCatalogResolution | null;
  /** 下载并安装条目 */
  download(options: TinyModelCatalogDownloadOptions): Promise<TinyModelDownloadResult>;
}

/** 目录错误码 */
export type TinyModelCatalogErrorCode =
  | 'invalid-catalog'
  | 'invalid-source'
  | 'unknown-model'
  | 'unknown-version'
  | 'no-source';

/** 目录错误 */
export class TinyModelCatalogError extends Error {
  /** 错误码 */
  readonly code: TinyModelCatalogErrorCode;

  constructor(code: TinyModelCatalogErrorCode, message: string) {
    super(message);
    this.name = 'TinyModelCatalogError';
    this.code = code;
  }
}
