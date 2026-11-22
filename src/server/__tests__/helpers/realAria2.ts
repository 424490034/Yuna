import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Aria2RpcClient } from '../../core/aria2RpcClient';
import { Aria2DownloadCore } from '../../core/downloadCore';
import type { TaskDto } from '../../core/types';

/** 真实引擎启动选项 */
export interface RealAria2Options {
  /** 并发下载上限 */
  maxConcurrentDownloads?: number;
  /** 下载目录，未指定时创建临时目录 */
  dir?: string;
  /** 固定 RPC 端口，用于同一进程生命周期内重启 */
  port?: number;
  /** 固定 RPC 密钥，用于同一进程生命周期内重启 */
  secret?: string;
  /** 会话文件路径，启用跨进程队列恢复 */
  sessionFile?: string;
  /** 会话保存间隔秒数 */
  saveSessionIntervalSeconds?: number;
}

/** 真实 aria2 会话 */
export interface RealAria2Session {
  /** 下载核心 */
  core: Aria2DownloadCore;
  /** RPC 客户端 */
  rpc: Aria2RpcClient;
  /** 下载目录 */
  dir: string;
  /** RPC 端口 */
  port: number;
  /** RPC 密钥 */
  secret: string;
  /** 会话文件 */
  sessionFile?: string;
  /** 引擎版本 */
  version: string;
  /** 停止引擎并清理临时目录 */
  stop: () => Promise<void>;
}

/**
 * 延时等待
 * @param ms 毫秒
 */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 在 PATH 中查找可执行文件
 * @param name 可执行文件名
 * @returns 完整路径或 null
 */
const findOnPath = (name: string): string | null => {
  const pathValue = process.env.PATH ?? '';
  for (const dir of pathValue.split(path.delimiter)) {
    if (!dir) {
      continue;
    }
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
};

/**
 * 解析真实 aria2 可执行文件
 * 优先环境变量，其次仓库内置二进制，最后查找 PATH
 * @returns 可执行文件路径，缺失时返回 null
 */
export const resolveRealAria2Binary = (): string | null => {
  const override = process.env.YUNA_ARIA2_BIN?.trim();
  if (override && fs.existsSync(override)) {
    return override;
  }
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
  if (fs.existsSync(bundled)) {
    return bundled;
  }
  return findOnPath(name);
};

/**
 * 解析测试用 CA 证书链
 * 优先环境变量，其次仓库内置证书链
 * @returns CA 证书路径，缺失时返回 null
 */
const resolveRealAria2CaCert = (): string | null => {
  const override = process.env.YUNA_ARIA2_CA_CERTIFICATE?.trim();
  if (override && fs.existsSync(override)) {
    return override;
  }
  const bundled = path.resolve(
    process.cwd(),
    'assets',
    'aria2',
    'ca-bundle.crt',
  );
  return fs.existsSync(bundled) ? bundled : null;
};

/**
 * 获取本地空闲端口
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
 * @param timeoutMs 超时毫秒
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
 * 启动真实 aria2 引擎并构造下载核心
 * @param options 启动选项
 * @returns aria2 会话
 */
export const startRealAria2 = async (
  options: RealAria2Options = {},
): Promise<RealAria2Session> => {
  const binary = resolveRealAria2Binary();
  if (!binary) {
    throw new Error('未找到 aria2c 可执行文件');
  }
  const ownedDir = !options.dir;
  const dir =
    options.dir ??
    (await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-aria2-e2e-')));
  const port = options.port ?? (await getFreePort());
  const secret =
    options.secret ?? `yuna-e2e-${process.pid}-${Date.now()}`;
  const maxConcurrent = options.maxConcurrentDownloads ?? 4;
  const caCert = resolveRealAria2CaCert();
  const sessionFile = options.sessionFile;
  const sessionArgs = sessionFile
    ? [
        `--save-session=${sessionFile}`,
        `--save-session-interval=${options.saveSessionIntervalSeconds ?? 1}`,
        '--force-save=true',
        ...(fs.existsSync(sessionFile) ? [`--input-file=${sessionFile}`] : []),
      ]
    : [];
  const child = spawn(
    binary,
    [
      '--no-conf=true',
      '--enable-rpc=true',
      '--rpc-listen-all=false',
      `--rpc-listen-port=${port}`,
      `--rpc-secret=${secret}`,
      `--dir=${dir}`,
      '--allow-overwrite=true',
      '--auto-file-renaming=false',
      '--continue=false',
      `--max-concurrent-downloads=${maxConcurrent}`,
      '--split=1',
      '--max-connection-per-server=1',
      '--min-split-size=1M',
      '--file-allocation=none',
      '--auto-save-interval=0',
      '--summary-interval=0',
      '--console-log-level=warn',
      '--log-level=warn',
      '--no-proxy=localhost,127.0.0.1',
      `--stop-with-process=${process.pid}`,
      ...(caCert ? [`--ca-certificate=${caCert}`] : []),
      ...sessionArgs,
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stderr = '';
  child.stdout?.on('data', () => undefined);
  child.stderr?.on('data', (data: Buffer) => {
    stderr = `${stderr}${data.toString()}`.slice(-4096);
  });

  const rpc = new Aria2RpcClient({
    url: `http://127.0.0.1:${port}/jsonrpc`,
    secret,
    timeoutMs: 5000,
  });
  const deadline = Date.now() + 10_000;
  let version = 'unknown';
  for (;;) {
    if (child.exitCode !== null) {
      throw new Error(
        `aria2 启动失败（退出码 ${String(child.exitCode)}）：${stderr}`,
      );
    }
    try {
      const info = await rpc.call<{ version?: string }>('aria2.getVersion');
      version = info.version ?? 'unknown';
      break;
    } catch {
      if (Date.now() > deadline) {
        child.kill('SIGKILL');
        throw new Error(`aria2 RPC 未就绪：${stderr}`);
      }
      await delay(100);
    }
  }

  const core = new Aria2DownloadCore({
    rpc,
    policy: { defaultDir: dir, allowedDirs: [dir] },
    allowedSchemes: ['http', 'https', 'magnet'],
    maxTasksPerAdd: 50,
  });

  return {
    core,
    rpc,
    dir,
    port,
    secret,
    ...(sessionFile ? { sessionFile } : {}),
    version,
    stop: async () => {
      try {
        await rpc.call('aria2.shutdown');
      } catch {
        try {
          await rpc.call('aria2.forceShutdown');
        } catch {
          // 引擎可能已退出
        }
      }
      if (!(await waitExit(child, 4000))) {
        child.kill('SIGKILL');
        await waitExit(child, 3000);
      }
      if (ownedDir) {
        await fsp.rm(dir, { recursive: true, force: true });
      }
    },
  };
};

/**
 * 轮询等待任务进入指定状态
 * @param core 下载核心
 * @param gid 任务 ID
 * @param statuses 目标状态
 * @param timeoutMs 超时毫秒
 * @returns 任务快照
 */
export const waitForTaskStatus = async (
  core: Aria2DownloadCore,
  gid: string,
  statuses: readonly string[],
  timeoutMs = 30_000,
): Promise<TaskDto> => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const task = await core.getTask(gid);
    if (statuses.includes(task.status)) {
      return task;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `任务 ${gid} 未进入 ${statuses.join('/')}，当前 ${task.status}`,
      );
    }
    await delay(100);
  }
};

/**
 * 轮询等待条件成立
 * @param predicate 条件
 * @param timeoutMs 超时毫秒
 */
export const waitForCondition = async (
  predicate: () => Promise<boolean>,
  timeoutMs = 15_000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error('等待条件超时');
    }
    await delay(100);
  }
};
