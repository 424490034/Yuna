// src/main/utils/nodeServer/server/channels/qq/onebot/onebotAdapterCore.ts
// info OneBot 适配器纯函数核心：配置归一解析与入站帧映射（无 IO / 无 electron，可独立单测）

import type {
  InboundMessage,
  InboundPart,
} from '../../types';
import type { OneBotEventFrame } from './onebotProtocol';
import { extractImageSegments, extractPlainText } from './onebotProtocol';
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

// info 纯转发消息在未注入展开结果时的占位正文
const FORWARD_PLACEHOLDER = '[合并转发消息]';

// info 前导 mention 剥离选项
export interface LeadingMentionStripOptions {
  // info 机器人自身账号（保留字段，供后续精确匹配扩展）
  selfId?: string;
  // info 纯文本 @ 别名（仅在别名后紧跟斜杠命令时剥离一次）
  aliases?: string[];
}

// info 入站映射可注入选项
export interface ParseInboundOptions {
  // info 适配器拉取到的合并转发展开正文
  forwardText?: string;
  // info 群聊前导 mention / 别名剥离规则
  stripLeadingMentions?: LeadingMentionStripOptions;
}

// info 识别 forward 段携带的字符串 id 列表（纯函数）
export function extractForwardIds(message: OneBotEventFrame['message']): string[] {
  if (!Array.isArray(message)) {
    return [];
  }
  return message
    .filter((segment) => segment?.type === 'forward')
    .map((segment) => segment.data?.id)
    .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
    .map((id) => id.trim());
}

// info 剥离开头连续的 mention 占位（@数字 / @全体成员），以及后接斜杠命令的别名前缀
export function stripLeadingMentionPlaceholders(
  text: string,
  options: LeadingMentionStripOptions = {},
): string {
  let result = text.trimStart();
  // info 连续 mention 占位全部剥离
  for (;;) {
    const match = result.match(/^@(?:\d+|全体成员)\s*/);
    if (!match) {
      break;
    }
    result = result.slice(match[0].length).trimStart();
  }
  // info 别名仅在后接斜杠命令时剥离一次，避免误伤普通正文
  for (const alias of options.aliases ?? []) {
    const normalized = alias.trim();
    if (!normalized || !result.startsWith(normalized)) {
      continue;
    }
    const rest = result.slice(normalized.length).trimStart();
    if (rest.startsWith('/')) {
      result = rest;
      break;
    }
  }
  return result;
}

// info 事件帧 → 统一入站消息（纯函数；无有效内容或缺少 message_id 返回 null）
export function parseInboundToMessage(
  frame: OneBotEventFrame,
  options: ParseInboundOptions = {},
): InboundMessage | null {
  // info message_id 是去重与回执主键，缺失即无法安全处理
  if (typeof frame.message_id !== 'number' || !Number.isFinite(frame.message_id)) {
    return null;
  }
  const rawText = extractPlainText(frame);
  const text = options.stripLeadingMentions
    ? stripLeadingMentionPlaceholders(rawText, options.stripLeadingMentions)
    : rawText;
  const images = extractImageSegments(frame);
  const hasForward = extractForwardIds(frame.message).length > 0;
  // info 「无文本且无图片」早退移到转发识别之后：存在 forward 段即视为有内容
  if (!text && images.length === 0 && !hasForward) {
    return null;
  }
  const isGroup = frame.message_type === 'group' && typeof frame.group_id === 'number';
  const parts: InboundPart[] = [];
  if (hasForward) {
    const forwardText = options.forwardText?.trim() ?? '';
    parts.push({ type: 'text', text: forwardText || FORWARD_PLACEHOLDER });
  }
  if (text) {
    parts.push({ type: 'text', text });
  }
  for (const image of images) {
    parts.push({ type: 'image', url: image.url });
  }
  return {
    channelType: 'onebot',
    externalChatId: isGroup ? `group:${frame.group_id}` : `private:${frame.user_id}`,
    externalMessageId: String(frame.message_id),
    externalUserId: String(frame.user_id),
    senderName: frame.sender?.card || frame.sender?.nickname || undefined,
    parts,
    receivedAt: Date.now(),
  };
}
