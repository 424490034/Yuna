/**
 * @jest-environment node
 */
// info 页面实例复用挑选测试：已绑定实例优先、导航后 URL 变化仍复用、
// info 空白壳页唯一候选复用、已认领页面不抢占；纯函数不依赖 electron/playwright

// info 隔离 electron 与窗口注册表：复用挑选是纯函数，不应连带加载主进程窗口链路
jest.mock("electron", () => ({
  webContents: {
    getAllWebContents: jest.fn(() => []),
  },
}));
jest.mock("../../../../routerWin/ide/yunaAppWindow", () => ({
  getYunaChildWindow: jest.fn(() => null),
}));

import { pickReusableBrowserPage } from "../playwrightPageResolver";

/** 页面替身 */
interface FakePage {
  /** 页面 URL */
  url: () => string;
  /** 是否已关闭 */
  isClosed: () => boolean;
}

/** 构造页面替身 */
function makePage(url: string, closed = false): FakePage {
  return {
    url: () => url,
    isClosed: () => closed,
  };
}

/** 空的已认领集合 */
function noClaims(): Set<FakePage> {
  return new Set<FakePage>();
}

describe("pickReusableBrowserPage", () => {
  it("已绑定实例优先复用（导航后 URL 变化也复用同一页面）", () => {
    const cached = makePage("https://example.com/next");
    const other = makePage("https://example.com/");
    const picked = pickReusableBrowserPage({
      cached,
      pages: [other, cached],
      targetUrl: "https://example.com/",
      claimed: noClaims(),
      urlOf: (page) => page.url(),
      isClosed: (page) => page.isClosed(),
    });
    expect(picked).toBe(cached);
  });

  it("缓存实例已关闭时按 URL 匹配", () => {
    const cached = makePage("https://example.com/", true);
    const fresh = makePage("https://example.com/");
    const picked = pickReusableBrowserPage({
      cached,
      pages: [cached, fresh],
      targetUrl: "https://example.com/",
      claimed: noClaims(),
      urlOf: (page) => page.url(),
      isClosed: (page) => page.isClosed(),
    });
    expect(picked).toBe(fresh);
  });

  it("目标为空白壳页时复用唯一未认领页面（启动器 URL 与真实页面不同）", () => {
    const launcher = makePage("chrome://newtab/");
    const picked = pickReusableBrowserPage({
      cached: null,
      pages: [launcher],
      targetUrl: "",
      claimed: noClaims(),
      urlOf: (page) => page.url(),
      isClosed: (page) => page.isClosed(),
    });
    expect(picked).toBe(launcher);
  });

  it("空白壳页存在多个候选时不擅自挑选", () => {
    const picked = pickReusableBrowserPage({
      cached: null,
      pages: [makePage("chrome://newtab/"), makePage("chrome://newtab/")],
      targetUrl: "",
      claimed: noClaims(),
      urlOf: (page) => page.url(),
      isClosed: (page) => page.isClosed(),
    });
    expect(picked).toBeNull();
  });

  it("已被其他实例认领的同 URL 页面不抢占", () => {
    const claimedPage = makePage("https://example.com/");
    const picked = pickReusableBrowserPage({
      cached: null,
      pages: [claimedPage],
      targetUrl: "https://example.com/",
      claimed: new Set([claimedPage]),
      urlOf: (page) => page.url(),
      isClosed: (page) => page.isClosed(),
    });
    expect(picked).toBeNull();
  });

  it("非空白目标无同 URL 候选时返回 null，由调用方等待或报错", () => {
    const picked = pickReusableBrowserPage({
      cached: null,
      pages: [makePage("https://other.example.com/")],
      targetUrl: "https://example.com/",
      claimed: noClaims(),
      urlOf: (page) => page.url(),
      isClosed: (page) => page.isClosed(),
    });
    expect(picked).toBeNull();
  });
});
