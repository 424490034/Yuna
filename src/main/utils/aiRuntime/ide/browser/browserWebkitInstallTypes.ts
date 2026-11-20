// info WebKit 离线安装共享类型：目标、来源校验、安装选项与结果

import type { WebkitInstallMetadata } from './browserWebkitLifecycleCore';

/** 安装目标解析结果 */
export interface WebkitInstallTarget {
  /** 安装目录 */
  installDir: string;
  /** 安装目录内的主机路径 */
  hostPath: string;
  /** 平台主机文件名 */
  hostName: string;
  /** 目标平台 */
  platform: NodeJS.Platform;
}

/** 来源校验失败原因 */
export type WebkitSourceFailure =
  | 'invalid-source-path'
  | 'unsafe-source-path'
  | 'source-missing'
  | 'source-not-executable'
  | 'source-version-unavailable'
  | 'version-mismatch';

/** 来源校验结果 */
export interface WebkitSourceValidation {
  /** 是否通过校验 */
  ok: boolean;
  /** 解析后的来源目录 */
  sourceDir: string;
  /** 来源主机路径 */
  sourceHostPath: string;
  /** 校验后的版本 */
  version?: string;
  /** 失败原因 */
  failure?: WebkitSourceFailure;
  /** 诊断细节 */
  detail?: string;
}

/** 安装选项 */
export interface WebkitInstallOptions {
  /** 来源目录 */
  sourceDir: string;
  /** 目标安装目录，缺省使用 ABKit 默认目录 */
  installDir?: string;
  /** 用户主目录，用于解析默认安装目录 */
  homeDir?: string;
  /** 目标平台 */
  platform?: NodeJS.Platform;
  /** 期望来源版本 */
  expectedVersion?: string;
  /** 同版本是否强制重装 */
  force?: boolean;
  /** 版本探测超时毫秒 */
  versionTimeoutMs?: number;
}

/** 安装原因 */
export type WebkitInstallReason =
  | 'installed'
  | 'same-version'
  | WebkitSourceFailure
  | 'staging-failed'
  | 'publish-failed'
  | 'verify-failed';

/** 安装结果 */
export interface WebkitInstallResult {
  /** installed 安装完成；skipped 同版本跳过；failed 失败 */
  status: 'installed' | 'skipped' | 'failed';
  /** 显式原因 */
  reason: WebkitInstallReason;
  /** 安装目录 */
  installDir: string;
  /** 安装元数据与回滚指针 */
  metadata: WebkitInstallMetadata;
  /** 安装版本 */
  version?: string;
  /** 上一版本 */
  previousVersion?: string;
  /** 安装后主机路径 */
  hostPath?: string;
  /** 诊断细节 */
  detail?: string;
}
