/**
 * JS 门兜底核心
 * 静态抓取失败或命中反爬墙时切换 JS 渲染，渲染失败回退静态结果
 */

// 静态抓取页面
export interface StaticPage {
  // HTTP 状态码
  status: number;
  // 页面 HTML
  html: string;
  // 最终 URL（跟随跳转后）
  url: string;
}

// JS 渲染请求
export interface JsRenderRequest {
  // 目标 URL
  url: string;
  // 渲染超时（毫秒）
  timeoutMs: number;
  // 调用方取消信号
  signal?: AbortSignal;
}

// JS 页面渲染器
export type JsPageRenderer = (request: JsRenderRequest) => Promise<StaticPage | null>;

// 反爬墙与 JS 外壳特征
const BLOCKED_PATTERNS: ReadonlyArray<RegExp> = [
  /enable javascript/i,
  /just a moment/i,
  /checking your browser/i,
  /cf-challenge/i,
  /captcha/i,
  /access denied/i,
];

// 可用于解析的最小 HTML 长度
const MIN_USABLE_HTML = 512;

// 判断静态页是否应升级为 JS 渲染
export function shouldRenderWithJavaScript(page: StaticPage): boolean {
  if (page.status < 200 || page.status >= 400) return true;
  const html = page.html.trim();
  if (html.length < MIN_USABLE_HTML) return true;
  const head = html.slice(0, 4096);
  return BLOCKED_PATTERNS.some((pattern) => pattern.test(head));
}

// JS 兜底输入
export interface JsFallbackInput {
  // 目标 URL
  url: string;
  // 渲染超时（毫秒）
  timeoutMs: number;
  // 调用方取消信号
  signal?: AbortSignal;
  // 静态抓取函数
  fetchStatic: () => Promise<StaticPage>;
  // JS 渲染函数
  renderJs: JsPageRenderer;
  // 是否升级 JS 渲染（缺省按反爬墙特征判断）
  shouldFallback?: (page: StaticPage) => boolean;
}

// JS 兜底结果
export interface JsFallbackOutcome {
  // 最终页面
  page: StaticPage;
  // 结果来源
  via: 'static' | 'js';
}

// 执行抓取：静态优先，必要时 JS 渲染，渲染失败回退静态
export async function fetchHtmlWithJsFallback(input: JsFallbackInput): Promise<JsFallbackOutcome> {
  // 静态抓取页面
  let staticPage: StaticPage | undefined;
  // 静态抓取异常
  let staticError: unknown;
  try {
    staticPage = await input.fetchStatic();
  } catch (error) {
    staticError = error;
  }

  const shouldFallback = input.shouldFallback ?? shouldRenderWithJavaScript;
  if (staticPage && !shouldFallback(staticPage)) {
    return { page: staticPage, via: 'static' };
  }

  try {
    const rendered = await input.renderJs({
      url: input.url,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    if (rendered && rendered.html.trim().length > 0) {
      return { page: rendered, via: 'js' };
    }
  } catch {
    // 渲染失败不阻断，继续回退静态结果
  }

  if (staticPage) {
    return { page: staticPage, via: 'static' };
  }
  throw staticError instanceof Error ? staticError : new Error(String(staticError ?? '静态抓取失败'));
}
