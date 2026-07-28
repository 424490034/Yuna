// info 用于判断消息是否可以被删除，不可用时返回原因文本

// info 删除不可用原因类型
export type MessageDeleteUnavailableReason = 'root-unavailable' | 'message-unavailable' | 'first-turn';

// info 删除可用性
export interface MessageDeleteAvailability {
  enabled: boolean;
  reason?: MessageDeleteUnavailableReason;
}

/**
 * getMessageDeleteUnavailableText — 获取删除不可用的原因文本。
 *
 * @param reason - 删除不可用原因
 * @returns 原因文本，可用时返回 undefined
 */
export function getMessageDeleteUnavailableText(
  reason: MessageDeleteUnavailableReason | undefined,
): string | undefined {
  if (reason === 'root-unavailable') return '该消息无法删除（根消息）';
  if (reason === 'message-unavailable') return '该消息无法删除';
  if (reason === 'first-turn') return '首轮消息不支持删除';
  return undefined;
}

/**
 * getMessageDeleteAvailability — 判断消息是否可删除。
 *
 * @param messageIndex - 消息在列表中的索引
 * @param totalMessages - 消息总数
 * @param isRootMessage - 是否为根消息
 * @param isFirstTurn - 是否为首轮消息
 * @returns 删除可用性
 */
export function getMessageDeleteAvailability(
  messageIndex: number,
  totalMessages: number,
  isRootMessage: boolean,
  isFirstTurn: boolean,
): MessageDeleteAvailability {
  if (isRootMessage && totalMessages <= 1) {
    return { enabled: false, reason: 'root-unavailable' };
  }
  if (isFirstTurn) {
    return { enabled: false, reason: 'first-turn' };
  }
  return { enabled: true };
}