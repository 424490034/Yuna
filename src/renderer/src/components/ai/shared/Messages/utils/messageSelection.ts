// info 提供选择排序、导出视图创建、纯文本提取等纯函数
import type { YuanUIMessage } from '../../types/message';
import type { YuanMessagePart } from '../../types/parts';

// info 消息导出视图 — 用于导出/保存的扁平化消息结构
export interface MessageExportView {
  id: string;
  role: string;
  content: string;
  parts: YuanMessagePart[];
  createdAt: number;
}

/**
 * getOrderedSelectedMessageIds — 按可见消息顺序排列选中 ID。
 *
 * 将选中的消息 ID 按消息列表中的可见顺序排序，
 * 不存在的 ID 附加到末尾，保证输出顺序可预测。
 */
export function getOrderedSelectedMessageIds(
  messageIds: readonly string[],
  orderedMessages: readonly Pick<YuanUIMessage, 'id'>[],
): string[] {
  if (orderedMessages.length === 0) return [...messageIds];

  const selected = new Set(messageIds);
  const orderedIds = orderedMessages
    .filter((message) => selected.has(message.id))
    .map((message) => message.id);
  const orderedIdSet = new Set(orderedIds);

  return [...orderedIds, ...messageIds.filter((messageId) => !orderedIdSet.has(messageId))];
}

/**
 * createSelectedMessageExportViews — 从选中的消息创建导出视图列表。
 *
 * 按可见顺序排列选中消息，每一条消息创建一个 MessageExportView。
 */
export function createSelectedMessageExportViews(
  messageIds: readonly string[],
  orderedMessages: readonly YuanUIMessage[],
  partsByMessageId: Record<string, YuanMessagePart[]>,
): MessageExportView[] {
  const messageById = new Map(orderedMessages.map((message) => [message.id, message]));

  return getOrderedSelectedMessageIds(messageIds, orderedMessages)
    .map((messageId) => {
      const message = messageById.get(messageId);
      if (!message) return null;
      return createMessageExportView(message, partsByMessageId[messageId] ?? []);
    })
    .filter((message): message is MessageExportView => message !== null);
}

/**
 * createMessageExportView — 从消息和 parts 创建导出视图。
 */
export function createMessageExportView(
  message: YuanUIMessage,
  parts: YuanMessagePart[],
): MessageExportView {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    parts,
    createdAt: message.createdAt,
  };
}

/**
 * extractTextFromParts — 从 parts 数组中提取纯文本内容。
 *
 * 拼接所有 text 类型 part 的文本内容，忽略非文本 part。
 */
export function extractTextFromParts(parts: YuanMessagePart[]): string {
  return parts
    .filter((part): part is Extract<YuanMessagePart, { type: 'text' }> => part.type === 'text')
    .map((part) => part.text)
    .join('\n\n');
}

/**
 * getSelectedMessagesPlainText — 获取选中消息的纯文本拼接。
 *
 * 按可见顺序排列选中消息，提取每条消息的纯文本，
 * 以 "\n\n---\n\n" 分隔拼接。
 */
export function getSelectedMessagesPlainText(
  messageIds: readonly string[],
  orderedMessages: readonly YuanUIMessage[],
  partsByMessageId: Record<string, YuanMessagePart[]>,
): string {
  return getOrderedSelectedMessageIds(messageIds, orderedMessages)
    .map((messageId) => extractTextFromParts(partsByMessageId[messageId] ?? []))
    .filter(Boolean)
    .join('\n\n---\n\n');
}