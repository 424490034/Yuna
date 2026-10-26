/**
 * 工作树隔离基线
 *
 * 隔离创建时记录各仓库基线（HEAD 快照）；收尾以「基线树 → 当前树」差异判定本次会话变更范围，
 * patch 生成与分支合回只携带基线之后的变化。
 */
import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveGitCommonDir, runGit } from './worktreeGit';

/** 单仓库基线 */
export interface RepoBaseline {
  /** 基线 HEAD 提交 */
  headCommit: string;
}

/** 工作树隔离基线（根仓库 + 隔离内嵌套仓库） */
export interface WorktreeBaseline {
  /** 根仓库基线 */
  root: RepoBaseline;
  /** 嵌套仓库基线（relativePath 相对隔离根，正斜杠分隔） */
  nested: Array<{ relativePath: string; baseline: RepoBaseline }>;
}

/** git 空树对象（隔离内新建嵌套仓无基线时，以空树为差减起点） */
export const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** 遍历时跳过的目录名 */
const SKIP_DIR_NAMES = new Set(['node_modules', '.git']);

/**
 * 发现 root 下的嵌套仓库（子目录含 .git 且独立管理）
 *
 * 跳过 node_modules、被主仓跟踪为 gitlink 的子模块，以及自身仓库的树内链接工作树
 * （其 git 公共目录属于 ownCommonDirs 之一，非独立仓库）。
 *
 * @param input.root 遍历根
 * @param input.ownCommonDirs 自身仓库公共 git 目录集合
 * @returns 嵌套仓库相对路径列表（正斜杠分隔）
 */
export async function discoverNestedRepos(input: {
  root: string;
  ownCommonDirs: ReadonlySet<string>;
}): Promise<string[]> {
  const { root, ownCommonDirs } = input;
  // 被跟踪为 160000 gitlink 的子模块不算嵌套仓库
  const submodulePaths = new Set(
    (await runGit(root, ['ls-files', '-s']))
      .split('\n')
      .filter((line) => line.startsWith('160000'))
      .map((line) => line.split('\t')[1]?.trim() ?? ''),
  );
  const result: string[] = [];

  /**
   * 深度优先遍历目录
   *
   * @param dir 当前目录
   */
  const walk = async (dir: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      // info 目录不可读（权限/竞态删除）时跳过
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || SKIP_DIR_NAMES.has(entry.name)) {
        continue;
      }
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      const hasGitEntry = await fs
        .access(path.join(full, '.git'))
        .then(() => true)
        .catch(() => false);
      if (hasGitEntry && !submodulePaths.has(rel)) {
        // info 树内链接工作树：公共目录属于自身仓库，跳过且不深入
        const commonDir = await resolveGitCommonDir(full);
        if (commonDir && ownCommonDirs.has(commonDir)) {
          continue;
        }
        result.push(rel);
        // info 嵌套仓库自管内部树，不深入遍历
        continue;
      }
      await walk(full);
    }
  };
  await walk(root);
  return result;
}

/**
 * 采集单仓库基线（HEAD 快照）
 *
 * 链接工作树创建时为 HEAD 干净检出，基线即 HEAD 快照；
 * 基线之后的提交与未提交改动均视为会话变更。
 *
 * @param repoDir 仓库目录
 * @returns 仓库基线
 */
async function captureRepoBaseline(repoDir: string): Promise<RepoBaseline> {
  const headCommit = (await runGit(repoDir, ['rev-parse', 'HEAD'])).trim();
  return { headCommit };
}

/**
 * 采集隔离基线（根仓库 + 隔离内嵌套仓库）
 *
 * @param input.isolationDir 隔离工作树目录
 * @param input.ownCommonDirs 自身仓库公共 git 目录集合
 * @returns 隔离基线
 */
export async function captureWorktreeBaseline(input: {
  isolationDir: string;
  ownCommonDirs: ReadonlySet<string>;
}): Promise<WorktreeBaseline> {
  const { isolationDir, ownCommonDirs } = input;
  const [root, nestedPaths] = await Promise.all([
    captureRepoBaseline(isolationDir),
    discoverNestedRepos({ root: isolationDir, ownCommonDirs }),
  ]);
  const nested = await Promise.all(
    nestedPaths.map(async (relativePath) => ({
      relativePath,
      baseline: await captureRepoBaseline(path.join(isolationDir, relativePath)),
    })),
  );
  return { root, nested };
}

/**
 * 采集仓库相对基线的变更 patch
 *
 * 暂存全部改动（可排除嵌套仓库目录）后，以「基线树 → 当前树」生成二进制差异，
 * 覆盖基线之后的提交与未提交改动。
 *
 * @param input.repoDir 仓库目录
 * @param input.baselineHead 基线 HEAD 提交（无基线时传空树对象）
 * @param input.excludePaths 暂存时排除的相对路径（嵌套仓库目录）
 * @returns patch 文本（无变更时为空串）
 */
export async function captureRepoDeltaPatch(input: {
  repoDir: string;
  baselineHead: string;
  excludePaths: readonly string[];
}): Promise<string> {
  const { repoDir, baselineHead, excludePaths } = input;
  // info 嵌套仓库目录自带 .git，整目录排除避免 embedded gitlink 污染根仓索引
  const pathspecs = ['.', ...excludePaths.map((rel) => `:(exclude)${rel}`)];
  await runGit(repoDir, ['add', '-A', '--', ...pathspecs]);
  const currentTree = (await runGit(repoDir, ['write-tree'])).trim();
  return runGit(repoDir, ['diff', '--binary', '--full-index', `${baselineHead}^{tree}`, currentTree]);
}
