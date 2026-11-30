/**
 * DAP 传输宿主
 *
 * 口径：
 * - 支持 stdio 与 TCP 连接两种传输；
 * - 请求配对支持独立超时与中止信号；
 * - 事件、反向请求与适配器输出均可订阅；
 * - 反向请求未注册处理器时明确回失败，避免适配器挂起。
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { connect as netConnect, createServer as netCreateServer, type Socket } from 'node:net';
import {
  createDapClient,
  createDapFrameDecoder,
  type DapEvent,
  type DapMessage,
  type DapRequest,
  type DapResponse,
} from './dapProtocolCore';
import { buildNonInteractiveEnv } from '../terminal/nonInteractiveEnvCore';

/** 传输模式 */
export type DapTransportMode = 'stdio' | 'socket';

/** 启动输入 */
export interface DapStartInput {
  /** 适配器可执行命令 */
  command: string;
  /** 适配器参数 */
  args?: readonly string[];
  /** 程序路径 */
  program: string;
  /** 工作目录 */
  cwd: string;
  /** 启动附加参数 */
  launch?: Record<string, unknown>;
  /** 单请求默认超时（毫秒） */
  timeoutMs?: number;
  /** 传输模式（socket 模式用于 dlv 等） */
  transport?: DapTransportMode;
  /** socket 模式下传给适配器的监听参数（缺省 --listen host:port） */
  socketArgs?: (port: number) => string[];
  /** socket 模式下等待适配器监听的上限 */
  socketTimeoutMs?: number;
  /** 附加环境变量 */
  env?: Record<string, string>;
  /** 是否由宿主自动完成 initialize/launch/configurationDone（缺省 true） */
  autoHandshake?: boolean;
}

/** 单次请求选项 */
export interface DapRequestOptions {
  /** 超时（毫秒） */
  timeoutMs?: number;
  /** 中止信号 */
  signal?: AbortSignal;
}

/** 请求耗时历史（按命令类型统计） */
export interface DapTimeoutHistory {
  /** 指数加权平均耗时（毫秒） */
  ewmaMs: number;
  /** 采样次数 */
  samples: number;
}

/** 自适应超时输入 */
export interface DapTimeoutInput {
  /** 调用方显式指定的超时（毫秒） */
  explicitMs?: number;
  /** 会话默认基础超时（毫秒） */
  baseMs: number;
  /** 该命令的历史耗时 */
  history?: DapTimeoutHistory;
}

/** 请求超时下限（毫秒） */
export const DAP_REQUEST_MIN_TIMEOUT_MS = 1_000;

/** 请求超时硬上限（毫秒） */
export const DAP_REQUEST_HARD_TIMEOUT_MS = 120_000;

/** 历史耗时放大系数（留出抖动余量） */
const DAP_TIMEOUT_ADAPTIVE_FACTOR = 4;

/** 历史耗时权重（新样本占比） */
const DAP_TIMEOUT_SAMPLE_WEIGHT = 0.3;

/**
 * 解析单次请求超时：显式值优先并受硬上限约束，否则按历史耗时自适应。
 * @param input 超时输入
 * @returns 最终超时毫秒数
 */
export function resolveDapRequestTimeout(input: DapTimeoutInput): number {
  if (input.explicitMs !== undefined) {
    return Math.min(input.explicitMs, DAP_REQUEST_HARD_TIMEOUT_MS);
  }
  let timeout = input.baseMs;
  if (input.history && input.history.samples > 0) {
    const adaptive = input.history.ewmaMs * DAP_TIMEOUT_ADAPTIVE_FACTOR;
    if (adaptive > timeout) {
      timeout = adaptive;
    }
  }
  const bounded = Math.max(timeout, DAP_REQUEST_MIN_TIMEOUT_MS);
  return Math.min(bounded, DAP_REQUEST_HARD_TIMEOUT_MS);
}

/** 反向请求处理器 */
export type DapReverseHandler = (
  args: Record<string, unknown> | undefined,
) => Promise<Record<string, unknown> | undefined> | Record<string, unknown> | undefined;

/** 已启动的调试会话 */
export interface DapHostSession {
  /** 通用请求 */
  request(
    command: string,
    args?: Record<string, unknown>,
    options?: DapRequestOptions,
  ): Promise<DapResponse>;
  /** 设置断点 */
  setBreakpoints(
    sourcePath: string,
    lines: readonly number[],
    options?: { conditions?: readonly string[]; hitConditions?: readonly string[] },
  ): Promise<Record<string, unknown> | undefined>;
  /** 继续执行 */
  continue(threadId?: number, options?: DapRequestOptions): Promise<void>;
  /** 读取调用栈 */
  stackTrace(
    threadId: number,
    options?: { startFrame?: number; levels?: number } & DapRequestOptions,
  ): Promise<Array<Record<string, unknown>>>;
  /** 等待事件 */
  waitForEvent(event: string, timeoutMs?: number): Promise<DapEvent | undefined>;
  /** 清空指定事件的陈旧队列 */
  clearEventBacklog(event: string): void;
  /** 订阅全部事件 */
  onEvent(listener: (event: DapEvent) => void): () => void;
  /** 订阅反向请求 */
  onReverseRequest(command: string, handler: DapReverseHandler): () => void;
  /** 适配器输出（stderr + DAP output 事件 + 终端回灌） */
  output(): { text: string; truncated: boolean };
  /** 累计输出字节数（含已裁剪部分） */
  outputTotalBytes(): number;
  /** 追加外部输出（终端会话回灌） */
  noteOutput(chunk: string): void;
  /** 终止适配器 */
  dispose(): void;
  /** 是否仍在运行 */
  readonly alive: boolean;
  /** 适配器退出码（未退出为 null） */
  exitCode(): number | null;
  /** 实际端口（socket 模式） */
  readonly port?: number;
}

/** 事件等待器 */
interface EventWaiter {
  /** 事件名 */
  event: string;
  /** 完成回调 */
  resolve: (event: DapEvent | undefined) => void;
  /** 定时器 */
  timer: NodeJS.Timeout;
}

/** 在途请求 */
interface PendingResponse {
  /** 命令名 */
  command: string;
  /** 发起时刻（毫秒时间戳） */
  startedAt: number;
  /** 完成回调 */
  resolve: (response: DapResponse) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
  /** 定时器 */
  timer: NodeJS.Timeout;
  /** 移除中止监听 */
  removeAbort: () => void;
}

/** 输出缓冲上限（字节） */
const OUTPUT_MAX_BYTES = 128 * 1024;

/** 单帧写入超时（毫秒） */
const WRITE_TIMEOUT_MS = 30_000;

/** 传输正常结束后的退出宽限（毫秒）：等待适配器 exit 落地，带回退出码与 stderr */
const READER_EXIT_GRACE_MS = 200;

/** 需要保留一次以上等待的事件 */
const BACKLOG_EVENTS = new Set(['stopped', 'initialized', 'terminated', 'exited']);

/** 取得空闲端口 */
function reserveFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = netCreateServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/** 等待 TCP 连接建立 */
function connectWithRetry(port: number, timeoutMs: number): Promise<Socket> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = (): void => {
      const socket = netConnect({ host: '127.0.0.1', port });
      socket.once('connect', () => resolve(socket));
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          reject(new Error('连接调试适配器端口超时'));
        } else {
          setTimeout(attempt, 50);
        }
      });
    };
    attempt();
  });
}

/**
 * 启动调试适配器并完成握手
 *
 * @param input 启动输入
 * @returns 调试会话
 */
export async function startDapSession(input: DapStartInput): Promise<DapHostSession> {
  const defaultTimeout = input.timeoutMs ?? 15_000;
  const useSocket = input.transport === 'socket';
  const socketPort = useSocket ? await reserveFreePort() : undefined;
  const args = [...(input.args ?? [])];
  if (useSocket && socketPort) {
    if (input.socketArgs) {
      // info 自定义监听参数整体替换（如 js-debug 的 server port host、codelldb 的 --port）
      args.length = 0;
      args.push(...input.socketArgs(socketPort));
    } else {
      args.push('--listen', `127.0.0.1:${socketPort}`);
    }
  }
  const child: ChildProcessWithoutNullStreams = spawn(input.command, args, {
    cwd: input.cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    // 适配器与智能体命令共用非交互环境：分页器/编辑器/凭据弹窗不会阻塞。
    env: buildNonInteractiveEnv({ baseEnv: process.env, overrides: input.env }),
  });
  const decoder = createDapFrameDecoder();
  const client = createDapClient({ timeoutMs: defaultTimeout });
  const pending = new Map<number, PendingResponse>();
  const waiters = new Set<EventWaiter>();
  const eventBacklog = new Map<string, DapEvent[]>();
  const eventListeners = new Set<(event: DapEvent) => void>();
  const reverseHandlers = new Map<string, DapReverseHandler>();
  let outputText = '';
  let outputTruncated = false;
  let outputTotalBytes = 0;
  let socket: Socket | undefined;
  let alive = true;
  let lastExitCode: number | null = null;
  // info 传输结束后的退出宽限定时器（等待 exit 事件带回退出码）
  let exitGraceTimer: NodeJS.Timeout | undefined;
  // info 按命令记录历史耗时，供后续同类请求自适应放宽超时
  const timeoutStats = new Map<string, DapTimeoutHistory>();

  // info 统一失败结算：请求 reject、事件等待者 resolve(undefined)，避免适配器退出后悬挂
  const failAll = (reason: string): void => {
    alive = false;
    if (exitGraceTimer) {
      clearTimeout(exitGraceTimer);
      exitGraceTimer = undefined;
    }
    for (const [seq, record] of pending) {
      clearTimeout(record.timer);
      record.removeAbort();
      record.reject(new Error(reason));
      pending.delete(seq);
    }
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(undefined);
    }
    waiters.clear();
    eventBacklog.clear();
    eventListeners.clear();
    // info 崩溃路径也回收套接字，避免池化期间残留连接与监听器
    if (socket) {
      socket.removeAllListeners('data');
      socket.removeAllListeners('close');
      socket.destroy();
      socket = undefined;
    }
    client.dispose(reason);
  };

  /**
   * 传输正常结束：先给适配器 exit 一个短宽限，让调用方拿到退出码与 stderr，
   * 超过宽限仍未退出则按连接关闭结算，避免挂起请求等满自身超时。
   */
  const endTransport = (reason: string): void => {
    if (!alive || exitGraceTimer) {
      return;
    }
    const timer = setTimeout(() => {
      exitGraceTimer = undefined;
      failAll(reason);
    }, READER_EXIT_GRACE_MS);
    timer.unref?.();
    exitGraceTimer = timer;
  };

  const appendOutput = (chunk: string): void => {
    if (!chunk) {
      return;
    }
    const chunkBytes = Buffer.byteLength(chunk, 'utf8');
    outputTotalBytes += chunkBytes;
    outputText += chunk;
    const bufferedBytes = Buffer.byteLength(outputText, 'utf8');
    if (bufferedBytes > OUTPUT_MAX_BYTES) {
      // info 按字节裁剪尾部，保留最近上限内的内容
      const buffer = Buffer.from(outputText, 'utf8');
      outputText = buffer.subarray(buffer.length - OUTPUT_MAX_BYTES).toString('utf8');
      outputTruncated = true;
    }
  };

  const writeFrame = (frame: string): void => {
    if (socket) {
      const timer = setTimeout(() => failAll('调试适配器写入超时'), WRITE_TIMEOUT_MS);
      timer.unref?.();
      socket.write(frame, 'utf8', (error?: Error | null) => {
        clearTimeout(timer);
        if (error) {
          failAll(`调试适配器写入失败：${error.message}`);
        }
      });
      return;
    }
    const timer = setTimeout(() => {
      failAll('调试适配器写入超时');
      try {
        child.kill();
      } catch {
        // info 进程可能已退出
      }
    }, WRITE_TIMEOUT_MS);
    timer.unref?.();
    child.stdin.write(frame, 'utf8', (error) => {
      clearTimeout(timer);
      if (error) {
        failAll(`调试适配器写入失败：${error.message}`);
      }
    });
  };

  const sendResponse = (
    request: DapRequest,
    success: boolean,
    body?: Record<string, unknown>,
    message?: string,
  ): void => {
    const payload = {
      seq: client.nextSeq(),
      type: 'response',
      request_seq: request.seq,
      success,
      command: request.command,
      ...(body ? { body } : {}),
      ...(message ? { message } : {}),
    };
    const json = JSON.stringify(payload);
    writeFrame(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`);
  };

  // info 记录命令耗时（新样本占三成），超时不受样本影响
  const recordTiming = (command: string, durationMs: number): void => {
    const previous = timeoutStats.get(command);
    const next: DapTimeoutHistory =
      previous && previous.samples > 0
        ? {
            ewmaMs:
              previous.ewmaMs * (1 - DAP_TIMEOUT_SAMPLE_WEIGHT) +
              durationMs * DAP_TIMEOUT_SAMPLE_WEIGHT,
            samples: previous.samples + 1,
          }
        : { ewmaMs: durationMs, samples: 1 };
    timeoutStats.set(command, next);
  };

  // info 结算成功/失败响应，并移除超时与中止监听，避免监听器泄漏
  const settle = (message: DapResponse): void => {
    const record = pending.get(message.request_seq);
    if (!record) {
      return;
    }
    pending.delete(message.request_seq);
    clearTimeout(record.timer);
    record.removeAbort();
    recordTiming(record.command, Date.now() - record.startedAt);
    if (message.success) {
      record.resolve(message);
    } else {
      record.reject(new Error(message.message ?? `${message.command} 失败`));
    }
  };

  const emitEvent = (event: DapEvent): void => {
    let delivered = false;
    for (const waiter of [...waiters]) {
      if (waiter.event !== event.event) {
        continue;
      }
      waiters.delete(waiter);
      clearTimeout(waiter.timer);
      waiter.resolve(event);
      delivered = true;
    }
    // info 无等待者时保留一份，供随后注册的等待者消费（连续 stopped 事件不丢）
    if (!delivered && BACKLOG_EVENTS.has(event.event)) {
      const queue = eventBacklog.get(event.event) ?? [];
      queue.push(event);
      if (queue.length > 8) {
        queue.shift();
      }
      eventBacklog.set(event.event, queue);
    }
    for (const listener of eventListeners) {
      listener(event);
    }
    if (event.event === 'output') {
      const chunk = event.body?.output;
      if (typeof chunk === 'string') {
        appendOutput(chunk);
      }
    }
  };

  const handleMessage = (message: DapMessage): void => {
    if (message.type === 'response') {
      settle(message);
      return;
    }
    if (message.type === 'event') {
      emitEvent(message);
      return;
    }
    // info 反向请求：未注册处理器时回失败，避免适配器等待
    const handler = reverseHandlers.get(message.command);
    if (!handler) {
      sendResponse(message, false, undefined, `未支持的反向请求：${message.command}`);
      return;
    }
    void Promise.resolve(handler(message.arguments))
      .then((body) => sendResponse(message, true, body))
      .catch((error: unknown) =>
        sendResponse(
          message,
          false,
          undefined,
          error instanceof Error ? error.message : String(error),
        ),
      );
  };

  const onData = (chunk: Buffer): void => {
    for (const message of decoder.push(chunk)) {
      handleMessage(message);
    }
  };
  // info stdio 模式解析 stdout；socket 模式 stdout 仅作为日志输出
  if (useSocket) {
    child.stdout.on('data', (chunk: Buffer) => appendOutput(chunk.toString('utf8')));
  } else {
    child.stdout.on('data', onData);
    // info stdout 正常结束通常意味着适配器正在退出：宽限后仍未退出即按传输结束结算
    child.stdout.once('end', () => endTransport('调试适配器输出流已结束'));
    child.stdout.once('close', () => endTransport('调试适配器输出流已关闭'));
  }
  child.stderr.on('data', (chunk: Buffer) => appendOutput(chunk.toString('utf8')));

  // info 先注册退出/错误监听，避免启动阶段异常无人处理
  child.once('exit', (code) => {
    lastExitCode = typeof code === 'number' ? code : null;
    failAll('调试适配器已退出');
  });
  child.once('error', (error) => failAll(error.message));

  if (useSocket && socketPort) {
    try {
      socket = await connectWithRetry(socketPort, input.socketTimeoutMs ?? 10_000);
      socket.on('data', onData);
      socket.once('close', () => endTransport('调试适配器连接已关闭'));
    } catch (error) {
      failAll(error instanceof Error ? error.message : String(error));
      socket?.destroy();
      try {
        child.kill();
      } catch {
        // info 进程可能已退出
      }
      throw error;
    }
  }

  const request = (
    command: string,
    requestArgs?: Record<string, unknown>,
    options?: DapRequestOptions,
  ): Promise<DapResponse> => {
    if (!alive) {
      return Promise.reject(new Error('调试适配器未运行'));
    }
    const frame = client.encodeRequest(command, requestArgs);
    const separator = frame.indexOf('\r\n\r\n');
    const payload = JSON.parse(frame.slice(separator + 4)) as { seq: number };
    // info 按命令历史耗时自适应放宽超时，显式超时仍受硬上限约束
    const timeoutMs = resolveDapRequestTimeout({
      ...(options?.timeoutMs !== undefined ? { explicitMs: options.timeoutMs } : {}),
      baseMs: defaultTimeout,
      ...(timeoutStats.has(command) ? { history: timeoutStats.get(command) as DapTimeoutHistory } : {}),
    });
    return new Promise<DapResponse>((resolve, reject) => {
      // info 用持有对象传递定时器，避免取消回调与超时回调互相前置引用
      const timerHolder: { id?: NodeJS.Timeout } = {};
      const onAbort = (): void => {
        pending.delete(payload.seq);
        if (timerHolder.id) {
          clearTimeout(timerHolder.id);
        }
        reject(new Error(`${command} 已取消`));
      };
      const removeAbort = (): void => {
        options?.signal?.removeEventListener('abort', onAbort);
      };
      const timer = setTimeout(() => {
        pending.delete(payload.seq);
        removeAbort();
        reject(new Error(`${command} 超时`));
      }, timeoutMs);
      timerHolder.id = timer;
      if (options?.signal) {
        if (options.signal.aborted) {
          clearTimeout(timer);
          reject(new Error(`${command} 已取消`));
          return;
        }
        options.signal.addEventListener('abort', onAbort, { once: true });
      }
      pending.set(payload.seq, {
        command,
        startedAt: Date.now(),
        resolve,
        reject,
        timer,
        removeAbort,
      });
      writeFrame(frame);
    });
  };

  const waitForEvent = (event: string, waitMs = defaultTimeout): Promise<DapEvent | undefined> => {
    const queued = eventBacklog.get(event);
    const next = queued?.shift();
    if (next) {
      if (queued && queued.length === 0) {
        eventBacklog.delete(event);
      }
      return Promise.resolve(next);
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiters.delete(waiter);
        resolve(undefined);
      }, waitMs);
      const waiter: EventWaiter = { event, resolve: (value) => resolve(value), timer };
      waiters.add(waiter);
    });
  };

  const session: DapHostSession = {
    request,
    waitForEvent,
    clearEventBacklog(event) {
      eventBacklog.delete(event);
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    onReverseRequest(command, handler) {
      reverseHandlers.set(command, handler);
      return () => reverseHandlers.delete(command);
    },
    output() {
      return { text: outputText, truncated: outputTruncated };
    },
    outputTotalBytes() {
      return outputTotalBytes;
    },
    noteOutput(chunk: string) {
      appendOutput(chunk);
    },
    async setBreakpoints(sourcePath, lines, options) {
      const response = await request('setBreakpoints', {
        source: { path: sourcePath },
        breakpoints: lines.map((line, index) => ({
          line,
          ...(options?.conditions?.[index] ? { condition: options.conditions[index] } : {}),
          ...(options?.hitConditions?.[index]
            ? { hitCondition: options.hitConditions[index] }
            : {}),
        })),
      });
      return response.body;
    },
    async continue(threadId = 1, options) {
      await request('continue', { threadId }, options);
    },
    async stackTrace(threadId, options) {
      const response = await request(
        'stackTrace',
        {
          threadId,
          ...(options?.startFrame !== undefined ? { startFrame: options.startFrame } : {}),
          ...(options?.levels !== undefined ? { levels: options.levels } : {}),
        },
        options,
      );
      const frames = response.body?.stackFrames;
      return Array.isArray(frames) ? (frames as Array<Record<string, unknown>>) : [];
    },
    dispose() {
      if (alive) {
        alive = false;
        failAll('调试会话已关闭');
      }
      // info 已崩溃宿主同样清理套接字与子进程监听器，防止池化后残留
      socket?.removeAllListeners();
      socket?.destroy();
      socket = undefined;
      child.stdout.removeAllListeners();
      child.stderr.removeAllListeners();
      child.stdin.removeAllListeners();
      child.removeAllListeners();
      try {
        child.kill();
      } catch {
        // info 进程可能已退出
      }
    },
    get alive(): boolean {
      return alive;
    },
    exitCode(): number | null {
      return lastExitCode;
    },
    ...(socketPort ? { port: socketPort } : {}),
  };

  try {
    if (input.autoHandshake === false) {
      return session;
    }
    await request('initialize', {
      clientID: 'yuna-ide',
      adapterID: 'yuna-dap',
      linesStartAt1: true,
      columnsStartAt1: true,
      pathFormat: 'path',
      supportsRunInTerminalRequest: true,
    });
    await request('launch', {
      ...(input.launch ?? {}),
      program: input.program,
      cwd: input.cwd,
    });
    await waitForEvent('initialized', 2000);
    await request('configurationDone');
    return session;
  } catch (error) {
    session.dispose();
    throw error;
  }
}
