/**
 * OpenAI legacy completions 到 chat completions 的最小适配。
 *
 * Yuna 的本地网关以 chat completions 为统一上游协议；此适配让使用
 * /v1/completions 的本地客户端复用同一条本地模型路由。
 */

// JSON 对象形状
type JsonRecord = Record<string, unknown>;

// 判断运行时值是否为普通对象
function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 请求转换成功
export interface CompletionConversionSuccess {
  // 转换结果
  ok: true;
  // 供 chat completions 上游使用的请求体
  chatBody: JsonRecord;
  // 是否流式
  stream: boolean;
}

// 请求转换失败
export interface CompletionConversionFailure {
  // 转换结果
  ok: false;
  // 可展示给客户端的精简原因
  message: string;
}

// 可原样传给 chat completions 的采样参数
const PASSTHROUGH_FIELDS = [
  'temperature',
  'top_p',
  'max_tokens',
  'presence_penalty',
  'frequency_penalty',
  'seed',
  'stop',
  'user',
  'stream_options',
  'n',
] as const;

// 将 legacy completions 请求体转换为 chat completions 请求体
export function buildChatCompletionRequestFromCompletion(
  input: unknown,
): CompletionConversionSuccess | CompletionConversionFailure {
  if (!isRecord(input)) {
    return { ok: false, message: 'request body must be a JSON object' };
  }
  if (typeof input.model !== 'string' || input.model.length === 0) {
    return { ok: false, message: 'model parameter is required' };
  }
  if (typeof input.prompt !== 'string') {
    return { ok: false, message: 'prompt must be a single string' };
  }
  if (input.stream !== undefined && typeof input.stream !== 'boolean') {
    return { ok: false, message: 'stream must be a boolean' };
  }
  const chatBody: JsonRecord = {
    model: input.model,
    messages: [{ role: 'user', content: input.prompt }],
    stream: input.stream === true,
  };
  for (const field of PASSTHROUGH_FIELDS) {
    if (input[field] !== undefined) {
      chatBody[field] = input[field];
    }
  }
  // legacy completions 的 logprobs 数字表示返回 top N；映射到 chat 的 logprobs/top_logprobs
  if (typeof input.logprobs === 'number' && Number.isFinite(input.logprobs)) {
    chatBody.logprobs = true;
    chatBody.top_logprobs = Math.max(0, Math.min(20, Math.trunc(input.logprobs)));
  } else if (input.logprobs === true) {
    chatBody.logprobs = true;
  }
  return { ok: true, chatBody, stream: input.stream === true };
}

// 将 legacy completions 请求体转换为一个或多个 chat completions 请求体
export function buildChatCompletionRequestsFromCompletion(
  input: unknown,
):
  | {
      ok: true;
      stream: boolean;
      chatBodies: JsonRecord[];
      prompts: string[];
      echo: boolean;
    }
  | CompletionConversionFailure {
  if (!isRecord(input)) {
    return { ok: false, message: 'request body must be a JSON object' };
  }
  const stream = input.stream === true;
  if (Array.isArray(input.prompt)) {
    if (input.prompt.length === 0 || input.prompt.some((value) => typeof value !== 'string')) {
      return { ok: false, message: 'prompt must be a string or a non-empty string array' };
    }
    if (stream) {
      return { ok: false, message: 'streaming multiple prompts is not supported' };
    }
    const chatBodies: JsonRecord[] = [];
    for (const prompt of input.prompt) {
      const converted = buildChatCompletionRequestFromCompletion({ ...input, prompt });
      if (!converted.ok) {
        return converted;
      }
      chatBodies.push(converted.chatBody);
    }
    return {
      ok: true,
      stream,
      chatBodies,
      prompts: input.prompt as string[],
      echo: input.echo === true,
    };
  }
  const converted = buildChatCompletionRequestFromCompletion(input);
  if (!converted.ok) {
    return converted;
  }
  const echo = input.echo === true;
  if (echo && converted.stream) {
    return { ok: false, message: 'streaming echo is not supported' };
  }
  return {
    ok: true,
    stream: converted.stream,
    chatBodies: [converted.chatBody],
    prompts: [input.prompt as string],
    echo,
  };
}

// 将 chat choice 的 logprobs 对象转换为 legacy completions 结构
export function convertChatChoiceLogprobs(input: unknown): JsonRecord | null {
  const chatLogprobs = isRecord(input) ? input : null;
  const content = Array.isArray(chatLogprobs?.content) ? chatLogprobs.content : [];
  const tokens: string[] = [];
  const tokenLogprobs: Array<number | null> = [];
  const topLogprobs: Array<Record<string, number>> = [];
  const textOffset: number[] = [];
  let offset = 0;
  for (const entry of content) {
    if (!isRecord(entry)) {
      continue;
    }
    const token = typeof entry.token === 'string' ? entry.token : '';
    const top: Record<string, number> = {};
    if (Array.isArray(entry.top_logprobs)) {
      for (const candidate of entry.top_logprobs) {
        if (isRecord(candidate) && typeof candidate.token === 'string') {
          top[candidate.token] = typeof candidate.logprob === 'number' ? candidate.logprob : 0;
        }
      }
    }
    if (typeof entry.logprob === 'number') {
      top[token] = entry.logprob;
    }
    tokens.push(token);
    tokenLogprobs.push(typeof entry.logprob === 'number' ? entry.logprob : null);
    topLogprobs.push(top);
    textOffset.push(offset);
    offset += token.length;
  }
  if (tokens.length === 0) {
    return null;
  }
  return {
    tokens,
    token_logprobs: tokenLogprobs,
    top_logprobs: topLogprobs,
    text_offset: textOffset,
  };
}

// 将 chat completion 响应转换为 legacy text completion 响应
export function convertChatCompletionToTextCompletion(
  input: unknown,
  fallbackModel: string,
): JsonRecord | null {
  if (!isRecord(input) || !Array.isArray(input.choices)) {
    return null;
  }
  const choices = input.choices
    .filter(isRecord)
    .map((choice, index) => {
      const message = isRecord(choice.message) ? choice.message : {};
      return {
        text: typeof message.content === 'string' ? message.content : '',
        index: typeof choice.index === 'number' ? choice.index : index,
        logprobs: convertChatChoiceLogprobs(choice.logprobs),
        finish_reason: typeof choice.finish_reason === 'string' ? choice.finish_reason : null,
      };
    });
  return {
    id: typeof input.id === 'string' ? input.id : `cmpl-${Date.now()}`,
    object: 'text_completion',
    created: typeof input.created === 'number' ? input.created : Math.floor(Date.now() / 1000),
    model: typeof input.model === 'string' ? input.model : fallbackModel,
    choices,
    ...(isRecord(input.usage) ? { usage: input.usage } : {}),
  };
}

// 将单行 chat SSE 数据转换为 legacy text completion SSE 数据
function convertSseLine(line: string, fallbackModel: string): string | null {
  if (!line.startsWith('data:')) {
    return null;
  }
  const data = line.slice(5).trim();
  if (data === '[DONE]') {
    return 'data: [DONE]\n\n';
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.choices)) {
    return null;
  }
  const choices = parsed.choices
    .filter(isRecord)
    .map((choice, index) => {
      const delta = isRecord(choice.delta) ? choice.delta : {};
      return {
        text: typeof delta.content === 'string' ? delta.content : '',
        index: typeof choice.index === 'number' ? choice.index : index,
        logprobs: convertChatChoiceLogprobs(choice.logprobs),
        finish_reason: typeof choice.finish_reason === 'string' ? choice.finish_reason : null,
      };
    });
  return `data: ${JSON.stringify({
    id: typeof parsed.id === 'string' ? parsed.id : `cmpl-${Date.now()}`,
    object: 'text_completion',
    created: typeof parsed.created === 'number' ? parsed.created : Math.floor(Date.now() / 1000),
    model: typeof parsed.model === 'string' ? parsed.model : fallbackModel,
    choices,
  })}\n\n`;
}

// 将 chat SSE 字节流转为 legacy text completion SSE 字节流
export function convertChatCompletionStreamToTextCompletion(
  stream: ReadableStream<Uint8Array>,
  fallbackModel: string,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = stream.getReader();
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          for (;;) {
            const newline = buffer.indexOf('\n');
            if (newline < 0) {
              break;
            }
            const line = buffer.slice(0, newline).replace(/\r$/, '');
            buffer = buffer.slice(newline + 1);
            const converted = convertSseLine(line, fallbackModel);
            if (converted !== null) {
              controller.enqueue(encoder.encode(converted));
            }
          }
        }
        if (buffer.trim().length > 0) {
          const converted = convertSseLine(buffer.trim(), fallbackModel);
          if (converted !== null) {
            controller.enqueue(encoder.encode(converted));
          }
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      } finally {
        reader.releaseLock();
      }
    },
  });
}
