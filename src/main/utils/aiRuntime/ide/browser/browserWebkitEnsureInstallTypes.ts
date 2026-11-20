// info WebKit 开窗安装类型：结果状态、显式安装选项与归一结果

import type { WebkitInstallerService } from './browserWebkitInstallerServiceCore';
import type { WebkitInstallMetadata } from './browserWebkitLifecycleCore';

/** 开窗安装结果状态 */
export type WebkitEnsureInstallStatus =
  | 'installed'
  | 'updated'
  | 'skipped'
  | 'blocked'
  | 'failed'
  | 'needs-install'
  | 'busy';

/** 开窗安装选项 */
export interface WebkitEnsureInstallOptions {
  /** 显式本地来源目录 */
  sourceDir?: string;
  /** 是否允许安装或更新（必须显式为 true） */
  allowInstall?: boolean;
  /** 期望来源版本 */
  expectedVersion?: string;
  /** 是否允许降级 */
  allowDowngrade?: boolean;
  /** 显式安装目录 */
  installDir?: string;
  /** 用户主目录 */
  homeDir?: string;
  /** 目标平台 */
  platform?: NodeJS.Platform;
  /** 版本探测超时毫秒 */
  versionTimeoutMs?: number;
  /** 注入安装服务，供并发与失败场景复用 */
  service?: WebkitInstallerService;
}

/** 开窗安装结果 */
export interface WebkitEnsureInstallResult {
  /** 归一后的结果状态 */
  status: WebkitEnsureInstallStatus;
  /** 是否已获得可用主机 */
  ok: boolean;
  /** 安装目录 */
  installDir: string;
  /** 安装后主机路径 */
  hostPath?: string;
  /** 安装后版本 */
  version?: string;
  /** 上一版本 */
  previousVersion?: string;
  /** 安装元数据与回滚指针 */
  metadata?: WebkitInstallMetadata;
  /** 诊断细节 */
  detail?: string;
}
