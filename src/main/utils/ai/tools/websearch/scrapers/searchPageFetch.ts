/**
 * 搜索结果页抓取
 * 静态 HTTP 优先，命中反爬墙或请求失败时走 JS 渲染兜底
 */
import { getText } from '../providers/http';
import { fetchHtmlWithJsFallback } from '../jsFallbackCore';
import { renderHtmlWithBrowser } from '../jsRenderHost';

// 搜索页抓取参数
export interface SearchPageRequest {
  // 附加请求头
  headers?: Record<string, string>;
  // 调用方取消信号
  signal?: AbortSignal;
  // 硬超时（毫秒）
  timeoutMs: number;
}

// 抓取搜索页 HTML（JS 兜底失败时抛出静态抓取错误）
export async function fetchSearchPage(url: string, request: SearchPageRequest): Promise<string> {
  const outcome = await fetchHtmlWithJsFallback({
    url,
    timeoutMs: request.timeoutMs,
    signal: request.signal,
    fetchStatic: async () => ({
      status: 200,
      html: await getText(url, {
        headers: request.headers,
        signal: request.signal,
        timeoutMs: request.timeoutMs,
      }),
      url,
    }),
    renderJs: renderHtmlWithBrowser,
  });
  return outcome.page.html;
}
