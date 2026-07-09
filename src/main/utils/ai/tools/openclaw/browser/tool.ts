import * as z from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { BrowserWindow, session, dialog, CookiesSetDetails } from 'electron';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import {
  extractReadableContent,
  markdownToText,
  truncateText,
  type ExtractMode,
} from '../utils/webFetchUtils';
import { ensureOpenClawWritableDir } from '../utils/userData';
import { toFileRefText } from '../utils/fileRef';
import {
  ensureUrlAllowed,
  waitForLoad,
} from '../../../../ai/tools/basics/browserAutomation/shared';
import type { IncomingHttpHeaders } from 'node:http';

/**
 * 捕获的网络请求项
 */
type CapturedNetworkItem = {
  id: number;
  url: string;
  method: string;
  resourceType: string;
  startedAt: string;
  statusCode?: number;
  statusLine?: string;
  contentType?: string | null;
  contentLength?: number | null;
  fromCache?: boolean;
  endedAt?: string;
  error?: string;
};

/**
 * 对话框自动处理配置
 */
type DialogAutoHandler = {
  accept: boolean;
  promptText?: string;
};

/**
 * 浏览器会话状态
 */
type OpenClawBrowserSession = {
  /**
   * 会话 id
   */
  id: string;
  /**
   * Electron session partition
   */
  partition: string;
  /**
   * 浏览器窗口
   */
  win: BrowserWindow;
  /**
   * 是否允许访问内网
   */
  allowPrivateNetwork: boolean;
  /**
   * 控制台消息缓存
   */
  consoleMessages: Array<{
    ts: number;
    level: number;
    message: string;
    sourceId?: string;
    line?: number;
  }>;
  /**
   * 网络请求捕获状态
   */
  networkCapturing: boolean;
  /**
   * 捕获的网络请求
   */
  networkRequests: Map<number, CapturedNetworkItem>;
  /**
   * 网络监听器是否已安装
   */
  networkListenerInstalled: boolean;
  /**
   * 对话框自动处理器
   */
  dialogHandler?: DialogAutoHandler;
  /**
   * 捕获的网络请求（用于 responseBody）
   */
  capturedRequests?: Array<{
    requestId: string;
    body?: string;
    headers?: Record<string, string>;
  }>;
};

/**
 * 浏览器会话存储
 */
const browserSessions = new Map<string, OpenClawBrowserSession>();

/**
 * 获取会话并校验窗口状态
 */
function getBrowserSessionOrThrow(browserId: string): OpenClawBrowserSession {
  const s = browserSessions.get(browserId);
  if (!s) {
    throw new Error(`未找到 browserId=${browserId}`);
  }
  if (s.win.isDestroyed()) {
    browserSessions.delete(browserId);
    throw new Error(`browserId=${browserId} 对应窗口已销毁`);
  }
  return s;
}

/**
 * 统一的输出目录（userData/openclaw-tools）
 */
const OPENCLAW_BROWSER_SUBDIR = 'openclaw-tools/browser';

/**
 * Browser 工具入参
 */
export const browserToolSchema = z.object({
  action: z
    .enum([
      'status',
      'start',
      'stop',
      'profiles',
      'tabs',
      'open',
      'focus',
      'close',
      'snapshot',
      'screenshot',
      'navigate',
      'console',
      'pdf',
      'upload',
      'dialog',
      'act',
      'batch',
      'highlight',
      'networkCapture',
      'networkStop',
      'networkRequests',
      'cookiesGet',
      'cookiesSet',
      'cookiesDelete',
      'scroll',
      'query',
      'storage',
      'setOffline',
      'setGeolocation',
      'setDevice',
      'setTimezone',
      'setLocale',
      'setMedia',
      'setHeaders',
      'setCredentials',
      'download',
      'waitDownload',
      'responseBody',
    ])
    .describe('操作类型（尽量对齐 OpenClaw 原版）'),
  target: z
    .enum(['sandbox', 'host', 'node'])
    .describe('对齐字段（本地实现仅支持 host）')
    .optional(),
  node: z.string().describe('对齐字段（本地实现不支持）').optional(),
  profile: z
    .string()
    .describe('对齐字段（支持 openclaw；chrome 不支持）')
    .optional(),
  targetUrl: z.string().describe('对齐字段：要访问的 URL').optional(),
  targetId: z.string().describe('对齐字段：tab/session id').optional(),
  limit: z.number().describe('返回条数限制').optional(),
  maxChars: z.number().default(12000).describe('最大返回字符数'),
  mode: z.string().describe('对齐字段（当前忽略）').optional(),
  snapshotFormat: z.enum(['aria', 'ai']).describe('快照格式').optional(),
  refs: z.enum(['role', 'aria']).describe('ref 类型（aria/role）').optional(),
  interactive: z.boolean().describe('对齐字段（当前忽略）').optional(),
  compact: z.boolean().describe('对齐字段（当前忽略）').optional(),
  depth: z.number().describe('对齐字段（当前忽略）').optional(),
  selector: z.string().describe('选择器（用于 act/snapshot）').optional(),
  frame: z.string().describe('对齐字段（当前忽略）').optional(),
  labels: z.boolean().describe('对齐字段（当前忽略）').optional(),
  fullPage: z
    .boolean()
    .describe('截图是否全页（本地实现不支持）')
    .optional(),
  ref: z.string().describe('元素 ref（用于 act）').optional(),
  element: z.string().describe('元素选择器（用于 act）').optional(),
  type: z.enum(['png', 'jpeg']).default('png').describe('截图类型'),
  paths: z.array(z.string()).describe('上传文件路径（本地实现不支持）').optional(),
  inputRef: z
    .string()
    .describe('上传 input ref（本地实现不支持）')
    .optional(),
  timeoutMs: z.number().default(30000).describe('超时（毫秒）'),
  accept: z
    .boolean()
    .describe('对话框是否接受（本地实现不支持）')
    .optional(),
  promptText: z.string().describe('对齐字段（当前忽略）').optional(),
  request: z
    .object({
      kind: z
        .enum([
          'click',
          'type',
          'press',
          'hover',
          'drag',
          'select',
          'fill',
          'resize',
          'wait',
          'evaluate',
          'close',
          'scroll',
          'scrollIntoView',
        ])
        .describe('act kind'),
      targetId: z.string().optional(),
      ref: z.string().optional(),
      doubleClick: z.boolean().optional(),
      button: z.string().optional(),
      modifiers: z.array(z.string()).optional(),
      text: z.string().optional(),
      submit: z.boolean().optional(),
      slowly: z.boolean().optional(),
      key: z.string().optional(),
      startRef: z.string().optional(),
      startSelector: z.string().optional(),
      endRef: z.string().optional(),
      endSelector: z.string().optional(),
      values: z.array(z.string()).optional(),
      fields: z
        .array(
          z.object({
            ref: z.string().optional(),
            selector: z.string().optional(),
            name: z.string().optional(),
            value: z.string().optional(),
            text: z.string().optional(),
          }),
        )
        .optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      timeMs: z.number().optional(),
      textGone: z.string().optional(),
      fn: z.string().optional(),
      selector: z.string().optional(),
      selectorGone: z.boolean().optional(),
      urlChanged: z.boolean().optional(),
      direction: z
        .enum(['top', 'bottom', 'up', 'down', 'left', 'right'])
        .optional(),
      scrollAmount: z.number().optional(),
      align: z.enum(['top', 'center', 'bottom', 'start', 'end']).optional(),
      networkIdle: z.boolean().optional(),
      textPresent: z.string().optional(),
      delayMs: z.number().describe('点击后延迟（毫秒）').optional(),
    })
    .describe('act 请求')
    .optional(),
  browserId: z
    .string()
    .describe('兼容字段：open 返回的 browserId（=targetId）')
    .optional(),
  url: z
    .string()
    .describe('兼容字段：要访问的 URL（=targetUrl）')
    .optional(),
  visible: z.boolean().default(true).describe('是否显示窗口'),
  width: z.number().default(1200).describe('窗口宽度'),
  height: z.number().default(800).describe('窗口高度'),
  waitUntil: z
    .enum(['dom-ready', 'load', 'networkIdle'])
    .default('dom-ready')
    .describe('导航等待时机'),
  extraWaitMs: z.number().default(800).describe('额外等待（毫秒）'),
  allowPrivateNetwork: z
    .boolean()
    .default(false)
    .describe('是否允许访问本机/内网地址（默认不允许）'),
  extractMode: z
    .enum(['markdown', 'text'])
    .default('markdown')
    .describe('snapshot 提取模式'),
  cookie: z
    .object({
      url: z.string().describe('关联的 URL').optional(),
      name: z.string().describe('Cookie 名称'),
      value: z.string().describe('Cookie 值'),
      domain: z.string().describe('域名').optional(),
      path: z.string().describe('路径').optional(),
      secure: z.boolean().describe('是否安全 Cookie').optional(),
      httpOnly: z.boolean().describe('是否仅 HTTP').optional(),
      expirationDate: z.number().describe('过期时间戳').optional(),
    })
    .describe('要设置的 Cookie')
    .optional(),
  cookieFilter: z
    .object({
      url: z.string().describe('筛选 URL').optional(),
      name: z.string().describe('筛选名称').optional(),
      domain: z.string().describe('筛选域名').optional(),
      path: z.string().describe('筛选路径').optional(),
    })
    .describe('Cookie 筛选条件')
    .optional(),
  dialogAutoAccept: z.boolean().describe('对话框自动接受').optional(),
  dialogPromptText: z
    .string()
    .describe('对话框 prompt 响应文本')
    .optional(),
  actions: z
    .array(
      z.object({
        kind: z
          .enum([
            'click',
            'type',
            'press',
            'hover',
            'drag',
            'select',
            'fill',
            'resize',
            'wait',
            'evaluate',
            'close',
            'scroll',
            'scrollIntoView',
          ])
          .describe('batch action kind'),
        ref: z.string().optional(),
        selector: z.string().optional(),
        element: z.string().optional(),
        doubleClick: z.boolean().optional(),
        button: z.string().optional(),
        modifiers: z.array(z.string()).optional(),
        text: z.string().optional(),
        submit: z.boolean().optional(),
        slowly: z.boolean().optional(),
        key: z.string().optional(),
        startRef: z.string().optional(),
        endRef: z.string().optional(),
        values: z.array(z.string()).optional(),
        fields: z
          .array(
            z.object({
              ref: z.string().optional(),
              selector: z.string().optional(),
              name: z.string().optional(),
              value: z.string().optional(),
              text: z.string().optional(),
            }),
          )
          .optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        timeMs: z.number().optional(),
        textGone: z.string().optional(),
        fn: z.string().optional(),
        selectorGone: z.boolean().optional(),
        urlChanged: z.boolean().optional(),
        direction: z
          .enum(['top', 'bottom', 'up', 'down', 'left', 'right'])
          .optional(),
        scrollAmount: z.number().optional(),
        align: z
          .enum(['top', 'center', 'bottom', 'start', 'end'])
          .optional(),
        networkIdle: z.boolean().optional(),
        textPresent: z.string().optional(),
        loadState: z
          .enum(['load', 'domcontentloaded', 'networkidle'])
          .optional(),
        url: z.string().optional(),
        delayMs: z.number().optional(),
        timeoutMs: z.number().optional(),
      }),
    )
    .describe('batch 操作的动作数组')
    .optional(),
  stopOnError: z
    .boolean()
    .describe('batch 操作遇到错误是否停止（默认 true）')
    .optional(),
  offline: z.boolean().describe('是否启用离线模式').optional(),
  geolocation: z
    .object({
      latitude: z.number().describe('纬度'),
      longitude: z.number().describe('经度'),
      accuracy: z.number().describe('精度（米）').optional(),
    })
    .describe('地理位置设置')
    .optional(),
  device: z
    .object({
      name: z.string().describe('设备名称（如 iPhone 15, Pixel 5）'),
      userAgent: z.string().describe('User Agent').optional(),
      viewport: z
        .object({
          width: z.number().describe('视口宽度'),
          height: z.number().describe('视口高度'),
          deviceScaleFactor: z.number().describe('设备像素比').optional(),
        })
        .describe('视口设置')
        .optional(),
    })
    .describe('设备模拟设置')
    .optional(),
  timezoneId: z
    .string()
    .describe('时区 ID（如 America/New_York）')
    .optional(),
  locale: z.string().describe('语言区域（如 zh-CN, en-US）').optional(),
  media: z
    .object({
      colorScheme: z
        .enum(['dark', 'light', 'no-preference', 'none'])
        .optional(),
    })
    .describe('媒体模拟设置')
    .optional(),
  headers: z
    .object({
      extraHeaders: z.object({}).describe('额外的 HTTP 头').optional(),
    })
    .describe('HTTP 头设置')
    .optional(),
  credentials: z
    .object({
      username: z.string().describe('用户名').optional(),
      password: z.string().describe('密码').optional(),
      clear: z.boolean().describe('是否清除凭据').optional(),
    })
    .describe('HTTP 认证凭据')
    .optional(),
  storageKind: z.enum(['local', 'session']).describe('存储类型').optional(),
  storageKey: z.string().describe('存储键名').optional(),
  storageValue: z.string().describe('存储值').optional(),
  downloadPath: z.string().describe('下载文件保存路径').optional(),
  downloadRef: z.string().describe('下载链接的元素 ref').optional(),
  requestId: z
    .string()
    .describe('网络请求 ID（用于 responseBody）')
    .optional(),
});

function resolveTargetId(args: z.infer<typeof browserToolSchema>): string {
  const raw = (args.targetId ?? args.browserId ?? '').trim();
  return raw;
}

function resolveTargetUrl(args: z.infer<typeof browserToolSchema>): string {
  const raw = (args.targetUrl ?? args.url ?? '').trim();
  return raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * 安装网络请求监听器
 */
function installNetworkListeners(s: OpenClawBrowserSession): void {
  if (s.networkListenerInstalled) return;

  const ses = session.fromPartition(s.partition);

  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details) => {
    if (!s.networkCapturing) return;

    const item: CapturedNetworkItem = {
      id: details.id,
      url: details.url,
      method: details.method,
      resourceType: details.resourceType,
      startedAt: new Date().toISOString(),
    };
    s.networkRequests.set(details.id, item);
  });

  ses.webRequest.onCompleted({ urls: ['*://*/*'] }, (details) => {
    if (!s.networkCapturing) return;

    const prev = s.networkRequests.get(details.id);
    const headers = details.responseHeaders as IncomingHttpHeaders | undefined;
    const contentTypeRaw = headers?.['content-type'];
    const contentType = Array.isArray(contentTypeRaw)
      ? (contentTypeRaw[0] ?? null)
      : (contentTypeRaw ?? null);
    const contentLengthRaw = headers?.['content-length'];
    const contentLength = Array.isArray(contentLengthRaw)
      ? Number(contentLengthRaw[0])
      : Number(contentLengthRaw);
    const normalizedLength = Number.isFinite(contentLength)
      ? contentLength
      : null;

    const item: CapturedNetworkItem = prev ?? {
      id: details.id,
      url: details.url,
      method: details.method,
      resourceType: details.resourceType,
      startedAt: new Date().toISOString(),
    };
    item.statusCode = details.statusCode;
    item.statusLine = details.statusLine;
    item.fromCache = details.fromCache;
    item.contentType = contentType;
    item.contentLength = normalizedLength;
    item.endedAt = new Date().toISOString();
    s.networkRequests.set(details.id, item);
  });

  ses.webRequest.onErrorOccurred({ urls: ['*://*/*'] }, (details) => {
    if (!s.networkCapturing) return;

    const prev = s.networkRequests.get(details.id);
    const item: CapturedNetworkItem = prev ?? {
      id: details.id,
      url: details.url,
      method: details.method,
      resourceType: details.resourceType,
      startedAt: new Date().toISOString(),
    };
    item.error = details.error;
    item.endedAt = new Date().toISOString();
    s.networkRequests.set(details.id, item);
  });

  s.networkListenerInstalled = true;
}

/**
 * 安装对话框自动处理器
 */
function installDialogHandler(s: OpenClawBrowserSession): void {
  s.win.webContents.on('will-prevent-unload', (event) => {
    if (s.dialogHandler && s.dialogHandler.accept === false) {
      event.preventDefault();
    }
  });
}

/**
 * 等待网络空闲
 */
async function waitForNetworkIdle(
  s: OpenClawBrowserSession,
  timeoutMs: number,
  idleTimeMs: number = 500,
): Promise<void> {
  const started = Date.now();
  let lastRequestTime = Date.now();

  while (Date.now() - started < timeoutMs) {
    const now = Date.now();
    let hasActiveRequests = false;

    const items = Array.from(s.networkRequests.values());
    for (const item of items) {
      if (!item.endedAt && now - new Date(item.startedAt).getTime() < 30000) {
        hasActiveRequests = true;
        lastRequestTime = now;
        break;
      }
    }

    if (!hasActiveRequests && now - lastRequestTime >= idleTimeMs) {
      return;
    }

    await new Promise((r) => setTimeout(r, 100));
  }

  throw new Error(`等待网络空闲超时（${timeoutMs}ms）`);
}

function listTabs(limit?: number) {
  const tabs = Array.from(browserSessions.values())
    .filter((s) => !s.win.isDestroyed())
    .map((s) => ({
      targetId: s.id,
      url: s.win.webContents.getURL(),
      title: s.win.getTitle(),
      visible: s.win.isVisible(),
    }));
  const limited =
    typeof limit === 'number' && Number.isFinite(limit)
      ? tabs.slice(0, limit)
      : tabs;
  return limited;
}

async function buildAriaSnapshot(params: {
  session: OpenClawBrowserSession;
  maxChars: number;
}) {
  const { session: s } = params;
  const raw = (await s.win.webContents.executeJavaScript(
    `(() => {
      const isVisible = (el) => {
        const style = window.getComputedStyle(el);
        if (!style) return true;
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const pickRole = (el) => {
        const roleAttr = el.getAttribute('role');
        if (roleAttr) return roleAttr;
        const tag = el.tagName.toLowerCase();
        if (tag === 'a') return 'link';
        if (tag === 'button') return 'button';
        if (tag === 'input') return el.getAttribute('type') === 'checkbox' ? 'checkbox' : 'textbox';
        if (tag === 'textarea') return 'textbox';
        if (tag === 'select') return 'combobox';
        return 'generic';
      };

      const pickName = (el) => {
        const aria = el.getAttribute('aria-label');
        if (aria) return aria.trim();
        const alt = el.getAttribute('alt');
        if (alt) return alt.trim();
        const title = el.getAttribute('title');
        if (title) return title.trim();
        const text = (el.textContent || '').trim().replace(/\\s+/g, ' ');
        return text.slice(0, 160);
      };

      const isInteractive = (el) => {
        const tag = el.tagName.toLowerCase();
        if (tag === 'button' || tag === 'a' || tag === 'input' || tag === 'textarea' || tag === 'select') return true;
        const role = el.getAttribute('role');
        if (!role) return false;
        return ['button','link','textbox','checkbox','combobox','menuitem','tab','option'].includes(role);
      };

      const elements = [];
      const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_ELEMENT);
      let node = walker.currentNode;
      let idx = 1;
      while (node) {
        const el = node;
        if (el && el.tagName && isInteractive(el) && isVisible(el)) {
          const ref = 'e' + idx++;
          el.setAttribute('data-openclaw-ref', ref);
          const role = pickRole(el);
          const name = pickName(el);
          const tag = el.tagName.toLowerCase();
          const type = el.getAttribute('type') || undefined;
          elements.push({
            ref,
            role,
            name,
            tag,
            type,
          });
        }
        node = walker.nextNode();
        if (idx > 400) break;
      }
      return { elements };
    })()`,
    true,
  )) as unknown;

  const elementsRaw = isRecord(raw) ? raw.elements : null;
  const elements = Array.isArray(elementsRaw)
    ? (elementsRaw.filter((e) => isRecord(e)) as Array<Record<string, unknown>>)
    : [];
  const lines: string[] = [];
  for (const el of elements) {
    const ref = typeof el.ref === 'string' ? el.ref : '';
    const role = typeof el.role === 'string' ? el.role : 'generic';
    const name = typeof el.name === 'string' ? el.name : '';
    if (!ref) continue;
    lines.push(`${ref} [${role}] ${name}`.trim());
  }
  const text = truncateText(lines.join('\n'), params.maxChars);
  return { elements, text: text.text, truncated: text.truncated };
}

async function actOnPage(params: {
  session: OpenClawBrowserSession;
  request: NonNullable<z.infer<typeof browserToolSchema>['request']>;
  selector?: string;
  element?: string;
  ref?: string;
  timeoutMs?: number;
}): Promise<Record<string, unknown>> {
  const s = params.session;
  const kind = params.request.kind;
  const ref = (params.request.ref ?? params.ref ?? '').trim();
  const selector = (params.selector ?? params.element ?? '').trim();

  const resolveElementExpr = () => {
    if (ref) {
      return `document.querySelector('[data-openclaw-ref="${ref.replace(/"/g, '\\"')}"]')`;
    }
    if (selector) {
      return `document.querySelector(${JSON.stringify(selector)})`;
    }
    return 'null';
  };

  if (kind === 'resize') {
    const w =
      typeof params.request.width === 'number'
        ? Math.floor(params.request.width)
        : null;
    const h =
      typeof params.request.height === 'number'
        ? Math.floor(params.request.height)
        : null;
    if (!w || !h) {
      return { ok: false, error: 'resize requires width/height' };
    }
    s.win.setSize(w, h);
    return { ok: true, kind, width: w, height: h };
  }

  if (kind === 'wait') {
    const timeMs =
      typeof params.request.timeMs === 'number' ? params.request.timeMs : null;
    const timeoutMs =
      typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs)
        ? Math.max(1, Math.floor(params.timeoutMs))
        : 15000;
    const requestSelector =
      typeof params.request.selector === 'string'
        ? params.request.selector.trim()
        : '';
    const selectorToWait = requestSelector || selector;
    const selectorGone = params.request.selectorGone === true;
    const urlChanged = params.request.urlChanged === true;
    const textGone =
      typeof params.request.textGone === 'string'
        ? params.request.textGone
        : '';
    const networkIdle = params.request.networkIdle === true;
    const textPresent =
      typeof params.request.textPresent === 'string'
        ? params.request.textPresent
        : '';

    if (timeMs && timeMs > 0) {
      await new Promise((r) => setTimeout(r, timeMs));
      return { ok: true, kind, waitedMs: timeMs };
    }

    if (networkIdle) {
      try {
        await waitForNetworkIdle(s, timeoutMs);
        return { ok: true, kind, networkIdle: true };
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return { ok: false, kind, error: message, networkIdle: true };
      }
    }

    if (textPresent.trim()) {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const found = (await s.win.webContents.executeJavaScript(
          `(() => {
            const hay = (document.body ? document.body.innerText : '').toLowerCase();
            return hay.includes(${JSON.stringify(textPresent.toLowerCase())});
          })()`,
          true,
        )) as unknown;
        if (found === true) {
          return { ok: true, kind, textPresent };
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      return { ok: false, kind, error: 'wait timeout', textPresent };
    }

    if (selectorToWait) {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const present = (await s.win.webContents.executeJavaScript(
          `(() => {
            const el = document.querySelector(${JSON.stringify(selectorToWait)});
            if (!el) return false;
            const style = window.getComputedStyle(el);
            if (!style) return true;
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })()`,
          true,
        )) as unknown;
        const isPresent = present === true;
        if (selectorGone ? !isPresent : isPresent) {
          return { ok: true, kind, selector: selectorToWait, selectorGone };
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      return {
        ok: false,
        kind,
        error: 'wait timeout',
        selector: selectorToWait,
        selectorGone,
      };
    }

    if (urlChanged) {
      const started = Date.now();
      const initial = s.win.webContents.getURL();
      while (Date.now() - started < timeoutMs) {
        const current = s.win.webContents.getURL();
        if (current && current !== initial) {
          return {
            ok: true,
            kind,
            urlChanged: true,
            from: initial,
            to: current,
          };
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      return { ok: false, kind, error: 'wait timeout', urlChanged: true };
    }

    if (textGone.trim()) {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const missing = (await s.win.webContents.executeJavaScript(
          `(() => {
            const hay = (document.body ? document.body.innerText : '').toLowerCase();
            return !hay.includes(${JSON.stringify(textGone.toLowerCase())});
          })()`,
          true,
        )) as unknown;
        if (missing === true) {
          return { ok: true, kind, textGone };
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      return { ok: false, kind, error: 'wait timeout', textGone };
    }
    return { ok: true, kind };
  }

  if (kind === 'evaluate') {
    const fn =
      typeof params.request.fn === 'string' ? params.request.fn.trim() : '';
    if (!fn) {
      return { ok: false, kind, error: 'evaluate requires fn' };
    }
    const result = (await s.win.webContents.executeJavaScript(
      `(() => {
        const fn = ${fn};
        if (typeof fn === 'function') return fn();
        return fn;
      })()`,
      true,
    )) as unknown;
    return { ok: true, kind, result };
  }

  if (kind === 'close') {
    try {
      s.win.close();
    } catch {
      void 0;
    }
    return { ok: true, kind };
  }

  const script = `(() => {
    const el = ${resolveElementExpr()};
    if (!el) return { ok: false, error: 'element not found' };

    const dispatchInput = () => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const focus = () => {
      if (typeof el.focus === 'function') el.focus();
    };

    const typeText = async (text, slowly) => {
      focus();
      if ('value' in el) {
        el.value = '';
        dispatchInput();
      }
      if (!text) return;
      if ('value' in el) {
        if (slowly) {
          for (const ch of text) {
            el.value = (el.value || '') + ch;
            dispatchInput();
            await new Promise(r => setTimeout(r, 30));
          }
        } else {
          el.value = text;
          dispatchInput();
        }
      } else if (el.isContentEditable) {
        el.textContent = text;
      }
    };

    const click = (doubleClick) => {
      focus();
      el.click();
      if (doubleClick) {
        el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      }
    };

    const hover = () => {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    };

    const press = (key) => {
      const target = document.activeElement || el;
      const down = new KeyboardEvent('keydown', { key, bubbles: true });
      const up = new KeyboardEvent('keyup', { key, bubbles: true });
      target.dispatchEvent(down);
      target.dispatchEvent(up);
    };

    const selectValues = (values) => {
      if (el.tagName && el.tagName.toLowerCase() === 'select' && Array.isArray(values) && values.length > 0) {
        el.value = values[0];
        dispatchInput();
        return true;
      }
      return false;
    };

    return { ok: true };
  })()`;

  if (kind === 'click') {
    const res = (await s.win.webContents.executeJavaScript(
      script,
      true,
    )) as unknown;
    const ok = isRecord(res) && res.ok === true;
    const error =
      isRecord(res) && typeof res.error === 'string' ? res.error : undefined;
    if (!ok) {
      const errMsg = error ?? 'click failed';
      const hint = errMsg.includes('not found')
        ? '，建议先执行 snapshot 获取页面元素列表'
        : '';
      return { ok: false, kind, error: `${errMsg}${hint}` };
    }
    const doubleClick = Boolean(params.request.doubleClick);
    if (doubleClick) {
      await s.win.webContents.executeJavaScript(
        `(() => {
          const el = ${resolveElementExpr()};
          if (!el) return;
          el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        })()`,
        true,
      );
    }
    return { ok: true, kind };
  }

  if (kind === 'hover') {
    const res = (await s.win.webContents.executeJavaScript(
      `(() => {
        const el = ${resolveElementExpr()};
        if (!el) return { ok: false, error: 'element not found' };
        el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
        return { ok: true };
      })()`,
      true,
    )) as unknown;
    const ok = isRecord(res) && res.ok === true;
    const error =
      isRecord(res) && typeof res.error === 'string' ? res.error : undefined;
    if (!ok) {
      const errMsg = error ?? 'hover failed';
      const hint = errMsg.includes('not found')
        ? '，建议先执行 snapshot 获取页面元素列表'
        : '';
      return { ok: false, kind, error: `${errMsg}${hint}` };
    }
    return { ok: true, kind };
  }

  if (kind === 'press') {
    const key =
      typeof params.request.key === 'string' ? params.request.key : 'Enter';
    const modifiers = Array.isArray(params.request.modifiers)
      ? params.request.modifiers
      : [];
    const ctrlKey = modifiers.includes('ctrl') || modifiers.includes('Control');
    const shiftKey = modifiers.includes('shift') || modifiers.includes('Shift');
    const altKey = modifiers.includes('alt') || modifiers.includes('Alt');
    const metaKey =
      modifiers.includes('meta') ||
      modifiers.includes('Meta') ||
      modifiers.includes('cmd');
    const delayMs =
      typeof params.request.delayMs === 'number'
        ? Math.min(Math.max(0, params.request.delayMs), 5000)
        : 0;

    await s.win.webContents.executeJavaScript(
      `(() => {
        const key = ${JSON.stringify(key)};
        const target = document.activeElement || document.body;
        const opts = {
          key,
          bubbles: true,
          ctrlKey: ${ctrlKey},
          shiftKey: ${shiftKey},
          altKey: ${altKey},
          metaKey: ${metaKey},
        };
        target.dispatchEvent(new KeyboardEvent('keydown', opts));
        target.dispatchEvent(new KeyboardEvent('keyup', opts));
      })()`,
      true,
    );
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    return {
      ok: true,
      kind,
      key,
      modifiers,
      delayMs: delayMs > 0 ? delayMs : undefined,
    };
  }

  if (kind === 'type') {
    const text =
      typeof params.request.text === 'string' ? params.request.text : '';
    const slowly = Boolean(params.request.slowly);
    const submit = Boolean(params.request.submit);
    const res = (await s.win.webContents.executeJavaScript(
      `(() => {
        const el = ${resolveElementExpr()};
        if (!el) return { ok: false, error: 'element not found' };
        if (typeof el.focus === 'function') el.focus();
        return { ok: true };
      })()`,
      true,
    )) as unknown;
    const ok = isRecord(res) && res.ok === true;
    const error =
      isRecord(res) && typeof res.error === 'string' ? res.error : undefined;
    if (!ok) {
      const errMsg = error ?? 'element not found';
      const hint = errMsg.includes('not found')
        ? '，建议先执行 snapshot 获取页面元素列表'
        : '';
      return { ok: false, kind, error: `${errMsg}${hint}` };
    }
    await s.win.webContents.executeJavaScript(
      `(${async function (
        sel: string,
        ref: string,
        t: string,
        slowlyFlag: boolean,
      ) {
        const el = ref
          ? document.querySelector(`[data-openclaw-ref="${ref}"]`)
          : sel
            ? document.querySelector(sel)
            : null;
        if (!el) return { ok: false, error: 'element not found' };
        const elNode = el as unknown as HTMLElement;
        if (typeof elNode.focus === 'function') elNode.focus();
        const dispatchInput = () => {
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const valueCarrier = el as unknown as { value?: string };
        if (typeof valueCarrier.value === 'string' || 'value' in valueCarrier) {
          valueCarrier.value = '';
          dispatchInput();
          if (slowlyFlag) {
            for (const ch of t) {
              valueCarrier.value = (valueCarrier.value || '') + ch;
              dispatchInput();
              await new Promise((r) => setTimeout(r, 30));
            }
          } else {
            valueCarrier.value = t;
            dispatchInput();
          }
        } else if ((elNode as HTMLElement).isContentEditable) {
          elNode.textContent = t;
        }
        return { ok: true };
      }.toString()})(${JSON.stringify(selector)}, ${JSON.stringify(ref)}, ${JSON.stringify(text)}, ${JSON.stringify(
        slowly,
      )})`,
      true,
    );
    if (submit) {
      await s.win.webContents.executeJavaScript(
        `(() => {
          const el = ${resolveElementExpr()};
          if (!el) return;
          const form = el.form || el.closest && el.closest('form');
          if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
          else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        })()`,
        true,
      );
    }
    return { ok: true, kind, submit };
  }

  if (kind === 'select') {
    const values = Array.isArray(params.request.values)
      ? params.request.values
      : [];
    const res = (await s.win.webContents.executeJavaScript(
      `(() => {
        const el = ${resolveElementExpr()};
        if (!el) return { ok: false, error: 'element not found' };
        if (el.tagName && el.tagName.toLowerCase() === 'select') {
          const v = ${JSON.stringify(values)};
          if (Array.isArray(v) && v.length > 0) {
            el.value = v[0];
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true };
          }
        }
        return { ok: false, error: 'not a select or missing values' };
      })()`,
      true,
    )) as unknown;
    const ok = isRecord(res) && res.ok === true;
    const error =
      isRecord(res) && typeof res.error === 'string' ? res.error : undefined;
    if (!ok) {
      const errMsg = error ?? 'select failed';
      const hint = errMsg.includes('not found')
        ? '，建议先执行 snapshot 获取页面元素列表'
        : '';
      return { ok: false, kind, error: `${errMsg}${hint}` };
    }
    return { ok: true, kind };
  }

  if (kind === 'fill') {
    const fields = Array.isArray(params.request.fields)
      ? params.request.fields
      : [];
    const res = (await s.win.webContents.executeJavaScript(
      `(() => {
        const fields = ${JSON.stringify(fields)};
        const setField = (field) => {
          const ref = typeof field.ref === 'string' ? field.ref : '';
          const sel = typeof field.selector === 'string' ? field.selector : '';
          const name = typeof field.name === 'string' ? field.name : '';
          const value = typeof field.value === 'string' ? field.value : (typeof field.text === 'string' ? field.text : '');
          let el = null;
          if (ref) el = document.querySelector('[data-openclaw-ref="' + ref + '"]');
          if (!el && sel) el = document.querySelector(sel);
          if (!el && name) el = document.querySelector('[name="' + name.replace(/"/g,'\\\\\\"') + '"]');
          if (!el) return { ok: false, error: 'field element not found' };
          if (typeof el.focus === 'function') el.focus();
          if ('value' in el) {
            el.value = value;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true };
          }
          return { ok: false, error: 'field not fillable' };
        };
        const results = [];
        for (const f of fields) {
          try {
            results.push(setField(f));
          } catch (e) {
            results.push({ ok: false, error: String(e) });
          }
        }
        return { ok: true, results };
      })()`,
      true,
    )) as unknown;
    const ok = isRecord(res) && res.ok === true;
    const error =
      isRecord(res) && typeof res.error === 'string' ? res.error : undefined;
    const results = isRecord(res) ? res.results : undefined;
    if (!ok) {
      const errMsg = error ?? 'fill failed';
      const hint = errMsg.includes('not found')
        ? '，建议先执行 snapshot 获取页面元素列表'
        : '';
      return { ok: false, kind, error: `${errMsg}${hint}` };
    }
    return { ok: true, kind, results };
  }

  if (kind === 'scroll') {
    const direction = params.request.direction ?? 'down';
    const scrollAmount = params.request.scrollAmount ?? 300;
    const align = params.request.align;

    if (ref || selector) {
      const res = (await s.win.webContents.executeJavaScript(
        `(() => {
          const el = ${resolveElementExpr()};
          if (!el) return { ok: false, error: 'element not found' };
          el.scrollIntoView({ behavior: 'smooth', block: ${JSON.stringify(align ?? 'center')} });
          return { ok: true };
        })()`,
        true,
      )) as unknown;
      const ok = isRecord(res) && res.ok === true;
      const error =
        isRecord(res) && typeof res.error === 'string' ? res.error : undefined;
      if (!ok) {
        const errMsg = error ?? 'scroll failed';
        return { ok: false, kind, error: errMsg };
      }
      return { ok: true, kind, direction: 'intoView', ref: ref || selector };
    }

    await s.win.webContents.executeJavaScript(
      `(() => {
        const amount = ${scrollAmount};
        const dir = ${JSON.stringify(direction)};
        let x = 0, y = 0;
        switch (dir) {
          case 'top': y = -window.scrollY; break;
          case 'bottom': y = document.body.scrollHeight - window.scrollY - window.innerHeight; break;
          case 'up': y = -amount; break;
          case 'down': y = amount; break;
          case 'left': x = -amount; break;
          case 'right': x = amount; break;
        }
        window.scrollBy({ top: y, left: x, behavior: 'smooth' });
      })()`,
      true,
    );
    return { ok: true, kind, direction, scrollAmount };
  }

  if (kind === 'scrollIntoView') {
    const align = params.request.align ?? 'center';
    const res = (await s.win.webContents.executeJavaScript(
      `(() => {
        const el = ${resolveElementExpr()};
        if (!el) return { ok: false, error: 'element not found' };
        el.scrollIntoView({ behavior: 'smooth', block: ${JSON.stringify(align)}, inline: 'center' });
        return { ok: true };
      })()`,
      true,
    )) as unknown;
    const ok = isRecord(res) && res.ok === true;
    const error =
      isRecord(res) && typeof res.error === 'string' ? res.error : undefined;
    if (!ok) {
      const errMsg = error ?? 'scrollIntoView failed';
      const hint = errMsg.includes('not found')
        ? '，建议先执行 snapshot 获取页面元素列表'
        : '';
      return { ok: false, kind, error: `${errMsg}${hint}` };
    }
    return { ok: true, kind, align };
  }

  if (kind === 'drag') {
    const startRef = params.request.startRef;
    const startSelector = params.request.startSelector;
    const endRef = params.request.endRef;
    const endSelector = params.request.endSelector;

    if (!startRef && !startSelector) {
      return {
        ok: false,
        kind,
        error: 'drag requires startRef or startSelector',
      };
    }
    if (!endRef && !endSelector) {
      return { ok: false, kind, error: 'drag requires endRef or endSelector' };
    }

    const resolveStartExpr = () => {
      if (startRef) {
        return `document.querySelector('[data-openclaw-ref="${startRef.replace(/"/g, '\\"')}"]')`;
      }
      if (startSelector) {
        return `document.querySelector(${JSON.stringify(startSelector)})`;
      }
      return 'null';
    };

    const resolveEndExpr = () => {
      if (endRef) {
        return `document.querySelector('[data-openclaw-ref="${endRef.replace(/"/g, '\\"')}"]')`;
      }
      if (endSelector) {
        return `document.querySelector(${JSON.stringify(endSelector)})`;
      }
      return 'null';
    };

    const res = (await s.win.webContents.executeJavaScript(
      `(() => {
        const startEl = ${resolveStartExpr()};
        const endEl = ${resolveEndExpr()};
        if (!startEl) return { ok: false, error: 'start element not found' };
        if (!endEl) return { ok: false, error: 'end element not found' };

        const startRect = startEl.getBoundingClientRect();
        const endRect = endEl.getBoundingClientRect();

        const startX = startRect.left + startRect.width / 2;
        const startY = startRect.top + startRect.height / 2;
        const endX = endRect.left + endRect.width / 2;
        const endY = endRect.top + endRect.height / 2;

        const dispatchMouseEvent = (type, x, y) => {
          const event = new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: x,
            clientY: y,
            button: 0,
          });
          document.elementFromPoint(x, y)?.dispatchEvent(event) || document.dispatchEvent(event);
        };

        dispatchMouseEvent('mousedown', startX, startY);
        dispatchMouseEvent('mousemove', endX, endY);
        dispatchMouseEvent('mouseup', endX, endY);

        return { ok: true, start: { x: startX, y: startY }, end: { x: endX, y: endY } };
      })()`,
      true,
    )) as unknown;

    const ok = isRecord(res) && res.ok === true;
    const error =
      isRecord(res) && typeof res.error === 'string' ? res.error : undefined;

    if (!ok) {
      const errMsg = error ?? 'drag failed';
      const hint = errMsg.includes('not found')
        ? '，建议先执行 snapshot 获取页面元素列表'
        : '';
      return { ok: false, kind, error: `${errMsg}${hint}` };
    }

    return { ok: true, kind, startRef, startSelector, endRef, endSelector };
  }

  return {
    ok: false,
    kind,
    unsupported: true,
    error: `act kind not supported: ${kind}`,
  };
}

/**
 * Browser 工具参数类型
 */
export type BrowserToolParams = z.infer<typeof browserToolSchema>;

/**
 * OpenClaw Browser 工具
 * 基于 Electron BrowserWindow 的本地浏览器自动化工具
 */
export const openclawBrowserTool: AnyAgentTool<BrowserToolParams> = {
  name: 'openclawBrowser',
  description: `OpenClaw Browser：基于 Electron BrowserWindow 的本地浏览器自动化工具。

## 操作流程（重要）
模型必须按照以下流程操作才能成功自动化网页：
1. 先执行 action="snapshot" 获取当前页面的可交互元素列表
2. 从返回的 elements 数组中找到目标元素（每项包含 ref 如 e1、e2...）
3. 使用 action="act" 配合 ref 执行操作

## 支持的 action
- status: 查看当前打开的浏览器标签页列表
- open: 打开新浏览器窗口并访问 URL
- navigate: 导航到指定 URL
- snapshot: 获取页面快照和可交互元素列表（返回 elements 数组，每项包含 ref/role/name）
- screenshot: 截取当前页面或指定元素
- act: 执行页面交互操作
- console: 获取浏览器控制台日志
- pdf: 将页面导出为 PDF
- close: 关闭浏览器窗口
- focus: 聚焦窗口
- networkCapture: 开始捕获网络请求
- networkStop: 停止捕获网络请求
- networkRequests: 获取已捕获的网络请求列表
- cookiesGet: 获取 Cookies
- cookiesSet: 设置 Cookie
- cookiesDelete: 删除 Cookies
- scroll: 滚动页面
- query: 查询元素状态

## act 支持的操作类型（配合 request.kind 使用）
- click: 点击元素（需要 ref 或 selector）
- type: 在输入框输入文本（需要 ref 或 selector，text 为输入内容，slowly 是否逐字输入）
- press: 模拟键盘按键（key 如 Enter、Escape、ArrowDown 等，modifiers 支持 ctrl/shift/alt/meta）
- hover: 鼠标悬停到元素
- select: 下拉框选择（values 数组指定选项值）
- fill: 批量填写表单（fields 数组，每项包含 name/value）
- wait: 等待条件满足（selector 等待元素出现，selectorGone 等待元素消失，urlChanged 等待 URL 变化，timeMs 等待毫秒数，networkIdle 等待网络空闲，textPresent 等待文本出现）
- evaluate: 执行 JavaScript 代码（fn 为函数体字符串）
- resize: 调整窗口大小（width/height）
- scroll: 滚动页面（direction 支持 top/bottom/up/down/left/right，或指定 ref 滚动到元素）

## 返回字段说明
- snapshot 返回 elements: Array<{ref, role, name, tag, type}> 元素列表
- act 操作需要传入 ref（如 "e1"）或 selector（CSS 选择器）

## 使用示例
// 1. 打开网页
browser({ action: "open", url: "https://www.baidu.com" })

// 2. 获取页面元素（必须步骤！）
browser({ action: "snapshot", targetId: "xxx" })
// 返回: { elements: [{ref: "e1", role: "button", name: "百度一下"}, {ref: "e2", role: "textbox", name: "搜索输入框"}] }

// 3. 点击搜索按钮
browser({ action: "act", targetId: "xxx", request: { kind: "click", ref: "e1" } })

// 4. 输入搜索内容
browser({ action: "act", targetId: "xxx", request: { kind: "type", ref: "e2", text: "你好世界" } })

// 5. 等待页面跳转
browser({ action: "act", targetId: "xxx", request: { kind: "wait", urlChanged: true } })

// 6. 等待网络空闲
browser({ action: "act", targetId: "xxx", request: { kind: "wait", networkIdle: true } })

// 7. 组合键操作
browser({ action: "act", targetId: "xxx", request: { kind: "press", key: "c", modifiers: ["ctrl"] } })

// 8. 网络请求捕获
browser({ action: "networkCapture", targetId: "xxx" })
browser({ action: "networkRequests", targetId: "xxx" })

// 9. Cookie 操作
browser({ action: "cookiesGet", targetId: "xxx", cookieFilter: { domain: "example.com" } })
browser({ action: "cookiesSet", targetId: "xxx", cookie: { name: "token", value: "abc123" } })`,
  parameters: browserToolSchema,
  execute: async (params: BrowserToolParams) => {
    const args = params;
    const action = args.action;
    const waitUntil = args.waitUntil ?? 'dom-ready';
    const timeoutMs =
      typeof args.timeoutMs === 'number' && Number.isFinite(args.timeoutMs)
        ? Math.max(1, Math.floor(args.timeoutMs))
        : 30000;
    const extraWaitMs =
      typeof args.extraWaitMs === 'number' && Number.isFinite(args.extraWaitMs)
        ? Math.max(0, Math.floor(args.extraWaitMs))
        : 800;
    if (action !== 'status' && action !== 'profiles') {
      const requestedTarget = args.target ?? 'host';
      if (requestedTarget !== 'host' || (args.node ?? '').trim()) {
        return {
          ok: false,
          action,
          unsupported: true,
          error:
            '当前 yuan-platform 的本地实现仅支持 target=host；如需 target=node/sandbox 请接入 OpenClaw gateway/browser proxy。',
        };
      }
      if ((args.profile ?? '').trim().toLowerCase() === 'chrome') {
        return {
          ok: false,
          action,
          unsupported: true,
          error:
            '当前 yuan-platform 的本地实现不支持 profile=chrome（接管用户 Chrome 扩展/标签页）。',
        };
      }
    }

    if (action === 'status') {
      return {
        ok: true,
        action,
        tabs: listTabs(args.limit),
        count: browserSessions.size,
      };
    }

    if (action === 'start') {
      return { ok: true, action };
    }

    if (action === 'stop') {
      const ids = Array.from(browserSessions.keys());
      for (const id of ids) {
        try {
          const s = getBrowserSessionOrThrow(id);
          s.win.close();
        } catch {
          void 0;
        }
        browserSessions.delete(id);
      }
      return { ok: true, action, closed: ids.length };
    }

    if (action === 'profiles') {
      return {
        ok: true,
        action,
        profiles: [
          { id: 'openclaw', supported: true },
          {
            id: 'chrome',
            supported: false,
            reason:
              '当前 yuan-platform 的本地实现不支持接管用户 Chrome 扩展/标签页；请使用 openclaw profile（隔离会话）。',
          },
        ],
      };
    }

    if (action === 'tabs') {
      return { ok: true, action, tabs: listTabs(args.limit) };
    }

    if (action === 'open') {
      const id = randomUUID();
      const partition = `openclaw-browser-${id}`;
      const ses = session.fromPartition(partition);

      const win = new BrowserWindow({
        width: args.width,
        height: args.height,
        show: args.visible,
        webPreferences: {
          session: ses,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });

      const s: OpenClawBrowserSession = {
        id,
        partition,
        win,
        allowPrivateNetwork: args.allowPrivateNetwork,
        consoleMessages: [],
        networkCapturing: false,
        networkRequests: new Map(),
        networkListenerInstalled: false,
        dialogHandler:
          args.dialogAutoAccept !== undefined
            ? {
                accept: args.dialogAutoAccept,
                promptText: args.dialogPromptText,
              }
            : undefined,
      };
      browserSessions.set(id, s);

      s.win.webContents.on(
        'console-message',
        (_ev, level, message, line, sourceId) => {
          s.consoleMessages.push({
            ts: Date.now(),
            level,
            message: String(message ?? ''),
            sourceId: sourceId ? String(sourceId) : undefined,
            line: typeof line === 'number' ? line : undefined,
          });
          if (s.consoleMessages.length > 500) {
            s.consoleMessages.splice(0, s.consoleMessages.length - 500);
          }
        },
      );

      installDialogHandler(s);

      const url = resolveTargetUrl(args);
      if (url) {
        const parsed = await ensureUrlAllowed(url, s.allowPrivateNetwork);
        void s.win.webContents.loadURL(parsed.toString());

        if (waitUntil === 'networkIdle') {
          await waitForLoad(s.win, 'load', timeoutMs);
          installNetworkListeners(s);
          s.networkCapturing = true;
          try {
            await waitForNetworkIdle(s, timeoutMs);
          } finally {
            s.networkCapturing = false;
          }
        } else {
          await waitForLoad(
            s.win,
            waitUntil as 'dom-ready' | 'load',
            timeoutMs,
          );
        }

        if (extraWaitMs > 0) {
          await new Promise((r) => setTimeout(r, extraWaitMs));
        }
      }

      return {
        ok: true,
        action,
        targetId: id,
        browserId: id,
        url: s.win.webContents.getURL(),
        title: s.win.getTitle(),
      };
    }

    if (action === 'navigate') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const url = resolveTargetUrl(args);
      if (!url) {
        throw new Error('url required');
      }

      const s = getBrowserSessionOrThrow(targetId);
      const parsed = await ensureUrlAllowed(url, s.allowPrivateNetwork);
      void s.win.webContents.loadURL(parsed.toString());

      if (waitUntil === 'networkIdle') {
        await waitForLoad(s.win, 'load', timeoutMs);
        installNetworkListeners(s);
        s.networkCapturing = true;
        try {
          await waitForNetworkIdle(s, timeoutMs);
        } finally {
          s.networkCapturing = false;
        }
      } else {
        await waitForLoad(s.win, waitUntil as 'dom-ready' | 'load', timeoutMs);
      }

      if (extraWaitMs > 0) {
        await new Promise((r) => setTimeout(r, extraWaitMs));
      }

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        finalUrl: s.win.webContents.getURL(),
        title: s.win.getTitle(),
      };
    }

    if (action === 'focus') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      try {
        s.win.show();
        s.win.focus();
      } catch {
        void 0;
      }
      return {
        ok: true,
        action,
        targetId,
        url: s.win.webContents.getURL(),
        title: s.win.getTitle(),
      };
    }

    if (action === 'snapshot') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const url = s.win.webContents.getURL();
      if (!url) {
        throw new Error('当前窗口没有可用 URL');
      }

      const snapshotFormat = args.snapshotFormat ?? 'ai';
      if (snapshotFormat === 'aria') {
        const aria = await buildAriaSnapshot({
          session: s,
          maxChars: args.maxChars,
        });
        return {
          ok: true,
          action,
          targetId,
          browserId: targetId,
          url,
          title: s.win.getTitle(),
          snapshotFormat: 'aria',
          truncated: aria.truncated,
          text: aria.text,
          elements: aria.elements,
        };
      }

      const html = (await s.win.webContents.executeJavaScript(
        'document.documentElement ? document.documentElement.outerHTML : ""',
        true,
      )) as unknown;
      const htmlText = typeof html === 'string' ? html : '';
      const extractMode: ExtractMode =
        (args.extractMode as ExtractMode) ?? 'markdown';
      const extracted =
        htmlText.trim().length > 0
          ? await extractReadableContent({
              html: htmlText,
              url,
              extractMode,
            })
          : null;

      const rawText = extracted?.text ?? '';
      const normalizedText =
        extractMode === 'text' ? markdownToText(rawText) : rawText;
      const truncated = truncateText(normalizedText, args.maxChars);

      if (args.labels === true) {
        const refs = await s.win.webContents.executeJavaScript(
          `(() => {
            const elements = [];
            const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_ELEMENT);
            let node = walker.currentNode;
            let idx = 1;
            const isInteractive = (el) => {
              const tag = el.tagName && el.tagName.toLowerCase();
              if (tag === 'button' || tag === 'a' || tag === 'input' || tag === 'textarea' || tag === 'select') return true;
              const role = el.getAttribute('role');
              if (!role) return false;
              return ['button','link','textbox','checkbox','combobox','menuitem','tab','option'].includes(role);
            };
            const isVisible = (el) => {
              const style = window.getComputedStyle(el);
              if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            };
            while (node) {
              const el = node;
              if (el && el.tagName && isInteractive(el) && isVisible(el)) {
                const ref = 'e' + idx++;
                el.setAttribute('data-openclaw-ref', ref);
                elements.push(ref);
              }
              node = walker.nextNode();
              if (idx > 400) break;
            }
            return elements;
          })()`,
          true,
        );

        const refsArray = Array.isArray(refs) ? refs : [];

        await s.win.webContents.executeJavaScript(
          `(() => {
            const refs = ${JSON.stringify(refsArray)};
            document.querySelectorAll('[data-openclaw-label-overlay]').forEach((n) => n.remove());
            const root = document.createElement('div');
            root.setAttribute('data-openclaw-label-overlay', 'labels');
            root.style.position = 'fixed';
            root.style.inset = '0';
            root.style.pointerEvents = 'none';
            root.style.zIndex = '2147483647';
            let labels = 0;
            refs.forEach((ref, index) => {
              const el = document.querySelector('[data-openclaw-ref="' + ref + '"]');
              if (!el) return;
              const rect = el.getBoundingClientRect();
              if (rect.width <= 0 && rect.height <= 0) return;
              labels++;
              const badge = document.createElement('div');
              badge.setAttribute('data-openclaw-label-overlay', 'label');
              badge.textContent = ref;
              badge.style.position = 'fixed';
              badge.style.left = Math.max(0, rect.left) + 'px';
              badge.style.top = Math.max(0, rect.top) + 'px';
              badge.style.transform = 'translateY(-100%)';
              badge.style.padding = '2px 6px';
              badge.style.borderRadius = '999px';
              badge.style.background = '#FF4500';
              badge.style.color = '#fff';
              badge.style.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
              badge.style.boxShadow = '0 2px 6px rgba(0,0,0,0.35)';
              badge.style.whiteSpace = 'nowrap';
              root.appendChild(badge);
            });
            document.documentElement.appendChild(root);
            return { labels, skipped: refs.length - labels };
          })()`,
          true,
        );

        try {
          const image = await s.win.webContents.capturePage();
          const imageBuffer = image.toPNG();
          const imageBase64 = imageBuffer.toString('base64');
          return {
            ok: true,
            action,
            targetId,
            browserId: targetId,
            url,
            title: extracted?.title ?? s.win.getTitle() ?? null,
            snapshotFormat: 'ai',
            extractMode,
            truncated: truncated.truncated,
            text: truncated.text,
            labels: true,
            labelsCount: refsArray.length,
            imageData: `data:image/png;base64,${imageBase64}`,
            imageType: 'png',
          };
        } finally {
          await s.win.webContents.executeJavaScript(
            `document.querySelectorAll('[data-openclaw-label-overlay]').forEach((n) => n.remove())`,
            true,
          );
        }
      }

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        url,
        title: extracted?.title ?? s.win.getTitle() ?? null,
        snapshotFormat: 'ai',
        extractMode,
        truncated: truncated.truncated,
        text: truncated.text,
      };
    }

    if (action === 'screenshot') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const ref = (args.ref ?? '').trim();
      const element = (args.element ?? args.selector ?? '').trim();
      let cropRect: {
        x: number;
        y: number;
        width: number;
        height: number;
      } | null = null;

      /**
       * fullPage 截图处理
       * 通过调整窗口高度到页面完整高度来实现
       */
      let originalSize: { width: number; height: number } | null = null;
      let fullPageError: string | null = null;

      if (args.fullPage && !ref && !element) {
        try {
          const pageSize = (await s.win.webContents.executeJavaScript(
            `(() => {
              const scrollHeight = Math.max(
                document.body.scrollHeight,
                document.documentElement.scrollHeight,
                document.body.offsetHeight,
                document.documentElement.offsetHeight
              );
              const scrollWidth = Math.max(
                document.body.scrollWidth,
                document.documentElement.scrollWidth,
                document.body.offsetWidth,
                document.documentElement.offsetWidth
              );
              return {
                scrollHeight,
                scrollWidth,
                clientWidth: document.documentElement.clientWidth,
                clientHeight: document.documentElement.clientHeight
              };
            })()`,
            true,
          )) as unknown;

          if (
            isRecord(pageSize) &&
            typeof pageSize.scrollHeight === 'number' &&
            typeof pageSize.scrollWidth === 'number'
          ) {
            const [currentWidth, currentHeight] = s.win.getSize();
            originalSize = { width: currentWidth, height: currentHeight };

            const targetHeight = Math.max(pageSize.scrollHeight, 100);
            const targetWidth = Math.max(pageSize.scrollWidth, currentWidth);

            s.win.setSize(targetWidth, targetHeight);

            await new Promise((resolve) => setTimeout(resolve, 200));
          } else {
            fullPageError = '无法获取页面尺寸';
          }
        } catch (err) {
          fullPageError = `fullPage 截图失败: ${err instanceof Error ? err.message : String(err)}`;
        }
      }

      if (ref || element) {
        const resolved = (await s.win.webContents.executeJavaScript(
          `(() => {
            const ref = ${JSON.stringify(ref)};
            const selector = ${JSON.stringify(element)};
            let el = null;
            if (ref) el = document.querySelector('[data-openclaw-ref="' + ref.replace(/"/g, '\\"') + '"]');
            if (!el && selector) el = document.querySelector(selector);
            if (!el) return null;
            const style = window.getComputedStyle(el);
            if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) return null;
            const r = el.getBoundingClientRect();
            if (!r || r.width <= 0 || r.height <= 0) return null;
            const dpr = typeof window.devicePixelRatio === 'number' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
            return { x: r.x, y: r.y, width: r.width, height: r.height, dpr };
          })()`,
          true,
        )) as unknown;
        if (isRecord(resolved)) {
          const x = typeof resolved.x === 'number' ? resolved.x : NaN;
          const y = typeof resolved.y === 'number' ? resolved.y : NaN;
          const width =
            typeof resolved.width === 'number' ? resolved.width : NaN;
          const height =
            typeof resolved.height === 'number' ? resolved.height : NaN;
          const dpr = typeof resolved.dpr === 'number' ? resolved.dpr : 1;
          if (
            Number.isFinite(x) &&
            Number.isFinite(y) &&
            Number.isFinite(width) &&
            Number.isFinite(height) &&
            width > 0 &&
            height > 0
          ) {
            const dx = Math.max(0, Math.floor(x * dpr));
            const dy = Math.max(0, Math.floor(y * dpr));
            const dw = Math.max(1, Math.floor(width * dpr));
            const dh = Math.max(1, Math.floor(height * dpr));
            cropRect = { x: dx, y: dy, width: dw, height: dh };
          }
        }
        if (!cropRect) {
          if (originalSize) {
            s.win.setSize(originalSize.width, originalSize.height);
          }
          return {
            ok: false,
            action,
            unsupported: false,
            targetId,
            browserId: targetId,
            url: s.win.webContents.getURL(),
            error: 'element not found',
          };
        }
      }

      const image = await s.win.webContents.capturePage();

      /**
       * 恢复原始窗口大小
       */
      if (originalSize) {
        s.win.setSize(originalSize.width, originalSize.height);
      }

      const cropped = cropRect ? image.crop(cropRect) : image;
      const outputDir = await ensureOpenClawWritableDir({
        subdir: OPENCLAW_BROWSER_SUBDIR,
      });
      const ext = args.type === 'jpeg' ? 'jpg' : 'png';
      const outputPath = path.join(outputDir, `browser-${Date.now()}.${ext}`);

      const buffer =
        args.type === 'jpeg' ? cropped.toJPEG(90) : cropped.toPNG();
      await fs.writeFile(outputPath, buffer);

      /**
       * 如果 fullPage 有错误，返回警告信息
       */
      if (fullPageError) {
        return {
          ok: true,
          action,
          targetId,
          browserId: targetId,
          url: s.win.webContents.getURL(),
          file: toFileRefText({ absolutePath: outputPath, kind: 'MEDIA' }),
          warning: fullPageError,
        };
      }

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        url: s.win.webContents.getURL(),
        file: toFileRefText({ absolutePath: outputPath, kind: 'MEDIA' }),
        fullPage: args.fullPage || false,
      };
    }

    if (action === 'pdf') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const pdfData = await s.win.webContents.printToPDF({
        printBackground: true,
      });

      const outputDir = await ensureOpenClawWritableDir({
        subdir: OPENCLAW_BROWSER_SUBDIR,
      });
      const outputPath = path.join(outputDir, `page-${Date.now()}.pdf`);
      await fs.writeFile(outputPath, pdfData);

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        url: s.win.webContents.getURL(),
        file: toFileRefText({ absolutePath: outputPath, kind: 'FILE' }),
      };
    }

    if (action === 'console') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const limit =
        typeof args.limit === 'number' && Number.isFinite(args.limit)
          ? args.limit
          : 200;
      const messages = s.consoleMessages.slice(-Math.max(1, Math.floor(limit)));
      const text = truncateText(
        messages
          .map(
            (m) => `[${new Date(m.ts).toISOString()}] L${m.level} ${m.message}`,
          )
          .join('\n'),
        args.maxChars,
      );
      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        truncated: text.truncated,
        text: text.text,
        messages,
      };
    }

    if (action === 'upload') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const inputRef = (args.inputRef ?? '').trim();
      const inputSelector = inputRef
        ? `[data-openclaw-ref="${inputRef.replace(/"/g, '\\"')}"]`
        : 'input[type="file"]';

      const result = await dialog.showOpenDialog(s.win, {
        properties: ['openFile'],
        filters: [{ name: 'All Files', extensions: ['*'] }],
      });

      if (result.canceled || result.filePaths.length === 0) {
        return {
          ok: false,
          action,
          targetId,
          browserId: targetId,
          error: '用户取消了文件选择',
        };
      }

      const filePath = result.filePaths[0];
      await s.win.webContents.executeJavaScript(
        `(() => {
          const input = document.querySelector(${JSON.stringify(inputSelector)});
          if (!input || input.type !== 'file') return { ok: false, error: 'file input not found' };
          return { ok: true };
        })()`,
        true,
      );

      const fileInput = await s.win.webContents.executeJavaScript(
        `document.querySelector(${JSON.stringify(inputSelector)})`,
        true,
      );

      if (!fileInput) {
        return {
          ok: false,
          action,
          targetId,
          browserId: targetId,
          error: 'file input not found',
        };
      }

      await s.win.webContents.executeJavaScript(
        `(() => {
          const input = document.querySelector(${JSON.stringify(inputSelector)});
          if (input) {
            const dt = new DataTransfer();
            const file = new File([''], ${JSON.stringify(path.basename(filePath))});
            dt.items.add(file);
            input.files = dt.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
          }
        })()`,
        true,
      );

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        filePath,
        fileName: path.basename(filePath),
      };
    }

    if (action === 'dialog') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const autoAccept = args.accept ?? args.dialogAutoAccept;
      const promptText = args.promptText ?? args.dialogPromptText;

      s.dialogHandler = {
        accept: autoAccept ?? true,
        promptText,
      };

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        dialogHandler: s.dialogHandler,
      };
    }

    if (action === 'act') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      if (!args.request) {
        throw new Error('request required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const result = await actOnPage({
        session: s,
        request: args.request,
        selector: args.selector,
        element: args.element,
        ref: args.ref,
        timeoutMs,
      });
      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        result,
      };
    }

    if (action === 'close') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      browserSessions.delete(targetId);
      try {
        s.win.close();
      } catch {
        void 0;
      }
      return { ok: true, action, targetId, browserId: targetId };
    }

    if (action === 'networkCapture') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      installNetworkListeners(s);
      s.networkCapturing = true;
      s.networkRequests.clear();

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        capturing: true,
        startedAt: new Date().toISOString(),
      };
    }

    if (action === 'networkStop') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      s.networkCapturing = false;

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        capturing: false,
        stoppedAt: new Date().toISOString(),
        totalRequests: s.networkRequests.size,
      };
    }

    if (action === 'networkRequests') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const limit =
        typeof args.limit === 'number' && Number.isFinite(args.limit)
          ? args.limit
          : 100;

      const requests = Array.from(s.networkRequests.values()).slice(
        -Math.max(1, Math.floor(limit)),
      );

      const text = truncateText(
        JSON.stringify(requests, null, 2),
        args.maxChars,
      );

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        capturing: s.networkCapturing,
        truncated: text.truncated,
        text: text.text,
        requests,
        total: s.networkRequests.size,
      };
    }

    if (action === 'cookiesGet') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const ses = session.fromPartition(s.partition);
      const cookies = await ses.cookies.get(args.cookieFilter ?? {});

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        cookies,
        total: cookies.length,
      };
    }

    if (action === 'cookiesSet') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      if (!args.cookie) {
        throw new Error('cookie required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const ses = session.fromPartition(s.partition);
      const cookieDetails: CookiesSetDetails = {
        url: args.cookie.url ?? s.win.webContents.getURL(),
        name: args.cookie.name,
        value: args.cookie.value,
        domain: args.cookie.domain,
        path: args.cookie.path,
        secure: args.cookie.secure,
        httpOnly: args.cookie.httpOnly,
        expirationDate: args.cookie.expirationDate,
      };

      await ses.cookies.set(cookieDetails);

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        cookie: cookieDetails,
      };
    }

    if (action === 'cookiesDelete') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const ses = session.fromPartition(s.partition);
      const allCookies = await ses.cookies.get(args.cookieFilter ?? {});

      let deleted = 0;
      for (const cookie of allCookies) {
        const url = `http${cookie.secure ? 's' : ''}://${cookie.domain?.startsWith('.') ? cookie.domain.slice(1) : cookie.domain}${cookie.path ?? '/'}`;
        await ses.cookies.remove(url, cookie.name);
        deleted++;
      }

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        deleted,
      };
    }

    if (action === 'scroll') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const direction = (args.request?.direction ?? 'down') as string;
      const scrollAmount = args.request?.scrollAmount ?? 300;
      const ref = (args.ref ?? '').trim();
      const selector = (args.selector ?? args.element ?? '').trim();
      const align = args.request?.align as string | undefined;

      if (ref || selector) {
        const elementSelector = ref
          ? `[data-openclaw-ref="${ref.replace(/"/g, '\\"')}"]`
          : selector;

        const res = (await s.win.webContents.executeJavaScript(
          `(() => {
            const el = document.querySelector(${JSON.stringify(elementSelector)});
            if (!el) return { ok: false, error: 'element not found' };
            el.scrollIntoView({ behavior: 'smooth', block: ${JSON.stringify(align ?? 'center')} });
            return { ok: true };
          })()`,
          true,
        )) as unknown;

        const ok = isRecord(res) && res.ok === true;
        const error =
          isRecord(res) && typeof res.error === 'string'
            ? res.error
            : undefined;

        if (!ok) {
          return {
            ok: false,
            action,
            targetId,
            browserId: targetId,
            error: error ?? 'scroll failed',
          };
        }

        return {
          ok: true,
          action,
          targetId,
          browserId: targetId,
          direction: 'intoView',
          ref: ref || selector,
        };
      }

      await s.win.webContents.executeJavaScript(
        `(() => {
          const amount = ${scrollAmount};
          const dir = ${JSON.stringify(direction)};
          let x = 0, y = 0;
          switch (dir) {
            case 'top': y = -window.scrollY; break;
            case 'bottom': y = document.body.scrollHeight - window.scrollY - window.innerHeight; break;
            case 'up': y = -amount; break;
            case 'down': y = amount; break;
            case 'left': x = -amount; break;
            case 'right': x = amount; break;
          }
          window.scrollBy({ top: y, left: x, behavior: 'smooth' });
        })()`,
        true,
      );

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        direction,
        scrollAmount,
      };
    }

    if (action === 'query') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);

      const ref = (args.ref ?? '').trim();
      const selector = (args.selector ?? args.element ?? '').trim();

      if (!ref && !selector) {
        throw new Error('ref or selector required');
      }

      const elementSelector = ref
        ? `[data-openclaw-ref="${ref.replace(/"/g, '\\"')}"]`
        : selector;

      const result = (await s.win.webContents.executeJavaScript(
        `(() => {
          const el = document.querySelector(${JSON.stringify(elementSelector)});
          if (!el) return { ok: false, error: 'element not found' };

          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const isVisible = style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            style.opacity !== '0' &&
            rect.width > 0 &&
            rect.height > 0;

          return {
            ok: true,
            tagName: el.tagName.toLowerCase(),
            type: el.getAttribute('type') || undefined,
            value: 'value' in el ? el.value : undefined,
            textContent: (el.textContent || '').trim().slice(0, 500),
            disabled: el.disabled,
            checked: el.checked,
            visible: isVisible,
            bounds: {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
            },
            attributes: Array.from(el.attributes).reduce((acc, attr) => {
              acc[attr.name] = attr.value;
              return acc;
            }, {}),
          };
        })()`,
        true,
      )) as unknown;

      if (isRecord(result) && result.ok === false) {
        const error =
          typeof result.error === 'string' ? result.error : 'query failed';
        return {
          ok: false,
          action,
          targetId,
          browserId: targetId,
          error,
        };
      }

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        element: result,
      };
    }

    if (action === 'storage') {
      const targetId = resolveTargetId(args);
      if (!targetId) {        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const kind = args.storageKind ?? 'local';
      const key = args.storageKey;
      const value = args.storageValue;

      if (!key) {
        throw new Error('storageKey required');
      }

      const storageResult = (await s.win.webContents.executeJavaScript(
        `(() => {
          const kind = ${JSON.stringify(kind)};
          const key = ${JSON.stringify(key)};
          const value = ${value !== undefined ? JSON.stringify(value) : undefined};
          try {
            if (value !== undefined) {
              if (kind === 'local') {
                localStorage.setItem(key, value);
              } else {
                sessionStorage.setItem(key, value);
              }
              return { ok: true, action: 'set' };
            } else {
              const stored = kind === 'local' ? localStorage.getItem(key) : sessionStorage.getItem(key);
              return { ok: true, action: 'get', value: stored };
            }
          } catch (e) {
            return { ok: false, error: String(e) };
          }
        })()`,
        true,
      )) as unknown;

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        kind,
        key,
        result: storageResult,
      };
    }

    if (action === 'setOffline') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const offline = args.offline ?? true;

      await s.win.webContents.executeJavaScript(
        `(() => {
          if (${offline}) {
            navigator.serviceWorker?.getRegistration?.then(reg => {
              if (reg) {
                navigator.serviceWorker.ready.then(() => {
                  navigator.serviceWorker.controller.postMessage('Network.enableOfflineMode');
                });
              }
            });
          } else {
            navigator.serviceWorker?.getRegistration?.then(reg => {
              if (reg) {
                navigator.serviceWorker.ready.then(() => {
                  navigator.serviceWorker.controller.postMessage('Network.disableOfflineMode');
                });
              }
            });
          }
        })()`,
        true,
      );

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        offline,
      };
    }

    if (action === 'setGeolocation') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const geo = args.geolocation;
      if (!geo) {
        throw new Error('geolocation required');
      }

      const latitude = geo.latitude;
      const longitude = geo.longitude;
      const accuracy = geo.accuracy ?? 100;

      await s.win.webContents.executeJavaScript(
        `(() => {
          const lat = ${latitude};
          const lng = ${longitude};
          const acc = ${accuracy};
          if (navigator.geolocation) {
            navigator.geolocation._position = {
              coords: { latitude: lat, longitude: lng, accuracy: acc },
              timestamp: Date.now()
            };
          }
          return { ok: true, latitude: lat, longitude: lng, accuracy: acc };
        })()`,
        true,
      );

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        geolocation: { latitude, longitude, accuracy },
      };
    }

    if (action === 'setDevice') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const device = args.device;
      if (!device) {
        throw new Error('device required');
      }

      const name = device.name;
      const userAgent = device.userAgent;
      const viewport = device.viewport;

      if (userAgent) {
        s.win.webContents.setUserAgent(userAgent);
      }

      if (viewport) {
        const width = viewport.width ?? 1280;
        const height = viewport.height ?? 720;
        s.win.setSize(width, height);
      }

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        device: { name, userAgent, viewport },
      };
    }

    if (action === 'setTimezone') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const timezoneId = args.timezoneId;
      if (!timezoneId) {
        throw new Error('timezoneId required');
      }

      await s.win.webContents.executeJavaScript(
        `(() => {
          Intl.DateTimeFormat = Intl.DateTimeFormat || {};
          Intl.__localeData = Intl.__localeData || {};
          const tz = ${JSON.stringify(timezoneId)};
          Intl.DateTimeFormat.timeZone = { name: tz };
          return { ok: true, timezoneId: tz };
        })()`,
        true,
      );

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        timezoneId,
      };
    }

    if (action === 'setLocale') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const locale = args.locale;
      if (!locale) {
        throw new Error('locale required');
      }

      await s.win.webContents.executeJavaScript(
        `(() => {
          const locale = ${JSON.stringify(locale)};
          if (typeof Intl !== 'undefined') {
            Intl.__localeData = Intl.__localeData || {};
            Intl.DateTimeFormat.locale = locale;
          }
          document.documentElement.lang = locale.split('-')[0];
          return { ok: true, locale };
        })()`,
        true,
      );

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        locale,
      };
    }

    if (action === 'setMedia') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const media = args.media;
      if (!media) {
        throw new Error('media required');
      }

      const colorScheme = media.colorScheme ?? 'no-preference';

      await s.win.webContents.executeJavaScript(
        `(() => {
          const scheme = ${JSON.stringify(colorScheme)};
          const mq = window.matchMedia('(prefers-color-scheme: dark)');
          if (mq?.matches !== (scheme === 'dark')) {
            const root = document.documentElement;
            if (scheme === 'dark') {
              root.style.colorScheme = 'dark';
            } else if (scheme === 'light') {
              root.style.colorScheme = 'light';
            }
          }
          return { ok: true, colorScheme: scheme };
        })()`,
        true,
      );

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        media: { colorScheme },
      };
    }

    if (action === 'setHeaders') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const headers = args.headers;
      if (!headers) {
        throw new Error('headers required');
      }

      const extraHeaders = (headers.extraHeaders ?? {}) as Record<
        string,
        string
      >;
      const ses = session.fromPartition(s.partition);
      ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details) => {
        const requestHeaders = { ...details.requestHeaders };
        for (const [key, value] of Object.entries(extraHeaders)) {
          requestHeaders[key] = value;
        }
        return { requestHeaders };
      });

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        headers: extraHeaders,
      };
    }

    if (action === 'setCredentials') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const credentials = args.credentials;
      if (!credentials) {
        throw new Error('credentials required');
      }

      const ses = session.fromPartition(s.partition);
      const { username, password, clear } = credentials;

      if (clear) {
        ses.clearAuthCache();
        return {
          ok: true,
          action,
          targetId,
          browserId: targetId,
          credentials: { cleared: true },
        };
      }

      if (username && password) {
        ses.webRequest.onBeforeSendHeaders(
          { urls: ['*://*/*'] },
          (
            details: Electron.OnBeforeSendHeadersListenerDetails,
            callback: (headers: Electron.BeforeSendResponse) => void,
          ) => {
            const authHeader =
              'Basic ' +
              Buffer.from(`${username}:${password}`).toString('base64');
            callback({
              requestHeaders: {
                ...details.requestHeaders,
                Authorization: authHeader,
              },
            });
          },
        );
      }

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        credentials: { username, cleared: false },
      };
    }

    if (action === 'download') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const ref = args.downloadRef ?? args.ref;
      const downloadPath = args.downloadPath;

      if (!ref) {
        throw new Error('ref or downloadRef required');
      }
      if (!downloadPath) {
        throw new Error('downloadPath required');
      }

      const res = (await s.win.webContents.executeJavaScript(
        `(() => {
          const el = document.querySelector('[data-openclaw-ref="${ref.replace(/"/g, '\\"')}"]');
          if (!el) return { ok: false, error: 'element not found' };
          const href = el.getAttribute('href') || el.getAttribute('data-href');
          if (!href) return { ok: false, error: 'no href found on element' };
          return { ok: true, href };
        })()`,
        true,
      )) as unknown;

      const ok = isRecord(res) && res.ok === true;
      const error =
        isRecord(res) && typeof res.error === 'string' ? res.error : undefined;

      if (!ok) {
        return {
          ok: false,
          action,
          targetId,
          browserId: targetId,
          error: error ?? 'download failed',
        };
      }

      const href =
        isRecord(res) && typeof res.href === 'string' ? res.href : '';
      const baseUrl = s.win.webContents.getURL();
      const absoluteUrl = href.startsWith('http')
        ? href
        : new URL(href, baseUrl).toString();

      s.win.webContents.downloadURL(absoluteUrl);

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        url: absoluteUrl,
        path: downloadPath,
        ref,
      };
    }

    if (action === 'waitDownload') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const downloadPath = args.downloadPath;

      return new Promise((resolve) => {
        const timeout = setTimeout(() => {
          s.win.webContents.removeListener('did-finish-load', onLoad);
          resolve({
            ok: false,
            action,
            targetId,
            browserId: targetId,
            error: 'download timeout',
          });
        }, timeoutMs || 30000);

        const onLoad = () => {
          clearTimeout(timeout);
          resolve({
            ok: true,
            action,
            targetId,
            browserId: targetId,
            path: downloadPath,
          });
        };

        s.win.webContents.once('did-finish-load', onLoad);
      });
    }

    if (action === 'responseBody') {
      const targetId = resolveTargetId(args);
      if (!targetId) {
        throw new Error('targetId required');
      }
      const s = getBrowserSessionOrThrow(targetId);
      const requestId = args.requestId;

      if (!requestId) {
        throw new Error('requestId required');
      }

      const cachedRequests = s.capturedRequests || [];
      const request = cachedRequests.find(
        (r: {
          requestId: string;
          body?: string;
          headers?: Record<string, string>;
        }) => r.requestId === requestId,
      );

      if (!request) {
        return {
          ok: false,
          action,
          targetId,
          browserId: targetId,
          error: 'request not found',
        };
      }

      return {
        ok: true,
        action,
        targetId,
        browserId: targetId,
        requestId,
        body: request.body,
        headers: request.headers,
      };
    }

    return { ok: false, action, error: '未知 action' };
  },
};
