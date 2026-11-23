/**
 * Git 工作树后端支撑函数
 *
 * 职责：封装基线解析、分支校验、改动采集与应用、位置发现等纯 git 操作，
 * 供后端主流程复用。
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { WorktreeLocation } from './backend';
import { isGitRepository, runGit } from './worktreeGit';

/** 源工作区未提交改动 */
export interface SourceChanges {
  /** 已跟踪改动的二进制 patch */
  patch: string;
  /** 未跟踪文件相对路径 */
  untracked: string[];
}

/**
 * 采集源工作区未提交改动
 *
 * @param sourceCwd 源工作区
 * @returns 已跟踪 patch 与未跟踪文件
 */
export async function captureSourceChanges(sourceCwd: string): Promise<SourceChanges> {
  const patch = await runGit(sourceCwd, ['diff', '--binary', 'HEAD']);
  const raw = await runGit(sourceCwd, ['ls-files', '--others', '--exclude-standard', '-z']);
  return { patch, untracked: raw.split('\0').filter(Boolean) };
}

/**
 * 将未提交改动应用到工作树
 *
 * @param worktreeDir 工作树目录
 * @param sourceCwd 源工作区
 * @param changes 改动
 */
export async function applyChanges(
  worktreeDir: string,
  sourceCwd: string,
  changes: SourceChanges,
): Promise<void> {
  if (changes.patch.trim().length > 0) {
    const patchFile = path.join(os.tmpdir(), `yuna-wt-${randomUUID()}.patch`);
    await fs.writeFile(patchFile, changes.patch, 'utf8');
    try {
      await runGit(worktreeDir, ['apply', '--whitespace=nowarn', '--binary', patchFile]);
    } finally {
      await fs.rm(patchFile, { force: true }).catch(() => undefined);
    }
  }
  for (const relative of changes.untracked) {
    const from = path.join(sourceCwd, relative);
    const to = path.join(worktreeDir, relative);
    const stat = await fs.stat(from).catch(() => null);
    if (!stat?.isFile()) continue;
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(from, to);
  }
}

/**
 * 解析基线提交
 *
 * @param cwd 仓库目录
 * @param requested 请求基线；空值时取 HEAD
 * @returns 提交哈希
 */
export async function resolveBaseCommit(cwd: string, requested: string): Promise<string> {
  const base = requested.trim() || (await runGit(cwd, ['rev-parse', 'HEAD'])).trim();
  if (!base) throw new Error('无法解析基线提交');
  await runGit(cwd, ['cat-file', '-e', `${base}^{commit}`]);
  return base;
}

/**
 * 校验分支名
 *
 * @param branch 分支名
 */
export function validateBranch(branch: string): void {
  if (
    !branch ||
    branch.startsWith('-') ||
    branch.endsWith('/') ||
    branch.includes('..') ||
    !/^[^\s~^:?*[\\]+$/.test(branch)
  ) {
    throw new Error(`非法分支名：${branch}`);
  }
}

/**
 * 分支是否已存在
 *
 * @param cwd 仓库目录
 * @param branch 分支名
 * @returns 存在时为 true
 */
export async function branchExists(cwd: string, branch: string): Promise<boolean> {
  try {
    await runGit(cwd, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
}

/**
 * 读取分支指向提交
 *
 * @param cwd 源仓库
 * @param branch 分支名
 * @returns 提交哈希；不存在时为 null
 */
export async function readBranchTip(cwd: string, branch: string): Promise<string | null> {
  try {
    const tip = (await runGit(cwd, ['rev-parse', '--verify', `refs/heads/${branch}`])).trim();
    return tip || null;
  } catch {
    return null;
  }
}

/**
 * 将独立克隆的分支推回源仓库
 *
 * @param checkoutDir 检出目录
 * @param sourceCwd 源仓库
 * @param branch 分支名
 */
export async function pushBranch(checkoutDir: string, sourceCwd: string, branch: string): Promise<void> {
  const ref = `refs/heads/${branch}`;
  await runGit(checkoutDir, ['push', sourceCwd, `${ref}:${ref}`]);
}

/**
 * 列出工作区相关检出位置
 *
 * @param cwd 工作区目录
 * @returns 检出位置
 */
export async function listLocations(cwd: string): Promise<WorktreeLocation[]> {
  if (!(await isGitRepository(cwd))) return [];
  const source = (await runGit(cwd, ['rev-parse', '--show-toplevel'])).trim();
  const porcelain = await runGit(cwd, ['worktree', 'list', '--porcelain']);
  const locations: WorktreeLocation[] = [];
  for (const block of porcelain.split(/\r?\n\r?\n/)) {
    const root = /^worktree (.+)$/m.exec(block)?.[1];
    if (root) locations.push({ root: path.resolve(root), source });
  }
  return locations;
}

/**
 * 目录或文件是否存在
 *
 * @param target 目标路径
 * @returns 存在时为 true
 */
export async function pathExists(target: string): Promise<boolean> {
  return fs
    .access(target)
    .then(() => true)
    .catch(() => false);
}

/**
 * 生成短指纹
 *
 * @param value 原始文本
 * @returns 8 位十六进制摘要
 */
export function shortHash(value: string): string {
  return createHash('sha1').update(value).digest('hex').slice(0, 8);
}

/**
 * 提取错误消息
 *
 * @param error 未知错误
 * @returns 文本
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
