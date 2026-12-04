// info Browser Relay v2 历史会话与恢复：列表校验、按目录过滤、恢复选择与旧版降级
// info 只包含纯逻辑，主进程与单测共用；旧 relay 缺少字段时返回空列表或去掉 resume

import {
  PAST_SESSIONS_PROTOCOL_VERSION,
  SESSION_RESUME_PROTOCOL_VERSION,
  isPanelPastSession,
  type PanelPastSession,
  type ToNativeHostMessage,
} from './protocol';

/** 历史会话默认有效期：七天 */
export const DEFAULT_PANEL_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 会话恢复降级原因 */
export type PanelSessionFallback = 'unknown-session' | 'expired-session';

/** 历史会话与恢复能力协商结果 */
export interface PanelSessionCapabilities {
  /** 是否支持历史会话列表 */
  pastSessions: boolean;
  /** 是否支持会话恢复 */
  resume: boolean;
}

/** 会话恢复选择结果 */
export interface PanelSessionResumeSelection {
  /** 是否命中可恢复会话 */
  ok: boolean;
  /** 命中的会话 */
  session?: PanelPastSession;
  /** 未命中时的降级原因 */
  fallback?: PanelSessionFallback;
}

/** 会话打开请求参数 */
export interface PanelOpenSessionInput {
  /** 会话启动目录 */
  cwd: string;
  /** 扩展标识 */
  extensionId: string;
  /** 待恢复的会话标识或路径 */
  resume?: string;
  /** 已知历史会话列表，缺省时不校验 resume */
  sessions?: unknown;
  /** 当前时间 */
  now?: number;
  /** 会话有效期 */
  maxAgeMs?: number;
}

/** 会话打开结果 */
export interface PanelOpenSessionResult {
  /** 原生消息主机 open 消息 */
  message: Extract<ToNativeHostMessage, { t: 'open' }>;
  /** resume 被丢弃时的原因 */
  fallback?: PanelSessionFallback;
}

/** 读取对象字段 */
function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 判断非空字符串 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** 判断版本号是否达到最低要求 */
function supportsProtocolVersion(value: unknown, minimum: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum;
}

/** 协商历史会话与恢复能力；旧 relay 缺字段时返回 false */
export function negotiatePanelSessionCapabilities(hello: unknown): PanelSessionCapabilities {
  const record = readRecord(hello);
  return {
    pastSessions: supportsProtocolVersion(
      record?.pastSessionsProtocol,
      PAST_SESSIONS_PROTOCOL_VERSION,
    ),
    resume: supportsProtocolVersion(record?.sessionResumeProtocol, SESSION_RESUME_PROTOCOL_VERSION),
  };
}

/** 规范化历史会话列表：丢弃畸形项并按 path 去重保留最新 */
export function normalizePanelPastSessions(value: unknown): PanelPastSession[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const byPath = new Map<string, PanelPastSession>();
  for (const item of value) {
    if (!isPanelPastSession(item)) {
      continue;
    }
    const existing = byPath.get(item.path);
    if (!existing || item.modified > existing.modified) {
      byPath.set(item.path, item);
    }
  }
  return [...byPath.values()].sort((left, right) => right.modified - left.modified);
}

/** 按目录过滤历史会话并去重 */
export function listPanelPastSessions(
  value: unknown,
  cwds: readonly string[],
): PanelPastSession[] {
  const wanted = new Set(cwds.filter((cwd) => isNonEmptyString(cwd)));
  if (wanted.size === 0) {
    return [];
  }
  return normalizePanelPastSessions(value).filter((session) => wanted.has(session.cwd));
}

/** 序列化历史会话列表 */
export function serializePanelPastSessions(value: unknown): string {
  return JSON.stringify(normalizePanelPastSessions(value));
}

/** 解析历史会话 JSON 行；不是 JSON 数组时返回 null */
export function parsePanelPastSessionsLine(line: string): PanelPastSession[] | null {
  if (!isNonEmptyString(line)) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(line) as unknown;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) {
    return null;
  }
  return normalizePanelPastSessions(parsed);
}

/** 解析 relay 返回的历史会话结果；缺失或畸形时降级为空列表 */
export function parsePanelPastSessionsResult(value: unknown): PanelPastSession[] {
  return normalizePanelPastSessions(value);
}

/** 选择可恢复的历史会话；未知或过期时返回降级原因 */
export function selectPanelSessionResume(input: {
  sessions: unknown;
  resumeId: string;
  now?: number;
  maxAgeMs?: number;
}): PanelSessionResumeSelection {
  if (!isNonEmptyString(input.resumeId)) {
    return { ok: false, fallback: 'unknown-session' };
  }
  const now = input.now ?? Date.now();
  const maxAgeMs =
    typeof input.maxAgeMs === 'number' ? input.maxAgeMs : DEFAULT_PANEL_SESSION_MAX_AGE_MS;
  const session = normalizePanelPastSessions(input.sessions).find(
    (item) => item.id === input.resumeId || item.path === input.resumeId,
  );
  if (!session) {
    return { ok: false, fallback: 'unknown-session' };
  }
  if (now - session.modified > maxAgeMs) {
    return { ok: false, fallback: 'expired-session' };
  }
  return { ok: true, session };
}

/** 构造 open 消息；resume 无效时丢弃并回退为新建会话 */
export function buildOpenSessionMessage(input: PanelOpenSessionInput): PanelOpenSessionResult {
  const message: Extract<ToNativeHostMessage, { t: 'open' }> = {
    t: 'open',
    cwd: input.cwd,
    extensionId: input.extensionId,
  };
  if (!isNonEmptyString(input.resume)) {
    return { message };
  }
  // info 未提供历史列表时信任调用方，保持旧链路可直接携带 resume
  if (input.sessions === undefined) {
    return { message: { ...message, resume: input.resume } };
  }
  const selection = selectPanelSessionResume({
    sessions: input.sessions,
    resumeId: input.resume,
    ...(input.now === undefined ? {} : { now: input.now }),
    ...(input.maxAgeMs === undefined ? {} : { maxAgeMs: input.maxAgeMs }),
  });
  if (!selection.ok || !selection.session) {
    return { message, ...(selection.fallback ? { fallback: selection.fallback } : {}) };
  }
  return { message: { ...message, resume: selection.session.path } };
}
