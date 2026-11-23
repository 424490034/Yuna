/**
 * 受管理 git 工作树发现与移除
 *
 * 职责：扫描工作树管理目录，区分链接检出、任务隔离、空目录与残留，
 * 并优先用父仓库的 worktree remove 注销条目，失败时回退直接删除。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ManagedWorktree } from './backend';
import { OVNFS_RECORD_DIR } from './ovnfsRecords';
import { runGit } from './worktreeGit';

/** 任务隔离目录的所有者标记文件名 */
export const ISOLATION_OWNER_FILE = '.yuna-isolation-owner.json';

/** 任务隔离的挂载子目录 */
const TASK_ISOLATION_MOUNT_DIRS = ['m', 'merged'] as const;

/** 磁盘条目分类，不含 ovnfs */
type DiskKind = Exclude<ManagedWorktree['kind'], 'ovnfs'>;

/** 磁盘扫描条目 */
interface DiskEntry {
  /** 条目路径 */
  path: string;
  /** 分类 */
  kind: DiskKind;
  /** 父仓库根 */
  parentRepo?: string;
  /** 分支名 */
  branch?: string;
  /** 不健康原因 */
  orphanReason?: string;
}

/**
 * 发现管理目录内的全部条目
 *
 * @param baseDir 工作树管理目录
 * @returns 受管理条目
 */
export async function managedGitWorktrees(baseDir: string): Promise<ManagedWorktree[]> {
  const entries = await scanWorktrees(baseDir);
  return entries.map((entry) => ({ ...entry, remove: () => removeEntry(entry) }));
}

/**
 * 移除单个条目
 *
 * @param entry 磁盘条目
 */
async function removeEntry(entry: DiskEntry): Promise<void> {
  if (entry.kind === 'pr-checkout' && entry.parentRepo && !entry.orphanReason) {
    try {
      await runGit(entry.parentRepo, ['worktree', 'remove', '--force', entry.path]);
      return;
    } catch {
      // info 父仓库拒绝注销：回退删除目录并由后续 prune 清理登记
    }
  }
  await fs.rm(entry.path, { recursive: true, force: true });
  if (entry.parentRepo) await runGit(entry.parentRepo, ['worktree', 'prune']).catch(() => undefined);
}

/**
 * 扫描管理目录
 *
 * @param baseDir 工作树管理目录
 * @returns 磁盘条目
 */
async function scanWorktrees(baseDir: string): Promise<DiskEntry[]> {
  let topLevel: string[];
  try {
    topLevel = await fs.readdir(baseDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const entries: DiskEntry[] = [];
  for (const name of topLevel) {
    if (name === OVNFS_RECORD_DIR) continue;
    const dir = path.join(baseDir, name);
    const stat = await fs.stat(dir).catch(() => null);
    if (!stat?.isDirectory()) continue;
    const direct = await classifyDir(dir);
    if (direct) {
      entries.push(direct);
      continue;
    }
    // info 兼容旧式嵌套：管理目录/<项目>/<分支或任务>
    const children = await fs.readdir(dir).catch(() => [] as string[]);
    let nested = 0;
    for (const child of children) {
      const childDir = path.join(dir, child);
      const childStat = await fs.stat(childDir).catch(() => null);
      if (!childStat?.isDirectory()) continue;
      const classified = await classifyDir(childDir);
      if (classified) {
        entries.push(classified);
        nested += 1;
      }
    }
    if (nested === 0) {
      entries.push({
        path: dir,
        kind: children.length === 0 ? 'empty' : 'stray',
        orphanReason: children.length === 0 ? '空目录' : '无可识别的工作树内容',
      });
    }
  }
  return entries;
}

/**
 * 分类单个目录
 *
 * @param dir 目录
 * @returns 分类结果；非工作树目录返回 null
 */
async function classifyDir(dir: string): Promise<DiskEntry | null> {
  const gitEntry = path.join(dir, '.git');
  const gitStat = await fs.stat(gitEntry).catch(() => null);
  if (gitStat?.isFile()) return classifyPrCheckout(dir, gitEntry);
  // info 隔离目录由所有者标记或挂载子目录识别
  const hasOwner = await fs
    .access(path.join(dir, ISOLATION_OWNER_FILE))
    .then(() => true)
    .catch(() => false);
  const hasMount = await hasMountDir(dir);
  if (!hasOwner && !hasMount) return null;
  const live = await hasLiveOwner(dir);
  return {
    path: dir,
    kind: 'task-isolation',
    orphanReason: live ? undefined : '任务隔离残留（无活跃任务持有）',
  };
}

/**
 * 是否存在隔离挂载子目录
 *
 * @param dir 目录
 * @returns 存在任一挂载目录时为 true
 */
async function hasMountDir(dir: string): Promise<boolean> {
  for (const mount of TASK_ISOLATION_MOUNT_DIRS) {
    const stat = await fs.stat(path.join(dir, mount)).catch(() => null);
    if (stat?.isDirectory()) return true;
  }
  return false;
}

/**
 * 所有者标记是否指向存活进程
 *
 * @param dir 隔离目录
 * @returns 存活时为 true
 */
async function hasLiveOwner(dir: string): Promise<boolean> {
  const raw = await fs.readFile(path.join(dir, ISOLATION_OWNER_FILE), 'utf8').catch(() => undefined);
  if (raw === undefined) return false;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return false;
    const pid = (value as { pid?: unknown }).pid;
    if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * 分类链接检出
 *
 * @param dir 检出目录
 * @param gitEntry .git 文件
 * @returns 分类结果
 */
async function classifyPrCheckout(dir: string, gitEntry: string): Promise<DiskEntry> {
  const contents = await fs.readFile(gitEntry, 'utf8').catch((error: NodeJS.ErrnoException) => {
    return `error:${error.message}`;
  });
  if (contents.startsWith('error:')) {
    return { path: dir, kind: 'pr-checkout', orphanReason: '无法读取 .git 文件' };
  }
  const match = /^gitdir:\s*(.+?)\s*$/m.exec(contents);
  const parentGitDir = match?.[1];
  if (!parentGitDir) {
    return { path: dir, kind: 'pr-checkout', orphanReason: '缺少 gitdir 行' };
  }
  const parentRepo = path.dirname(path.dirname(path.dirname(parentGitDir)));
  const branch = await readWorktreeBranch(path.join(parentGitDir, 'HEAD'));
  const gitDirStat = await fs.stat(parentGitDir).catch(() => null);
  if (!gitDirStat?.isDirectory()) {
    return {
      path: dir,
      kind: 'pr-checkout',
      parentRepo,
      branch,
      orphanReason: '父仓库不再登记该工作树',
    };
  }
  const repoStat = await fs.stat(parentRepo).catch(() => null);
  if (!repoStat?.isDirectory()) {
    return { path: dir, kind: 'pr-checkout', parentRepo, branch, orphanReason: '父仓库缺失' };
  }
  return { path: dir, kind: 'pr-checkout', parentRepo, branch };
}

/**
 * 读取工作树分支
 *
 * @param headFile 工作树 HEAD 文件
 * @returns 分支名；分离头或不合法时 undefined
 */
async function readWorktreeBranch(headFile: string): Promise<string | undefined> {
  const head = await fs.readFile(headFile, 'utf8').catch(() => undefined);
  if (head === undefined) return undefined;
  const match = /^ref:\s*refs\/heads\/(.+)$/.exec(head.trim());
  return match?.[1];
}
