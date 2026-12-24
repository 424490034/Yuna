// info 会话型 PowerShell 执行器
// info 每个会话保持独立的 PowerShell 进程、当前目录、变量、函数与环境变量
// info 命令经命名管道输入，避免占用子进程标准输入；结果经标准输出与标准错误返回
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import {
  appendCapturedOutput,
  normalizeMaxOutputBytes,
  type CapturedOutputBuffers,
  type SpawnResult,
} from './executeCommandProcess';
import { buildPowerShellHostScript } from './executeCommandPowerShellHost';
import {
  decodeWindowsOutputBuffer,
  resolveWindowsConsoleEncoding,
  sanitizeBinaryOutput,
} from './executeCommandEncoding';
import { resolveTrustedWindowsSystemTool } from './executeCommandShell';

/** 会话空闲回收时间（毫秒） */
const SESSION_IDLE_TIMEOUT_MS = 15 * 60 * 1000;

/** 同时保留的会话上限 */
const MAX_SESSION_COUNT = 16;

/** 会话型 PowerShell 单次执行参数 */
export type PersistentPowerShellOptions = {
  /** 会话键，隔离不同对话的 shell 状态 */
  sessionKey: string;
  /** 待执行命令 */
  command: string;
  /** PowerShell 可执行文件 */
  shellPath: string;
  /** 首次建立会话时使用的工作目录 */
  cwd: string;
  /** 子进程环境变量 */
  env: NodeJS.ProcessEnv;
  /** 超时时间（毫秒） */
  timeoutMs: number;
  /** 最大输出字节数 */
  maxOutputBytes?: number;
  /** 外部取消信号 */
  signal?: AbortSignal;
};

/** 当前执行中的命令状态 */
type ActiveCommand = {
  /** 已截断的标准输出 */
  stdout: CapturedOutputBuffers;
  /** 已截断的标准错误 */
  stderr: CapturedOutputBuffers;
  /** 输出字节预算 */
  maxOutputBytes: number;
  /** 标准输出尾部扫描窗口 */
  stdoutScan: Buffer;
  /** 标准错误尾部扫描窗口 */
  stderrScan: Buffer;
  /** 结果载荷是否已解析 */
  resultReceived: boolean;
  /** 是否已进入结果载荷阶段 */
  payloadStarted: boolean;
  /** 标准错误结束标识是否已收到 */
  stderrEndSeen: boolean;
  /** 结果载荷分片 */
  payloadParts: Buffer[];
  /** 解析出的退出码 */
  resultCode: number | null;
  /** 解析出的实际工作目录 */
  resultCwd: string | null;
  /** 超时定时器 */
  timer: NodeJS.Timeout | null;
  /** 取消监听清理函数 */
  removeAbort: (() => void) | null;
  /** 是否已完成 */
  settled: boolean;
  /** Promise 完成函数 */
  resolve: (result: SpawnResult) => void;
}

/** PowerShell 会话状态 */
type PowerShellSession = {
  /** 会话键 */
  key: string;
  /** 启动时使用的 shell */
  shellPath: string;
  /** 子进程 */
  child: ChildProcess;
  /** 命名管道服务 */
  server: net.Server;
  /** 命令管道 */
  socket: net.Socket | null;
  /** 等待宿主连接 */
  ready: Promise<net.Socket>;
  /** 是否已释放 */
  disposed: boolean;
  /** 当前执行中的命令 */
  active: ActiveCommand | null;
  /** 最近一次已知工作目录 */
  lastCwd: string;
  /** 结果行标识 */
  marker: string;
  /** 结果行字节 */
  markerBuffer: Buffer;
  /** 标准错误结束标识字节 */
  stderrEndMarkerBuffer: Buffer;
  /** Windows 控制台编码 */
  windowsEncoding: string | null;
  /** 空闲回收定时器 */
  idleTimer: NodeJS.Timeout | null;
};

/** 会话映射 */
const sessions = new Map<string, PowerShellSession>();

/** 每会话串行队列 */
const commandQueues = new Map<string, Promise<void>>();

/** 延迟对象 */
type Deferred<T> = {
  /** 等待中的 Promise */
  promise: Promise<T>;
  /** 完成 */
  resolve: (value: T) => void;
  /** 失败 */
  reject: (reason: unknown) => void;
};

/**
 * 创建延迟对象
 * @returns 延迟对象
 */
function createDeferred<T>(): Deferred<T> {
  let resolveValue: ((value: T) => void) | undefined;
  let rejectValue: ((reason: unknown) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveValue = resolve;
    rejectValue = reject;
  });
  return {
    promise,
    resolve: (value) => resolveValue?.(value),
    reject: (reason) => rejectValue?.(reason),
  };
}

/**
 * 创建输出捕获状态
 * @returns 空捕获状态
 */
function createCapture(): CapturedOutputBuffers {
  return { chunks: [], bytes: 0, truncatedBytes: 0 };
}

/**
 * 终止 PowerShell 进程树
 * @param child - 子进程
 */
function killProcessTree(child: ChildProcess): void {
  if (
    process.platform === 'win32' &&
    typeof child.pid === 'number' &&
    child.pid > 0
  ) {
    try {
      spawn(
        resolveTrustedWindowsSystemTool('taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'],
        { stdio: 'ignore', windowsHide: true },
      );
      return;
    } catch {
      // info 系统工具不可用时退回直接终止
    }
  }
  try {
    child.kill();
  } catch {
    // info 进程可能已经退出
  }
}

/**
 * 同步终止 PowerShell 进程树，供进程退出事件使用
 * @param child - 子进程
 */
function killProcessTreeSync(child: ChildProcess): void {
  if (
    process.platform === 'win32' &&
    typeof child.pid === 'number' &&
    child.pid > 0
  ) {
    try {
      spawnSync(
        resolveTrustedWindowsSystemTool('taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'],
        { stdio: 'ignore', windowsHide: true },
      );
      return;
    } catch {
      // info 系统工具不可用时退回直接终止
    }
  }
  try {
    child.kill();
  } catch {
    // info 进程可能已经退出
  }
}

/**
 * 释放会话资源
 * @param session - 会话
 */
function disposeSession(session: PowerShellSession): void {
  if (session.disposed) {
    return;
  }
  session.disposed = true;
  if (sessions.get(session.key) === session) {
    sessions.delete(session.key);
  }
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
  session.socket?.destroy();
  session.socket = null;
  session.server.close();
  killProcessTree(session.child);
}

/**
 * 安排会话空闲回收
 * @param session - 会话
 */
function scheduleIdleDispose(session: PowerShellSession): void {
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
  }
  session.idleTimer = setTimeout(() => {
    session.idleTimer = null;
    if (!session.active) {
      disposeSession(session);
    }
  }, SESSION_IDLE_TIMEOUT_MS);
  (
    session.idleTimer as unknown as { unref?: () => void }
  ).unref?.();
}

/**
 * 输出捕获转为文本
 * @param capture - 捕获状态
 * @param windowsEncoding - Windows 控制台编码
 * @returns 解码后的文本
 */
function decodeCapture(
  capture: CapturedOutputBuffers,
  windowsEncoding: string | null,
): string {
  return sanitizeBinaryOutput(
    decodeWindowsOutputBuffer({
      buffer: Buffer.concat(capture.chunks, capture.bytes),
      windowsEncoding,
    }),
  );
}

/**
 * 完成当前命令执行
 * @param session - 会话
 * @param outcome - 执行结束状态
 * @returns 无返回值
 */
function finishActive(
  session: PowerShellSession,
  outcome: {
    code: number | null;
    signal: NodeJS.Signals | null;
    termination: SpawnResult['termination'];
    killed: boolean;
  },
): void {
  const active = session.active;
  if (!active || active.settled) {
    return;
  }
  active.settled = true;
  if (active.timer) {
    clearTimeout(active.timer);
    active.timer = null;
  }
  active.removeAbort?.();
  active.removeAbort = null;
  session.active = null;

  // info 未识别的扫描尾部属于尚未写入捕获区的普通输出
  if (active.stdoutScan.length > 0) {
    appendCapturedOutput(
      active.stdout,
      active.stdoutScan,
      active.maxOutputBytes,
    );
  }
  if (active.stderrScan.length > 0) {
    appendCapturedOutput(
      active.stderr,
      active.stderrScan,
      active.maxOutputBytes,
    );
  }

  active.resolve({
    pid: session.child.pid ?? undefined,
    stdout: decodeCapture(active.stdout, session.windowsEncoding),
    stderr: decodeCapture(active.stderr, session.windowsEncoding),
    stdoutTruncatedBytes: active.stdout.truncatedBytes || undefined,
    stderrTruncatedBytes: active.stderr.truncatedBytes || undefined,
    code: outcome.code,
    signal: outcome.signal,
    killed: outcome.killed,
    termination: outcome.termination,
    cwd: active.resultCwd ?? session.lastCwd,
  });

  if (!session.disposed) {
    scheduleIdleDispose(session);
  }
}

/**
 * 解析结果载荷并尝试完成命令
 * @param session - 会话
 * @param active - 当前命令
 */
function tryCompleteFromResult(
  session: PowerShellSession,
  active: ActiveCommand,
): void {
  if (!active.resultReceived || !active.stderrEndSeen || active.settled) {
    return;
  }
  finishActive(session, {
    code: active.resultCode,
    signal: null,
    termination: 'exit',
    killed: false,
  });
}

/**
 * 尝试从已收到的载荷分片中解析结果
 * @param session - 会话
 * @param active - 当前命令
 */
function parseResultPayload(
  session: PowerShellSession,
  active: ActiveCommand,
): void {
  const joined = Buffer.concat(active.payloadParts);
  const newlineIndex = joined.indexOf(0x0a);
  if (newlineIndex < 0) {
    return;
  }
  const base64 = joined
    .subarray(0, newlineIndex)
    .toString('ascii')
    .trim();
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(base64, 'base64').toString('utf8'),
    );
    if (typeof payload !== 'object' || payload === null) {
      throw new Error('结果载荷格式错误');
    }
    const record = payload as { code?: unknown; cwd?: unknown };
    active.resultCode =
      typeof record.code === 'number' ? record.code : null;
    if (typeof record.cwd === 'string') {
      active.resultCwd = record.cwd;
      session.lastCwd = record.cwd;
    }
    active.resultReceived = true;
    active.payloadParts = [];
    tryCompleteFromResult(session, active);
  } catch {
    finishActive(session, {
      code: 1,
      signal: null,
      termination: 'exit',
      killed: false,
    });
  }
}

/**
 * 处理标准输出分片
 * @param session - 会话
 * @param chunk - 数据分片
 */
function handleStdout(session: PowerShellSession, chunk: Buffer): void {
  const active = session.active;
  if (!active || active.settled) {
    return;
  }
  if (active.resultReceived) {
    return;
  }
  if (active.payloadStarted) {
    active.payloadParts.push(chunk);
    parseResultPayload(session, active);
    return;
  }
  const combined = active.stdoutScan.length
    ? Buffer.concat([active.stdoutScan, chunk])
    : chunk;
  const markerIndex = combined.indexOf(session.markerBuffer);
  if (markerIndex < 0) {
    const keepBytes = session.markerBuffer.length - 1;
    const outputLength = Math.max(0, combined.length - keepBytes);
    if (outputLength > 0) {
      appendCapturedOutput(
        active.stdout,
        combined.subarray(0, outputLength),
        active.maxOutputBytes,
      );
    }
    active.stdoutScan = Buffer.from(combined.subarray(outputLength));
    return;
  }
  if (markerIndex > 0) {
    appendCapturedOutput(
      active.stdout,
      combined.subarray(0, markerIndex),
      active.maxOutputBytes,
    );
  }
  active.stdoutScan = Buffer.alloc(0);
  active.payloadStarted = true;
  active.payloadParts = [
    Buffer.from(combined.subarray(markerIndex + session.markerBuffer.length)),
  ];
  parseResultPayload(session, active);
}

/**
 * 处理标准错误分片，并识别结束标识
 * @param session - 会话
 * @param chunk - 数据分片
 */
function handleStderr(session: PowerShellSession, chunk: Buffer): void {
  const active = session.active;
  if (!active || active.settled || active.stderrEndSeen) {
    return;
  }
  const combined = active.stderrScan.length
    ? Buffer.concat([active.stderrScan, chunk])
    : chunk;
  const markerIndex = combined.indexOf(session.stderrEndMarkerBuffer);
  if (markerIndex < 0) {
    const keepBytes = session.stderrEndMarkerBuffer.length - 1;
    const outputLength = Math.max(0, combined.length - keepBytes);
    if (outputLength > 0) {
      appendCapturedOutput(
        active.stderr,
        combined.subarray(0, outputLength),
        active.maxOutputBytes,
      );
    }
    active.stderrScan = Buffer.from(combined.subarray(outputLength));
    return;
  }
  if (markerIndex > 0) {
    appendCapturedOutput(
      active.stderr,
      combined.subarray(0, markerIndex),
      active.maxOutputBytes,
    );
  }
  active.stderrScan = Buffer.alloc(0);
  active.stderrEndSeen = true;
  tryCompleteFromResult(session, active);
}

/**
 * 获取或创建会话
 * @param options - 执行参数
 * @returns 会话
 */
async function getOrCreateSession(
  options: PersistentPowerShellOptions,
): Promise<PowerShellSession> {
  const existing = sessions.get(options.sessionKey);
  if (existing) {
    const shellChanged = existing.shellPath !== options.shellPath;
    const exited =
      existing.child.exitCode !== null || existing.child.signalCode !== null;
    if (existing.disposed || shellChanged || exited) {
      disposeSession(existing);
    } else {
      sessions.delete(options.sessionKey);
      sessions.set(options.sessionKey, existing);
      return existing;
    }
  }

  const pipeName = `yuna-pwsh-${process.pid}-${randomUUID()}`;
  const marker = `__YUNA_PWSH_${randomUUID().replace(/-/g, '')}__`;
  const server = net.createServer();
  const ready = createDeferred<net.Socket>();
  const pipePath = `\\\\.\\pipe\\${pipeName}`;
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(pipePath);
  });
  server.on('error', () => {});

  const script = buildPowerShellHostScript({ pipeName, marker });
  let child: ChildProcess;
  try {
    child = spawn(
      options.shellPath,
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      {
        cwd: options.cwd,
        env: options.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
  } catch (error) {
    server.close();
    throw error;
  }

  const session: PowerShellSession = {
    key: options.sessionKey,
    shellPath: options.shellPath,
    child,
    server,
    socket: null,
    ready: ready.promise,
    disposed: false,
    active: null,
    lastCwd: options.cwd,
    marker,
    markerBuffer: Buffer.from(marker),
    stderrEndMarkerBuffer: Buffer.from(`${marker}END`),
    windowsEncoding: resolveWindowsConsoleEncoding(),
    idleTimer: null,
  };
  void ready.promise.catch(() => {});

  server.on('connection', (socket) => {
    socket.on('error', () => {});
    if (session.disposed) {
      socket.destroy();
      return;
    }
    session.socket = socket;
    ready.resolve(socket);
    socket.on('close', () => {
      if (session.socket === socket) {
        session.socket = null;
      }
    });
  });

  child.stdout?.on('data', (chunk: Buffer | string) => {
    handleStdout(session, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });
  child.stderr?.on('data', (chunk: Buffer | string) => {
    handleStderr(session, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });
  child.on('error', () => {
    ready.reject(new Error('PowerShell 启动失败'));
    if (session.disposed) {
      return;
    }
    finishActive(session, {
      code: 1,
      signal: null,
      termination: 'exit',
      killed: false,
    });
    disposeSession(session);
  });
  child.on('close', (code, signal) => {
    if (session.disposed) {
      return;
    }
    finishActive(session, {
      code,
      signal,
      termination: signal ? 'signal' : 'exit',
      killed: false,
    });
    disposeSession(session);
  });

  sessions.set(session.key, session);
  for (const [otherKey, otherSession] of sessions) {
    if (sessions.size <= MAX_SESSION_COUNT) {
      break;
    }
    if (otherKey === session.key || otherSession.active) {
      continue;
    }
    disposeSession(otherSession);
  }
  return session;
}

/**
 * 在当前会话中执行一条命令
 * @param options - 执行参数
 * @returns 执行结果
 */
async function executeInSession(
  options: PersistentPowerShellOptions,
): Promise<SpawnResult> {
  const session = await getOrCreateSession(options);
  return await new Promise<SpawnResult>((resolve) => {
    const active: ActiveCommand = {
      stdout: createCapture(),
      stderr: createCapture(),
      maxOutputBytes: normalizeMaxOutputBytes(options.maxOutputBytes),
      stdoutScan: Buffer.alloc(0),
      stderrScan: Buffer.alloc(0),
      resultReceived: false,
      payloadStarted: false,
      stderrEndSeen: false,
      payloadParts: [],
      resultCode: null,
      resultCwd: null,
      timer: null,
      removeAbort: null,
      settled: false,
      resolve,
    };
    session.active = active;

    active.timer = setTimeout(() => {
      disposeSession(session);
      finishActive(session, {
        code: 124,
        signal: null,
        termination: 'timeout',
        killed: true,
      });
    }, options.timeoutMs);

    const onAbort = (): void => {
      disposeSession(session);
      finishActive(session, {
        code: null,
        signal: null,
        termination: 'signal',
        killed: true,
      });
    };
    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    if (options.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
      active.removeAbort = (): void =>
        options.signal?.removeEventListener('abort', onAbort);
    }

    const encoded = Buffer.from(options.command, 'utf8').toString('base64');
    session.ready
      .then((socket) => {
        if (active.settled) {
          return;
        }
        socket.write(`${encoded}\n`);
      })
      .catch(() => {
        finishActive(session, {
          code: 1,
          signal: null,
          termination: 'exit',
          killed: false,
        });
      });
  });
}

/**
 * 在会话中执行 PowerShell 命令，同一会话内的调用按顺序执行
 * @param options - 执行参数
 * @returns 执行结果
 */
export function runPersistentPowerShellCommand(
  options: PersistentPowerShellOptions,
): Promise<SpawnResult> {
  const previous = commandQueues.get(options.sessionKey) ?? Promise.resolve();
  const execution = previous
    .catch(() => {})
    .then(async () => {
      if (options.signal?.aborted) {
        return {
          stdout: '',
          stderr: '',
          code: null,
          signal: null,
          killed: true,
          termination: 'signal' as const,
          cwd: options.cwd,
        };
      }
      return await executeInSession(options);
    });
  const tail = execution.then(
    () => undefined,
    () => undefined,
  );
  commandQueues.set(options.sessionKey, tail);
  void tail.finally(() => {
    if (commandQueues.get(options.sessionKey) === tail) {
      commandQueues.delete(options.sessionKey);
    }
  });
  return execution;
}

/**
 * 释放指定会话
 * @param sessionKey - 会话键
 */
export function disposePowerShellSession(sessionKey: string): void {
  const session = sessions.get(sessionKey);
  if (!session) {
    return;
  }
  disposeSession(session);
  if (session.active) {
    finishActive(session, {
      code: null,
      signal: null,
      termination: 'signal',
      killed: true,
    });
  }
}

/**
 * 释放全部会话
 */
export function disposeAllPowerShellSessions(): void {
  for (const key of [...sessions.keys()]) {
    disposePowerShellSession(key);
  }
}

process.once('exit', () => {
  for (const session of sessions.values()) {
    killProcessTreeSync(session.child);
  }
});
