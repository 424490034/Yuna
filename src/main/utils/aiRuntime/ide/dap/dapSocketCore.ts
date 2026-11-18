/**
 * DAP 回连套接字核心
 *
 * 口径：
 * - 宿主在本地随机端口启动 net 服务端，适配器以 `--client-addr` 拨号回连；
 * - 回连前子进程退出或超时都会终止适配器并关闭监听，避免残留进程；
 * - 会话面复用 dapHost 传输宿主，经桥接子进程把宿主接入连接转发到回连套接字；
 * - 握手时序由调用方编排，本核心只负责回连链路搭建与清理。
 */

import { spawn } from 'node:child_process';
import { createServer as netCreateServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { startDapSession, type DapHostSession } from './dapHost';
import { buildNonInteractiveEnv } from '../terminal/nonInteractiveEnvCore';
import {
  recordConnectionFailure,
  recordConnectionRecovery,
} from '../observability/connectionObservabilityCore';

/** 回连会话启动输入 */
export interface DapSocketSessionInput {
  /** 适配器可执行命令 */
  command: string;
  /** 适配器参数（回连参数自动追加） */
  args?: readonly string[];
  /** 工作目录 */
  cwd: string;
  /** 单请求默认超时（毫秒） */
  timeoutMs?: number;
  /** 等待适配器回连上限（毫秒） */
  socketTimeoutMs?: number;
  /** 调用方显式覆盖的环境变量（优先于非交互默认值） */
  env?: Record<string, string>;
}

/** 桥接子进程脚本：监听宿主端口并与适配器回连通道双向转发 */
const BRIDGE_SCRIPT = [
  "const net = require('node:net');",
  'const [adapterPort, hostPort] = process.argv.slice(-2);',
  "const toAdapter = net.connect(Number(adapterPort), '127.0.0.1');",
  'const server = net.createServer((hostConn) => {',
  '  const pipe = (from, to) => {',
  "    from.on('data', (chunk) => to.write(chunk));",
  "    from.on('close', () => to.destroy());",
  "    from.on('error', () => to.destroy());",
  '  };',
  '  pipe(hostConn, toAdapter);',
  '  pipe(toAdapter, hostConn);',
  '});',
  "server.listen(Number(hostPort), '127.0.0.1');",
].join('\n');

/** 回连监听 */
interface DapBackchannel {
  /** 监听端口 */
  readonly port: number;
  /** 等待适配器拨回（超时拒绝） */
  waitForAdapter: (timeoutMs: number) => Promise<Socket>;
  /** 关闭监听 */
  close: () => void;
}

/** 创建宿主侧回连监听：首个连接视为适配器，后续连接自动桥接转发 */
function listenDapBackchannel(): Promise<DapBackchannel> {
  return new Promise((resolve, reject) => {
    const server: Server = netCreateServer();
    let adapterSocket: Socket | undefined;
    let pending: ((socket: Socket) => void) | undefined;
    server.once('error', reject);
    server.once('listening', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        port,
        waitForAdapter: (timeoutMs) =>
          new Promise<Socket>((resolveSocket, rejectSocket) => {
            if (adapterSocket) {
              resolveSocket(adapterSocket);
              return;
            }
            const timer = setTimeout(() => {
              pending = undefined;
              rejectSocket(new Error(`适配器未在 ${timeoutMs}ms 内回连监听端口`));
            }, timeoutMs);
            timer.unref?.();
            pending = (socket) => {
              clearTimeout(timer);
              resolveSocket(socket);
            };
          }),
        close: () => server.close(),
      });
    });
    server.on('connection', (socket) => {
      if (!adapterSocket) {
        adapterSocket = socket;
        pending?.(socket);
        return;
      }
      // info 后续连接视为桥接通道，与适配器套接字双向转发
      const pipe = (from: Socket, to: Socket): void => {
        from.on('data', (chunk) => to.write(chunk));
        from.once('close', () => to.destroy());
        from.once('error', () => to.destroy());
      };
      pipe(adapterSocket, socket);
      pipe(socket, adapterSocket);
    });
    server.listen(0, '127.0.0.1');
  });
}

/**
 * 启动回连模式调试会话
 *
 * 拉起适配器等待其拨回，再经桥接子进程接入 dapHost 传输宿主；
 * 会话关闭沿链路回收：桥接退出 → 回连断开 → 适配器终止。
 *
 * @param input 启动输入
 * @returns 调试会话宿主
 */
/** 上一次 socket 建连是否失败（用于恢复归因） */
let socketFailed = false;

export async function startDapSocketSession(input: DapSocketSessionInput): Promise<DapHostSession> {
  const backchannel = await listenDapBackchannel();
  const args = [...(input.args ?? []), `--client-addr=127.0.0.1:${backchannel.port}`];
  const adapter = spawn(input.command, args, {
    cwd: input.cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    // 反向连接适配器同样注入非交互环境，避免凭据/分页器阻塞握手。
    env: buildNonInteractiveEnv({ baseEnv: process.env, overrides: input.env }),
  });
  // info 提前截留适配器启动输出，会话建立后回灌，防止管道积压
  let earlyOutput = '';
  const collectOutput = (chunk: Buffer): void => {
    if (earlyOutput.length < 64 * 1024) {
      earlyOutput += chunk.toString('utf8');
    }
  };
  adapter.stdout?.on('data', collectOutput);
  adapter.stderr?.on('data', collectOutput);
  try {
    // info 竞速回连与子进程提前退出，退出时给出明确错误而非等满超时
    let exitReject: ((error: Error) => void) | undefined;
    adapter.once('exit', (code) => exitReject?.(new Error(`适配器在回连前退出（code ${code ?? 'unknown'}）`)));
    adapter.once('error', (error) => exitReject?.(new Error(error.message)));
    const connectionPromise = backchannel.waitForAdapter(input.socketTimeoutMs ?? 10_000);
    const exitPromise = new Promise<never>((_, reject) => {
      exitReject = reject;
    });
    // info 败者后续拒绝不再触发未处理告警
    connectionPromise.catch(() => undefined);
    exitPromise.catch(() => undefined);
    const adapterSocket = await Promise.race([connectionPromise, exitPromise]);
    const session = await startDapSession({
      command: process.execPath,
      args: ['-e', BRIDGE_SCRIPT, String(backchannel.port)],
      program: '',
      cwd: input.cwd,
      transport: 'socket',
      socketArgs: (hostPort: number) => ['-e', BRIDGE_SCRIPT, String(backchannel.port), String(hostPort)],
      autoHandshake: false,
      ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}),
    });
    // info 会话建立后输出直灌会话缓冲，并沿链路回收适配器与监听
    adapter.stdout?.off('data', collectOutput);
    adapter.stderr?.off('data', collectOutput);
    if (earlyOutput) {
      session.noteOutput(earlyOutput);
    }
    adapter.stdout?.on('data', (chunk: Buffer) => session.noteOutput(chunk.toString('utf8')));
    adapter.stderr?.on('data', (chunk: Buffer) => session.noteOutput(chunk.toString('utf8')));
    const teardown = (): void => {
      try {
        adapter.kill();
      } catch {
        // info 进程可能已退出
      }
      backchannel.close();
    };
    adapterSocket.once('close', teardown);
    // info 先失败后成功视为重连恢复：只统计真实恢复，首连不计入
    if (socketFailed) {
      socketFailed = false;
      recordConnectionRecovery({ surface: 'dap' });
    }
    return session;
  } catch (error) {
    socketFailed = true;
    recordConnectionFailure({ surface: 'dap', error, stage: 'socket-connect' });
    try {
      adapter.kill();
    } catch {
      // info 进程可能已退出
    }
    backchannel.close();
    throw error;
  }
}
