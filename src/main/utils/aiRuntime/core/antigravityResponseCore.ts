/**
 * Antigravity 响应信封核心
 *
 * Cloud Code Assist 的响应比标准 Gemini 多一层 `{ response: ... }` 包装；
 * AI SDK google provider 只认顶层 candidates/usageMetadata，因此在适配层解包。
 * 口径：只剥一层 response 包装，内部字段（含未知扩展字段）原样保留；
 * 错误信封（error）与非包装载荷一律原样透传，交由上层错误分类处理。
 */

/** 执行 id 监听器（用于推进会话级 last_execution_id） */
export type AntigravityExecutionIdListener = (executionId: string) => void;

/** 解包 response 包装（非包装/错误载荷原样返回） */
export function unwrapAntigravityResponsePayload(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return payload;
  }
  const record = payload as Record<string, unknown>;
  // info 错误信封保留原始结构，避免破坏上游错误码/细节提取
  if (record.error !== undefined) return payload;
  const inner = record.response;
  if (!inner || typeof inner !== 'object' || Array.isArray(inner)) {
    return payload;
  }
  return inner;
}

/** 从解包后的载荷读取执行 id（缺失或非字符串时返回 undefined） */
export function readAntigravityExecutionId(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
  const record = payload as Record<string, unknown>;
  const executionId = record.responseId;
  return typeof executionId === 'string' && executionId.length > 0 ? executionId : undefined;
}

/** 通知执行 id 监听器（回调缺失时静默跳过） */
function notifyExecutionId(
  listener: AntigravityExecutionIdListener | undefined,
  executionId: string | undefined,
): void {
  if (listener && executionId) listener(executionId);
}

/** 转换单条 SSE 行（仅处理 data: JSON 行） */
export function transformAntigravitySseLine(
  line: string,
  onExecutionId?: AntigravityExecutionIdListener,
): string {
  const dataIndex = line.indexOf('data:');
  if (dataIndex < 0) return line;
  const prefix = line.slice(0, dataIndex);
  // info 仅接受「行首 data:」形态，避免误改普通文本
  if (prefix.trim().length > 0) return line;
  const payloadText = line.slice(dataIndex + 'data:'.length).trim();
  if (!payloadText || payloadText === '[DONE]') return line;
  try {
    const parsed: unknown = JSON.parse(payloadText);
    const unwrapped = unwrapAntigravityResponsePayload(parsed);
    notifyExecutionId(onExecutionId, readAntigravityExecutionId(unwrapped));
    if (unwrapped === parsed) return line;
    return `${prefix}${line.slice(dataIndex, dataIndex + 'data:'.length)} ${JSON.stringify(unwrapped)}`;
  } catch {
    // info 非法 JSON 行原样透传，由下游解析器报错
    return line;
  }
}

/** SSE 字节流逐行解包（保留跨分块的半行缓冲） */
function transformAntigravitySseStream(
  body: ReadableStream<Uint8Array>,
  onExecutionId?: AntigravityExecutionIdListener,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        let lineEnd = buffer.indexOf('\n');
        while (lineEnd >= 0) {
          const line = buffer.slice(0, lineEnd);
          buffer = buffer.slice(lineEnd + 1);
          controller.enqueue(
            encoder.encode(`${transformAntigravitySseLine(line, onExecutionId)}\n`),
          );
          lineEnd = buffer.indexOf('\n');
        }
      },
      flush(controller) {
        buffer += decoder.decode();
        if (buffer.length > 0) {
          controller.enqueue(encoder.encode(transformAntigravitySseLine(buffer, onExecutionId)));
        }
      },
    }),
  );
}

/**
 * 适配 Antigravity 响应：SSE 逐行解包、JSON 整体解包、其他类型原样返回
 *
 * @param response 上游响应
 * @param onExecutionId 执行 id 监听器（可选）
 * @returns 可供 AI SDK 消费的响应
 */
export async function adaptAntigravityResponse(
  response: Response,
  onExecutionId?: AntigravityExecutionIdListener,
): Promise<Response> {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('text/event-stream')) {
    if (!response.body) return response;
    return new Response(transformAntigravitySseStream(response.body, onExecutionId), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }
  if (contentType.includes('application/json')) {
    const text = await response.text();
    try {
      const parsed: unknown = JSON.parse(text);
      const unwrapped = unwrapAntigravityResponsePayload(parsed);
      notifyExecutionId(onExecutionId, readAntigravityExecutionId(unwrapped));
      return new Response(unwrapped === parsed ? text : JSON.stringify(unwrapped), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } catch {
      return new Response(text, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }
  }
  return response;
}
