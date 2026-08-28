// info edgePlaywrightService：Playwright 连接服务（对齐 VS Code PlaywrightService，零旧代码）
// info 定位：为每个模型会话（conversationId）惰性创建一个组级 CDP browser 端点并
// info 通过 playwright-core 的 connectOverCDP 建立独立 Playwright 连接。
// info 职责：会话惰性初始化 + 并发去重、Page↔viewId 匹配、invokeFunction(vm)/deferred 续等、
// info 30 分钟不活动清理与会话销毁。

import { randomUUID } from 'node:crypto';
import type { Browser, BrowserContext, ConnectOverCDPTransport, Page } from 'playwright-core';
import { aiLogger } from '../../../../logger';
import { getEdgeViewRegistry } from './edgeViewRegistry';
import {
  EdgeCdpRequest,
  EdgeInvokeFunctionResult,
  EdgeNetworkFilterLike,
  EdgePageRect,
  EdgeScreenshotResult,
  EdgeScreenshotScaleProvider,
  EdgeSummaryResult,
  EdgeViewGroupServiceLike,
  isEdgeCdpRequest,
} from './types';
import { PlaywrightTab, DialogInterruptedError } from './playwrightTab';

// info 会话不活动清理周期（30 分钟无动作则销毁）
const SESSION_INACTIVITY_MS = 30 * 60_000;
// info deferred result 5 分钟清理周期
const DEFERRED_RESULT_CLEANUP_MS = 5 * 60_000;
// info 打开新页导航超时
const OPEN_PAGE_NAVIGATION_TIMEOUT_MS = 30_000;
// info Page↔viewId 匹配轮询间隔与截止
const PAGE_MATCH_POLL_MS = 50;
const PAGE_MATCH_DEADLINE_MS = 5_000;
// info 截图 JPEG 质量（对齐 VS Code captureScreenshot 默认 quality=80）
const SCREENSHOT_QUALITY = 80;
// info webContents 捕获瞬时错误重试次数与间隔（UnknownVizError 渲染管线未就绪）
const CAPTURE_RETRY_ATTEMPTS = 5;
const CAPTURE_RETRY_INTERVAL_MS = 16;

// info 语义化等待竞态工具：在 timeout 内等待 promise，超时调用 onTimeout
async function raceTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout?: () => void,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          onTimeout?.();
          reject(new Error(`Timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

// info 判断是否导航超时错误
function isNavigationTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === 'TimeoutError' || /navigation timeout/i.test(error.message);
}

// info vm 沙箱逃逸阻断键：对象元属性会暴露主进程 realm 的 Object/Function 构造器，
// info 模型代码若经 page.constructor.constructor 构造 Function 即可逃逸访问 Node API
const SANDBOX_BLOCKED_KEYS = new Set(['constructor', '__proto__', 'prototype']);
// info 对齐 VS Code PAGE_PROXY_IGNORED_PROPS：Promise 语义与对象元属性一律不透传（含逃逸链三键）
const PAGE_PROXY_IGNORED_PROPS = new Set([
  'then',
  'catch',
  'finally',
  'toJSON',
  'toString',
  'valueOf',
  ...SANDBOX_BLOCKED_KEYS,
]);
// info 对齐 VS Code PAGE_PROXY_MAX_DEPTH：最多嵌套代理 3 层（page.locator().xxx 场景足够）
const PAGE_PROXY_MAX_DEPTH = 3;
// info 沙箱内禁止触达的破坏性浏览器级方法：close/disconnect 可断开会话，
// info newPage/newContext 可创建不受控目标、stopCDPSession 可中断调试连接
const SANDBOX_BLOCKED_METHODS = new Set(['close', 'disconnect', 'newPage', 'newContext', 'stopCDPSession']);

// info 深度受限的对象代理：对象/函数返回值按深度继续代理，深层裸对象直接透传
// info 对齐 VS Code createPageApiProxy：page.context().browser().close() 等深层链
// info 在 SANDBOX_BLOCKED_METHODS 命中即抛错，阻断模型代码断开会话/创建不受控页面
function proxyDepth(target: unknown, depth: number): unknown {
  if (typeof target !== 'object' || target === null) {
    return target;
  }
  return new Proxy(target as object, {
    get(obj, prop) {
      if (typeof prop === 'string' && PAGE_PROXY_IGNORED_PROPS.has(prop)) {
        throw new Error(`[EdgePlaywrightService] 沙箱内禁止访问 ${String(prop)}`);
      }
      const value = (obj as Record<PropertyKey, unknown>)[prop];
      if (typeof value === 'function') {
        if (typeof prop === 'string' && SANDBOX_BLOCKED_METHODS.has(prop)) {
          throw new Error(`[EdgePlaywrightService] 沙箱内禁止调用 ${String(prop)}`);
        }
        const bound = (value as (...args: unknown[]) => unknown).bind(obj);
        // info 方法调用包装：返回值（含 Promise 解析值）按深度继续代理
        return (...args: unknown[]): unknown => {
          const result = (bound as (...a: unknown[]) => unknown)(...args);
          if (result && typeof (result as Promise<unknown>).then === 'function') {
            return (result as Promise<unknown>).then((resolved) =>
              depth < PAGE_PROXY_MAX_DEPTH ? proxyDepth(resolved, depth + 1) : resolved,
            );
          }
          return depth < PAGE_PROXY_MAX_DEPTH ? proxyDepth(result, depth + 1) : result;
        };
      }
      return depth < PAGE_PROXY_MAX_DEPTH ? proxyDepth(value, depth + 1) : value;
    },
    has(obj, prop) {
      if (typeof prop === 'string' && PAGE_PROXY_IGNORED_PROPS.has(prop)) {
        return false;
      }
      return Reflect.has(obj, prop);
    },
    set() {
      throw new Error('[EdgePlaywrightService] 沙箱内 page 对象只读');
    },
  });
}

// info 创建沙箱化 page 代理：深度受限 + 破坏性浏览器方法拦截 + 只读
function createSandboxedPage(page: Page): Page {
  return proxyDepth(page, 0) as Page;
}

// info 单个会话：Playwright 浏览器连接 + 页面跟踪 + Page↔viewId 匹配
class EdgePlaywrightSession {
  private readonly browser: Browser;
  private readonly groupId: string;
  private readonly networkFilter?: EdgeNetworkFilterLike;
  private readonly viewIdToPage = new Map<string, Page>();
  private readonly pageToViewId = new WeakMap<Page, string>();
  private readonly tabs = new WeakMap<Page, PlaywrightTab>();
  private readonly pageDiscoveryPromises = new Map<Page, Promise<string>>();
  private readonly deferredResults = new Map<string, DeferredEntry>();
  private readonly watchedContexts = new WeakSet<BrowserContext>();
  lastActivityAt = Date.now();
  private disposed = false;

  constructor(
    readonly conversationId: string,
    browser: Browser,
    groupId: string,
    private readonly groupService: EdgeViewGroupServiceLike,
    networkFilter?: EdgeNetworkFilterLike,
    // info 截图换算仿真信息提供者（wire 注入；缺省退化为仅 zoomFactor）
    private readonly screenshotScaleProvider?: EdgeScreenshotScaleProvider,
  ) {
    this.browser = browser;
    this.groupId = groupId;
    this.networkFilter = networkFilter;
    this._attachContextListeners();
    this._scanForNewContexts();
  }

  // info 会话不活动心跳（调用方在每次工具执行时刷新）
  touch(): void {
    this.lastActivityAt = Date.now();
  }

  // info 订阅浏览器各 context 的新 page 事件并解析为视图
  private _attachContextListeners(): void {
    // info browser context 由组级接收集合；这里对现有全部 context 做监听
    this._scanForNewContexts();
  }

  // info 扫描当前浏览器已有 context 与新 page
  private _scanForNewContexts(): void {
    for (const context of this.browser.contexts()) {
      if (this.watchedContexts.has(context)) {
        continue;
      }
      this.watchedContexts.add(context);
      context.on('page', (page) => {
        void this._onPageAdded(page).catch((error) => {
          aiLogger.warn(`[EdgePlaywrightService] Failed to resolve page: ${String(error)}`);
        });
      });
      context.on('close', () => {
        this.watchedContexts.delete(context);
      });
      for (const page of context.pages()) {
        void this._onPageAdded(page).catch((error) => {
          aiLogger.warn(`[EdgePlaywrightService] Failed to resolve page: ${String(error)}`);
        });
      }
    }
  }

  // info 新 page 发现：解析 viewId 并绑定
  private _onPageAdded(page: Page): Promise<string> {
    const resolved = this.pageToViewId.get(page);
    if (resolved) {
      return Promise.resolve(resolved);
    }
    const existing = this.pageDiscoveryPromises.get(page);
    if (existing) {
      return existing;
    }
    const promise = this._resolvePage(page).finally(() => {
      if (this.pageDiscoveryPromises.get(page) === promise) {
        this.pageDiscoveryPromises.delete(page);
      }
    });
    this.pageDiscoveryPromises.set(page, promise);
    return promise;
  }

  // info 解析单页的 viewId 并建立映射与感知层
  private async _resolvePage(page: Page): Promise<string> {
    page.once('close', () => this._onPageRemoved(page));
    page.setDefaultTimeout(10_000);
    this.tabs.set(page, new PlaywrightTab(page, this.networkFilter));

    const viewId = await this._getPageViewId(page);
    if (page.isClosed()) {
      throw new Error(`Page closed before view id resolved`);
    }
    this.viewIdToPage.set(viewId, page);
    this.pageToViewId.set(page, viewId);
    aiLogger.info(`[EdgePlaywrightService] Resolved page to view ${viewId}`);
    return viewId;
  }

  // info 通过 CDP target 信息中的 edgeViewId 自有字段反解视图
  private async _getPageViewId(page: Page): Promise<string> {
    // info 开启 newCDPSession 读取 targetInfo；不匹配则轮询至 deadline
    const deadline = Date.now() + PAGE_MATCH_DEADLINE_MS;
    let lastError = 'unknown';
    while (Date.now() < deadline) {
      try {
        const session = await page.context().newCDPSession(page);
        try {
          const response = (await session.send('Target.getTargetInfo')) as {
            targetInfo?: { edgeViewId?: string };
          };
          const viewId = response.targetInfo?.edgeViewId ?? '';
          if (viewId) {
            return viewId;
          }
          lastError = `No edgeViewId in targetInfo`;
        } finally {
          await session.detach().catch(() => undefined);
        }
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      await new Promise((resolve) => setTimeout(resolve, PAGE_MATCH_POLL_MS));
    }
    throw new Error(`Timed out matching page to view: ${lastError}`);
  }

  // info 页面移除时摘除映射
  private _onPageRemoved(page: Page): void {
    this.pageDiscoveryPromises.delete(page);
    const viewId = this.pageToViewId.get(page);
    // info 守卫删除：仅当映射仍指向本页时摘除，防止旧页 close 事件迟到误删重建页的新映射
    if (viewId && this.viewIdToPage.get(viewId) === page) {
      this.viewIdToPage.delete(viewId);
    }
    this.pageToViewId.delete(page);
  }

  // info 获取或等待指定视图的 Page
  private async _getPage(viewId: string): Promise<Page> {
    const deadline = Date.now() + PAGE_MATCH_DEADLINE_MS;
    let last = this._livePage(viewId);
    while (!last && Date.now() < deadline) {
      this._scanForNewContexts();
      await Promise.allSettled(Array.from(this.pageDiscoveryPromises.values()));
      last = this._livePage(viewId);
      if (!last) {
        await new Promise((resolve) => setTimeout(resolve, PAGE_MATCH_POLL_MS));
      }
    }
    if (!last) {
      throw new Error(`Page "${viewId}" not found`);
    }
    return last;
  }

  // info 取视图映射的存活 Page：缓存命中但已关闭（webview 重建后旧页 close 事件未达）时自愈清理
  private _livePage(viewId: string): Page | undefined {
    const page = this.viewIdToPage.get(viewId);
    if (page && page.isClosed()) {
      this.viewIdToPage.delete(viewId);
      return undefined;
    }
    return page ?? undefined;
  }

  // info 获取页概要（感知层）
  async getSummary(viewId: string, full = false): Promise<EdgeSummaryResult> {
    const page = await this._getPage(viewId);
    const tab = this.tabs.get(page);
    if (!tab) {
      throw new Error(`Failed to get page summary for view ${viewId}`);
    }
    return tab.getSummary(full);
  }

  // info 等待页面导航到期望地址后返回概要
  async waitForPageAndGetSummary(viewId: string, expectedUrl: string): Promise<EdgeSummaryResult> {
    const page = await this._getPage(viewId);
    try {
      if (expectedUrl !== 'about:blank' && page.url() === 'about:blank') {
        await page.waitForURL(
          (url) => url.toString() !== 'about:blank',
          { waitUntil: 'domcontentloaded', timeout: OPEN_PAGE_NAVIGATION_TIMEOUT_MS },
        );
      } else {
        await page.waitForLoadState('domcontentloaded', { timeout: OPEN_PAGE_NAVIGATION_TIMEOUT_MS });
      }
    } catch (error) {
      if (!isNavigationTimeoutError(error)) {
        throw error;
      }
      throw new Error(`Timed out waiting for browser page to navigate to "${expectedUrl}". The page is open and can be reused.`);
    }
    return this.getSummary(viewId, true);
  }

  // info 在页面内执行已编译函数（page API + args）
  private async _runAgainstPage<T>(
    viewId: string,
    fn: (page: Page, args: unknown[]) => unknown,
    args: unknown[] = [],
  ): Promise<T> {
    const page = await this._getPage(viewId);
    const tab = this.tabs.get(page);
    if (!tab) {
      throw new Error(`Failed to execute function against view ${viewId}`);
    }
    // info 以沙箱化 page 代理注入 vm，阻断模型代码经元属性逃逸主进程
    return tab.safeRunAgainstPage(async () => fn(createSandboxedPage(page), args) as T);
  }

  // info 编译函数定义（受限沙箱）
  // info 隔离边界：空 context + 冻结全局 → 模型代码不可见 require/process/Buffer/global 等主进程 API；
  // info 仅注入 page/args 两个入参，且 page 为沙箱代理（见 createSandboxedPage）
  private async _compileFunction(fnDef: string): Promise<(page: Page, args: unknown[]) => unknown> {
    const vm = await import('node:vm');
    // info 显式受限 context：空沙箱对象 + 冻结全局，防止模型代码挂载/读取额外全局
    const context = vm.createContext({}) as Record<string, unknown>;
    Object.freeze(context);
    const fn = vm.compileFunction(`return (${fnDef})(page, ...args)`, ['page', 'args'], {
      parsingContext: context,
    });
    return fn as (page: Page, args: unknown[]) => unknown;
  }

  // info 同步执行函数（无超时限制）
  private async _invokeSync(
    viewId: string,
    fn: (page: Page, args: unknown[]) => unknown,
    args: unknown[],
  ): Promise<{ result?: unknown; error?: string; summary: string }> {
    let result: unknown;
    let error: string | undefined;
    try {
      result = await this._runAgainstPage(viewId, fn, args);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    const summaryResult = await this._summarySafe(viewId);
    return {
      result,
      error,
      summary: summaryResult,
    };
  }

  // info 格式化概要为纯文本（注入 ai 快照或网络拦截提示）
  private _formatSummary(result: EdgeSummaryResult): string {
    const lines: string[] = [];
    if (result.networkPolicyError) {
      lines.push(`[Network policy] ${result.networkPolicyError}`);
      return lines.join('\n');
    }
    lines.push(`Title: ${result.title}`);
    lines.push(`URL: ${result.url}`);
    if (result.activeDialog) {
      lines.push(`Active dialog: ${result.activeDialog}`);
    }
    if (result.fileChooserActive) {
      lines.push(`File chooser is active`);
    }
    lines.push(`Console errors (${result.events.consoleErrors.length}): ${result.events.consoleErrors.join(' | ')}`);
    lines.push(`Console warnings: ${result.events.consoleWarnings.join(' | ')}`);
    lines.push(`Page errors: ${result.events.pageErrors.join(' | ')}`);
    lines.push(`Failed requests: ${result.events.failedRequests.join(' | ')}`);
    if (result.ariaSnapshot) {
      lines.push('--- ARIA snapshot ---');
      lines.push(result.ariaSnapshot);
    }
    return lines.join('\n');
  }

  // info 安全获取概要：视图不存在等异常时降级为提示文本，不向调用方抛错
  // info 场景：工具执行失败后仍需返回 error+summary 结构化结果，概要缺失不应掩盖原始错误
  private async _summarySafe(viewId: string): Promise<string> {
    try {
      return this._formatSummary(await this.getSummary(viewId));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return `(无法获取页面概要: ${reason})`;
    }
  }

  // info 执行函数，支持超时续等（deferred）
  async invokeFunction(
    viewId: string,
    fnDef: string,
    args: unknown[] = [],
    timeoutMs?: number,
  ): Promise<EdgeInvokeFunctionResult> {
    this.touch();
    const logId = randomUUID();
    aiLogger.info(`[EdgePlaywrightService] Invoke fn ${logId} on view ${viewId}`);
    let fn: (page: Page, args: unknown[]) => unknown;
    try {
      fn = await this._compileFunction(fnDef);
    } catch (err) {
      const summaryResult = await this._summarySafe(viewId);
      return { error: err instanceof Error ? err.message : String(err), summary: summaryResult };
    }

    // info 带超时：竞态 + deferred
    if (timeoutMs !== undefined) {
      return this._runWithDeferral(viewId, async (page, a) => fn(page, a), args, timeoutMs);
    }

    return this._invokeSync(viewId, fn, args);
  }

  // info deferred 续等：取回被挂起的结果并继续等待
  async waitForDeferredResult(deferredResultId: string, timeoutMs: number): Promise<EdgeInvokeFunctionResult> {
    const entry = this.deferredResults.get(deferredResultId);
    if (!entry) {
      throw new Error(`No deferred result found with ID "${deferredResultId}". It may have been cleaned up or consumed.`);
    }
    const { viewId, promise } = entry;
    this.deferredResults.delete(deferredResultId);
    return this._awaitWithSummary(viewId, promise, timeoutMs, deferredResultId);
  }

  // info 超时执行：超时则挂起为 deferred result
  private async _runWithDeferral(
    viewId: string,
    fn: (page: Page, args: unknown[]) => Promise<unknown>,
    args: unknown[],
    timeoutMs: number,
  ): Promise<EdgeInvokeFunctionResult> {
    const deferredPromise = this._runAgainstPage(viewId, fn, args);
    let interrupted = false;
    let result: unknown;
    let error: string | undefined;
    try {
      result = await raceTimeout(deferredPromise, timeoutMs, () => {
        interrupted = true;
      });
    } catch (err) {
      if (err instanceof DialogInterruptedError) {
        interrupted = true;
      }
      error = err instanceof Error ? err.message : String(err);
    }

    let deferredResultId: string | undefined;
    if (interrupted) {
      deferredResultId = randomUUID();
      this._registerDeferred(deferredResultId, viewId, deferredPromise);
      aiLogger.info(`[EdgePlaywrightService] Execution interrupted, deferred as ${deferredResultId}`);
    }

    const summary = await this._summarySafe(viewId);
    return { result, error, summary, deferredResultId };
  }

  // info 登记 deferred result 并设 5 分钟清理
  private _registerDeferred(id: string, viewId: string, promise: Promise<unknown>): void {
    const timer = setTimeout(() => {
      this.deferredResults.delete(id);
    }, DEFERRED_RESULT_CLEANUP_MS);
    this.deferredResults.set(id, {
      viewId,
      promise,
      timer,
    });
  }

  // info 续等挂起结果并附概要
  private async _awaitWithSummary(
    viewId: string,
    promise: Promise<unknown>,
    timeoutMs: number,
    deferredResultId: string,
  ): Promise<EdgeInvokeFunctionResult> {
    const state: { result?: unknown; error?: string; interrupted?: boolean } = {};
    try {
      state.result = await raceTimeout(promise, timeoutMs, () => {
        state.interrupted = true;
        // info 仍被中断则重新挂起同一 promise，沿用原 id 可继续续等
        this._registerDeferred(deferredResultId, viewId, promise);
      });
    } catch (err) {
      state.error = err instanceof Error ? err.message : String(err);
    }
    const summary = await this._summarySafe(viewId);
    return {
      result: state.result,
      error: state.error,
      summary,
      deferredResultId: state.interrupted ? deferredResultId : undefined,
    };
  }

  // info 回复页面对话框
  async replyToDialog(viewId: string, accept: boolean, promptText?: string): Promise<string> {
    const page = await this._getPage(viewId);
    const tab = this.tabs.get(page);
    if (!tab) {
      throw new Error(`Failed to reply to dialog on view ${viewId}`);
    }
    await tab.replyToDialog(accept, promptText);
    return this._formatSummary(await tab.getSummary());
  }

  // info 应答文件选择器：向活动文件选择器注入文件路径列表
  async replyToFileChooser(viewId: string, files: string[]): Promise<string> {
    const page = await this._getPage(viewId);
    const tab = this.tabs.get(page);
    if (!tab) {
      throw new Error(`Failed to reply to file chooser on view ${viewId}`);
    }
    await tab.replyToFileChooser(files);
    return this._formatSummary(await tab.getSummary());
  }

  // info 捕获视图截图（对齐 VS Code：优先 webContents.capturePage，未注册时回退 Playwright）
  // info @param viewId 目标视图
  // info @param pageRect 元素 CSS 像素框（可选，缺省截视口）
  // info @returns JPEG base64 数据与捕获模式
  async captureScreenshot(viewId: string, pageRect?: EdgePageRect): Promise<EdgeScreenshotResult> {
    // info 先确保会话页已解析（viewId→page 映射就绪），再取注册表 webContents
    await this._getPage(viewId);
    const webContents = getEdgeViewRegistry().getWebContents(viewId);
    if (!webContents) {
      // info 回退：webContents 未注册（如页面刚创建）时退化为 Playwright 截图
      return this._screenshotViaPlaywright(viewId, pageRect);
    }
    return this._captureWebContents(webContents, pageRect);
  }

  // info 经 webContents.capturePage 捕获：规避 Playwright 截图闪烁、支持三因子换算
  private async _captureWebContents(
    webContents: Electron.WebContents,
    pageRect?: EdgePageRect,
  ): Promise<EdgeScreenshotResult> {
    // info 对齐 VS Code 意图：capturePage 的 stayHidden:true 会强制隐藏页渲染一帧，
    // info 无需（也无法）对 webview webContents 调用 setVisible；配合下方重试兜底瞬时未就绪
    // info pageRect 为 CSS 像素，需按 visualViewportScale × zoomFactor × emulationScale
    // info 换算为屏幕像素后交给 capturePage（缺省仿真取 1，退化为仅 zoomFactor）
    let screenRect: Electron.Rectangle | undefined;
    if (pageRect) {
      const zoomFactor = webContents.getZoomFactor();
      const emulationScale = this.screenshotScaleProvider?.getEmulationScale(webContents.id) ?? 1;
      const visualViewportScale =
        (await this.screenshotScaleProvider?.getVisualViewportScale(webContents.id)) ?? 1;
      const factor = visualViewportScale * zoomFactor * emulationScale;
      screenRect = {
        x: pageRect.x * factor,
        y: pageRect.y * factor,
        width: pageRect.width * factor,
        height: pageRect.height * factor,
      };
    }
    const image = await this._captureWithRetry(webContents, screenRect);
    const jpeg = image.toJPEG(SCREENSHOT_QUALITY);
    return {
      mode: pageRect ? 'element' : 'viewport',
      base64: jpeg.toString('base64'),
    };
  }

  // info capturePage 重试：UnknownVizError 为渲染管线未就绪的瞬时错误，重试后恢复
  private async _captureWithRetry(
    webContents: Electron.WebContents,
    screenRect?: Electron.Rectangle,
  ): Promise<Electron.NativeImage> {
    let lastError: Error | undefined;
    for (let attempt = 0; attempt < CAPTURE_RETRY_ATTEMPTS; attempt += 1) {
      try {
        // info stayHidden:true 保证后台/隐藏视图也能稳定捕获（对齐 VS Code）
        return await webContents.capturePage(screenRect, { stayHidden: true });
      } catch (error) {
        // info UnknownVizError / display surface 未就绪均为渲染管线瞬时错误，重试后恢复
        const isTransient =
          error instanceof Error &&
          (error.message === 'UnknownVizError' ||
            error.message.includes('display surface not available'));
        if (isTransient) {
          lastError = error;
          await new Promise((resolve) => setTimeout(resolve, CAPTURE_RETRY_INTERVAL_MS));
          continue;
        }
        throw error;
      }
    }
    throw new Error(`Failed to capture screenshot after ${CAPTURE_RETRY_ATTEMPTS} attempts`, {
      cause: lastError,
    });
  }

  // info Playwright 截图回退（webContents 未注册时使用，无闪烁规避与缩放换算）
  private async _screenshotViaPlaywright(
    viewId: string,
    pageRect?: EdgePageRect,
  ): Promise<EdgeScreenshotResult> {
    const page = await this._getPage(viewId);
    if (pageRect) {
      const buf = await page.screenshot({
        type: 'jpeg',
        quality: SCREENSHOT_QUALITY,
        clip: pageRect,
      });
      return { mode: 'element', base64: buf.toString('base64') };
    }
    const buf = await page.screenshot({ type: 'jpeg', quality: SCREENSHOT_QUALITY });
    return { mode: 'viewport', base64: buf.toString('base64') };
  }

  // info 获取全量 console 日志（含 pageerror，有界缓冲快照；供模型排查运行时报错）
  async getConsoleLogs(viewId: string): Promise<string[]> {
    const page = await this._getPage(viewId);
    const tab = this.tabs.get(page);
    if (!tab) {
      return [];
    }
    return tab.getConsoleLogs();
  }

  // info 销毁会话：关闭浏览器连接与全部监听
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const { timer } of Array.from(this.deferredResults.values())) {
      clearTimeout(timer);
    }
    this.deferredResults.clear();
    this.viewIdToPage.clear();
    try {
      void this.browser.close().catch(() => undefined);
    } catch {
      /* 关闭失败忽略 */
    }
    // info 销毁本会话对应组（组级 browser 端点摘除全部视图）
    void this.groupService.destroyGroup(this.groupId).catch(() => undefined);
  }
}

// info deferred result 内部条目
interface DeferredEntry {
  readonly viewId: string;
  readonly promise: Promise<unknown>;
  timer: NodeJS.Timeout;
}

// info 全局 Playwright 连接服务
export class EdgePlaywrightService {
  private readonly sessions = new Map<string, EdgePlaywrightSession>();
  private readonly pendingInits = new Map<string, Promise<EdgePlaywrightSession>>();
  private readonly _messages = new Map<string, ConnectOverCDPTransport>();
  private readonly inactivityTimers = new Map<string, NodeJS.Timeout>();
  private readonly groupService: EdgeViewGroupServiceLike;
  private readonly networkFilter?: EdgeNetworkFilterLike;
  // info 截图换算仿真信息提供者（wire 注入；缺省时退化为仅 zoomFactor）
  private readonly screenshotScaleProvider?: EdgeScreenshotScaleProvider;
  private disposed = false;

  constructor(deps: {
    groupService: EdgeViewGroupServiceLike;
    networkFilter?: EdgeNetworkFilterLike;
    screenshotScaleProvider?: EdgeScreenshotScaleProvider;
  }) {
    this.groupService = deps.groupService;
    this.networkFilter = deps.networkFilter;
    this.screenshotScaleProvider = deps.screenshotScaleProvider;
  }

  // info 获取或创建会话（惰性 + 并发去重）
  private async _getOrCreateSession(conversationId: string): Promise<EdgePlaywrightSession> {
    const existing = this.sessions.get(conversationId);
    if (existing) {
      this._touchSession(conversationId);
      return existing;
    }
    const pending = this.pendingInits.get(conversationId);
    if (pending) {
      return pending;
    }
    const initPromise = this._initSession(conversationId);
    this.pendingInits.set(conversationId, initPromise);
    try {
      return await initPromise;
    } finally {
      this.pendingInits.delete(conversationId);
    }
  }

  // info 刷新会话不活动计时（30 分钟无动作则清理）
  private _touchSession(conversationId: string): void {
    const existing = this.inactivityTimers.get(conversationId);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      aiLogger.info(`[EdgePlaywrightService] Session ${conversationId} inactive, disposing`);
      this.inactivityTimers.delete(conversationId);
      this._disposeSessionInternal(conversationId);
    }, SESSION_INACTIVITY_MS);
    timer.unref?.();
    this.inactivityTimers.set(conversationId, timer);
  }

  // info 初始化会话：创建组 + connectOverCDP + 页面发现
  private async _initSession(conversationId: string): Promise<EdgePlaywrightSession> {
    const groupId = await this.groupService.createGroup({ audience: { type: 'agent', sessionId: conversationId } });

    let browser: Browser;
    try {
      const playwright = await import('playwright-core');
      const transport = this._createTransport(groupId);
      browser = await playwright.chromium.connectOverCDP(transport);
    } catch (error) {
      await this.groupService.destroyGroup(groupId).catch(() => undefined);
      throw error;
    }

    if (this.disposed) {
      void browser.close().catch(() => undefined);
      await this.groupService.destroyGroup(groupId).catch(() => undefined);
      throw new Error('EdgePlaywrightService was disposed during initialization');
    }

    const session = new EdgePlaywrightSession(
      conversationId,
      browser,
      groupId,
      this.groupService,
      this.networkFilter,
      this.screenshotScaleProvider,
    );

    // info browser 断开即销毁会话（下次工具调用会重建）
    browser.on('disconnected', () => {
      aiLogger.info(`[EdgePlaywrightService] Browser disconnected for session ${conversationId}`);
      this._disposeSessionInternal(conversationId);
    });

    this.sessions.set(conversationId, session);
    this._touchSession(conversationId);
    return session;
  }

  // info 内部销毁会话（取消不活动计时并释放）
  private _disposeSessionInternal(conversationId: string): void {
    const timer = this.inactivityTimers.get(conversationId);
    if (timer) {
      clearTimeout(timer);
    }
    this.inactivityTimers.delete(conversationId);
    this._messages.delete(conversationId);
    const session = this.sessions.get(conversationId);
    if (session) {
      this.sessions.delete(conversationId);
      session.dispose();
    }
  }

  // info 构造组级 CDP transport：桥接组消息面到 Playwright
  private _createTransport(groupId: string): ConnectOverCDPTransport {
    // info 组级 CDP 消息透传给 Playwright 的 onmessage（连接建立后由 Playwright 赋值）
    this.groupService.onDynamicCDPMessage(groupId, (msg) => {
      aiLogger.info(
        `[EdgePlaywrightService][transport] deliver id=${(msg as { id?: number }).id} method=${(msg as { method?: string }).method} sessionId=${(msg as { sessionId?: string }).sessionId}`,
      );
      // info 必须异步投递（setImmediate）：Playwright 的 CRSession.send 先经 _rawSend 同步进入
      // info transport.send，随后才注册 callback；若响应同步回传，_onMessage 会在 callback 注册前
      // info 执行并触发 assert(!object.id)，导致请求 promise 永久挂起、connectOverCDP 超时
      setImmediate(() => {
        const tt = this._messages.get(groupId);
        tt?.onmessage?.(msg as never);
      });
    });
    // info onclose/onmessage 为连续字段，由 Playwright 在赋值 onmessage 后原子写入
    const transport: ConnectOverCDPTransport = {
      close: () => {
        this._messages.get(groupId)?.onclose?.();
      },
      send: (rawMessage: object) => {
        aiLogger.info(
          `[EdgePlaywrightService][transport] send id=${(rawMessage as { id?: number }).id} method=${(rawMessage as { method?: string }).method} sessionId=${(rawMessage as { sessionId?: string }).sessionId}`,
        );
        // info Playwright 传结构化的 CDP 消息（非 JSON 字符串）
        if (!isEdgeCdpRequest(rawMessage)) {
          throw new Error(`[EdgePlaywrightService] Unexpected CDP transport payload (type: ${typeof rawMessage})`);
        }
        const message = rawMessage as EdgeCdpRequest;
        void this.groupService.sendCDPMessage(groupId, message);
      },
    };
    this._messages.set(groupId, transport);
    return transport;
  }

  // info 等待页面导航并获取概要
  async waitForPageAndGetSummary(conversationId: string, viewId: string, expectedUrl: string): Promise<EdgeSummaryResult> {
    const session = await this._getOrCreateSession(conversationId);
    return session.waitForPageAndGetSummary(viewId, expectedUrl);
  }

  // info 获取页概要
  async getSummary(conversationId: string, viewId: string, full = false): Promise<EdgeSummaryResult> {
    const session = await this._getOrCreateSession(conversationId);
    return session.getSummary(viewId, full);
  }

  // info 在页面内执行函数（支持超时续等）
  async invokeFunction(
    conversationId: string,
    viewId: string,
    fnDef: string,
    args: unknown[] = [],
    timeoutMs?: number,
  ): Promise<EdgeInvokeFunctionResult> {
    const session = await this._getOrCreateSession(conversationId);
    return session.invokeFunction(viewId, fnDef, args, timeoutMs);
  }

  // info 续等 deferred result
  async waitForDeferredResult(
    conversationId: string,
    deferredResultId: string,
    timeoutMs: number,
  ): Promise<EdgeInvokeFunctionResult> {
    const session = await this._getOrCreateSession(conversationId);
    return session.waitForDeferredResult(deferredResultId, timeoutMs);
  }

  // info 回复对话框
  async replyToDialog(
    conversationId: string,
    viewId: string,
    accept: boolean,
    promptText?: string,
  ): Promise<string> {
    const session = await this._getOrCreateSession(conversationId);
    return session.replyToDialog(viewId, accept, promptText);
  }

  // info 应答文件选择器
  async replyToFileChooser(
    conversationId: string,
    viewId: string,
    files: string[],
  ): Promise<string> {
    const session = await this._getOrCreateSession(conversationId);
    return session.replyToFileChooser(viewId, files);
  }

  // info 捕获视图截图（优先 webContents.capturePage，未注册时回退 Playwright）
  async captureScreenshot(
    conversationId: string,
    viewId: string,
    pageRect?: EdgePageRect,
  ): Promise<EdgeScreenshotResult> {
    const session = await this._getOrCreateSession(conversationId);
    return session.captureScreenshot(viewId, pageRect);
  }

  // info 获取全量 console 日志（含 pageerror，供模型排查运行时报错）
  async getConsoleLogs(conversationId: string, viewId: string): Promise<string[]> {
    const session = await this._getOrCreateSession(conversationId);
    return session.getConsoleLogs(viewId);
  }

  // info 销毁会话
  async disposeSession(conversationId: string): Promise<void> {
    this._disposeSessionInternal(conversationId);
  }

  // info 销毁全部会话（对齐 VS Code onDidDisposeSession 批量回收，不释放服务本身）
  disposeAllSessions(): void {
    for (const conversationId of Array.from(this.sessions.keys())) {
      this._disposeSessionInternal(conversationId);
    }
  }

  // info 释放全部会话
  dispose(): void {
    this.disposed = true;
    for (const sessionId of Array.from(this.inactivityTimers.keys())) {
      clearTimeout(this.inactivityTimers.get(sessionId)!);
    }
    this.inactivityTimers.clear();
    for (const session of Array.from(this.sessions.values())) {
      session.dispose();
    }
    this.sessions.clear();
    this.pendingInits.clear();
    this._messages.clear();
  }
}