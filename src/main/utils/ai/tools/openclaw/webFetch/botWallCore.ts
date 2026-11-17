/**
 * 反爬墙识别：根据状态码、响应头与标题/正文特征判定挑战页或验证码页
 */
import {
  blockedResult,
  isChallengeTitle,
  noWall,
  type BotWallInput,
  type BotWallKind,
  type BotWallResult,
} from './botWallShared';

export type { BotWallInput, BotWallKind, BotWallResult };
export type { RenderedWallInput } from './botWallShared';
export { detectRenderedWall } from './renderedWallCore';

// 状态码可判定为拒绝访问的集合
const BLOCKED_STATUSES = new Set([403, 429, 503, 999]);

// 挑战页体积上限，超过则不做表单扫描
const CHALLENGE_PAGE_MAX_CHARS = 64 * 1024;

// 2xx 挑战页正文可见文本上限，超过视为正常文章
const CHALLENGE_VISIBLE_TEXT_MAX_CHARS = 1024;

// 挑战脚本专用特征，避免通用短语误判
const CHALLENGE_SCRIPT_MARKERS = ['challenge-platform', '__cf_chl', 'cf_chl_'];

// 正文供应商特征
const VENDOR_MARKERS: Array<{ marker: string; vendor: string }> = [
  { marker: '_cf_chl_opt', vendor: 'Cloudflare' },
  { marker: 'cf-chl', vendor: 'Cloudflare' },
  { marker: 'cf_chl_opt', vendor: 'Cloudflare' },
  { marker: 'captcha-delivery.com', vendor: 'DataDome' },
  { marker: 'px-captcha', vendor: 'PerimeterX' },
  { marker: '_incapsula_resource', vendor: 'Imperva' },
  { marker: 'awswaf', vendor: 'AWS WAF' },
  { marker: 'ddos-guard', vendor: 'DDoS-Guard' },
  { marker: 'sucuri', vendor: 'Sucuri' },
];

// 获取大小写不敏感的响应头
function readHeader(
  headers: Record<string, string | null | undefined> | undefined,
  name: string,
): string | undefined {
  if (!headers) {
    return undefined;
  }
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && value) {
      return value;
    }
  }
  return undefined;
}

// 判断响应是否为 HTML
function isHtmlResponse(contentType: string | null | undefined, body: string): boolean {
  const type = (contentType ?? '').toLowerCase();
  if (type.includes('html')) {
    return true;
  }
  const head = body.trimStart().slice(0, 64).toLowerCase();
  return (
    head.startsWith('<!doctype') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    head.startsWith('<body')
  );
}

// 获取页面标题纯文本
export function extractHtmlTitle(html: string): string | undefined {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!match) {
    return undefined;
  }
  const text = match[1]
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || undefined;
}

// 计算可见文本长度
function visibleTextLength(html: string): number {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length;
}

// 判断页面是否含 js_challenge 表单
function hasChallengeForm(html: string): boolean {
  if (html.length > CHALLENGE_PAGE_MAX_CHARS) {
    return false;
  }
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<template\b[\s\S]*?<\/template>/gi, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');
  return /<input\b[^>]*\bname\s*=\s*["']?js_challenge["']?/i.test(cleaned);
}

// 按正文特征识别供应商
function detectVendor(body: string): string | undefined {
  const lower = body.toLowerCase();
  const hit = VENDOR_MARKERS.find((item) => lower.includes(item.marker));
  return hit?.vendor;
}

// 判断正文是否含挑战专用信号（脚本特征或验证码资源）
function hasChallengeSignal(body: string): boolean {
  const lower = body.toLowerCase();
  if (VENDOR_MARKERS.some((item) => lower.includes(item.marker))) {
    return true;
  }
  return CHALLENGE_SCRIPT_MARKERS.some((marker) => lower.includes(marker));
}

// 解析 Retry-After 为有界毫秒数
function parseRetryAfterMs(value: string | undefined): number {
  if (!value) {
    return 1000;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return Math.min(Math.max(seconds, 0) * 1000, 10_000);
  }
  const date = Date.parse(value);
  if (!Number.isNaN(date)) {
    return Math.min(Math.max(date - Date.now(), 0), 10_000);
  }
  return 1000;
}

// 识别响应是否为反爬墙
export function detectBotWall(input: BotWallInput): BotWallResult {
  const body = input.body ?? '';
  if (!isHtmlResponse(input.contentType, body)) {
    return noWall();
  }

  // 响应头直接宣告挑战页时优先命中
  const mitigated = readHeader(input.headers, 'cf-mitigated');
  if (mitigated?.toLowerCase() === 'challenge') {
    return blockedResult({
      kind: 'challenge',
      vendor: 'Cloudflare',
      reason: 'cf-mitigated',
    });
  }

  // 真实挑战表单不受状态码限制
  if (hasChallengeForm(body)) {
    return blockedResult({
      kind: 'challenge',
      vendor: 'JavaScript challenge',
      reason: 'js-challenge',
    });
  }

  const ok = input.status >= 200 && input.status < 300;
  const title = extractHtmlTitle(body);

  if (ok) {
    // 2xx 必须同时具备标题特征、短正文和挑战专用信号，避免误伤正常文章
    if (
      isChallengeTitle(title) &&
      visibleTextLength(body) <= CHALLENGE_VISIBLE_TEXT_MAX_CHARS &&
      hasChallengeSignal(body)
    ) {
      return blockedResult({
        kind: 'challenge',
        vendor: detectVendor(body),
        reason: `title:${title?.toLowerCase() ?? ''}`,
      });
    }
    return noWall();
  }

  if (!BLOCKED_STATUSES.has(input.status)) {
    return noWall();
  }

  const vendor = detectVendor(body);
  const retryAfterMs =
    input.status === 429 || input.status === 503
      ? parseRetryAfterMs(readHeader(input.headers, 'retry-after'))
      : undefined;
  const kind: BotWallKind =
    input.status === 429
      ? 'rate_limit'
      : input.status === 403 || input.status === 999
        ? 'forbidden'
        : 'http_error';

  if (vendor) {
    return blockedResult({
      kind,
      vendor,
      reason: `vendor:${vendor.toLowerCase()}`,
      retryAfterMs,
    });
  }
  if (isChallengeTitle(title)) {
    return blockedResult({
      kind,
      reason: `title:${title?.toLowerCase() ?? ''}`,
      retryAfterMs,
    });
  }
  return blockedResult({
    kind,
    reason: `http:${input.status}`,
    retryAfterMs,
  });
}
