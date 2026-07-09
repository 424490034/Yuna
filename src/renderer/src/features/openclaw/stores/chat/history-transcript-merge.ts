import { getMessageText } from './helpers';
import type { RawMessage } from './types';

/** chat.history 截断后缀匹配规则 */
const TRUNCATION_SUFFIXES = [
  /\n?\.\.\.\(truncated\)\.\.\.$/,
  /\n?…\(truncated\)…$/,
  /\n?\[chat\.history omitted: message too large\]$/,
];

/** 判断文本是否为 chat.history 截断结果 */
export function isTruncatedHistoryText(text: string): boolean {
  if (!text) return false;
  return TRUNCATION_SUFFIXES.some((pattern) => pattern.test(text));
}

/** 移除 chat.history 截断后缀 */
function stripTruncationSuffix(text: string): string {
  let result = text;
  for (const pattern of TRUNCATION_SUFFIXES) {
    result = result.replace(pattern, '');
  }
  return result;
}

/** 使用 transcript 内容替换被截断的 gateway 内容 */
function replaceTruncatedContent(
  gatewayContent: unknown,
  transcriptContent: unknown,
): unknown {
  if (typeof gatewayContent === 'string' && typeof transcriptContent === 'string') {
    if (!isTruncatedHistoryText(gatewayContent)) return gatewayContent;
    if (isTruncatedHistoryText(transcriptContent)) return gatewayContent;
    const gatewayPrefix = stripTruncationSuffix(gatewayContent);
    if (
      transcriptContent.length > gatewayPrefix.length
      && (transcriptContent.startsWith(gatewayPrefix) || gatewayPrefix.length >= 64)
    ) {
      return transcriptContent;
    }
    return gatewayContent;
  }

  if (!Array.isArray(gatewayContent) || !Array.isArray(transcriptContent)) {
    return gatewayContent;
  }

  const gatewayBlocks = gatewayContent as Array<{ type?: string; text?: string }>;
  const transcriptBlocks = transcriptContent as Array<{ type?: string; text?: string }>;
  if (gatewayBlocks.length !== transcriptBlocks.length) {
    const gatewayText = getMessageText(gatewayContent);
    const transcriptText = getMessageText(transcriptContent);
    if (isTruncatedHistoryText(gatewayText) && !isTruncatedHistoryText(transcriptText)) {
      const gatewayPrefix = stripTruncationSuffix(gatewayText);
      if (
        transcriptText.length > gatewayPrefix.length
        && (transcriptText.startsWith(gatewayPrefix) || gatewayPrefix.length >= 64)
      ) {
        return transcriptContent;
      }
    }
    return gatewayContent;
  }

  let changed = false;
  const mergedBlocks = gatewayBlocks.map((block, index) => {
    if (block.type !== 'text' || typeof block.text !== 'string') return block;
    const transcriptBlock = transcriptBlocks[index];
    if (transcriptBlock?.type !== 'text' || typeof transcriptBlock.text !== 'string') return block;
    const nextText = replaceTruncatedContent(block.text, transcriptBlock.text);
    if (nextText !== block.text) {
      changed = true;
      return { ...block, text: nextText as string };
    }
    return block;
  });

  return changed ? mergedBlocks : gatewayContent;
}

/** 构建历史消息匹配 key */
function messageMatchKey(message: RawMessage): string {
  if (message.id) return `id:${message.id}`;
  return `rt:${message.role}|${message.timestamp ?? ''}`;
}

/** 构建 transcript 消息索引 */
function buildTranscriptLookup(transcriptMessages: RawMessage[]): Map<string, RawMessage> {
  const lookup = new Map<string, RawMessage>();
  for (const message of transcriptMessages) {
    lookup.set(messageMatchKey(message), message);
  }
  return lookup;
}

/** 判断 gateway 历史是否需要 transcript 补全 */
export function gatewayHistoryNeedsTranscriptHydration(messages: RawMessage[]): boolean {
  return messages.some((message) => isTruncatedHistoryText(getMessageText(message.content)));
}

/** 合并 gateway 历史和 transcript 完整文本 */
export function mergeGatewayHistoryWithTranscript(
  gatewayMessages: RawMessage[],
  transcriptMessages: RawMessage[],
): RawMessage[] {
  if (gatewayMessages.length === 0 || transcriptMessages.length === 0) {
    return gatewayMessages;
  }

  const lookup = buildTranscriptLookup(transcriptMessages);
  return gatewayMessages.map((message, index) => {
    const transcriptMatch = lookup.get(messageMatchKey(message)) ?? transcriptMessages[index];
    if (!transcriptMatch) return message;

    const nextContent = replaceTruncatedContent(message.content, transcriptMatch.content);
    if (nextContent === message.content) return message;
    return { ...message, content: nextContent };
  });
}
