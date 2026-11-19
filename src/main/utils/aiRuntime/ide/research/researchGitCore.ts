/**
 * Research Git 核心：在干净工作区中创建隔离研究分支，拒绝脏工作区与非仓库目录。
 * 仅使用 git 本地分支操作，不提交、不推送、不改写历史。
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** 分支创建失败原因 */
export type ResearchBranchFailureReason =
  | 'not-a-git-repo'
  | 'worktree-dirty'
  | 'branch-create-failed';

/** 分支创建输入 */
export interface EnsureResearchBranchInput {
  /** 工作目录 */
  workDir: string;
  /** 研究目标（用于生成分支名） */
  goal?: string | null;
  /** 当前时间（毫秒） */
  nowMs?: number;
  /** 分支前缀 */
  prefix?: string;
}

/** 分支创建结果 */
export interface EnsureResearchBranchResult {
  /** 是否成功 */
  ok: boolean;
  /** 研究分支名（失败时为 null） */
  branchName: string | null;
  /** 是否为本次新建 */
  created: boolean;
  /** 失败原因 */
  reason: ResearchBranchFailureReason | null;
  /** 失败说明 */
  message: string | null;
}

/** 默认研究分支前缀 */
const DEFAULT_BRANCH_PREFIX = 'autoresearch/';

/** 分支名最大长度 */
const MAX_BRANCH_NAME_LENGTH = 64;

/** 目标 slug 最大长度 */
const MAX_SLUG_LENGTH = 32;

/** 分支重名重试上限 */
const MAX_BRANCH_ATTEMPTS = 100;

/**
 * 执行本地 git 命令。
 * @param workDir 工作目录
 * @param args git 参数
 * @returns 标准输出（失败为 null）
 */
function runGit(workDir: string, args: readonly string[]): string | null {
  try {
    return execFileSync('git', [...args], {
      cwd: workDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

/**
 * 判断目录是否位于 Git 工作区内。
 * @param workDir 工作目录
 * @returns 是否为 Git 工作区
 */
function isGitRepo(workDir: string): boolean {
  const output = runGit(workDir, ['rev-parse', '--is-inside-work-tree']);
  return output !== null && output.trim() === 'true';
}

/**
 * 读取当前分支名。
 * @param workDir 工作目录
 * @returns 当前分支名（分离头或失败为 null）
 */
function currentBranch(workDir: string): string | null {
  const output = runGit(workDir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  /** 去空白后的分支名 */
  const name = output?.trim() ?? '';
  return name.length > 0 ? name : null;
}

/**
 * 判断工作区是否存在未提交改动。
 * @param workDir 工作目录
 * @returns 是否存在改动
 */
function isWorktreeDirty(workDir: string): boolean {
  const output = runGit(workDir, ['status', '--porcelain', '--untracked-files=all']);
  return output !== null && output.trim().length > 0;
}

/**
 * 判断本地分支是否已存在。
 * @param workDir 工作目录
 * @param branchName 分支名
 * @returns 是否存在
 */
function branchExists(workDir: string, branchName: string): boolean {
  const output = runGit(workDir, ['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`]);
  return output !== null;
}

/**
 * 归一化分支前缀。
 * @param prefix 原始前缀
 * @returns 以 / 结尾的安全前缀
 */
function normalizePrefix(prefix: string | undefined): string {
  /** 统一分隔符后的前缀 */
  const normalized = (prefix ?? DEFAULT_BRANCH_PREFIX).replace(/\\/g, '/').replace(/^\/+/, '');
  // info 含回溯段的前缀回退默认值
  if (normalized.length === 0 || normalized.includes('..')) {
    return DEFAULT_BRANCH_PREFIX;
  }
  return normalized.endsWith('/') ? normalized : `${normalized}/`;
}

/**
 * 将研究目标转为短 slug。
 * @param goal 研究目标
 * @returns 安全 slug
 */
function slugifyGoal(goal: string | null | undefined): string {
  /** 归一化后的 slug */
  const slug = (goal ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH);
  return slug.length > 0 ? slug : 'session';
}

/**
 * 生成 UTC 日期戳。
 * @param nowMs 当前时间
 * @returns YYYYMMDD
 */
function dateStamp(nowMs: number): string {
  /** 当前日期 */
  const date = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  /** 年份 */
  const year = String(date.getUTCFullYear());
  /** 月份 */
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  /** 日期 */
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

/**
 * 分配未被占用的研究分支名。
 * @param workDir 工作目录
 * @param prefix 分支前缀
 * @param goal 研究目标
 * @param nowMs 当前时间
 * @returns 分支名（无法分配时为 null）
 */
function allocateBranchName(workDir: string, prefix: string, goal: string | null | undefined, nowMs: number): string | null {
  /** 基础分支名 */
  const baseName = `${prefix}${slugifyGoal(goal)}-${dateStamp(nowMs)}`.slice(0, MAX_BRANCH_NAME_LENGTH);
  for (let attempt = 1; attempt <= MAX_BRANCH_ATTEMPTS; attempt += 1) {
    /** 候选分支名 */
    const candidate = attempt === 1 ? baseName : `${baseName}-${attempt}`;
    if (!branchExists(workDir, candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * 确保工作区位于隔离研究分支上。
 * @param input 分支创建输入
 * @returns 分支创建结果
 */
export function ensureResearchBranch(input: EnsureResearchBranchInput): EnsureResearchBranchResult {
  /** 工作目录绝对路径 */
  const workDir = path.resolve(input.workDir);
  if (!isGitRepo(workDir)) {
    return { ok: false, branchName: null, created: false, reason: 'not-a-git-repo', message: '当前目录不是 Git 工作区' };
  }
  /** 归一化分支前缀 */
  const prefix = normalizePrefix(input.prefix);
  /** 当前分支 */
  const branch = currentBranch(workDir);
  // info 已在研究分支上直接复用
  if (branch && branch.startsWith(prefix)) {
    return { ok: true, branchName: branch, created: false, reason: null, message: null };
  }
  // info 脏工作区不创建新分支，避免带走未提交改动
  if (isWorktreeDirty(workDir)) {
    return {
      ok: false,
      branchName: null,
      created: false,
      reason: 'worktree-dirty',
      message: '工作区存在未提交改动，无法创建研究分支',
    };
  }
  /** 当前时间 */
  const nowMs = input.nowMs ?? Date.now();
  /** 目标分支名 */
  const branchName = allocateBranchName(workDir, prefix, input.goal, nowMs);
  if (!branchName) {
    return { ok: false, branchName: null, created: false, reason: 'branch-create-failed', message: '无法分配研究分支名' };
  }
  const created = runGit(workDir, ['checkout', '-b', branchName]);
  if (created === null) {
    return {
      ok: false,
      branchName: null,
      created: false,
      reason: 'branch-create-failed',
      message: '创建研究分支失败',
    };
  }
  return { ok: true, branchName, created: true, reason: null, message: null };
}
