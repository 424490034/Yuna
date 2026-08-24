/**
 * SSE 流读取与事件序列断言工具
 *
 * nodeServer SSE 格式（formatSseEvent）：
 *   event: {type}
 *   data: {JSON 载荷}
 *   空行分隔
 */

export interface SseEvent {
  type: string;
  [key: string]: unknown;
}

export interface SseResult {
  events: SseEvent[];
  terminal: 'done' | 'error' | 'timeout';
  timeout: boolean;
}

// 已知 SSE 事件类型全集（对齐 core/stream/types.ts 的 ChatChunk）
export const KNOWN_EVENT_TYPES: ReadonlySet<string> = new Set([
  'text-delta',
  'think',
  'tool-call',
  'tool-result',
  'tool-error',
  'tool-approval-request',
  'token-usage',
  'tool-exec-start',
  'tool-exec-progress',
  'tool-exec-log',
  'tool-exec-end',
  'tool-input-start',
  'tool-input-delta',
  'done',
  'error',
  'compact',
]);

// 终止事件类型
const TERMINAL_EVENT_TYPES: ReadonlySet<string> = new Set(['done', 'error']);

/**
 * 收集 SSE 事件直到终止事件或超时
 * @param port nodeServer 端口
 * @param path 端点路径
 * @param body 请求体
 * @param timeoutMs 超时（默认 120s）
 */
export async function collectSse(
  port: number,
  path: string,
  body: unknown = {},
  timeoutMs = 120_000,
): Promise<SseResult> {
  const url = path.startsWith('http')
    ? path
    : `http://127.0.0.1:${port}${path.startsWith('/api') ? path : `/api${path}`}`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.body) {
      return { events: [], terminal: 'timeout', timeout: true };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const events: SseEvent[] = [];
    let buffer = '';

    // 单块解析：提取 event:/data: 字段
    const parseChunk = (chunk: string): SseEvent | null => {
      let type = '';
      let dataRaw = '';
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) {
          type = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
          dataRaw += line.slice('data:'.length).trim();
        }
      }
      if (!type) {
        return null;
      }
      let data: unknown = dataRaw;
      try {
        data = JSON.parse(dataRaw);
      } catch {
        // data 非 JSON 时保留原始文本
      }
      return { type, ...(data as Record<string, unknown>) };
    };

    // 流读取主循环
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      // 按空行切分 SSE 事件
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const evt = parseChunk(chunk);
        if (evt) {
          events.push(evt);
          if (TERMINAL_EVENT_TYPES.has(evt.type)) {
            return {
              events,
              terminal: evt.type as 'done' | 'error',
              timeout: false,
            };
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
    return { events, terminal: 'timeout', timeout: true };
  } catch {
    // 流读取异常（含 AbortSignal 超时）→ 视为超时终止
    return { events: [], terminal: 'timeout', timeout: true };
  }
}

/** 断言事件序列合法性：全部为已知类型且存在终止事件 */
export function assertEventSequence(events: SseEvent[]): void {
  for (const evt of events) {
    if (!KNOWN_EVENT_TYPES.has(evt.type)) {
      throw new Error(`未知 SSE 事件类型: ${evt.type}`);
    }
  }
  const hasTerminal = events.some((evt) => TERMINAL_EVENT_TYPES.has(evt.type));
  if (!hasTerminal) {
    throw new Error('SSE 事件序列缺少终止事件（done/error）');
  }
}
