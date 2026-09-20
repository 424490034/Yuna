import * as pty from '@lydell/node-pty';
import * as os from 'node:os';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import kill from 'tree-kill';
import {
  buildPowerShellInteractiveArgs,
  resolvePowerShellPath,
} from '../shell';
import { IpcMainKey } from '../../consts';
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

// 输出广播攒批上限字符数（对齐全能终端链路 terminalSessionService 的同款机制）
const MAX_BROADCAST_CHUNK_CHARS = 64 * 1024;

// 默认终端列数
const DEFAULT_TERMINAL_COLS = 120;

// 默认终端行数
const DEFAULT_TERMINAL_ROWS = 30;

// 终端会话实体
interface TerminalSessionEntity {
  sessionId: string;
  pid: number;
  cwd: string;
  status: TerminalSessionStatus;
  term: pty.IPty;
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
class TerminalSessionManager {
  // 终端会话集合
  private readonly sessions = new Map<string, TerminalSessionEntity>();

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

    const shell = os.platform() === 'win32' ? resolvePowerShellPath() : 'bash';
    const cwd = resolveTerminalCwd(params.cwd);
    // info PowerShell 强制 UTF-8 编码启动（对齐全能终端链路）：中文 Windows 默认 GBK，
    // info agent TUI 的 UTF-8 输出被 conpty 按 GBK 解码会多字节边界错乱，TUI 内容错位
    const spawnArgs =
      os.platform() === 'win32' ? buildPowerShellInteractiveArgs() : [];
    // info 环境变量仅继承主进程环境，不额外注入 TERM 声明
    const term = pty.spawn(shell, spawnArgs, {
      name: 'xterm-256color',
      cwd,
      env: { ...(process as unknown as NodeJS.Process).env },
      cols: params.cols || DEFAULT_TERMINAL_COLS,
      rows: params.rows || DEFAULT_TERMINAL_ROWS,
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

  // 排队广播输出：攒批合并（对齐全能终端链路），超过上限立即刷出，否则等下一个 setImmediate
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

// 终端会话管理器单例
export const terminalSessionManager = new TerminalSessionManager();
