/**
 * @jest-environment node
 */
/**
 * BR7 真实浏览器端到端：本机 Chromium + 真实 Playwright 页面 + 本地 HTTP 页面。
 *
 * 不使用 FakePage，也不 mock playwrightPageResolver / browserEnsure；
 * 通过 pageProvider 注入已连接的真实 Page，工具主体逻辑保持原路径。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

// info 仅隔离 Electron 窗口注册表，页面解析与 Playwright 连接均保持真实实现
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaChildWindow: () => null,
  getYunaWindowById: () => null,
}));

import { executePlaywrightTool } from '../playwrightTool';

const CHROME_CANDIDATES = [
  path.join(process.env.ProgramFiles ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(
    process.env['ProgramFiles(x86)'] ?? '',
    'Google',
    'Chrome',
    'Application',
    'chrome.exe',
  ),
  path.join(
    process.env['ProgramFiles(x86)'] ?? '',
    'Microsoft',
    'Edge',
    'Application',
    'msedge.exe',
  ),
];

/** 真实浏览器验收开关：未显式开启时整体 skip，避免无环境时空跑计通过 */
const REAL_ACCEPT = process.env.YUAN_OMP_BROWSER_REAL_ACCEPT === '1';

const chromePath = CHROME_CANDIDATES.find((candidate) => candidate && existsSync(candidate)) ?? '';

/** 真实用例入口：同时要求开关与本机 Chromium，否则显式 skip */
const realIt = REAL_ACCEPT && chromePath ? it : it.skip;

/** 工作区根（截图落盘） */
let workspaceRoot = '';
/** 本地页面服务 */
let server: http.Server | undefined;
/** Chromium 进程 */
let chromiumProcess: ChildProcess | undefined;
/** Playwright 连接 */
let browser: Browser | undefined;
/** 默认上下文 */
let context: BrowserContext | undefined;
/** 临时 profile */
let profileDir = '';

/** 申请空闲端口 */
async function reservePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/** 启动本地页面服务 */
async function startLocalServer(): Promise<string> {
  server = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    if (request.url === '/stuck') {
      response.end(
        '<!doctype html><html><body><h1>Stuck</h1><script>setTimeout(function(){while(true){}},200);</script></body></html>',
      );
      return;
    }
    response.end(
      '<!doctype html><html><body><h1>Hello</h1><button id="go" onclick="document.title=\'Clicked\'">Go</button><div id="item">Item</div></body></html>',
    );
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

/** 等待 CDP 就绪 */
async function waitForCdp(url: string, timeoutMs = 20_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/json/version`, {
        signal: AbortSignal.timeout(1_000),
      });
      if (response.ok) {
        return true;
      }
    } catch {
      // 启动中
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

/** 运行一次工具动作 */
function run(args: Record<string, unknown>) {
  return executePlaywrightTool(
    { id: 'real', name: 'playwright', arguments: args },
    {
      hostKey: 'host-real',
      workspaceRoot,
      pageProvider: async () => ({
        page: (context?.pages()[0] ?? (await context?.newPage())!) as Page,
        context: context as BrowserContext,
        webContentsId: 1,
      }),
    },
  );
}

/** 解析成功结果 */
function payload(result: { content: string }): Record<string, unknown> {
  return JSON.parse(result.content) as Record<string, unknown>;
}

describe('BR7 真实 Playwright 本地页面验收', () => {
  beforeAll(async () => {
    // info 未开启真实验收时 hook 不做任何准备，用例由 realIt 显式 skip
    if (!REAL_ACCEPT || !chromePath) {
      return;
    }
    workspaceRoot = mkdtempSync(path.join(os.tmpdir(), 'br7-real-'));
    const localUrl = await startLocalServer();
    const cdpPort = await reservePort();
    const cdpUrl = `http://127.0.0.1:${cdpPort}`;
    profileDir = mkdtempSync(path.join(os.tmpdir(), 'br7-chrome-profile-'));
    chromiumProcess = spawn(
      chromePath,
      [
        '--headless=new',
        '--no-sandbox',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        'about:blank',
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    const ready = await waitForCdp(cdpUrl);
    if (!ready) {
      chromiumProcess.kill();
      chromiumProcess = undefined;
      // info 已显式开启真实验收却未起 CDP：直接失败，不允许空跑计通过
      throw new Error(`[BR7] 真实浏览器环境未就绪：CDP ${cdpUrl} 在超时内未响应`);
    }
    browser = await chromium.connectOverCDP(cdpUrl, { timeout: 15_000 });
    context = browser.contexts()[0] ?? (await browser.newContext({ viewport: { width: 2400, height: 1200 } }));
    const page = context.pages()[0] ?? (await context.newPage());
    await page.setViewportSize({ width: 2400, height: 1200 });
    await page.goto(localUrl, { waitUntil: 'domcontentloaded' });
  }, 60_000);

  afterAll(async () => {
    await Promise.race([
      browser?.close().catch(() => undefined) ?? Promise.resolve(),
      new Promise<void>((resolve) => setTimeout(resolve, 1_500)),
    ]);
    chromiumProcess?.kill();
    chromiumProcess = undefined;
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = undefined;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 600));
    try {
      if (workspaceRoot) {
        rmSync(workspaceRoot, { recursive: true, force: true });
      }
      if (profileDir) {
        rmSync(profileDir, { recursive: true, force: true });
      }
    } catch {
      // 清理失败不改变验收结论
    }
  });

  realIt('真实页面：截图缩放、点击/拖拽坐标与快照一致', async () => {
    // info 已通过 realIt 环境门禁；这里只做类型收窄，缺失连接直接失败
    if (!chromiumProcess || !context) {
      throw new Error('[BR7] 真实浏览器连接缺失，用例不再空跑');
    }
    const shotStarted = Date.now();
    const shot = await run({ action: 'screenshot', file_path: 'real.png' });
    const shotMs = Date.now() - shotStarted;
    expect(shot.isError).toBe(false);
    const shotBody = payload(shot);
    expect(shotBody.width).toBe(2000);
    expect(shotBody.height).toBe(1000);
    expect(shotBody.viewport).toEqual({ width: 2400, height: 1200 });

    const click = await run({ action: 'click_at', x: 700, y: 300 });
    expect(click.isError).toBe(false);
    expect(payload(click).viewportPoint).toEqual({ x: 840, y: 360 });

    const drag = await run({
      action: 'drag',
      from_x: 200,
      from_y: 100,
      to_x: 1600,
      to_y: 800,
    });
    expect(drag.isError).toBe(false);
    expect(payload(drag)).toMatchObject({
      point: { x: 240, y: 120 },
      dropPoint: { x: 1920, y: 960 },
    });

    const snapshotStarted = Date.now();
    const snapshot = await run({ action: 'snapshot' });
    const snapshotMs = Date.now() - snapshotStarted;
    expect(snapshot.isError).toBe(false);
    const snapshotBody = payload(snapshot);
    expect(String(snapshotBody.tree)).toContain('heading "Hello"');
    console.log(`[BR7] 真实页面延迟：screenshot=${shotMs}ms snapshot=${snapshotMs}ms`);
  }, 60_000);

  realIt('真实卡死页：observe 快速失败并返回 unresponsive 恢复指引', async () => {
    // info 已通过 realIt 环境门禁；这里只做类型收窄，缺失连接直接失败
    if (!chromiumProcess || !context) {
      throw new Error('[BR7] 真实浏览器连接缺失，用例不再空跑');
    }
    const stuckPage = await context.newPage();
    const address = server?.address() as AddressInfo;
    await stuckPage.goto(`http://127.0.0.1:${address.port}/stuck`, {
      waitUntil: 'domcontentloaded',
    });
    // info 页面在 200ms 后冻结渲染线程，使用独立页面执行读取以触发快速失败
    await stuckPage.waitForTimeout(500);
    const started = Date.now();
    const stuck = await executePlaywrightTool(
      { id: 'real-stuck', name: 'playwright', arguments: { action: 'snapshot' } },
      {
        hostKey: 'host-real-stuck',
        workspaceRoot,
        pageProvider: async () => ({
          page: stuckPage,
          context: context as BrowserContext,
          webContentsId: 2,
        }),
      },
    );
    expect(stuck.isError).toBe(true);
    expect(stuck.content).toContain('unresponsive');
    expect(stuck.content).toContain('reload');
    expect(Date.now() - started).toBeLessThan(6_000);
  }, 60_000);
});
