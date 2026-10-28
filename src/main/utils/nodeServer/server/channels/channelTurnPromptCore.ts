/**
 * channelTurnPromptCore — 渠道线程提示词与入站内容纯核心
 *
 * 负责入站文本提取、附件降级、Phase 2b 引用读取、系统提示词组装与
 * 外部内容安全包装去重。
 */

import type {
  ChannelConfig,
  ChannelThreadMode,
  InboundMessage,
} from './types';
import type { BotRuntimeProfile } from '../../../aiRuntime/ide/chat/botRuntimeCore';
import {
  buildBotSkillsPromptFragment,
  buildBotWorkspacePromptFragment,
} from '../../../aiRuntime/ide/chat/botRuntimeCore';
import { CHANNEL_SECURITY_PROMPT } from './constants';
import {
  wrapExternalContent,
  type ExternalContentMetadata,
} from './security/ExternalContentGuard';

/** 默认人设提示词 */
const DEFAULT_CHANNEL_SYSTEM_PROMPT =
  '你是一个通过消息渠道接入的 AI 助手。请简洁地回答用户问题。';

/** 上游安全包装固定提示前缀 */
const EXTERNAL_NOTICE_PREFIX = '[SECURITY NOTICE: 以下是来自外部';

/** 提取入站文本 */
export function extractInboundText(message: InboundMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
}

/** 构造附件文本降级（引用缺失时使用） */
export function buildAttachmentFallback(message: InboundMessage): string {
  const lines: string[] = [];
  const imageCount = message.parts.filter(
    (part) => part.type === 'image',
  ).length;
  if (imageCount > 0) {
    lines.push(`[用户发送了 ${imageCount} 张图片]`);
  }
  const fileNames = message.parts.flatMap((part) =>
    part.type === 'file' ? [part.filename || part.url || '未知文件'] : [],
  );
  if (fileNames.length > 0) {
    lines.push(`[用户发送了 ${fileNames.length} 个文件]`);
    lines.push(...fileNames);
  }
  return lines.join('\n');
}

/** 判断是否存在未摄取的原始附件 part */
export function hasRawAttachmentParts(message: InboundMessage): boolean {
  return message.parts.some(
    (part) => part.type === 'image' || part.type === 'file',
  );
}

/** 外部内容未包装时补包装（上游消息处理器已包装则原样返回） */
export function wrapExternalContentIfNeeded(
  text: string,
  metadata: ExternalContentMetadata,
): string {
  if (text.trimStart().startsWith(EXTERNAL_NOTICE_PREFIX)) {
    return text;
  }
  return wrapExternalContent(text, metadata);
}

/** 组装渠道系统提示词（保留安全策略为最强防御层） */
export function buildChannelTurnSystemPrompt(
  profile: BotRuntimeProfile,
  agentSystemPrompt: string,
): string {
  let systemPrompt =
    profile.systemPrompt || agentSystemPrompt || DEFAULT_CHANNEL_SYSTEM_PROMPT;
  const skillsFragment = buildBotSkillsPromptFragment(profile.skills);
  if (skillsFragment) {
    systemPrompt = `${systemPrompt}\n\n${skillsFragment}`;
  }
  const workspaceFragment = buildBotWorkspacePromptFragment(profile);
  if (workspaceFragment) {
    systemPrompt = `${systemPrompt}\n\n${workspaceFragment}`;
  }
  return `${systemPrompt}\n\n${CHANNEL_SECURITY_PROMPT}`;
}

/**
 * 解析渠道线程模式（缺省 thread）。
 *
 * 优先级：顶层 threadMode > custom.threadMode/thread_mode > bot_meta.threadMode > 默认 thread。
 * 显式 legacy 在所有层级均保留，用于回滚与逐账号兼容；存量记录未写字段时按 thread 处理。
 */
export function resolveChannelThreadMode(
  config: ChannelConfig,
): ChannelThreadMode {
  if (config.threadMode === 'thread' || config.threadMode === 'legacy') {
    return config.threadMode;
  }
  const custom = config.custom ?? {};
  const raw = custom.threadMode ?? custom.thread_mode;
  if (raw === 'thread' || raw === 'legacy') {
    return raw;
  }
  const rawMeta = custom.bot_meta;
  if (rawMeta) {
    try {
      const meta = JSON.parse(rawMeta) as Record<string, unknown>;
      if (meta.threadMode === 'thread' || meta.threadMode === 'legacy') {
        return meta.threadMode;
      }
    } catch {
      // info 元数据损坏时忽略，回落默认 thread
    }
  }
  return 'thread';
}
