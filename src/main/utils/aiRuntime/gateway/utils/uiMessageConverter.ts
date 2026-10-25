// info gateway UIMessage → ModelMessage 转换
// info converter.toUIMessages 产出 AI SDK UIMessage（parts 结构），
// info 而 AiRuntimeCore.streamChat 的 contextMessages 需要 ModelMessage（content 结构）。
// info 此前 proxyStream 用 as unknown as ModelMessage[] 强转，UIMessage 无 content 字段，
// info 会被 sanitizeContextMessages 全部过滤 → 多轮历史消息静默丢失。
// info 本模块提供正确的结构转换：text/reasoning/file/tool-call/tool-result 全部映射。

import type {
  ReasoningPart,
  TextPart,
  ToolCallPart,
  ToolResultPart,
} from '@ai-sdk/provider-utils';
import type {
  DynamicToolUIPart,
  FileUIPart,
  ModelMessage,
  TextUIPart,
  UIMessage,
  UserContent,
} from 'ai';

// info 图片/文件 part（ModelMessage 侧）：URL 或 data URL 字符串
type ModelFilePart = { type: 'file'; data: string; mediaType: string };

// info 将 UIMessage[] 转换为 ModelMessage[]
// info 无法映射的消息（空 parts）返回 null 丢弃，避免下游 sanitize 报错
export function uiMessagesToModelMessages(messages: UIMessage[]): ModelMessage[] {
  const result: ModelMessage[] = [];
  for (const msg of messages) {
    const converted = uiMessageToModelMessage(msg);
    if (converted) result.push(converted);
  }
  return result;
}

// info 将 UIMessage 的 id 透传到 ModelMessage（请求前历史去重依据；请求装配后剔除）
function withMessageId(message: ModelMessage, id: string): ModelMessage {
  if (!id) return message;
  const carrier: Record<string, unknown> = { ...message };
  carrier.id = id;
  return carrier as unknown as ModelMessage;
}

// info 将单条 UIMessage 转换为 ModelMessage
// info system → { role:'system', content: text }；user/assistant → parts 逐项映射
function uiMessageToModelMessage(msg: UIMessage): ModelMessage | null {
  const parts = msg.parts ?? [];
  if (parts.length === 0) return null;

  if (msg.role === 'system') {
    const text = parts
      .filter((p): p is TextUIPart => p.type === 'text')
      .map((p) => p.text)
      .join('\n');
    return text ? withMessageId({ role: 'system', content: text }, msg.id) : null;
  }

  const content: (
    | TextPart
    | ModelFilePart
    | ReasoningPart
    | ToolCallPart
    | ToolResultPart
  )[] = [];

  for (const part of parts) {
    switch (part.type) {
      case 'text':
        content.push({ type: 'text', text: part.text });
        break;
      case 'reasoning':
        // info assistant 推理内容保留为 ReasoningPart（provider 可识别 thinking 块）
        content.push({ type: 'reasoning', text: part.text });
        break;
      case 'file': {
        // info 用户图片（OpenAI image_url / Gemini inline_data 等）→ file part
        const filePart = part as FileUIPart;
        content.push({
          type: 'file',
          data: filePart.url,
          mediaType: filePart.mediaType,
        });
        break;
      }
      case 'dynamic-tool': {
        // info 工具调用/结果（assistant 折叠了 tool-result）
        const dynamic = part as DynamicToolUIPart;
        if (dynamic.state === 'output-available') {
          content.push({
            type: 'tool-result',
            toolCallId: dynamic.toolCallId,
            toolName: dynamic.toolName,
            output: dynamic.output as ToolResultPart['output'],
          });
        } else {
          content.push({
            type: 'tool-call',
            toolCallId: dynamic.toolCallId,
            toolName: dynamic.toolName,
            input: dynamic.input ?? {},
          });
        }
        break;
      }
      default:
        // info source-url/source-document/data/step-start 等 UI 专用 part 不参与模型消息，跳过
        break;
    }
  }

  if (content.length === 0) return null;
  // info 单一文本 part → 字符串形式（ModelMessage content 支持 string，更简洁且与上游一致）
  if (content.length === 1 && content[0].type === 'text') {
    return withMessageId({ role: msg.role, content: content[0].text } as ModelMessage, msg.id);
  }
  return withMessageId({ role: msg.role, content } as ModelMessage, msg.id);
}

// info 从 UIMessage 提取多模态用户内容（UserContent）
// info 与 uiMessagesToModelMessages 共享 part 映射，供 userMessage（最后一条用户消息）使用
export function uiMessageToUserContent(msg: UIMessage): UserContent {
  const parts = msg.parts ?? [];
  const content: (TextPart | ModelFilePart)[] = [];

  for (const part of parts) {
    switch (part.type) {
      case 'text':
        content.push({ type: 'text', text: part.text });
        break;
      case 'file': {
        const filePart = part as FileUIPart;
        content.push({
          type: 'file',
          data: filePart.url,
          mediaType: filePart.mediaType,
        });
        break;
      }
      default:
        break;
    }
  }

  if (content.length === 0) return '';
  if (content.length === 1 && content[0].type === 'text') {
    return (content[0] as TextPart).text;
  }
  return content as UserContent;
}
