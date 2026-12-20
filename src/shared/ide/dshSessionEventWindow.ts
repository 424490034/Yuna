/** DSH 持久事件日志的连续窗口读取规则。 */
import type { DshSessionEvent } from './dshSessionEventTypes';
import type { DshSessionEventPage } from './dshSessionEventProtocol';

/** 事件窗口单页上限，防止一次 IPC 返回未界定大小的日志。 */
export const DSH_SESSION_EVENT_PAGE_LIMIT_MAX = 500;
/** 事件窗口默认读取量，覆盖当前可见历史尾部。 */
export const DSH_SESSION_EVENT_PAGE_LIMIT_DEFAULT = 200;

/** 读取事件的已校验分页参数。 */
export interface DshSessionEventPageQuery { readonly fromSeq?: number; readonly limit?: number }

/** 校验分页参数并拒绝会跨越日志末尾的游标。 */
export function resolveDshSessionEventPageQuery(query: DshSessionEventPageQuery, logLength: number): {
  readonly fromSeq: number;
  readonly limit: number;
} {
  const limit = query.limit ?? DSH_SESSION_EVENT_PAGE_LIMIT_DEFAULT;
  if (!Number.isSafeInteger(limit) || limit <= 0 || limit > DSH_SESSION_EVENT_PAGE_LIMIT_MAX) {
    throw new Error('dsh-session-event-page-limit-invalid');
  }
  if (query.fromSeq !== undefined) {
    if (!Number.isSafeInteger(query.fromSeq) || query.fromSeq < 0 || Object.is(query.fromSeq, -0)) {
      throw new Error('dsh-session-event-page-from-seq-invalid');
    }
    if (query.fromSeq > logLength) throw new Error('dsh-session-event-page-from-seq-out-of-range');
    return { fromSeq: query.fromSeq, limit };
  }
  return { fromSeq: Math.max(0, logLength - limit), limit };
}

/** 根据真实日志长度截取连续页，并据页首序号计算是否仍有更早事件。 */
export function createDshSessionEventPage(
  log: readonly DshSessionEvent[],
  query: DshSessionEventPageQuery,
): DshSessionEventPage {
  const resolved = resolveDshSessionEventPageQuery(query, log.length);
  const events = log.slice(resolved.fromSeq, resolved.fromSeq + resolved.limit);
  return {
    entries: events.map(event => ({ type: 'event' as const, event })),
    hasMore: resolved.fromSeq > 0,
  };
}
