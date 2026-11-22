/**
 * OVNFS 任务工作区类型定义
 *
 * 仅供任务工作区编排共享：工作树回调、句柄、准备/状态/清理结果与失败码。
 */
import type { OvnfsMountState } from './ovnfsMountCore';
import type {
  OvnfsIsolationBackend,
  OvnfsIsolationReason,
  OvnfsPolicyInput,
} from './ovnfsPolicyCore';
import type {
  OvnfsWorkspaceListInput,
  OvnfsWorkspaceService,
} from './ovnfsWorkspaceServiceTypes';
import type {
  OvnfsWalkEntry,
  OvnfsWalkSkipped,
  OvnfsWalkTruncation,
} from './ovnfsWorkspaceWalkTypes';
import type {
  WorktreeFinalizeResult,
  WorktreePrepareResult,
} from '../worktree/gitWorktreeIsolation';

/** 工作树准备请求 */
export interface OvnfsTaskWorktreePrepareRequest {
  /** 任务标识 */
  taskId: string;
  /** 主工作区根 */
  mainRoot: string;
}

/** 工作树清理请求 */
export interface OvnfsTaskWorktreeCleanupRequest {
  /** 任务标识 */
  taskId: string;
  /** 工作树目录 */
  dir: string;
  /** 任务是否成功 */
  success: boolean;
}

/** 注入式工作树适配器，负责真实创建与清理 */
export interface OvnfsTaskWorktreeAdapter {
  /** 创建或复用隔离工作树 */
  prepare(request: OvnfsTaskWorktreePrepareRequest): Promise<WorktreePrepareResult>;
  /** 清理隔离工作树 */
  cleanup(request: OvnfsTaskWorktreeCleanupRequest): Promise<WorktreeFinalizeResult>;
}

/** 任务工作区列表选项，虚拟路径由后端自行决定 */
export type OvnfsTaskWorkspaceListOptions = Omit<OvnfsWorkspaceListInput, 'virtualPath'>;

/** 任务工作区准备入参 */
export interface OvnfsTaskWorkspacePrepareInput {
  /** 任务标识 */
  taskId: string;
  /** 主工作区根 */
  mainRoot: string;
  /** OVNFS 原始策略，缺省关闭 */
  policy?: OvnfsPolicyInput;
  /** OVNFS 适配是否可用，缺省 false */
  ovnfsAvailable?: boolean;
  /** worktree 是否可用，缺省 true */
  worktreeAvailable?: boolean;
  /** 可注入的真实工作树适配器 */
  worktree?: OvnfsTaskWorktreeAdapter;
  /** 可注入的 OVNFS 服务，缺省创建真实服务 */
  service?: OvnfsWorkspaceService;
  /** OVNFS 虚拟根，缺省 /workspace */
  virtualRoot?: string;
  /** OVNFS 挂载标识，缺省按任务生成 */
  mountId?: string;
  /** 准备后列表选项 */
  list?: OvnfsTaskWorkspaceListOptions;
}

/** 任务工作区句柄，携带清理所需内部资源 */
export interface OvnfsTaskWorkspaceHandle {
  /** 任务标识 */
  taskId: string;
  /** 选中的后端 */
  backend: OvnfsIsolationBackend;
  /** 解析后的工作区根 */
  workspaceRoot: string;
  /** OVNFS 虚拟根 */
  virtualRoot?: string;
  /** OVNFS 挂载标识 */
  mountId?: string;
  /** worktree 目录 */
  worktreeDir?: string;
  /** OVNFS 服务实例，仅用于状态与卸载 */
  service?: OvnfsWorkspaceService;
  /** 工作树适配器，仅用于清理 */
  worktree?: OvnfsTaskWorktreeAdapter;
}

/** 显式回退原因，仅在已请求 OVNFS 却回退 worktree 时给出 */
export type OvnfsTaskWorkspaceFallbackReason = 'ovnfs_unavailable';

/** 任务工作区准备失败码 */
export type OvnfsTaskWorkspaceErrorCode =
  | 'invalid_task'
  | 'no_backend'
  | 'mount_failed'
  | 'list_failed'
  | 'worktree_prepare_failed';

/** 任务工作区准备成功结果 */
export interface OvnfsTaskWorkspacePrepareSuccess {
  /** 成功标记 */
  ok: true;
  /** 工作区句柄 */
  handle: OvnfsTaskWorkspaceHandle;
  /** 选中的后端 */
  backend: OvnfsIsolationBackend;
  /** 后端选择原因 */
  selectionReason: OvnfsIsolationReason;
  /** 是否为显式回退 */
  fallback: boolean;
  /** 显式回退原因 */
  fallbackReason?: OvnfsTaskWorkspaceFallbackReason;
  /** 准备后列表条目 */
  entries: OvnfsWalkEntry[];
  /** 是否截断 */
  truncated: boolean;
  /** 截断原因 */
  truncatedBy?: OvnfsWalkTruncation;
  /** 已统计文件字节数 */
  totalBytes: number;
  /** 跳过统计 */
  skipped: OvnfsWalkSkipped;
  /** 可读说明 */
  message: string;
}

/** 任务工作区准备失败结果 */
export interface OvnfsTaskWorkspacePrepareFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定失败码 */
  code: OvnfsTaskWorkspaceErrorCode;
  /** 可读原因 */
  reason: string;
  /** 选中的后端 */
  backend: OvnfsIsolationBackend;
  /** 后端选择原因 */
  selectionReason: OvnfsIsolationReason;
  /** 是否为显式回退 */
  fallback: boolean;
  /** 显式回退原因 */
  fallbackReason?: OvnfsTaskWorkspaceFallbackReason;
}

/** 任务工作区准备结果 */
export type OvnfsTaskWorkspacePrepareResult =
  | OvnfsTaskWorkspacePrepareSuccess
  | OvnfsTaskWorkspacePrepareFailure;

/** 任务工作区状态结果 */
export interface OvnfsTaskWorkspaceStatus {
  /** 任务标识 */
  taskId: string;
  /** 当前后端 */
  backend: OvnfsIsolationBackend;
  /** 工作区根 */
  workspaceRoot: string;
  /** OVNFS 虚拟根 */
  virtualRoot?: string;
  /** OVNFS 挂载标识 */
  mountId?: string;
  /** OVNFS 挂载状态 */
  mountState?: OvnfsMountState;
  /** 是否处于挂载中 */
  mounted: boolean;
  /** worktree 目录 */
  worktreeDir?: string;
}

/** 任务工作区清理入参 */
export interface OvnfsTaskWorkspaceCleanupInput {
  /** 准备阶段返回的句柄 */
  handle: OvnfsTaskWorkspaceHandle;
  /** 任务是否成功 */
  success: boolean;
}

/** 任务工作区清理结果 */
export interface OvnfsTaskWorkspaceCleanupResult {
  /** 是否成功 */
  ok: boolean;
  /** 后端类型 */
  backend: OvnfsIsolationBackend;
  /** OVNFS 挂载是否已清除 */
  mountCleared: boolean;
  /** worktree 是否已清理 */
  worktreeCleaned: boolean;
  /** worktree 是否保留 */
  worktreeRetained: boolean;
  /** 可读说明 */
  reason: string;
}
