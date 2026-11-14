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

// info 历史转换选项
export interface UIMessageConversionOptions {
  // info 保留 provider 元数据为 providerOptions（Gemini 原生回放：思考签名/调用 id 可回传上游）
  preserveProviderOptions?: boolean;
}

// info 将 UIMessage[] 转换为 ModelMessage[]
// info 无法映射的消息（空 parts）返回 null 丢弃，避免下游 sanitize 报错
export function uiMessagesToModelMessages(
  messages: UIMessage[],
  options: UIMessageConversionOptions = {},
): ModelMessage[] {
  const result: ModelMessage[] = [];
  for (const msg of messages) {
    const converted = uiMessageToModelMessage(msg, options);
    if (converted) result.push(converted);
  }
  return result;
}

// info 请求前历史变换依赖消息 id；转换结果保持 provider 线格式，不在网关层注入 id

// info 将单条 UIMessage 转换为 ModelMessage
// info system → { role:'system', content: text }；user/assistant → parts 逐项映射
function uiMessageToModelMessage(
  msg: UIMessage,
  options: UIMessageConversionOptions,
): ModelMessage | null {
  const parts = msg.parts ?? [];
  if (parts.length === 0) return null;
  // info 原生回放：UI part 的 providerMetadata 转为模型 part 的 providerOptions
  const keepProviderOptions = options.preserveProviderOptions === true;

  if (msg.role === 'system') {
    const text = parts
      .filter((p): p is TextUIPart => p.type === 'text')
      .map((p) => p.text)
      .join('\n');
    return text ? { role: 'system', content: text } : null;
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
        content.push({
          type: 'text',
          text: part.text,
          ...(keepProviderOptions && part.providerMetadata
            ? { providerOptions: part.providerMetadata }
            : {}),
        });
        break;
      case 'reasoning':
        // info assistant 推理内容保留为 ReasoningPart（provider 可识别 thinking 块）
        content.push({
          type: 'reasoning',
          text: part.text,
          ...(keepProviderOptions && part.providerMetadata
            ? { providerOptions: part.providerMetadata }
            : {}),
        });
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
            ...(keepProviderOptions && dynamic.callProviderMetadata
              ? { providerOptions: dynamic.callProviderMetadata }
              : {}),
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
    return { role: msg.role, content: content[0].text } as ModelMessage;
  }
  return { role: msg.role, content } as ModelMessage;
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
