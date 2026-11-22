import * as os from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import kill from 'tree-kill';
import { IpcMainKey } from '../../consts';
import {
  defaultTerminalSessionPtyFactory,
  type TerminalSessionPtyFactory,
  type TerminalSessionPtyHandle,
} from './terminalSessionPtyFactory';
import type {
  TerminalSessionCreateParams,
  TerminalSessionExitEvent,
  TerminalSessionInputParams,
  TerminalSessionOutputEvent,
  TerminalSessionResizeParams,
  TerminalSessionSnapshot,
  TerminalSessionStatus,
} from './types';

// 终端输出缓存最大长度
const TERMINAL_OUTPUT_BUFFER_LIMIT = 200000;

// 输出广播攒批上限字符数（与 terminalSessionService 的同款机制）
const MAX_BROADCAST_CHUNK_CHARS = 64 * 1024;

// 默认终端列数
const DEFAULT_TERMINAL_COLS = 120;

// 默认终端行数
const DEFAULT_TERMINAL_ROWS = 30;

// 退出排水：优雅终止宽限（毫秒）
const SHUTDOWN_TERM_GRACE_MS = 1500;

// 退出排水：强制终止后等待退出（毫秒）
const SHUTDOWN_KILL_WAIT_MS = 1500;

// 退出排水：退出状态轮询间隔（毫秒）
const SHUTDOWN_EXIT_POLL_MS = 50;

// 退出排水选项
interface TerminalDrainOptions {
  // 优雅终止宽限（毫秒）
  graceMs?: number;
  // 强制终止后等待（毫秒）
  killWaitMs?: number;
  // 中止信号（总超时触发时提前返回）
  signal?: AbortSignal;
}

// 终端会话实体
interface TerminalSessionEntity {
  sessionId: string;
  pid: number;
  cwd: string;
  status: TerminalSessionStatus;
  term: TerminalSessionPtyHandle;
  attachedWebContents: Set<Electron.WebContents>;
  outputBuffer: string;
  // info 攒批广播待发数据块队列（合并高频小 chunk，减少 IPC 碎片写入）
  pendingBroadcastChunks: string[];
  // info 攒批队列当前累计字符数
  pendingBroadcastChars: number;
  // info 是否已调度 setImmediate 的延迟 flush
  broadcastScheduled: boolean;
  exitCode?: number;
  signal?: number;
}

// 解析终端工作目录
const resolveTerminalCwd = (cwd?: string): string => {
  if (cwd && fs.existsSync(cwd) && fs.statSync(cwd).isDirectory()) {
    return cwd;
  }

  return (process as unknown as NodeJS.Process).env.PWD || os.homedir();
};

// 生成终端输出事件
const createOutputEvent = (
  sessionId: string,
  data: string,
): TerminalSessionOutputEvent => ({
  sessionId,
  data,
});

// 生成终端退出事件
const createExitEvent = (
  sessionId: string,
  exitCode: number,
  signal?: number,
): TerminalSessionExitEvent => ({
  sessionId,
  exitCode,
  signal,
});

// 终端会话管理器
export class TerminalSessionManager {
  // 终端会话集合
  private readonly sessions = new Map<string, TerminalSessionEntity>();
  // 会话 PTY 工厂
  private readonly ptyFactory: TerminalSessionPtyFactory;

  constructor(ptyFactory: TerminalSessionPtyFactory = defaultTerminalSessionPtyFactory) {
    this.ptyFactory = ptyFactory;
  }

  // 创建终端会话
  create(
    params: TerminalSessionCreateParams = {},
    webContents?: Electron.WebContents,
  ): TerminalSessionSnapshot {
    const sessionId = params.sessionId || randomUUID();
    const existsSession = this.sessions.get(sessionId);

    if (existsSession) {
      if (webContents) {
        this.attachWebContents(existsSession, webContents);
      }

      return this.createSnapshot(existsSession);
    }

    const cwd = resolveTerminalCwd(params.cwd);
    // 终端会话列数
    const cols = params.cols || DEFAULT_TERMINAL_COLS;
    // 终端会话行数
    const rows = params.rows || DEFAULT_TERMINAL_ROWS;
    // 会话 PTY 句柄（默认工厂保持原有 node-pty 启动行为）
    const term = this.ptyFactory.spawn({
      sessionId,
      cwd,
      cols,
      rows,
      providerId: params.providerId,
      ownerId: params.ownerId,
    });
    const session: TerminalSessionEntity = {
      sessionId,
      pid: term.pid,
      cwd,
      status: 'running',
      term,
      attachedWebContents: new Set<Electron.WebContents>(),
      outputBuffer: '',
      pendingBroadcastChunks: [],
      pendingBroadcastChars: 0,
      broadcastScheduled: false,
    };

    this.sessions.set(sessionId, session);

    if (webContents) {
      this.attachWebContents(session, webContents);
    }

    term.onData((data) => {
      this.appendOutput(session, data);
      this.queueBroadcastOutput(session, data);
    });
    term.onExit(({ exitCode, signal }) => {
      session.status = 'exited';
      session.exitCode = exitCode;
      session.signal = signal;
      // info 退出前刷出攒批队列中残留的输出，保证尾部数据不丢失
      this.flushPendingBroadcast(session);
      this.broadcastExit(session, exitCode, signal);
    });

    return this.createSnapshot(session);
  }

  // 挂载终端会话到窗口
  attach(
    webContents: Electron.WebContents,
    sessionId: string,
  ): TerminalSessionSnapshot | null {
    const session = this.sessions.get(sessionId);

    if (!session) {
      return null;
    }

    this.attachWebContents(session, webContents);

    return this.createSnapshot(session);
  }

  // 从窗口卸载终端会话
  detach(webContents: Electron.WebContents, sessionId: string): void {
    const session = this.sessions.get(sessionId);

    if (!session) {
      return;
    }

    session.attachedWebContents.delete(webContents);
  }

  // 写入终端输入
  input(params: TerminalSessionInputParams): boolean {
    const session = this.sessions.get(params.sessionId);

    if (!session || session.status !== 'running') {
      return false;
    }

    session.term.write(params.data);
    return true;
  }

  // 调整终端尺寸
  resize(params: TerminalSessionResizeParams): boolean {
    const session = this.sessions.get(params.sessionId);

    if (!session || session.status !== 'running') {
      return false;
    }

    session.term.resize(params.cols, params.rows);
    return true;
  }

  // 关闭终端会话
  close(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);

    if (!session) {
      return false;
    }

    if (session.status === 'running') {
      if (os.platform() === 'win32') {
        kill(session.pid, 'SIGKILL');
      } else {
        session.term.kill();
      }
    }

    this.sessions.delete(sessionId);
    return true;
  }

  // 退出排水：先 TERM 等待前台进程退出，再 KILL 收尾并等待关闭
  async drainAll(options: TerminalDrainOptions = {}): Promise<number> {
    const running = [...this.sessions.values()].filter(
      (session) => session.status === 'running',
    );
    if (running.length === 0) {
      return 0;
    }

    const graceMs = options.graceMs ?? SHUTDOWN_TERM_GRACE_MS;
    const killWaitMs = options.killWaitMs ?? SHUTDOWN_KILL_WAIT_MS;

    // 第一阶段：发送 TERM，给前台进程留出自行退出时间
    for (const session of running) {
      this.requestGracefulTerminate(session);
    }
    await this.waitForExit(
      new Set(running.map((session) => session.sessionId)),
      graceMs,
      options.signal,
    );

    // 第二阶段：仍未退出的会话强制终止并再次等待
    const survivors = running.filter(
      (session) => this.sessions.get(session.sessionId)?.status === 'running',
    );
    for (const session of survivors) {
      this.forceTerminate(session);
    }
    await this.waitForExit(
      new Set(survivors.map((session) => session.sessionId)),
      killWaitMs,
      options.signal,
    );

    for (const session of running) {
      this.sessions.delete(session.sessionId);
    }
    return running.length;
  }

  // 发送优雅终止信号
  private requestGracefulTerminate(session: TerminalSessionEntity): void {
    if (os.platform() === 'win32') {
      // info Windows 无进程级 TERM：taskkill 不带 /F 先尝试正常结束进程树
      try {
        const child = spawn('taskkill', ['/pid', String(session.pid), '/T'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        child.on('error', () => undefined);
      } catch {
        // 进程已退出时忽略
      }
      return;
    }
    try {
      process.kill(session.pid, 'SIGTERM');
    } catch {
      // 进程已退出时忽略
    }
  }

  // 强制终止会话进程树
  private forceTerminate(session: TerminalSessionEntity): void {
    try {
      kill(session.pid, 'SIGKILL');
    } catch {
      // 进程已退出时忽略
    }
    if (os.platform() !== 'win32') {
      try {
        session.term.kill();
      } catch {
        // 终端已关闭时忽略
      }
    }
  }

  // 等待指定会话退出（中止或超时提前返回）
  private waitForExit(
    sessionIds: Set<string>,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    if (sessionIds.size === 0) {
      return Promise.resolve();
    }
    const deadline = Date.now() + timeoutMs;
    return new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setInterval> | null = null;
      // 检测是否仍有会话在运行
      const hasRunning = (): boolean =>
        [...sessionIds].some(
          (sessionId) => this.sessions.get(sessionId)?.status === 'running',
        );
      // 结算并清理计时器与中止监听
      const settle = (): void => {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      // 中止时提前结算
      const onAbort = (): void => settle();
      if (signal?.aborted) {
        resolve();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });
      timer = setInterval(() => {
        if (signal?.aborted || Date.now() >= deadline || !hasRunning()) {
          settle();
        }
      }, SHUTDOWN_EXIT_POLL_MS);
    });
  }

  // 挂载窗口到终端会话
  private attachWebContents(
    session: TerminalSessionEntity,
    webContents: Electron.WebContents,
  ): void {
    session.attachedWebContents.add(webContents);
    webContents.once('destroyed', () => {
      this.detach(webContents, session.sessionId);
    });
  }

  // 追加终端输出缓存
  private appendOutput(session: TerminalSessionEntity, data: string): void {
    session.outputBuffer += data;

    if (session.outputBuffer.length > TERMINAL_OUTPUT_BUFFER_LIMIT) {
      session.outputBuffer = session.outputBuffer.slice(
        -TERMINAL_OUTPUT_BUFFER_LIMIT,
      );
    }
  }

  // 排队广播输出：攒批合并，超过上限立即刷出，否则等下一个 setImmediate
  private queueBroadcastOutput(
    session: TerminalSessionEntity,
    data: string,
  ): void {
    session.pendingBroadcastChunks.push(data);
    session.pendingBroadcastChars += data.length;

    if (session.pendingBroadcastChars >= MAX_BROADCAST_CHUNK_CHARS) {
      this.flushPendingBroadcast(session);
      return;
    }

    if (session.broadcastScheduled) {
      return;
    }

    session.broadcastScheduled = true;
    setImmediate(() => this.flushPendingBroadcast(session));
  }

  // 立即刷出攒批队列中待广播的输出数据
  private flushPendingBroadcast(session: TerminalSessionEntity): void {
    session.broadcastScheduled = false;

    if (session.pendingBroadcastChars === 0) {
      return;
    }

    const data = session.pendingBroadcastChunks.join('');
    session.pendingBroadcastChunks = [];
    session.pendingBroadcastChars = 0;

    session.attachedWebContents.forEach((webContents) => {
      if (webContents.isDestroyed()) {
        session.attachedWebContents.delete(webContents);
        return;
      }

      webContents.send(
        IpcMainKey.TerminalSessionOutput,
        createOutputEvent(session.sessionId, data),
      );
    });
  }

  // 广播终端退出
  private broadcastExit(
    session: TerminalSessionEntity,
    exitCode: number,
    signal?: number,
  ): void {
    session.attachedWebContents.forEach((webContents) => {
      if (webContents.isDestroyed()) {
        session.attachedWebContents.delete(webContents);
        return;
      }

      webContents.send(
        IpcMainKey.TerminalSessionExit,
        createExitEvent(session.sessionId, exitCode, signal),
      );
    });
  }

  // 创建终端会话快照
  private createSnapshot(
    session: TerminalSessionEntity,
  ): TerminalSessionSnapshot {
    return {
      sessionId: session.sessionId,
      pid: session.pid,
      cwd: session.cwd,
      status: session.status,
      output: session.outputBuffer,
      exitCode: session.exitCode,
      signal: session.signal,
    };
  }
}

// 创建终端会话管理器
export function createTerminalSessionManager(
  ptyFactory: TerminalSessionPtyFactory = defaultTerminalSessionPtyFactory,
): TerminalSessionManager {
  return new TerminalSessionManager(ptyFactory);
}

// 终端会话管理器单例
export const terminalSessionManager = new TerminalSessionManager();
