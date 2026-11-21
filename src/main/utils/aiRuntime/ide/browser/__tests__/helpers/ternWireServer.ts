// info 线路测试辅助：在进程内启动真实 node:net 服务，逐行回调并支持清理

import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** 服务端每收到一行时的回调 */
export type TernTestLineHandler = (
  line: string,
  socket: Socket,
  lineIndex: number,
) => void;

/** 测试服务端句柄 */
export interface TernTestServerHandle {
  /** 客户端应连接的套接字路径 */
  socketPath: string;
  /** 累计接受过的连接数 */
  connectionCount(): number;
  /** 关闭服务、断开所有连接并删除临时目录 */
  close(): Promise<void>;
}

/** 解析平台对应的测试套接字路径与临时目录 */
async function resolveSocketPath(): Promise<{ dir: string; socketPath: string }> {
  /** 本次测试独享的临时目录 */
  const dir = await mkdtemp(join(tmpdir(), 'yuna-tern-wire-'));
  if (process.platform === 'win32') {
    /** Windows 命名管道名，附加随机后缀避免并发冲突 */
    const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return { dir, socketPath: `\\\\.\\pipe\\yuna-tern-wire-${suffix}` };
  }
  return { dir, socketPath: join(dir, 'tern.sock') };
}

/** 启动真实测试服务；handler 收到完整 JSONL 行与连接句柄 */
export async function startTernTestServer(
  handler: TernTestLineHandler,
): Promise<TernTestServerHandle> {
  /** 套接字路径与临时目录 */
  const { dir, socketPath } = await resolveSocketPath();
  /** 当前仍存活的连接集合 */
  const sockets = new Set<Socket>();
  /** 累计连接数 */
  let connections = 0;
  /** 真实 TCP/管道服务 */
  const server: Server = createServer((socket) => {
    connections += 1;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
    /** 当前连接的行缓冲 */
    let buffer = '';
    /** 当前连接内已回调的行序号 */
    let lineIndex = 0;
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      /** 下一个换行位置 */
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        /** 去掉换行后交给测试用例的完整行 */
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        handler(line, socket, lineIndex);
        lineIndex += 1;
        newline = buffer.indexOf('\n');
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => resolve());
  });
  return {
    socketPath,
    connectionCount: () => connections,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    },
  };
}
