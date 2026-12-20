// info filee-cli 子进程运行器（TaskManager 与 MCP runner 共用）
// info 收集 stdout/stderr，带兜底超时与进程退出码；onSpawn 回调暴露句柄供取消/收割

import { spawn, type ChildProcess } from 'node:child_process';

import { buildFileeCliEnv } from './cliEnv';
import { getDshHostProcessServices, tryRunDshHostProcess } from '../aiRuntime/ide/plugins/cordis/services/dshHostProcess';

// info 运行选项
export interface RunCliOptions {
  /** 兜底超时毫秒（超时杀进程并拒绝） */
  timeoutMs: number;
  /** 进程启动后回调（暴露句柄供取消与退出收割） */
  onSpawn?: (child: ChildProcess) => void;
  /** 标准输出增量回调（进度解析用） */
  onStdout?: (chunk: string) => void;
  /** 标准错误增量回调（进度解析用） */
  onStderr?: (chunk: string) => void;
}

// info 运行结果
export interface RunCliResult {
  /** 退出码（null 视为 -1） */
  code: number;
  /** 标准输出全量文本 */
  stdout: string;
  /** 标准错误全量文本 */
  stderr: string;
  /** 子进程句柄引用（close 后仍可读 pid 等元信息） */
  childRef?: ChildProcess;
}

// info 运行 CLI 子进程并收集输出；官方服务未挂载时同步启动旧执行器
export function runCliProcess(cliPath: string, args: string[], options: RunCliOptions): Promise<RunCliResult> {
  const runFallback = (): Promise<RunCliResult> => new Promise((resolve, reject) => {
    // info 注入 IDE 内部下载代理，保证 CLI 内网络请求与设置页一致
    const child = spawn(cliPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildFileeCliEnv(),
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    // info 启动回调：句柄登记到运行表（取消/收割用）
    options.onSpawn?.(child);
    // info 兜底超时：超时杀进程并拒绝
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error(`filee-cli timeout after ${options.timeoutMs}ms`));
      }
    }, options.timeoutMs);
    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += text;
      options.onStdout?.(text);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      options.onStderr?.(text);
    });
    child.on('error', (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: code ?? -1, stdout, stderr, childRef: child });
      }
    });
  });

  if (!getDshHostProcessServices()) {
    return runFallback();
  }

  let childRef: ChildProcess | undefined;
  return tryRunDshHostProcess({
    kind: 'filee',
    label: `filee-cli ${args[0] ?? ''}`.trim(),
    command: cliPath,
    args,
    cwd: process.cwd(),
    env: buildFileeCliEnv(),
    timeoutMs: options.timeoutMs,
    maxOutputBytes: 4 * 1024 * 1024,
    onSpawn: (handle) => {
      const adapter = {
        kill: () => {
          handle.terminate();
          return true;
        },
      } as unknown as ChildProcess;
      childRef = adapter;
      options.onSpawn?.(adapter);
    },
    onStdout: options.onStdout,
    onStderr: options.onStderr,
  }).then((dshResult) => {
    if (!dshResult) {
      return runFallback();
    }
    if (dshResult.timedOut) {
      throw new Error(`filee-cli timeout after ${options.timeoutMs}ms`);
    }
    return {
      code: dshResult.exitCode ?? -1,
      stdout: dshResult.stdout,
      stderr: dshResult.stderr,
      ...(childRef ? { childRef } : {}),
    };
  });
}
