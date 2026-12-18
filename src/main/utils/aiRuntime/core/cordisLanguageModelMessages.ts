/**
 * cordisLanguageModelMessages — 桥消息面转换。
 *
 * ai-sdk prompt → 官方 RequestMessage 契约：前置 system 提升顶层字段、
 * 中段 system 原位保留、用户图片/文件经附件服务落库、助手 file part
 * 投影占位文本、工具结果按块数组展开并绑定调用 id 与失败标记。
 */
import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';

import { convertFilePartToBlock, convertToolContentItem } from './cordisLanguageModelAttachment';
import type { CordisLlmContentBlock, CordisLlmRequestMessage } from './cordisLlmBridgeTypes';

/** 把 ai-sdk 工具调用入参折算为官方 JSON 字符串 */
function stringifyToolInput(input: unknown): string {
  if (typeof input === 'string') {
    return input;
  }
  try {
    return JSON.stringify(input ?? {});
  } catch {
    return '{}';
  }
}

/** 判断工具结果输出是否表示执行失败 */
function isToolResultError(output: unknown): boolean {
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return false;
  }
  const type = (output as Record<string, unknown>).type;
  return type === 'error-text' || type === 'error-json' || type === 'execution-denied';
}

/** 执行拒绝输出的占位文本 */
function deniedToolText(output: Record<string, unknown>): string {
  return typeof output.reason === 'string' && output.reason.length > 0
    ? `工具执行被拒绝：${output.reason}`
    : '工具执行被拒绝';
}

/** JSON 类输出折算文本（序列化失败回退 String） */
function jsonToolText(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * 工具结果输出 → 官方内容块数组
 *
 * text/json/execution-denied 折算文本；content 数组逐项展开
 * （text 直转、file-data/image-data 经附件服务落库、url/id 占位）；
 * 空文本块剔除，与官方「空内容回退 (no output)」语义一致。
 *
 * @param output ai-sdk 工具结果输出
 * @returns 官方内容块数组（可能为空）
 */
async function toolResultOutputToBlocks(output: unknown): Promise<CordisLlmContentBlock[]> {
  const all = await toolResultOutputToBlocksRaw(output);
  // info 空文本块不计入内容（官方 toolResultOf 空内容回退占位文本）
  const blocks = all.filter((block) => !(block.type === 'text' && block.text.length === 0));
  return blocks;
}

/** 工具结果输出 → 原始块展开（未剔空） */
async function toolResultOutputToBlocksRaw(output: unknown): Promise<CordisLlmContentBlock[]> {
  if (typeof output === 'string') {
    return output.length > 0 ? [{ type: 'text', text: output }] : [];
  }
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return [];
  }
  const record = output as Record<string, unknown>;
  if ((record.type === 'text' || record.type === 'error-text') && typeof record.value === 'string') {
    return [{ type: 'text', text: record.value }];
  }
  if ((record.type === 'json' || record.type === 'error-json') && record.value !== undefined) {
    return [{ type: 'text', text: jsonToolText(record.value) }];
  }
  if (record.type === 'execution-denied') {
    return [{ type: 'text', text: deniedToolText(record) }];
  }
  if (record.type === 'content' && Array.isArray(record.value)) {
    const blocks: CordisLlmContentBlock[] = [];
    for (const item of record.value) {
      blocks.push(await convertToolContentItem(item));
    }
    return blocks;
  }
  return [];
}

/** 用户消息内容 part 联合（从 prompt 消息联合提取 user 分支） */
type UserPromptPart = Extract<
  LanguageModelV3CallOptions['prompt'][number],
  { role: 'user' }
>['content'][number];

/** 转换用户消息（文本过滤空串、file part 经附件服务落库） */
async function convertUserMessage(content: readonly UserPromptPart[]): Promise<CordisLlmContentBlock[]> {
  const blocks: CordisLlmContentBlock[] = [];
  for (const part of content) {
    if (part.type === 'text') {
      if (part.text.length > 0) {
        blocks.push({ type: 'text', text: part.text });
      }
    } else if (part.type === 'file') {
      blocks.push(
        await convertFilePartToBlock({
          mediaType: part.mediaType,
          data: part.data,
          filename: part.filename,
        }),
      );
    }
  }
  return blocks;
}

/**
 * 把 ai-sdk prompt 转换为官方 GenerateOptions 消息契约
 *
 * 官方 LlmRuntime.forAdapter 读取 assistant.source.replayState、tool.toolCallId
 * 与 tool.source；缺失任一字段都会在适配器调用前抛 TypeError。前置连续
 * system 提升顶层字段（与 options.system 合并语义一致），中段 system 原位保留。
 *
 * @param prompt ai-sdk 提示消息列表
 * @param provider 目标 provider 路由 id
 * @param model 目标模型 id
 * @returns 顶层系统提示段与官方请求消息列表
 */
export async function convertPromptMessages(
  prompt: LanguageModelV3CallOptions['prompt'],
  provider: string,
  model: string,
): Promise<{ systemParts: string[]; messages: CordisLlmRequestMessage[] }> {
  const systemParts: string[] = [];
  const messages: CordisLlmRequestMessage[] = [];
  let messageIndex = 0;
  // info 前置连续 system 才提升顶层；出现过非 system 消息后即为中段系统提示
  let leadingSystem = true;
  for (const message of prompt) {
    if (message.role === 'system') {
      if (leadingSystem) {
        systemParts.push(message.content);
      } else {
        messages.push({
          id: `host-system-${messageIndex}`,
          role: 'system',
          content: [{ type: 'text', text: message.content }],
          source: { kind: 'system-prompt' },
        });
      }
      messageIndex += 1;
      continue;
    }
    leadingSystem = false;
    if (message.role === 'user') {
      messages.push({ role: 'user', content: await convertUserMessage(message.content) });
      messageIndex += 1;
      continue;
    }
    if (message.role === 'assistant') {
      const blocks: CordisLlmContentBlock[] = [];
      for (const part of message.content) {
        if (part.type === 'text') {
          if (part.text.length > 0) {
            blocks.push({ type: 'text', text: part.text });
          }
        } else if (part.type === 'reasoning') {
          if (part.text.length > 0) {
            blocks.push({ type: 'reasoning', text: part.text });
          }
        } else if (part.type === 'tool-call') {
          blocks.push({
            type: 'tool-call',
            id: part.toolCallId,
            name: part.toolName,
            arguments: stringifyToolInput(part.input),
          });
        } else if (part.type === 'file') {
          // info 官方文件块不外发任何 provider：助手 file part 投影占位文本
          const name = typeof part.filename === 'string' && part.filename ? ` ${part.filename}` : '';
          blocks.push({ type: 'text', text: `[文件附件${name}]` });
        } else if (part.type === 'tool-result') {
          blocks.push(...(await toolResultOutputToBlocks(part.output)));
        }
      }
      messages.push({
        id: `host-assistant-${messageIndex}`,
        role: 'assistant',
        content: blocks,
        source: { kind: 'model', provider, model },
      });
      messageIndex += 1;
      continue;
    }
    // info tool 角色：每个 tool-result 片段生成一条官方 ToolResultMessage
    for (const part of message.content) {
      if (part.type !== 'tool-result') {
        continue;
      }
      const blocks = await toolResultOutputToBlocks(part.output);
      messages.push({
        id: `host-tool-${messageIndex}-${part.toolCallId}`,
        role: 'tool',
        content: blocks.length > 0 ? blocks : [{ type: 'text', text: '(no output)' }],
        source: { kind: 'tool', callId: part.toolCallId },
        toolCallId: part.toolCallId,
        ...(isToolResultError(part.output) ? { isError: true } : {}),
      });
    }
    messageIndex += 1;
  }
  return { systemParts, messages };
}
