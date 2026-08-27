import { CHANNEL_NAMES } from '../../types/channel';
import {
  containsOpenClawHeartbeatPollSentinel,
  isOpenClawHeartbeatAckText,
  OPENCLAW_HEARTBEAT_POLL_SENTINEL,
} from '../../../../../../main/utils/openclaw/shared/chat/openclaw-internal';
import { isCronSessionKey } from './cron-session-utils';
import type { ChatSession } from './types';

const CHANNEL_SESSION_SEGMENTS = new Set<string>(Object.keys(CHANNEL_NAMES));
const NON_USER_SESSION_LABELS = new Set(['clawx', 'main']);
// info 子智能体 ID 前缀（ID 本身含冒号，如 builtin:search / custom:slug，解析 session key 需拼回完整 ID）
const SUBAGENT_ID_PREFIXES = new Set(['builtin', 'custom']);

/**
 * 从 session key（agent:<agentId>:<sessionPart>）解析 Agent ID。
 * 子智能体 ID 含冒号，不能简单 split(':')[1]；
 * 识别 builtin/custom 前缀时拼回完整 ID（如 agent:builtin:search:main → builtin:search）。
 */
export function getAgentIdFromSessionKey(sessionKey: string): string {
  if (!sessionKey.startsWith('agent:')) return 'main';
  const parts = sessionKey.split(':');
  const first = parts[1] || 'main';
  if (SUBAGENT_ID_PREFIXES.has(first) && parts[2]) {
    return `${first}:${parts[2]}`;
  }
  return first;
}

/**
 * 从 session key 解析规范化前缀（agent:<agentId>），用于同一 Agent 下新建会话保持归属。
 */
export function getCanonicalPrefixFromSessionKey(sessionKey: string): string | null {
  if (!sessionKey.startsWith('agent:')) return null;
  return `agent:${getAgentIdFromSessionKey(sessionKey)}`;
}

function stripHeartbeatSentinel(value: string | undefined): string {
  return (value ?? '').replaceAll(OPENCLAW_HEARTBEAT_POLL_SENTINEL, '').trim();
}

function hasUserAuthoredSessionText(value: string | undefined, sessionKey: string): boolean {
  const text = stripHeartbeatSentinel(value);
  if (!text) return false;
  if (isOpenClawHeartbeatAckText(text)) return false;
  if (text === sessionKey) return false;
  return !NON_USER_SESSION_LABELS.has(text.toLowerCase());
}

/**
 * OpenClaw channel sessions use `agent:<id>:<channel>:...` (e.g. feishu DM keys).
 */
export function isChannelSessionKey(sessionKey: string): boolean {
  if (!sessionKey.startsWith('agent:')) return false;
  const parts = sessionKey.split(':');
  if (parts.length < 3) return false;
  return CHANNEL_SESSION_SEGMENTS.has(parts[2] ?? '');
}

export function isClawXDesktopSessionKey(sessionKey: string): boolean {
  return !isCronSessionKey(sessionKey) && !isChannelSessionKey(sessionKey);
}

/**
 * Gateway may register channel sessions before any real user message (e.g. bot
 * added to a group, webhook ping). Hide those placeholder entries from ClawX
 * sidebar — they have no preview text, no derived title, and no display name.
 */
export function isPlaceholderChannelSession(session: ChatSession): boolean {
  if (!isChannelSessionKey(session.key)) return false;
  if (session.lastMessagePreview?.trim()) return false;
  if (session.derivedTitle?.trim()) return false;
  if (session.displayName?.trim() && session.displayName !== session.key) return false;
  return true;
}

export function isOpenClawHeartbeatOnlySession(session: ChatSession): boolean {
  if (!isClawXDesktopSessionKey(session.key)) return false;

  const hasHeartbeat = [session.label, session.displayName, session.derivedTitle, session.lastMessagePreview]
    .some(containsOpenClawHeartbeatPollSentinel);
  if (!hasHeartbeat) return false;

  if (hasUserAuthoredSessionText(session.label, session.key)) return false;
  if (hasUserAuthoredSessionText(session.displayName, session.key)) return false;
  if (hasUserAuthoredSessionText(session.derivedTitle, session.key)) return false;
  if (hasUserAuthoredSessionText(session.lastMessagePreview, session.key)) return false;

  return true;
}

export function findHiddenOpenClawHeartbeatSession(sessionKey: string, sessions: ChatSession[]): ChatSession | null {
  const session = sessions.find((candidate) => candidate.key === sessionKey);
  return session && isOpenClawHeartbeatOnlySession(session) ? session : null;
}

export function shouldIncludeSessionInSidebarList(session: ChatSession): boolean {
  if (!session.key) return false;
  // Hide renderer-local placeholders created by New Chat until the first message
  // creates the backing ACP session (acknowledgeAcpSessionCreated clears the flag).
  if (session.createdLocally) return false;
  if (isOpenClawHeartbeatOnlySession(session)) return false;
  if (isChannelSessionKey(session.key)) {
    return !isPlaceholderChannelSession(session);
  }
  return true;
}
