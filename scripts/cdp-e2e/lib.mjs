/** CDP e2e 基础库：启动/连接/超时/心跳/进程回收 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export const CACHE_DIR = path.resolve('node_modules/.cache/yuna-debug');
export const READY_FILE = path.join(CACHE_DIR, 'ready-ide.json');
export const OUT_DIR = path.join(CACHE_DIR, 'cdp-e2e');

/** 全局看门狗：超时强制退出，避免卡死 */
export function createWatchdog(ms, onTimeout) {
  const timer = setTimeout(() => {
    onTimeout?.(`全局超时 ${ms}ms`);
    process.exit(2);
  }, ms);
  timer.unref?.();
  return () => clearTimeout(timer);
}

/** 等待端口释放（渲染层固定加载 3000，端口被占用会连到旧实例） */
export async function waitPortFree(port, maxMs = 60_000) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const free = await new Promise((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port });
      const finish = (value) => {
        socket.destroy();
        resolve(value);
      };
      socket.setTimeout(1000);
      socket.once('connect', () => finish(false));
      socket.once('error', () => finish(true));
      socket.once('timeout', () => finish(false));
    });
    if (free) {
      return;
    }
    await sleep(1000);
  }
  throw new Error(`端口 ${port} 仍被占用，无法启动干净的 IDE 实例`);
}

/** 启动 IDE 调试进程（等价 start:debug:ide 的环境变量） */
export async function launchIde() {
  await waitPortFree(3000);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(READY_FILE, { force: true });
  const log = fs.openSync(path.join(OUT_DIR, 'vite.log'), 'a');
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      YUNA_DEBUG_CDP_PORT: '9224',
      YUNA_DEBUG_INSPECT_PORT: '9231',
      YUNA_DEBUG_USER_DATA: 'node_modules/.cache/yuna-debug-userdata-ide2',
      YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
      YUNA_DEBUG_STARTUP: 'ide',
    },
    stdio: ['ignore', log, log],
  });
  return child;
}

/** 等待 ready-ide.json，同时检查启动进程存活 */
export async function waitReady(child, maxMs = 180_000) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error(`IDE 进程提前退出，code=${child.exitCode}`);
    }
    if (fs.existsSync(READY_FILE)) {
      try {
        const ready = JSON.parse(fs.readFileSync(READY_FILE, 'utf8'));
        if (ready.cdpPort) return ready;
      } catch {
        // 文件写入中，继续轮询
      }
    }
    await sleep(2000);
  }
  throw new Error('等待 ready-ide.json 超时');
}

/** 回收本脚本启动的进程树（仅指定 PID） */
export function killTree(pid) {
  if (!pid) return;
  try {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    // 忽略清理失败
  }
}

/** CDP 连接与调用 */
export async function connectCdp(port, callTimeoutMs = 15_000) {
  let page = null;
  let allPages = [];
  const deadline = Date.now() + 20_000;
  while (!page && Date.now() < deadline) {
    const list = await (
      await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(5000),
      })
    ).json();
    const pages = list.filter((t) => t.type === 'page' && t.title !== 'DevTools');
    allPages = pages.map((t) => ({ title: t.title, url: t.url }));
    const idePages = pages.filter((t) => /ide\.html/i.test(t.url));
    const hostPages = idePages.filter((t) => !/[?&]surface=/.test(t.url));
    page = hostPages[0] ?? idePages[0] ?? pages[0] ?? null;
    if (!page) {
      await sleep(1000);
    }
  }
  if (!page) throw new Error('未找到 IDE 页面');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP WebSocket 连接失败'));
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    const waiter = pending.get(msg.id);
    if (waiter) {
      pending.delete(msg.id);
      waiter(msg);
    }
  };
  const call = (method, params = {}, timeoutMs = callTimeoutMs) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} 超时 ${timeoutMs}ms`));
      }, timeoutMs);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ws, page, call, allPages };
}

/** 等待条件成立（有界轮询） */
export async function poll(fn, predicate, maxMs, intervalMs = 1500, signal) {
  const deadline = Date.now() + maxMs;
  let last;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error('wave-aborted');
    last = await fn();
    if (predicate(last)) return last;
    await sleep(intervalMs);
  }
  throw new Error(`轮询超时 ${maxMs}ms，最后结果=${JSON.stringify(last)?.slice(0, 300)}`);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
