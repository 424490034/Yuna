/**
 * channelTurnPromptCore — 渠道线程提示词与入站内容纯核心
 *
 * 负责入站文本提取、附件降级、Phase 2b 引用读取、系统提示词组装与
 * 外部内容安全包装去重。
 */

import type { InboundMessage } from './types';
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

/** 文件转换回发指引（用户发文件时注入，配合 filee 工具族与 send_file_to_channel） */
const CHANNEL_FILE_CONVERT_PROMPT = [
  '[文件处理指引]',
  '- 用户消息中出现 `[文件附件: .yuna/ide-attachments/<文件名>]` 时，该相对路径基于附件目录，',
  '  绝对路径 = 附件目录 +去掉`.yuna/ide-attachments/`前缀的余段；先用工具查看或转换前请拼出绝对路径。',
  '- 用户要求转换文件格式时，优先使用 filee 工具族（mcp__filee_convert 提交、mcp__filee_convert_status 轮询），',
  '  目标格式直接给扩展名（如 pdf/webp）。',
  '- 转换完成后，务必调用 send_file_to_channel 工具把产物文件回发给用户（传产物绝对路径），',
  '  然后用一句话告知用户转换完成。',
].join('\n');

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
  options?: { hasFileAttachment?: boolean },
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
  // info 文件转换回发指引：仅当本轮携带文件附件时注入（控制提示词体积）
  if (options?.hasFileAttachment) {
    systemPrompt = `${systemPrompt}\n\n${CHANNEL_FILE_CONVERT_PROMPT}`;
  }
  return `${systemPrompt}\n\n${CHANNEL_SECURITY_PROMPT}`;
}
