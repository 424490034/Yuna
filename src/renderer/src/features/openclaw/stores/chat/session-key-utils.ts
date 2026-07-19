/**
 * 会话 Key 工具函数
 * 区分 YuanX 桌面端会话、频道会话、Cron 会话，过滤占位频道会话
 */
import { CHANNEL_NAMES } from '../../types/channel';
import { isCronSessionKey } from './cron-session-utils';
import type { ChatSession } from './types';

/** 频道会话 key 的第三段集合（如 feishu、discord、dingtalk 等） */
const CHANNEL_SESSION_SEGMENTS = new Set<string>(Object.keys(CHANNEL_NAMES));

/**
 * 判断会话 key 是否为频道会话。
 * OpenClaw 频道会话格式为 `agent:<id>:<channel>:...`（如 feishu DM key）。
 */
export function isChannelSessionKey(sessionKey: string): boolean {
  if (!sessionKey.startsWith('agent:')) return false;
  const parts = sessionKey.split(':');
  if (parts.length < 3) return false;
  return CHANNEL_SESSION_SEGMENTS.has(parts[2] ?? '');
}

/** 判断会话 key 是否为 YuanX 桌面端原生会话（排除 cron 和频道会话） */
export function isClawXDesktopSessionKey(sessionKey: string): boolean {
  return !isCronSessionKey(sessionKey) && !isChannelSessionKey(sessionKey);
}

/**
 * 判断是否为占位频道会话。
 * Gateway 可能 在用户发送首条真实消息前就注册频道会话
 * （如 bot 被加入群组、webhook ping）。
 * 这些占位条目无预览文本、无派生标题、无显示名，应从侧边栏隐藏。
 */
export function isPlaceholderChannelSession(session: ChatSession): boolean {
  if (!isChannelSessionKey(session.key)) return false;
  if (session.lastMessagePreview?.trim()) return false;
  if (session.derivedTitle?.trim()) return false;
  if (session.displayName?.trim() && session.displayName !== session.key) {
    return false;
  }
  return true;
}

/** 判断会话是否应出现在侧边栏列表中 */
export function shouldIncludeSessionInSidebarList(
  session: ChatSession,
): boolean {
  if (!session.key) return false;
  // Hide renderer-local placeholders created by New Chat until the first message
  // creates the backing ACP session (acknowledgeAcpSessionCreated clears the flag).
  if (session.createdLocally) return false;
  if (isChannelSessionKey(session.key)) {
    return !isPlaceholderChannelSession(session);
  }
  return true;
}
