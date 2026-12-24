/**
 * run_python 工具：每次调用起一个全新进程（应用自身以 Node 方式运行，带权限模型），
 * 在 Pyodide 中执行代码：看不到本机文件、不能起程序、无网络，文件只存在内存里。
 * 超时由父进程杀掉。
 */
import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { dirname } from 'node:path';
import path from 'node:path';
import { MAX_CODE_CHARS, MAX_TOOL_TEXT } from '../../../shared/localLlm/python';

// 工具定义
export const PYTHON_TOOL_DEF = {
  name: 'run_python',
  description:
    'Run Python 3 code in a sandbox and get what it prints. Standard library only (math, statistics, decimal, fractions, datetime, json, re, ' +
    'itertools, collections, csv...); no internet, no files of this computer (files you write exist only during this call), and each call ' +
    'starts fresh. Use print() for output; the value of the last line is returned too. Good for exact arithmetic, dates, data ' +
    'wrangling and checking an idea.',
  inputSchema: {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'The Python code to run.' },
      timeout_seconds: {
        type: 'integer',
        description: 'Stop after this many seconds (default 30, at most the limit set in Settings).',
      },
    },
    required: ['code'],
  },
};

// 沙箱路径
export interface PythonSandboxPaths {
  // 以 Node 方式运行的可执行文件（Electron 主程序 + ELECTRON_RUN_AS_NODE）
  execPath: string;
  runner: string;
  pyodideDir: string;
}

// 运行结果
export interface PythonRunResult {
  ok: boolean;
  // false = 沙箱本身没起来或没能封锁（代码没有运行）
  sandbox: boolean;
  stdout: string;
  stderr: string;
  result: string | null;
  timedOut?: boolean;
}

// 启动函数类型
export type SpawnFn = (cmd: string, args: string[], opts: SpawnOptions) => ChildProcess;

// 工具依赖
export interface PythonDeps {
  paths: () => PythonSandboxPaths;
  settings: () => { enabled: boolean; timeoutSeconds: number };
  spawn?: SpawnFn;
}

// 内置沙箱资源目录（打包后在 resources 下）
const BUILTIN_PYTHON_ROOT = path.join('resources', 'local-llm', 'python-sandbox');

// 解析沙箱运行路径：runner 在应用资源里，Pyodide 打包后随资源、开发态在 node_modules
export function resolvePythonSandboxPaths(deps: {
  appPath: string;
  packaged: boolean;
  resourcesPath?: string;
  execPath?: string;
  pyodideDir?: string;
}): PythonSandboxPaths {
  const base = deps.packaged && deps.resourcesPath
    ? path.join(deps.resourcesPath, BUILTIN_PYTHON_ROOT)
    : path.join(deps.appPath, BUILTIN_PYTHON_ROOT);
  const pyodideDir =
    deps.pyodideDir ??
    (deps.packaged ? path.join(base, 'pyodide') : path.join(deps.appPath, 'node_modules', 'pyodide'));
  return {
    execPath: deps.execPath ?? process.execPath,
    runner: path.join(base, 'runner.cjs'),
    pyodideDir,
  };
}

// 在全新沙箱进程里运行代码
export function runInSandbox(
  code: string,
  timeoutMs: number,
  paths: PythonSandboxPaths,
  spawn: SpawnFn = nodeSpawn,
  signal?: AbortSignal,
): Promise<PythonRunResult> {
  return new Promise((resolve) => {
    const env: NodeJS.ProcessEnv = { ELECTRON_RUN_AS_NODE: '1' };
    // Windows 需要这两项才能启动进程；其余环境一概不传
    if (process.env.SYSTEMROOT) env.SYSTEMROOT = process.env.SYSTEMROOT;
    if (process.env.WINDIR) env.WINDIR = process.env.WINDIR;
    const child = spawn(
      paths.execPath,
      [
        '--permission',
        `--allow-fs-read=${dirname(paths.runner)}`,
        `--allow-fs-read=${paths.pyodideDir}`,
        '--max-old-space-size=512',
        paths.runner,
        paths.pyodideDir,
      ],
      { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    let out = '';
    let err = '';
    let done = false;
    let timedOut = false;
    const finish = (r: PythonRunResult): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(r);
    };
    const kill = (): void => {
      try {
        child.kill('SIGKILL');
      } catch {
        // 已经退出
      }
    };
    const onAbort = (): void => {
      kill();
      finish({ ok: false, sandbox: true, stdout: '', stderr: 'The run was stopped.', result: null });
    };
    signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (c: string) => (out = (out + c).slice(-1_000_000)));
    child.stderr?.on('data', (c: string) => (err = (err + c).slice(-20_000)));
    child.on('error', (e) =>
      finish({
        ok: false,
        sandbox: false,
        stdout: '',
        stderr: `The Python sandbox could not start: ${e.message}`,
        result: null,
      }),
    );
    child.on('close', () => {
      if (timedOut) {
        finish({
          ok: false,
          sandbox: true,
          stdout: '',
          stderr: `Stopped after ${Math.round(timeoutMs / 1000)} seconds (the time limit).`,
          result: null,
          timedOut: true,
        });
        return;
      }
      const line = out.trim().split('\n').pop() ?? '';
      try {
        const j = JSON.parse(line) as Partial<PythonRunResult>;
        finish({
          ok: j.ok === true,
          sandbox: j.sandbox !== false,
          stdout: String(j.stdout ?? ''),
          stderr: String(j.stderr ?? ''),
          result: typeof j.result === 'string' ? j.result : null,
        });
      } catch {
        finish({
          ok: false,
          sandbox: false,
          stdout: '',
          stderr: `The Python sandbox ended without an answer.${err.trim() ? ` ${err.trim().split('\n').slice(-3).join(' ')}` : ''}`,
          result: null,
        });
      }
    });
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(JSON.stringify({ code }));
  });
}

// 模型读到的文本
export function formatRun(r: PythonRunResult): string {
  const parts: string[] = [];
  if (r.stdout.trim()) parts.push(r.stdout.replace(/\n$/, ''));
  if (r.result !== null && r.result !== '') parts.push(`[last value] ${r.result}`);
  if (r.stderr.trim()) parts.push(`[stderr]\n${r.stderr.replace(/\n$/, '')}`);
  const text = parts.join('\n') || '(no output)';
  return text.length > MAX_TOOL_TEXT
    ? `${text.slice(0, MAX_TOOL_TEXT)}\n…[output cut at ${MAX_TOOL_TEXT.toLocaleString('en-US')} characters]`
    : text;
}

// run_python 工具调用；名字不是 run_python 时返回 null
export function runPythonTool(
  name: string,
  args: Record<string, unknown>,
  deps: PythonDeps | undefined,
  signal?: AbortSignal,
): Promise<{ text: string; isError: boolean }> | null {
  if (name !== 'run_python') return null;
  if (!deps || !deps.settings().enabled) {
    return Promise.resolve({ text: 'The Python tool is off (Settings > Built-in tools).', isError: true });
  }
  const code = typeof args.code === 'string' ? args.code : '';
  if (!code.trim()) return Promise.resolve({ text: 'Give the Python code to run in code.', isError: true });
  if (code.length > MAX_CODE_CHARS) {
    return Promise.resolve({
      text: `The code is longer than ${MAX_CODE_CHARS.toLocaleString('en-US')} characters.`,
      isError: true,
    });
  }
  const limit = deps.settings().timeoutSeconds;
  const asked =
    typeof args.timeout_seconds === 'number' && Number.isFinite(args.timeout_seconds)
      ? Math.floor(args.timeout_seconds)
      : 30;
  const seconds = Math.max(1, Math.min(limit, asked));
  return runInSandbox(code, seconds * 1000, deps.paths(), deps.spawn, signal).then((r) => ({
    text: formatRun(r),
    isError: !r.ok,
  }));
}
