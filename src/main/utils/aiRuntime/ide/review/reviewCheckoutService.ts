/**
 * reviewCheckoutService — 外部 checkout / PR 只读临时 checkout（IO 层）。
 *
 * PR 审查先克隆到临时目录并检出 PR head，只执行只读 git 命令；
 * 审查结束清理临时目录，清理失败不影响主流程。
 */

import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { buildRepositoryInstruction, type ReviewPrRef } from './reviewTargetCore';

const execFileAsync = promisify(execFile);

/** git 命令超时（毫秒） */
const GIT_TIMEOUT_MS = 120_000;

/** git 输出缓冲上限（字节） */
const GIT_MAX_BUFFER = 32 * 1024 * 1024;

/** 只读 git 执行器 */
export interface ReviewGitRunner {
  /** 执行 git 命令并返回标准输出 */
  run(args: string[]): Promise<string>;
}

/** checkout 相关 IO 依赖（测试可替换） */
export interface ReviewCheckoutDeps {
  /** 只读 git 执行器 */
  git: ReviewGitRunner;
  /** 创建临时目录 */
  makeTempDir: (prefix: string) => Promise<string>;
  /** 删除临时目录（失败可抛） */
  removeTempDir: (dir: string) => Promise<void>;
  /** 目录存在性判断 */
  isDirectory: (target: string) => Promise<boolean>;
  /** 用户主目录 */
  homeDir: () => string;
}

/** 默认依赖：真实 git 与文件系统 */
export const defaultReviewCheckoutDeps: ReviewCheckoutDeps = {
  git: {
    async run(args) {
      const { stdout } = await execFileAsync('git', args, {
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: GIT_MAX_BUFFER,
        windowsHide: true,
        // info 禁用交互式凭据提示：无凭据时快速失败，避免审查流程挂起
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      });
      return stdout;
    },
  },
  makeTempDir: (prefix) => mkdtemp(path.join(tmpdir(), `${prefix}-`)),
  removeTempDir: (dir) => rm(dir, { recursive: true, force: true }),
  isDirectory: async (target) => (await stat(target)).isDirectory(),
  homeDir: () => homedir(),
};

/** 已准备的审查 checkout */
export interface PreparedReviewCheckout {
  /** 审查根目录（绝对路径） */
  root: string;
  /** PR 基准提交 SHA；外部 checkout 为 undefined */
  baseSha?: string;
  /** 传给审查模型的仓库定位指令 */
  repositoryInstruction: string;
  /** 清理临时目录（幂等；失败不影响主流程） */
  dispose: () => Promise<void>;
}

/** PR 临时 checkout 输入 */
export interface PreparePrCheckoutInput {
  /** PR 引用 */
  ref: ReviewPrRef;
  /** IO 依赖（缺省使用真实实现） */
  deps?: ReviewCheckoutDeps;
}

/** 仓库是否为 GitLab 实例（按 host 含 gitlab 判定；其余 host 按 GitHub 处理） */
function isGitlabRepo(repo: string): boolean {
  const first = (repo.split('/')[0] ?? '').toLowerCase();
  return first === 'gitlab.com' || first.includes('gitlab');
}

/**
 * 构造克隆地址：无 host 前缀按 GitHub 处理，带 host 前缀原样拼接。
 * @param repo 仓库引用
 * @returns HTTPS 克隆地址
 */
export function buildReviewCloneUrl(repo: string): string {
  const first = repo.split('/')[0] ?? '';
  if (first.includes('.')) {
    return `https://${repo}.git`;
  }
  return `https://github.com/${repo}.git`;
}

/**
 * 构造 PR/MR head 引用路径。
 * @param ref PR 引用
 * @returns git ref 全名
 */
export function buildReviewHeadRef(ref: ReviewPrRef): string {
  return isGitlabRepo(ref.repo)
    ? `refs/merge-requests/${ref.number}/head`
    : `refs/pull/${ref.number}/head`;
}

/**
 * 准备 PR 只读临时 checkout：克隆默认分支、取 PR head、检出并解析基准提交。
 * @param input 准备输入
 * @returns 已准备 checkout（含清理函数）
 */
export async function preparePrCheckout(input: PreparePrCheckoutInput): Promise<PreparedReviewCheckout> {
  const deps = input.deps ?? defaultReviewCheckoutDeps;
  const root = await deps.makeTempDir('yuna-review-pr');
  let disposed = false;
  const dispose = async (): Promise<void> => {
    if (disposed) {
      return;
    }
    disposed = true;
    try {
      await deps.removeTempDir(root);
    } catch {
      // info 清理失败不影响主流程（临时目录由系统回收）
    }
  };
  try {
    await deps.git.run(['clone', '--quiet', '--no-checkout', '--', buildReviewCloneUrl(input.ref.repo), root]);
    await deps.git.run(['-C', root, 'fetch', '--quiet', 'origin', buildReviewHeadRef(input.ref)]);
    await deps.git.run(['-C', root, 'checkout', '--quiet', '--detach', 'FETCH_HEAD']);
    let baseSha = '';
    try {
      baseSha = (await deps.git.run(['-C', root, 'merge-base', 'origin/HEAD', 'HEAD'])).trim();
    } catch {
      // info 部分服务器未设置 origin/HEAD：回退到默认分支提示
      baseSha = '';
    }
    if (!baseSha) {
      baseSha = (await deps.git.run(['-C', root, 'rev-parse', 'origin/HEAD'])).trim();
    }
    if (!/^[0-9a-f]{7,40}$/i.test(baseSha)) {
      throw new Error('无法解析 PR 基准提交');
    }
    return {
      root,
      baseSha,
      repositoryInstruction: buildRepositoryInstruction({ root, pr: input.ref }),
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

/** 外部 checkout 解析输入 */
export interface ResolveExternalCheckoutInput {
  /** 用户提供的目录（可含 `~`、相对路径） */
  dir: string;
  /** 会话工作区根 */
  sessionCwd: string;
  /** IO 依赖（缺省使用真实实现） */
  deps?: ReviewCheckoutDeps;
}

/** 把 `~` 前缀展开为用户主目录 */
function expandHome(dir: string, home: string): string {
  if (dir === '~') {
    return home;
  }
  if (dir.startsWith('~/') || dir.startsWith('~\\')) {
    return path.join(home, dir.slice(2));
  }
  return dir;
}

/**
 * 解析外部 checkout：校验目录与 git 仓库，返回只读审查根与定位指令。
 * @param input 解析输入
 * @returns 已准备 checkout（清理为空操作）
 */
export async function resolveExternalCheckout(
  input: ResolveExternalCheckoutInput,
): Promise<PreparedReviewCheckout> {
  const deps = input.deps ?? defaultReviewCheckoutDeps;
  const expanded = expandHome(input.dir, deps.homeDir());
  const root = path.resolve(input.sessionCwd, expanded);
  const isDir = await deps.isDirectory(root).catch(() => false);
  if (!isDir) {
    throw new Error(`审查目录不存在或不是目录：${root}`);
  }
  const inside = (await deps.git.run(['-C', root, 'rev-parse', '--is-inside-work-tree'])).trim();
  if (inside !== 'true') {
    throw new Error(`审查目录不是 git 仓库：${root}`);
  }
  return {
    root,
    repositoryInstruction: buildRepositoryInstruction({ root }),
    dispose: async () => undefined,
  };
}
