/**
 * 自动审批盾牌数据 hook：读取线程的 `plugin:auto-review/review` 插件记录，
 * 折迭为「消息 id → 审查视图」映射，供工具行盾牌标注渲染。
 * 复用会话事件时间线的读取模式（dsh:readSessionEvents + 防抖尾随），
 * 数据权威始终是持久日志。
 */
import { useEffect, useMemo, useState } from 'react';
import {
	parseDshSessionEventNotification,
	parseDshSessionEventPageResponse,
} from '../vendor/shared/ide/dshSessionEventProtocol';
import type { DshSessionEvent } from '../vendor/shared/ide/dshSessionEventTypes';

/** 自动审批审查记录视图（渲染层最小面） */
export interface AutoReviewBadgeView {
  /** 被审查的助手消息 id */
  readonly message: string;
  readonly kind: 'reviewed' | 'exempt' | 'failed';
  /** 逐调用视图（callId 索引） */
  readonly calls: ReadonlyMap<
    string,
    {
      readonly name: string;
      readonly risk?: 'low' | 'medium' | 'high';
      readonly userApproval?: 'direct' | 'indirect' | 'forbidden' | null;
      readonly rationale?: string;
      readonly outcome?: 'allow' | 'deny';
    }
  >;
  /** 失败信息（failed 时存在） */
  readonly failure?: { code: string; message: string };
  readonly attended?: boolean;
  /** 失败询问的用户答复 */
  readonly userDecision?: 'allowed' | 'rejected' | 'cancelled' | 'unavailable';
}

/** 盾牌 hook 状态 */
export interface AutoReviewBadgesState {
  readonly loading: boolean;
  /** 消息 id → 审查视图 */
  readonly byMessage: ReadonlyMap<string, AutoReviewBadgeView>;
}

/** 空状态常量 */
const EMPTY_STATE: AutoReviewBadgesState = { loading: false, byMessage: new Map() };
/** 实时通知合并防抖时长（毫秒） */
const REFRESH_DEBOUNCE_MS = 250;
/** 完整回补最大分页数（与时间线 hook 同口径） */
const MAX_HISTORY_PAGES = 40;
/** 事件页单页上限 */
const PAGE_LIMIT = 500;

/** 从持久事件提取自动审批插件记录的载荷（非法形状跳过） */
function extractAutoReviewRecord(
  event: DshSessionEvent,
): { type: string; data: Record<string, unknown> } | undefined {
  if (typeof event.type !== 'string' || !event.type.startsWith('plugin:auto-review/')) {
    return undefined;
  }
  const data = (event as { data?: unknown }).data;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return undefined;
  }
  return { type: event.type, data: data as Record<string, unknown> };
}

/** 读取并折迭线程的自动审批审查记录；无会话或无宿主桥时返回空状态。 */
export function useAutoReviewBadges(sessionId: string | null): AutoReviewBadgesState {
  const [state, setState] = useState<AutoReviewBadgesState>(EMPTY_STATE);

  useEffect(() => {
    /** 宿主桥（测试或浏览器 mock 环境可能缺失） */
    const shell = typeof window !== 'undefined' ? window.yunaShell : undefined;
    /** 当前线程 id（空串视为无会话） */
    const id = sessionId?.trim() ?? '';
    if (!shell || !id) {
      setState(EMPTY_STATE);
      return;
    }
    /** 本次 effect 是否仍有效 */
    let alive = true;
    /** 是否有刷新请求在执行中 */
    let running = false;
    /** 执行期间是否又收到刷新请求 */
    let dirty = false;
    /** 防抖定时器 */
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** 已加载的持久事件（按 seq 升序） */
    let events: DshSessionEvent[] = [];

    /** 从事件列表折迭审查视图映射 */
    const fold = (list: readonly DshSessionEvent[]): ReadonlyMap<string, AutoReviewBadgeView> => {
      /** 折迭中的映射 */
      const map = new Map<string, AutoReviewBadgeView>();
      for (const event of list) {
        const record = extractAutoReviewRecord(event);
        if (record === undefined) continue;
        const data = record.data as {
          kind?: string;
          message?: string;
          calls?: ReadonlyArray<{ callId?: string; name?: string; risk?: string; userApproval?: string | null; rationale?: string; outcome?: string }>;
          failure?: { code?: string; message?: string };
          attended?: boolean;
          decision?: string;
        };
        if (typeof data.message !== 'string' || data.message === '') continue;
        if (record.type === 'plugin:auto-review/review') {
          if (data.kind === 'user-decision') {
            // info user-decision 记录：把用户答复合并到该消息最近的 failed 视图
            const existing = map.get(data.message);
            if (existing !== undefined && existing.kind === 'failed' && typeof data.decision === 'string') {
              map.set(data.message, { ...existing, userDecision: data.decision as 'allowed' | 'rejected' | 'cancelled' | 'unavailable' });
            }
            continue;
          }
          if (data.kind === 'reviewed' || data.kind === 'exempt' || data.kind === 'failed') {
            /** 逐调用视图（callId 索引） */
            const calls = new Map<string, { name: string; risk?: 'low' | 'medium' | 'high'; userApproval?: 'direct' | 'indirect' | 'forbidden' | null; rationale?: string; outcome?: 'allow' | 'deny' }>();
            for (const call of data.calls ?? []) {
              if (typeof call.callId !== 'string') continue;
              calls.set(call.callId, {
                name: typeof call.name === 'string' ? call.name : '',
                ...(call.risk === 'low' || call.risk === 'medium' || call.risk === 'high'
                  ? { risk: call.risk }
                  : {}),
                ...(call.userApproval === 'direct' || call.userApproval === 'indirect' || call.userApproval === 'forbidden'
                  ? { userApproval: call.userApproval }
                  : call.userApproval === null
                    ? { userApproval: null }
                    : {}),
                ...(typeof call.rationale === 'string' ? { rationale: call.rationale } : {}),
                ...(call.outcome === 'allow' || call.outcome === 'deny' ? { outcome: call.outcome } : {}),
              });
            }
            map.set(data.message, {
              message: data.message,
              kind: data.kind,
              calls,
              ...(data.kind === 'failed' && data.failure
                ? {
                    failure: {
                      code: typeof data.failure.code === 'string' ? data.failure.code : 'UNKNOWN',
                      message: typeof data.failure.message === 'string' ? data.failure.message : '',
                    },
                    ...(typeof data.attended === 'boolean' ? { attended: data.attended } : {}),
                  }
                : {}),
            });
          }
        }
      }
      return map;
    };

    /** 折迭当前事件列表并更新状态 */
    const publish = (list: readonly DshSessionEvent[]): void => {
      const byMessage = fold(list);
      setState((previous) => {
        // info 折迭结果相同（同长度且引用相等）时保持原状态，减少重渲染
        if (previous.byMessage.size === byMessage.size && [...previous.byMessage.keys()].every((key) => previous.byMessage.get(key) === byMessage.get(key))) {
          return previous;
        }
        return { loading: false, byMessage };
      });
    };

    /** 请求并解析一页持久事件 */
    const requestPage = async (query: Record<string, unknown>): Promise<ReturnType<typeof parseDshSessionEventPageResponse>> =>
      parseDshSessionEventPageResponse(await shell.invoke('dsh:readSessionEvents', { threadId: id, ...query }));

    /** 首次加载：读取最新页并向前回补 */
    const loadFull = async (): Promise<DshSessionEvent[]> => {
      const tail = await requestPage({ limit: PAGE_LIMIT });
      if (!tail.ok) throw new Error(tail.error);
      let collected = tail.window.entries.map((entry) => entry.event);
      let hasMore = tail.window.hasMore;
      let pages = 1;
      while (hasMore && collected.length > 0 && pages < MAX_HISTORY_PAGES) {
        const firstSeq = collected[0]?.seq ?? 0;
        if (firstSeq <= 0) break;
        const fromSeq = Math.max(0, firstSeq - PAGE_LIMIT);
        const older = await requestPage({ fromSeq, limit: firstSeq - fromSeq });
        if (!older.ok) break;
        const olderEvents = older.window.entries.map((entry) => entry.event);
        if (olderEvents.length === 0) break;
        const olderLast = olderEvents[olderEvents.length - 1];
        if (!olderLast || olderLast.seq + 1 !== firstSeq) break;
        collected = [...olderEvents, ...collected];
        hasMore = older.window.hasMore;
        pages += 1;
      }
      return collected;
    };

    /** 增量刷新 */
    const loadTail = async (): Promise<DshSessionEvent[] | null> => {
      if (events.length === 0) return loadFull();
      let lastSeq = events[events.length - 1]?.seq;
      if (lastSeq === undefined) return loadFull();
      let next = events;
      for (let guard = 0; guard < MAX_HISTORY_PAGES; guard += 1) {
        const page = await requestPage({ fromSeq: lastSeq + 1, limit: PAGE_LIMIT });
        if (!page.ok) {
          if (page.error.includes('out-of-range')) return loadFull();
          throw new Error(page.error);
        }
        const fresh = page.window.entries.map((entry) => entry.event).filter((event) => event.seq > (lastSeq as number));
        if (fresh.length === 0) break;
        if (fresh[0]?.seq !== lastSeq + 1) return loadFull();
        next = [...next, ...fresh];
        lastSeq = fresh[fresh.length - 1]?.seq ?? lastSeq;
        if (!page.window.hasMore) break;
      }
      return next === events ? null : next;
    };

    /** 安排一次防抖尾部刷新 */
    function schedule(delay: number): void {
      if (!alive) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void run('tail');
      }, delay);
    }

    /** 执行一次加载/刷新（并发合并） */
    async function run(mode: 'full' | 'tail'): Promise<void> {
      if (!alive) return;
      if (running) {
        dirty = true;
        return;
      }
      running = true;
      try {
        const next = mode === 'full' ? await loadFull() : await loadTail();
        if (!alive || next === null) return;
        events = next;
        publish(events);
      } catch {
        // info 读取失败保持上一份有效视图；下一次通知会再触发刷新
      } finally {
        running = false;
        if (alive && dirty) {
          dirty = false;
          schedule(0);
        }
      }
    }

    /** 聊天通知订阅 */
    const unsubscribe = shell.subscribeChat((raw) => {
      try {
        const notification = parseDshSessionEventNotification(raw);
        if (notification === null || notification.threadId !== id) return;
      } catch {
        // 载荷损坏仍安排刷新，持久日志为权威
      }
      schedule(REFRESH_DEBOUNCE_MS);
    });

    void run('full');

    return () => {
      alive = false;
      if (timer !== null) clearTimeout(timer);
      unsubscribe();
    };
  }, [sessionId]);

  return state;
}

/** useMemo 包装的稳定视图选择器（避免渲染路径重折叠） */
export function useAutoReviewBadgesMemo(sessionId: string | null): AutoReviewBadgesState {
  const state = useAutoReviewBadges(sessionId);
  const byMessage = useMemo(() => state.byMessage, [state.byMessage]);
  return useMemo(() => ({ loading: state.loading, byMessage }), [state.loading, byMessage]);
}
