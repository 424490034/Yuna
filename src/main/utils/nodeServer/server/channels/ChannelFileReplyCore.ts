/**
 * ChannelFileReplyCore — 渠道文件回发纯核心
 *
 * 职责：校验文件可发（存在/大小/渠道能力闸门），并执行 adapter.send 发送文件消息。
 * 不感知具体渠道协议（Telegram/飞书/OneBot 的 file 分支在各自适配器内）。
 */

import fs from 'node:fs';
import path from 'node:path';
import type { ChannelAdapter, OutboundMessage } from './types';
import { isFileOutboundContent } from './types';

// info 文件回发结果
export interface ChannelFileReplyResult {
  // info 是否成功
  ok: boolean;
  // info 渠道返回的 messageId（成功时）
  externalMessageId?: string;
  // info 失败原因（失败时）
  error?: string;
}

// info 文件回发最大体积（字节；Telegram 文档上限 50MB，取保守公共上限）
export const MAX_REPLY_FILE_BYTES = 50 * 1024 * 1024;

// info 校验待回发文件（存在、非空、不超上限；返回 null 表示合法）
export function validateReplyFile(absPath: string): string | null {
  if (!absPath || !path.isAbsolute(absPath)) {
    return '文件路径必须为绝对路径';
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(absPath);
  } catch {
    return `文件不存在: ${absPath}`;
  }
  if (!stat.isFile()) {
    return `路径不是文件: ${absPath}`;
  }
  if (stat.size === 0) {
    return '文件为空，无法发送';
  }
  if (stat.size > MAX_REPLY_FILE_BYTES) {
    return `文件超过 ${Math.round(MAX_REPLY_FILE_BYTES / 1024 / 1024)}MB 上限，无法发送`;
  }
  return null;
}

// info 通过适配器发送文件消息（闸门：能力声明 + 文件校验）
export async function sendFileViaAdapter(
  adapter: ChannelAdapter,
  externalChatId: string,
  absPath: string,
  options?: { replyToMessageId?: string; filename?: string },
): Promise<ChannelFileReplyResult> {
  // info 渠道能力闸门：不支持文件的渠道直接拒绝
  if (!adapter.capabilities.supportsFile) {
    return { ok: false, error: `渠道 ${adapter.channelType} 不支持发送文件` };
  }
  // info 文件校验
  const invalid = validateReplyFile(absPath);
  if (invalid) {
    return { ok: false, error: invalid };
  }
  const filename = options?.filename ?? path.basename(absPath);
  const message: OutboundMessage = {
    channelType: adapter.channelType,
    externalChatId,
    replyToMessageId: options?.replyToMessageId,
    content: { type: 'file', absPath, filename },
    isStreaming: false,
    // info 文件消息不走语音合成
    suppressVoice: true,
  };
  try {
    const result = await adapter.send(message);
    return { ok: true, externalMessageId: result.externalMessageId };
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

// info 收窄辅助：安全读取 file 消息字段（供适配器分支使用）
export function readFilePayload(
  content: unknown,
): { absPath: string; filename?: string } | null {
  if (!isFileOutboundContent(content as never)) return null;
  const file = content as Extract<import('./types').OutboundContent, { type: 'file' }>;
  return { absPath: file.absPath, filename: file.filename };
}
