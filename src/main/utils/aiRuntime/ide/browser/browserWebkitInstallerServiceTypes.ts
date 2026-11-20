// info WebKit 安装服务类型：状态快照、进度、结果与显式失败

import type { WebkitHostFailure } from './browserWebkitCore';
import type { WebkitInstallReason } from './browserWebkitInstallTypes';
import type {
  WebkitInstallMetadata,
  WebkitLifecycleState,
  WebkitRollbackPointer,
} from './browserWebkitLifecycleCore';
import type { WebkitUpdateReason } from './browserWebkitUpdateCore';

/** 服务操作类型 */
export type WebkitInstallerOperation = 'install' | 'update' | 'rollback';

/** 服务进度阶段 */
export type WebkitInstallerPhase =
  | 'idle'
  | 'validating'
  | 'completed'
  | 'failed';

/** 服务进度快照 */
export interface WebkitInstallerProgress {
  /** 当前或最近一次操作 */
  operation: WebkitInstallerOperation | null;
  /** 当前阶段 */
  phase: WebkitInstallerPhase;
  /** 诊断细节 */
  detail?: string;
}

/** 服务失败原因 */
export type WebkitInstallerFailureReason =
  | 'operation-in-progress'
  | 'install-failed'
  | 'update-failed'
  | 'rollback-unavailable'
  | 'rollback-failed';

/** 服务结果原因，透传底层安装与更新原因 */
export type WebkitInstallerReason = WebkitInstallReason | WebkitUpdateReason;

/** 服务完成结果 */
export interface WebkitInstallerCompleted {
  /** installed/updated/rolled-back 完成；skipped 同版本跳过 */
  status: 'installed' | 'updated' | 'rolled-back' | 'skipped';
  /** 显式原因 */
  reason: WebkitInstallerReason;
  /** 安装目录 */
  installDir: string;
  /** 安装元数据与回滚指针 */
  metadata: WebkitInstallMetadata;
  /** 结果版本 */
  version?: string;
  /** 上一版本 */
  previousVersion?: string;
  /** 主机路径 */
  hostPath?: string;
  /** 诊断细节 */
  detail?: string;
}

/** 需要先安装结果 */
export interface WebkitInstallerNeedsInstall {
  /** needs-install 需先安装 */
  status: 'needs-install';
  /** 主机缺失或不可用 */
  reason: 'host-missing' | 'host-unavailable';
  /** 安装目录 */
  installDir: string;
  /** 安装元数据与回滚指针 */
  metadata: WebkitInstallMetadata;
  /** 诊断细节 */
  detail?: string;
}

/** 服务失败结果 */
export interface WebkitInstallerFailure {
  /** failed 失败 */
  status: 'failed';
  /** 服务级失败原因 */
  reason: WebkitInstallerFailureReason;
  /** 底层安装或更新原因 */
  cause?: WebkitInstallerReason;
  /** 安装目录 */
  installDir: string;
  /** 安装元数据与回滚指针 */
  metadata: WebkitInstallMetadata;
  /** 失败涉及版本 */
  version?: string;
  /** 失败前版本 */
  previousVersion?: string;
  /** 诊断细节 */
  detail?: string;
}

/** 服务结果 */
export type WebkitInstallerResult =
  | WebkitInstallerCompleted
  | WebkitInstallerNeedsInstall
  | WebkitInstallerFailure;

/** 服务状态快照 */
export interface WebkitInstallerStatus {
  /** 生命周期状态 */
  state: WebkitLifecycleState;
  /** 主机是否可用 */
  available: boolean;
  /** 是否需要安装 */
  needsInstall: boolean;
  /** 是否需要更新 */
  updateNeeded: boolean;
  /** 安装目录 */
  installDir: string;
  /** 当前真实版本 */
  version?: string;
  /** 主机路径 */
  hostPath?: string;
  /** 钉住版本 */
  expectedVersion?: string;
  /** 回滚指针 */
  rollback?: WebkitRollbackPointer;
  /** 生命周期失败原因 */
  failure?: WebkitHostFailure;
  /** 诊断细节 */
  detail?: string;
  /** 是否有操作进行中 */
  busy: boolean;
  /** 进行中的操作 */
  operation: WebkitInstallerOperation | null;
  /** 进度快照 */
  progress: WebkitInstallerProgress;
  /** 安装元数据与回滚指针 */
  metadata: WebkitInstallMetadata;
}

/** 安装请求 */
export interface WebkitInstallerInstallRequest {
  /** 来源目录 */
  sourceDir: string;
  /** 期望来源版本 */
  expectedVersion?: string;
  /** 同版本是否强制重装 */
  force?: boolean;
}

/** 更新请求 */
export interface WebkitInstallerUpdateRequest extends WebkitInstallerInstallRequest {
  /** 是否允许降级到较低版本 */
  allowDowngrade?: boolean;
}

/** 回滚请求 */
export interface WebkitInstallerRollbackRequest {
  /** 上一版本来源目录 */
  sourceDir: string;
}

/** 进度监听器 */
export type WebkitInstallerProgressListener = (progress: WebkitInstallerProgress) => void;

/** 服务选项 */
export interface WebkitInstallerServiceOptions {
  /** 显式安装目录，缺省使用 ABKit 默认目录 */
  installDir?: string;
  /** 用户主目录，用于解析默认安装目录 */
  homeDir?: string;
  /** 目标平台 */
  platform?: NodeJS.Platform;
  /** 版本探测超时毫秒 */
  versionTimeoutMs?: number;
}

/** 安装服务接口 */
export interface WebkitInstallerService {
  /** 读取生命周期与操作状态 */
  status(): Promise<WebkitInstallerStatus>;
  /** 读取最近进度快照 */
  progress(): WebkitInstallerProgress;
  /** 从来源目录安装 */
  install(request: WebkitInstallerInstallRequest): Promise<WebkitInstallerResult>;
  /** 从来源目录更新 */
  update(request: WebkitInstallerUpdateRequest): Promise<WebkitInstallerResult>;
  /** 按回滚指针从上一版本来源回滚 */
  rollback(request: WebkitInstallerRollbackRequest): Promise<WebkitInstallerResult>;
  /** 订阅进度变化，返回取消订阅函数 */
  onProgress(listener: WebkitInstallerProgressListener): () => void;
}
