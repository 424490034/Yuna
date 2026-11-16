// info Playwright over CDP 桥接：把"独立浏览器窗口里的 webview"包装成 Playwright Page
// info 设计要点：
// info - 连接生命周期位于 playwrightBridgeConnection，断开后按需重建
// info - 每个内置浏览器 webview 都是一个独立 OOPIF page target，通过 CDP 的 Target.targetInfos 暴露
// info - 主进程无法直接拿到 webContents.id 与 Playwright Page 的映射，按 webview 当前 URL 匹配（一对一足够）
// info - 独立浏览器窗口的宿主页面（webview 嵌入层）由 yunaAppWindow 注册表跟踪

import type {
  BrowserContext as PwContext,
  Page as PwPage,
} from "playwright-core";
import { humanCursorInitScript } from "./humanCursor";
import {
  ensurePlaywrightBridge,
  type BridgeState,
} from "./playwrightBridgeConnection";
import {
  normalizeUrlKey,
  pickReusableBrowserPage,
  resolveTargetWebContents,
  type BrowserTabRef,
} from "./playwrightPageResolver";

export {
  normalizeUrlKey,
  resolveTargetWebContents,
  type BrowserTabRef,
} from "./playwrightPageResolver";
export {
  disposePlaywrightBridge,
  getPlaywrightStatus,
} from "./playwrightBridgeConnection";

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

/** 页面就绪轮询间隔（毫秒） */
const PAGE_POLL_INTERVAL_MS = 150;

/**
 * 在限定时间内反复按 URL 匹配 webContents 对应的 Playwright Page
 * 用于页面仍在加载、或刚由空白标签页导航离开的场景
 * @param timeoutMs 等待上限；0 表示只判定一次
 */
async function waitForPageForWebContents(
  state: BridgeState,
  contents: import("electron").WebContents,
  timeoutMs: number,
  cached?: PwPage | null,
): Promise<PwPage | null> {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  let page = findPageForWebContents(state, contents, cached);
  while (!page && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, PAGE_POLL_INTERVAL_MS));
    page = findPageForWebContents(state, contents, cached);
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
  const state = await ensurePlaywrightBridge();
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
  const page = await waitForPageForWebContents(
    state,
    target,
    opts?.waitForPageMs ?? 0,
    cached,
  );
  if (!page) {
    throw new Error(
      "通过 CDP 未能定位到对应的 Playwright Page。可能页面正在加载或处于 about:blank。请先导航到目标 URL 后重试。",
    );
  }
  state.pageByWebContentsId.set(target.id, page);

  /** 绑定清理器（引用保留以便页面结束后自移除） */
  let cleanupPage: (() => void) | null = null;
  let cleanupTarget: (() => void) | null = null;

  /** 移除本绑定登记的清理器 */
  const unregisterCleanups = (): void => {
    if (cleanupPage) {
      state.cleanups.delete(cleanupPage);
      cleanupPage = null;
    }
    if (cleanupTarget) {
      state.cleanups.delete(cleanupTarget);
      cleanupTarget = null;
    }
  };

  /** Page 关闭时移除映射 */
  const onPageClose = (): void => {
    const current = state.pageByWebContentsId.get(target.id);
    if (current === page) {
      state.pageByWebContentsId.delete(target.id);
    }
    unregisterCleanups();
  };

  /** webview 销毁时移除映射 */
  const onTargetDestroyed = (): void => {
    state.pageByWebContentsId.delete(target.id);
    unregisterCleanups();
  };

  cleanupPage = () => page.removeListener("close", onPageClose);
  cleanupTarget = () => {
    try {
      target.removeListener("destroyed", onTargetDestroyed);
    } catch {
      // info webview 已销毁时移除监听可能失败，忽略
    }
  };
  state.cleanups.add(cleanupPage);
  state.cleanups.add(cleanupTarget);
  page.once("close", onPageClose);
  target.once("destroyed", onTargetDestroyed);

  await ensurePageInstrumentation(state, page);
  return { page, context: page.context(), webContentsId: target.id };
}

/**
 * 在桥接的 Browser 中定位 webContents 对应的 Playwright Page
 * 已绑定页面直接复用（导航后 URL 变化不影响同一实例）；否则按 URL 匹配，
 * 空白壳页在唯一候选时也复用，避免把已运行的实例当作不存在而重复拉起
 */
function findPageForWebContents(
  state: BridgeState,
  contents: import("electron").WebContents,
  cached?: PwPage | null,
): PwPage | null {
  const targetUrl = normalizeUrlKey(contents.getURL());
  const claimed = new Set<PwPage>();
  for (const [, p] of state.pageByWebContentsId) {
    claimed.add(p);
  }
  const pages: PwPage[] = [];
  for (const ctx of state.browser.contexts()) {
    for (const page of ctx.pages()) {
      pages.push(page);
    }
  }
  return pickReusableBrowserPage({
    cached: cached ?? null,
    pages,
    targetUrl,
    claimed,
    urlOf: (page) => normalizeUrlKey(page.url()),
    isClosed: (page) => page.isClosed(),
  });
}
