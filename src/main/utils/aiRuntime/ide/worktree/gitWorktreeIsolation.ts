/**
 * Git 工作树隔离（子任务并行隔离）
 *
 * 生命周期：prepare（git worktree add + 记录基线）→ 子任务运行 →
 * finalize（按基线采集差异 patch / 建分支合回）→ 清理。
 * 失败时默认保留工作树供排查；非 git 仓库返回明确原因，不做伪隔离。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SessionWorktree, WorktreeBackend } from './backend';
import { isGitRepository, resolveGitCommonDir, runGit } from './worktreeGit';
import { captureRepoDeltaPatch, captureWorktreeBaseline, discoverNestedRepos, type WorktreeBaseline } from './worktreeBaseline';
import { applyNestedPatchesToRoot, collectNestedPatches, type NestedRepoPatch } from './worktreeNestedRepo';
import { resolveWorktreeBaseDir } from './worktreeCleanup';

/** 合入模式 */
export type WorktreeMergeMode = 'patch' | 'branch';

/** 运行器选项 */
export interface GitWorktreeRunnerOptions {
  /** 主工作区根 */
  mainRoot: string;
  /** 合入模式（缺省 patch） */
  mode?: WorktreeMergeMode;
  /** 成功时是否清理工作树（缺省 true） */
  cleanupOnSuccess?: boolean;
  /** 保留目录根（缺省主工作区同级 `.yuna-worktrees`） */
  baseDir?: string;
  /** 工作树后端；缺省沿用内置 git 命令流程 */
  backend?: WorktreeBackend;
}

/** 准备结果 */
export interface WorktreePrepareResult {
  /** 是否就绪 */
  ok: boolean;
  /** 工作树目录 */
  dir?: string;
  /** 失败原因 */
  reason?: string;
}

/** 收尾结果 */
export interface WorktreeFinalizeResult {
  /** 是否成功合入/保留 */
  ok: boolean;
  /** patch 文件路径 */
  patchPath?: string;
  /** 分支名 */
  branch?: string;
  /** 说明 */
  message: string;
  /** 工作树是否保留 */
  retained: boolean;
}

/** Git 工作树运行器 */
export interface GitWorktreeRunner {
  /** 准备隔离工作树（创建即记录隔离基线） */
  prepare(taskId: string): Promise<WorktreePrepareResult>;
  /** 收尾（成功按基线合入并清理；失败保留） */
  finalize(input: { dir: string; taskId: string; success: boolean }): Promise<WorktreeFinalizeResult>;
}

/** 目录名片段清洗 */
function sanitize(value: string): string {
  return value.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'task';
}

/** 生成短指纹 */
function shortHash(value: string): string {
  return createHash('sha1').update(value).digest('hex').slice(0, 8);
}

/**
 * 创建 Git 工作树运行器
 *
 * @param options 选项
 * @returns 运行器
 */
export function createGitWorktreeRunner(options: GitWorktreeRunnerOptions): GitWorktreeRunner {
  const mainRoot = path.resolve(options.mainRoot);
  const mode = options.mode ?? 'patch';
  const cleanupOnSuccess = options.cleanupOnSuccess !== false;
  const baseDir = options.baseDir ?? resolveWorktreeBaseDir(mainRoot);
  // 隔离基线（prepare 成功时记录，finalize 消费）
  let baseline: WorktreeBaseline | undefined;
  // 后端创建的工作树（仅注入后端时使用）
  let session: SessionWorktree | undefined;

  /**
   * 生成任务隔离分支名
   *
   * @param taskId 任务标识
   * @returns 分支名
   */
  const branchName = (taskId: string): string =>
    `yuna/${sanitize(taskId)}-${shortHash(taskId)}`;

  /**
   * 收集自身仓库公共 git 目录集合（隔离目录与主工作区）
   *
   * @param isolationDir 隔离目录
   * @returns 公共 git 目录集合
   */
  const collectOwnCommonDirs = async (isolationDir: string): Promise<Set<string>> => {
    const dirs = await Promise.all([resolveGitCommonDir(isolationDir), resolveGitCommonDir(mainRoot)]);
    return new Set(dirs.filter((dir): dir is string => Boolean(dir)));
  };

  /**
   * 移除隔离工作树（幂等：目录已不存在时视为已完成）
   *
   * @param dir 工作树目录
   */
  const removeWorktree = async (dir: string): Promise<void> => {
    const exists = await fs
      .access(dir)
      .then(() => true)
      .catch(() => false);
    if (!exists) {
      // info 目录已移除：仅修剪可能残留的登记
      await runGit(mainRoot, ['worktree', 'prune']).catch(() => undefined);
      return;
    }
    await runGit(mainRoot, ['worktree', 'remove', '--force', dir]).catch(async () => {
      await fs.rm(dir, { recursive: true, force: true });
    });
    await runGit(mainRoot, ['worktree', 'prune']).catch(() => undefined);
  };

  return {
    async prepare(taskId) {
      // info 非 git 仓库不做伪隔离
      if (!(await isGitRepository(mainRoot))) {
        return { ok: false, reason: 'not-git-repo' };
      }
      // 缺省目录（内置 git 流程）或后端返回的工作树目录
      let dir = path.join(baseDir, `${sanitize(taskId)}-${shortHash(taskId)}`);
      try {
        await fs.mkdir(baseDir, { recursive: true });
        if (options.backend) {
          // info 后端创建：将分支与工作树交给后端，失败不降级为伪隔离
          session = await options.backend.create({
            branch: branchName(taskId),
            sourceCwd: mainRoot,
            baseCommit: (await runGit(mainRoot, ['rev-parse', 'HEAD'])).trim(),
            keptChanges: true,
          });
          dir = session.path;
        } else {
          await runGit(mainRoot, ['worktree', 'add', '--detach', dir, 'HEAD']);
        }
        // info 隔离创建即记录基线：HEAD 快照 + 隔离内嵌套仓，收尾按基线判定会话变更
        baseline = await captureWorktreeBaseline({ isolationDir: dir, ownCommonDirs: await collectOwnCommonDirs(dir) });
        return { ok: true, dir };
      } catch (error) {
        return {
          ok: false,
          reason: error instanceof Error ? error.message : String(error),
        };
      }
    },

    async finalize(input) {
      const branch = session?.branch ?? branchName(input.taskId);
      const dirExists = await fs
        .access(input.dir)
        .then(() => true)
        .catch(() => false);
      if (!dirExists) {
        // info 已收尾或目录已不存在：幂等返回，不重复采集与合入
        return {
          ok: true,
          message: `隔离工作树已不存在，无需收尾：${input.dir}`,
          retained: false,
        };
      }
      try {
        if (!input.success) {
          // info 失败/中断：清理隔离工作树，不残留供后续清扫
          if (session && options.backend) await options.backend.remove(session, false);
          else await removeWorktree(input.dir);
          return {
            ok: true,
            message: `子任务失败，已清理隔离工作树：${input.dir}`,
            retained: false,
          };
        }
        const ownCommonDirs = await collectOwnCommonDirs(input.dir);
        // info 嵌套仓变更穿透采集（独立 patch，随后直接合入主区对应嵌套仓）
        const nestedPaths = await discoverNestedRepos({ root: input.dir, ownCommonDirs });
        const nestedPatches = await collectNestedPatches({ isolationDir: input.dir, nestedPaths, baseline });
        // info 根仓库按基线采集差异：只携带基线之后的提交与未提交改动
        const baselineHead =
          baseline?.root.headCommit ?? (await runGit(input.dir, ['rev-parse', 'HEAD'])).trim();
        const rootPatch = await captureRepoDeltaPatch({
          repoDir: input.dir,
          baselineHead,
          excludePaths: nestedPaths,
        });
        const hasRootChanges = rootPatch.trim().length > 0;
        let patchPath: string | undefined;
        if (hasRootChanges) {
          const patchDir = path.join(mainRoot, '.yuna', 'worktree-patches');
          await fs.mkdir(patchDir, { recursive: true });
          patchPath = path.join(patchDir, `${sanitize(input.taskId)}-${shortHash(input.taskId)}.patch`);
          await fs.writeFile(patchPath, rootPatch, 'utf8');
        }
        // info 分支模式合回主分支；patch 模式把基线差异应用到主工作区
        const branchCreated = await mergeToMainBranch(input, { branch, hasRootChanges });
        if (mode === 'patch' && patchPath) {
          await runGit(mainRoot, ['apply', '--whitespace=nowarn', patchPath]);
        }
        // info 嵌套仓 patch 直接合入主区对应嵌套仓（主仓库 git 无法跟踪嵌套仓内部文件）
        const nestedWarnings = await applyNestedPatchesToRoot({
          mainRoot,
          patches: nestedPatches,
          taskId: input.taskId,
        });
        if (cleanupOnSuccess) {
          if (session && options.backend) await options.backend.remove(session, branchCreated);
          else await removeWorktree(input.dir);
        }
        return {
          ok: true,
          ...(patchPath ? { patchPath } : {}),
          ...(branchCreated ? { branch } : {}),
          message: composeFinalizeMessage({
            mode,
            branch,
            branchCreated,
            hasRootChanges,
            nestedPatches,
            nestedWarnings,
            cleanupOnSuccess,
          }),
          retained: !cleanupOnSuccess,
        };
      } catch (error) {
        return {
          ok: false,
          message: `工作树收尾失败（保留 ${input.dir}）：${error instanceof Error ? error.message : String(error)}`,
          retained: true,
        };
      }
    },
  };

  /**
   * 分支模式合回主分支（分支自基线创建，合回只携带基线之后的变化）
   *
   * @param input 收尾入参
   * @param context 合回上下文
   * @returns 是否创建了分支
   */
  async function mergeToMainBranch(
    input: { dir: string; taskId: string; success: boolean },
    context: { branch: string; hasRootChanges: boolean },
  ): Promise<boolean> {
    if (mode !== 'branch' || !context.hasRootChanges) {
      return false;
    }
    // info 后端创建时已在隔离分支上，无需重复建分支
    if (!session) await runGit(input.dir, ['checkout', '-b', context.branch]);
    // info 根仓采集已把全部改动入索引，仅存在未提交改动时补一次提交
    const staged = (await runGit(input.dir, ['diff', '--cached', '--shortstat'])).trim();
    if (staged) {
      await runGit(input.dir, ['commit', '-m', `yuna: ${input.taskId}`]);
    }
    // info 分支模式成功后合回主分支；冲突/非快进由外层 catch 保留工作树
    await runGit(mainRoot, ['merge', '--no-edit', context.branch]);
    return true;
  }
}

/**
 * 组装收尾说明
 *
 * @param context 说明上下文
 * @returns 说明文本
 */
function composeFinalizeMessage(context: {
  mode: WorktreeMergeMode;
  branch: string;
  branchCreated: boolean;
  hasRootChanges: boolean;
  nestedPatches: readonly NestedRepoPatch[];
  nestedWarnings: readonly string[];
  cleanupOnSuccess: boolean;
}): string {
  const parts: string[] = [];
  if (context.hasRootChanges && context.mode === 'branch' && context.branchCreated) {
    parts.push(`已合并隔离分支 ${context.branch} 到主分支`);
  } else if (context.hasRootChanges) {
    parts.push('已合入 patch');
  } else {
    parts.push('隔离会话无变更');
  }
  if (context.nestedPatches.length > 0) {
    parts.push(`合入嵌套仓库变更 ${context.nestedPatches.length} 处`);
  }
  if (context.nestedWarnings.length > 0) {
    parts.push(`嵌套仓提示: ${context.nestedWarnings.join('; ')}`);
  }
  parts.push(`工作树${context.cleanupOnSuccess ? '已清理' : '保留'}`);
  return parts.join('，');
}
