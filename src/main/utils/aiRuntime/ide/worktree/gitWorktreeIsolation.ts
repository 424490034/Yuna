/**
 * Git 工作树隔离（子任务并行隔离）
 *
 * 生命周期：prepare（git worktree add）→ 子任务运行 → finalize（采集 patch / 建分支）→ 清理。
 * 失败时默认保留工作树供排查；非 git 仓库返回明确原因，不做伪隔离。
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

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
  /** 准备隔离工作树 */
  prepare(taskId: string): Promise<WorktreePrepareResult>;
  /** 收尾（成功合入并清理；失败保留） */
  finalize(input: { dir: string; taskId: string; success: boolean }): Promise<WorktreeFinalizeResult>;
}

/** 执行 git 命令 */
async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], {
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return stdout;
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
  const baseDir = options.baseDir ?? path.join(path.dirname(mainRoot), '.yuna-worktrees');

  return {
    async prepare(taskId) {
      try {
        // info 非 git 仓库不做伪隔离
        await git(mainRoot, ['rev-parse', '--git-dir']);
      } catch {
        return { ok: false, reason: 'not-git-repo' };
      }
      const dir = path.join(baseDir, `${sanitize(taskId)}-${shortHash(taskId)}`);
      try {
        await fs.mkdir(baseDir, { recursive: true });
        await git(mainRoot, ['worktree', 'add', '--detach', dir, 'HEAD']);
        return { ok: true, dir };
      } catch (error) {
        return {
          ok: false,
          reason: error instanceof Error ? error.message : String(error),
        };
      }
    },

    async finalize(input) {
      const branch = `yuna/${sanitize(input.taskId)}-${shortHash(input.taskId)}`;
      try {
        if (!input.success) {
          // info 失败保留工作树：不自动清理，交由用户/后续排查
          return {
            ok: true,
            message: `子任务失败，保留隔离工作树：${input.dir}`,
            retained: true,
          };
        }
        await git(input.dir, ['add', '-A']);
        const patch = await git(input.dir, ['diff', '--cached', '--binary']);
        const patchDir = path.join(mainRoot, '.yuna', 'worktree-patches');
        await fs.mkdir(patchDir, { recursive: true });
        const patchPath = path.join(patchDir, `${sanitize(input.taskId)}-${shortHash(input.taskId)}.patch`);
        await fs.writeFile(patchPath, patch, 'utf8');
        if (mode === 'branch') {
          await git(input.dir, ['checkout', '-b', branch]);
          await git(input.dir, ['commit', '-m', `yuna: ${input.taskId}`]);
          // info 分支模式成功后合回主分支；冲突/非快进由外层 catch 保留工作树
          await git(mainRoot, ['merge', '--no-edit', branch]);
        } else if (patch.trim()) {
          await git(mainRoot, ['apply', '--whitespace=nowarn', patchPath]);
        }
        if (cleanupOnSuccess) {
          await git(mainRoot, ['worktree', 'remove', '--force', input.dir]).catch(async () => {
            await fs.rm(input.dir, { recursive: true, force: true });
          });
        }
        return {
          ok: true,
          patchPath,
          ...(mode === 'branch' ? { branch } : {}),
          message:
            mode === 'branch'
              ? `已合并隔离分支 ${branch} 到主分支，工作树${cleanupOnSuccess ? '已清理' : '保留'}`
              : `已合入 patch${cleanupOnSuccess ? '并清理工作树' : '，工作树保留'}`,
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
}
