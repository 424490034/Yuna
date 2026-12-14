// info OpenCode 网关会话/请求身份解析（与 OpenCode Go 反代口径一致）
// info 会话：原生 x-opencode-session 原样透传；约定头/体内会话字段作种子派生 ses_；
// info 无显式会话时按 system+首条 user 内容哈希派生；均无则进程兜底。
// info 请求 id 每请求自增（msg_<seq>），不再由会话派生，避免上游把每轮视作同一请求、缓存命中被钉死

import { deriveOpencodeThreadIdSessionId } from '../../ide/chat/providerIdentityRuntime';
import { asRecord, conversationAnchor, type OpencodeProtocol } from './opencodeConversationAnchor';

/** 入站协议类型重新导出（调用方按路由协议传参） */
export type { OpencodeProtocol } from './opencodeConversationAnchor';

/** 会话/请求身份解析结果 */
export interface OpencodeSessionIdentity {
  /** 每会话稳定会话 id（原生透传 / 种子派生 / 内容哈希派生 / 兜底） */
  sessionId: string;
  /** 每请求唯一请求 id（msg_<seq>） */
  requestId: string;
  /** 会话来源：客户端显式（原生或约定）/ 内容哈希 / 进程兜底 */
  source: 'explicit' | 'content-hash' | 'fallback';
  /** 会话是否由客户端显式提供（false 表示内容哈希/兜底派生） */
  hadClientSession: boolean;
}

/** 会话 id 最大长度（最终放进 HTTP 头，需有限） */
const MAX_SESSION_ID_LENGTH = 128;

/** 会话 id 允许字符集（HTTP 头安全；显式 ses_/uuid 形均命中） */
const SESSION_ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;

/** 会话表容量上限（超出按插入序淘汰最旧，防长进程内存泄漏） */
const MAX_SESSIONS = 256;

/** OpenCode 原生会话头（其值已是 opencode 会话 id，原样透传保上游亲和） */
const NATIVE_SESSION_HEADER = 'x-opencode-session';

/** 约定会话头别名（其值为会话/线程标识，作为种子派生 ses_ 形） */
const SEED_SESSION_HEADERS = [
  'x-yuna-session',
  'x-session-id',
  'x-conversation-id',
  'x-thread-id',
] as const;

/** 会话表：bucket key → 每会话请求自增序号 */
const sessionSequences = new Map<string, number>();

/** 进程级兜底会话 id（无任何会话线索时使用，仅保证网关头存在性） */
const FALLBACK_SESSION_ID = deriveOpencodeThreadIdSessionId('yuna-gateway-fallback');

/** 读取单值头字符串（兼容大小写与数组头，Elysia/Node 头名通常已小写） */
function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const raw = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(raw)) {
    return (raw[0] ?? '').trim();
  }
  return typeof raw === 'string' ? raw.trim() : '';
}

/** 规范化会话 id（trim、长度上限、字符集校验），不合法返回 null */
function normalizeSessionId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_SESSION_ID_LENGTH) {
    return null;
  }
  return SESSION_ID_PATTERN.test(trimmed) ? trimmed : null;
}

/** 读取 OpenCode 原生会话头（命中合法值返回，供原样透传） */
function readNativeSession(
  headers: Record<string, string | string[] | undefined>,
): string | null {
  return normalizeSessionId(readHeader(headers, NATIVE_SESSION_HEADER));
}

/** 读取会话种子：约定头别名或请求体会话字段（兼容 snake/camel 与 metadata 嵌套） */
function readSeedSession(
  headers: Record<string, string | string[] | undefined>,
  body: unknown,
): string | null {
  for (const name of SEED_SESSION_HEADERS) {
    const id = normalizeSessionId(readHeader(headers, name));
    if (id) {
      return id;
    }
  }
  const record = asRecord(body);
  const metadata = asRecord(record.metadata);
  const candidates = [
    record.session_id,
    record.sessionId,
    record.conversation_id,
    record.conversationId,
    record.thread_id,
    record.threadId,
    metadata.session_id,
    metadata.sessionId,
    metadata.conversation_id,
    metadata.conversationId,
  ];
  for (const candidate of candidates) {
    const id = normalizeSessionId(candidate);
    if (id) {
      return id;
    }
  }
  return null;
}

/** 取 bucket 的下一个请求序号并落表（越界淘汰最旧） */
function nextRequestId(bucketKey: string): string {
  const next = (sessionSequences.get(bucketKey) ?? 0) + 1;
  sessionSequences.set(bucketKey, next);
  while (sessionSequences.size > MAX_SESSIONS) {
    const oldest = sessionSequences.keys().next();
    if (oldest.done) {
      break;
    }
    sessionSequences.delete(oldest.value);
  }
  return `msg_${next}`;
}

/**
 * 解析一次网关请求的 OpenCode 会话与请求身份。
 * - 原生 x-opencode-session 原样透传；
 * - 约定头/体内会话字段作种子派生确定性 ses_（同值稳定、跨重启稳定）；
 * - 否则按 system+首条 user 内容哈希派生；
 * - 仍无锚点则进程兜底；
 * - 请求 id 每请求自增，与上游 per-request 语义一致。
 */
export function resolveOpencodeSessionIdentity(input: {
  /** 入站请求头（Elysia 已小写化） */
  headers: Record<string, string | string[] | undefined>;
  /** 入站请求体（各协议 loose 结构） */
  body: unknown;
  /** 入站协议 */
  protocol: OpencodeProtocol;
}): OpencodeSessionIdentity {
  const nativeSession = readNativeSession(input.headers);
  if (nativeSession) {
    return {
      sessionId: nativeSession,
      requestId: nextRequestId(`explicit:${nativeSession}`),
      source: 'explicit',
      hadClientSession: true,
    };
  }
  const seed = readSeedSession(input.headers, input.body);
  if (seed) {
    const sessionId = deriveOpencodeThreadIdSessionId(seed);
    return {
      sessionId,
      requestId: nextRequestId(`explicit:${sessionId}`),
      source: 'explicit',
      hadClientSession: true,
    };
  }
  const anchor = conversationAnchor(input.protocol, input.body).trim();
  if (anchor) {
    const sessionId = deriveOpencodeThreadIdSessionId(anchor);
    return {
      sessionId,
      requestId: nextRequestId(`conv:${sessionId}`),
      source: 'content-hash',
      hadClientSession: false,
    };
  }
  return {
    sessionId: FALLBACK_SESSION_ID,
    requestId: nextRequestId('fallback'),
    source: 'fallback',
    hadClientSession: false,
  };
}

/** 测试用：清空会话表（隔离用例，不复位常量） */
export function __resetOpencodeSessionsForTest(): void {
  sessionSequences.clear();
}

/** 测试用：读取当前会话表条目数（校验有界淘汰） */
export function __getOpencodeSessionCountForTest(): number {
  return sessionSequences.size;
}
