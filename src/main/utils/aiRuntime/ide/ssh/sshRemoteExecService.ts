/**
 * SSH 一次性远端命令执行服务（可取消、带超时、复用 ControlMaster）。
 *
 * 口径：
 * - 单条 exec 完成远端搜索/枚举，避免逐目录 SFTP 往返；
 * - 超时与中止只终止本次 ssh 客户端进程，不触碰 SFTP 共享连接；
 * - 输出按字节上限截断，防远端大输出拖垮主进程内存。
 */
import { spawn } from 'node:child_process';
import * as os from 'node:os';

import { buildSshRemoteExecArgv, type SshRemoteExecTarget } from './sshExecCore';
import { ensureSshControlDir } from './sshControlMasterCore';
import { resolveSshHostDirectives } from './sshConfigLoaderCore';
import type { SshConfigDirectives } from './sshConfigCore';

/** 默认单次远端命令超时（毫秒；落在 15-30s 区间中部） */
export const SSH_REMOTE_EXEC_TIMEOUT_MS = 25_000;

/** 默认输出字节上限 */
const DEFAULT_MAX_OUTPUT_BYTES = 512 * 1024;

/** 远端命令超时错误 */
export class SshRemoteTimeoutError extends Error {
  /** 实际超时阈值（毫秒） */
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`SSH 远端命令超过 ${timeoutMs}ms 未完成，已终止本次 exec（共享连接保持可用）。`);
    this.name = 'SshRemoteTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/** 执行入参 */
export interface RunSshRemoteCommandParams {
  /** 远端执行目标 */
  target: SshRemoteExecTarget;
  /** 远端命令 */
  command: string;
  /** 调用方中止信号 */
  signal?: AbortSignal;
  /** 超时毫秒（缺省 25s） */
  timeoutMs?: number;
  /** 用户主目录（缺省 os.homedir） */
  home?: string;
  /** 运行平台 */
  platform?: NodeJS.Platform;
  /** 已解析 ssh_config 指令（缺省按主机读取） */
  config?: SshConfigDirectives;
  /** 输出字节上限 */
  maxOutputBytes?: number;
}

/** 执行结果 */
export interface RunSshRemoteCommandResult {
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
  /** 退出码（被信号终止时 null） */
  code: number | null;
  /** 输出是否触达上限被截断 */
  truncated: boolean;
}

/** 超时收口阈值（测试可注入） */
let remoteExecTimeoutMs = SSH_REMOTE_EXEC_TIMEOUT_MS;

/** 中止错误（保留 AbortError 名称，供调用方区分） */
function createAbortError(reason: unknown): Error {
  const error = new Error(typeof reason === 'string' ? reason : 'This operation was aborted');
  error.name = 'AbortError';
  return error;
}

/**
 * 执行单条远端命令。
 * @param params 执行入参
 * @returns 执行结果
 */
export async function runSshRemoteCommand(
  params: RunSshRemoteCommandParams,
): Promise<RunSshRemoteCommandResult> {
  const timeoutMs = params.timeoutMs ?? remoteExecTimeoutMs;
  const home = params.home ?? os.homedir();
  const platform = params.platform ?? process.platform;
  const config = params.config ?? safeResolveConfig(params.target.sshHost, home);
  const plan = buildSshRemoteExecArgv({
    target: params.target,
    command: params.command,
    home,
    platform,
    config,
  });
  if (plan.controlDir) {
    // info 控制目录不可创建时不阻断：args 已生成，ssh 会因目录缺失报错并提示
    ensureSshControlDir(plan.controlDir);
  }

  return await new Promise<RunSshRemoteCommandResult>((resolve, reject) => {
    const signal = params.signal;
    if (signal?.aborted) {
      reject(createAbortError(signal.reason));
      return;
    }
    const maxOutputBytes = params.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    const child = spawn(plan.file, plan.args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    const cleanup = (): void => {
      if (timer) {
        clearTimeout(timer);
      }
      signal?.removeEventListener('abort', onAbort);
    };
    const finish = (run: () => void): void => {
      if (settled) return;
      settled = true;
      cleanup();
      run();
    };
    const terminate = (error: Error): void => {
      finish(() => reject(error));
      try {
        child.kill('SIGTERM');
      } catch {
        // info 进程可能已退出：终止失败无需上抛
      }
    };
    const onAbort = (): void => terminate(createAbortError(signal?.reason));
    if (timeoutMs > 0) {
      timer = setTimeout(() => terminate(new SshRemoteTimeoutError(timeoutMs)), timeoutMs);
      timer.unref?.();
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    const append = (target: 'out' | 'err', chunk: Buffer): void => {
      if (target === 'out') {
        if (stdout.length < maxOutputBytes) {
          stdout += chunk.toString('utf8');
          if (stdout.length >= maxOutputBytes) {
            stdout = stdout.slice(0, maxOutputBytes);
            truncated = true;
          }
        } else {
          truncated = true;
        }
        return;
      }
      if (stderr.length < maxOutputBytes) {
        stderr += chunk.toString('utf8');
        if (stderr.length >= maxOutputBytes) {
          stderr = stderr.slice(0, maxOutputBytes);
        }
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => append('out', chunk));
    child.stderr?.on('data', (chunk: Buffer) => append('err', chunk));
    child.on('error', (error) => finish(() => reject(error)));
    child.on('close', (code) => {
      finish(() => resolve({ stdout, stderr, code, truncated }));
    });
  });
}

/** 读取主机 ssh_config；读取失败按空配置（ControlMaster 默认仍生效） */
function safeResolveConfig(host: string, home: string): SshConfigDirectives | undefined {
  try {
    return resolveSshHostDirectives(host, home);
  } catch {
    return undefined;
  }
}

/**
 * 测试用：注入远端命令超时阈值（缺省恢复 25s）。
 * @param ms 毫秒；缺省恢复默认值
 */
export function setSshRemoteExecTimeoutMsForTests(ms?: number): void {
  remoteExecTimeoutMs = ms ?? SSH_REMOTE_EXEC_TIMEOUT_MS;
}
