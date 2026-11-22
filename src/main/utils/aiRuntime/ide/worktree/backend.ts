/**
 * 工作树后端抽象
 *
 * 职责：统一 git 链接工作树与 OVNFS 检出的创建、检查、移除、目录发现契约，
 * 让任务隔离与工作树维护只依赖后端接口，不关心具体实现。
 */

/** 隔离克隆后端类型；无原生 CoW 时以 rcopy 显式降级 */
export type IsoBackendKind =
  | 'apfs'
  | 'btrfs'
  | 'zfs'
  | 'linux-reflink'
  | 'overlayfs'
  | 'projfs'
  | 'windows-block-clone'
  | 'rcopy';

/** 会话工作树及其归属后端 */
export interface SessionWorktree {
  /** 工作树根目录 */
  path: string;
  /** 工作树占用分支 */
  branch: string;
  /** 派生自的源工作区 */
  sourceCwd: string;
  /** 派生基线提交 */
  baseCommit: string;
  /** 是否携带了未提交改动 */
  keptChanges: boolean;
  /** 实际使用的克隆后端 */
  clonedWith?: IsoBackendKind;
  /** 克隆降级原因 */
  cloneError?: string;
  /** OVNFS 检出身份 */
  ovnfs?: OvnfsCheckout;
}

/** OVNFS 检出身份与来源 */
export interface OvnfsCheckout {
  /** 管理该检出的命令或进程内回退标识 */
  command: string;
  /** 检出名 */
  checkout: string;
  /** 检出创建时间 */
  created: string;
  /** 进程内回退检出根，供无 daemon 时清理 */
  base?: string;
}

/** 创建工作树请求 */
export interface WorktreeStart {
  /** 目标分支 */
  branch: string;
  /** 源工作区 */
  sourceCwd: string;
  /** 派生基线提交 */
  baseCommit: string;
  /** 是否携带源工作区未提交改动 */
  keptChanges: boolean;
  /** 是否优先以 CoW 克隆独立检出，缺省 false */
  clone?: boolean;
}

/** 工作树检查结果 */
export interface WorktreeInspection {
  /** 工作树是否仍是有效检出 */
  checkoutPresent: boolean;
  /** 源仓库是否仍存在 */
  sourcePresent: boolean;
  /** 分支当前指向的提交；分支不存在时为 null */
  branchTip: string | null;
}

/** 受管理的条目 */
export interface ManagedWorktree {
  /** 条目路径 */
  path: string;
  /** 条目分类 */
  kind: 'pr-checkout' | 'task-isolation' | 'empty' | 'stray' | 'ovnfs';
  /** 父仓库根 */
  parentRepo?: string;
  /** 分支名 */
  branch?: string;
  /** 不健康原因 */
  orphanReason?: string;
  /** 使用归属后端移除该条目 */
  remove(): Promise<void>;
}

/** 检出位置与原工作区 */
export interface WorktreeLocation {
  /** 检出根 */
  root: string;
  /** 派生来源 */
  source: string;
  /** daemon 不可用时的离线标记 */
  offline?: boolean;
  /** 已移除但仍保留会话记录 */
  removed?: boolean;
}

/** 工作树后端接口 */
export interface WorktreeBackend {
  /** 创建工作树 */
  create(start: WorktreeStart): Promise<SessionWorktree>;
  /** 检查工作树与分支状态 */
  inspect(worktree: SessionWorktree): Promise<WorktreeInspection>;
  /** 移除工作树；moved 为 true 时保留分支 */
  remove(worktree: SessionWorktree, moved: boolean): Promise<void>;
  /** 列出受管理条目 */
  managed(): Promise<ManagedWorktree[]>;
  /** 列出工作区相关检出位置 */
  locations(cwd: string): Promise<WorktreeLocation[]>;
}

/**
 * 生成工作树目录名片段
 *
 * @param value 原始文本
 * @returns 可安全拼接的片段
 */
export function worktreeSlug(value: string): string {
  return value.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'wt';
}
