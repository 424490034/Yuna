/**
 * Harness 引擎事件流 Hook：seq 游标增量轮询（1s，隐藏退避 6s）
 * 事件按 seq 升序累积（窗口上限 500 条），游标本地续传，重启（epoch 变化）后重放
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { callSuperAgent } from '../apis/superAgentClient';
import type { EngineEventDto, EngineEventsDto } from '../../../../../../../shared/ide/superagent/dto';
import { readSuperAgentEpoch, subscribeSuperAgentEpoch } from './refreshEpoch';

/** 活跃轮询间隔（毫秒） */
const ACTIVE_INTERVAL_MS = 1_000;
/** 页面隐藏轮询间隔（毫秒） */
const HIDDEN_INTERVAL_MS = 6_000;
/** 单次拉取条数上限 */
const FETCH_LIMIT = 200;
/** 保留事件条数上限（超出丢弃最旧） */
const KEEP_LIMIT = 500;

/** Hook 返回值 */
export interface HarnessEventsState {
	/** 事件列表（按 seq 升序累积） */
	events: EngineEventDto[];
	/** 首次加载完成 */
	loaded: boolean;
	/** 最近一次错误文案（轮询静默重试） */
	error: string | null;
	/** 手动重置（清空列表并从游标 0 重放） */
	reset: () => void;
}

/** Hook：引擎事件流增量累积 */
export function useHarnessEvents(enabled = true): HarnessEventsState {
	/** 事件累积列表 */
	const [events, setEvents] = useState<EngineEventDto[]>([]);
	/** 首次加载完成 */
	const [loaded, setLoaded] = useState(false);
	/** 最近错误 */
	const [error, setError] = useState<string | null>(null);
	/** 轮询游标（本地续传） */
	const cursorRef = useRef(0);
	/** 是否已挂载 */
	const mountedRef = useRef(true);
	/** 轮询计时器句柄 */
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** 单飞标记（上一次请求未完成不叠加） */
	const inFlightRef = useRef(false);
	/** enabled 镜像（回调内读取） */
	const enabledRef = useRef(enabled);
	enabledRef.current = enabled;
	/** epoch 镜像（重启检测） */
	const epochRef = useRef<number | null>(null);

	/** 拉取一轮增量（递归调度下一轮） */
	const poll = useCallback(async (): Promise<void> => {
		if (!enabledRef.current || inFlightRef.current) {
			return;
		}
		inFlightRef.current = true;
		try {
			const result = (await callSuperAgent('GET events', {
				query: { after: cursorRef.current, limit: FETCH_LIMIT },
				timeout: Math.max(ACTIVE_INTERVAL_MS + 3_000, 8_000),
			})) as EngineEventsDto;
			if (!mountedRef.current) {
				return;
			}
			// info 游标推进以响应为准（未推进时保留原值），seq 回退按 0 处理防漏
			cursorRef.current = Math.max(cursorRef.current, result.seq ?? 0);
			if (Array.isArray(result.events) && result.events.length > 0) {
				setEvents((prev) => {
					const merged = [...prev, ...result.events];
					return merged.length > KEEP_LIMIT ? merged.slice(merged.length - KEEP_LIMIT) : merged;
				});
			}
			setLoaded(true);
			setError(null);
		} catch (err) {
			if (!mountedRef.current) {
				return;
			}
			setError(err instanceof Error ? err.message : String(err));
		} finally {
			inFlightRef.current = false;
		}
	}, []);

	/** 调度循环：按可见性选择间隔，串行轮询 */
	useEffect(() => {
		if (!enabled) {
			return undefined;
		}
		mountedRef.current = true;
		/** 一轮结束后的下一轮调度 */
		const scheduleNext = (): void => {
			if (!mountedRef.current || !enabledRef.current) {
				return;
			}
			const interval = document.hidden ? HIDDEN_INTERVAL_MS : ACTIVE_INTERVAL_MS;
			timerRef.current = setTimeout(() => {
				void poll().finally(scheduleNext);
			}, interval);
		};
		void poll().finally(scheduleNext);
		// info 可见性切换时立即拉一轮（隐藏退避期间切回不用等满间隔）
		const onVisible = (): void => {
			if (!document.hidden && !inFlightRef.current) {
				void poll();
			}
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			mountedRef.current = false;
			document.removeEventListener('visibilitychange', onVisible);
			if (timerRef.current) {
				clearTimeout(timerRef.current);
				timerRef.current = null;
			}
		};
	}, [enabled, poll]);

	// info 宿主重启（epoch 变化）后清空游标重放，避免停在旧游标漏事件
	useEffect(() => {
		if (!enabled) {
			return undefined;
		}
		epochRef.current = readSuperAgentEpoch();
		return subscribeSuperAgentEpoch(() => {
			const next = readSuperAgentEpoch();
			if (next === epochRef.current) {
				return;
			}
			epochRef.current = next;
			cursorRef.current = 0;
			setEvents([]);
		});
	}, [enabled]);

	/** 手动重置 */
	const reset = useCallback((): void => {
		cursorRef.current = 0;
		setEvents([]);
		void poll();
	}, [poll]);

	return { events, loaded, error, reset };
}
