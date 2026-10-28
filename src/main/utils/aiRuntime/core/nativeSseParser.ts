import type {
  JSONObject,
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from '@ai-sdk/provider';
import { aiLogger } from '../../logger';
import {
  isKeepaliveRawValue,
  type SseKeepaliveMarker,
} from './streamKeepaliveCore';

// info B-P2-13: SSE 分帧 buffer 上限（字符）— 超过后强制按行切分，防止无界增长
const MAX_SSE_BUFFER_CHARS = 1024 * 1024;

interface SseDeltaToolCall {
  index: number;
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface SseChunk {
  id?: string;
  model?: string;
  choices?: Array<{
    index: number;
    delta?: {
      content?: string;
      reasoning_content?: string;
      tool_calls?: SseDeltaToolCall[];
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  // info in-band 错误帧载荷（HTTP 200 流内的 {"error":...}，Ollama 类网关形态）
  error?: unknown;
}

interface ToolCallState {
  id: string;
  name: string;
  argsAcc: string;
  started: boolean;
}

interface StreamState {
  textId: string;
  textStarted: boolean;
  reasoningId: string;
  reasoningStarted: boolean;
  /** <think> 围栏状态（QWQ/DeepSeek-R1/GLM 等 OpenAI 兼容网关内联思考） */
  thinkMode: 'none' | 'think';
  /** <think>/</think> 半标签跨帧缓冲 */
  thinkPending: string;
  /** 围栏思考 reasoning-start 已发出 */
  fenceStarted: boolean;
  toolCalls: Map<number, ToolCallState>;
  finishReason: LanguageModelV3FinishReason;
  usage: LanguageModelV3Usage;
}

function mapFinishReason(raw: string | null | undefined): LanguageModelV3FinishReason {
  switch (raw) {
    case 'stop':
      return { unified: 'stop', raw };
    case 'length':
      return { unified: 'length', raw };
    case 'content_filter':
      return { unified: 'content-filter', raw };
    case 'tool_calls':
      return { unified: 'tool-calls', raw };
    case 'error':
      return { unified: 'error', raw };
    default:
      return { unified: 'other', raw: raw ?? undefined };
  }
}

function createEmptyUsage(): LanguageModelV3Usage {
  return {
    inputTokens: {
      total: undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: undefined,
      text: undefined,
      reasoning: undefined,
    },
  };
}

function createStreamState(): StreamState {
  return {
    textId: 'text-0',
    textStarted: false,
    reasoningId: 'reasoning-0',
    reasoningStarted: false,
    thinkMode: 'none',
    thinkPending: '',
    fenceStarted: false,
    toolCalls: new Map(),
    finishReason: { unified: 'other', raw: undefined },
    usage: createEmptyUsage(),
  };
}

function createErrorPart(error: unknown): LanguageModelV3StreamPart {
  return {
    type: 'error',
    error,
  };
}

// info 将未知值安全收窄为对象
function toRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

// info 从 in-band 错误帧载荷提取 HTTP 状态码（仅接受 100-599 数字或三位数字串，不得从文案杜撰）
function readInBandStatus(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) {
    return value;
  }
  if (typeof value === 'string' && /^\d{3}$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return parsed >= 100 && parsed <= 599 ? parsed : undefined;
  }
  return undefined;
}

// info 构建 in-band 错误帧的流错误：字符串载荷直接作消息；对象载荷取 message 并随行状态码，
// info 可重试性判定沿用下游既有错误分类链路（本层不自行发明重试语义）
function buildInBandStreamError(payload: unknown): Error {
  if (typeof payload === 'string' && payload.trim()) {
    return new Error(payload);
  }
  const record = toRecord(payload);
  const message =
    typeof record?.message === 'string' && record.message
      ? record.message
      : JSON.stringify(payload ?? null).substring(0, 200);
  const error = new Error(message);
  const status = readInBandStatus(record?.status) ?? readInBandStatus(record?.code);
  if (status !== undefined) {
    // info 与既有非 2xx 错误 part 同形态：状态码随错误对象携带供下游分类识别
    (error as unknown as Record<string, unknown>).statusCode = status;
    (error as unknown as Record<string, unknown>).status = status;
  }
  return error;
}

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';
const THINK_FENCE_ID = 'reasoning-fence';

/** 流式工具参数累计上限（默认 2M，env 可覆盖、下限 10k） */
const DEFAULT_MAX_STREAMING_TOOL_ARG_CHARS = 2_000_000;

function maxStreamingToolArgChars(): number {
  const raw = process.env.YUNA_MAX_STREAMING_TOOL_ARG_CHARS?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 10_000
    ? n
    : DEFAULT_MAX_STREAMING_TOOL_ARG_CHARS;
}

/** 尾部可能构成 <think>/</think> 前缀的长度（半标签缓冲，防标签跨帧截断丢识别） */
function partialTagSuffixLength(buffer: string): number {
  const maxLen = Math.min(buffer.length, THINK_CLOSE.length - 1);
  for (let len = maxLen; len >= 1; len -= 1) {
    const tail = buffer.slice(-len);
    if (THINK_OPEN.startsWith(tail) || THINK_CLOSE.startsWith(tail)) {
      return len;
    }
  }
  return 0;
}

/**
 * 正文增量经 <think> 围栏状态机分发（openaiAdapter content 状态机）：
 * <think>…</think> 内文本映射为 reasoning 流，其余为正文；半标签跨帧缓冲保序。
 */
function* emitTextOrThink(
  state: StreamState,
  content: string,
): Generator<LanguageModelV3StreamPart> {
  let buffer = state.thinkPending + content;
  state.thinkPending = '';
  while (buffer.length > 0) {
    if (state.thinkMode === 'think') {
      const endIdx = buffer.indexOf(THINK_CLOSE);
      if (endIdx >= 0) {
        const inside = buffer.slice(0, endIdx);
        if (inside) {
          yield {
            type: 'reasoning-delta',
            id: THINK_FENCE_ID,
            delta: inside,
          };
        }
        yield { type: 'reasoning-end', id: THINK_FENCE_ID };
        state.fenceStarted = false;
        state.thinkMode = 'none';
        buffer = buffer.slice(endIdx + THINK_CLOSE.length);
      } else {
        const hold = partialTagSuffixLength(buffer);
        const emit = hold > 0 ? buffer.slice(0, buffer.length - hold) : buffer;
        if (emit) {
          yield {
            type: 'reasoning-delta',
            id: THINK_FENCE_ID,
            delta: emit,
          };
        }
        state.thinkPending = hold > 0 ? buffer.slice(buffer.length - hold) : '';
        buffer = '';
      }
    } else {
      const startIdx = buffer.indexOf(THINK_OPEN);
      if (startIdx >= 0) {
        const before = buffer.slice(0, startIdx);
        if (before) {
          if (!state.textStarted) {
            yield { type: 'text-start', id: state.textId };
            state.textStarted = true;
          }
          yield { type: 'text-delta', id: state.textId, delta: before };
        }
        yield { type: 'reasoning-start', id: THINK_FENCE_ID };
        state.fenceStarted = true;
        state.thinkMode = 'think';
        buffer = buffer.slice(startIdx + THINK_OPEN.length);
      } else {
        const hold = partialTagSuffixLength(buffer);
        const emit = hold > 0 ? buffer.slice(0, buffer.length - hold) : buffer;
        if (emit) {
          if (!state.textStarted) {
            yield { type: 'text-start', id: state.textId };
            state.textStarted = true;
          }
          yield { type: 'text-delta', id: state.textId, delta: emit };
        }
        state.thinkPending = hold > 0 ? buffer.slice(buffer.length - hold) : '';
        buffer = '';
      }
    }
  }
}

export async function* parseSseStream(
  response: Response,
): AsyncIterable<LanguageModelV3StreamPart> {
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    aiLogger.error(
      `[NativeSSE] HTTP ${response.status}: ${errorBody.substring(0, 500)}`,
    );

    // info 尝试从 JSON error body 提取可读的 message 字段
    let userMessage = `HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(errorBody) as { error?: { message?: string; code?: string } };
      if (parsed?.error?.message) {
        userMessage = `HTTP ${response.status}: ${parsed.error.message}`;
      }
    } catch {
      // info 非 JSON 或解析失败，使用原始 body
      userMessage = `HTTP ${response.status}: ${errorBody.substring(0, 200)}`;
    }

    const error = new Error(userMessage);
    // info 保留 HTTP 状态码供下游 classifyStreamError 识别（429→RATE_LIMITED 等）
    (error as unknown as Record<string, unknown>).statusCode = response.status;
    (error as unknown as Record<string, unknown>).status = response.status;
    yield createErrorPart(error);
    return;
  }

  if (!response.body) {
    aiLogger.error('[NativeSSE] 响应体为空');
    yield createErrorPart(new Error('响应体为空'));
    return;
  }

  const state = createStreamState();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  // info in-band 错误帧终止标记：命中后停止读取后续帧（错误 part 即终态，与既有非 2xx 路径同语义）
  let terminated = false;

  // info 处理一个完整 SSE 事件块（块间以空行分隔），多行 data 按规范以 \n 拼接后解析
  function* handleEventBlock(block: string): Generator<LanguageModelV3StreamPart, void> {
    const trimmed = block.trim();
    if (!trimmed) {
      return;
    }

    // info 提取所有 data: 行（兼容 "data: " 与 "data:" 两种前缀）
    const dataLines: string[] = [];
    for (const rawLine of trimmed.split('\n')) {
      if (rawLine.startsWith('data: ')) {
        dataLines.push(rawLine.slice(6).replace(/\r$/, ''));
      } else if (rawLine.startsWith('data:')) {
        dataLines.push(rawLine.slice(5).replace(/\r$/, ''));
      }
    }

    // info 无 data 行的注释块（: 开头行）为 provider 保活心跳：产出保活标记 part 供看门狗续期
    if (dataLines.length === 0) {
      const hasComment = trimmed
        .split('\n')
        .some((line) => line.trimStart().startsWith(':'));
      if (hasComment) {
        const marker: SseKeepaliveMarker = { sseKeepalive: true };
        yield { type: 'raw', rawValue: marker };
      }
      return;
    }

    // info 多行 data 按 SSE 规范以 \n 拼接为一条
    const joinedData = dataLines.join('\n');
    if (!joinedData || joinedData === '[DONE]') {
      return;
    }

    let chunk: SseChunk;
    try {
      chunk = JSON.parse(joinedData) as SseChunk;
    } catch (error) {
      aiLogger.warn(
        `[NativeSSE] JSON 解析失败: ${String(error)}, data=${joinedData.substring(0, 200)}`,
      );
      return;
    }

    // info in-band 错误帧（HTTP 200 流内的 {"error":...}）— 解析为错误 part 上抛，
    // info 不再静默跳过导致上游失败不可见；命中即终止后续读取（错误 part 为终态）
    if (chunk.error !== undefined) {
      aiLogger.warn(
        `[NativeSSE] 流内错误帧: ${joinedData.substring(0, 200)}`,
      );
      terminated = true;
      yield createErrorPart(buildInBandStreamError(chunk.error));
      return;
    }

    // info 保活心跳帧（{"type":"ping"} 等无 choices 的保活语义载荷）：产出保活标记 part
    // info 供 keepalive 预算识别与看门狗续期；不改变其余无 choices 帧的静默丢弃语义
    if (isKeepaliveRawValue(chunk)) {
      const marker: SseKeepaliveMarker = { sseKeepalive: true };
      yield { type: 'raw', rawValue: marker };
      return;
    }

    if (chunk.usage) {
      // info cache/reasoning 明细提取（采用 openai 兼容 details 与 DeepSeek 字段；
      // info extractStepUsage 的 cacheRead/reasoningTokens 对 native 模型此前恒 0）
      const usageRec = chunk.usage as SseChunk['usage'] & {
        prompt_tokens_details?: { cached_tokens?: number };
        completion_tokens_details?: { reasoning_tokens?: number };
        prompt_cache_hit_tokens?: number;
      };
      const cacheRead =
        usageRec.prompt_tokens_details?.cached_tokens ??
        usageRec.prompt_cache_hit_tokens;
      const reasoning = usageRec.completion_tokens_details?.reasoning_tokens;
      state.usage = {
        inputTokens: {
          total: usageRec.prompt_tokens,
          noCache:
            cacheRead !== undefined && usageRec.prompt_tokens !== undefined
              ? Math.max(0, usageRec.prompt_tokens - cacheRead)
              : usageRec.prompt_tokens,
          cacheRead,
          cacheWrite: undefined,
        },
        outputTokens: {
          total: usageRec.completion_tokens,
          text:
            reasoning !== undefined && usageRec.completion_tokens !== undefined
              ? Math.max(0, usageRec.completion_tokens - reasoning)
              : usageRec.completion_tokens,
          reasoning,
        },
        raw: usageRec as unknown as JSONObject,
      };
    }

    for (const choice of chunk.choices ?? []) {
      const delta = choice.delta;
      if (!delta) {
        continue;
      }

      if (typeof delta.content === 'string' && delta.content.length > 0) {
        // info <think> 围栏状态机分发（QWQ/DeepSeek-R1/GLM 内联思考不再混入正文）
        yield* emitTextOrThink(state, delta.content);
      }

      if (
        typeof delta.reasoning_content === 'string' &&
        delta.reasoning_content.length > 0
      ) {
        if (!state.reasoningStarted) {
          yield {
            type: 'reasoning-start',
            id: state.reasoningId,
          };
          state.reasoningStarted = true;
        }

        yield {
          type: 'reasoning-delta',
          id: state.reasoningId,
          delta: delta.reasoning_content,
        };
      }

      for (const toolCall of delta.tool_calls ?? []) {
        let toolCallState = state.toolCalls.get(toolCall.index);

        if (!toolCallState) {
          toolCallState = {
            id: toolCall.id ?? `tool-${toolCall.index}`,
            name: toolCall.function?.name ?? '',
            argsAcc: '',
            started: false,
          };
          state.toolCalls.set(toolCall.index, toolCallState);
        }

        if (toolCall.id && !toolCallState.started) {
          // info B-P2-8: 仅首次产出 start 前可更新 id — start 后冻结，
          // info 保证 tool-input-start/delta/end 的 id 全链路一致（AI SDK 要求 start/delta/end id 相同）
          toolCallState.id = toolCall.id;
        }
        if (toolCall.function?.name) {
          toolCallState.name = toolCall.function.name;
        }

        const deltaArguments = toolCall.function?.arguments ?? '';
        if (!deltaArguments) {
          continue;
        }

        if (!toolCallState.started) {
          yield {
            type: 'tool-input-start',
            id: toolCallState.id,
            toolName: toolCallState.name,
          };
          toolCallState.started = true;
        }

        toolCallState.argsAcc += deltaArguments;
        // info 参数累计上限：异常/恶意网关防内存失控；
        // info 抛错终止整个流（外层 catch 统一产出 error part 与 error finishReason）
        if (toolCallState.argsAcc.length > maxStreamingToolArgChars()) {
          throw new Error(
            `流式工具参数超过 ${maxStreamingToolArgChars()} 字符上限，已中止（工具 ${toolCallState.name || 'unknown'}）`,
          );
        }
        yield {
          type: 'tool-input-delta',
          id: toolCallState.id,
          delta: deltaArguments,
        };
      }

      if (choice.finish_reason) {
        state.finishReason = mapFinishReason(choice.finish_reason);
      }
    }
  }

  yield {
    type: 'stream-start',
    warnings: [],
  };

  try {
    while (true) {
      if (terminated) {
        break;
      }
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      // info 统一将 CRLF 规范化为 LF，避免 \r\n\r\n 无法按 \n\n 分割
      const text = decoder.decode(value, { stream: true });
      buffer += text.replace(/\r\n/g, '\n');
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const event of events) {
        yield* handleEventBlock(event);
        if (terminated) {
          break;
        }
      }

      // info B-P2-13: 分帧 buffer 无界增长防御 — 上游持续输出 data 行但无空行分隔时，
      // info buffer 会无限增长；超过上限后按行强制切分（单行 data 可被 handleEventBlock 解析）
      if (!terminated && buffer.length > MAX_SSE_BUFFER_CHARS) {
        aiLogger.warn(
          `[NativeSSE] 分帧 buffer 超过 ${MAX_SSE_BUFFER_CHARS} 字符，强制按行切分（上游可能缺少空行分隔符）`,
        );
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          yield* handleEventBlock(line);
          if (terminated) {
            break;
          }
        }
      }
    }

    // info 流结束 flush 尾部未以空行结尾的残留数据
    if (!terminated && buffer.trim()) {
      yield* handleEventBlock(buffer);
      buffer = '';
    }
  } catch (error) {
    yield createErrorPart(error);
    state.finishReason = { unified: 'error', raw: 'stream_error' };
  } finally {
    reader.releaseLock();
  }

  // info in-band 错误帧已上抛：错误 part 即终态，跳过内容收尾与 finish（与既有非 2xx 路径同语义）
  if (terminated) {
    return;
  }

  if (state.textStarted) {
    yield {
      type: 'text-end',
      id: state.textId,
    };
  }

  // info <think> 围栏收尾 flush：半标签缓冲残留按当前模式冲刷 + 未闭合围栏补 end
  if (state.thinkPending) {
    const pending = state.thinkPending;
    state.thinkPending = '';
    if (state.thinkMode === 'think') {
      yield { type: 'reasoning-delta', id: THINK_FENCE_ID, delta: pending };
    } else if (pending) {
      if (!state.textStarted) {
        yield { type: 'text-start', id: state.textId };
        state.textStarted = true;
      }
      yield { type: 'text-delta', id: state.textId, delta: pending };
    }
  }
  if (state.fenceStarted) {
    yield { type: 'reasoning-end', id: THINK_FENCE_ID };
    state.fenceStarted = false;
  }

  if (state.reasoningStarted) {
    yield {
      type: 'reasoning-end',
      id: state.reasoningId,
    };
  }

  for (const toolCallState of state.toolCalls.values()) {
    if (toolCallState.started) {
      yield {
        type: 'tool-input-end',
        id: toolCallState.id,
      };

      yield {
        type: 'tool-call',
        toolCallId: toolCallState.id,
        toolName: toolCallState.name,
        input: toolCallState.argsAcc,
      };
    }
  }

  yield {
    type: 'finish',
    usage: state.usage,
    finishReason: state.finishReason,
  };
}
