import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import axios from 'axios';
import { BrowserWindow, session } from 'electron';
import { app } from 'electron';
import dns from 'node:dns/promises';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import { homedir } from 'node:os';
import type { OnBeforeRequestListenerDetails } from 'electron';
import {
  assertToolBrowserUrlAllowed,
  assertToolNetworkAllowed,
} from '../_shared/policyBridge';

type Heading = { level: 1 | 2 | 3; text: string };
type Link = { text: string; href: string };
type Image = { alt: string | null; src: string };

type AnalyzeWebPageResult = {
  url: string;
  finalUrl: string;
  fetchedAt: string;
  title: string | null;
  metaDescription: string | null;
  lang: string | null;
  canonical: string | null;
  content: {
    text: string;
    truncated: boolean;
    fullTextPath: string | null;
  };
  outline: Heading[];
  links: Link[];
  images: Image[];
  stats: {
    chars: number;
    words: number;
  };
  http?: {
    status: number;
    statusText: string;
    contentType: string | null;
  };
  warnings: string[];
};

const cookieSchema = z.object({
  name: z.string().describe('Cookie 名称'),
  value: z.string().describe('Cookie 值'),
  url: z.string().describe('Cookie 关联的 URL').optional(),
  domain: z.string().describe('Cookie 域名').optional(),
  path: z.string().describe('Cookie 路径').optional(),
});

const parameters = z.object({
  url: z.string().describe('网页 URL（仅支持 http/https）'),
  mode: z.enum(['auto', 'http', 'render']).describe('抓取模式：auto 优先 http，不行再 render').optional(),
  headers: z.record(z.string(), z.string()).describe('HTTP 模式附加请求头').optional(),
  userAgent: z.string().describe('自定义 User-Agent').optional(),
  cookies: z.array(cookieSchema).describe('渲染模式注入的 Cookies 列表').optional(),
  timeoutMs: z.number().describe('超时时间（毫秒）').optional(),
  waitUntil: z.enum(['dom-ready', 'load']).describe('渲染模式等待时机').optional(),
  extraWaitMs: z.number().describe('渲染模式额外等待（毫秒）').optional(),
  blockResources: z.boolean().describe('渲染模式是否拦截图片/媒体/字体以提速').optional(),
  allowPrivateNetwork: z.boolean().describe('是否允许访问本机/内网地址（默认不允许）').optional(),
  returnTextMaxChars: z.number().describe('返回给 AI 的正文最大字符数').optional(),
  maxHeadings: z.number().describe('最多返回多少条标题').optional(),
  maxLinks: z.number().describe('最多返回多少条链接').optional(),
  maxImages: z.number().describe('最多返回多少张图片').optional(),
  saveFullText: z.boolean().describe('是否将全文保存为本地文件').optional(),
  outputPath: z.string().describe('保存全文的绝对路径（saveFullText=true 时可选）').optional(),
});

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((v) => Number(v));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1') return true;
  if (normalized.startsWith('fe80:')) return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  return false;
}

async function ensureUrlAllowed(
  rawUrl: string,
  allowPrivateNetwork: boolean,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`无效 URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`不支持的协议: ${parsed.protocol}`);
  }

  const hostname = parsed.hostname.trim().toLowerCase();
  if (!hostname) throw new Error('URL 缺少 hostname');

  try {
    assertToolBrowserUrlAllowed(parsed.toString());
    const port =
      parsed.port.length > 0
        ? Number(parsed.port)
        : parsed.protocol === 'https:'
          ? 443
          : 80;
    assertToolNetworkAllowed(
      hostname,
      Number.isFinite(port) ? port : undefined,
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    throw new Error(`URL/网络策略校验失败: ${message}`);
  }

  if (!allowPrivateNetwork) {
    if (hostname === 'localhost') {
      throw new Error('出于安全原因，禁止访问 localhost');
    }

    const ipType = net.isIP(hostname);
    if (ipType === 4 && isPrivateIPv4(hostname)) {
      throw new Error('出于安全原因，禁止访问内网 IPv4 地址');
    }
    if (ipType === 6 && isPrivateIPv6(hostname)) {
      throw new Error('出于安全原因，禁止访问内网 IPv6 地址');
    }

    if (ipType === 0) {
      const records = await dns.lookup(hostname, { all: true });
      for (const rec of records) {
        if (net.isIP(rec.address) === 4 && isPrivateIPv4(rec.address)) {
          throw new Error('出于安全原因，禁止访问解析到内网的域名');
        }
        if (net.isIP(rec.address) === 6 && isPrivateIPv6(rec.address)) {
          throw new Error('出于安全原因，禁止访问解析到内网的域名');
        }
      }
    }
  }

  return parsed;
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  const parts = cleaned.split(/\s+/g);
  return parts.filter(Boolean).length;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gim, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gim, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function guessTitleFromHtml(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return null;
  const raw = match[1] ?? '';
  const text = stripHtmlToText(raw);
  return text || null;
}

function looksTooThin(text: string): boolean {
  const t = text.trim();
  if (t.length < 800) return true;
  const uniqueRatio =
    new Set(t.slice(0, 2000).split(/\s+/g)).size /
    Math.max(1, t.split(/\s+/g).length);
  if (uniqueRatio < 0.08) return true;
  return false;
}

const renderExtractScript = String(function extract() {
  const safeText = (value: unknown): string => {
    if (typeof value !== 'string') return '';
    return value.replace(/\s+/g, ' ').trim();
  };

  const getMeta = (name: string): string | null => {
    const el = document.querySelector(`meta[name="${name}"]`);
    const content = el?.getAttribute('content');
    const text = safeText(content);
    return text || null;
  };

  const resolveHref = (href: string): string => {
    try {
      return new URL(href, location.href).toString();
    } catch {
      return href;
    }
  };

  const clone = document.body?.cloneNode(true) as HTMLElement | null;
  if (clone) {
    const removeSelectors = [
      'script',
      'style',
      'noscript',
      'nav',
      'header',
      'footer',
      'aside',
      'iframe',
      'canvas',
      'svg',
      '[role="navigation"]',
      '[aria-label*="cookie" i]',
      '[class*="cookie" i]',
      '[id*="cookie" i]',
    ];
    for (const sel of removeSelectors) {
      const nodes = clone.querySelectorAll(sel);
      nodes.forEach((n) => n.remove());
    }
  }

  const findBestContainer = (root: HTMLElement): HTMLElement => {
    const prefer = root.querySelector('article, main') as HTMLElement | null;
    if (prefer) return prefer;

    const candidates = Array.from(root.querySelectorAll('section, div'));
    let best = root;
    let bestScore = 0;
    for (const el of candidates) {
      const text = safeText((el as HTMLElement).innerText);
      if (!text) continue;
      const len = text.length;
      if (len < 200) continue;
      const pCount = (el as HTMLElement).querySelectorAll('p').length;
      const score = len + pCount * 120;
      if (score > bestScore) {
        bestScore = score;
        best = el as HTMLElement;
      }
    }
    return best;
  };

  const root = clone ?? document.body ?? document.documentElement;
  const container =
    root instanceof HTMLElement
      ? findBestContainer(root)
      : (document.body as HTMLElement);

  const contentText = safeText(container?.innerText ?? '');
  const title = safeText(document.title) || null;
  const metaDescription = getMeta('description');
  const lang = safeText(document.documentElement?.getAttribute('lang')) || null;
  const canonical =
    safeText(
      document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    ) || null;

  const headings = Array.from(container.querySelectorAll('h1, h2, h3'))
    .map((h) => {
      const tag = h.tagName.toLowerCase();
      const level = tag === 'h1' ? 1 : tag === 'h2' ? 2 : 3;
      return { level, text: safeText(h.textContent) };
    })
    .filter((h) => h.text.length > 0);

  const links = Array.from(container.querySelectorAll('a[href]'))
    .map((a) => {
      const href = a.getAttribute('href') ?? '';
      return {
        text: safeText(a.textContent),
        href: resolveHref(href),
      };
    })
    .filter((l) => l.href && !l.href.startsWith('javascript:'));

  const images = Array.from(container.querySelectorAll('img[src]'))
    .map((img) => {
      const src = img.getAttribute('src') ?? '';
      const alt = safeText(img.getAttribute('alt')) || null;
      return { src: resolveHref(src), alt };
    })
    .filter((i) => i.src.length > 0);

  return {
    finalUrl: location.href,
    title,
    metaDescription,
    lang,
    canonical: canonical ? resolveHref(canonical) : null,
    contentText,
    headings,
    links,
    images,
  };
});

type RenderExtractResult = {
  finalUrl: string;
  title: string | null;
  metaDescription: string | null;
  lang: string | null;
  canonical: string | null;
  contentText: string;
  headings: Array<{ level: number; text: string }>;
  links: Array<{ text: string; href: string }>;
  images: Array<{ alt: string | null; src: string }>;
};

async function fetchByHttp(params: {
  url: string;
  headers?: Record<string, string>;
  userAgent?: string;
  timeoutMs: number;
}): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  contentType: string | null;
  title: string | null;
  text: string;
  finalUrl: string;
}> {
  const headers: Record<string, string> = { ...(params.headers ?? {}) };
  if (params.userAgent && !headers['User-Agent'])
    headers['User-Agent'] = params.userAgent;
  if (!headers['Accept']) headers['Accept'] = 'text/html,application/xhtml+xml';
  if (!headers['Accept-Language'])
    headers['Accept-Language'] = 'zh-CN,zh;q=0.9,en;q=0.8';

  const response = await axios.get(params.url, {
    headers,
    timeout: params.timeoutMs,
    validateStatus: () => true,
    responseType: 'text',
    maxRedirects: 5,
  });

  const contentTypeHeader = response.headers?.['content-type'];
  const contentType =
    typeof contentTypeHeader === 'string' ? contentTypeHeader : null;
  const dataText =
    typeof response.data === 'string' ? response.data : String(response.data);
  const title = guessTitleFromHtml(dataText);
  const text = stripHtmlToText(dataText);
  const finalUrl =
    typeof response.request?.res?.responseUrl === 'string'
      ? response.request.res.responseUrl
      : params.url;

  const ok = response.status >= 200 && response.status < 400;
  return {
    ok,
    status: response.status,
    statusText: response.statusText,
    contentType,
    title,
    text,
    finalUrl,
  };
}

async function saveTextToFile(
  text: string,
  outputPath?: string,
): Promise<string> {
  const resolved =
    outputPath && path.isAbsolute(outputPath)
      ? outputPath
      : path.join(
          app?.getPath('downloads') ?? homedir(),
          `web-${randomUUID()}.txt`,
        );
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, text, 'utf-8');
  return resolved;
}

function buildOnBeforeRequestListener(): (
  details: OnBeforeRequestListenerDetails,
  callback: (response: { cancel: boolean }) => void,
) => void {
  return (details, callback) => {
    const t = details.resourceType;
    if (t === 'image' || t === 'media' || t === 'font') {
      callback({ cancel: true });
      return;
    }
    callback({ cancel: false });
  };
}

async function fetchByRender(params: {
  url: string;
  userAgent?: string;
  cookies?: Array<{
    name: string;
    value: string;
    url?: string;
    domain?: string;
    path?: string;
  }>;
  timeoutMs: number;
  waitUntil: 'dom-ready' | 'load';
  extraWaitMs: number;
  blockResources: boolean;
}): Promise<RenderExtractResult> {
  const partition = `aiweb-${randomUUID()}`;
  const ses = session.fromPartition(partition, { cache: false });

  const onBeforeRequest = params.blockResources
    ? buildOnBeforeRequestListener()
    : null;
  if (onBeforeRequest) {
    ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, onBeforeRequest);
  }

  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: false,
      backgroundThrottling: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (params.userAgent) {
    win.webContents.setUserAgent(params.userAgent);
  }

  const parsedUrl = new URL(params.url);
  const origin = `${parsedUrl.protocol}//${parsedUrl.host}`;
  if (params.cookies && params.cookies.length > 0) {
    for (const c of params.cookies) {
      const urlForCookie = c.url ?? origin;
      await ses.cookies.set({
        url: urlForCookie,
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
      });
    }
  }

  const loadPromise = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`页面加载超时（${params.timeoutMs}ms）`));
    }, params.timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      win.webContents.removeAllListeners('did-fail-load');
      win.webContents.removeAllListeners('dom-ready');
      win.webContents.removeAllListeners('did-finish-load');
    };

    win.webContents.once('did-fail-load', (_event, errorCode, errorDesc) => {
      cleanup();
      reject(new Error(`页面加载失败: ${errorCode} ${errorDesc}`));
    });

    if (params.waitUntil === 'dom-ready') {
      win.webContents.once('dom-ready', () => {
        cleanup();
        resolve();
      });
    } else {
      win.webContents.once('did-finish-load', () => {
        cleanup();
        resolve();
      });
    }
  });

  try {
    void win.webContents.loadURL(params.url);
    await loadPromise;
    if (params.extraWaitMs > 0) {
      await new Promise((r) => setTimeout(r, params.extraWaitMs));
    }

    const raw = await win.webContents.executeJavaScript(
      `(${renderExtractScript})()`,
      true,
    );
    const parsed = raw as RenderExtractResult;
    return parsed;
  } finally {
    if (onBeforeRequest) {
      try {
        (ses.webRequest.onBeforeRequest as unknown as (listener: null) => void)(
          null,
        );
      } catch (error) {
        void error;
      }
    }
    win.destroy();
  }
}

function toHeadingLevel(level: number): 1 | 2 | 3 {
  if (level === 1) return 1;
  if (level === 2) return 2;
  return 3;
}

type AnalyzeWebPageParams = {
  url: string;
  mode?: 'auto' | 'http' | 'render';
  headers?: Record<string, string>;
  userAgent?: string;
  cookies?: Array<{
    name: string;
    value: string;
    url?: string;
    domain?: string;
    path?: string;
  }>;
  timeoutMs?: number;
  waitUntil?: 'dom-ready' | 'load';
  extraWaitMs?: number;
  blockResources?: boolean;
  allowPrivateNetwork?: boolean;
  returnTextMaxChars?: number;
  maxHeadings?: number;
  maxLinks?: number;
  maxImages?: number;
  saveFullText?: boolean;
  outputPath?: string;
};

export const analyzeWebPage: AnyAgentTool<AnalyzeWebPageParams> = {
  name: 'analyzeWebPage',
  description:
    '读取并分析网页内容，输出正文文本、标题大纲、链接与图片等结构化信息，便于后续总结与问答。支持 http 抓取与 Electron 渲染两种模式，auto 会自动回退。',
  parameters,
  execute: async (params) => {
    const {
      url,
      mode,
      headers,
      userAgent,
      cookies,
      timeoutMs,
      waitUntil,
      extraWaitMs,
      blockResources,
      allowPrivateNetwork,
      returnTextMaxChars,
      maxHeadings,
      maxLinks,
      maxImages,
      saveFullText,
      outputPath,
    } = params;
    const warnings: string[] = [];
    try {
      await ensureUrlAllowed(url, allowPrivateNetwork ?? false);
      const fetchedAt = new Date().toISOString();

      const effectiveMode = mode ?? 'auto';
      const tryHttp = effectiveMode === 'auto' || effectiveMode === 'http';
      const tryRender = effectiveMode === 'auto' || effectiveMode === 'render';

      let resultFromRender: RenderExtractResult | null = null;
      let httpMeta: AnalyzeWebPageResult['http'] | undefined;
      let finalUrl = url;
      let title: string | null = null;
      let metaDescription: string | null = null;
      let lang: string | null = null;
      let canonical: string | null = null;
      let contentText = '';
      let outline: Heading[] = [];
      let links: Link[] = [];
      let images: Image[] = [];

      if (tryHttp) {
        const http = await fetchByHttp({
          url,
          headers,
          userAgent,
          timeoutMs: timeoutMs ?? 20000,
        });
        httpMeta = {
          status: http.status,
          statusText: http.statusText,
          contentType: http.contentType,
        };
        finalUrl = http.finalUrl;
        title = http.title;
        contentText = http.text;
        if (!http.ok)
          warnings.push(`HTTP 状态码异常: ${http.status} ${http.statusText}`);
        if (looksTooThin(contentText))
          warnings.push('HTTP 模式正文过短，已尝试渲染模式');
      }

      const shouldFallbackToRender =
        tryRender &&
        (effectiveMode === 'render' || effectiveMode === 'auto') &&
        looksTooThin(contentText);

      if (shouldFallbackToRender) {
        resultFromRender = await fetchByRender({
          url,
          userAgent,
          cookies,
          timeoutMs: timeoutMs ?? 20000,
          waitUntil: waitUntil ?? 'dom-ready',
          extraWaitMs: extraWaitMs ?? 800,
          blockResources: blockResources ?? true,
        });
        finalUrl = resultFromRender.finalUrl;
        title = resultFromRender.title ?? title;
        metaDescription = resultFromRender.metaDescription ?? null;
        lang = resultFromRender.lang ?? null;
        canonical = resultFromRender.canonical ?? null;
        contentText = resultFromRender.contentText;
        outline = resultFromRender.headings
          .filter((h) => h.text.trim().length > 0)
          .slice(0, maxHeadings ?? 60)
          .map((h) => ({
            level: toHeadingLevel(h.level),
            text: h.text.trim(),
          }));
        links = resultFromRender.links
          .filter((l) => l.href.trim().length > 0)
          .slice(0, maxLinks ?? 60)
          .map((l) => ({ text: l.text.trim(), href: l.href.trim() }));
        images = resultFromRender.images
          .filter((i) => i.src.trim().length > 0)
          .slice(0, maxImages ?? 30)
          .map((i) => ({ alt: i.alt, src: i.src.trim() }));
      }

      if (!resultFromRender && tryRender && effectiveMode === 'render') {
        const render = await fetchByRender({
          url,
          userAgent,
          cookies,
          timeoutMs: timeoutMs ?? 20000,
          waitUntil: waitUntil ?? 'dom-ready',
          extraWaitMs: extraWaitMs ?? 800,
          blockResources: blockResources ?? true,
        });
        finalUrl = render.finalUrl;
        title = render.title ?? null;
        metaDescription = render.metaDescription ?? null;
        lang = render.lang ?? null;
        canonical = render.canonical ?? null;
        contentText = render.contentText;
        outline = render.headings
          .filter((h) => h.text.trim().length > 0)
          .slice(0, maxHeadings ?? 60)
          .map((h) => ({
            level: toHeadingLevel(h.level),
            text: h.text.trim(),
          }));
        links = render.links
          .filter((l) => l.href.trim().length > 0)
          .slice(0, maxLinks ?? 60)
          .map((l) => ({ text: l.text.trim(), href: l.href.trim() }));
        images = render.images
          .filter((i) => i.src.trim().length > 0)
          .slice(0, maxImages ?? 30)
          .map((i) => ({ alt: i.alt, src: i.src.trim() }));
      }

      const fullText = contentText ?? '';
      const truncated = fullText.length > (returnTextMaxChars ?? 12000);
      const returnedText = truncated
        ? fullText.slice(0, returnTextMaxChars ?? 12000)
        : fullText;

      let fullTextPath: string | null = null;
      if (saveFullText) {
        fullTextPath = await saveTextToFile(fullText, outputPath);
      }

      if (!returnedText.trim()) warnings.push('未提取到有效正文');

      const result: AnalyzeWebPageResult = {
        url,
        finalUrl,
        fetchedAt,
        title,
        metaDescription,
        lang,
        canonical,
        content: {
          text: returnedText,
          truncated,
          fullTextPath,
        },
        outline,
        links,
        images,
        stats: {
          chars: returnedText.length,
          words: countWords(returnedText),
        },
        warnings,
        ...(httpMeta ? { http: httpMeta } : {}),
      };

      return result;
    } catch (error) {
      if (error instanceof Error) {
        return `网页分析失败: ${error.message}`;
      }
      return `网页分析失败: ${String(error)}`;
    }
  },
};
