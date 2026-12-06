// info gh CLI 探测与调用基础设施
// info 职责：探测 gh 可执行文件是否可用（可注入 execFn 便于测试）+ 子进程执行 gh 命令（超时/截断）
// info 仅做只读 GitHub 操作的命令拼装，禁止传入用户可控的 shell 字符串（全程 execFile 参数数组）

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { getGhExecutablePath } from '../../../../binary/binaryEnv';

// info gh 命令默认超时（毫秒）
const GH_TIMEOUT_MS = 30_000;
// info 标准输出/错误截断上限（字节）
const GH_OUTPUT_MAX_BYTES = 50 * 1024;

// info 子进程执行函数签名（默认 execFile，测试可注入替身）
export type GhExecFn = (
  file: string,
  args: readonly string[],
  options: { timeout: number; windowsHide: boolean; maxBuffer: number },
  callback: (error: Error | null, stdout: string | Buffer, stderr: string | Buffer) => void,
) => unknown;

// info gh 命令执行结果
export interface GhRunResult {
  // info 退出码（0 表示成功）
  code: number;
  // info 标准输出（已按上限截断）
  stdout: string;
  // info 标准错误（已按上限截断）
  stderr: string;
}

// info 截断文本到指定字节上限（多字节字符按剩余空间安全截取）
function truncateText(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
    return text;
  }
  const buf = Buffer.from(text, 'utf8');
  const sliced = buf.subarray(0, maxBytes).toString('utf8');
  // info 截断处可能落在多字节字符中间，剔除末尾替换符
  return sliced.replace(/\uFFFD+$/, '');
}

// info 解析 gh 可执行文件：优先内置解包产物（BinaryManager 解包到运行时目录），缺失时回退系统 PATH 的 gh
export function resolveGhCommand(): string {
  try {
    const bundled = getGhExecutablePath();
    if (existsSync(bundled)) {
      return bundled;
    }
  } catch {
    // info 非 Electron 环境（jest 单测）binaryEnv 依赖链不可用时静默回退 PATH
  }
  return 'gh';
}

// info 默认子进程执行实现（execFile 包装）
const defaultExecFn: GhExecFn = (file, args, options, callback) =>
  execFile(file, args, options, callback);

/**
 * 探测 gh CLI 是否可用（执行 gh --version）
 * @param execFn 子进程执行函数（默认 execFile，测试注入替身）
 * @returns 探测结果：可用性与版本首行
 */
export async function detectGhCli(
  execFn: GhExecFn = defaultExecFn,
): Promise<{ available: boolean; version: string }> {
  return new Promise((resolve) => {
    execFn(
      resolveGhCommand(),
      ['--version'],
      { timeout: 10_000, windowsHide: true, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          resolve({ available: false, version: '' });
          return;
        }
        // info 版本取首行（如 gh version 2.x.x (xxxx)）
        const firstLine = String(stdout ?? '').split(/\r?\n/).find((line) => line.trim());
        resolve({ available: true, version: firstLine?.trim() ?? '' });
      },
    );
  });
}

/**
 * 执行 gh 子命令（execFile 参数数组，无 shell 拼接）
 * @param args gh 子命令与参数（如 ['pr','view','12','--repo','a/b']）
 * @param opts 执行选项（超时毫秒，默认 30s；execFn 测试注入）
 * @returns 执行结果（退出码 + 截断后的输出）
 */
export async function runGh(
  args: readonly string[],
  opts?: { timeoutMs?: number; execFn?: GhExecFn },
): Promise<GhRunResult> {
  const timeoutMs = opts?.timeoutMs ?? GH_TIMEOUT_MS;
  const execFn = opts?.execFn ?? defaultExecFn;
  return new Promise((resolve) => {
    execFn(
      resolveGhCommand(),
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        // info 退出码：错误对象带数字 code 时优先（含非零退出与超时），否则错误回退 1、成功为 0
        const rawCode: unknown = error ? (error as NodeJS.ErrnoException).code : undefined;
        const code = typeof rawCode === 'number' ? rawCode : error ? 1 : 0;
        resolve({
          code,
          stdout: truncateText(String(stdout ?? ''), GH_OUTPUT_MAX_BYTES),
          stderr: truncateText(String(stderr ?? ''), GH_OUTPUT_MAX_BYTES),
        });
      },
    );
  });
}

// info 判断 gh 执行是否成功
export function isGhOk(result: GhRunResult): boolean {
  return result.code === 0;
}
