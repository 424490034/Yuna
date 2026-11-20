// info 桌面验收通用工具：进程拉起/收尾、CDP 连接、nodeServer 请求、截图统计与主进程 Inspector 查询
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import WebSocket from 'ws';
import type {
  ApplicationMenuSnapshot,
  ReadyInfo,
  ScreenshotStats,
} from './types';

// info 默认请求超时
const REQUEST_TIMEOUT_MS = 60_000;

// info 等待固定间隔
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// info 轮询 JSON 端点直到成功
export async function waitForJson<T>(
  url: string,
  timeoutMs = 60_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok) {
        return (await response.json()) as T;
      }
    } catch (error) {
      lastError = String(error);
    }
    await sleep(500);
  }
  throw new Error(`等待 JSON 超时: ${url} ${lastError}`);
}

// info POST 到 nodeServer
export async function postApi<T>(
  servePort: number,
  urlPath: string,
  body: unknown,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const response = await fetch(`http://127.0.0.1:${servePort}/api${urlPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`POST ${urlPath} 失败 ${response.status}: ${text.slice(0, 300)}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

// info 通过 Inspector 在主进程执行表达式并解析 JSON 返回值
export async function inspectorEval(
  inspectPort: number,
  expression: string,
): Promise<unknown> {
  const targets = await waitForJson<Array<{ webSocketDebuggerUrl?: string }>>(
    `http://127.0.0.1:${inspectPort}/json/list`,
    30_000,
  );
  const target = targets.find((item) => item.webSocketDebuggerUrl);
  if (!target?.webSocketDebuggerUrl) {
    throw new Error('主进程 Inspector 未提供可连接目标');
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  try {
    return await new Promise<unknown>((resolve, reject) => {
      const id = Math.floor(Math.random() * 1_000_000);
      const timer = setTimeout(() => reject(new Error('Inspector 执行超时')), 15_000);
      socket.on('message', (raw) => {
        const message = JSON.parse(String(raw)) as {
          id?: number;
          result?: { result?: { value?: unknown } };
          error?: { message?: string };
        };
        if (message.id !== id) {
          return;
        }
        clearTimeout(timer);
        if (message.error) {
          reject(new Error(message.error.message ?? 'Inspector 执行失败'));
          return;
        }
        const exception = (
          message.result as
            | { exceptionDetails?: { exception?: { description?: string } } }
            | undefined
        )?.exceptionDetails;
        if (exception) {
          reject(
            new Error(
              exception.exception?.description ?? 'Inspector 表达式抛出异常',
            ),
          );
          return;
        }
        const value = message.result?.result?.value;
        resolve(typeof value === 'string' ? JSON.parse(value) : value);
      });
      socket.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, returnByValue: true, awaitPromise: false },
        }),
      );
    });
  } finally {
    socket.close();
  }
}

// info 读取主进程窗口位置与可见性
export async function readMainWindows(
  inspectPort: number,
): Promise<
  Array<{
    title: string;
    url: string;
    bounds: { x: number; y: number; width: number; height: number };
    visible: boolean;
  }>
> {
  const expression = `(() => {
    const electron = process.mainModule.require('electron');
    return JSON.stringify(electron.BrowserWindow.getAllWindows().map((win) => ({
      title: win.getTitle(),
      url: win.webContents.getURL(),
      bounds: win.getBounds(),
      visible: win.isVisible(),
    })));
  })()`;
  return (await inspectorEval(inspectPort, expression)) as Array<{
    title: string;
    url: string;
    bounds: { x: number; y: number; width: number; height: number };
    visible: boolean;
  }>;
}

// info 读取 Electron 应用菜单（含递归子菜单）
export async function readApplicationMenu(
  inspectPort: number,
): Promise<ApplicationMenuSnapshot[]> {
  const expression = `(() => {
    const electron = process.mainModule.require('electron');
    const menu = electron.Menu.getApplicationMenu();
    const map = (items) => (items ?? []).map((item) => ({
      label: item.label ?? '',
      role: item.role ?? '',
      accelerator: item.accelerator ?? '',
      enabled: item.enabled !== false,
      submenu: item.submenu ? map(item.submenu.items) : [],
    }));
    return JSON.stringify(menu ? map(menu.items) : []);
  })()`;
  return (await inspectorEval(inspectPort, expression)) as ApplicationMenuSnapshot[];
}

// info 连接渲染进程 CDP
export async function connectRenderer(cdpPort: number): Promise<Browser> {
  return chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
}

// info 从连接中挑出主渲染页面（等待页面稳定）
export async function findMainPage(
  browser: Browser,
  timeoutMs = 60_000,
): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const pages = browser
      .contexts()
      .flatMap((context) => context.pages())
      .filter((page) => page.url().includes('index.html'));
    if (pages.length > 0) {
      return pages[pages.length - 1];
    }
    await sleep(500);
  }
  throw new Error('未找到主渲染页面');
}

// info 结束进程树并等待句柄释放
export async function stopProcessTree(child: ChildProcess): Promise<void> {
  if (!child.pid) {
    return;
  }
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // 进程可能已退出
  }
  await sleep(1200);
}

// info 拉起生产构建应用（用于首次引导独立窗口）
export function launchBuiltApp(options: {
  userDataDir: string;
  cdpPort: number;
  inspectPort: number;
  logFile: string;
}): ChildProcess {
  const repoRoot = process.cwd();
  const electronPath = path.resolve(repoRoot, 'node_modules/electron/dist/electron.exe');
  fs.mkdirSync(path.dirname(options.logFile), { recursive: true });
  const logHandle = fs.openSync(options.logFile, 'w');
  return spawn(
    electronPath,
    [
      '.',
      '--no-sandbox',
      `--remote-debugging-port=${options.cdpPort}`,
      `--inspect=${options.inspectPort}`,
    ],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        YUNA_AI_BROWSER: '0',
        YUNA_DEBUG_USER_DATA: options.userDataDir,
      },
      stdio: ['ignore', logHandle, logHandle],
    },
  );
}

// info 为 esbuild 转换过的 evaluate 回调补齐 __name 辅助函数
// info tsx 会为具名内部函数注入 __name，浏览器上下文不存在该符号
// info 初始化脚本使用字符串形式，避免自身再被转换
export async function installEvalShim(page: Page): Promise<void> {
  await page.addInitScript(
    'globalThis.__name = globalThis.__name || ((fn) => fn);',
  );
  await page.evaluate(
    'globalThis.__name = globalThis.__name || ((fn) => fn);',
  );
}

// info 清理页面会话中残留的自动下载弹窗
export function watchDialogs(page: Page): void {
  page.on('dialog', () => {
    // info 注册监听即可阻止 Playwright 自动 dismiss
  });
}

// info 截图并统计像素（用于判定空白/明暗）
export async function captureScreenshot(
  page: Page,
  filePath: string,
): Promise<ScreenshotStats> {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const buffer = await page.screenshot({ path: filePath, fullPage: false });
  const stats = await sharp(buffer).stats();
  const metadata = await sharp(buffer).metadata();
  return {
    file: filePath,
    width: metadata.width ?? 0,
    height: metadata.height ?? 0,
    channelMeans: stats.channels.map((channel) => Math.round(channel.mean)),
    channelMins: stats.channels.map((channel) => channel.min),
    channelMaxs: stats.channels.map((channel) => channel.max),
  };
}

// info 等待 aria2 引擎可接受任务
export async function waitEngineReady(servePort: number): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      await postApi(servePort, '/aria2/task/active/list', { keys: ['gid'] }, 5000);
      return;
    } catch {
      await sleep(1000);
    }
  }
  throw new Error('等待 aria2 引擎就绪超时');
}

// info 锁定屏解锁：点击锁屏后再点击开始旅程
export async function unlockDesktop(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.body.innerText.includes('下载工厂'),
    null,
    { timeout: 180_000 },
  );
  await page.waitForTimeout(2500);
  if (await page.locator('.lockscreen').count()) {
    await page
      .locator('.lockscreen')
      .click({ position: { x: 500, y: 100 }, timeout: 5000 })
      .catch(() => undefined);
    await page.waitForTimeout(1200);
    await page
      .locator('.signInBtn')
      .click({ timeout: 5000 })
      .catch(() => undefined);
    await page.waitForTimeout(2000);
  }
}

// info 打开下载中心窗口（支持已打开直接复用）
export async function openDownloadCenter(page: Page): Promise<void> {
  if (await page.locator('#downloadFlatApp[data-hide="false"]').count()) {
    return;
  }
  await page
    .getByText('下载工厂', { exact: true })
    .filter({ visible: true })
    .first()
    .dblclick({ timeout: 10_000 });
  await page.waitForFunction(
    () => Boolean(document.querySelector('#downloadFlatApp')),
    null,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(1200);
}

// info 接受下载中心内嵌引导（调试会话兼容入口）
export async function acceptInlineOnboarding(page: Page): Promise<void> {
  const windowRoot = page.locator('#downloadFlatApp');
  if (!(await windowRoot.innerText()).includes('使用须知')) {
    return;
  }
  await windowRoot.getByRole('button', { name: '继续' }).click({ timeout: 5000 });
  await page.waitForTimeout(500);
  await windowRoot
    .getByRole('button', { name: '同意并开始' })
    .click({ timeout: 5000 });
  await page.waitForTimeout(1500);
}

// info 断言并写入结果（返回是否通过）
export function assertCheck(
  checks: Array<{ name: string; passed: boolean; detail: string; evidence: string[] }>,
  name: string,
  passed: boolean,
  detail: string,
  evidence: string[] = [],
): boolean {
  checks.push({ name, passed, detail, evidence });
  return passed;
}
