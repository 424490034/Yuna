/**
 * 工作树后端选择
 *
 * 职责：按可用能力选择创建后端与已知工作树的操作用后端；OVNFS 不可用时
 * 始终回到 git 后端，不在后端之间静默切换。
 */
import type { SessionWorktree, WorktreeBackend } from './backend';
import { createGitWorktreeBackend } from './gitBackend';
import { createOvnfsWorktreeBackend, type OvnfsWorktreeBackendOptions } from './ovnfsBackend';

/** 后端类型 */
export type WorktreeBackendKind = 'git' | 'ovnfs';

/** 后端选择结果 */
export interface WorktreeBackendSelection {
  /** 后端类型 */
  kind: WorktreeBackendKind;
  /** 后端实例 */
  backend: WorktreeBackend;
}

/** 后端选择选项 */
export interface WorktreeBackendOptions {
  /** git 工作树管理目录 */
  baseDir?: string;
  /** OVNFS 后端能力；缺失时使用 git 后端 */
  ovnfs?: OvnfsWorktreeBackendOptions;
}

/**
 * 选择创建工作树的后端
 *
 * @param options 选择选项
 * @returns 后端类型与实例
 */
export function selectCreationBackend(options: WorktreeBackendOptions = {}): WorktreeBackendSelection {
  if (options.ovnfs) {
    return {
      kind: 'ovnfs',
      backend: createOvnfsWorktreeBackend(options.ovnfs),
    };
  }
  return {
    kind: 'git',
    backend: createGitWorktreeBackend({ ...(options.baseDir ? { baseDir: options.baseDir } : {}) }),
  };
}

/**
 * 获取创建工作树后端
 *
 * @param options 选择选项
 * @returns 工作树后端
 */
export function creationBackend(options: WorktreeBackendOptions = {}): WorktreeBackend {
  return selectCreationBackend(options).backend;
}

/**
 * 获取已知工作树的操作用后端
 *
 * OVNFS 工作树必须由 OVNFS 后端处理；其余回到 git 后端。
 *
 * @param worktree 已知工作树
 * @param options 选择选项
 * @returns 工作树后端
 */
export function worktreeBackend(worktree: SessionWorktree, options: WorktreeBackendOptions = {}): WorktreeBackend {
  if (worktree.ovnfs) {
    if (!options.ovnfs) {
      throw new Error(`缺少 OVNFS 后端能力，无法处理工作树：${worktree.path}`);
    }
    return createOvnfsWorktreeBackend(options.ovnfs);
  }
  return createGitWorktreeBackend({ ...(options.baseDir ? { baseDir: options.baseDir } : {}) });
}

/**
 * 合并 git 与 OVNFS 受管理条目
 *
 * @param options 选择选项
 * @returns 受管理条目
 */
export async function managedWorktrees(options: WorktreeBackendOptions = {}) {
  const gitBaseDir = options.baseDir;
  const gitEntries = gitBaseDir ? await createGitWorktreeBackend({ baseDir: gitBaseDir }).managed() : [];
  const ovnfsEntries = options.ovnfs
    ? await createOvnfsWorktreeBackend(options.ovnfs).managed()
    : [];
  return [...gitEntries, ...ovnfsEntries];
}
