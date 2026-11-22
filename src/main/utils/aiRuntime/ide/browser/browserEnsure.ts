// info 独立浏览器窗口按需自启：AI 工具调用前确保宿主浏览器窗口已打开且渲染层就绪，
// info 消除「必须由用户手动打开浏览器窗口」的前置门槛
// info 洋葱分层：本文件为服务层，工具层（browser_control / playwright）仅依赖此处导出

import { webContents as electronWebContents, type WebContents } from 'electron';
import {
  getYunaChildWindow,
  openYunaBrowserWindow,
} from '../../../routerWin/ide/yunaAppWindow';
import type { BrowserEngineKind } from './browserEngineCapabilityCore';
import type { WebkitEnsureInstallOptions } from './browserWebkitEnsureInstallCore';

/** 渲染层就绪轮询间隔（毫秒） */
const READY_POLL_INTERVAL_MS = 120;

/** 渲染层就绪默认等待上限（毫秒） */
const DEFAULT_READY_TIMEOUT_MS = 15_000;

/** 未加载真实页面的标签页 URL（空白起始页） */
const BLANK_URLS = new Set(['', 'about:blank']);

/**
 * 把导航目标归一为可直接加载的 URL（非法形态退化为搜索页）
 * 用于新建浏览器窗口的初始标签页：空白页会让自动化工具无法接管
 * @param raw 原始输入（URL 或纯文本搜索词）
 * @returns 归一后的 URL；空输入返回空串
 */
export const normalizeBrowserSeedUrl = (raw: string): string => {
  const text = raw.trim();
  if (!text) {
    return '';
  }
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(text)) {
    // info Windows 盘符路径（如 C:\dir\a.html）形似 scheme，实为本地路径，退化为搜索
    if (/^[a-zA-Z]:[\\/]/.test(text)) {
      return `https://www.bing.com/search?q=${encodeURIComponent(text)}`;
    }
    return text;
  }
  if (/^[^\s/]+\.[^\s/]+/.test(text)) {
    return `https://${text}`;
  }
  return `https://www.bing.com/search?q=${encodeURIComponent(text)}`;
};

/**
 * 在宿主浏览器窗口内查找已挂载的 webview（优先返回带 URL 的活动标签）
 * @returns 渲染层已挂载返回对应 WebContents，未挂载返回 null
 */
const findBrowserWebview = (hostKey: string): WebContents | null => {
  const win = getYunaChildWindow(hostKey, 'browser');
  if (!win || win.isDestroyed()) {
    return null;
  }
  const hostWcId = win.webContents.id;
  const candidates = electronWebContents.getAllWebContents().filter((contents) => {
    if (contents.isDestroyed() || contents.getType() !== 'webview') {
      return false;
    }
    try {
      const host = contents.hostWebContents;
      return !!host && !host.isDestroyed() && host.id === hostWcId;
    } catch {
      return false;
    }
  });
  if (candidates.length === 0) {
    return null;
  }
  const active = candidates.find((contents) => {
    try {
      return !BLANK_URLS.has(contents.getURL());
    } catch {
      return false;
    }
  });
  return active ?? candidates[0] ?? null;
};

/**
 * 轮询等待条件成立（最后一次判定也计入，避免临界时刻误判未就绪）
 * @param predicate 同步判定函数
 * @param timeoutMs 等待上限（毫秒）
 */
const waitUntil = async (predicate: () => boolean, timeoutMs: number): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL_MS));
  }
  return predicate();
};

/** 按需自启选项 */
export interface EnsureBrowserWindowOptions {
  /** 新建窗口时作为初始标签页的导航目标（原始输入） */
  initialUrl?: string;
  /** 等待渲染层就绪的上限（毫秒） */
  timeoutMs?: number;
  /** 显式请求的浏览器引擎（缺省保持现有 Chromium 窗口行为） */
  engine?: BrowserEngineKind;
  /** 是否允许显式回退到其他可用引擎（默认 false） */
  allowEngineFallback?: boolean;
  /** WebKit 显式本地安装钩子（缺省不安装、不下载） */
  webkitInstall?: WebkitEnsureInstallOptions;
}

/** 按需自启结果 */
export type EnsureBrowserWindowResult = {
  /** 浏览器渲染层是否已就绪 */
  ok: boolean;
  /** 本次调用是否新建了窗口 */
  opened: boolean;
  /** 是否已加载可用的 webview（窗口存活但空白页时为 false） */
  hasWebview: boolean;
  /** 失败原因（ok 为 false 时存在） */
  error?: string;
  /** 显式选中的浏览器引擎（仅调用方指定 engine 时存在） */
  engine?: BrowserEngineKind;
  /** 引擎选择或回退的用户可见说明（仅调用方指定 engine 时存在） */
  engineExplanation?: string;
};
/** 宿主窗口是否仍存活 */
const isBrowserWindowAlive = (hostKey: string): boolean => {
  const win = getYunaChildWindow(hostKey, 'browser');
  return !!win && !win.isDestroyed();
};

/** 同宿主冷启动单飞表：并发调用共享同一次开窗与就绪等待 */
const coldStarts = new Map<string, Promise<EnsureBrowserWindowResult>>();
/**
 * 冷启动浏览器窗口并等待渲染层就绪（同一宿主并发调用只执行一次）
 * @param hostKey 宿主窗口 id
 * @param opts 初始导航目标与就绪等待上限
 */
const coldStartBrowserWindow = async (
  hostKey: string,
  opts?: EnsureBrowserWindowOptions,
): Promise<EnsureBrowserWindowResult> => {
  const seedUrl = normalizeBrowserSeedUrl(opts?.initialUrl ?? '');
  // info 开窗前重放持久化会话配置（动态引入规避 electron-store 于模块加载期初始化）
  try {
    const { replayPersistedBrowserConfigForHost } = await import('./browserConfigCore');
    await replayPersistedBrowserConfigForHost(hostKey);
  } catch {
    // info 重放失败不阻断开窗（无配置/存储异常时使用分区默认行为）
  }
  try {
    openYunaBrowserWindow(hostKey, seedUrl || undefined);
  } catch (error) {
    // info 开窗失败直接给出阶段信息，调用方无需猜测是窗口还是渲染层问题
    return {
      ok: false,
      opened: true,
      hasWebview: false,
      error: `browser-window-open-failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const ready = await waitUntil(
    () => !!findBrowserWebview(hostKey),
    opts?.timeoutMs ?? DEFAULT_READY_TIMEOUT_MS,
  );
  if (!ready) {
    // info 窗口已创建但 webview 尚未挂载：视为窗口就绪、页面未就绪，由调用方决定空状态或导航
    if (isBrowserWindowAlive(hostKey)) {
      return { ok: true, opened: true, hasWebview: false };
    }
    return { ok: false, opened: true, hasWebview: false, error: 'browser-window-not-ready' };
  }
  return { ok: true, opened: true, hasWebview: true };
};

/**
 * 复用已打开窗口：等待渲染层就绪，空白页时补一次导航
 * @param hostKey 宿主窗口 id
 * @param opts 初始导航目标与就绪等待上限
 */
const reuseBrowserWindow = async (
  hostKey: string,
  opts?: EnsureBrowserWindowOptions,
): Promise<EnsureBrowserWindowResult> => {
  const rawTarget = opts?.initialUrl ?? '';
  const seedUrl = normalizeBrowserSeedUrl(rawTarget);
  const ready = await waitUntil(
    () => !!findBrowserWebview(hostKey),
    opts?.timeoutMs ?? DEFAULT_READY_TIMEOUT_MS,
  );
  if (!ready) {
    // info 等待期间窗口可能被关闭：区分「窗口仍在但页面未就绪」与「窗口已消失」
    if (isBrowserWindowAlive(hostKey)) {
      return { ok: true, opened: false, hasWebview: false };
    }
    return { ok: false, opened: false, hasWebview: false, error: 'browser-window-not-ready' };
  }
  // info 窗口早已打开且停在空白页时补一次导航，让自动化工具能立即接管页面
  if (seedUrl) {
    const currentUrl = findBrowserWebview(hostKey)?.getURL() ?? '';
    if (BLANK_URLS.has(currentUrl)) {
      const { dispatchBrowserControl } = await import('./browserControl');
      dispatchBrowserControl(hostKey, { type: 'navigate', target: rawTarget });
    }
  }
  return { ok: true, opened: false, hasWebview: true };
};

/**
 * 确保宿主的独立浏览器窗口已打开且渲染层就绪
 * 已运行实例直接复用；冷启动按宿主单飞，避免并发调用重复拉起窗口
 * @param hostKey 宿主窗口 id
 * @param opts 初始目标、就绪上限与显式引擎请求
 */
export const ensureYunaBrowserWindowReady = async (
  hostKey: string,
  opts?: EnsureBrowserWindowOptions,
): Promise<EnsureBrowserWindowResult> => {
  // info 仅显式请求引擎时才探测，缺省保持原有开窗行为
  const gate = opts?.engine
    ? await (await import('./browserEngineEnsureAdapter')).openBrowserEnsureEngineGate({
        engine: opts.engine,
        allowFallback: opts.allowEngineFallback === true,
        ...(opts.webkitInstall ? { webkitInstall: opts.webkitInstall } : {}),
      })
    : null;
  if (gate?.failure) {
    return gate.failure;
  }
  /** 把引擎信息写入结果（未请求引擎时原样返回） */
  const decorate = <T extends EnsureBrowserWindowResult>(result: T): T =>
    gate ? gate.decorate(result) : result;
  if (isBrowserWindowAlive(hostKey)) {
    return decorate(await reuseBrowserWindow(hostKey, opts));
  }
  const inflight = coldStarts.get(hostKey);
  if (inflight) {
    // info 并发调用共享首次冷启动结果：后到调用同样按「入口时无窗口」报告 opened
    return decorate({ ...(await inflight), opened: true });
  }
  const flight = coldStartBrowserWindow(hostKey, opts);
  coldStarts.set(hostKey, flight);
  try {
    return decorate(await flight);
  } finally {
    // info 无论成功失败都释放单飞槽位：失败后下一次调用可重试，不会被失败结果粘住
    if (coldStarts.get(hostKey) === flight) {
      coldStarts.delete(hostKey);
    }
  }
};
