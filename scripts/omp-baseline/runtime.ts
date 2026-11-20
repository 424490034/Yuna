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
  /** 主进程 Inspector 端口 */
  inspectPort?: number;
}

/** 基线启动端口组。 */
export interface LaunchPorts {
  /** Vite 开发端口 */
  devPort: number;
  /** 渲染层 CDP 端口 */
  cdpPort: number;
  /** 主进程 Inspector 端口 */
  inspectPort: number;
}

/** 基线默认端口：与日常开发端口隔离。 */
export const DEFAULT_LAUNCH_PORTS: LaunchPorts = {
  devPort: 3010,
  cdpPort: 9225,
  inspectPort: 9232,
};

/** 解析端口覆盖值，非法时回退默认值。 */
function parsePortOverride(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return fallback;
  }
  return parsed;
}

/**
 * 解析基线启动端口：默认值可被 OMP_BASELINE_* 环境变量覆盖。
 *
 * 同机并行跑前后对比时，两侧需要使用不同端口，避免 CDP 连到对方的页面。
 */
export function resolveLaunchPorts(env: NodeJS.ProcessEnv): LaunchPorts {
  return {
    devPort: parsePortOverride(env.OMP_BASELINE_DEV_PORT, DEFAULT_LAUNCH_PORTS.devPort),
    cdpPort: parsePortOverride(env.OMP_BASELINE_CDP_PORT, DEFAULT_LAUNCH_PORTS.cdpPort),
    inspectPort: parsePortOverride(
      env.OMP_BASELINE_INSPECT_PORT,
      DEFAULT_LAUNCH_PORTS.inspectPort,
    ),
  };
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
    ...(typeof value.inspectPort === 'number' ? { inspectPort: value.inspectPort } : {}),
  };
}

/**
 * 从 Chrome 目标列表里选择 IDE 页面。
 *
 * 优先取 URL 命中 IDE 页面的目标：启动早期可能存在其他窗口页面，
 * 直接取首个页面会连到没有 yunaShell 的目标，导致后续等待 preload 超时。
 */
export function pickIdeTarget(value: unknown): string {
  if (!Array.isArray(value)) {
    return '';
  }
  const pages = value.filter(
    (entry): entry is Record<string, unknown> =>
      isRecord(entry) &&
      entry.type === 'page' &&
      entry.title !== 'DevTools' &&
      typeof entry.webSocketDebuggerUrl === 'string',
  );
  const idePage = pages.find(
    (entry) => typeof entry.url === 'string' && /\/packages\/ide\//.test(entry.url),
  );
  const picked = idePage ?? pages[0];
  return picked ? String(picked.webSocketDebuggerUrl ?? '') : '';
}

/** 启动 IDE 调试进程，独立用户目录避免污染日常配置。 */
export function launchIde(): ChildProcess {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(READY_DIR, { recursive: true });
  fs.rmSync(READY_FILE, { force: true });
  const log = fs.openSync(LAUNCH_LOG, 'a');
  // info 基线固定独立开发端口：避免 3000 被占用后 Vite 自动漂移到 3001，导致浏览器窗口仍指向 3000
  const ports = resolveLaunchPorts(process.env);
  const devPort = String(ports.devPort);
  return spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', devPort, '--strictPort'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: devPort,
      YUNA_DEBUG_CDP_PORT: String(ports.cdpPort),
      YUNA_DEBUG_INSPECT_PORT: String(ports.inspectPort),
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
  // info 启动早期页面目标可能尚未注册，短暂轮询避免直接判定失败
  const deadline = Date.now() + 20_000;
  let targetUrl = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(5000),
      });
      targetUrl = pickIdeTarget(await response.json());
    } catch {
      targetUrl = '';
    }
    if (targetUrl) {
      break;
    }
    await sleep(1000);
  }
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
