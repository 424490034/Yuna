import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** yunaShell API 类型（与渲染层 Window['yunaShell'] 一致） */
type Shell = NonNullable<Window['yunaShell']>;

/** settings 顶层键（扁平补丁结构下整键替换） */
const SEARCH_HISTORY_KEY = 'searchHistory';
/** 每组历史上限 */
const SEARCH_HISTORY_LIMIT = 20;
/** 历史写盘防抖时长（ms；连续输入/重搜只落一次盘，避免写风暴） */
const SEARCH_HISTORY_WRITE_DEBOUNCE_MS = 400;

/** 搜索历史四组（query/replace/include/exclude） */
export interface SearchHistoryState {
	query: string[];
	replace: string[];
	include: string[];
	exclude: string[];
}

/** 历史记录组别 */
export type SearchHistoryKind = keyof SearchHistoryState;

/** 空历史（加载失败/未记录时兜底） */
const EMPTY_HISTORY: SearchHistoryState = { query: [], replace: [], include: [], exclude: [] };

/** 收窄未知值为历史形状（非法字段回退空数组） */
function normalizeHistory(value: unknown): SearchHistoryState {
	const raw = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	const pick = (key: string): string[] =>
		Array.isArray(raw[key]) ? (raw[key] as unknown[]).filter((v): v is string => typeof v === 'string') : [];
	return { query: pick('query'), replace: pick('replace'), include: pick('include'), exclude: pick('exclude') };
}

/**
 * 搜索历史（settings workspace 域 searchHistory 键；query/replace/include/exclude
 * 四组各存最近 20 条，去重置顶）。内存状态即时更新，落盘按防抖合并，
 * 连续输入/重搜只写一次，避免每次按键触发 settings:set。
 */
export function useSearchHistory(shell: Shell | undefined) {
	const [history, setHistory] = useState<SearchHistoryState>(EMPTY_HISTORY);

	// 最新历史（record 同步读写，避免连续调用因 state 未刷新而丢记录）
	const historyRef = useRef<SearchHistoryState>(EMPTY_HISTORY);
	// 待落盘快照与防抖定时器
	const pendingRef = useRef<SearchHistoryState | null>(null);
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 立即把待落盘快照写入 workspace 域（幂等；无待写则跳过） */
	const flushWrite = useCallback(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current);
			timerRef.current = null;
		}
		const pending = pendingRef.current;
		pendingRef.current = null;
		if (pending && shell) {
			void shell.invoke('settings:set', { [SEARCH_HISTORY_KEY]: pending }, { scope: 'workspace' });
		}
	}, [shell]);

	/** 排定一次防抖落盘（重置已有定时器，连续调用只保留最后一次） */
	const scheduleWrite = useCallback(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current);
		}
		timerRef.current = setTimeout(() => {
			timerRef.current = null;
			const pending = pendingRef.current;
			pendingRef.current = null;
			if (pending && shell) {
				void shell.invoke('settings:set', { [SEARCH_HISTORY_KEY]: pending }, { scope: 'workspace' });
			}
		}, SEARCH_HISTORY_WRITE_DEBOUNCE_MS);
	}, [shell]);

	/** 挂载/换窗时加载（读取当前工作区覆盖层合并快照中的 searchHistory 键） */
	useEffect(() => {
		if (!shell) {
			return;
		}
		let cancelled = false;
		void (async () => {
			const r = (await shell.invoke('settings:get')) as { searchHistory?: unknown } | null;
			if (cancelled) {
				return;
			}
			const normalized = normalizeHistory(r?.searchHistory);
			historyRef.current = normalized;
			setHistory(normalized);
		})();
		return () => {
			cancelled = true;
		};
	}, [shell]);

	// info 卸载/换窗：把未落盘的记录立即写回，避免防抖窗口内丢失
	useEffect(() => {
		return () => {
			flushWrite();
		};
	}, [flushWrite]);

	/** 记录一条历史（空值忽略；去重置顶；截断上限；防抖写回 workspace 域） */
	const record = useCallback(
		(kind: SearchHistoryKind, value: string) => {
			const trimmed = value.trim();
			if (!trimmed) {
				return;
			}
			const prev = historyRef.current;
			const next: SearchHistoryState = {
				query: prev.query,
				replace: prev.replace,
				include: prev.include,
				exclude: prev.exclude,
			};
			next[kind] = [trimmed, ...prev[kind].filter((v) => v !== trimmed)].slice(0, SEARCH_HISTORY_LIMIT);
			// info 即时更新内存与引用，落盘合并到防抖窗口
			historyRef.current = next;
			setHistory(next);
			pendingRef.current = next;
			scheduleWrite();
		},
		[scheduleWrite],
	);

	return useMemo(() => ({ history, record }), [history, record]);
}
