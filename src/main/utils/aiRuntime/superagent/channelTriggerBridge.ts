// info 渠道入口 → Trigger 翻译：IM 入站消息先落一条 Trigger，再继续原链路
// info 红线：只在原路径前加一层；任何异常都不影响本轮对话继续

import type { InboundMessage, InboundPart } from '../../nodeServer/server/channels/types';
import { deriveThreadKey } from './idsCore';
import { recordTrigger } from './runtimeCore';
import { resolveSuperAgentStateDir } from './stateDir';

/** 渠道消息触发者种类 */
type ChannelActorKind = 'human' | 'bot';

/**
 * 提取入站消息的可见文本（优先文本 part，其次首条非文本提示）。
 * @param message 入站消息
 * @returns 预览文本
 */
function previewOf(message: InboundMessage): string {
  const textPart = message.parts.find((part: InboundPart) => part.type === 'text');
  if (textPart && textPart.type === 'text') {
    return textPart.text.trim();
  }
  const first = message.parts[0];
  return first ? `[${first.type}]` : '';
}

/**
 * 判断发送者是否为人（缺省按人，机器人由适配器在 rawMetadata 标注）。
 * @param message 入站消息
 * @returns 触发者种类
 */
function actorKindOf(message: InboundMessage): ChannelActorKind {
  const raw = message.rawMetadata ?? {};
  return raw.isBot === true || raw.senderType === 'bot' ? 'bot' : 'human';
}

/**
 * 把一条渠道入站消息投放为 Trigger（幂等：同一消息重复投递不会重复入库）。
 * @param message 入站消息
 * @param accountId 账号 id（渠道配置）
 * @returns 投放结果；状态目录不可用时为 skipped
 */
export function recordChannelTrigger(message: InboundMessage, accountId: string): string {
  const stateDir = resolveSuperAgentStateDir();
  if (!stateDir) {
    return 'skipped';
  }
  const actorKind = actorKindOf(message);
  return recordTrigger(
    {
      source: 'im',
      sourceId: `${message.channelType}:${accountId}`,
      actor: message.externalUserId,
      human: actorKind === 'human',
      objectId: message.externalMessageId,
      threadKey: deriveThreadKey({
        kind: 'channel',
        type: message.channelType,
        account: accountId,
        chat: message.externalChatId,
        ...(typeof message.rawMetadata?.topicId === 'string'
          ? { topic: message.rawMetadata.topicId }
          : {}),
      }),
      preview: previewOf(message),
      at: new Date(message.receivedAt).toISOString(),
      payload: {
        channelType: message.channelType,
        chatKind: message.chatKind,
        senderName: message.senderName,
      },
    },
    stateDir,
  );
}
