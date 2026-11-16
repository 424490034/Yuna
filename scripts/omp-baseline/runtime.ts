/** 基线运行环境：启动 IDE、连接 CDP、轮询就绪与清理进程。 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** 基线运行缓存目录。 */
export const CACHE_DIR = path.resolve('node_modules/.cache/omp-baseline');
/** IDE 调试就绪目录，主进程固定写入此处。 */
export const READY_DIR = path.resolve('node_modules/.cache/yuna-debug');
/** 调试启动就绪文件。 */
export const READY_FILE = path.join(READY_DIR, 'ready-ide.json');
/** 调试启动日志文件。 */
export const LAUNCH_LOG = path.join(CACHE_DIR, 'vite.log');

/** 调试启动返回的就绪信息。 */
export interface ReadyInfo {
  cdpPort: number;
  pid?: number;
  nodeServerPort?: number;
}

/** 最小 CDP 客户端。 */
export interface CdpClient {
  ws: WebSocket;
  call: (method: string, params?: Record<string, unknown>, timeoutMs?: number) => Promise<unknown>;
}

/** 判断未知值是否为普通对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解析就绪文件内容，兼容 nodeServerPort 与 servePort 两种字段名。 */
export function parseReadyInfo(value: unknown): ReadyInfo | null {
  if (!isRecord(value) || typeof value.cdpPort !== 'number') {
    return null;
  }
  const nodeServerPort =
    typeof value.nodeServerPort === 'number'
      ? value.nodeServerPort
      : typeof value.servePort === 'number'
        ? value.servePort
        : undefined;
  return {
    cdpPort: value.cdpPort,
    ...(typeof value.pid === 'number' ? { pid: value.pid } : {}),
    ...(nodeServerPort !== undefined ? { nodeServerPort } : {}),
  };
}

/** 从 Chrome 目标列表里选择 IDE 页面。 */
function pickIdeTarget(value: unknown): string {
  if (!Array.isArray(value)) {
    return '';
  }
  for (const entry of value) {
    if (!isRecord(entry) || entry.type !== 'page' || entry.title === 'DevTools') {
      continue;
    }
    if (typeof entry.webSocketDebuggerUrl === 'string') {
      return entry.webSocketDebuggerUrl;
    }
  }
  return '';
}

/** 启动 IDE 调试进程，独立用户目录避免污染日常配置。 */
export function launchIde(): ChildProcess {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(READY_DIR, { recursive: true });
  fs.rmSync(READY_FILE, { force: true });
  const log = fs.openSync(LAUNCH_LOG, 'a');
  // info 基线固定独立开发端口：避免 3000 被占用后 Vite 自动漂移到 3001，导致浏览器窗口仍指向 3000
  const devPort = '3010';
  return spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', devPort, '--strictPort'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: devPort,
      YUNA_DEBUG_CDP_PORT: '9225',
      YUNA_DEBUG_INSPECT_PORT: '9232',
      YUNA_DEBUG_USER_DATA: 'node_modules/.cache/yuna-debug-userdata-omp-baseline',
      YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
      YUNA_DEBUG_STARTUP: 'ide',
      YUNA_CHAT_LATENCY_TRACE: '1',
      YUNA_CHAT_LATENCY_SAMPLE: '1',
      // info 基线关闭投机读，避免并行预读候选路径异常干扰工具轮稳定性
      YUAN_SPECULATIVE_READ: '0',
    },
    stdio: ['ignore', log, log],
  });
}

/** 等待 ready-ide.json 出现并返回就绪信息。 */
export async function waitReady(child: ChildProcess, maxMs = 180_000): Promise<ReadyInfo> {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`IDE 启动前退出 code=${child.exitCode}`);
    }
    if (fs.existsSync(READY_FILE)) {
      try {
        const parsed = parseReadyInfo(JSON.parse(fs.readFileSync(READY_FILE, 'utf8')) as unknown);
        if (parsed) {
          return parsed;
        }
      } catch {
        // 文件写入中，继续轮询。
      }
    }
    await sleep(2000);
  }
  throw new Error('等待 ready-ide.json 超时');
}

/** 关闭 IDE 进程树。 */
export function killTree(pid?: number): void {
  if (!pid) {
    return;
  }
  try {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    // 清理失败不影响基线产物。
  }
}

/** 连接 IDE 页面 CDP。 */
export async function connectCdp(port: number, callTimeoutMs = 30_000): Promise<CdpClient> {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(5000),
  });
  const targetUrl = pickIdeTarget(await response.json());
  if (!targetUrl) {
    throw new Error('未找到 IDE 页面 CDP 目标');
  }
  const ws = new WebSocket(targetUrl);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('CDP WebSocket 连接失败'));
  });
  let sequence = 0;
  const pending = new Map<number, (message: unknown) => void>();
  ws.onmessage = (event) => {
    let message: unknown;
    try {
      message = JSON.parse(String(event.data)) as unknown;
    } catch {
      return;
    }
    if (!isRecord(message) || typeof message.id !== 'number') {
      return;
    }
    pending.get(message.id)?.(message);
  };
  const call = (
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = callTimeoutMs,
  ): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} 超时 ${timeoutMs}ms`));
      }, timeoutMs);
      pending.set(id, (message) => {
        clearTimeout(timer);
        if (isRecord(message) && message.error) {
          reject(new Error(JSON.stringify(message.error)));
          return;
        }
        resolve(isRecord(message) ? message.result : undefined);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ws, call };
}

/** 轮询直到 predicate 成立。 */
export async function poll<T>(
  fn: () => Promise<T>,
  predicate: (value: T) => boolean,
  maxMs: number,
  intervalMs = 1500,
  signal?: AbortSignal,
): Promise<T> {
  const deadline = Date.now() + maxMs;
  let last: T | undefined;
  while (Date.now() < deadline) {
    if (signal?.aborted) {
      throw new Error('scenario-aborted');
    }
    last = await fn();
    if (predicate(last)) {
      return last;
    }
    await sleep(intervalMs);
  }
  throw new Error(`轮询超时 ${maxMs}ms，最后值=${JSON.stringify(last)?.slice(0, 300)}`);
}

/** 延时。 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
