/**
 * channelChatKindCore — 渠道会话类型分类纯核心
 *
 * 入站消息优先使用适配器给出的 chatKind，缺失时按渠道与会话 id 做兼容推断；
 * 编排门禁只信任本模块的 direct 判定，不直接使用聊天 id 字符串。
 */

import type { ChannelChatKind } from './threads/channelThreadCore';
import type { InboundMessage } from './types';

/** 合法的会话类型集合 */
const CHAT_KINDS: ReadonlySet<ChannelChatKind> = new Set([
  'direct',
  'group',
  'channel',
  'unknown',
]);

/** 归一化会话类型；非法值返回 null */
export function normalizeChannelChatKind(value: unknown): ChannelChatKind | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase() as ChannelChatKind;
  return CHAT_KINDS.has(normalized) ? normalized : null;
}

/** 是否为私聊类型 */
export function isDirectChatKind(kind: ChannelChatKind | null | undefined): boolean {
  return kind === 'direct';
}

/** 从原始元数据读取飞书会话类型 */
function readFeishuChatKind(rawMetadata: unknown): ChannelChatKind | null {
  if (!rawMetadata || typeof rawMetadata !== 'object' || Array.isArray(rawMetadata)) {
    return null;
  }
  const raw = rawMetadata as Record<string, unknown>;
  const event = raw.event;
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    return null;
  }
  const message = (event as Record<string, unknown>).message;
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return null;
  }
  const chatType = (message as Record<string, unknown>).chat_type;
  if (chatType === 'p2p') {
    return 'direct';
  }
  if (chatType === 'group' || chatType === 'topic') {
    return 'group';
  }
  return null;
}

/** 从原始元数据读取 Telegram 会话类型 */
function readTelegramChatKind(rawMetadata: unknown): ChannelChatKind | null {
  if (!rawMetadata || typeof rawMetadata !== 'object' || Array.isArray(rawMetadata)) {
    return null;
  }
  const chat = (rawMetadata as Record<string, unknown>).chat;
  if (!chat || typeof chat !== 'object' || Array.isArray(chat)) {
    return null;
  }
  const type = (chat as Record<string, unknown>).type;
  if (type === 'private') {
    return 'direct';
  }
  if (type === 'group' || type === 'supergroup') {
    return 'group';
  }
  if (type === 'channel') {
    return 'channel';
  }
  return null;
}

/** 按渠道与会话 id 兼容推断会话类型 */
export function inferChannelChatKind(
  channelType: string,
  externalChatId: string,
): ChannelChatKind {
  const type = channelType.trim().toLowerCase();
  const chatId = externalChatId.trim();
  if (!chatId) {
    return 'unknown';
  }
  switch (type) {
    case 'qq':
      // info QQ 统一入站 id 带 c2c/group/channel/dm 前缀
      if (chatId.startsWith('c2c:') || chatId.startsWith('dm:')) {
        return 'direct';
      }
      if (chatId.startsWith('group:')) {
        return 'group';
      }
      if (chatId.startsWith('channel:')) {
        return 'channel';
      }
      return 'unknown';
    case 'onebot':
      // info OneBot 群聊带 group: 前缀，私聊带 private: 前缀
      if (chatId.startsWith('group:')) {
        return 'group';
      }
      if (chatId.startsWith('private:')) {
        return 'direct';
      }
      return 'unknown';
    case 'telegram':
      // info Telegram 群/频道 chatId 为负数
      return chatId.startsWith('-') ? 'group' : 'direct';
    case 'feishu':
      return chatId.startsWith('oc_') ? 'group' : 'unknown';
    case 'wechat':
      return 'direct';
    default:
      return 'unknown';
  }
}

/** 解析入站消息会话类型；显式 chatKind 优先 */
export function resolveInboundChatKind(
  message: Pick<InboundMessage, 'channelType' | 'externalChatId' | 'chatKind' | 'rawMetadata'>,
): ChannelChatKind {
  const explicit = normalizeChannelChatKind(message.chatKind);
  if (explicit) {
    return explicit;
  }
  const type = message.channelType.trim().toLowerCase();
  if (type === 'feishu') {
    const fromMetadata = readFeishuChatKind(message.rawMetadata);
    if (fromMetadata) {
      return fromMetadata;
    }
  }
  if (type === 'telegram') {
    const fromMetadata = readTelegramChatKind(message.rawMetadata);
    if (fromMetadata) {
      return fromMetadata;
    }
  }
  return inferChannelChatKind(message.channelType, message.externalChatId);
}
