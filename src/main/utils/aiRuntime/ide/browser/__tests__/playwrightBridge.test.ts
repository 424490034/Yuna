/**
 * @jest-environment node
 */
// info Playwright over CDP 桥接测试：URL 归一化匹配键、目标 webContents 解析、状态查询
// info electron（app/webContents）与 yunaAppWindow（浏览器子窗口注册表）均以 mock 注入

import { tmpdir } from "node:os";
import path from "node:path";

// info mock electron：app.getPath 指向临时目录；webContents 模块提供可注入的全量列表
jest.mock("electron", () => ({
  app: {
    getPath: jest.fn(() => path.join(tmpdir(), "yuna-pw-bridge-test")),
  },
  webContents: {
    getAllWebContents: jest.fn(() => []),
  },
}));

// info mock 浏览器子窗口注册表：按 kind==='browser' 返回受控窗口实例
const getChildWindowMock = jest.fn<unknown, [string, string]>(() => null);
jest.mock("../../../../routerWin/ide/yunaAppWindow", () => ({
  getYunaChildWindow: (...args: [string, string]) => getChildWindowMock(...args),
}));

import {
  getPlaywrightStatus,
  normalizeUrlKey,
  resolveTargetWebContents,
} from "../playwrightBridge";
import { webContents } from "electron";

/** 构造 webContents mock（含宿主关联与 URL） */
const makeWc = (
  id: number,
  type: string,
  url: string,
  hostWcId: number | null,
): unknown => ({
  id,
  isDestroyed: () => false,
  getType: () => type,
  getURL: () => url,
  hostWebContents: hostWcId == null ? null : { id: hostWcId, isDestroyed: () => false },
  once: jest.fn(),
});

/** 构造浏览器子窗口 mock（宿主页面 webContents id = 900） */
const makeBrowserWin = (hostWcId = 900): unknown => ({
  isDestroyed: () => false,
  webContents: { id: hostWcId },
});

describe("normalizeUrlKey", () => {
  it("剥除 hash 并保留查询参数", () => {
    expect(normalizeUrlKey("https://example.com/a?b=1#section")).toBe(
      "https://example.com/a?b=1",
    );
  });

  it("非法 URL 原样返回", () => {
    expect(normalizeUrlKey("not a url")).toBe("not a url");
  });

  it("空串返回空串", () => {
    expect(normalizeUrlKey("")).toBe("");
  });

  it("同 URL 不同 hash 归一化后相等（支持跨导航匹配）", () => {
    expect(normalizeUrlKey("https://example.com/x#top")).toBe(
      normalizeUrlKey("https://example.com/x#bottom"),
    );
  });
});

describe("resolveTargetWebContents", () => {
  beforeEach(() => {
    getChildWindowMock.mockReset();
    (webContents.getAllWebContents as jest.Mock).mockReset();
  });

  it("浏览器窗口未开时返回 null", () => {
    getChildWindowMock.mockReturnValue(null);
    const result = resolveTargetWebContents({ hostKey: "host-1" });
    expect(result).toBeNull();
  });

  it("按宿主过滤 webview 并优先返回带 URL 的活动标签", () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin(900));
    const blankTab = makeWc(1, "webview", "", 900);
    const activeTab = makeWc(2, "webview", "https://example.com/page", 900);
    const otherWindowTab = makeWc(3, "webview", "https://evil.example.com/", 901);
    const embedder = makeWc(4, "window", "https://app.local/browser", null);
    (webContents.getAllWebContents as jest.Mock).mockReturnValue([
      blankTab,
      activeTab,
      otherWindowTab,
      embedder,
    ]);
    const result = resolveTargetWebContents({ hostKey: "host-1" }) as { id?: number } | null;
    expect(result?.id).toBe(2);
  });

  it("仅存在空白 URL 的 webview 时回退到第一个候选", () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin(900));
    const blankTab = makeWc(1, "webview", "", 900);
    (webContents.getAllWebContents as jest.Mock).mockReturnValue([blankTab]);
    const result = resolveTargetWebContents({ hostKey: "host-1" }) as { id?: number } | null;
    expect(result?.id).toBe(1);
  });

  it("显式 tabId 时按顺序近似匹配第一个候选", () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin(900));
    const tabA = makeWc(1, "webview", "https://a.example.com/", 900);
    const tabB = makeWc(2, "webview", "https://b.example.com/", 900);
    (webContents.getAllWebContents as jest.Mock).mockReturnValue([tabA, tabB]);
    const result = resolveTargetWebContents({ hostKey: "host-1", tabId: "tab-2" }) as {
      id?: number;
    } | null;
    expect(result?.id).toBe(1);
  });

  it("宿主窗口只有非 webview 内容时返回 null", () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin(900));
    const embedder = makeWc(4, "window", "https://app.local/browser", null);
    (webContents.getAllWebContents as jest.Mock).mockReturnValue([embedder]);
    expect(resolveTargetWebContents({ hostKey: "host-1" })).toBeNull();
  });
});

describe("getPlaywrightStatus", () => {
  it("返回未连接状态（端口文件缺失时 port 为 null）", async () => {
    const status = await getPlaywrightStatus();
    expect(status.enabled).toBe(true);
    expect(status.connected).toBe(false);
    expect(status.port).toBeNull();
  });
});
