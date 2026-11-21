/**
 * OVNFS 宿主门面类型定义
 *
 * 职责：描述门面创建选项、准备/查询/读写/释放入参与结果，
 * 统一暴露任务注册表、工作区服务、后端选择与策略的宿主视图。
 */
import type {
  OvnfsIsolationBackend,
  OvnfsIsolationReason,
  OvnfsPolicyInput,
} from './ovnfsPolicyCore';
import type {
  OvnfsTaskOwner,
  OvnfsTaskRegistry,
  OvnfsTaskRegistryCleanupAllInput,
  OvnfsTaskRegistryCleanupAllResult,
  OvnfsTaskRegistryErrorCode,
  OvnfsTaskRegistryListResult,
  OvnfsTaskRegistryReleaseInput,
  OvnfsTaskRegistryReleaseResult,
  OvnfsTaskRegistryStatusResult,
  OvnfsTaskRegistryTask,
} from './ovnfsTaskRegistryTypes';
import type {
  OvnfsTaskWorkspaceFallbackReason,
  OvnfsTaskWorkspaceListOptions,
  OvnfsTaskWorkspacePrepareResult,
  OvnfsTaskWorkspaceStatus,
  OvnfsTaskWorktreeAdapter,
} from './ovnfsTaskWorkspaceTypes';
import type {
  OvnfsWorkspaceListOutcome,
  OvnfsWorkspaceReadOutcome,
  OvnfsWorkspaceService,
  OvnfsWorkspaceWriteOutcome,
} from './ovnfsWorkspaceServiceTypes';
import type {
  OvnfsWalkEntry,
  OvnfsWalkSkipped,
  OvnfsWalkTruncation,
} from './ovnfsWorkspaceWalkTypes';

/** 门面创建选项 */
export interface OvnfsServiceFacadeOptions {
  /** 最大并发任务数，缺省沿用注册表默认值 */
  maxTasks?: number;
  /** 最大并发 OVNFS 任务数，缺省 16 */
  maxOvnfsTasks?: number;
  /** 已完成历史上限，缺省沿用注册表默认值 */
  maxHistory?: number;
  /** 时间源，缺省 Date.now */
  now?: () => number;
  /** 可注入的任务注册表，缺省新建 */
  registry?: OvnfsTaskRegistry;
  /** 每个 OVNFS 任务的独立服务工厂，缺省创建真实工作区服务 */
  serviceFactory?: () => OvnfsWorkspaceService;
}

/** 门面准备入参 */
export interface OvnfsFacadePrepareInput {
  /** 任务标识 */
  taskId: string;
  /** 主工作区根 */
  mainRoot: string;
  /** 所有者元数据，缺省使用任务标识 */
  owner?: OvnfsTaskOwner;
  /** OVNFS 原始策略，缺省关闭 */
  policy?: OvnfsPolicyInput;
  /** OVNFS 适配是否可用，缺省 false */
  ovnfsAvailable?: boolean;
  /** worktree 是否可用，缺省 true */
  worktreeAvailable?: boolean;
  /** 可注入的真实工作树适配器 */
  worktree?: OvnfsTaskWorktreeAdapter;
  /** 可注入的 OVNFS 工作区服务 */
  service?: OvnfsWorkspaceService;
  /** OVNFS 虚拟根，缺省 /workspace */
  virtualRoot?: string;
  /** OVNFS 挂载标识，缺省按任务生成 */
  mountId?: string;
  /** 准备后列表选项 */
  list?: OvnfsTaskWorkspaceListOptions;
}

/** 门面准备成功结果 */
export interface OvnfsFacadePrepareSuccess {
  /** 成功标记 */
  ok: true;
  /** 任务摘要 */
  task: OvnfsTaskRegistryTask;
  /** 实时工作区状态 */
  workspace: OvnfsTaskWorkspaceStatus;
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

/** 门面失败码：注册表失败码与门面并发上限码的统一集合 */
export type OvnfsServiceFacadeErrorCode = OvnfsTaskRegistryErrorCode | 'max_ovnfs_tasks';

/** 门面准备失败结果 */
export interface OvnfsFacadePrepareFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定失败码 */
  code: OvnfsServiceFacadeErrorCode;
  /** 可读原因 */
  reason: string;
  /** 选中的后端 */
  backend?: OvnfsIsolationBackend;
  /** 后端选择原因 */
  selectionReason?: OvnfsIsolationReason;
  /** 是否为显式回退 */
  fallback: boolean;
  /** 显式回退原因 */
  fallbackReason?: OvnfsTaskWorkspaceFallbackReason;
  /** 准备阶段明细 */
  prepared?: OvnfsTaskWorkspacePrepareResult;
}

/** 门面准备结果 */
export type OvnfsFacadePrepareResult = OvnfsFacadePrepareSuccess | OvnfsFacadePrepareFailure;

/** 门面状态结果 */
export type OvnfsFacadeStatusResult = OvnfsTaskRegistryStatusResult;

/** 门面读取入参 */
export interface OvnfsFacadeReadInput {
  /** 任务标识 */
  taskId: string;
  /** 工作区相对路径 */
  relativePath: string;
}

/** 门面写入入参 */
export interface OvnfsFacadeWriteInput {
  /** 任务标识 */
  taskId: string;
  /** 工作区相对路径 */
  relativePath: string;
  /** 待写入文本 */
  content: string;
}

/** 门面任务列表入参，不含任务标识时返回注册表视图 */
export interface OvnfsFacadeTaskListInput {
  /** 任务标识占位，任务列表模式下必须缺省 */
  taskId?: undefined;
  /** 是否包含已完成历史，缺省 false */
  includeReleased?: boolean;
}

/** 门面工作区列表入参，包含任务标识时返回目录条目 */
export interface OvnfsFacadeWorkspaceListInput extends OvnfsTaskWorkspaceListOptions {
  /** 任务标识 */
  taskId: string;
  /** 工作区相对路径，缺省为工作区根 */
  relativePath?: string;
}

/** 门面后端状态入参 */
export interface OvnfsFacadeBackendStatusInput {
  /** OVNFS 原始策略，缺省关闭 */
  policy?: OvnfsPolicyInput;
  /** OVNFS 适配是否可用，缺省 false */
  ovnfsAvailable?: boolean;
  /** worktree 是否可用，缺省 true */
  worktreeAvailable?: boolean;
}

/** 门面后端状态 */
export interface OvnfsFacadeBackendStatus {
  /** 是否得到可用后端 */
  ok: boolean;
  /** 选中的后端 */
  backend: OvnfsIsolationBackend;
  /** 后端选择原因 */
  reason: OvnfsIsolationReason;
  /** 是否为启用 OVNFS 后的显式回退 */
  fallback: boolean;
  /** 可读说明 */
  message: string;
  /** OVNFS 是否显式启用 */
  ovnfsEnabled: boolean;
  /** 最大并发 OVNFS 任务数 */
  maxOvnfsTasks: number;
  /** 活跃任务数 */
  activeTasks: number;
  /** 已完成任务数 */
  releasedTasks: number;
  /** 活跃 worktree 任务数 */
  worktreeTasks: number;
  /** 活跃 OVNFS 任务数 */
  ovnfsTasks: number;
}

/** 宿主门面接口 */
export interface OvnfsServiceFacade {
  /** 准备并注册任务工作区 */
  prepare(input: OvnfsFacadePrepareInput): Promise<OvnfsFacadePrepareResult>;
  /** 查询任务状态与实时工作区 */
  status(taskId: string): OvnfsFacadeStatusResult;
  /** 列出任务注册表 */
  list(): OvnfsTaskRegistryListResult;
  /** 列出任务注册表，可选完成历史 */
  list(options: OvnfsFacadeTaskListInput): OvnfsTaskRegistryListResult;
  /** 有界列出任务工作区目录 */
  list(options: OvnfsFacadeWorkspaceListInput): Promise<OvnfsWorkspaceListOutcome>;
  /** 读取任务工作区文本 */
  read(input: OvnfsFacadeReadInput): Promise<OvnfsWorkspaceReadOutcome>;
  /** 写入任务工作区文本 */
  write(input: OvnfsFacadeWriteInput): Promise<OvnfsWorkspaceWriteOutcome>;
  /** 释放任务并清理工作区 */
  release(input: OvnfsTaskRegistryReleaseInput): Promise<OvnfsTaskRegistryReleaseResult>;
  /** 清理全部活跃任务 */
  cleanupAll(input?: OvnfsTaskRegistryCleanupAllInput): Promise<OvnfsTaskRegistryCleanupAllResult>;
  /** 查询后端选择与任务统计 */
  backendStatus(input?: OvnfsFacadeBackendStatusInput): OvnfsFacadeBackendStatus;
}
