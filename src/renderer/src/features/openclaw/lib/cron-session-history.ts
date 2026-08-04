/**
 * Cron 会话历史工具
 * 获取 cron 触发的会话历史，并在缺少 ACP replay 时投影为内存时间线
 */
import type { SessionNotification } from '@agentclientprotocol/sdk';
import { hostApi } from './host-api';
import type { RawMessage } from '../stores/chat/types';

/** 获取 cron 会话历史消息列表 */
export async function fetchCronSessionHistory(sessionKey: string, limit = 200): Promise<RawMessage[]> {
  const response = await hostApi.cron.sessionHistory({ sessionKey, limit });
  return Array.isArray(response.messages) ? response.messages : [];
}

/** 从消息 content 中提取纯文本 */
function getCronHistoryMessageText(content: RawMessage['content']): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const value = block as { type?: unknown; text?: unknown };
      return value.type === 'text' && typeof value.text === 'string' ? value.text : '';
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}

/**
 * 将 cron 会话历史摘要投影为 ACP 内存时间线结构
 * 仅在 OpenClaw 未返回 cron 基础会话的 ACP replay 时使用
 */
export function buildCronHistoryAcpNotifications(
  sessionKey: string,
  messages: RawMessage[],
): SessionNotification[] {
  return messages.flatMap((message, index): SessionNotification[] => {
    const text = getCronHistoryMessageText(message.content);
    if (!text) return [];
    const messageId = String(message.id ?? `cron-history-${index}`);
    if (message.role === 'user') {
      return [{
        sessionId: sessionKey,
        update: {
          sessionUpdate: 'user_message_chunk',
          messageId,
          content: { type: 'text', text },
        },
      }];
    }
    return [{
      sessionId: sessionKey,
      update: {
        sessionUpdate: 'agent_message_chunk',
        messageId,
        content: { type: 'text', text },
      },
    }];
  });
}

