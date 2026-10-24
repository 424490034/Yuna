/**
 * 假 provider 流式响应夹具
 *
 * 口径：
 * - 用纯内存 SSE 文本模拟 provider 流，不依赖真实账号与网络；
 * - 提供脚本化 fetch（按序返回响应并记录请求），供压缩/流式解析等契约测试复用；
 * - 事件体按 Anthropic / Responses 通用结构拼装，避免夹具绑定单一厂商。
 */

/** 记录的请求 */
export interface FakeProviderRequest {
  /** 请求地址 */
  url: string;
  /** 请求方法 */
  method: string;
  /** 请求头 */
  headers: Record<string, string>;
  /** 请求体文本 */
  body: string;
}

/** 单个 SSE 事件 */
export interface FakeSseEvent {
  /** 事件名（可选，缺省仅 data 行） */
  event?: string;
  /** 事件数据（对象转 JSON，字符串原样） */
  data: unknown;
}

/** 脚本化响应 */
export interface FakeProviderResponse {
  /** HTTP 状态码（缺省 200） */
  status?: number;
  /** SSE 事件序列（与 text 二选一） */
  events?: readonly FakeSseEvent[];
  /** 直接返回的响应体文本（与 events 二选一） */
  text?: string;
  /** 响应前延迟（毫秒） */
  delayMs?: number;
  /** 是否直接抛网络错误 */
  networkError?: boolean;
}

/** 夹具响应（结构兼容 fetch Response 常用字段） */
export interface FakeProviderFetchResponse {
  /** 是否 2xx */
  ok: boolean;
  /** 状态码 */
  status: number;
  /** 响应头 */
  headers: Record<string, string>;
  /** 响应体流 */
  body: ReadableStream<Uint8Array>;
  /** 响应体文本 */
  text(): Promise<string>;
}

/** 请求实现（结构兼容全局 fetch） */
export type FakeProviderFetchImpl = (
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<FakeProviderFetchResponse>;

/** 拼装单帧 SSE 文本 */
export function sseFrame(event: FakeSseEvent): string {
  const data = typeof event.data === 'string' ? event.data : JSON.stringify(event.data);
  const lines: string[] = [];
  if (event.event) {
    lines.push(`event: ${event.event}`);
  }
  lines.push(`data: ${data}`);
  return `${lines.join('\n')}\n\n`;
}

/** 拼装多帧 SSE 文本 */
export function buildSseText(events: readonly FakeSseEvent[]): string {
  return events.map((event) => sseFrame(event)).join('');
}

/** 按块切分文本为字节流 */
export function createSseStream(text: string, chunkSize = 16): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= text.length) {
        controller.close();
        return;
      }
      const next = text.slice(offset, offset + Math.max(1, chunkSize));
      offset += next.length;
      controller.enqueue(encoder.encode(next));
    },
  });
}

/** 读取字节流全文 */
export async function readStreamText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** 由脚本项构造响应 */
function buildResponse(script: FakeProviderResponse): FakeProviderFetchResponse {
  const text = script.text ?? buildSseText(script.events ?? []);
  const status = script.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { 'content-type': 'text/event-stream' },
    body: createSseStream(text),
    text: async () => text,
  };
}

/**
 * 创建脚本化 fetch
 *
 * @param script 响应脚本（按序消费，用尽后抛错）
 * @returns 请求实现与请求记录
 */
export function createScriptedFetch(script: readonly FakeProviderResponse[]): {
  fetchImpl: FakeProviderFetchImpl;
  requests: FakeProviderRequest[];
} {
  const queue = [...script];
  const requests: FakeProviderRequest[] = [];
  const fetchImpl: FakeProviderFetchImpl = async (url, init) => {
    requests.push({
      url,
      method: init.method ?? 'GET',
      headers: init.headers ?? {},
      body: init.body ?? '',
    });
    const next = queue.shift();
    if (!next) {
      throw new Error('脚本化响应已耗尽');
    }
    if (next.delayMs) {
      await new Promise<void>((resolve) => setTimeout(resolve, next.delayMs));
    }
    if (next.networkError) {
      throw new Error('模拟网络错误');
    }
    if (init.signal?.aborted) {
      throw new Error('请求已取消');
    }
    return buildResponse(next);
  };
  return { fetchImpl, requests };
}
