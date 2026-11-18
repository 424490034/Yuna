// info 跨平台命令执行器：以参数数组执行本机只读命令并保留退出码与启动错误
// info 启动错误（如命令缺失）与执行失败分开表达，供后端给出可操作提示

import { execFile } from 'node:child_process';

import { DesktopError } from './errors';

/** 默认命令超时（毫秒） */
export const DEFAULT_COMMAND_TIMEOUT_MS = 15_000;

/** 单次命令输出上限 */
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/** 命令执行结果 */
export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
  /** 启动阶段错误（如 ENOENT）；执行失败时为 null */
  spawnError: string | null;
}

/** 命令执行器 */
export interface CommandRunner {
  run(file: string, args: string[], timeoutMs?: number): Promise<CommandResult>;
}

/** 读取退出码 */
function readExitCode(error: unknown): number {
  if (typeof error !== 'object' || error === null) {
    return 0;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'number' ? code : 1;
}

/** 创建本机命令执行器 */
export function createCommandRunner(): CommandRunner {
  return {
    run(file: string, args: string[], timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS): Promise<CommandResult> {
      return new Promise((resolve) => {
        execFile(
          file,
          args,
          {
            timeout: timeoutMs,
            windowsHide: true,
            maxBuffer: MAX_OUTPUT_BYTES,
            encoding: 'utf8',
          },
          (error, stdout, stderr) => {
            const candidate = error as { code?: unknown; killed?: boolean } | null;
            const spawnError =
              typeof candidate?.code === 'string' ? candidate.code : null;
            resolve({
              stdout: stdout ?? '',
              stderr: stderr ?? '',
              exitCode: error ? readExitCode(error) : 0,
              timedOut: candidate?.killed === true,
              spawnError,
            });
          },
        );
      });
    },
  };
}

/** 截取错误摘要 */
function summarize(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** 是否为命令缺失 */
export function isMissingCommand(result: CommandResult): boolean {
  return result.spawnError === 'ENOENT';
}

/** 命令失败时构造带提示的桌面错误 */
export function commandFailure(
  result: CommandResult,
  message: string,
  hint: string,
): DesktopError {
  if (result.timedOut) {
    return new DesktopError('PROBE_FAILED', `${message}：命令执行超时`, hint);
  }
  const detail = summarize(result.stderr || result.stdout);
  return new DesktopError(
    'PROBE_FAILED',
    detail ? `${message}：${detail}` : message,
    hint,
  );
}

/** 解析命令 JSON 输出 */
export function parseCommandJson<T>(result: CommandResult, hint: string): T {
  if (result.spawnError) {
    throw commandFailure(result, `无法执行系统命令（${result.spawnError}）`, hint);
  }
  const start = result.stdout.indexOf('{');
  const arrayStart = result.stdout.indexOf('[');
  const first =
    start < 0 ? arrayStart : arrayStart < 0 ? start : Math.min(start, arrayStart);
  const last = Math.max(result.stdout.lastIndexOf('}'), result.stdout.lastIndexOf(']'));
  if (first < 0 || last <= first) {
    throw commandFailure(result, '系统命令未返回可用 JSON', hint);
  }
  try {
    return JSON.parse(result.stdout.slice(first, last + 1)) as T;
  } catch {
    throw new DesktopError('PROBE_FAILED', '系统命令输出 JSON 解析失败', hint);
  }
}
