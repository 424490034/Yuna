/**
 * OVNFS 工作树后端
 *
 * 职责：以 OVNFS 检出实现工作树后端；检出身份与来源写入记录，
 * 移除时按记录注销检出，分支有提交时先推回来源仓库。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { checkoutStem, removeCheckout, type OvnfsClient } from '../ovnfs/checkouts';
import type { ManagedWorktree, WorktreeBackend } from './backend';
import { readOvnfsRecords, writeOvnfsRecord, type OvnfsRecord } from './ovnfsRecords';
import { isGitRepository, runGit } from './worktreeGit';

/** OVNFS 后端选项 */
export interface OvnfsWorktreeBackendOptions {
  /** 检出客户端 */
  client: OvnfsClient;
  /** 记录目录 */
  recordsDir: string;
  /** 记录中的命令标识，缺省 in-process */
  command?: string;
  /** 进程内检出根，写入记录供清扫回退 */
  checkoutBaseDir?: string;
}

/**
 * 创建 OVNFS 工作树后端
 *
 * @param options 后端选项
 * @returns 工作树后端
 */
export function createOvnfsWorktreeBackend(options: OvnfsWorktreeBackendOptions): WorktreeBackend {
  const command = options.command ?? 'in-process';

  return {
    async create(start) {
      const sourceCwd = path.resolve(start.sourceCwd);
      if (!(await isGitRepository(sourceCwd))) {
        throw new Error(`不是 git 仓库：${sourceCwd}`);
      }
      const repoRoot = (await runGit(sourceCwd, ['rev-parse', '--show-toplevel'])).trim() || sourceCwd;
      const name = checkoutName(start.branch, repoRoot);
      const reply = await options.client.newCheckout({
        dir: repoRoot,
        name,
        ...(start.keptChanges ? {} : { rev: start.baseCommit }),
      });
      const root = await fs.realpath(reply.checkout.path);
      try {
        if (start.keptChanges) await runGit(root, ['checkout', '-b', start.branch]);
        else await runGit(root, ['checkout', '-b', start.branch, reply.checkout.base || start.baseCommit]);
      } catch (error) {
        await removeCheckout(options.client, name).catch(() => undefined);
        throw error;
      }
      const record: OvnfsRecord = {
        command,
        checkout: name,
        created: reply.checkout.created,
        root,
        source: repoRoot,
        ...(options.checkoutBaseDir ? { base: path.resolve(options.checkoutBaseDir) } : {}),
      };
      await writeOvnfsRecord(record, { recordsDir: options.recordsDir });
      return {
        path: root,
        branch: start.branch,
        sourceCwd,
        baseCommit: start.baseCommit,
        keptChanges: start.keptChanges,
        ovnfs: {
          command,
          checkout: name,
          created: reply.checkout.created,
          ...(record.base ? { base: record.base } : {}),
        },
      };
    },

    async inspect(worktree) {
      const checkoutPresent = await pathExists(path.join(worktree.path, '.git'));
      const sourcePresent = await isGitRepository(worktree.sourceCwd);
      return {
        checkoutPresent,
        sourcePresent,
        branchTip: await readBranchTip(worktree.sourceCwd, worktree.branch),
      };
    },

    async remove(worktree, moved) {
      const identity = worktree.ovnfs;
      if (!identity) throw new Error(`不属于 OVNFS 后端的工作树：${worktree.path}`);
      const records = await readOvnfsRecords({ recordsDir: options.recordsDir });
      const record = records.find(
        (item) =>
          item.command === identity.command &&
          item.checkout === identity.checkout &&
          item.created === identity.created,
      );
      if (!record) throw new Error(`缺少 OVNFS 检出记录：${worktree.path}`);
      if (moved) await pushBranch(worktree.path, record.source, worktree.branch);
      await removeCheckout(options.client, record.checkout, { keepCommits: false });
      await writeOvnfsRecord({ ...record, removed: true }, { recordsDir: options.recordsDir });
    },

    managed() {
      return managedRecords(options);
    },

    async locations() {
      const records = await readOvnfsRecords({ recordsDir: options.recordsDir });
      return records.map((record) => ({
        root: record.root,
        source: record.source,
        removed: record.removed === true,
      }));
    },
  };
}

/**
 * 列出受管理 OVNFS 记录
 *
 * @param options 后端选项
 * @returns 受管理条目
 */
async function managedRecords(options: OvnfsWorktreeBackendOptions): Promise<ManagedWorktree[]> {
  const records = await readOvnfsRecords({ recordsDir: options.recordsDir });
  const entries: ManagedWorktree[] = [];
  for (const record of records) {
    if (record.removed === true) continue;
    const sourcePresent = await pathExists(record.source);
    entries.push({
      path: record.root,
      kind: 'ovnfs',
      parentRepo: record.source,
      ...(sourcePresent ? {} : { orphanReason: '来源仓库缺失' }),
      remove: () => removeRecord(options, record),
    });
  }
  return entries;
}

/**
 * 移除单条记录对应检出
 *
 * @param options 后端选项
 * @param record 检出记录
 */
async function removeRecord(options: OvnfsWorktreeBackendOptions, record: OvnfsRecord): Promise<void> {
  await removeCheckout(options.client, record.checkout, { keepCommits: true });
  await writeOvnfsRecord({ ...record, removed: true }, { recordsDir: options.recordsDir });
}

/**
 * 生成检出名
 *
 * @param branch 分支名
 * @param repoRoot 来源仓库根
 * @returns 合法检出名
 */
function checkoutName(branch: string, repoRoot: string): string {
  const stem = checkoutStem(branch, 56) || 'wt';
  return `${stem}-${createHash('sha1').update(repoRoot).digest('hex').slice(0, 7)}`;
}

/**
 * 读取分支指向提交
 *
 * @param cwd 源仓库
 * @param branch 分支名
 * @returns 提交哈希；不存在时为 null
 */
async function readBranchTip(cwd: string, branch: string): Promise<string | null> {
  try {
    const tip = (await runGit(cwd, ['rev-parse', '--verify', `refs/heads/${branch}`])).trim();
    return tip || null;
  } catch {
    return null;
  }
}

/**
 * 将检出分支推回来源仓库
 *
 * @param checkoutDir 检出目录
 * @param source 来源仓库
 * @param branch 分支名
 */
async function pushBranch(checkoutDir: string, source: string, branch: string): Promise<void> {
  const ref = `refs/heads/${branch}`;
  await runGit(checkoutDir, ['push', source, `${ref}:${ref}`]);
}

/**
 * 路径是否存在
 *
 * @param target 目标路径
 * @returns 存在时为 true
 */
async function pathExists(target: string): Promise<boolean> {
  return fs
    .access(target)
    .then(() => true)
    .catch(() => false);
}
