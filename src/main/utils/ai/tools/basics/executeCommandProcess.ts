// info 进程执行核心模块
// info 1. Windows 上 close 事件可能先于 exit 触发，需等待 exitCode 稳定
// info 2. Windows 上 kill 只杀父进程，需用 taskkill /PID xxx /T /F 杀进程树
// info 3. 字节级预算截断（保留尾部 maxBytes），避免多字节字符被截断后整体乱码
// info 4. 支持 AbortSignal 外部取消
// info 5. 超时后正确清理子进程
// info 6. 方案 D PATH 注入：全局 node ≥ 18 时末尾追加（全局优先），否则头部 prepend（mise node 兜底）
import { spawn } from 'node:child_process';
import path from 'node:path';
import {
  createWindowsOutputDecoder,
  decodeWindowsOutputBuffer,
  resolveWindowsConsoleEncoding,
  sanitizeBinaryOutput,
} from './executeCommandEncoding';
import {
  detectGlobalNodeInfo,
  getMiseNodeDir,
  getShellConfig,
  resolveChildProcessInvocation,
  translateCommandForShell,
  withPowerShellStartupEnvironment,
} from './executeCommandShell';

/** 默认输出最大字节数（16 MB） */
const DEFAULT_COMMAND_OUTPUT_MAX_BYTES = 16 * 1024 * 1024;

/** Windows close 状态稳定等待超时（毫秒） */
const WINDOWS_CLOSE_STATE_SETTLE_TIMEOUT_MS = 250;

/** Windows close 状态轮询间隔（毫秒） */
const WINDOWS_CLOSE_STATE_POLL_MS = 10;

/** 子进程执行结果 */
export type SpawnResult = {
  /** 子进程 PID */
  pid?: number;
  /** 标准输出（已解码、已 sanitize、已截断） */
  stdout: string;
  /** 标准错误（已解码、已 sanitize、已截断） */
  stderr: string;
  /** stdout 截断字节数 */
  stdoutTruncatedBytes?: number;
  /** stderr 截断字节数 */
  stderrTruncatedBytes?: number;
  /** 退出码 */
  code: number | null;
  /** 终止信号 */
  signal: NodeJS.Signals | null;
  /** 是否被 kill */
  killed: boolean;
  /** 终止原因 */
  termination: 'exit' | 'timeout' | 'signal';
  /** 命令执行结束时的实际工作目录（会话型执行返回） */
  cwd?: string;
};

/** 命令执行选项 */
export type CommandOptions = {
  /** 超时时间（毫秒） */
  timeoutMs: number;
  /** 工作目录 */
  cwd?: string;
  /** 标准输入 */
  input?: string;
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 最大输出字节数 */
  maxOutputBytes?: number;
  /** 外部取消信号 */
  signal?: AbortSignal;
};

/** 输出缓冲区累积状态 */
export type CapturedOutputBuffers = {
  /** 已捕获的 chunk 列表 */
  chunks: Buffer[];
  /** 已捕获的字节数 */
  bytes: number;
  /** 已丢弃的字节数 */
  truncatedBytes: number;
};

/**
 * 规范化最大输出字节数
 * @param value - 输入值
 * @returns 规范化后的字节数（至少 1）
 */
export function normalizeMaxOutputBytes(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_COMMAND_OUTPUT_MAX_BYTES;
  }
  return Math.max(1, Math.floor(value));
}

/**
 * 在字节预算内追加输出，超出时丢弃头部并保留尾部
 * 参考 openclaw 实现：保留尾部 maxBytes，避免日志末尾（通常最重要）被丢弃
 * @param capture - 已累积的状态
 * @param chunk - 新增 chunk
 * @param maxBytes - 最大字节数
 */
export function appendCapturedOutput(
  capture: CapturedOutputBuffers,
  chunk: Buffer | string,
  maxBytes: number,
): void {
  const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
  if (buffer.byteLength >= maxBytes) {
    capture.chunks = [
      Buffer.from(buffer.subarray(buffer.byteLength - maxBytes)),
    ];
    capture.truncatedBytes += capture.bytes + buffer.byteLength - maxBytes;
    capture.bytes = maxBytes;
    return;
  }
  capture.chunks.push(buffer);
  capture.bytes += buffer.byteLength;
  while (capture.bytes > maxBytes && capture.chunks.length > 0) {
    const first = capture.chunks[0];
    const overflow = capture.bytes - maxBytes;
    if (first.byteLength <= overflow) {
      capture.chunks.shift();
      capture.bytes -= first.byteLength;
      capture.truncatedBytes += first.byteLength;
    } else {
      capture.chunks[0] = Buffer.from(first.subarray(overflow));
      capture.bytes -= overflow;
      capture.truncatedBytes += overflow;
    }
  }
}

/**
 * 解析子进程退出码
 * Windows 上 cmd.exe 包装或 npm-cli.js 解析场景下，close 无 signal 且非超时取 0
 * @param params - 解析参数
 * @returns 退出码
 */
function resolveProcessExitCode(params: {
  explicitCode: number | null | undefined;
  childExitCode: number | null | undefined;
  resolvedSignal: NodeJS.Signals | null;
  usesWindowsExitCodeShim: boolean;
  timedOut: boolean;
  killIssuedByTimeout: boolean;
  killIssuedByAbort: boolean;
}): number | null {
  return (
    params.explicitCode ??
    params.childExitCode ??
    (params.usesWindowsExitCodeShim &&
    params.resolvedSignal == null &&
    !params.timedOut &&
    !params.killIssuedByTimeout &&
    !params.killIssuedByAbort
      ? 0
      : null)
  );
}

/**
 * 通过命令字符串构造 spawn argv（用 shell 解析）
 * Windows PowerShell 环境下先做语法兼容翻译（cd /d、PS5.1 的 && / ||）
 * @param command - 原始命令字符串
 * @returns argv 数组（首项为 shell 可执行文件，依次为 shell args 与命令字符串）
 */
function buildArgvFromCommand(command: string): string[] {
  const { shell, args: shellArgs } = getShellConfig();
  const translated = translateCommandForShell(command, shell);
  return [shell, ...shellArgs, translated];
}

/**
 * 把目录注入到 env.PATH（前置 prepend 或 追加 append）
 * 参考 openclaw env-path.ts 的 Windows 大小写不敏感处理
 * @param env - 原始环境变量
 * @param dir - 要注入的目录
 * @param position - 'prepend' 头部优先 / 'append' 末尾兜底
 * @returns 处理后的环境变量
 */
function injectDirToPath(
  env: NodeJS.ProcessEnv,
  dir: string,
  position: 'prepend' | 'append',
): NodeJS.ProcessEnv {
  if (!dir) {
    return env;
  }
  const delimiter = path.delimiter;
  const isWindows = process.platform === 'win32';
  // info Windows 上 PATH key 大小写不敏感，统一保留原 key
  const pathKey = isWindows
    ? (Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'Path')
    : 'PATH';
  const current = env[pathKey] ?? '';
  const nextPath = !current
    ? dir
    : position === 'prepend'
      ? `${dir}${delimiter}${current}`
      : `${current}${delimiter}${dir}`;
  return { ...env, [pathKey]: nextPath };
}

/**
 * 决定 mise node 目录的 PATH 注入位置（方案 D）
 * - 全局 node 可用（存在且版本 ≥ 18）→ 'append' 末尾（让全局优先，npm prefix 跟随全局）
 * - 全局 node 不可用 → 'prepend' 头部（让 mise node 兜底）
 * @returns 'prepend' | 'append'
 */
function resolveMiseNodePathPosition(): 'prepend' | 'append' {
  return detectGlobalNodeInfo()?.usable ? 'append' : 'prepend';
}

/**
 * 在工作目录执行命令，支持超时、AbortSignal、字节级输出截断
 * @param command - 待执行的命令字符串
 * @param options - 执行选项
 * @returns 执行结果
 */
export async function runCommandWithTimeout(
  command: string,
  options: CommandOptions,
): Promise<SpawnResult> {
  const { timeoutMs, cwd, input, env, signal } = options;
  const hasInput = input !== undefined;
  const windowsEncoding = resolveWindowsConsoleEncoding();
  const argv = buildArgvFromCommand(command);
  const invocation = resolveChildProcessInvocation({ argv });

  if (signal?.aborted) {
    return {
      stdout: '',
      stderr: '',
      code: null,
      signal: null,
      killed: false,
      termination: 'signal',
    };
  }

  // info 方案 D：注入 mise node 目录到 PATH
  // info - 全局 node 可用（版本 ≥ 18）→ append 末尾，让全局优先（用户全局包可用）
  // info - 全局 node 不可用 → prepend 头部，让 mise node 兜底
  // info npm.cmd/npx.cmd 内部通过 PATH 自动找到正确的 node
  const miseNodeDir = getMiseNodeDir();
  const baseEnv = env ?? process.env;
  const envWithNode = miseNodeDir
    ? injectDirToPath(baseEnv, miseNodeDir, resolveMiseNodePathPosition())
    : baseEnv;
  const finalEnv = withPowerShellStartupEnvironment(envWithNode, argv[0] ?? '');

  const child = spawn(invocation.command, invocation.args, {
    stdio: hasInput ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
    cwd,
    env: finalEnv,
    windowsHide: invocation.windowsHide,
    windowsVerbatimArguments: invocation.windowsVerbatimArguments,
  });

  return new Promise<SpawnResult>((resolve) => {
    const stdoutCapture: CapturedOutputBuffers = {
      chunks: [],
      bytes: 0,
      truncatedBytes: 0,
    };
    const stderrCapture: CapturedOutputBuffers = {
      chunks: [],
      bytes: 0,
      truncatedBytes: 0,
    };
    const maxOutputBytes = normalizeMaxOutputBytes(options.maxOutputBytes);
    const stdoutDecoder = createWindowsOutputDecoder({ windowsEncoding });
    const stderrDecoder = createWindowsOutputDecoder({ windowsEncoding });
    let settled = false;
    let timedOut = false;
    let killIssuedByTimeout = false;
    let killIssuedByAbort = false;
    let childExitState: {
      code: number | null;
      signal: NodeJS.Signals | null;
    } | null = null;
    let closeFallbackTimer: NodeJS.Timeout | null = null;
    let removeAbortListener: (() => void) | null = null;

    /** 清理 close fallback 定时器 */
    const clearCloseFallbackTimer = (): void => {
      if (!closeFallbackTimer) {
        return;
      }
      clearTimeout(closeFallbackTimer);
      closeFallbackTimer = null;
    };

    /** 终止子进程（含进程树） */
    const killChild = (byTimeout: boolean): void => {
      if (settled || typeof child?.kill !== 'function') {
        return;
      }
      if (byTimeout) {
        killIssuedByTimeout = true;
      } else {
        killIssuedByAbort = true;
      }
      if (
        process.platform === 'win32' &&
        typeof child.pid === 'number' &&
        child.pid > 0
      ) {
        try {
          spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
          return;
        } catch {
          // 回退到 Node 直接 kill
        }
      }
      child.kill('SIGKILL');
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killChild(true);
    }, timeoutMs);

    if (signal) {
      const onAbort = (): void => killChild(false);
      signal.addEventListener('abort', onAbort, { once: true });
      removeAbortListener = (): void =>
        signal.removeEventListener('abort', onAbort);
    }

    if (hasInput && child.stdin) {
      // info 吞掉 EPIPE 错误：子进程提前退出时 write 会触发 EPIPE，由 exit 报告真实状态
      child.stdin.on('error', () => {});
      child.stdin.write(input ?? '');
      child.stdin.end();
    }

    child.stdout?.on('data', (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      appendCapturedOutput(stdoutCapture, buffer, maxOutputBytes);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      appendCapturedOutput(stderrCapture, buffer, maxOutputBytes);
    });
    child.on('error', () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      clearCloseFallbackTimer();
      removeAbortListener?.();
      removeAbortListener = null;
      resolve({
        stdout: '',
        stderr: '',
        code: 1,
        signal: null,
        killed: false,
        termination: 'exit',
      });
    });
    child.on('exit', (code, signalResult) => {
      childExitState = { code, signal: signalResult };
      if (settled || closeFallbackTimer) {
        return;
      }
      closeFallbackTimer = setTimeout(() => {
        if (settled) {
          return;
        }
        child.stdout?.destroy();
        child.stderr?.destroy();
      }, WINDOWS_CLOSE_STATE_SETTLE_TIMEOUT_MS);
    });

    /** 从 close 事件 resolve */
    const resolveFromClose = (
      code: number | null,
      signalValue: NodeJS.Signals | null,
    ): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      clearCloseFallbackTimer();
      removeAbortListener?.();
      removeAbortListener = null;
      const resolvedSignal =
        childExitState?.signal ?? signalValue ?? child.signalCode ?? null;
      const resolvedCode = resolveProcessExitCode({
        explicitCode: childExitState?.code ?? code,
        childExitCode: child.exitCode,
        resolvedSignal,
        usesWindowsExitCodeShim: invocation.usesWindowsExitCodeShim,
        timedOut,
        killIssuedByTimeout,
        killIssuedByAbort,
      });
      const termination: SpawnResult['termination'] = timedOut
        ? 'timeout'
        : resolvedSignal != null || killIssuedByAbort
          ? 'signal'
          : 'exit';
      const normalizedCode =
        termination === 'timeout'
          ? resolvedCode === 0
            ? 124
            : resolvedCode
          : resolvedCode;
      const stdoutBuffer = Buffer.concat(
        stdoutCapture.chunks,
        stdoutCapture.bytes,
      );
      const stderrBuffer = Buffer.concat(
        stderrCapture.chunks,
        stderrCapture.bytes,
      );
      resolve({
        pid: child.pid ?? undefined,
        stdout: sanitizeBinaryOutput(
          decodeWindowsOutputBuffer({ buffer: stdoutBuffer, windowsEncoding }) +
            stdoutDecoder.flush(),
        ),
        stderr: sanitizeBinaryOutput(
          decodeWindowsOutputBuffer({ buffer: stderrBuffer, windowsEncoding }) +
            stderrDecoder.flush(),
        ),
        stdoutTruncatedBytes: stdoutCapture.truncatedBytes || undefined,
        stderrTruncatedBytes: stderrCapture.truncatedBytes || undefined,
        code: normalizedCode,
        signal: resolvedSignal,
        killed: child.killed,
        termination,
      });
    };
    child.on('close', (code, signalLocal) => {
      if (
        process.platform !== 'win32' ||
        childExitState != null ||
        code != null ||
        signalLocal != null ||
        child.exitCode != null ||
        child.signalCode != null
      ) {
        resolveFromClose(code, signalLocal);
        return;
      }
      // info Windows 上 close 可能先于 exit 触发，轮询等待 exitCode 稳定
      const startedAt = Date.now();
      const waitForExitState = (): void => {
        if (settled) {
          return;
        }
        if (
          childExitState != null ||
          child.exitCode != null ||
          child.signalCode != null
        ) {
          resolveFromClose(code, signalLocal);
          return;
        }
        if (Date.now() - startedAt >= WINDOWS_CLOSE_STATE_SETTLE_TIMEOUT_MS) {
          resolveFromClose(code, signalLocal);
          return;
        }
        setTimeout(waitForExitState, WINDOWS_CLOSE_STATE_POLL_MS);
      };
      waitForExitState();
    });
  });
}
