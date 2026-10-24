/**
 * 临时 git 仓库夹具
 *
 * 口径：
 * - 在系统临时目录创建独立仓库，隔离本仓库工作区；
 * - 固定作者与提交时间，保证提交、diff 可复现；
 * - 提供提交、分支、patch 应用与工作区状态查询，供工作树隔离等测试复用。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** 夹具选项 */
export interface TempGitRepoOptions {
  /** 临时目录前缀 */
  prefix?: string;
  /** 初始分支名（缺省 main） */
  branch?: string;
}

/** 临时 git 仓库 */
export interface TempGitRepo {
  /** 仓库根目录 */
  dir: string;
  /** 执行 git 命令（返回标准输出） */
  run(args: readonly string[]): string;
  /** 写文件（自动建目录） */
  write(relativePath: string, content: string): void;
  /** 读文件 */
  read(relativePath: string): string;
  /** 暂存并提交全部改动 */
  commit(message: string): string;
  /** 创建并切换分支 */
  createBranch(name: string): void;
  /** 当前分支名 */
  currentBranch(): string;
  /** 应用 unified diff */
  applyPatch(patch: string): void;
  /** 工作区状态（porcelain） */
  status(): string;
  /** 删除临时目录 */
  cleanup(): void;
}

/** 固定提交身份与环境，避免依赖全局配置 */
const GIT_ENV: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.com',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.com',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  GIT_CONFIG_NOSYSTEM: '1',
};

/**
 * 创建临时 git 仓库
 *
 * @param options 夹具选项
 * @returns 仓库操作句柄
 */
export function createTempGitRepo(options: TempGitRepoOptions = {}): TempGitRepo {
  const dir = mkdtempSync(path.join(tmpdir(), options.prefix ?? 'temp-git-'));
  const env = { ...process.env, ...GIT_ENV };
  const run = (args: readonly string[]): string =>
    execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  const branch = options.branch ?? 'main';
  run(['init', '-b', branch]);
  run(['config', 'core.autocrlf', 'false']);

  const write = (relativePath: string, content: string): void => {
    const target = path.join(dir, relativePath);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, 'utf8');
  };

  const commit = (message: string): string => {
    run(['add', '-A']);
    run(['commit', '-m', message]);
    return run(['rev-parse', 'HEAD']).trim();
  };

  return {
    dir,
    run,
    write,
    read: (relativePath) => readFileSync(path.join(dir, relativePath), 'utf8'),
    commit,
    createBranch: (name) => {
      run(['checkout', '-b', name]);
    },
    currentBranch: () => run(['rev-parse', '--abbrev-ref', 'HEAD']).trim(),
    applyPatch: (patch) => {
      const file = path.join(dir, '.fixture.patch');
      writeFileSync(file, patch, 'utf8');
      try {
        run(['apply', '--whitespace=nowarn', file]);
      } finally {
        rmSync(file, { force: true });
      }
    },
    status: () => run(['status', '--porcelain']),
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    },
  };
}
