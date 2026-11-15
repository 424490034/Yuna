/**
 * responsesWebSocketChannelCore — Responses WebSocket 单轮通道
 *
 * 编排：池取用 → 建连 → 发送 → 首帧预取；随后由帧解码器消费。
 * 回退判定：仅当本次交换**尚未产出任何增量**且开启回退时，才用同一请求走 HTTP+SSE；
 * 已产出增量则不再回退，直接抛错交给上层失败处理，避免重复内容。
 */

import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import {
  createStreamState,
  finalizeResponsesStream,
  handleResponsesEvent,
  parseResponsesSseStream,
  type ResponsesSseEvent,
} from './nativeResponsesSseParser';
import { isStalePreviousResponseError } from './responsesChainCore';
import { responsesWebSocketPoolKey, type ResponsesWebSocketPool } from './responsesWebSocketPoolCore';
import {
  ResponsesWebSocketTransportError,
  isResponsesTerminalFrame,
  toResponsesWebSocketUrl,
  type ResponsesWebSocketConnection,
} from './responsesWebSocketTransportCore';

/** 已打开的 WebSocket 单轮（首帧已预取） */
export interface ResponsesWebSocketTurn {
  /** 已预取的首帧 */
  firstFrame: Record<string, unknown>;
  /** 后续帧迭代器 */
  frames: AsyncIterator<Record<string, unknown>>;
  /** 正常结束：归还健康连接（可复用） */
  succeed(): Promise<void>;
  /** 传输失败：标记冷却并关闭连接 */
  fail(): Promise<void>;
  /** 用户取消：发送取消帧并关闭连接（不冷却） */
  cancel(): Promise<void>;
  /** 协议内失败（服务端报错）：关闭连接但不冷却 */
  relinquish(): Promise<void>;
}

/** 打开结果 */
export type OpenResponsesWebSocketTurnResult =
  | { kind: 'open'; turn: ResponsesWebSocketTurn }
  | {
      kind: 'unavailable';
      reason: string;
      aborted: boolean;
      /** 握手被拒时保留的 HTTP 状态码（供鉴权轮转判定） */
      statusCode?: number;
    };

/** 打开入参 */
export interface OpenResponsesWebSocketTurnInput {
  /** provider 标识（池键组成） */
  provider: string;
  /** 鉴权指纹（池键组成，隔离不同账号连接） */
  authFingerprint: string;
  /** HTTP Responses 端点（内部转 WS(S)） */
  url: string;
  /** 模型标识（池化维度） */
  modelId: string;
  /** 会话标识（池化维度；缺失时不尝试 WebSocket） */
  sessionId?: string;
  /** 握手请求头 */
  headers: Record<string, string>;
  /** 已应用链式续接的响应请求体（含 type:response.create） */
  payload: Record<string, unknown>;
  /** 连接池 */
  pool: ResponsesWebSocketPool;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 单轮连接池键（provider + 端点 + 模型 + 会话 + 鉴权指纹） */
function resolvePoolKey(input: OpenResponsesWebSocketTurnInput): string {
  return responsesWebSocketPoolKey({
    provider: input.provider,
    url: toResponsesWebSocketUrl(input.url),
    modelId: input.modelId,
    sessionId: (input.sessionId ?? '').trim(),
    authFingerprint: input.authFingerprint,
  });
}

/** 取消类错误判定（含信号已中止） */
export function isResponsesAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }
  if (error instanceof ResponsesWebSocketTransportError) {
    return error.reason === 'aborted';
  }
  return error instanceof Error && error.name === 'AbortError';
}

/** 判定失败帧是否为链式续接失效（previous_response_id 类拒绝） */
export function isStaleResponsesFrame(frame: Record<string, unknown>): boolean {
  if (frame.type !== 'response.failed' && frame.type !== 'error') {
    return false;
  }
  const response = frame.response;
  const error =
    response && typeof response === 'object'
      ? (response as { error?: unknown }).error
      : (frame as { error?: unknown }).error;
  if (error && typeof error === 'object') {
    return isStalePreviousResponseError(error);
  }
  return isStalePreviousResponseError(new Error(typeof error === 'string' ? error : ''));
}

/** 丢弃回退流开头的 stream-start（WS 路径已先行产出，避免重复事件） */
export async function* skipLeadingStreamStart(
  stream: AsyncIterable<LanguageModelV3StreamPart>,
): AsyncGenerator<LanguageModelV3StreamPart> {
  let first = true;
  for await (const part of stream) {
    if (first && part.type === 'stream-start') {
      first = false;
      continue;
    }
    first = false;
    yield part;
  }
}

/** 是否属于「已产出增量」（回退禁用的判定依据） */
function isIncrementPart(part: LanguageModelV3StreamPart): boolean {
  return (
    part.type !== 'stream-start' &&
    part.type !== 'response-metadata' &&
    part.type !== 'finish' &&
    part.type !== 'error'
  );
}

/** 推理力度被拒（WS 首轮错误帧）：交上层去掉/降级 reasoning_effort 重试一次 */
export class ResponsesWebSocketReasoningEffortRejected extends Error {
  /** 上游错误文案（用于选择降级动作） */
  readonly errorText: string;

  constructor(errorText: string) {
    super(`WebSocket reasoning_effort 被拒: ${errorText.substring(0, 200)}`);
    this.name = 'ResponsesWebSocketReasoningEffortRejected';
    this.errorText = errorText;
  }
}

/** 从失败帧提取错误文案（用于推理力度拒绝识别） */
function readFailedFrameText(frame: Record<string, unknown>): string {
  const response = frame.response;
  const payload =
    response && typeof response === 'object'
      ? (response as { error?: unknown }).error
      : (frame as { error?: unknown }).error;
  if (typeof payload === 'string') {
    return payload;
  }
  try {
    return JSON.stringify(payload ?? frame);
  } catch {
    return String(payload ?? frame);
  }
}

/** 失败收束（冷却 + 关闭） */
async function abortTurn(
  input: OpenResponsesWebSocketTurnInput,
  connection: ResponsesWebSocketConnection,
  iterator: AsyncIterator<Record<string, unknown>>,
): Promise<void> {
  const key = resolvePoolKey(input);
  input.pool.recordFailure(key);
  await iterator.return?.(undefined);
  input.pool.release(key, connection, false);
}

/**
 * 打开一轮 WebSocket 交换：建连并在返回前预取首帧。
 * 建连/首帧失败时标记冷却并返回 unavailable（由调用方回退 HTTP）。
 */
export async function openResponsesWebSocketTurn(
  input: OpenResponsesWebSocketTurnInput,
): Promise<OpenResponsesWebSocketTurnResult> {
  const sessionId = input.sessionId?.trim();
  if (!sessionId) {
    return { kind: 'unavailable', reason: 'no-session', aborted: false };
  }
  const url = toResponsesWebSocketUrl(input.url);
  const key = resolvePoolKey(input);
  if (!input.pool.isAvailable(key)) {
    return { kind: 'unavailable', reason: 'cooldown', aborted: false };
  }
  const connection = input.pool.acquire(key, { url, headers: input.headers });
  try {
    await connection.connect(input.signal);
  } catch (error) {
    const aborted = isResponsesAbortError(error, input.signal);
    if (!aborted) {
      input.pool.recordFailure(key);
    }
    input.pool.release(key, connection, false);
    return {
      kind: 'unavailable',
      reason: aborted ? 'aborted' : 'connect',
      aborted,
      statusCode: error instanceof ResponsesWebSocketTransportError ? error.statusCode : undefined,
    };
  }
  const iterator = connection.events(input.payload, input.signal)[Symbol.asyncIterator]();
  let first: IteratorResult<Record<string, unknown>>;
  try {
    first = await iterator.next();
  } catch (error) {
    const aborted = isResponsesAbortError(error, input.signal);
    if (!aborted) {
      input.pool.recordFailure(key);
    }
    await iterator.return?.(undefined);
    input.pool.release(key, connection, false);
    return {
      kind: 'unavailable',
      reason: aborted ? 'aborted' : 'first-frame',
      aborted,
      statusCode: error instanceof ResponsesWebSocketTransportError ? error.statusCode : undefined,
    };
  }
  if (first.done) {
    await abortTurn(input, connection, iterator);
    return { kind: 'unavailable', reason: 'closed-before-first-frame', aborted: false };
  }
  // info 首帧即链失效：不标记传输失败，交由 HTTP 路径做 stale 断链自愈
  if (isStaleResponsesFrame(first.value)) {
    await iterator.return?.(undefined);
    input.pool.release(key, connection, false);
    return { kind: 'unavailable', reason: 'stale-anchor', aborted: false };
  }
  return {
    kind: 'open',
    turn: {
      firstFrame: first.value,
      frames: iterator,
      succeed: async () => {
        input.pool.recordSuccess(key);
        await iterator.return?.(undefined);
        input.pool.release(key, connection, true);
      },
      fail: async () => {
        input.pool.recordFailure(key);
        await iterator.return?.(undefined);
        input.pool.release(key, connection, false);
      },
      cancel: async () => {
        connection.cancel();
        await iterator.return?.(undefined);
        input.pool.release(key, connection, false);
      },
      relinquish: async () => {
        await iterator.return?.(undefined);
        input.pool.release(key, connection, false);
      },
    },
  };
}

/** 消费入参 */
export interface ConsumeResponsesWebSocketTurnInput {
  /** 已打开的 WebSocket 单轮 */
  turn: ResponsesWebSocketTurn;
  /** 原始响应头（错误裁决附加信息） */
  headers?: Headers;
  /** 取消信号 */
  signal?: AbortSignal;
  /** HTTP 回退请求（同一请求重发） */
  fallback: () => Promise<Response>;
  /** 回退响应非 2xx 时的错误构造（沿用既有 HTTP 错误形状） */
  buildHttpError: (response: Response, body: string) => Error;
  /** 是否允许未产出增量时回退 HTTP+SSE（显式 false 时直接抛原错误） */
  fallbackEnabled?: boolean;
  /** 终止帧观察（链失效登记等） */
  onTerminalFrame?: (frame: Record<string, unknown>) => void;
  /** 错误事件观察（凭据失败记账等） */
  onErrorPart?: (error: unknown) => void;
  /**
   * 首轮推理力度被拒处置：返回 true 表示已规划降级重试，
   * 本连接归还后抛 ResponsesWebSocketReasoningEffortRejected 交上层重试。
   */
  onReasoningEffortRejected?: (errorText: string) => boolean;
}

/**
 * 把 WebSocket 帧归一为流式事件；未产出增量时按需回退 HTTP+SSE。
 * 回退失败时抛错（保持外层传输重试/Key 轮转可识别 HTTP 状态）。
 */
export async function* consumeResponsesWebSocketTurn(
  input: ConsumeResponsesWebSocketTurnInput,
): AsyncGenerator<LanguageModelV3StreamPart> {
  const state = createStreamState();
  let produced = false;
  let sawError = false;
  // info 响应元数据可能携带链头 id：在确认本轮可用前先暂存，
  // info 回退时丢弃，避免用失败尝试的 id 推进链式续接
  let holdingMetadata = true;
  let pendingMetadata: LanguageModelV3StreamPart[] = [];
  let frame = input.turn.firstFrame;
  // info 首轮推理力度拒绝：不产出 in-band 错误，改由上层降级后重试
  let reasoningEffortErrorText: string | undefined;
  yield { type: 'stream-start', warnings: [] };
  try {
    for (;;) {
      const terminal = isResponsesTerminalFrame(frame);
      const failedTerminal = terminal && (frame.type === 'response.failed' || frame.type === 'error');
      // info 仅未产出增量时按推理力度降级重试，避免重复内容
      if (failedTerminal && !produced && input.onReasoningEffortRejected) {
        const errorText = readFailedFrameText(frame);
        if (input.onReasoningEffortRejected(errorText)) {
          reasoningEffortErrorText = errorText;
          break;
        }
      }
      for (const part of handleResponsesEvent(frame as ResponsesSseEvent, state, { headers: input.headers })) {
        if (part.type === 'response-metadata' && holdingMetadata) {
          pendingMetadata.push(part);
          continue;
        }
        if (pendingMetadata.length > 0) {
          for (const pending of pendingMetadata) {
            yield pending;
          }
          pendingMetadata = [];
          holdingMetadata = false;
        }
        if (isIncrementPart(part)) {
          produced = true;
        }
        if (part.type === 'error') {
          sawError = true;
          input.onErrorPart?.(part.error);
        }
        yield part;
      }
      // info 成功/未完成终止时补发暂存元数据（链头 id 仍需记录）；失败终止直接丢弃
      if (terminal && !failedTerminal && pendingMetadata.length > 0) {
        for (const pending of pendingMetadata) {
          yield pending;
        }
        pendingMetadata = [];
        holdingMetadata = false;
      }
      if (terminal) {
        input.onTerminalFrame?.(frame);
        break;
      }
      const next = await input.turn.frames.next();
      if (next.done) {
        throw new ResponsesWebSocketTransportError('closed', 'idle', 'WebSocket 在终止帧前关闭');
      }
      frame = next.value;
    }
    if (reasoningEffortErrorText !== undefined) {
      throw new ResponsesWebSocketReasoningEffortRejected(reasoningEffortErrorText);
    }
    yield* finalizeResponsesStream(state);
    if (sawError || state.finishReason.unified === 'error') {
      await input.turn.relinquish();
    } else {
      await input.turn.succeed();
    }
  } catch (error) {
    if (error instanceof ResponsesWebSocketReasoningEffortRejected) {
      // info 协议内拒绝：归还连接（不冷却），由上层决定降级重试
      await input.turn.relinquish();
      throw error;
    }
    if (isResponsesAbortError(error, input.signal)) {
      await input.turn.cancel();
      throw error;
    }
    await input.turn.fail();
    // info 显式关闭回退时不得偷偷回退，直接抛原错误交给上层失败处理
    if (input.fallbackEnabled === false) {
      throw error;
    }
    if (!produced) {
      const response = await input.fallback();
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw input.buildHttpError(response, body);
      }
      yield* skipLeadingStreamStart(parseResponsesSseStream(response));
      return;
    }
    throw error;
  }
}
