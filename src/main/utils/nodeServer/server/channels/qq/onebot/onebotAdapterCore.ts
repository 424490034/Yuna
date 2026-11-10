// src/main/utils/nodeServer/server/channels/qq/onebot/onebotAdapterCore.ts
// info OneBot 适配器纯函数核心：配置归一解析与入站帧映射（无 IO / 无 electron，可独立单测）

import type {
  InboundMessage,
  InboundPart,
} from '../../types';
import type { OneBotEventFrame } from './onebotProtocol';
import { extractImageSegments, extractPlainText } from './onebotProtocol';
import {
  stripLeadingMentionPlaceholders,
  type LeadingMentionStripOptions,
} from './onebotMention';
import {
  ONEBOT_DEFAULT_PORT,
  ONEBOT_DEFAULT_QUIET_END,
  ONEBOT_DEFAULT_QUIET_START,
  ONEBOT_DEFAULT_SPAM_MAX_MESSAGES,
  ONEBOT_DEFAULT_SPAM_WINDOW_MS,
  ONEBOT_DEFAULT_VOICE_MAX_CHARS,
  type OneBotAgentToolRole,
  type OneBotConfig,
} from '../onebot.types';
import {
  DEFAULT_AGENT_TOOLS_ROLE,
  DEFAULT_GROUP_ADMIN_ITEMS,
  DEFAULT_OPERATION_ITEMS,
  DEFAULT_TOKEN_SAVING_THRESHOLD,
} from './onebotFeatureGateCore';
import {
  normalizeLocalSttTier,
  type LocalSttTier,
} from '../../../../../../../shared/ide/voiceSttSettings';
import { normalizeLocalTtsModel } from '../../../../../../../shared/ide/voiceTtsSettings';
import { extractVoiceSegments, VOICE_DISABLED_HINT } from './onebotVoiceInbound';

// info 读取正整数，非法回落默认值
function readPositiveInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

// info 读取 HH:mm 时刻，非法回落默认值
function readHourMinute(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(value.trim())
    ? value.trim()
    : fallback;
}

// info 从 ChannelConfig 解析 OneBot 桥接配置（缺失/非法抛可读错误）
/** 读取布尔子项映射，缺省沿用默认全关 */
function readBoolItems<T extends string>(
  value: unknown,
  defaults: Record<T, boolean>,
): Partial<Record<T, boolean>> {
  const result: Partial<Record<T, boolean>> = {};
  if (!value || typeof value !== 'object') {
    return result;
  }
  const source = value as Record<string, unknown>;
  for (const key of Object.keys(defaults) as T[]) {
    result[key] = source[key] === true;
  }
  return result;
}

/** 归一化 agent 工具角色 */
function readAgentToolRole(value: unknown): OneBotAgentToolRole {
  return value === 'member' || value === 'admin' || value === 'owner'
    ? value
    : DEFAULT_AGENT_TOOLS_ROLE;
}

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
  // info 语音回复文本上限：仅接受正数，向下取整，非法回落默认值
  const voiceMaxChars =
    typeof source.voiceMaxChars === 'number' &&
    Number.isFinite(source.voiceMaxChars) &&
    source.voiceMaxChars > 0
      ? Math.floor(source.voiceMaxChars)
      : ONEBOT_DEFAULT_VOICE_MAX_CHARS;
  // info 安静时段区间原始对象（缺失/非法按空对象处理）
  const quietRange =
    source.quietHoursRange &&
    typeof source.quietHoursRange === 'object' &&
    !Array.isArray(source.quietHoursRange)
      ? (source.quietHoursRange as Record<string, unknown>)
      : {};
  return {
    port: typeof source.port === 'number' && source.port > 0 ? source.port : ONEBOT_DEFAULT_PORT,
    ...(typeof source.accessToken === 'string' && source.accessToken ? { accessToken: source.accessToken } : {}),
    allowUsers: strList(source.allowUsers),
    allowGroups: strList(source.allowGroups),
    replyOnlyWhenMentioned: source.replyOnlyWhenMentioned !== false,
    mentionAliases: strList(source.mentionAliases),
    ownerIds: strList(source.ownerIds),
    adminIds: strList(source.adminIds),
    approvalRelayEnabled: source.approvalRelayEnabled === true,
    voiceInputEnabled: source.voiceInputEnabled === true,
    voiceSttTier: normalizeLocalSttTier(source.voiceSttTier),
    // info 仅合法显式值视为显式配置，非法/缺失跟随全局当前档位
    voiceSttTierExplicit:
      source.voiceSttTier === 'tiny' ||
      source.voiceSttTier === 'base' ||
      source.voiceSttTier === 'small',
    voiceOutputEnabled: source.voiceOutputEnabled === true,
    // info 非法/缺失模型回退默认本地模型
    voiceModel: normalizeLocalTtsModel(source.voiceModel),
    ...(typeof source.voiceName === 'string' && source.voiceName.trim()
      ? { voiceName: source.voiceName.trim() }
      : {}),
    voiceMaxChars,
    historyArchiveEnabled: source.historyArchiveEnabled !== false,
    historySearchEnabled: source.historySearchEnabled === true,
    antiRecallEnabled: source.antiRecallEnabled !== false,
    spamGuardEnabled: source.spamGuardEnabled === true,
    spamGuardMaxMessages: readPositiveInt(
      source.spamGuardMaxMessages,
      ONEBOT_DEFAULT_SPAM_MAX_MESSAGES,
    ),
    spamGuardWindowMs: readPositiveInt(source.spamGuardWindowMs, ONEBOT_DEFAULT_SPAM_WINDOW_MS),
    sensitiveWords: strList(source.sensitiveWords),
    quietHoursEnabled: source.quietHoursEnabled === true,
    quietHoursRange: {
      start: readHourMinute(quietRange.start, ONEBOT_DEFAULT_QUIET_START),
      end: readHourMinute(quietRange.end, ONEBOT_DEFAULT_QUIET_END),
      weekdaysOnly: quietRange.weekdaysOnly === true,
    },
    quietHoursMode: source.quietHoursMode === 'silent' ? 'silent' : 'notice',
    groupAdminEnabled: source.groupAdminEnabled === true,
    groupAdminItems: readBoolItems(source.groupAdminItems, DEFAULT_GROUP_ADMIN_ITEMS),
    operationsEnabled: source.operationsEnabled === true,
    operationItems: readBoolItems(source.operationItems, DEFAULT_OPERATION_ITEMS),
    tokenSavingEnabled: source.tokenSavingEnabled === true,
    tokenSavingThreshold: readPositiveInt(
      source.tokenSavingThreshold,
      DEFAULT_TOKEN_SAVING_THRESHOLD,
    ),
    agentToolsEnabled: source.agentToolsEnabled === true,
    agentToolsRoleAccess: readAgentToolRole(source.agentToolsRoleAccess),
    ...(typeof source.webhookToken === 'string' && source.webhookToken.trim()
      ? { webhookToken: source.webhookToken.trim() }
      : {}),
  };
}

// info 解析语音转写实际档位：未显式配置时跟随全局当前档位
export function resolveOneBotSttTier(
  config: Pick<OneBotConfig, 'voiceSttTier' | 'voiceSttTierExplicit'>,
  currentTier: LocalSttTier,
): LocalSttTier {
  return config.voiceSttTierExplicit ? config.voiceSttTier : currentTier;
}

// info 纯转发消息在未注入展开结果时的占位正文
const FORWARD_PLACEHOLDER = '[合并转发消息]';

export type { LeadingMentionStripOptions };
export { stripLeadingMentionPlaceholders };

// info 入站映射可注入选项
export interface ParseInboundOptions {
  // info 适配器拉取到的合并转发展开正文
  forwardText?: string;
  // info 适配器产出的语音文本（转写结果或未开启提示）
  voiceText?: string;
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
  const hasVoice = extractVoiceSegments(frame).length > 0;
  // info 「无文本且无图片」早退移到转发/语音识别之后：存在 forward 或 record 段即视为有内容
  if (!text && images.length === 0 && !hasForward && !hasVoice) {
    return null;
  }
  // info 未显式注入语音文本时（如仅做纯映射），record 存在也给出未开启提示，避免空 parts
  const voiceText = options.voiceText ?? (hasVoice ? VOICE_DISABLED_HINT : undefined);
  const isGroup = frame.message_type === 'group' && typeof frame.group_id === 'number';
  const parts: InboundPart[] = [];
  if (hasForward) {
    const forwardText = options.forwardText?.trim() ?? '';
    parts.push({ type: 'text', text: forwardText || FORWARD_PLACEHOLDER });
  }
  if (text) {
    parts.push({ type: 'text', text });
  }
  if (voiceText) {
    parts.push({ type: 'text', text: voiceText });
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
    chatKind: isGroup ? 'group' : 'direct',
  };
}
