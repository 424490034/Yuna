/**
 * DAP 标准输入输出宿主
 *
 * 口径：
 * - 负责进程生命周期、帧写入与响应配对；
 * - 会话流程：initialize → launch → 等待 initialized → configurationDone；
 * - 事件按名称分发，等待方超时后自动释放。
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  createDapClient,
  createDapFrameDecoder,
  type DapEvent,
  type DapMessage,
  type DapResponse,
} from './dapProtocolCore';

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
  /** 单请求超时（毫秒） */
  timeoutMs?: number;
}

/** 已启动的调试会话 */
export interface DapHostSession {
  /** 通用请求 */
  request(command: string, args?: Record<string, unknown>): Promise<DapResponse>;
  /** 设置断点（返回适配器回执） */
  setBreakpoints(
    sourcePath: string,
    lines: readonly number[],
  ): Promise<Record<string, unknown> | undefined>;
  /** 继续执行 */
  continue(threadId?: number): Promise<void>;
  /** 读取调用栈 */
  stackTrace(threadId: number): Promise<Array<Record<string, unknown>>>;
  /** 等待事件（超时返回 undefined） */
  waitForEvent(event: string, timeoutMs?: number): Promise<DapEvent | undefined>;
  /** 终止适配器进程 */
  dispose(): void;
  /** 进程是否仍在运行 */
  readonly alive: boolean;
}

/** 事件等待器 */
interface EventWaiter {
  /** 事件名 */
  event: string;
  /** 完成回调 */
  resolve: (event: DapEvent) => void;
  /** 定时器 */
  timer: NodeJS.Timeout;
}

/** 在途请求 */
interface PendingResponse {
  /** 完成回调 */
  resolve: (response: DapResponse) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
  /** 定时器 */
  timer: NodeJS.Timeout;
}

/**
 * 启动调试适配器并完成握手
 *
 * @param input 启动输入
 * @returns 调试会话
 */
export async function startDapSession(input: DapStartInput): Promise<DapHostSession> {
  const timeoutMs = input.timeoutMs ?? 15_000;
  const child: ChildProcessWithoutNullStreams = spawn(
    input.command,
    [...(input.args ?? [])],
    { cwd: input.cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
  );
  const decoder = createDapFrameDecoder();
  const client = createDapClient({ timeoutMs });
  const pending = new Map<number, PendingResponse>();
  const waiters = new Set<EventWaiter>();
  let alive = true;

  const settle = (message: DapResponse): void => {
    const record = pending.get(message.request_seq);
    if (!record) {
      return;
    }
    pending.delete(message.request_seq);
    clearTimeout(record.timer);
    if (message.success) {
      record.resolve(message);
    } else {
      record.reject(new Error(message.message ?? `${message.command} 失败`));
    }
  };

  const emitEvent = (event: DapEvent): void => {
    for (const waiter of [...waiters]) {
      if (waiter.event !== event.event) {
        continue;
      }
      waiters.delete(waiter);
      clearTimeout(waiter.timer);
      waiter.resolve(event);
    }
  };

  const handleMessage = (message: DapMessage): void => {
    if (message.type === 'response') {
      settle(message);
      return;
    }
    if (message.type === 'event') {
      emitEvent(message);
    }
  };

  child.stdout.on('data', (chunk: Buffer) => {
    for (const message of decoder.push(chunk)) {
      handleMessage(message);
    }
  });

  const failAll = (reason: string): void => {
    alive = false;
    for (const [seq, record] of pending) {
      clearTimeout(record.timer);
      record.reject(new Error(reason));
      pending.delete(seq);
    }
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
    }
    waiters.clear();
    client.dispose(reason);
  };

  child.once('exit', () => failAll('调试适配器已退出'));
  child.once('error', (error) => failAll(error.message));

  const request = (command: string, args?: Record<string, unknown>): Promise<DapResponse> => {
    if (!alive) {
      return Promise.reject(new Error('调试适配器未运行'));
    }
    const frame = client.encodeRequest(command, args);
    const separator = frame.indexOf('\r\n\r\n');
    const payload = JSON.parse(frame.slice(separator + 4)) as { seq: number };
    return new Promise<DapResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(payload.seq);
        reject(new Error(`${command} 超时`));
      }, timeoutMs);
      pending.set(payload.seq, { resolve, reject, timer });
      child.stdin.write(frame, 'utf8');
    });
  };

  const waitForEvent = (event: string, waitMs = timeoutMs): Promise<DapEvent | undefined> =>
    new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiters.delete(waiter);
        resolve(undefined);
      }, waitMs);
      const waiter: EventWaiter = { event, resolve: (value) => resolve(value), timer };
      waiters.add(waiter);
    });

  const session: DapHostSession = {
    request,
    waitForEvent,
    async setBreakpoints(sourcePath, lines) {
      const response = await request('setBreakpoints', {
        source: { path: sourcePath },
        breakpoints: lines.map((line) => ({ line })),
      });
      return response.body;
    },
    async continue(threadId = 1) {
      await request('continue', { threadId });
    },
    async stackTrace(threadId) {
      const response = await request('stackTrace', { threadId });
      const frames = response.body?.stackFrames;
      return Array.isArray(frames) ? (frames as Array<Record<string, unknown>>) : [];
    },
    dispose() {
      if (!alive) {
        return;
      }
      alive = false;
      failAll('调试会话已关闭');
      try {
        child.kill();
      } catch {
        // info 进程可能已退出
      }
    },
    get alive(): boolean {
      return alive;
    },
  };

  try {
    await request('initialize', {
      clientID: 'yuna-ide',
      adapterID: 'yuna-dap',
      linesStartAt1: true,
      columnsStartAt1: true,
      pathFormat: 'path',
    });
    await request('launch', {
      ...(input.launch ?? {}),
      program: input.program,
      cwd: input.cwd,
    });
    // info 适配器可在 initialized 事件后再配置断点；未发事件时短暂等待不阻塞
    await waitForEvent('initialized', 2000);
    await request('configurationDone');
    return session;
  } catch (error) {
    session.dispose();
    throw error;
  }
}
