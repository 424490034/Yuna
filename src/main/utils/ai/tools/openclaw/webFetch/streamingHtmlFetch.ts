/**
 * streamingHtmlFetch — 把响应字节流接入流式 HTML 正文提取
 *
 * 边读边提取正文并保留有界原始字节；流式提取失败或为空时返回回退标记，
 * 由调用方用原始 HTML 走现有 readability / reader 链整页解析。
 */
import { CHARSET_SNIFF_BYTES, decodeResponseBody } from '../utils/webCharsetCore';
import { createStreamingHtmlExtractor } from './streamingHtmlCore';
import { joinBytes, readNext, readWholeBody, resolveDecoder } from './streamingHtmlDecode';
import type {
  StreamingHtmlExtractor,
  StreamingHtmlExtractResult,
  StreamingHtmlLimits,
  StreamingHtmlReadLimits,
  StreamingHtmlReadResult,
} from './streamingHtmlTypes';

export type { StreamingHtmlReadLimits, StreamingHtmlReadResult } from './streamingHtmlTypes';

/** 流式读取依赖，测试时可注入桩 */
export interface StreamingHtmlReadDeps {
  /** 时钟注入 */
  now?: () => number;
  /** 提取器工厂注入 */
  createExtractor?: (limits: StreamingHtmlLimits) => StreamingHtmlExtractor;
}

/** 流式读取入参 */
export interface StreamingHtmlReadParams {
  /** HTTP 响应 */
  response: Response;
  /** 响应内容类型 */
  contentType: string | null;
  /** 覆盖默认上限 */
  limits?: Partial<StreamingHtmlReadLimits>;
  /** 原始字节达到保留上限后立即停止读取（默认 false 保持整页提取语义） */
  stopWhenRawFull?: boolean;
  /** 测试依赖 */
  deps?: StreamingHtmlReadDeps;
}

/** 默认上限：正文 10 万字符、原始 512KB、15 秒 */
export const DEFAULT_STREAMING_HTML_LIMITS: StreamingHtmlReadLimits = {
  maxChars: 100_000,
  maxBytes: 512 * 1024,
  maxDurationMs: 15_000,
};

/** 合并默认上限 */
function resolveLimits(input?: Partial<StreamingHtmlReadLimits>): StreamingHtmlReadLimits {
  return {
    maxChars: Math.max(1, Math.floor(input?.maxChars ?? DEFAULT_STREAMING_HTML_LIMITS.maxChars)),
    maxBytes: Math.max(1, Math.floor(input?.maxBytes ?? DEFAULT_STREAMING_HTML_LIMITS.maxBytes)),
    maxDurationMs: Math.max(
      1,
      Math.floor(input?.maxDurationMs ?? DEFAULT_STREAMING_HTML_LIMITS.maxDurationMs),
    ),
  };
}

/** 读取响应流并增量提取正文 */
export async function readHtmlStreaming(
  params: StreamingHtmlReadParams,
): Promise<StreamingHtmlReadResult> {
  // 实际生效的上限
  const limits = resolveLimits(params.limits);
  // 时钟函数
  const now = params.deps?.now ?? Date.now;
  // 提取器工厂
  const createExtractor =
    params.deps?.createExtractor ??
    ((extractorLimits: StreamingHtmlLimits) => createStreamingHtmlExtractor(extractorLimits));
  // 增量提取器
  const extractor = createExtractor({
    maxChars: limits.maxChars,
    maxDurationMs: limits.maxDurationMs,
  });

  // 响应正文流
  const body = params.response.body;
  if (!body || typeof body.getReader !== 'function') {
    return readWholeBody({
      response: params.response,
      contentType: params.contentType,
      extractor,
    });
  }

  // 流读取器
  const reader = body.getReader();
  // 待字符集嗅探的首段字节块
  const sniffChunks: Uint8Array[] = [];
  // 待嗅探字节数
  let sniffBytes = 0;
  // 流式解码器，拿到首段字节后按响应头与 meta 创建
  let decoder: TextDecoder | undefined;
  // 读取截止时间
  const deadlineAt = now() + limits.maxDurationMs;
  // 已保留的原始字节块
  const rawChunks: Uint8Array[] = [];
  // 已保留的原始字节数
  let rawBytes = 0;
  // 原始字节是否被截断
  let rawTruncated = false;
  // 已读取字节数
  let bytesRead = 0;
  // 是否超时
  let timedOut = false;
  // 读取失败原因
  let readError: string | undefined;

  try {
    for (;;) {
      if (extractor.stopped) {
        break;
      }
      // 有界读取：原始字节已满即停止拉流并取消连接
      if (params.stopWhenRawFull && rawBytes >= limits.maxBytes) {
        rawTruncated = true;
        break;
      }
      // 下一块读取结果
      const item = await readNext(reader, deadlineAt, now);
      if (item === 'timeout') {
        timedOut = true;
        break;
      }
      if (item.done) {
        break;
      }
      // 当前字节块
      const value = item.value;
      if (!value || value.byteLength === 0) {
        continue;
      }
      bytesRead += value.byteLength;
      if (rawBytes < limits.maxBytes) {
        // 剩余可保留字节
        const remaining = limits.maxBytes - rawBytes;
        // 本次可保留部分
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        rawChunks.push(slice.slice());
        rawBytes += slice.byteLength;
        if (slice.byteLength < value.byteLength) {
          rawTruncated = true;
        }
      } else {
        rawTruncated = true;
      }
      if (decoder) {
        extractor.feed(decoder.decode(value, { stream: true }));
        continue;
      }
      sniffChunks.push(value);
      sniffBytes += value.byteLength;
      if (sniffBytes < CHARSET_SNIFF_BYTES) {
        continue;
      }
      // 首段字节足够嗅探字符集后一次性解码
      const sniffed = joinBytes(sniffChunks);
      sniffChunks.length = 0;
      decoder = resolveDecoder(sniffed, params.contentType);
      extractor.feed(decoder.decode(sniffed, { stream: true }));
    }
    if (!decoder && sniffChunks.length > 0) {
      // 页面不足嗅探窗口时在结束时按已读字节解码
      const sniffed = joinBytes(sniffChunks);
      sniffChunks.length = 0;
      decoder = resolveDecoder(sniffed, params.contentType);
      extractor.feed(decoder.decode(sniffed, { stream: true }));
    }
    if (decoder && !extractor.stopped) {
      // 解码器尾块
      const tail = decoder.decode();
      if (tail) {
        extractor.feed(tail);
      }
    }
  } catch (error) {
    readError = error instanceof Error ? error.message : String(error);
  } finally {
    try {
      await reader.cancel();
    } catch {
      // 取消失败忽略
    }
    try {
      reader.releaseLock();
    } catch {
      // 释放失败忽略
    }
  }

  // 提取结果
  const result: StreamingHtmlExtractResult = extractor.finish();
  // 有界原始 HTML
  const rawHtml =
    rawChunks.length > 0 ? decodeResponseBody(joinBytes(rawChunks), params.contentType) : '';
  // 是否可直接使用正文
  const usable = !readError && !result.failed && Boolean(result.text.trim());
  return {
    mode: usable ? 'stream' : 'fallback',
    text: usable ? result.text : '',
    title: result.title,
    rawHtml,
    truncated: result.truncated || rawTruncated,
    rawTruncated,
    timedOut: timedOut || result.timedOut,
    reason: usable ? undefined : (readError ?? result.reason ?? 'empty'),
    bytesRead,
  };
}
