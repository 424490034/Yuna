/**
 * ChannelAttachmentFetcher — 附件下载传输层
 *
 * 负责 http/https 校验、超时、重定向上限与响应体大小限制；
 * 不关心业务附件类型，只返回字节、MIME 与最终地址。
 */

// info 下载输入
export interface ChannelAttachmentFetchInput {
  // info 下载地址
  url: string;
  // info 鉴权头
  headers?: Record<string, string>;
}

// info 下载结果
export interface ChannelAttachmentFetchResult {
  // info 文件字节
  buffer: Buffer;
  // info 响应 MIME
  mimeType: string;
  // info 最终地址
  finalUrl: string;
}

// info 下载依赖
export interface ChannelAttachmentFetcherDeps {
  // info 下载实现
  fetchImpl?: typeof fetch;
  // info 超时时间（毫秒）
  timeoutMs?: number;
  // info 大小上限（字节）
  maxBytes?: number;
  // info 最大重定向次数
  maxRedirects?: number;
}

// info 默认超时 15 秒
const DEFAULT_TIMEOUT_MS = 15_000;
// info 默认大小上限 20MB
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
// info 默认最大重定向次数
const DEFAULT_MAX_REDIRECTS = 3;

// info 是否为重定向状态码
function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

// info 校验 URL 协议
function assertHttpUrl(url: string): void {
  const protocol = new URL(url).protocol;
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('仅支持 http/https 附件地址');
  }
}

// info 归一化 MIME
function normalizeMime(value: string | null | undefined): string {
  return (value ?? '').split(';')[0].trim().toLowerCase();
}

/**
 * info 附件下载器
 */
export class ChannelAttachmentFetcher {
  // info 下载实现
  private readonly fetchImpl: typeof fetch;
  // info 超时时间
  private readonly timeoutMs: number;
  // info 大小上限
  private readonly maxBytes: number;
  // info 最大重定向次数
  private readonly maxRedirects: number;

  constructor(deps: ChannelAttachmentFetcherDeps = {}) {
    this.fetchImpl = deps.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = Math.max(1, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    this.maxBytes = Math.max(1, deps.maxBytes ?? DEFAULT_MAX_BYTES);
    this.maxRedirects = Math.max(0, deps.maxRedirects ?? DEFAULT_MAX_REDIRECTS);
  }

  // info 下载附件：超时 / 重定向 / 大小限制
  async download(input: ChannelAttachmentFetchInput): Promise<ChannelAttachmentFetchResult> {
    assertHttpUrl(input.url);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('附件下载超时'));
      }, this.timeoutMs);
    });
    try {
      return await Promise.race([
        this.performDownload(input, controller.signal),
        timeout,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // info 执行实际下载循环
  private async performDownload(
    input: ChannelAttachmentFetchInput,
    signal: AbortSignal,
  ): Promise<ChannelAttachmentFetchResult> {
    let currentUrl = input.url;
    for (let hop = 0; ; hop += 1) {
      assertHttpUrl(currentUrl);
      const response = await this.fetchImpl(currentUrl, {
        method: 'GET',
        headers: input.headers,
        redirect: 'manual',
        signal,
      });

      if (isRedirect(response.status)) {
        if (hop >= this.maxRedirects) throw new Error('重定向次数超限');
        const location = response.headers.get('location');
        if (!location) throw new Error('重定向缺少 location');
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (!response.ok) {
        throw new Error(`附件下载失败: HTTP ${response.status}`);
      }
      const buffer = await this.readBody(response);
      const mimeType = normalizeMime(response.headers.get('content-type'));
      return { buffer, mimeType, finalUrl: currentUrl };
    }
  }

  // info 读取响应体并执行大小限制
  private async readBody(response: Response): Promise<Buffer> {
    const lengthHeader = response.headers.get('content-length');
    if (lengthHeader) {
      const length = Number(lengthHeader);
      if (Number.isFinite(length) && length > this.maxBytes) {
        throw new Error('附件超过大小上限');
      }
    }

    if (!response.body) {
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0) throw new Error('附件内容为空');
      if (buffer.length > this.maxBytes) throw new Error('附件超过大小上限');
      return buffer;
    }

    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > this.maxBytes) {
          await reader.cancel();
          throw new Error('附件超过大小上限');
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    if (total === 0) throw new Error('附件内容为空');
    return Buffer.concat(chunks, total);
  }
}
