// src/main/utils/nodeServer/server/channels/qq/onebot/onebotAdapterCore.ts
// info OneBot 适配器纯函数核心：配置归一解析与入站帧映射（无 IO / 无 electron，可独立单测）

import type {
  InboundMessage,
  InboundPart,
} from '../../types';
import type { OneBotEventFrame, OneBotMessageSegment } from './onebotProtocol';
import { extractImageSegments, extractPlainText } from './onebotProtocol';
import { parseForwardNodes } from './onebotForwardParser';
import { ONEBOT_DEFAULT_PORT, type OneBotConfig } from '../onebot.types';

// info 从 ChannelConfig 解析 OneBot 桥接配置（缺失/非法抛可读错误）
export function parseOneBotConfig(config: {
  custom?: Record<string, string>;
}): OneBotConfig {
  const raw = config.custom?.onebot_config;
  if (!raw) {
    throw new Error('缺少 onebot_config 配置（面板保存时应写入）');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('onebot_config 不是合法 JSON');
  }
  const source = (parsed ?? {}) as Record<string, unknown>;
  // info 宽松字符串数组读取（过滤非字符串与空白项）
  const strList = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
          .map((item) => item.trim())
      : [];
  return {
    port: typeof source.port === 'number' && source.port > 0 ? source.port : ONEBOT_DEFAULT_PORT,
    ...(typeof source.accessToken === 'string' && source.accessToken ? { accessToken: source.accessToken } : {}),
    allowUsers: strList(source.allowUsers),
    allowGroups: strList(source.allowGroups),
    replyOnlyWhenMentioned: source.replyOnlyWhenMentioned !== false,
    mentionAliases: strList(source.mentionAliases),
    ownerIds: strList(source.ownerIds),
    adminIds: strList(source.adminIds),
  };
}

// info 合并转发段展开为正文（无有效转发内容返回空串）
function extractForwardText(message: OneBotMessageSegment[]): string {
  return message
    .filter((segment) => segment?.type === 'forward')
    .map((segment) => segment.data?.id ?? segment.data)
    .map((id) => parseForwardNodes(id))
    .filter((result): result is NonNullable<ReturnType<typeof parseForwardNodes>> => result !== null && result.text !== '')
    .map((result) => result.text)
    .join('\n');
}

// info 事件帧 → 统一入站消息（纯函数；无有效内容返回 null）
export function parseInboundToMessage(frame: OneBotEventFrame): InboundMessage | null {
  const text = extractPlainText(frame);
  const images = extractImageSegments(frame);
  if (!text && images.length === 0) {
    return null;
  }
  const parts: InboundPart[] = [];
  if (text) {
    parts.push({ type: 'text', text });
  }
  for (const image of images) {
    parts.push({ type: 'image', url: image.url });
  }
  const isGroup = frame.message_type === 'group' && typeof frame.group_id === 'number';
  // info 合并转发段展开（有节点则并入正文，置于常规内容之前）
  const forwardText = Array.isArray(frame.message) ? extractForwardText(frame.message) : '';
  const mergedParts: InboundPart[] = forwardText
    ? [{ type: 'text', text: forwardText }, ...parts]
    : parts;
  return {
    channelType: 'onebot',
    externalChatId: isGroup ? `group:${frame.group_id}` : `private:${frame.user_id}`,
    externalMessageId: String(frame.message_id),
    externalUserId: String(frame.user_id),
    senderName: frame.sender?.card || frame.sender?.nickname || undefined,
    parts: mergedParts,
    receivedAt: Date.now(),
  };
}
