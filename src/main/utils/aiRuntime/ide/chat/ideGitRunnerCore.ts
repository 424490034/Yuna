/**
 * ideGitRunnerCore — git:// 协议族的本地 Git 执行适配。
 *
 * 主进程不加载随包原生 vcs 入口（仅提交链路经 ideNativesVcs 动态导入）时，
 * 以 git CLI 提供等价的只读能力；执行器可注入，供单测在无真实仓库下覆盖
 * URL 解析与渲染。非零退出不抛错，交由调用方按场景判定。
 */
import { execFile } from 'node:child_process';

/** 单次 Git 执行选项 */
export interface GitRunOptions {
  /** 执行目录（仓库工作区根） */
  cwd?: string;
  /** 调用方中止信号 */
  signal?: AbortSignal;
  /** 输出上限（字节；缺省 64 MiB） */
  maxBytes?: number;
}

/** Git 执行结果（非零退出也正常返回） */
export interface GitRunResult {
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
  /** 退出码 */
  exitCode: number;
}

/** Git 执行器（args 不含 `git` 本身） */
export type GitRunner = (args: string[], options?: GitRunOptions) => Promise<GitRunResult>;

/** 缺省输出上限：64 MiB（覆盖大 patch 的完整渲染） */
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;

/**
 * 缺省 Git 执行器：execFile 启动 `git`，UTF-8 解码。
 * 进程启动失败（ENOENT/Signal）转拒绝；命令非零退出按结果返回。
 */
export const defaultGitRunner: GitRunner = (args, options) =>
  new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd: options?.cwd,
        ...(options?.signal ? { signal: options.signal } : {}),
        maxBuffer: options?.maxBytes ?? DEFAULT_MAX_BYTES,
        windowsHide: true,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        // info 进程级失败（git 缺失/被中止）：以拒绝表达，调用方给出可读诊断
        if (error && typeof (error as { code?: unknown }).code === 'string') {
          reject(error);
          return;
        }
        const exitCode = error && typeof (error as { code?: unknown }).code === 'number'
          ? ((error as { code: number }).code as number)
          : error
            ? 1
            : 0;
        resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode });
      },
    );
  });
