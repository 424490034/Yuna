/** IDE 主进程与插件会话窗口之间的公开事件协议。 */
import { parseDshStreamChunk } from './dshAssistantStream';
import { parseDshSessionEvent } from './dshSessionEventValidation';
import type {
  DshAssistantLiveChunkEvent, DshAssistantSettlementEntry, DshSessionEvent,
} from './dshSessionEventTypes';

/** 跨窗口事件通知使用的稳定判别字段。 */
export type DshSessionEventNotification =
  | { readonly type: 'dsh_session_event'; readonly threadId: string; readonly event: DshSessionEvent }
  | { readonly type: 'dsh_session_assistant_live_chunk'; readonly threadId: string; readonly event: DshAssistantLiveChunkEvent }
  | {
    readonly type: 'dsh_session_assistant_settlement';
    readonly threadId: string;
    readonly attemptId: string;
    readonly entry: DshAssistantSettlementEntry;
  };

/** 事件窗口读取请求；省略 fromSeq 时读取当前日志尾部。 */
export interface DshSessionEventPageRequest { readonly threadId: string; readonly fromSeq?: number; readonly limit?: number }

/** 宿主返回的连续持久事件页；变更版本由窗口在本地维护。 */
export interface DshSessionEventPage {
  readonly entries: readonly { readonly type: 'event'; readonly event: DshSessionEvent }[];
  readonly hasMore: boolean;
}

/** 宿主事件页成功响应。 */
export interface DshSessionEventPageSuccess { readonly ok: true; readonly window: DshSessionEventPage }

/** 宿主事件页失败响应。 */
export interface DshSessionEventPageFailure { readonly ok: false; readonly error: string }

/** 宿主事件页响应。 */
export type DshSessionEventPageResponse = DshSessionEventPageSuccess | DshSessionEventPageFailure;

/** 严格解析事件窗口读取请求，拒绝未知字段和非法游标。 */
export function parseDshSessionEventPageRequest(value: unknown): DshSessionEventPageRequest {
  if (!isRecord(value) || !isIdentity(value.threadId)) {
    throw new Error('invalid-session-event-page-thread');
  }
  const allowed = new Set(['threadId', 'fromSeq', 'limit']);
  if (Object.keys(value).some(key => !allowed.has(key))) {
    throw new Error('invalid-session-event-page-field');
  }
  if (Object.hasOwn(value, 'fromSeq') && !isNonNegativeSafeInteger(value.fromSeq)) {
    throw new Error('invalid-session-event-page-from-seq');
  }
  if (Object.hasOwn(value, 'limit')
    && (typeof value.limit !== 'number' || !Number.isSafeInteger(value.limit) || value.limit <= 0)) {
    throw new Error('invalid-session-event-page-limit');
  }
  return {
    threadId: value.threadId,
    ...Object.hasOwn(value, 'fromSeq') ? { fromSeq: value.fromSeq as number } : {},
    ...Object.hasOwn(value, 'limit') ? { limit: value.limit as number } : {},
  };
}

/** 严格解析宿主事件页响应，并验证页内序号连续。 */
export function parseDshSessionEventPageResponse(value: unknown): DshSessionEventPageResponse {
  if (!isRecord(value) || typeof value.ok !== 'boolean') {
    throw new Error('invalid-session-event-page-response');
  }
  if (!value.ok) {
    assertExactNotificationKeys(value, ['ok', 'error'], 'session event page failure');
    if (!isIdentity(value.error)) throw new Error('invalid-session-event-page-error');
    return { ok: false, error: value.error };
  }
  assertExactNotificationKeys(value, ['ok', 'window'], 'session event page success');
  if (!isRecord(value.window) || typeof value.window.hasMore !== 'boolean'
    || !Array.isArray(value.window.entries) || Object.keys(value.window).length !== 2) {
    throw new Error('invalid-session-event-page-window');
  }
  const entries: { readonly type: 'event'; readonly event: DshSessionEvent }[] = [];
  for (const candidate of value.window.entries) {
    if (!isRecord(candidate) || candidate.type !== 'event' || Object.keys(candidate).length !== 2) {
      throw new Error('invalid-session-event-page-entry');
    }
    const event = parseDshSessionEvent(candidate.event);
    const previous = entries.at(-1)?.event;
    if (previous !== undefined && event.seq !== previous.seq + 1) {
      throw new Error('session event page is not contiguous');
    }
    entries.push({ type: 'event', event });
  }
  return { ok: true, window: { entries, hasMore: value.window.hasMore } };
}

/** 判断未知值是否为普通记录。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判断未知值是否为非负安全整数。 */
function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
}

/** 判断非空字符串是否无首尾空白。 */
function isIdentity(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

/** 只允许协议声明的字段，防止扩展载荷混入通知信封。 */
function assertExactNotificationKeys(record: Record<string, unknown>, keys: readonly string[], type: string): void {
  if (Object.keys(record).length !== keys.length || !keys.every(key => Object.hasOwn(record, key))) {
    throw new Error(`${type} must contain exactly ${keys.join(', ')}`);
  }
}

/** 校验瞬时助手片段，拒绝缺失字段、伪造字段与非法模型块。 */
export function parseDshAssistantLiveChunkEvent(value: unknown): DshAssistantLiveChunkEvent {
  if (!isRecord(value) || value.type !== 'assistant/live-chunk') {
    throw new Error('assistant live chunk must have type assistant/live-chunk');
  }
  assertExactNotificationKeys(value, ['type', 'seq', 'time', 'data'], value.type);
  if (typeof value.seq !== 'number' || !Number.isFinite(value.seq)
    || typeof value.time !== 'number' || !Number.isSafeInteger(value.time)) {
    throw new Error('assistant live chunk has invalid seq or time');
  }
  if (!isRecord(value.data)) throw new Error('assistant live chunk data must be an object');
  assertExactNotificationKeys(value.data, ['attemptId', 'turn', 'step', 'chunk'], 'assistant live chunk data');
  const { attemptId, turn, step, chunk } = value.data;
  if (!isIdentity(attemptId) || !isNonNegativeSafeInteger(turn) || !isNonNegativeSafeInteger(step)) {
    throw new Error('assistant live chunk data is malformed');
  }
  return {
    type: value.type,
    seq: value.seq,
    time: value.time,
    data: { attemptId, turn, step, chunk: parseDshStreamChunk(chunk) },
  };
}

/** 校验插件可消费的跨窗口通知；无关 ide-chat 通知明确返回 null。 */
export function parseDshSessionEventNotification(value: unknown): DshSessionEventNotification | null {
  if (!isRecord(value) || typeof value.type !== 'string' || !value.type.startsWith('dsh_session_')) return null;
  if (!isIdentity(value.threadId)) throw new Error('DSH event notification must identify its thread');
  if (value.type === 'dsh_session_event') {
    assertExactNotificationKeys(value, ['type', 'threadId', 'event'], value.type);
    const event = parseDshSessionEvent(value.event);
    return { type: value.type, threadId: value.threadId, event };
  }
  if (value.type === 'dsh_session_assistant_live_chunk') {
    assertExactNotificationKeys(value, ['type', 'threadId', 'event'], value.type);
    const event = parseDshAssistantLiveChunkEvent(value.event);
    return { type: value.type, threadId: value.threadId, event };
  }
  if (value.type === 'dsh_session_assistant_settlement') {
    assertExactNotificationKeys(value, ['type', 'threadId', 'attemptId', 'entry'], value.type);
    if (!isIdentity(value.attemptId)) throw new Error('assistant settlement must identify its attempt');
    if (!isRecord(value.entry) || value.entry.type !== 'event' || Object.keys(value.entry).length !== 2) {
      throw new Error('assistant settlement entry must wrap one event');
    }
    const event = parseDshSessionEvent(value.entry.event);
    if (event.type !== 'assistant/attempt' && event.type !== 'assistant/message') {
      throw new Error('assistant settlement entry must be a durable assistant event');
    }
    return {
      type: value.type,
      threadId: value.threadId,
      attemptId: value.attemptId,
      entry: { type: 'event', event },
    };
  }
  throw new Error(`unknown DSH session notification type: ${value.type}`);
}
