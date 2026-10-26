/**
 * 遗留工作树清扫
 *
 * 启动/工作树首用时扫描管理目录，清理不属于任何活跃会话的崩溃遗留：
 * 已注册但无进程内活跃会话且超过时限的链接工作树走 git worktree remove，
 * 未注册孤儿目录校验 .git 特征（git 工作树标志）后删除，无特征目录保留并告警；每步动作均记录日志。
 */
import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { aiLogger } from '../../../logger';
import { runGit } from './worktreeGit';

/** 管理目录内工作树命名（taskId 清洗 + 8 位指纹） */
const WORKTREE_DIR_NAME_RE = /^[A-Za-z0-9._-]+-[0-9a-f]{8}$/;

/** 遗留判定默认时限（目录修改时间早于该时长才可清理，保护并行进程新建的工作树） */
const DEFAULT_STALE_AFTER_MS = 10 * 60 * 1000;

/**
 * 解析主工作区对应的工作树管理目录
 *
 * @param mainRoot 主工作区根
 * @returns 管理目录绝对路径
 */
export function resolveWorktreeBaseDir(mainRoot: string): string {
  return path.join(path.dirname(path.resolve(mainRoot)), '.yuna-worktrees');
}

/** 清扫选项 */
export interface SweepOrphanWorktreesOptions {
  /** 主工作区根 */
  mainRoot: string;
  /** 工作树管理目录 */
  baseDir: string;
  /** 活跃工作树目录集合（进程内在用，绝不删除） */
  activeDirs: ReadonlySet<string>;
  /** 遗留判定时限（毫秒，缺省 10 分钟） */
  staleAfterMs?: number;
}

/** 清扫结果 */
export interface SweepOrphanWorktreesResult {
  /** 已移除目录 */
  removed: string[];
  /** 保留目录 */
  kept: string[];
}

/**
 * 规范化目录路径用于比较（realpath 失败回退绝对路径，统一正斜杠）
 *
 * @param dir 原始路径
 * @returns 规范化路径
 */
async function normalizeDir(dir: string): Promise<string> {
  const resolved = path.resolve(dir);
  const real = await fs.realpath(resolved).catch(() => resolved);
  return real.split(path.sep).join('/');
}

/**
 * 扫描管理目录并清理遗留工作树
 *
 * @param options 清扫选项
 * @returns 清扫结果
 */
export async function sweepOrphanWorktrees(
  options: SweepOrphanWorktreesOptions,
): Promise<SweepOrphanWorktreesResult> {
  const { mainRoot, baseDir, activeDirs, staleAfterMs = DEFAULT_STALE_AFTER_MS } = options;
  const removed: string[] = [];
  const kept: string[] = [];
  let entries: Dirent[];
  try {
    entries = await fs.readdir(baseDir, { withFileTypes: true });
  } catch {
    // info 管理目录不存在（从未创建过隔离）则无事可扫
    return { removed, kept };
  }
  // 已注册的链接工作树（git worktree list），用于区分 remove 与孤儿删除
  const registered = new Set(
    (await runGit(mainRoot, ['worktree', 'list', '--porcelain']))
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
      .map((line) => line.slice('worktree '.length).trim()),
  );
  const registeredDirs = new Set(await Promise.all([...registered].map((dir) => normalizeDir(dir))));
  const activeNormalized = new Set(await Promise.all([...activeDirs].map((dir) => normalizeDir(dir))));
  const now = Date.now();
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const dir = path.join(baseDir, entry.name);
    const normalized = await normalizeDir(dir);
    // info 活跃对账：进程内在用的工作树绝不删除
    if (activeNormalized.has(normalized)) {
      kept.push(dir);
      continue;
    }
    // info 非管理命名目录不属于本机制，跳过
    if (!WORKTREE_DIR_NAME_RE.test(entry.name)) {
      kept.push(dir);
      continue;
    }
    // info 新近目录可能是并行进程刚建，保留
    const mtimeMs = await fs
      .stat(dir)
      .then((stat) => stat.mtimeMs)
      .catch(() => now);
    if (now - mtimeMs < staleAfterMs) {
      kept.push(dir);
      continue;
    }
    try {
      if (registeredDirs.has(normalized)) {
        // info 已注册遗留：先注销链接工作树，失败回退直接删除
        await runGit(mainRoot, ['worktree', 'remove', '--force', dir]).catch(async () => {
          await fs.rm(dir, { recursive: true, force: true });
        });
      } else {
        // info 未注册孤儿目录：先校验 git 工作树特征（.git 文件/目录），避免误删用户自建目录
        const hasGitEntry = await fs
          .access(path.join(dir, '.git'))
          .then(() => true)
          .catch(() => false);
        if (!hasGitEntry) {
          // info 命中管理命名但缺少 .git 特征：非本机制产物，保留并告警
          kept.push(dir);
          aiLogger.warn(`[ide-agent] 目录命中管理命名但缺少 .git 特征，跳过清理并保留: ${dir}`);
          continue;
        }
        await fs.rm(dir, { recursive: true, force: true });
      }
      removed.push(dir);
      aiLogger.info(`[ide-agent] 已清理遗留工作树: ${dir}`);
    } catch (error) {
      kept.push(dir);
      aiLogger.warn(
        `[ide-agent] 遗留工作树清理失败: ${dir} ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (removed.length > 0) {
    // info 回退删除会留下悬空管理记录，统一修剪
    await runGit(mainRoot, ['worktree', 'prune']).catch(() => undefined);
    aiLogger.info(`[ide-agent] 遗留工作树清扫完成，共清理 ${removed.length} 个`);
  }
  return { removed, kept };
}
