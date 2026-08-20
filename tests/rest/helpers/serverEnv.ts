/**
 * 被测 nodeServer 环境探测与启动
 *
 * 端口来源优先级：
 * 1. 环境变量 AI_TEST_PORT（显式指定）
 * 2. 已运行实例（dev 默认端口 13114 起，端口占用会 +1 递增，探测 13114~13130）
 * 3. AI_TEST_LAUNCH=1 时自动拉起 pnpm start（vite 会通过 vite-plugin-electron 拉起 Electron 主进程）
 *
 * 全部失败返回 null，并输出手动启动指引（运行日志见项目根 output.txt）。
 */

import { spawn } from 'node:child_process';

// 默认 dev 端口起始值（与 nodeServer/index.ts 一致），占用后自动 +1
const DEFAULT_PORT_START = 13114;
const DEFAULT_PORT_END = 13130;
const READY_TIMEOUT_MS = 120_000;
const PROBE_INTERVAL_MS = 3000;

// 就绪探测端点（无副作用、无必填参数）
const READY_PATH = '/api/ai/control/query';

let cachedPort: number | null | undefined;

/** 探测单个端口上的 nodeServer 是否就绪 */
async function probePort(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${READY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** 等待端口范围中任一就绪（轮询） */
async function waitAnyReady(
  ports: number[],
  timeoutMs: number,
): Promise<number | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const port of ports) {
      if (await probePort(port)) {
        return port;
      }
    }
    await new Promise((r) => setTimeout(r, PROBE_INTERVAL_MS));
  }
  return null;
}

/**
 * 解析被测 nodeServer 端口
 * @returns 端口号，或 null（无法连上被测服务）
 */
export async function resolveServerPort(): Promise<number | null> {
  if (cachedPort !== undefined) {
    return cachedPort;
  }

  // 默认探测范围
  const defaultPorts: number[] = [];
  for (let port = DEFAULT_PORT_START; port <= DEFAULT_PORT_END; port += 1) {
    defaultPorts.push(port);
  }

  // 1. 显式指定端口
  const explicit = process.env.AI_TEST_PORT;
  if (explicit) {
    const port = Number(explicit);
    if (Number.isInteger(port) && port > 0) {
      const ready = await waitAnyReady([port], 5000);
      if (ready !== null) {
        cachedPort = port;
        return port;
      }
      console.warn(`[serverEnv] AI_TEST_PORT=${port} 未就绪，尝试自动探测默认端口`);
    }
  }

  // 2. 探测已运行实例
  const running = await waitAnyReady(defaultPorts, 5000);
  if (running !== null) {
    cachedPort = running;
    return running;
  }

  // 3. 自动启动（需显式开启）
  if (process.env.AI_TEST_LAUNCH === '1') {
    console.log('[serverEnv] 未发现运行中的 nodeServer，尝试自动启动 pnpm start ...');
    spawn('pnpm', ['start'], {
      cwd: process.cwd(),
      detached: true,
      stdio: 'ignore',
      shell: true,
    });
    const launched = await waitAnyReady(defaultPorts, READY_TIMEOUT_MS);
    if (launched !== null) {
      cachedPort = launched;
      return launched;
    }
  }

  console.error(
    '[serverEnv] 无法连上 nodeServer。请先启动应用（pnpm start 或已打包程序），' +
      '或用 AI_TEST_PORT=<port> 指定端口（默认 13114，占用自动 +1）。' +
      '运行日志见项目根 output.txt。',
  );
  cachedPort = null;
  return null;
}
