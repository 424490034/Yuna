import { BaseWebSearchProvider } from '../base/BaseProvider';
import type {
  WebSearchProvider,
  WebSearchResponse,
  WebSearchResult,
  WebSearchExecutionConfig,
  WebSearchCapability,
  WebSearchCheckProviderResponse,
} from '../../../../_shared/webSearchTypes';
import { extractReadableContent } from '../../../utils/webFetchUtils';
import { decodeResponseBody } from '../../../utils/webCharsetCore';
import { readHtmlStreaming } from '../../../webFetch/streamingHtmlFetch';

/**
 * Fetch Provider - 使用 linkedom + Readability 本地解析网页
 * 通过 HTTP 请求获取网页内容，使用 linkedom + Readability 提取正文，
 * 最后转换为 Markdown 格式
 */

/** 抓取响应体字节上限（200KB，超出即截断） */
const FETCH_MAX_BYTES = 200 * 1024;

/** 流式正文提取上限：正文 10 万字符、原始 200KB、15 秒 */
const STREAMING_HTML_LIMITS = {
  maxChars: 100_000,
  maxBytes: FETCH_MAX_BYTES,
  maxDurationMs: 15_000,
};

/** 流式读取响应体（达到字节上限即截断并取消连接，防大文件全量缓冲内存膨胀） */
async function readBodyWithLimit(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    return decodeResponseBody(new Uint8Array(await response.arrayBuffer()), response.headers.get('content-type'));
  }
  const contentType = response.headers.get('content-type');
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    received += value.byteLength;
    if (received >= maxBytes) {
      void reader.cancel().catch(() => undefined);
      break;
    }
  }
  // info 先按字节聚合再按声明字符集解码，避免非 UTF-8 页面乱码
  const joined = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).subarray(0, maxBytes);
  return decodeResponseBody(joined, contentType);
}

export class FetchProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /**
   * 抓取 URL 内容
   * @param input - 目标 URL
   * @param config - 搜索执行配置
   * @param httpOptions - HTTP 请求选项
   * @returns 搜索响应
   */
  async fetchUrls(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `fetchUrls: url="${input}"`);

    try {
      const result = await this.fetchAndParseUrl(input, httpOptions);
      return {
        providerId: this.providerConfig.id,
        capability: 'fetchUrls',
        inputs: [input],
        results: [result],
      };
    } catch (error) {
      this.log('error', `fetchUrls failed for ${input}: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  /**
   * 验证连接
   * @param _capability - 需要检查的能力
   * @returns 验证结果（Fetch Provider 不需要 API Key，始终有效）
   */
  async checkProvider(_capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse> {
    return { valid: true };
  }

  /**
   * 抓取并解析单个 URL
   * 流程：规范化 URL → HTTP 请求 → HTML 流式提取正文（失败回退整页 Readability）→ 返回文本
   * @param url - 目标 URL
   * @param httpOptions - HTTP 请求选项
   * @returns 解析结果
   */
  private async fetchAndParseUrl(url: string, httpOptions?: RequestInit): Promise<WebSearchResult> {
    // 1. 规范化 URL
    let normalizedUrl = url.trim();
    if (!normalizedUrl.startsWith('http://') && !normalizedUrl.startsWith('https://')) {
      normalizedUrl = 'https://' + normalizedUrl;
    }

    // 2. HTTP 请求
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch(normalizedUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        signal: controller.signal,
        ...httpOptions,
      });

      if (!response.ok) {
        throw new Error(`HTTP error: ${response.status} ${response.statusText}`);
      }

      // info HTML/XML 优先流式提取正文，失败时回退整页 readability 解析
      const contentType = response.headers.get('content-type');
      let extracted: { text: string; title?: string } | null;
      if (!contentType || /html|xml/i.test(contentType)) {
        const streamed = await readHtmlStreaming({
          response,
          contentType,
          limits: STREAMING_HTML_LIMITS,
        });
        extracted =
          streamed.mode === 'stream'
            ? { text: streamed.text, title: streamed.title }
            : await extractReadableContent({
                html: streamed.rawHtml,
                url: normalizedUrl,
                extractMode: 'markdown',
              });
      } else {
        // info 非 HTML 响应保持原有 200KB 上限读取与整页解析
        const html = await readBodyWithLimit(response, FETCH_MAX_BYTES);
        extracted = await extractReadableContent({
          html,
          url: normalizedUrl,
          extractMode: 'markdown',
        });
      }

      if (!extracted) {
        throw new Error('无法解析网页内容');
      }

      return {
        title: extracted.title || normalizedUrl,
        url: normalizedUrl,
        content: extracted.text,
        sourceInput: url,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
