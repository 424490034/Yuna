// info Playwright over CDP 桥接：连接到 Electron 内部 Chromium 暴露的 DevTools 端口，
// info 把"独立浏览器窗口里的 webview"包装成 Playwright Page，供 AI 工具调用
// info 设计要点：
// info - 单例 Browser 连接，懒加载；首次 acquirePageForHost 触发连接
// info - 每个内置浏览器 webview 都是一个独立 OOPIF page target，通过 CDP 的 Target.targetInfos 暴露
// info - 主进程无法直接拿到 webContents.id 与 Playwright Page 的映射，按 webview 当前 URL 匹配（一对一足够）
// info - 独立浏览器窗口的宿主页面（webview 嵌入层）由 yunaAppWindow 注册表跟踪

import { app, webContents as electronWebContents, type WebContents } from "electron";
import type {
  Browser as PwBrowser,
  BrowserContext as PwContext,
  Page as PwPage,
} from "playwright-core";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  isAiBrowserEnabledForThisLaunch,
  readDevToolsActivePort,
} from "./aiBrowserFlag";
import { humanCursorInitScript } from "./humanCursor";
import { getYunaChildWindow } from "../../../routerWin/ide/yunaAppWindow";

/** Playwright 模块类型（动态加载，避免启动期引入大依赖） */
type PlaywrightModule = typeof import("playwright-core");

/** Playwright 模块缓存（首次连接时动态 import 一次） */
let pwModule: PlaywrightModule | null = null;

/** 动态加载 playwright-core（运行时 import，规避启动期静态引入） */
async function loadPlaywright(): Promise<PlaywrightModule> {
  if (!pwModule) {
    pwModule = await import("playwright-core");
  }
  return pwModule;
}

/** 桥接运行态：Browser 连接 + webContentsId → Page 映射 */
type BridgeState = {
  browser: PwBrowser;
  pageByWebContentsId: Map<number, PwPage>;
  pageInitTokens: WeakSet<PwPage>;
};

/** 全局单例桥接状态 */
let bridgeState: BridgeState | null = null;
/** 并发连接去重 Promise */
let connectingPromise: Promise<BridgeState> | null = null;

/**
 * 等待 DevToolsActivePort 文件出现并能解析出端口号（Chromium 在初始化阶段写入）
 * @throws 超时后抛出错误
 */
async function waitForDevToolsPort(timeoutMs: number = 8_000): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const port = readDevToolsActivePort();
    if (port != null) {
      return port;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(
    `[ai-browser] DevToolsActivePort not found at ${path.join(
      app.getPath("userData"),
      "DevToolsActivePort",
    )} within ${timeoutMs}ms`,
  );
}

/**
 * 请求 /json/version 端点获取 browser 级 WebSocket 调试地址
 * @throws 端点不可达或缺 webSocketDebuggerUrl 时抛错
 */
async function fetchBrowserVersionEndpoint(port: number): Promise<string> {
  const http = await import("node:http");
  return await new Promise<string>((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: "/json/version",
        method: "GET",
        headers: { Host: "127.0.0.1" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c as Buffer));
        res.on("end", () => {
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
              webSocketDebuggerUrl?: string;
            };
            if (!json.webSocketDebuggerUrl) {
              reject(new Error("webSocketDebuggerUrl missing from /json/version"));
              return;
            }
            resolve(json.webSocketDebuggerUrl);
          } catch (e) {
            reject(e instanceof Error ? e : new Error(String(e)));
          }
        });
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** 建立 CDP 桥接连接（单例） */
async function connectBridge(): Promise<BridgeState> {
  if (!isAiBrowserEnabledForThisLaunch()) {
    throw new Error(
      "AI 浏览器自动化已被禁用（环境变量 YUNA_AI_BROWSER=0）。请取消该设置后重启。",
    );
  }
  const port = await waitForDevToolsPort();
  const wsUrl = await fetchBrowserVersionEndpoint(port);
  const { chromium } = await loadPlaywright();
  const browser = await chromium.connectOverCDP(wsUrl, { timeout: 15_000 });
  const state: BridgeState = {
    browser,
    pageByWebContentsId: new Map(),
    pageInitTokens: new WeakSet(),
  };
  browser.on("disconnected", () => {
    if (bridgeState === state) {
      bridgeState = null;
    }
  });
  bridgeState = state;
  return state;
}

/** 获取（或懒建立）桥接状态 */
async function ensureBridge(): Promise<BridgeState> {
  if (bridgeState) {
    return bridgeState;
  }
  if (!connectingPromise) {
    connectingPromise = connectBridge().finally(() => {
      connectingPromise = null;
    });
  }
  return await connectingPromise;
}

/** 在 page 上注入人形光标脚本（仅注入一次；后续导航由 addInitScript 兜底） */
async function ensurePageInstrumentation(state: BridgeState, page: PwPage): Promise<void> {
  if (state.pageInitTokens.has(page)) {
    return;
  }
  state.pageInitTokens.add(page);
  try {
    await page.addInitScript({ content: humanCursorInitScript() });
    // info 当前页面立即注入；about:blank 或跨域作用域可能失败，init script 会兜底
    await page.evaluate(humanCursorInitScript()).catch(() => {});
  } catch (error) {
    console.warn("[ai-browser] failed to inject human cursor:", error);
  }
}

/**
 * URL 归一化匹配键：忽略 fragment，保留其余部分（含 trailing slash 以便精确匹配）
 */
export function normalizeUrlKey(raw: string): string {
  if (!raw) {
    return "";
  }
  try {
    const u = new URL(raw);
    u.hash = "";
    return u.toString();
  } catch {
    return raw;
  }
}

/** 浏览器目标引用：宿主 key + 可选标签页 id */
export type BrowserTabRef = {
  hostKey: string;
  tabId?: string;
};

/**
 * 解析宿主 + 可选 tabId 到具体的 webview WebContents
 * 独立浏览器窗口（yunaChildWindow kind='browser'）的宿主页面内嵌 webview，
 * 枚举 type==='webview' 的 contents 并按 hostWebContents.id 过滤属于该窗口的实例
 */
export function resolveTargetWebContents(ref: BrowserTabRef): WebContents | null {
  const browserWin = getYunaChildWindow(ref.hostKey, "browser");
  if (!browserWin || browserWin.isDestroyed()) {
    return null;
  }
  const hostWcId = browserWin.webContents.id;
  const allContents = electronWebContents.getAllWebContents();
  const candidates = allContents.filter((c) => {
    if (c.isDestroyed()) {
      return false;
    }
    if (c.getType() !== "webview") {
      return false;
    }
    try {
      const host = c.hostWebContents;
      return !!host && !host.isDestroyed() && host.id === hostWcId;
    } catch {
      return false;
    }
  });
  if (candidates.length === 0) {
    return null;
  }
  if (ref.tabId) {
    // info 渲染层未把 tabId 映射到 webContents 级别；按顺序匹配是当前最佳近似
    return candidates[0] ?? null;
  }
  // info 优先选第一个非空 URL 的 webview（约定为 active tab）
  const focused = candidates.find((c) => {
    try {
      return !!c.getURL();
    } catch {
      return false;
    }
  });
  return focused ?? candidates[0] ?? null;
}

/** 页面就绪轮询间隔（毫秒） */
const PAGE_POLL_INTERVAL_MS = 150;

/**
 * 在限定时间内反复按 URL 匹配 webContents 对应的 Playwright Page
 * 用于页面仍在加载、或刚由空白标签页导航离开的场景
 * @param timeoutMs 等待上限；0 表示只判定一次
 */
async function waitForPageForWebContents(
  state: BridgeState,
  contents: WebContents,
  timeoutMs: number,
): Promise<PwPage | null> {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  let page = await findPageForWebContents(state, contents);
  while (!page && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, PAGE_POLL_INTERVAL_MS));
    page = await findPageForWebContents(state, contents);
  }
  return page;
}

/**
 * 获取宿主浏览器内目标页面的 Playwright Page（含人形光标注入）
 * @param opts.waitForPageMs 页面未就绪时的等待上限（毫秒，缺省只判定一次）
 * @throws 浏览器窗口未开 / CDP 未定位到 Page 时抛错
 */
export async function acquirePageForHost(
  ref: BrowserTabRef,
  opts?: { waitForPageMs?: number },
): Promise<{
  page: PwPage;
  context: PwContext;
  webContentsId: number;
}> {
  const state = await ensureBridge();
  const target = resolveTargetWebContents(ref);
  if (!target) {
    throw new Error(
      `未在宿主 ${ref.hostKey} 中找到独立浏览器的 webview。浏览器窗口可能仍在初始化，请稍后重试。`,
    );
  }
  const cached = state.pageByWebContentsId.get(target.id);
  if (cached && !cached.isClosed()) {
    await ensurePageInstrumentation(state, cached);
    return { page: cached, context: cached.context(), webContentsId: target.id };
  }
  const page = await waitForPageForWebContents(state, target, opts?.waitForPageMs ?? 0);
  if (!page) {
    throw new Error(
      "通过 CDP 未能定位到对应的 Playwright Page。可能页面正在加载或处于 about:blank。请先导航到目标 URL 后重试。",
    );
  }
  state.pageByWebContentsId.set(target.id, page);
  page.once("close", () => {
    const current = state.pageByWebContentsId.get(target.id);
    if (current === page) {
      state.pageByWebContentsId.delete(target.id);
    }
  });
  target.once("destroyed", () => {
    state.pageByWebContentsId.delete(target.id);
  });
  await ensurePageInstrumentation(state, page);
  return { page, context: page.context(), webContentsId: target.id };
}

/**
 * 在桥接的 Browser 中按 URL 匹配 webContents 对应的 Playwright Page
 * 同一 URL 多个匹配（罕见）时优先选未被绑定到其他 webContentsId 的那个
 */
async function findPageForWebContents(
  state: BridgeState,
  contents: WebContents,
): Promise<PwPage | null> {
  const targetUrl = normalizeUrlKey(contents.getURL());
  if (!targetUrl) {
    return null;
  }
  const claimed = new Set<PwPage>();
  for (const [, p] of state.pageByWebContentsId) {
    claimed.add(p);
  }
  const candidates: PwPage[] = [];
  for (const ctx of state.browser.contexts()) {
    for (const page of ctx.pages()) {
      if (page.isClosed()) {
        continue;
      }
      if (normalizeUrlKey(page.url()) === targetUrl) {
        candidates.push(page);
      }
    }
  }
  const free = candidates.find((p) => !claimed.has(p));
  return free ?? candidates[0] ?? null;
}

/**
 * 查询 Playwright 桥接状态（enabled/connected/port）
 */
export async function getPlaywrightStatus(): Promise<{
  enabled: boolean;
  connected: boolean;
  port: number | null;
}> {
  const enabled = isAiBrowserEnabledForThisLaunch();
  let port: number | null = null;
  if (enabled) {
    try {
      const p = path.join(app.getPath("userData"), "DevToolsActivePort");
      if (existsSync(p)) {
        port = readDevToolsActivePort();
      }
    } catch {
      /* 查询失败按未就绪处理 */
    }
  }
  return {
    enabled,
    connected: !!bridgeState,
    port,
  };
}

/** 主动断开 Playwright CDP 桥接连接（退出清理用） */
export async function disposePlaywrightBridge(): Promise<void> {
  const state = bridgeState;
  bridgeState = null;
  if (!state) {
    return;
  }
  try {
    await state.browser.close();
  } catch {
    /* 忽略断开异常 */
  }
}
