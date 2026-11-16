/**
 * googleContinuationFetch — Gemini 分段长解码传输续接
 *
 * 在 fetch 层接管 Gemini 流式响应：识别携带令牌的 CONTINUATION 终态，
 * 同请求体追加令牌续段并拼成一条 SSE 流，下游按单次生成消费。
 * 非流式请求、非 SSE 响应与解析失败的请求体一律原样透传。
 */

import {
  formatSseFrame,
  inspectGoogleContinuationFrame,
  SseFramer,
  withGoogleContinuationToken,
  type SseFrame,
} from './googleContinuationCore';

/** 默认续段上限（防御异常令牌导致的无限续段） */
export const GOOGLE_CONTINUATION_MAX_SEGMENTS = 8;

/** 续段传输包装选项 */
export interface GoogleContinuationFetchOptions {
  /** 被包装的底层 fetch（重试 / OAuth 信封 / 请求体整形等） */
  baseFetch?: typeof fetch;
  /** 续段上限（缺省 8 段） */
  maxSegments?: number;
}

/** 判定普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解析请求 URL 字符串 */
function resolveRequestUrl(input: string | URL | Request): string | undefined {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return typeof input === 'object' && typeof input.url === 'string' ? input.url : undefined;
}

/** 解析 JSON 请求体（非字符串或非对象返回 undefined） */
function parseRequestBody(body: BodyInit | null | undefined): Record<string, unknown> | undefined {
  if (typeof body !== 'string') {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(body);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** 续段中继入参 */
interface GoogleContinuationRelayOptions {
  /** 首段响应体 */
  firstBody: ReadableStream<Uint8Array>;
  /** 原始请求入参 */
  input: string | URL | Request;
  /** 原始请求配置 */
  init: RequestInit | undefined;
  /** 原始请求体（解析后的对象） */
  requestBody: Record<string, unknown>;
  /** 底层 fetch */
  baseFetch: typeof fetch;
  /** 续段上限 */
  maxSegments: number;
}

/**
 * 把首段响应与后续续段拼成单条 SSE 流。
 *
 * @param options 中继入参
 * @returns 拼接后的 SSE 字节流
 */
function relayGoogleContinuations(
  options: GoogleContinuationRelayOptions,
): ReadableStream<Uint8Array> {
  const { firstBody, input, init, requestBody, baseFetch, maxSegments } = options;
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let framer = new SseFramer();
  let pendingToken: string | undefined;
  let segments = 1;

  /** 处理单帧：续段帧记录令牌并清除终态，其余原样转发 */
  const emitFrame = (
    frame: SseFrame,
    controller: TransformStreamDefaultController<Uint8Array>,
  ): void => {
    const decision = inspectGoogleContinuationFrame(frame.data);
    if (decision.token) {
      pendingToken = decision.token;
    }
    controller.enqueue(encoder.encode(formatSseFrame({ ...frame, data: decision.data })));
  };

  return firstBody.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        for (const frame of framer.push(decoder.decode(chunk, { stream: true }))) {
          emitFrame(frame, controller);
        }
      },
      async flush(controller) {
        // info 冲刷解码器残留字节，避免多字节字符跨块丢失
        for (const frame of framer.push(decoder.decode())) {
          emitFrame(frame, controller);
        }
        for (const frame of framer.flush()) {
          emitFrame(frame, controller);
        }
        // info 逐段续接：同请求体追加令牌重发，直到不再返回续段令牌
        while (pendingToken !== undefined) {
          const token = pendingToken;
          pendingToken = undefined;
          segments += 1;
          if (segments > maxSegments) {
            throw new Error(`Gemini 续段次数超过上限（${maxSegments} 段）`);
          }
          const response = await baseFetch(input, {
            ...init,
            body: JSON.stringify(withGoogleContinuationToken(requestBody, token)),
          });
          const resumeContentType = (response.headers.get('content-type') ?? '').toLowerCase();
          if (!response.ok || !response.body || !resumeContentType.includes('text/event-stream')) {
            throw new Error(`Gemini 续段请求失败：HTTP ${response.status}`);
          }
          framer = new SseFramer();
          const reader = response.body.getReader();
          try {
            let reading = true;
            while (reading) {
              const { done, value } = await reader.read();
              if (done) {
                reading = false;
                continue;
              }
              for (const frame of framer.push(decoder.decode(value, { stream: true }))) {
                emitFrame(frame, controller);
              }
            }
          } finally {
            reader.releaseLock();
          }
          for (const frame of framer.push(decoder.decode())) {
            emitFrame(frame, controller);
          }
          for (const frame of framer.flush()) {
            emitFrame(frame, controller);
          }
        }
      },
    }),
  );
}

/**
 * 构造 Gemini 续段 fetch：流式 SSE 响应自动续段并拼接，其余请求透传。
 *
 * @param options 续段包装选项
 * @returns 包装后的 fetch
 */
export function createGoogleContinuationFetch(
  options: GoogleContinuationFetchOptions = {},
): typeof fetch {
  const baseFetch = options.baseFetch ?? fetch;
  const requestedSegments = options.maxSegments ?? GOOGLE_CONTINUATION_MAX_SEGMENTS;
  // info 非法上限回退默认值，避免 NaN 让续段失去边界
  const maxSegments = Number.isFinite(requestedSegments)
    ? Math.max(1, Math.floor(requestedSegments))
    : GOOGLE_CONTINUATION_MAX_SEGMENTS;

  return (async (
    input: string | URL | globalThis.Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = resolveRequestUrl(input);
    const requestBody = parseRequestBody(init?.body);
    // info 仅接管 Gemini 流式端点；非 JSON 请求体或非流式端点保持原链路
    if (!url || !requestBody || !/streamGenerateContent/i.test(url)) {
      return baseFetch(input, init);
    }
    const firstResponse = await baseFetch(input, init);
    const contentType = firstResponse.headers.get('content-type') ?? '';
    if (
      !firstResponse.ok ||
      !firstResponse.body ||
      !contentType.toLowerCase().includes('text/event-stream')
    ) {
      return firstResponse;
    }
    return new Response(
      relayGoogleContinuations({
        firstBody: firstResponse.body,
        input,
        init,
        requestBody,
        baseFetch,
        maxSegments,
      }),
      {
        status: firstResponse.status,
        statusText: firstResponse.statusText,
        headers: firstResponse.headers,
      },
    );
  }) as typeof fetch;
}
