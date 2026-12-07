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
  await waitPortFree(Number(process.env.PORT) || 3000);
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
    if (child && (typeof child.exitCode === 'number' || child.signalCode)) {
      throw new Error(`IDE 进程提前退出，code=${child.exitCode ?? child.signalCode}`);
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

/** 读取 CDP 页面目标（过滤 DevTools 面板） */
export async function listPages(port) {
  const list = await (
    await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(5000),
    })
  ).json();
  return list.filter((t) => t.type === 'page' && t.title !== 'DevTools');
}

/** 控制台文本拼接（Runtime.consoleAPICalled 与 Log.entryAdded 双来源） */
function readConsoleArgs(params) {
  const args = Array.isArray(params?.args) ? params.args : [];
  return args
    .map((arg) => arg?.value ?? arg?.description ?? arg?.unserializableValue ?? '')
    .join(' ');
}

/** 打开指定页面目标的 CDP 会话（含控制台文本采集） */
async function openSession(page, callTimeoutMs) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP WebSocket 连接失败'));
  });
  let seq = 0;
  const pending = new Map();
  const consoleMessages = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id == null) {
      if (msg.method === 'Runtime.consoleAPICalled') {
        consoleMessages.push(readConsoleArgs(msg.params));
      } else if (msg.method === 'Log.entryAdded') {
        consoleMessages.push(msg.params?.entry?.text ?? '');
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const detail = msg.params?.exceptionDetails;
        consoleMessages.push(detail?.exception?.description ?? detail?.text ?? '');
      }
      if (consoleMessages.length > 4000) {
        consoleMessages.splice(0, consoleMessages.length - 4000);
      }
      return;
    }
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
  return { ws, page, call, consoleMessages };
}

/** CDP 连接与调用（默认连宿主页面：无 surface 参数的 ide 页面） */
export async function connectCdp(port, callTimeoutMs = 15_000) {
  let page = null;
  let allPages = [];
  const deadline = Date.now() + 20_000;
  while (!page && Date.now() < deadline) {
    const pages = await listPages(port);
    allPages = pages.map((t) => ({ title: t.title, url: t.url }));
    const idePages = pages.filter((t) => /ide\.html/i.test(t.url));
    const hostPages = idePages.filter((t) => !/[?&]surface=/.test(t.url));
    page = hostPages[0] ?? idePages[0] ?? pages[0] ?? null;
    if (!page) {
      await sleep(1000);
    }
  }
  if (!page) throw new Error('未找到 IDE 页面');
  const session = await openSession(page, callTimeoutMs);
  return { ...session, allPages };
}

/** 按 URL 匹配等待并连接页面目标（如 surface=editor 的编辑器窗口） */
export async function connectCdpPage(port, matcher, options = {}) {
  const { callTimeoutMs = 15_000, maxWaitMs = 120_000 } = options;
  const deadline = Date.now() + maxWaitMs;
  let seen = [];
  while (Date.now() < deadline) {
    const pages = await listPages(port);
    seen = pages.map((t) => t.url);
    const page = pages.find((t) => matcher(t.url, t));
    if (page) {
      const session = await openSession(page, callTimeoutMs);
      return { ...session, allPages: pages.map((t) => ({ title: t.title, url: t.url })) };
    }
    await sleep(500);
  }
  throw new Error(`未找到匹配页面 ${maxWaitMs}ms，已见=${JSON.stringify(seen).slice(0, 400)}`);
}

/** 开启控制台与日志事件域（此后 consoleAPICalled 才会到达） */
export async function enableConsole(cdp) {
  await cdp.call('Runtime.enable');
  await cdp.call('Log.enable');
}

/** 读取已采集的控制台文本 */
export function getConsoleText(cdp) {
  return cdp.consoleMessages.join('\n');
}

/** 等待控制台出现指定文本（初始化完成日志判据） */
export async function waitConsole(cdp, pattern, maxMs) {
  return poll(() => getConsoleText(cdp), (text) => pattern.test(text), maxMs, 1000);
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
