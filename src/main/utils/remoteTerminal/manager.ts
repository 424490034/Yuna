import * as pty from '@lydell/node-pty';
import * as os from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  buildPtyEnv,
  buildPowerShellInteractiveArgs,
  resolvePowerShellPath,
} from '../shell';
import { NodeIPCServerUrl } from '../nodeServer/consts/router';
import type { Socket } from 'socket.io';

/** 输出缓冲上限（对齐 terminalSessionManager 200KB） */
const OUTPUT_BUFFER_LIMIT = 200 * 1024;

/** 默认终端列数 */
const DEFAULT_TERMINAL_COLS = 120;

/** 默认终端行数 */
const DEFAULT_TERMINAL_ROWS = 30;

/** 远程终端会话类型 */
export type RemoteTerminalSession = {
  sessionId: string;
  term: pty.IPty;
  attachedSockets: Set<Socket>;
  outputBuffer: string[];
  bufferLength: number;
  exitCode: number | null;
  // info 会话工作目录（创建入参，用于外部会话管理展示）
  cwd?: string;
  // info 会话创建时间戳
  createdAt: number;
};

/** 会话创建参数 */
export type RemoteTerminalCreateParams = {
  cwd?: string;
  cols: number;
  rows: number;
  // info 可选自动执行命令（创建会话后立即写入，用于编码 CLI 启动等场景）
  order?: string;
};

/** 会话摘要（外部会话管理列表展示） */
export type RemoteTerminalSessionSummary = {
  sessionId: string;
  pid: number;
  cwd?: string;
  exitCode: number | null;
  createdAt: number;
  // info 输出尾部截断（供外部快速感知会话状态）
  outputTail: string;
};

/** 会话快照（外部读取完整输出） */
export type RemoteTerminalSessionSnapshot = {
  sessionId: string;
  pid: number;
  cwd?: string;
  exitCode: number | null;
  createdAt: number;
  output: string;
};

/** 会话输入参数 */
export type RemoteTerminalInputParams = {
  sessionId: string;
  data: string;
};

/** 会话尺寸参数 */
export type RemoteTerminalResizeParams = {
  sessionId: string;
  cols: number;
  rows: number;
};

/** 追加输出到缓冲（超限环形截断） */
const appendOutput = (session: RemoteTerminalSession, data: string): void => {
  session.outputBuffer.push(data);
  session.bufferLength += data.length;
  while (session.bufferLength > OUTPUT_BUFFER_LIMIT && session.outputBuffer.length > 1) {
    session.bufferLength -= session.outputBuffer.shift()?.length ?? 0;
  }
};

/** 生成快照（缓冲拼接） */
const createSnapshot = (session: RemoteTerminalSession): string =>
  session.outputBuffer.join('');

/** 远程终端管理器（本机 PTY 会话，单例） */
export class RemoteTerminalManager {
  private sessions = new Map<string, RemoteTerminalSession>();

  /** 创建本机命令会话 */
  create(params: RemoteTerminalCreateParams, socket?: Socket): { sessionId: string; pid: number; cwd?: string; createdAt: number } {
    const sessionId = randomUUID();
    const shell = os.platform() === 'win32' ? resolvePowerShellPath() : 'bash';
    // info PowerShell 强制 UTF-8 编码启动（对齐其他终端链路）：中文 Windows 默认 GBK，
    // info agent TUI 的 UTF-8 输出会被 conpty 错误解码导致 TUI 内容错位
    const term = pty.spawn(
      shell,
      os.platform() === 'win32' ? buildPowerShellInteractiveArgs() : [],
      {
        name: 'xterm-256color',
        cols: params.cols || DEFAULT_TERMINAL_COLS,
        rows: params.rows || DEFAULT_TERMINAL_ROWS,
        cwd: params.cwd,
        env: buildPtyEnv(),
      },
    );
    const session: RemoteTerminalSession = {
      sessionId,
      term,
      attachedSockets: new Set<Socket>(),
      outputBuffer: [],
      bufferLength: 0,
      exitCode: null,
      cwd: params.cwd,
      createdAt: Date.now(),
    };
    // 输出回流：累加缓冲并广播给所有附着 socket
    term.onData((data) => {
      appendOutput(session, data);
      session.attachedSockets.forEach((socket) => {
        socket.emit(NodeIPCServerUrl.RemoteTerminalOutput, {
          sessionId: session.sessionId,
          data,
        });
      });
    });
    // 退出事件：记录退出码并广播
    term.onExit(({ exitCode }) => {
      session.exitCode = exitCode;
      session.attachedSockets.forEach((socket) => {
        socket.emit(NodeIPCServerUrl.RemoteTerminalExit, {
          sessionId: session.sessionId,
          exitCode,
        });
      });
    });
    this.sessions.set(session.sessionId, session);
    // 创建后立即附着发起方 socket，否则新会话输出无法回流（onData 仅广播给 attachedSockets）
    if (socket) {
      this.attach(socket, session.sessionId);
    }
    // info 可选自动执行命令（等 shell 就绪后写入，避免命令先于提示符）
    if (params.order) {
      setTimeout(() => {
        const alive = this.sessions.get(sessionId);
        if (alive && alive.exitCode === null) {
          alive.term.write(`${params.order}\r`);
        }
      }, 400);
    }
    return { sessionId: session.sessionId, pid: term.pid, cwd: params.cwd, createdAt: session.createdAt };
  }

  /** 列出所有会话（外部会话管理） */
  list(): RemoteTerminalSessionSummary[] {
    const summaries: RemoteTerminalSessionSummary[] = [];
    this.sessions.forEach((session) => {
      summaries.push({
        sessionId: session.sessionId,
        pid: session.term.pid,
        cwd: session.cwd,
        exitCode: session.exitCode,
        createdAt: session.createdAt,
        outputTail: createSnapshot(session).slice(-2000),
      });
    });
    return summaries;
  }

  /** 读取会话快照（外部会话管理，完整输出） */
  read(sessionId: string): RemoteTerminalSessionSnapshot | null {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return null;
    }
    return {
      sessionId: session.sessionId,
      pid: session.term.pid,
      cwd: session.cwd,
      exitCode: session.exitCode,
      createdAt: session.createdAt,
      output: createSnapshot(session),
    };
  }

  /** 附着 socket 到会话（回放缓冲快照） */
  attach(socket: Socket, sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }
    socket.emit(NodeIPCServerUrl.RemoteTerminalOutput, {
      sessionId,
      data: createSnapshot(session),
    });
    session.attachedSockets.add(socket);
  }

  /** 分离 socket（不销毁会话，供布局切换重挂） */
  detach(socket: Socket, sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }
    session.attachedSockets.delete(socket);
  }

  /** 写入输入 */
  input(params: RemoteTerminalInputParams): boolean {
    const session = this.sessions.get(params.sessionId);
    if (!session) {
      return false;
    }
    session.term.write(params.data);
    return true;
  }

  /** 调整尺寸 */
  resize(params: RemoteTerminalResizeParams): boolean {
    const session = this.sessions.get(params.sessionId);
    if (!session) {
      return false;
    }
    session.term.resize(params.cols, params.rows);
    return true;
  }

  /** 关闭会话 */
  close(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return false;
    }
    session.term.kill();
    session.attachedSockets.clear();
    this.sessions.delete(sessionId);
    return true;
  }

  /** 一次性执行（AI 预留接口，本期无调用方） */
  execute(command: string): Promise<{ exitCode: number | null; output: string }> {
    return new Promise((resolve) => {
      const shell = os.platform() === 'win32' ? resolvePowerShellPath() : 'bash';
      const term = pty.spawn(shell, ['-c', command], { cols: 120, rows: 30 });
      let output = '';
      term.onData((data) => {
        output += data;
      });
      term.onExit(({ exitCode }) => {
        resolve({ exitCode, output });
      });
    });
  }
}

/** 远程终端管理器单例 */
export const remoteTerminalManager = new RemoteTerminalManager();
