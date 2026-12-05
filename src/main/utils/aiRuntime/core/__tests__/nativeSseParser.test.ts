/**
 * @jest-environment node
 */
// info native SSE 解析器测试：in-band 错误帧（{"error":...}）上抛、注释帧心跳标记、
// info usage-only 尾帧与普通内容帧回归
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { parseSseStream } from '../nativeSseParser';

// info 构造 SSE 假响应（parseSseStream 仅消费 ok/status/body）
const sseResponse = (payload: string): Response => {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return { ok: true, status: 200, body, text: async () => '' } as unknown as Response;
};

// info 解析 SSE 载荷并收集全部产出分片
const collect = async (payload: string): Promise<LanguageModelV3StreamPart[]> => {
  const parts: LanguageModelV3StreamPart[] = [];
  for await (const part of parseSseStream(sseResponse(payload))) {
    parts.push(part);
  }
  return parts;
};

describe('parseSseStream（in-band 错误帧上抛）', () => {
  it('{"error":"..."} 字符串帧 → 产出 error part 且不再产出 finish（此前被静默跳过）', async () => {
    const parts = await collect('data: {"error":"model \'x\' not found"}\n\n');
    const errorPart = parts.find((part) => part.type === 'error');
    expect(errorPart).toBeDefined();
    const error = (errorPart as { error?: unknown }).error;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("model 'x' not found");
    expect(parts.some((part) => part.type === 'finish')).toBe(false);  });

  it('{"error":{message,code}} 对象帧 → 消息与状态码随错误对象携带', async () => {
    const parts = await collect(
      'data: {"error":{"message":"rate limited","code":429}}\n\n',
    );
    const errorPart = parts.find((part) => part.type === 'error');
    expect(errorPart).toBeDefined();
    const error = (errorPart as { error?: unknown }).error;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('rate limited');
    const errRecord = error as Record<string, unknown>;
    expect(errRecord.statusCode).toBe(429);
    expect(errRecord.status).toBe(429);
  });

  it('错误帧后的残余流不再产出内容分片', async () => {
    const parts = await collect(
      'data: {"error":"boom"}\n\ndata: {"choices":[{"delta":{"content":"after"}}]}\n\n',
    );
    expect(parts.some((part) => part.type === 'error')).toBe(true);
    expect(parts.some((part) => part.type === 'text-delta')).toBe(false);
  });
});

describe('parseSseStream（注释帧心跳标记）', () => {
  it('注释帧 → 产出保活 raw part，且不干扰后续内容帧', async () => {
    const parts = await collect(
      'data: {"choices":[{"delta":{"content":"a"}}]}\n\n: ping\n\ndata: {"choices":[{"delta":{"content":"b"},"finish_reason":"stop"}]}\n\n',
    );
    const keepaliveParts = parts.filter(
      (part) =>
        part.type === 'raw' &&
        (part as { rawValue?: unknown }).rawValue !== null &&
        typeof (part as { rawValue?: unknown }).rawValue === 'object' &&
        ((part as { rawValue?: Record<string, unknown> }).rawValue?.sseKeepalive === true),
    );
    expect(keepaliveParts).toHaveLength(1);
    const deltas = parts
      .filter((part) => part.type === 'text-delta')
      .map((part) => (part as { delta: string }).delta);
    expect(deltas).toEqual(['a', 'b']);
    expect(parts.some((part) => part.type === 'finish')).toBe(true);
  });

  it('纯注释流（无 data 行）→ 仅保活标记与常规收尾分片', async () => {
    const parts = await collect(': ping\n\n: ping\n\n');
    const rawParts = parts.filter((part) => part.type === 'raw');
    expect(rawParts).toHaveLength(2);
    expect(parts.some((part) => part.type === 'error')).toBe(false);
    expect(parts.some((part) => part.type === 'finish')).toBe(true);
  });

  it('data 帧 {"type":"ping"} → 产出保活 raw part（心跳盲区补识别）', async () => {
    const parts = await collect(
      'data: {"choices":[{"delta":{"content":"a"}}]}\n\n' +
        'data: {"type":"ping"}\n\n' +
        'data: {"choices":[{"delta":{"content":"b"},"finish_reason":"stop"}]}\n\n',
    );
    const keepaliveParts = parts.filter(
      (part) =>
        part.type === 'raw' &&
        ((part as { rawValue?: Record<string, unknown> }).rawValue?.sseKeepalive === true),
    );
    expect(keepaliveParts).toHaveLength(1);
    const deltas = parts
      .filter((part) => part.type === 'text-delta')
      .map((part) => (part as { delta: string }).delta);
    expect(deltas).toEqual(['a', 'b']);
    expect(parts.some((part) => part.type === 'error')).toBe(false);
  });

  it('普通无 choices 无保活语义的 data 帧仍静默丢弃（语义不变）', async () => {
    const parts = await collect('data: {"id":"c1","object":"chat.completion.chunk"}\n\n');
    expect(parts.filter((part) => part.type === 'raw')).toHaveLength(0);
    expect(parts.some((part) => part.type === 'error')).toBe(false);
  });
});

describe('parseSseStream（既有消费回归）', () => {
  it('usage-only 尾帧照常消费（无错误产出，finish 携带用量）', async () => {
    const parts = await collect(
      'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\n' +
        'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":5}}\n\n' +
        'data: [DONE]\n\n',
    );
    expect(parts.some((part) => part.type === 'error')).toBe(false);
    const finish = parts.find((part) => part.type === 'finish') as {
      usage?: { inputTokens?: { total?: number }; outputTokens?: { total?: number } };
    };
    expect(finish?.usage?.inputTokens?.total).toBe(3);
    expect(finish?.usage?.outputTokens?.total).toBe(5);
  });

  it('[DONE] 与空块保持静默', async () => {
    const parts = await collect('data: [DONE]\n\n\n\n');
    expect(parts.filter((part) => part.type !== 'stream-start' && part.type !== 'finish')).toHaveLength(0);
  });

  it('usage 缓存读取/写入归属（cached_tokens + cache_creation）', async () => {
    const parts = await collect(
      'data: {"choices":[],"usage":{"prompt_tokens":1000,"completion_tokens":50,' +
        '"prompt_tokens_details":{"cached_tokens":400},' +
        '"cache_creation_input_tokens":100}}\n\n',
    );
    const finish = parts.find((part) => part.type === 'finish') as {
      usage?: {
        inputTokens?: {
          cacheRead?: number;
          cacheWrite?: number;
          noCache?: number;
        };
      };
    };
    expect(finish?.usage?.inputTokens?.cacheRead).toBe(400);
    expect(finish?.usage?.inputTokens?.cacheWrite).toBe(100);
    expect(finish?.usage?.inputTokens?.noCache).toBe(500);
  });

  it('工具参数增量逐帧产出且与最终入参一致', async () => {
    const parts = await collect(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1",' +
        '"function":{"name":"read","arguments":"{\\"path\\":"}}]}}]}\n\n' +
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,' +
        '"function":{"arguments":"\\"a.ts\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
    );
    const deltas = parts
      .filter((part) => part.type === 'tool-input-delta')
      .map((part) => (part as { delta: string }).delta);
    expect(deltas.length).toBeGreaterThan(1);
    const toolCall = parts.find((part) => part.type === 'tool-call') as {
      input?: string;
    };
    expect(toolCall?.input).toBe('{"path":"a.ts"}');
    expect(deltas.join('')).toBe(toolCall?.input);
    const start = parts.find((part) => part.type === 'tool-input-start') as {
      id?: string;
    };
    const end = parts.find((part) => part.type === 'tool-input-end') as {
      id?: string;
    };
    expect(start?.id).toBe('call_1');
    expect(end?.id).toBe('call_1');
  });
});
