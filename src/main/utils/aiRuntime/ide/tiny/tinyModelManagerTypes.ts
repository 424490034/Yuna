/**
 * Tiny 模型管理器共享类型：清单条目、磁盘占用、验证、删除、清理与下载计划。
 */

import type {
  TinyModelCacheStatus,
  TinyModelDeleteResult,
  TinyModelManifest,
  TinyModelVersionOptions,
} from './tinyModelCacheTypes';

/** 管理器版本条目 */
export interface TinyModelManagerEntry {
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 版本目录绝对路径 */
  versionDir: string;
  /** 缓存状态 */
  status: TinyModelCacheStatus;
  /** 是否可直接加载 */
  ready: boolean;
  /** 是否需要下载或重建 */
  needsDownload: boolean;
  /** 已校验清单 */
  manifest: TinyModelManifest | null;
  /** 清单声明总字节数 */
  totalBytes: number;
  /** 版本目录实际磁盘字节数 */
  diskBytes: number;
  /** 原因说明 */
  reason: string | null;
}

/** 管理器列表选项 */
export interface TinyModelManagerListOptions {
  /** 缓存根 */
  cacheRoot: string;
  /** 模型大小上限（字节） */
  maxBytes?: number;
}

/** 管理器列表结果 */
export interface TinyModelManagerListResult {
  /** 缓存根 */
  cacheRoot: string;
  /** 版本条目 */
  entries: TinyModelManagerEntry[];
  /** 实际占用总字节数 */
  totalDiskBytes: number;
  /** 就绪版本数 */
  readyCount: number;
  /** 损坏版本数 */
  corruptCount: number;
}

/** 磁盘占用条目 */
export interface TinyModelManagerDiskEntry {
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 版本目录绝对路径 */
  versionDir: string;
  /** 版本目录实际字节数 */
  bytes: number;
}

/** 磁盘占用结果 */
export interface TinyModelManagerDiskUsage {
  /** 缓存根 */
  cacheRoot: string;
  /** 全部版本占用总字节数 */
  totalBytes: number;
  /** 逐版本占用 */
  entries: TinyModelManagerDiskEntry[];
}

/** 版本验证结果 */
export interface TinyModelManagerVerifyResult {
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 版本目录绝对路径 */
  versionDir: string;
  /** 缓存状态 */
  status: TinyModelCacheStatus;
  /** 是否就绪 */
  ready: boolean;
  /** 是否需要下载或重建 */
  needsDownload: boolean;
  /** 已校验清单 */
  manifest: TinyModelManifest | null;
  /** 清单声明总字节数 */
  totalBytes: number;
  /** 版本目录实际字节数 */
  diskBytes: number;
  /** 校验问题列表 */
  issues: string[];
  /** 原因说明 */
  reason: string | null;
}

/** 管理器删除结果 */
export interface TinyModelManagerDeleteResult extends TinyModelDeleteResult {
  /** 回收字节数 */
  reclaimedBytes: number;
}

/** 临时目录清理选项 */
export interface TinyModelManagerCleanupOptions {
  /** 缓存根 */
  cacheRoot: string;
  /** 仅清理早于该毫秒数的临时目录，默认 0 表示全部 */
  olderThanMs?: number;
  /** 可选限定模型键，缺省清理全部模型 */
  modelKey?: string;
}

/** 临时目录清理失败项 */
export interface TinyModelManagerCleanupFailure {
  /** 失败目录绝对路径 */
  path: string;
  /** 失败原因 */
  reason: string;
}

/** 临时目录清理结果 */
export interface TinyModelManagerCleanupResult {
  /** 缓存根 */
  cacheRoot: string;
  /** 已移除目录绝对路径 */
  removed: string[];
  /** 失败目录 */
  failures: TinyModelManagerCleanupFailure[];
  /** 回收字节数 */
  reclaimedBytes: number;
}

/** 计划动作 */
export type TinyModelManagerPlanAction = 'none' | 'install' | 'upgrade' | 'reinstall' | 'blocked';

/** 下载计划选项 */
export interface TinyModelManagerPlanOptions {
  /** 缓存根 */
  cacheRoot: string;
  /** 模型键 */
  modelKey: string;
  /** 目标版本 */
  targetVersion: string;
  /** 模型大小上限（字节） */
  maxBytes?: number;
}

/** 升级/下载计划 */
export interface TinyModelManagerPlan {
  /** 缓存根 */
  cacheRoot: string;
  /** 模型键 */
  modelKey: string;
  /** 目标版本 */
  targetVersion: string;
  /** 计划动作 */
  action: TinyModelManagerPlanAction;
  /** 是否需要下载 */
  needsDownload: boolean;
  /** 是否需要联网 */
  networkRequired: boolean;
  /** 是否允许联网（管理器默认关闭） */
  networkEnabled: boolean;
  /** 目标版本是否就绪 */
  ready: boolean;
  /** 目标版本状态 */
  targetStatus: TinyModelCacheStatus;
  /** 可作为升级来源的版本 */
  upgradeFrom: string | null;
  /** 已就绪版本列表 */
  installedVersions: string[];
  /** 目标版本条目 */
  target: TinyModelManagerEntry | null;
  /** 计划说明 */
  reason: string | null;
}

/** 管理器版本目录引用 */
export interface TinyModelManagerVersionRef {
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 版本目录绝对路径 */
  versionDir: string;
}

/** 管理器删除选项 */
export type TinyModelManagerDeleteOptions = TinyModelVersionOptions;

/** 管理器磁盘占用选项 */
export interface TinyModelManagerDiskOptions {
  /** 缓存根 */
  cacheRoot: string;
}
