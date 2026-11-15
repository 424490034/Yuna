/**
 * anthropicThreadFetchCore — message-threads 请求改写（SDK 外接管）
 *
 * 在 fetch 边界改写线上 JSON：按会话链规划 create/continue，线程失效时
 * 重建并全量重放一次；响应体旁路累积助手消息以推进锚点。
 * 开关关闭或缺少会话键时原样返回 baseFetch（请求体零改变）。
 */

import {
  createAnthropicThreadChain,
  createAnthropicThreadTurnState,
  planAnthropicThreadRequest,
  readThreadMessages,
  recoverAnthropicThread,
  settleAnthropicThread,
  ANTHROPIC_MESSAGE_THREADS_BETA,
} from './anthropicThreadPlanCore';
import { AnthropicThreadSseAccumulator } from './anthropicThreadSseTapCore';
import type {
  AnthropicThreadChainStore,
  AnthropicThreadTurnState,
} from './anthropicThreadTypes';

/** 线程开关配置 */
export interface AnthropicThreadFetchConfig {
  /** 是否启用线程化请求 */
  enabled: boolean;
  /** 线程失效时是否重建（关闭则去线程化全量重发） */
  rebuildOnInvalid: boolean;
}

/** 构造入参 */
export interface CreateAnthropicThreadFetchInput {
  /** 底层 fetch（保留既有重试/代理/鉴权链） */
  baseFetch: typeof fetch;
  /** 会话键（线程链维度；缺失时不启用） */
  threadKey?: string;
  /** 会话链存储 */
  store: AnthropicThreadChainStore;
  /** 开关配置 */
  config: AnthropicThreadFetchConfig;
  /** 续发请求是否重发 system/tools（OAuth 鉴权路径需要） */
  resendSystemAndTools?: boolean;
  /** 时钟（测试注入） */
  now?: () => number;
}

/** 已解析的可改写请求 */
interface PreparedThreadRequest {
  /** 原始 body 文本（去线程化时原样重发） */
  bodyText: string;
  /** 解析后的请求体 */
  body: Record<string, unknown>;
  /** 原始请求头（含既有 anthropic-beta） */
  headers: Headers;
  /** 原始 beta 串（不含线程 beta，用于指纹） */
  betaHeader: string;
}

/** 解析错误响应体（取线程识别所需的 code/message） */
export function parseAnthropicErrorBody(text: string): { code?: string; message: string } {
  try {
    const parsed = JSON.parse(text) as {
      error?: { type?: string; message?: string; error_code?: string };
      message?: string;
    };
    const error = parsed.error;
    const code = error?.error_code ?? error?.type;
    const message = error?.message ?? parsed.message ?? text;
    return { ...(typeof code === 'string' ? { code } : {}), message };
  } catch {
    return { message: text };
  }
}

/** 在请求头上附加线程 beta（去重，保留既有顺序） */
function withThreadBeta(headers: Headers): Headers {
  const next = new Headers(headers);
  const existing = (next.get('anthropic-beta') ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (!existing.includes(ANTHROPIC_MESSAGE_THREADS_BETA)) {
    existing.push(ANTHROPIC_MESSAGE_THREADS_BETA);
    next.set('anthropic-beta', existing.join(','));
  }
  return next;
}

/** 解析出可改写的 POST /messages 请求（其余请求返回 undefined） */
function prepareThreadRequest(
  input: RequestInfo | URL,
  init?: RequestInit,
): PreparedThreadRequest | undefined {
  if (init?.body === undefined) {
    return undefined;
  }
  const method = (init.method ?? 'POST').toUpperCase();
  if (method !== 'POST') {
    return undefined;
  }
  const url = input instanceof Request ? input.url : String(input);
  if (!/\/messages(\?|$)/.test(url)) {
    return undefined;
  }
  if (typeof init.body !== 'string') {
    return undefined;
  }
  let body: unknown;
  try {
    body = JSON.parse(init.body);
  } catch {
    return undefined;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return undefined;
  }
  const record = body as Record<string, unknown>;
  // info 仅流式对话请求线程化（非流式无法从响应体推进锚点）
  if (record.stream === false) {
    return undefined;
  }
  if (!readThreadMessages(record)) {
    return undefined;
  }
  const headers = new Headers(init.headers);
  return {
    bodyText: init.body,
    body: record,
    headers,
    betaHeader: headers.get('anthropic-beta') ?? '',
  };
}

/** 构造请求 init（保留 signal 等原有字段） */
function buildInit(init: RequestInit | undefined, headers: Headers, body: string): RequestInit {
  return { ...init, headers, body };
}

/** 响应透传同时旁路累积（不改动转发字节） */
function tapResponseStream(
  response: Response,
  onEnd: (accumulator: AnthropicThreadSseAccumulator) => void,
): Response {
  const body = response.body;
  if (!body) {
    onEnd(new AnthropicThreadSseAccumulator());
    return response;
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const accumulator = new AnthropicThreadSseAccumulator();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          onEnd(accumulator);
          controller.close();
          return;
        }
        accumulator.push(decoder.decode(value, { stream: true }));
        controller.enqueue(value);
      } catch (error) {
        onEnd(accumulator);
        controller.error(error);
      }
    },
    cancel(reason) {
      onEnd(accumulator);
      return reader.cancel(reason);
    },
  });
  const headers = new Headers(response.headers);
  // info fetch 已解码内容编码，回放时不能复用原 content-encoding/content-length
  headers.delete('content-encoding');
  headers.delete('content-length');
  return new Response(stream, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** 发送一次线程规划请求，并接管锚点推进 */
async function sendPlanned(
  baseFetch: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  body: Record<string, unknown>,
  prepared: PreparedThreadRequest,
  state: AnthropicThreadTurnState,
  store: AnthropicThreadChainStore,
  threadKey: string,
  now: () => number,
): Promise<Response> {
  const response = await baseFetch(
    input,
    buildInit(init, withThreadBeta(prepared.headers), JSON.stringify(body)),
  );
  if (!response.ok) {
    return response;
  }
  return tapResponseStream(response, (accumulator) => {
    const result = accumulator.end();
    settleAnthropicThread(state, result.failed ? undefined : result.stored, now());
    store.write(threadKey, state.chain);
  });
}

/**
 * 包装 fetch：启用线程时按会话链改写请求，失效时重建并全量重放一次。
 * @param input 构造入参
 * @returns 可替换底层 fetch 的包装函数（关闭/无会话键时等同 baseFetch）
 */
export function withAnthropicMessageThreads(input: CreateAnthropicThreadFetchInput): typeof fetch {
  const threadKey = input.threadKey?.trim();
  if (!input.config.enabled || !threadKey) {
    return input.baseFetch;
  }
  const now = input.now ?? Date.now;
  // info 返回签名等价 fetch（底层 fetch 的 preconnect 等附加属性与本包装无关）
  return (async (requestInput: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const prepared = prepareThreadRequest(requestInput, init);
    if (!prepared) {
      return input.baseFetch(requestInput, init);
    }
    const chain = input.store.read(threadKey) ?? createAnthropicThreadChain();
    const state = createAnthropicThreadTurnState(chain, {
      rebuildOnInvalid: input.config.rebuildOnInvalid,
      resendSystemAndTools: input.resendSystemAndTools === true,
    });
    const planned = planAnthropicThreadRequest(state, prepared.body, prepared.betaHeader, now());
    if (!planned) {
      return input.baseFetch(requestInput, buildInit(init, prepared.headers, prepared.bodyText));
    }
    let response = await sendPlanned(
      input.baseFetch,
      requestInput,
      init,
      planned.body,
      prepared,
      state,
      input.store,
      threadKey,
      now,
    );
    if (response.ok) {
      return response;
    }
    const errorText = await response.text().catch(() => '');
    // info 错误体已读出，返回给上层时需重建响应，避免不可再读的已消费流
    const rebuildErrorResponse = (): Response => {
      const headers = new Headers(response.headers);
      headers.delete('content-encoding');
      headers.delete('content-length');
      return new Response(errorText, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    };
    const error = parseAnthropicErrorBody(errorText);
    const recovery = recoverAnthropicThread(state, {
      status: response.status,
      ...(error.code !== undefined ? { code: error.code } : {}),
      message: error.message,
    });
    if (!recovery) {
      // info 非线程错误：保留链状态（锚点在规划时已消费），交由上层重试/错误处理
      input.store.write(threadKey, state.chain);
      return rebuildErrorResponse();
    }
    if (recovery === 'unthreaded') {
      input.store.write(threadKey, state.chain);
      return input.baseFetch(requestInput, buildInit(init, prepared.headers, prepared.bodyText));
    }
    // info 重建：同一请求按 create 全量重放一次
    const replay = planAnthropicThreadRequest(state, prepared.body, prepared.betaHeader, now());
    if (!replay) {
      input.store.write(threadKey, state.chain);
      return input.baseFetch(requestInput, buildInit(init, prepared.headers, prepared.bodyText));
    }
    response = await sendPlanned(
      input.baseFetch,
      requestInput,
      init,
      replay.body,
      prepared,
      state,
      input.store,
      threadKey,
      now,
    );
    input.store.write(threadKey, state.chain);
    return response;
  }) as unknown as typeof fetch;
}
