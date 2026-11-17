/**
 * streamingHtmlDecode — 流式读取响应字节并解码的辅助函数
 */
import { decodeResponseBody, resolveBodyCharset } from '../utils/webCharsetCore';
import type { StreamingHtmlExtractor, StreamingHtmlReadResult } from './streamingHtmlTypes';

/** 按声明字符集创建流式解码器，未知标签回退 UTF-8 */
export function createDecoder(charset?: string): TextDecoder {
  if (charset && !/^utf-?8$/i.test(charset)) {
    try {
      return new TextDecoder(charset, { fatal: false });
    } catch {
      // 未知/不支持的字符集回退 UTF-8
    }
  }
  return new TextDecoder('utf-8', { fatal: false });
}

/** 依据响应头与首段字节（含 meta 嗅探）创建解码器 */
export function resolveDecoder(bytes: Uint8Array, contentType: string | null): TextDecoder {
  return createDecoder(resolveBodyCharset(bytes, contentType));
}

/** 合并已保留的原始字节块 */
export function joinBytes(chunks: Uint8Array[]): Uint8Array {
  // 字节总长度
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.byteLength;
  }
  // 合并后的字节
  const merged = new Uint8Array(total);
  // 写入偏移
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/** 在截止时间前读取下一块，超时返回 timeout 标记 */
export async function readNext(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  deadlineAt: number,
  now: () => number,
): Promise<Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>['read']>> | 'timeout'> {
  // 剩余可用时间
  const remaining = deadlineAt - now();
  if (remaining <= 0) {
    return 'timeout';
  }
  // 超时定时器
  let timer: ReturnType<typeof setTimeout> | undefined;
  // 超时哨兵
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), remaining);
  });
  try {
    return await Promise.race([reader.read(), timeout]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/** 无流式响应体时一次性读取并判定是否回退 */
export async function readWholeBody(input: {
  response: Response;
  contentType: string | null;
  extractor: StreamingHtmlExtractor;
}): Promise<StreamingHtmlReadResult> {
  // 一次性读取的原始字节
  let bytes = new Uint8Array(0);
  try {
    bytes = new Uint8Array(await input.response.arrayBuffer());
  } catch {
    // 读取失败按空正文处理，交由上层回退
  }
  // 完整解码后的 HTML
  const html = decodeResponseBody(bytes, input.contentType);
  input.extractor.feed(html);
  // 提取结果
  const result = input.extractor.finish();
  // 是否可直接使用正文
  const usable = !result.failed && Boolean(result.text.trim());
  return {
    mode: usable ? 'stream' : 'fallback',
    text: usable ? result.text : '',
    title: result.title,
    rawHtml: html,
    truncated: result.truncated,
    timedOut: result.timedOut,
    reason: usable ? undefined : (result.reason ?? 'empty'),
    bytesRead: bytes.byteLength,
  };
}
