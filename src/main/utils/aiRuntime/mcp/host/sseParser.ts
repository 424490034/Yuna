// info 解析 text/event-stream：按行累积字段，空行分发一个事件
// info 支持 \r\n、\n、\r 三种行尾，data 多行按规范用换行拼接
// info 调用方负责传递与 fetch 相同的取消信号，避免流读取悬挂

import { abortReason } from './errors';

// info 一个 SSE 事件
export interface SseEvent {
  event?: string;
  data: string;
  id?: string;
  retry?: number;
}

// info 解析选项
export interface ReadSseOptions {
  // info 为 true 时，仅携带 id/retry 而无 data 的事件也会产出，供监听重连读取游标与退避
  emitMetadataOnly?: boolean;
  // info 收到 `:` 开头的 keep-alive 注释行时回调（按连接心跳使用，不产出事件）
  onComment?: (comment: string) => void;
}

// info 行缓冲状态
interface LineState {
  buffer: string;
}

// info 从缓冲取出完整一行；行尾不完整时返回 undefined 等待下一块
function takeLine(state: LineState): string | undefined {
  for (let i = 0; i < state.buffer.length; i += 1) {
    const char = state.buffer[i];
    if (char === '\n') {
      const line = state.buffer.slice(0, i);
      state.buffer = state.buffer.slice(i + 1);
      return line;
    }
    if (char === '\r') {
      if (i + 1 >= state.buffer.length) return undefined;
      const line = state.buffer.slice(0, i);
      state.buffer = state.buffer.slice(i + (state.buffer[i + 1] === '\n' ? 2 : 1));
      return line;
    }
  }
  return undefined;
}

// info 一次读取结果
interface ReadResult {
  done: boolean;
  value?: Uint8Array;
}

// info 带取消的读取一次数据块
function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal | undefined,
): Promise<ReadResult> {
  if (!signal) return reader.read().then((result) => ({ done: result.done, value: result.value }));
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise<ReadResult>((resolve, reject) => {
    const onAbort = (): void => reject(abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    reader.read().then(
      (result) => {
        signal.removeEventListener('abort', onAbort);
        resolve({ done: result.done, value: result.value });
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

// info 解析 SSE 事件流
export async function* readSseEvents(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
  options?: ReadSseOptions,
): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const state: LineState = { buffer: '' };
  let event: string | undefined;
  let data: string[] = [];
  let id: string | undefined;
  let retry: number | undefined;

  // info 分发当前累积的事件；无 data 时仅在需要时产出元数据事件
  const flush = (): SseEvent | undefined => {
    const metadataOnly =
      options?.emitMetadataOnly === true && (id !== undefined || retry !== undefined);
    const ready =
      data.length === 0 && !metadataOnly ? undefined : { event, data: data.join('\n'), id, retry };
    event = undefined;
    data = [];
    id = undefined;
    retry = undefined;
    return ready;
  };

  // info 消费一行字段
  const consume = (line: string): SseEvent | undefined => {
    if (line === '') return flush();
    // info keep-alive 注释行：回调心跳后忽略，不污染事件字段
    if (line.startsWith(':')) {
      options?.onComment?.(line.slice(1).trim());
      return undefined;
    }
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
    else if (field === 'id' && !value.includes('\0')) id = value;
    else if (field === 'retry' && /^\d+$/.test(value)) retry = Number(value);
    return undefined;
  };

  try {
    for (;;) {
      signal?.throwIfAborted();
      const { value, done } = await readChunk(reader, signal);
      if (done) break;
      if (!value) continue;
      state.buffer += decoder.decode(value, { stream: true });
      for (let line = takeLine(state); line !== undefined; line = takeLine(state)) {
        const ready = consume(line);
        if (ready) yield ready;
      }
    }
    state.buffer += decoder.decode();
    if (state.buffer.length > 0) {
      const ready = consume(state.buffer);
      state.buffer = '';
      if (ready) yield ready;
    }
    const trailing = flush();
    if (trailing) yield trailing;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
