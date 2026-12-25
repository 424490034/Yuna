/** DSH 会话持久事件读取与增量跟随 hook。 */
import { useEffect, useState } from 'react';
import {
	parseDshSessionEventNotification,
	parseDshSessionEventPageResponse,
} from '../vendor/shared/ide/dshSessionEventProtocol';
import type { DshSessionEvent } from '../vendor/shared/ide/dshSessionEventTypes';
import { DSH_SESSION_EVENT_PAGE_LIMIT_MAX } from '../vendor/shared/ide/dshSessionEventWindow';

/** 会话上下文事件状态 */
export interface DshSessionContextEventsState {
	/** 是否正在首次加载历史 */
	readonly loading: boolean;
	/** 最近一次失败原因（保留上一份有效事件） */
	readonly error: string | null;
	/** 已加载的持久事件（按 seq 升序） */
	readonly events: readonly DshSessionEvent[];
}

/** 空状态常量（会话为空或宿主桥缺失时复用） */
const EMPTY_STATE: DshSessionContextEventsState = { loading: false, error: null, events: [] };
/** 完整历史回补的最大分页数（500 × 40 = 20000 条） */
const MAX_HISTORY_PAGES = 40;
/** 实时通知合并防抖时长（毫秒） */
const REFRESH_DEBOUNCE_MS = 250;
/** 事件页单页上限 */
const PAGE_LIMIT = DSH_SESSION_EVENT_PAGE_LIMIT_MAX;
/** 事件页解析结果类型 */
type EventPageResult = ReturnType<typeof parseDshSessionEventPageResponse>;

/** 读取并增量跟随指定线程的 DSH 持久事件；无会话或无宿主桥时返回空状态。 */
export function useDshSessionContextTimeline(sessionId: string | null): DshSessionContextEventsState {
	const [state, setState] = useState<DshSessionContextEventsState>(EMPTY_STATE);

	useEffect(() => {
		/** 宿主桥（测试或浏览器 mock 环境可能缺失） */
		const shell = typeof window !== 'undefined' ? window.yunaShell : undefined;
		/** 当前线程 id（空串视为无会话） */
		const id = sessionId?.trim() ?? '';
		if (!shell || !id) {
			setState(EMPTY_STATE);
			return;
		}
		/** 本次 effect 是否仍有效（卸载或切换会话后置 false） */
		let alive = true;
		/** 是否有刷新请求在执行中 */
		let running = false;
		/** 执行期间是否又收到刷新请求 */
		let dirty = false;
		/** 防抖定时器 */
		let timer: ReturnType<typeof setTimeout> | null = null;
		/** 已加载的持久事件（按 seq 升序） */
		let events: DshSessionEvent[] = [];

		setState({ loading: true, error: null, events: [] });

		/** 请求并解析一页持久事件 */
		const requestPage = async (query: Record<string, unknown>): Promise<EventPageResult> =>
			parseDshSessionEventPageResponse(
				await shell.invoke('dsh:readSessionEvents', { threadId: id, ...query }),
			);

		/** 首次加载：读取最新页并向前回补，最多 MAX_HISTORY_PAGES 页 */
		const loadFull = async (): Promise<DshSessionEvent[]> => {
			/** 最新一页响应 */
			const tail = await requestPage({ limit: PAGE_LIMIT });
			if (!tail.ok) {
				throw new Error(tail.error);
			}
			/** 已收集的事件（升序） */
			let collected = tail.window.entries.map((entry) => entry.event);
			/** 是否仍有更早事件 */
			let hasMore = tail.window.hasMore;
			/** 已请求页数 */
			let pages = 1;
			while (hasMore && collected.length > 0 && pages < MAX_HISTORY_PAGES) {
				/** 当前最早事件序号 */
				const firstSeq = collected[0]?.seq ?? 0;
				if (firstSeq <= 0) {
					break;
				}
				/** 本页起始序号 */
				const fromSeq = Math.max(0, firstSeq - PAGE_LIMIT);
				/** 更早一页响应 */
				const older = await requestPage({ fromSeq, limit: firstSeq - fromSeq });
				if (!older.ok) {
					break;
				}
				/** 更早一页的事件 */
				const olderEvents = older.window.entries.map((entry) => entry.event);
				if (olderEvents.length === 0) {
					break;
				}
				/** 更早一页的最后一条事件 */
				const olderLast = olderEvents[olderEvents.length - 1];
				if (!olderLast || olderLast.seq + 1 !== firstSeq) {
					break;
				}
				collected = [...olderEvents, ...collected];
				hasMore = older.window.hasMore;
				pages += 1;
			}
			return collected;
		};

		/** 增量读取：从最后一条事件之后拉取新事件；发现缺口或游标失效时回落整体重载 */
		const loadTail = async (): Promise<DshSessionEvent[] | null> => {
			if (events.length === 0) {
				return loadFull();
			}
			/** 最后一条已加载事件序号 */
			let lastSeq = events[events.length - 1]?.seq;
			if (lastSeq === undefined) {
				return loadFull();
			}
			/** 合并后的新事件数组（未变化时保持原引用） */
			let next = events;
			for (let guard = 0; guard < MAX_HISTORY_PAGES; guard += 1) {
				/** 增量页响应 */
				const page = await requestPage({ fromSeq: lastSeq + 1, limit: PAGE_LIMIT });
				if (!page.ok) {
					if (page.error.includes('out-of-range')) {
						return loadFull();
					}
					throw new Error(page.error);
				}
				/** 本页有效新事件 */
				const fresh = page.window.entries
					.map((entry) => entry.event)
					.filter((event) => event.seq > (lastSeq as number));
				if (fresh.length === 0) {
					break;
				}
				if (fresh[0]?.seq !== lastSeq + 1) {
					return loadFull();
				}
				next = [...next, ...fresh];
				lastSeq = fresh[fresh.length - 1]?.seq ?? lastSeq;
				if (!page.window.hasMore) {
					break;
				}
			}
			return next === events ? null : next;
		};

		/** 安排一次防抖尾部刷新 */
		function schedule(delay: number): void {
			if (!alive) {
				return;
			}
			if (timer !== null) {
				clearTimeout(timer);
			}
			timer = setTimeout(() => {
				timer = null;
				void run('tail');
			}, delay);
		}

		/** 执行一次加载/刷新（并发请求合并为一次尾随刷新） */
		async function run(mode: 'full' | 'tail'): Promise<void> {
			if (!alive) {
				return;
			}
			if (running) {
				dirty = true;
				return;
			}
			running = true;
			try {
				if (mode === 'full') {
					/** 完整历史事件 */
					const full = await loadFull();
					if (!alive) {
						return;
					}
					events = full;
					setState({ loading: false, error: null, events });
				} else {
					/** 增量刷新结果（null 表示无新事件） */
					const next = await loadTail();
					if (!alive || next === null) {
						return;
					}
					events = next;
					setState({ loading: false, error: null, events });
				}
			} catch (error) {
				if (!alive) {
					return;
				}
				setState((previous) => ({
					loading: false,
					error: error instanceof Error ? error.message : String(error),
					events: previous.events,
				}));
			} finally {
				running = false;
				if (alive && dirty) {
					dirty = false;
					schedule(0);
				}
			}
		}

		/** 聊天通知订阅：仅处理当前线程的非实时片段通知 */
		const unsubscribe = shell.subscribeChat((raw) => {
			try {
				/** 解析后的会话事件通知 */
				const notification = parseDshSessionEventNotification(raw);
				if (notification === null || notification.threadId !== id) {
					return;
				}
				if (notification.type === 'dsh_session_assistant_live_chunk') {
					return;
				}
			} catch {
				// 通知载荷损坏时仍安排尾部刷新，以持久日志为权威兜底
			}
			schedule(REFRESH_DEBOUNCE_MS);
		});

		void run('full');

		return () => {
			alive = false;
			if (timer !== null) {
				clearTimeout(timer);
			}
			unsubscribe();
		};
	}, [sessionId]);

	return state;
}
