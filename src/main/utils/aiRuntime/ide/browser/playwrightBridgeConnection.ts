// info Playwright CDP 连接层：动态加载、单飞连接、断开清理与按需重建
// info 不自动循环重连；断开后仅在下一次工具调用时重建

import { app } from "electron";
import type {
  Browser as PwBrowser,
  Page as PwPage,
} from "playwright-core";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  isAiBrowserEnabledForThisLaunch,
  readDevToolsActivePort,
} from "./aiBrowserFlag";
import { createPlaywrightBridgeController } from "./playwrightBridgeController";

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
export type BridgeState = {
  /** Playwright Browser 连接 */
  browser: PwBrowser;
  /** webContentsId → Page 映射 */
  pageByWebContentsId: Map<number, PwPage>;
  /** 已注入人形光标的 Page */
  pageInitTokens: WeakSet<PwPage>;
  /** 页面级监听清理器 */
  cleanups: Set<() => void>;
};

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

/** 建立 CDP 桥接连接 */
async function connectBridge(
  onDisconnected: (state: BridgeState) => void,
): Promise<BridgeState> {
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
    cleanups: new Set(),
  };
  browser.on("disconnected", () => onDisconnected(state));
  return state;
}

/** 释放桥接连接：移除监听、清空页面映射并关闭连接 */
async function releaseBridge(state: BridgeState): Promise<void> {
  for (const cleanup of state.cleanups) {
    try {
      cleanup();
    } catch {
      // info 单个清理失败不影响其余资源释放
    }
  }
  state.cleanups.clear();
  state.pageByWebContentsId.clear();
  try {
    state.browser.removeAllListeners();
  } catch {
    // info 连接已断开时移除监听可能失败，忽略
  }
  try {
    await state.browser.close();
  } catch {
    // info 关闭失败按已断开处理
  }
}

/** 桥接生命周期控制器（连接单飞、断开清理、按需重建） */
const bridgeController = createPlaywrightBridgeController<BridgeState>({
  connect: connectBridge,
  release: releaseBridge,
});

/** 获取（或懒建立）桥接状态 */
export async function ensurePlaywrightBridge(): Promise<BridgeState> {
  return await bridgeController.ensure();
}

/** 读取桥接状态快照 */
export function getPlaywrightBridgeSnapshot(): {
  status: string;
  error?: string;
} {
  return bridgeController.getSnapshot();
}

/**
 * 查询 Playwright 桥接状态（enabled/connected/port）
 */
export async function getPlaywrightStatus(): Promise<{
  enabled: boolean;
  connected: boolean;
  port: number | null;
  state: string;
  error?: string;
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
  const snapshot = getPlaywrightBridgeSnapshot();
  return {
    enabled,
    connected: snapshot.status === "connected",
    port,
    state: snapshot.status,
    ...(snapshot.error ? { error: snapshot.error } : {}),
  };
}

/** 主动断开 Playwright CDP 桥接连接（退出清理用；保留后续按需重建） */
export async function disposePlaywrightBridge(): Promise<void> {
  await bridgeController.reset();
}
