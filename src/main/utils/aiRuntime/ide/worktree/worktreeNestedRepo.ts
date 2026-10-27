/**
 * 嵌套仓库变更采集与合入
 *
 * 隔离收尾时穿透子目录中独立管理的 git 仓库，按基线采集变更 patch，
 * 并直接合入主工作区对应嵌套仓库（主仓库 git 无法跟踪嵌套仓内部文件）。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { aiLogger } from '../../../logger';
import { captureRepoDeltaPatch, EMPTY_TREE_SHA, type WorktreeBaseline } from './worktreeBaseline';
import { applyGitPatch, runGit } from './worktreeGit';

/** 嵌套仓库 patch */
export interface NestedRepoPatch {
  /** 相对隔离根的路径（正斜杠分隔） */
  relativePath: string;
  /** patch 文本 */
  patch: string;
}

/**
 * 采集隔离内嵌套仓库的变更 patch（仅返回有变更的条目）
 *
 * 有基线条目的嵌套仓按基线差减；基线缺失即隔离会话内新建仓（含零提交 unborn 状态），
 * 不再回落当前 HEAD——以空树为差减起点，提交与未提交内容全量视为会话变更。
 *
 * @param input.isolationDir 隔离工作树目录
 * @param input.nestedPaths 隔离内嵌套仓库相对路径列表
 * @param input.baseline 隔离基线（prepare 记录；缺失条目按会话内新建仓全量采集）
 * @returns 嵌套仓库 patch 列表
 */
export async function collectNestedPatches(input: {
  isolationDir: string;
  nestedPaths: readonly string[];
  baseline?: WorktreeBaseline;
}): Promise<NestedRepoPatch[]> {
  const { isolationDir, nestedPaths, baseline } = input;
  const baselineByPath = new Map((baseline?.nested ?? []).map((item) => [item.relativePath, item.baseline.headCommit]));
  const patches: NestedRepoPatch[] = [];
  for (const relativePath of nestedPaths) {
    const nestedDir = path.join(isolationDir, relativePath);
    try {
      // info 基线缺失即会话内新建仓：以空树为差减起点全量采集；
      // 存量仓 prepare 时必有基线条目，不在此路径，unborn HEAD 也不会再触发 rev-parse 失败跳过
      const patch = await captureRepoDeltaPatch({
        repoDir: nestedDir,
        baselineHead: baselineByPath.get(relativePath) ?? EMPTY_TREE_SHA,
        excludePaths: [],
      });
      if (patch.trim()) {
        patches.push({ relativePath, patch });
      }
    } catch (error) {
      // info 单个嵌套仓采集失败不阻断其余采集，主仓 patch 仍有效
      aiLogger.warn(
        `[ide-agent] 嵌套仓库 ${relativePath} 变更采集失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return patches;
}

/**
 * 将嵌套仓库 patch 合入主工作区对应嵌套仓库（应用后提交）
 *
 * 目标嵌套仓已有脏改动时先 stash 暂存，合入提交后恢复，避免把用户进行中的改动并入提交。
 *
 * @param input.mainRoot 主工作区根
 * @param input.patches 嵌套仓库 patch 列表
 * @param input.taskId 任务 id
 * @returns 警告列表；patch 应用失败直接抛出（由收尾流程保留工作树）
 */
export async function applyNestedPatchesToRoot(input: {
  mainRoot: string;
  patches: readonly NestedRepoPatch[];
  taskId: string;
}): Promise<string[]> {
  const { mainRoot, patches, taskId } = input;
  const warnings: string[] = [];
  for (const { relativePath, patch } of patches) {
    const targetDir = path.join(mainRoot, relativePath);
    const hasGitEntry = await fs
      .access(path.join(targetDir, '.git'))
      .then(() => true)
      .catch(() => false);
    if (!hasGitEntry) {
      // info 主工作区缺失对应嵌套仓（隔离内新建），变更无法直接合入
      warnings.push(`主工作区缺少嵌套仓库 ${relativePath}，变更未合入`);
      continue;
    }
    // 先 stash 用户进行中的改动，保证提交只含本次合入
    const dirty = (await runGit(targetDir, ['status', '--porcelain'])).trim();
    const stashed = dirty
      ? await runGit(targetDir, ['stash', 'push', '-u', '-m', `yuna-isolation-${taskId}-${relativePath}`])
      : '';
    try {
      await applyGitPatch(targetDir, patch);
      await runGit(targetDir, ['add', '-A']);
      const staged = (await runGit(targetDir, ['diff', '--cached', '--shortstat'])).trim();
      if (staged) {
        await runGit(targetDir, ['commit', '-m', `yuna: ${taskId} (${relativePath})`]);
      }
    } finally {
      if (stashed) {
        try {
          await runGit(targetDir, ['stash', 'pop', '--index']);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          warnings.push(`嵌套仓库 ${relativePath} 原有改动恢复失败，已保留 stash 条目: ${message.trim()}`);
          aiLogger.warn(`[ide-agent] 嵌套仓库 ${relativePath} stash 恢复失败: ${message}`);
        }
      }
    }
  }
  return warnings;
}
