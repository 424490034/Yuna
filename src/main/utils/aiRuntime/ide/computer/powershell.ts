// info Windows PowerShell 桥：以编码命令执行只读探测脚本并解析 JSON 输出
// info 每次执行都设置超时与输出上限，避免锁屏、权限弹窗或异常脚本挂住主进程

import { execFile } from 'node:child_process';

import { DesktopError } from './errors';

/** 默认脚本超时（毫秒） */
export const DEFAULT_POWERSHELL_TIMEOUT_MS = 15_000;

/** 单次脚本输出上限（64MB，容纳大窗口的控件树 JSON） */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** PowerShell 执行结果 */
export interface PowerShellResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
}

/** PowerShell 执行器（可注入替身便于单测） */
export interface PowerShellRunner {
  run(script: string, timeoutMs: number): Promise<PowerShellResult>;
}

/** 将脚本编码为 UTF-16LE Base64，规避引号与换行转义问题 */
export function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

/** 读取进程错误对象中的退出码 */
function readExitCode(error: unknown): number {
  if (typeof error !== 'object' || error === null) {
    return 0;
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'number') {
    return code;
  }
  return typeof code === 'string' ? -1 : 1;
}

/** 创建 Windows PowerShell 执行器 */
export function createWindowsPowerShellRunner(): PowerShellRunner {
  return {
    run(script: string, timeoutMs: number): Promise<PowerShellResult> {
      return new Promise((resolve) => {
        execFile(
          'powershell.exe',
          [
            '-NoLogo',
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-EncodedCommand',
            encodePowerShellCommand(script),
          ],
          {
            timeout: timeoutMs,
            windowsHide: true,
            maxBuffer: MAX_OUTPUT_BYTES,
            encoding: 'utf8',
          },
          (error, stdout, stderr) => {
            const timedOut =
              typeof error === 'object' &&
              error !== null &&
              (error as { killed?: boolean }).killed === true;
            resolve({
              stdout: stdout ?? '',
              stderr: stderr ?? '',
              exitCode: error ? readExitCode(error) : 0,
              timedOut,
            });
          },
        );
      });
    },
  };
}

/** 截取错误摘要，避免把整段输出塞进提示 */
function summarize(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** 解析脚本 JSON 输出，失败时携带可操作提示 */
export function parsePowerShellJson<T>(result: PowerShellResult): T {
  if (result.timedOut) {
    throw new DesktopError(
      'PROBE_FAILED',
      'PowerShell 探测超时',
      '请确认系统未弹出权限确认框；锁屏或安全桌面下请先解锁后重试。',
    );
  }
  const start = result.stdout.indexOf('{');
  const end = result.stdout.lastIndexOf('}');
  if (start < 0 || end <= start) {
    const detail = summarize(result.stderr || result.stdout);
    throw new DesktopError(
      'PROBE_FAILED',
      `PowerShell 未返回可用 JSON${detail ? `：${detail}` : ''}`,
      '请确认 PowerShell（powershell.exe）可执行，且 UI Automation 与 WTS 系统服务正常。',
    );
  }
  const text = result.stdout.slice(start, end + 1);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new DesktopError(
      'PROBE_FAILED',
      'PowerShell 输出 JSON 解析失败',
      '请重试；若持续失败，请检查系统语言与 PowerShell 版本。',
    );
  }
}
