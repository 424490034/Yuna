import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Aria2SegmentEngine } from '../../src/main/utils/downloadBridge/aria2SegmentEngine';
import type { MediaSegmentEngine } from '../../src/main/utils/downloadBridge/mediaSegmentEngine';
import { Aria2RpcClient } from './aria2Rpc';

/** 本地 aria2 会话 */
export interface Aria2Session {
  /** 生产分片引擎适配 */
  engine: MediaSegmentEngine;
  /** RPC 客户端 */
  client: Aria2RpcClient;
  /** 引擎版本 */
  version: string;
  /** 引擎标准错误尾部 */
  stderr: () => string;
  /** 停止引擎 */
  stop: () => Promise<void>;
}

/**
 * 延时等待
 * @param ms 毫秒
 */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 解析 aria2c 可执行文件
 * @returns 可执行文件路径
 */
export const resolveAria2Binary = (): string => {
  const name = process.platform === 'win32' ? 'aria2c.exe' : 'aria2c';
  const bundled = path.resolve(
    process.cwd(),
    'assets',
    'aria2',
    process.platform,
    process.arch,
    'engine',
    name,
  );
  return fs.existsSync(bundled) ? bundled : name;
};

/**
 * 获取空闲端口
 * @returns 端口号
 */
const getFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

/**
 * 等待子进程退出
 * @param child 子进程
 * @param timeoutMs 超时
 * @returns 是否已退出
 */
const waitExit = (child: ChildProcess, timeoutMs: number): Promise<boolean> =>
  new Promise((resolve) => {
    if (child.exitCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = (): void => {
      clearTimeout(timer);
      resolve(true);
    };
    child.once('exit', onExit);
  });

/**
 * 启动本地 aria2 引擎
 * @param downloadDir 默认下载目录
 * @returns 引擎会话
 */
export const startAria2 = async (
  downloadDir: string,
): Promise<Aria2Session> => {
  const binary = resolveAria2Binary();
  const caCert = path.resolve(process.cwd(), 'assets', 'aria2', 'ca-bundle.crt');
  const port = await getFreePort();
  const secret = `yuna-e2e-${process.pid}-${Date.now()}`;
  const args = [
    '--no-conf=true',
    '--enable-rpc=true',
    '--rpc-listen-all=false',
    `--rpc-listen-port=${port}`,
    `--rpc-secret=${secret}`,
    '--rpc-max-request-size=10M',
    `--dir=${downloadDir}`,
    '--allow-overwrite=true',
    '--auto-file-renaming=false',
    '--continue=false',
    '--max-concurrent-downloads=8',
    '--split=1',
    '--max-connection-per-server=1',
    '--min-split-size=1M',
    '--file-allocation=none',
    '--check-integrity=false',
    '--auto-save-interval=0',
    '--no-proxy=localhost,127.0.0.1',
    '--summary-interval=0',
    '--console-log-level=warn',
    '--log-level=warn',
    `--stop-with-process=${process.pid}`,
    ...(fs.existsSync(caCert) ? [`--ca-certificate=${caCert}`] : []),
  ];
  const child = spawn(binary, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stdout?.on('data', () => undefined);
  child.stderr?.on('data', (data: Buffer) => {
    stderr = `${stderr}${data.toString()}`.slice(-4096);
  });
  const client = new Aria2RpcClient({ port, secret });
  const deadline = Date.now() + 10_000;
  for (;;) {
    if (child.exitCode !== null) {
      throw new Error(`aria2 启动失败（退出码 ${String(child.exitCode)}）：${stderr}`);
    }
    try {
      const info = await client.call<{ version?: string }>(
        'aria2.getVersion',
        [],
      );
      const version = info.version ?? 'unknown';
      return {
        engine: new Aria2SegmentEngine(client),
        client,
        version,
        stderr: () => stderr,
        stop: async () => {
          try {
            await client.call('aria2.shutdown', []);
          } catch {
            try {
              await client.call('aria2.forceShutdown', []);
            } catch {
              // 引擎可能已退出
            }
          }
          if (await waitExit(child, 4000)) {
            return;
          }
          child.kill('SIGKILL');
          await waitExit(child, 3000);
        },
      };
    } catch {
      if (Date.now() > deadline) {
        child.kill('SIGKILL');
        throw new Error(`aria2 RPC 未就绪：${stderr}`);
      }
      await delay(100);
    }
  }
};
