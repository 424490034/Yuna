/**
 * OVNFS 多任务工作区注册表类型
 *
 * 职责：描述注册表任务元数据、获取/注册/释放入参、状态与清理结果，
 * 供注册表核心与内存存储共享。
 */
import type { OvnfsIsolationBackend } from './ovnfsPolicyCore';
import type {
  OvnfsTaskWorkspaceCleanupResult,
  OvnfsTaskWorkspaceHandle,
  OvnfsTaskWorkspacePrepareInput,
  OvnfsTaskWorkspacePrepareResult,
  OvnfsTaskWorkspaceStatus,
} from './ovnfsTaskWorkspaceTypes';

/** 任务所有者元数据 */
export interface OvnfsTaskOwner {
  /** 所有者标识 */
  id: string;
  /** 所有者显示名 */
  label?: string;
  /** 附加元数据，仅允许标量值 */
  metadata?: Record<string, string | number | boolean>;
}

/** 任务生命周期状态 */
export type OvnfsTaskRegistryStatus = 'active' | 'released';

/** 注册表任务摘要，不暴露内部句柄 */
export interface OvnfsTaskRegistryTask {
  /** 任务标识 */
  taskId: string;
  /** 所有者元数据 */
  owner: OvnfsTaskOwner;
  /** 当前后端 */
  backend: OvnfsIsolationBackend;
  /** 工作区根 */
  workspaceRoot: string;
  /** 生命周期状态 */
  status: OvnfsTaskRegistryStatus;
  /** 注册时间戳 */
  createdAt: number;
  /** 最近更新时间戳 */
  updatedAt: number;
  /** 释放时间戳 */
  releasedAt?: number;
  /** 清理说明 */
  cleanupReason?: string;
}

/** 注册表内部任务条目，携带真实工作区句柄 */
export interface OvnfsTaskRegistryEntry extends OvnfsTaskRegistryTask {
  /** 任务工作区句柄 */
  handle: OvnfsTaskWorkspaceHandle;
}

/** 注册表创建选项 */
export interface OvnfsTaskRegistryOptions {
  /** 最大并发任务数，缺省 16 */
  maxTasks?: number;
  /** 已完成历史上限，缺省 20，0 表示不保留 */
  maxHistory?: number;
  /** 时间源，缺省 Date.now */
  now?: () => number;
}

/** 注册表准备入参，任务标识由注册表统一注入 */
export type OvnfsTaskRegistryPrepareInput = Omit<OvnfsTaskWorkspacePrepareInput, 'taskId'>;

/** 获取任务工作区入参 */
export interface OvnfsTaskRegistryAcquireInput {
  /** 任务标识 */
  taskId: string;
  /** 所有者元数据 */
  owner: OvnfsTaskOwner;
  /** 准备入参，任务标识由注册表注入 */
  prepare: OvnfsTaskRegistryPrepareInput;
}

/** 直接注册已准备句柄入参 */
export interface OvnfsTaskRegistryRegisterInput {
  /** 任务标识 */
  taskId: string;
  /** 所有者元数据 */
  owner: OvnfsTaskOwner;
  /** 已准备的工作区句柄 */
  handle: OvnfsTaskWorkspaceHandle;
}

/** 注册表失败码 */
export type OvnfsTaskRegistryErrorCode =
  | 'invalid_task'
  | 'duplicate_task'
  | 'max_tasks'
  | 'prepare_failed';

/** 获取或注册成功结果 */
export interface OvnfsTaskRegistryAcquireSuccess {
  /** 成功标记 */
  ok: true;
  /** 任务条目 */
  entry: OvnfsTaskRegistryEntry;
  /** 准备结果，直接注册时缺省 */
  prepared?: OvnfsTaskWorkspacePrepareResult;
}

/** 获取或注册失败结果 */
export interface OvnfsTaskRegistryAcquireFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定失败码 */
  code: OvnfsTaskRegistryErrorCode;
  /** 可读原因 */
  reason: string;
  /** 准备失败明细 */
  prepared?: OvnfsTaskWorkspacePrepareResult;
}

/** 获取或注册结果 */
export type OvnfsTaskRegistryAcquireResult =
  | OvnfsTaskRegistryAcquireSuccess
  | OvnfsTaskRegistryAcquireFailure;

/** 释放任务入参 */
export interface OvnfsTaskRegistryReleaseInput {
  /** 任务标识 */
  taskId: string;
  /** 任务是否成功 */
  success: boolean;
}

/** 单任务清理入参 */
export interface OvnfsTaskRegistryCleanupInput {
  /** 任务标识 */
  taskId: string;
  /** 任务是否成功，缺省 true */
  success?: boolean;
}

/** 全量清理入参 */
export interface OvnfsTaskRegistryCleanupAllInput {
  /** 任务是否成功，缺省 true */
  success?: boolean;
}

/** 释放任务结果 */
export interface OvnfsTaskRegistryReleaseResult {
  /** 是否成功 */
  ok: boolean;
  /** 任务标识 */
  taskId: string;
  /** 释放后的历史快照 */
  task?: OvnfsTaskRegistryTask;
  /** 任务工作区清理结果 */
  cleanup?: OvnfsTaskWorkspaceCleanupResult;
  /** 可读说明 */
  reason: string;
}

/** 查询状态成功结果 */
export interface OvnfsTaskRegistryStatusSuccess {
  /** 成功标记 */
  ok: true;
  /** 任务摘要 */
  task: OvnfsTaskRegistryTask;
  /** 实时工作区状态 */
  workspace: OvnfsTaskWorkspaceStatus;
}

/** 查询状态失败结果 */
export interface OvnfsTaskRegistryStatusFailure {
  /** 失败标记 */
  ok: false;
  /** 任务标识 */
  taskId: string;
  /** 可读原因 */
  reason: string;
}

/** 查询状态结果 */
export type OvnfsTaskRegistryStatusResult =
  | OvnfsTaskRegistryStatusSuccess
  | OvnfsTaskRegistryStatusFailure;

/** 列表选项 */
export interface OvnfsTaskRegistryListOptions {
  /** 是否包含已完成历史，缺省 false */
  includeReleased?: boolean;
}

/** 列表结果 */
export interface OvnfsTaskRegistryListResult {
  /** 活跃任务 */
  active: OvnfsTaskRegistryTask[];
  /** 已完成任务 */
  released: OvnfsTaskRegistryTask[];
}

/** 全量清理结果 */
export interface OvnfsTaskRegistryCleanupAllResult {
  /** 是否全部成功 */
  ok: boolean;
  /** 任务总数 */
  total: number;
  /** 成功数量 */
  cleaned: number;
  /** 失败数量 */
  failed: number;
  /** 逐任务结果 */
  results: OvnfsTaskRegistryReleaseResult[];
}

/** 多任务工作区注册表接口 */
export interface OvnfsTaskRegistry {
  /** 获取任务工作区并注册 */
  acquire(input: OvnfsTaskRegistryAcquireInput): Promise<OvnfsTaskRegistryAcquireResult>;
  /** 直接注册已准备句柄 */
  register(input: OvnfsTaskRegistryRegisterInput): OvnfsTaskRegistryAcquireResult;
  /** 释放任务并清理工作区 */
  release(input: OvnfsTaskRegistryReleaseInput): Promise<OvnfsTaskRegistryReleaseResult>;
  /** 查询任务状态与实时工作区 */
  status(taskId: string): OvnfsTaskRegistryStatusResult;
  /** 列出活跃任务与可选完成历史 */
  list(options?: OvnfsTaskRegistryListOptions): OvnfsTaskRegistryListResult;
  /** 清理单个任务 */
  cleanupOne(input: OvnfsTaskRegistryCleanupInput): Promise<OvnfsTaskRegistryReleaseResult>;
  /** 清理全部活跃任务 */
  cleanupAll(input?: OvnfsTaskRegistryCleanupAllInput): Promise<OvnfsTaskRegistryCleanupAllResult>;
}
