/**
 * IDE 云端消息与参数转换：OpenAI 兼容请求转为 IDE 语言模型调用参数。
 */
import {
  jsonSchema,
  tool,
  type ModelMessage,
  type ToolSet,
} from 'ai';
import type { createLanguageModel } from '../aiRuntime/core/modelFactory';

// 原始消息形状（来自本地模式与 OpenAI 兼容 API）
interface RawMessage {
  role?: unknown;
  content?: unknown;
  name?: unknown;
  tool_call_id?: unknown;
  tool_calls?: unknown;
}

// 原始工具形状
interface RawTool {
  type?: unknown;
  function?: { name?: unknown; description?: unknown; parameters?: unknown };
}

// 读取字符串字段
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// 把消息内容转为文本；非文本内容显式拒绝，避免静默丢图片或结构化片段
function contentText(content: unknown): string | null {
  if (content === undefined || content === null) return '';
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  const parts: string[] = [];
  for (const item of content) {
    if (!item || typeof item !== 'object') return null;
    const part = item as { type?: unknown; text?: unknown };
    if (part.type !== 'text' || typeof part.text !== 'string') return null;
    parts.push(part.text);
  }
  return parts.join('\n');
}

// 解析助手工具调用参数（JSON 字符串 → 对象）
function parseToolInput(raw: unknown): unknown {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
}

// 把 OpenAI 形状消息转成 IDE 语言模型输入
export function toIdeCloudModelMessages(rawMessages: unknown): ModelMessage[] | null {
  if (!Array.isArray(rawMessages)) return null;
  const out: ModelMessage[] = [];
  for (const raw of rawMessages as RawMessage[]) {
    const role = raw.role;
    const text = contentText(raw.content);
    if (text === null) return null;
    if (role === 'system') {
      out.push({ role: 'system', content: text });
    } else if (role === 'user') {
      out.push({ role: 'user', content: text });
    } else if (role === 'assistant') {
      const calls = Array.isArray(raw.tool_calls) ? raw.tool_calls : [];
      if (calls.length === 0) {
        out.push({ role: 'assistant', content: text });
        continue;
      }
      const parts: Extract<ModelMessage, { role: 'assistant' }>['content'] = [];
      if (text) parts.push({ type: 'text', text });
      for (const call of calls) {
        const item = call as {
          id?: unknown;
          function?: { name?: unknown; arguments?: unknown };
        };
        parts.push({
          type: 'tool-call',
          toolCallId: textOf(item.id),
          toolName: textOf(item.function?.name),
          input: parseToolInput(item.function?.arguments),
        });
      }
      out.push({ role: 'assistant', content: parts });
    } else if (role === 'tool') {
      const toolCallId = textOf(raw.tool_call_id);
      const toolName = textOf(raw.name);
      if (!toolCallId || !toolName) return null;
      out.push({
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId,
            toolName,
            output: { type: 'text', value: text },
          },
        ],
      });
    } else {
      return null;
    }
  }
  return out;
}

// 把 OpenAI 工具声明转成 IDE 语言模型工具集
export function toIdeCloudTools(rawTools: unknown): ToolSet | undefined {
  if (!Array.isArray(rawTools) || rawTools.length === 0) return undefined;
  const tools: ToolSet = {};
  for (const raw of rawTools as RawTool[]) {
    const definition = raw?.function;
    const name = textOf(definition?.name);
    if (!name) continue;
    const parameters = definition?.parameters;
    tools[name] = tool({
      description: textOf(definition?.description),
      inputSchema: jsonSchema(
        parameters && typeof parameters === 'object'
          ? (parameters as Record<string, unknown>)
          : { type: 'object', properties: {} },
      ),
    });
  }
  return Object.keys(tools).length > 0 ? tools : undefined;
}

// 从请求对象中读取有符号数值
function numberField(body: Record<string, unknown>, key: string): number | undefined {
  const value = body[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// 构造语言模型生成参数
export function generationOptions(
  body: Record<string, unknown>,
  model: ReturnType<typeof createLanguageModel>,
  messages: ModelMessage[],
): Record<string, unknown> {
  const tools = toIdeCloudTools(body.tools);
  const options: Record<string, unknown> = { model, messages };
  const temperature = numberField(body, 'temperature');
  if (temperature !== undefined) options.temperature = temperature;
  const topP = numberField(body, 'top_p');
  if (topP !== undefined) options.topP = topP;
  const topK = numberField(body, 'top_k');
  if (topK !== undefined) options.topK = topK;
  const presencePenalty = numberField(body, 'presence_penalty');
  if (presencePenalty !== undefined) options.presencePenalty = presencePenalty;
  const frequencyPenalty = numberField(body, 'frequency_penalty');
  if (frequencyPenalty !== undefined) options.frequencyPenalty = frequencyPenalty;
  const seed = numberField(body, 'seed');
  if (seed !== undefined) options.seed = seed;
  const maxOutputTokens = numberField(body, 'max_tokens') ?? numberField(body, 'max_completion_tokens');
  if (maxOutputTokens !== undefined) options.maxOutputTokens = maxOutputTokens;
  if (typeof body.stop === 'string') options.stopSequences = [body.stop];
  else if (Array.isArray(body.stop)) {
    const stops = body.stop.filter((item): item is string => typeof item === 'string' && item.length > 0);
    if (stops.length > 0) options.stopSequences = stops;
  }
  if (tools) options.tools = tools;
  return options;
}

// 为 JSON Schema 请求追加系统指令：IDE 语言模型通道对部分提供商的 Output.object 解析不稳定，
// 由调用方现有的容错 JSON 解析器解析模型文本中的 JSON。
export function withJsonSchemaInstruction(
  messages: ModelMessage[],
  body: Record<string, unknown>,
): ModelMessage[] {
  const responseFormat = body.response_format as
    | { type?: unknown; json_schema?: { schema?: unknown } }
    | undefined;
  if (
    responseFormat?.type !== 'json_schema' ||
    !responseFormat.json_schema?.schema ||
    typeof responseFormat.json_schema.schema !== 'object'
  ) {
    return messages;
  }
  const instruction = [
    'Return only a single JSON value that conforms to this JSON Schema.',
    'Do not wrap it in markdown fences and do not add commentary.',
    JSON.stringify(responseFormat.json_schema.schema),
  ].join('\n');
  return [{ role: 'system', content: instruction }, ...messages];
}
