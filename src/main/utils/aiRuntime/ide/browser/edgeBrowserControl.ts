// info Edge 独立浏览器动作执行器
// info 职责：把 browser_control 的语义动作直接落到 Edge 原生 WebContentsView（不经渲染层 IPC 往返）
// info 页面脚本与 yuna 内置浏览器同口径（shared/browser/browserPageOpsScript），保证读页/操作语义一致

import type { BrowserWindow } from 'electron';
import {
  captureEdgeViewScreenshot,
  executeEdgeViewJavaScript,
  getActiveEdgeViewTabId,
  getEdgeViewSnapshot,
  getEdgeViewWebContents,
  listEdgeViewTabIds,
  navigateEdgeView,
  resolveEdgeViewTabId,
  waitEdgeViewLoadSettled,
} from '../../agents/edge/edgeIpc/edgeWebViewHost';
import {
  buildBrowserClickScript,
  buildBrowserDragScript,
  buildBrowserHoverScript,
  buildBrowserInputScript,
  buildBrowserPressKeyScript,
  buildBrowserReadPageScript,
  buildBrowserScrollScript,
  buildBrowserSelectOptionScript,
  buildBrowserWaitForSelectorScript,
  clampBrowserReadMaxChars,
  clampBrowserWaitTimeout,
  normalizeBrowserExtractedText,
} from '../../../../../shared/browser/browserPageOpsScript';

/** Edge 动作执行入参（字段与 browser_control schema 一一对应） */
export interface EdgeBrowserActionInput {
  /** 动作名 */
  action: string;
  /** 导航目标（URL 或搜索词） */
  url?: string;
  /** 导航是否新开标签页 */
  newTab?: boolean;
  /** 目标标签页 id（缺省活动标签页） */
  tabId?: string;
  /** CSS 选择器 */
  selector?: string;
  /** 输入文本 */
  text?: string;
  /** 输入后回车 */
  pressEnter?: boolean;
  /** 读页附带 HTML */
  includeHtml?: boolean;
  /** 读页文本上限 */
  maxChars?: number;
  /** 动作前等待页面加载稳定 */
  waitForLoad?: boolean;
  /** 等待元素可见 */
  visible?: boolean;
  /** 超时毫秒 */
  timeoutMs?: number;
  /** 按键名 */
  key?: string;
  /** 组合键修饰符 */
  modifiers?: string[];
  /** 纵向滚动距离 */
  deltaY?: number;
  /** 横向滚动距离 */
  deltaX?: number;
  /** 拖拽终点坐标 */
  toX?: number;
  /** 拖拽终点坐标 */
  toY?: number;
  /** 拖拽目标选择器 */
  targetSelector?: string;
  /** 文件路径：uploadFile 为待上传文件绝对路径，screenshotPage 为工作区相对保存路径 */
  filePath?: string;
  /** 下拉项目标值 */
  value?: string;
  /** 目标 frame id（frame 级点击/输入） */
  frameId?: string;
  /** 下载 id（downloadWait/downloadCancel） */
  downloadId?: string;
  /** 待写入 Cookie（cookiesSet） */
  cookie?: unknown;
  /** PDF 纸张规格 */
  paperFormat?: string;
  /** PDF 是否横向 */
  landscape?: boolean;
  /** PDF 是否打印背景 */
  printBackground?: boolean;
}

/** Edge 动作默认超时（与内置浏览器 browser_control 的 20s 保持一致） */
export const EDGE_ACTION_TIMEOUT_MS = 20_000;

/** 动作执行结果 */
export type EdgeBrowserActionResult =
  | { ok: true; result: unknown }
  | { ok: false; error: string };

/** 导航目标归一：本地路径/搜索词走 Bing，裸域名补 https */
export function normalizeEdgeNavigateTarget(raw: string): string {
  const text = String(raw ?? '').trim();
  if (!text) {
    return 'about:blank';
  }
  const looksLocalPath =
    /^[a-zA-Z]:[\\/]/.test(text) ||
    /^\\\\/.test(text) ||
    (/\\/.test(text) && !/^[a-zA-Z][a-zA-Z\d+\-.]+:\/\//.test(text));
  if (looksLocalPath) {
    return `https://www.bing.com/search?q=${encodeURIComponent(text)}`;
  }
  if (/^[a-zA-Z][a-zA-Z\d+\-.]+:/.test(text)) {
    return text;
  }
  const looksDomain =
    /^(localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[\w-]+\.)+[a-z]{2,})(?::\d+)?(?:[/?#].*)?$/i.test(
      text,
    );
  return looksDomain
    ? `https://${text}`
    : `https://www.bing.com/search?q=${encodeURIComponent(text)}`;
}

/**
 * 解析动作目标标签页：显式 tabId 优先、回退活动标签页，
 * 无活动标记时复用唯一存活视图（同一 profile 已运行实例），避免重复建视图
 */
export function resolveActionTabId(
  win: BrowserWindow,
  tabId?: string,
): string | undefined {
  const resolved = resolveEdgeViewTabId(win, tabId);
  if (resolved) {
    return resolved;
  }
  // info 显式 tabId 未命中时诚实失败，不静默改投其他标签页
  if (tabId) {
    return undefined;
  }
  const tabs = listEdgeViewTabIds(win);
  return tabs.length === 1 ? tabs[0] : undefined;
}

/** 读取整页/元素内容 */
async function handleReadPage(
  tabId: string,
  input: EdgeBrowserActionInput,
): Promise<unknown> {
  const maxChars = clampBrowserReadMaxChars(input.maxChars);
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserReadPageScript({
      selector: input.selector,
      includeHtml: input.includeHtml === true,
      maxChars,
    }),
  );
  if (raw?.ok === false) {
    throw new Error(String(raw.error ?? 'Failed to read page content.'));
  }
  const text = normalizeBrowserExtractedText(String(raw?.text ?? ''), maxChars);
  return {
    url: String(raw?.url ?? ''),
    title: String(raw?.title ?? ''),
    lang: String(raw?.lang ?? ''),
    selector: raw?.selector ?? null,
    metaDescription: String(raw?.metaDescription ?? ''),
    totalTextLength: Number(raw?.totalTextLength ?? text.length) || text.length,
    text,
    headings: Array.isArray(raw?.headings) ? raw.headings : [],
    links: Array.isArray(raw?.links) ? raw.links : [],
    ...(input.includeHtml === true ? { html: String(raw?.html ?? '') } : {}),
  };
}

/** 点击元素 */
async function handleClick(tabId: string, selector: string): Promise<unknown> {
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserClickScript({ selector }),
  );
  if (raw?.ok === false) {
    throw new Error(String(raw.error ?? 'Failed to click element.'));
  }
  return {
    url: String(raw?.urlAfter ?? ''),
    title: String(raw?.titleAfter ?? ''),
    selector: String(raw?.selector ?? selector),
    tagName: String(raw?.tagName ?? ''),
    text: String(raw?.text ?? ''),
    href: String(raw?.href ?? ''),
    clickPoint: { x: Number(raw?.x ?? 0) || 0, y: Number(raw?.y ?? 0) || 0 },
    urlBefore: String(raw?.urlBefore ?? ''),
    urlAfter: String(raw?.urlAfter ?? ''),
  };
}

/** 输入文本 */
async function handleInput(
  tabId: string,
  selector: string,
  text: string,
  pressEnter?: boolean,
): Promise<unknown> {
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserInputScript({ selector, text, pressEnter }),
  );
  if (raw?.ok === false) {
    throw new Error(String(raw.error ?? 'Failed to input text.'));
  }
  return {
    url: String(raw?.url ?? ''),
    title: String(raw?.title ?? ''),
    selector: String(raw?.selector ?? selector),
    mode: String(raw?.mode ?? ''),
    tagName: String(raw?.tagName ?? ''),
    value: String(raw?.value ?? text),
    pressEnter: raw?.pressEnter === true,
  };
}

/** 等待选择器出现 */
async function handleWaitSelector(
  tabId: string,
  input: EdgeBrowserActionInput,
): Promise<unknown> {
  const timeoutMs = clampBrowserWaitTimeout(input.timeoutMs);
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserWaitForSelectorScript({
      selector: input.selector ?? '',
      visible: input.visible === true,
      timeoutMs,
    }),
  );
  if (raw?.ok === false) {
    throw new Error(
      String(raw.error ?? 'Failed while waiting for selector.'),
    );
  }
  return {
    url: String(raw?.url ?? ''),
    title: String(raw?.title ?? ''),
    selector: String(raw?.selector ?? input.selector ?? ''),
    tagName: String(raw?.tagName ?? ''),
    text: String(raw?.text ?? ''),
    visible: raw?.visible === true,
    size: {
      width: Number(raw?.width ?? 0) || 0,
      height: Number(raw?.height ?? 0) || 0,
    },
    timeoutMs,
  };
}

/** 悬停元素 */
async function handleHover(tabId: string, selector: string): Promise<unknown> {
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserHoverScript({ selector }),
  );
  if (raw?.ok === false) {
    throw new Error(String(raw.error ?? 'Failed to hover element.'));
  }
  return raw;
}

/** 滚动页面或容器 */
async function handleScroll(
  tabId: string,
  input: EdgeBrowserActionInput,
): Promise<unknown> {
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserScrollScript({
      deltaY: input.deltaY,
      deltaX: input.deltaX,
      selector: input.selector,
      alignToSelector: input.value,
    }),
  );
  if (raw?.ok === false) {
    throw new Error(String(raw.error ?? 'Failed to scroll page.'));
  }
  return raw;
}

/** 选择下拉项 */
async function handleSelectOption(
  tabId: string,
  selector: string,
  value: string,
): Promise<unknown> {
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserSelectOptionScript({ selector, value }),
  );
  if (raw?.ok === false) {
    throw new Error(String(raw.error ?? 'Failed to select option.'));
  }
  return raw;
}

/** 派发按键 */
async function handlePressKey(
  tabId: string,
  input: EdgeBrowserActionInput,
): Promise<unknown> {
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserPressKeyScript({
      selector: input.selector,
      key: input.key ?? '',
      modifiers: input.modifiers,
    }),
  );
  if (raw?.ok === false) {
    throw new Error(String(raw.error ?? 'Failed to press key.'));
  }
  return raw;
}

/** 拖拽元素 */
async function handleDrag(
  tabId: string,
  input: EdgeBrowserActionInput,
): Promise<unknown> {
  const raw = await executeEdgeViewJavaScript<Record<string, unknown>>(
    tabId,
    buildBrowserDragScript({
      selector: input.selector ?? '',
      targetSelector: input.targetSelector,
      toX: input.toX,
      toY: input.toY,
    }),
  );
  if (raw?.ok === false) {
    throw new Error(String(raw.error ?? 'Failed to drag element.'));
  }
  return raw;
}

// info 上传文件：CDP DOM.setFileInputFiles（DevTools 已开时诚实失败）
async function handleUploadFile(
  tabId: string,
  selector: string,
  filePath: string,
): Promise<unknown> {
  const wc = getEdgeViewWebContents(tabId);
  if (!wc) {
    throw new Error(`edge-view-not-found: ${tabId}`);
  }
  if (wc.isDevToolsOpened() || wc.debugger.isAttached()) {
    throw new Error(
      'upload-file-unavailable: Close the page DevTools of this tab and retry (the debugger cannot be attached while another debugger session is active).',
    );
  }
  wc.debugger.attach('1.3');
  try {
    await wc.debugger.sendCommand('DOM.enable');
    // info depth=0 只取根节点：querySelector 在整篇文档内匹配，无需回传完整 DOM 树
    const { root } = (await wc.debugger.sendCommand('DOM.getDocument', {
      depth: 0,
    })) as { root: { nodeId: number } };
    const { nodeId } = (await wc.debugger.sendCommand('DOM.querySelector', {
      nodeId: root.nodeId,
      selector,
    })) as { nodeId?: number };
    if (!nodeId) {
      throw new Error('Selector did not match any element.');
    }
    await wc.debugger.sendCommand('DOM.setFileInputFiles', {
      files: [filePath],
      nodeId,
    });
    return { selector, filePath, uploaded: true };
  } finally {
    try {
      wc.debugger.detach();
    } catch {
      // info 调试器已被页面侧断开时忽略
    }
  }
}

/** 读取运行态（活动标签页 + 标签页摘要；不含截图 base64，避免撑爆工具回执） */
export function readEdgeBrowserState(win: BrowserWindow): unknown {
  const tabIds = listEdgeViewTabIds(win);
  const activeTabId = getActiveEdgeViewTabId(win);
  const tabs = tabIds.map((tabId) => {
    const snapshot = getEdgeViewSnapshot(tabId);
    if (!snapshot) {
      return null;
    }
    const { lastScreenshot, ...rest } = snapshot;
    return { ...rest, hasScreenshot: Boolean(lastScreenshot) };
  });
  const activeTab = tabs.find((tab) => tab?.tabId === activeTabId) ?? null;
  return { activeTab, tabs: tabs.filter((tab) => !!tab) };
}

/** 执行单个动作（入参字段与 browser_control 工具入参同名映射） */
export async function executeEdgeBrowserAction(
  win: BrowserWindow,
  input: EdgeBrowserActionInput,
): Promise<EdgeBrowserActionResult> {
  const tabId = resolveActionTabId(win, input.tabId);
  if (!tabId) {
    return {
      ok: false,
      error:
        'edge-browser-no-tab: The Edge browser window has no open tab. Open a page in it and retry.',
    };
  }
  // info waitForSelector 自带等待语义，不做加载预等待：否则两段超时叠加，最坏情况翻倍
  const shouldWait =
    input.waitForLoad !== false && input.action !== 'waitForSelector';
  if (shouldWait) {
    await waitEdgeViewLoadSettled(tabId, input.timeoutMs ?? EDGE_ACTION_TIMEOUT_MS);
  }
  try {
    switch (input.action) {
      case 'readPage':
        return { ok: true, result: await handleReadPage(tabId, input) };
      case 'screenshotPage': {
        const shot = await captureEdgeViewScreenshot(tabId);
        if (!shot) {
          return { ok: false, error: 'screenshot-unavailable' };
        }
        const snapshot = getEdgeViewSnapshot(tabId);
        return {
          ok: true,
          result: {
            dataUrl: shot.dataUrl,
            width: shot.width,
            height: shot.height,
            url: snapshot?.url ?? '',
            title: snapshot?.title ?? '',
          },
        };
      }
      case 'clickElement':
        return {
          ok: true,
          result: await handleClick(tabId, input.selector ?? ''),
        };
      case 'inputText':
        return {
          ok: true,
          result: await handleInput(
            tabId,
            input.selector ?? '',
            input.text ?? '',
            input.pressEnter,
          ),
        };
      case 'waitForSelector':
        return { ok: true, result: await handleWaitSelector(tabId, input) };
      case 'hover':
        return {
          ok: true,
          result: await handleHover(tabId, input.selector ?? ''),
        };
      case 'scroll':
        return { ok: true, result: await handleScroll(tabId, input) };
      case 'selectOption':
        return {
          ok: true,
          result: await handleSelectOption(
            tabId,
            input.selector ?? '',
            input.value ?? '',
          ),
        };
      case 'pressKey':
        return { ok: true, result: await handlePressKey(tabId, input) };
      case 'dragAndDrop':
        return { ok: true, result: await handleDrag(tabId, input) };
      case 'uploadFile':
        return {
          ok: true,
          result: await handleUploadFile(
            tabId,
            input.selector ?? '',
            input.filePath ?? '',
          ),
        };
      default:
        return { ok: false, error: `unsupported-edge-action: ${input.action}` };
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 导航/刷新/前进后退等窗口级动作 */
export async function executeEdgeNavigationAction(
  win: BrowserWindow,
  input: EdgeBrowserActionInput,
): Promise<EdgeBrowserActionResult> {
  const tabId = resolveActionTabId(win, input.tabId);
  if (!tabId) {
    return {
      ok: false,
      error:
        'edge-browser-no-tab: The Edge browser window has no open tab. Open a page in it and retry.',
    };
  }
  try {
    switch (input.action) {
      case 'navigate': {
        if (input.newTab) {
          return { ok: false, error: 'navigate-new-tab-handled-by-caller' };
        }
        const target = normalizeEdgeNavigateTarget(input.url ?? '');
        await navigateEdgeView(tabId, target);
        await waitEdgeViewLoadSettled(tabId, input.timeoutMs ?? EDGE_ACTION_TIMEOUT_MS);
        const snapshot = getEdgeViewSnapshot(tabId);
        return {
          ok: true,
          result: {
            url: snapshot?.url ?? target,
            title: snapshot?.title ?? '',
            loading: snapshot?.loading ?? false,
          },
        };
      }
      case 'reload': {
        const wc = getEdgeViewWebContents(tabId);
        wc?.reload();
        await waitEdgeViewLoadSettled(tabId, input.timeoutMs ?? EDGE_ACTION_TIMEOUT_MS);
        return { ok: true, result: getEdgeViewSnapshot(tabId) };
      }
      case 'stop': {
        getEdgeViewWebContents(tabId)?.stop();
        return { ok: true, result: { stopped: true } };
      }
      case 'goBack': {
        const wc = getEdgeViewWebContents(tabId);
        if (!wc || !wc.navigationHistory.canGoBack()) {
          return { ok: false, error: 'no-history-entry-to-go-back' };
        }
        wc.navigationHistory.goBack();
        await waitEdgeViewLoadSettled(tabId, input.timeoutMs ?? EDGE_ACTION_TIMEOUT_MS);
        return { ok: true, result: getEdgeViewSnapshot(tabId) };
      }
      case 'goForward': {
        const wc = getEdgeViewWebContents(tabId);
        if (!wc || !wc.navigationHistory.canGoForward()) {
          return { ok: false, error: 'no-history-entry-to-go-forward' };
        }
        wc.navigationHistory.goForward();
        await waitEdgeViewLoadSettled(tabId, input.timeoutMs ?? EDGE_ACTION_TIMEOUT_MS);
        return { ok: true, result: getEdgeViewSnapshot(tabId) };
      }
      default:
        return { ok: false, error: `unsupported-edge-navigation: ${input.action}` };
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
