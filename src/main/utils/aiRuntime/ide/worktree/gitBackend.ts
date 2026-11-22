/**
 * Git 工作树后端
 *
 * 职责：以链接工作树为主实现工作树后端；clone 请求优先做写时复制独立检出，
 * 不支持时如实降级为 rcopy 或链接工作树；keepChanges 携带源工作区未提交改动。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SessionWorktree, WorktreeBackend } from './backend';
import { worktreeSlug } from './backend';
import { copyTreeWithReflink } from './cloneBackend';
import {
  applyChanges,
  branchExists,
  captureSourceChanges,
  errorMessage,
  listLocations,
  pathExists,
  pushBranch,
  readBranchTip,
  resolveBaseCommit,
  shortHash,
  validateBranch,
} from './gitBackendSupport';
import { managedGitWorktrees } from './gitManaged';
import { isGitRepository, runGit } from './worktreeGit';
import { resolveWorktreeBaseDir } from './worktreeCleanup';

/** git 后端选项 */
export interface GitWorktreeBackendOptions {
  /** 工作树管理目录，缺省按源工作区同级推导 */
  baseDir?: string;
}

/**
 * 创建 Git 工作树后端
 *
 * @param options 后端选项
 * @returns 工作树后端
 */
export function createGitWorktreeBackend(options: GitWorktreeBackendOptions = {}): WorktreeBackend {
  const fixedBaseDir = options.baseDir === undefined ? undefined : path.resolve(options.baseDir);

  return {
    async create(start) {
      const sourceCwd = path.resolve(start.sourceCwd);
      if (!(await isGitRepository(sourceCwd))) {
        throw new Error(`不是 git 仓库：${sourceCwd}`);
      }
      validateBranch(start.branch);
      if (await branchExists(sourceCwd, start.branch)) {
        throw new Error(`分支已存在：${start.branch}`);
      }
      const baseCommit = await resolveBaseCommit(sourceCwd, start.baseCommit);
      const baseDir = fixedBaseDir ?? resolveWorktreeBaseDir(sourceCwd);
      const target = path.join(
        baseDir,
        `${worktreeSlug(start.branch)}-${shortHash(`${sourceCwd}\0${start.branch}\0${baseCommit}`)}`,
      );
      await fs.mkdir(baseDir, { recursive: true });
      if (await pathExists(target)) throw new Error(`工作树目录已存在：${target}`);

      // 克隆分支：独立检出优先，失败如实降级
      const clone =
        start.clone === true
          ? await cloneCheckout(sourceCwd, target, start.branch, baseCommit, start.keptChanges)
          : undefined;
      const clonedWith = clone?.clonedWith;
      const cloneError = clone?.cloneError;
      if (!clone?.created) {
        await runGit(sourceCwd, ['worktree', 'add', '-b', start.branch, target, baseCommit]);
        if (start.keptChanges) await applyChanges(target, sourceCwd, await captureSourceChanges(sourceCwd));
      }
      return {
        path: target,
        branch: start.branch,
        sourceCwd,
        baseCommit,
        keptChanges: start.keptChanges,
        ...(clonedWith ? { clonedWith } : {}),
        ...(cloneError ? { cloneError } : {}),
      };
    },

    async inspect(worktree) {
      return {
        checkoutPresent: await pathExists(path.join(worktree.path, '.git')),
        sourcePresent: await isGitRepository(worktree.sourceCwd),
        branchTip: await readBranchTip(worktree.sourceCwd, worktree.branch),
      };
    },

    async remove(worktree, moved) {
      if (worktree.ovnfs) throw new Error(`不属于 git 后端的工作树：${worktree.path}`);
      if (worktree.clonedWith) {
        // info 独立克隆：分支有提交时先推回源仓库再删除
        if (moved) await pushBranch(worktree.path, worktree.sourceCwd, worktree.branch);
        await fs.rm(worktree.path, { recursive: true, force: true });
        return;
      }
      await runGit(worktree.sourceCwd, ['worktree', 'remove', '--force', worktree.path]).catch(async () => {
        await fs.rm(worktree.path, { recursive: true, force: true });
      });
      if (!moved) await runGit(worktree.sourceCwd, ['branch', '-D', worktree.branch]).catch(() => undefined);
      await runGit(worktree.sourceCwd, ['worktree', 'prune']).catch(() => undefined);
    },

    async managed() {
      return fixedBaseDir ? managedGitWorktrees(fixedBaseDir) : [];
    },

    async locations(cwd) {
      return listLocations(cwd);
    },
  };
}

/**
 * 尝试 CoW 克隆独立检出
 *
 * @param source 源仓库
 * @param target 目标目录
 * @param branch 分支
 * @param baseCommit 基线提交
 * @param keptChanges 是否携带未提交改动
 * @returns 克隆结果；源仓库非独立 .git 目录时不创建
 */
async function cloneCheckout(
  source: string,
  target: string,
  branch: string,
  baseCommit: string,
  keptChanges: boolean,
): Promise<{ created: boolean; clonedWith?: SessionWorktree['clonedWith']; cloneError?: string }> {
  const gitStat = await fs.stat(path.join(source, '.git')).catch(() => null);
  if (!gitStat?.isDirectory()) {
    return { created: false, cloneError: '源仓库使用链接 git 目录，回退链接工作树' };
  }
  const copied = await copyTreeWithReflink({ sourceRoot: source, destRoot: target });
  if (!copied.ok) return { created: false, cloneError: copied.reason ?? '写时复制失败' };
  try {
    if (keptChanges) {
      // info 保留工作区改动时仅切换分支，不回退工作树
      await runGit(target, ['checkout', '-b', branch]);
    } else {
      await runGit(target, ['checkout', '-B', branch, baseCommit]);
      await runGit(target, ['clean', '-fd']);
    }
  } catch (error) {
    await fs.rm(target, { recursive: true, force: true }).catch(() => undefined);
    return { created: false, cloneError: `克隆检出切换失败：${errorMessage(error)}` };
  }
  return {
    created: true,
    ...(copied.backend ? { clonedWith: copied.backend } : {}),
    ...(copied.degraded && copied.reason ? { cloneError: copied.reason } : {}),
  };
}
