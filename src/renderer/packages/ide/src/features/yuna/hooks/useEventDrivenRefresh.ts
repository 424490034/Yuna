/**
 * 事件驱动刷新 hook：主进程真实状态事件到达时合帧刷新，
 * 同时保留一条低频兜底轮询，防止事件丢失后数据长期不更新。
 */
import { useEffect, useRef } from 'react';
import { createFrameCoalescer } from '../utils/frameCoalescer';

/** 事件驱动刷新入参 */
export interface EventDrivenRefreshOptions {
	/** 是否启用（禁用时不做首次刷新、不订阅、不轮询） */
	enabled: boolean;
	/** 兜底轮询间隔（毫秒；<=0 表示关闭兜底轮询） */
	fallbackMs: number;
	/** 事件合帧窗口（毫秒，缺省 500ms） */
	coalesceMs?: number;
	/** 订阅键：变化时重建订阅与兜底轮询（如 baseId / threadId） */
	sourceKey?: string;
	/** 拉取函数（始终读取最新实现，避免重复订阅） */
	refresh: () => void | Promise<void>;
	/** 事件订阅器：返回取消订阅函数（缺省仅做兜底轮询） */
	subscribe?: (onChange: () => void) => () => void;
}

/**
 * 建立「事件触发 + 合帧 + 兜底轮询」的刷新生命周期。
 * 卸载时清理定时器、合帧器与事件订阅，切窗口/切目标不重复注册。
 * @param options 刷新与订阅配置
 */
export function useEventDrivenRefresh(options: EventDrivenRefreshOptions): void {
	const { enabled, fallbackMs, coalesceMs = 500, sourceKey = '' } = options;
	/** 最新拉取函数引用（不进入依赖，避免每次渲染重建订阅） */
	const refreshRef = useRef(options.refresh);
	refreshRef.current = options.refresh;
	/** 最新订阅器引用（不进入依赖，避免每次渲染重建订阅） */
	const subscribeRef = useRef(options.subscribe);
	subscribeRef.current = options.subscribe;

	useEffect(() => {
		if (!enabled) {
			return undefined;
		}
		/** 卸载标记：阻止已卸载后的定时回调继续拉取 */
		let disposed = false;
		/** 执行一次拉取 */
		const runRefresh = (): void => {
			if (!disposed) {
				void refreshRef.current();
			}
		};
		/** 事件合帧器：500ms 窗口内多次事件只刷新一次 */
		const coalescer = createFrameCoalescer({ delayMs: coalesceMs, run: runRefresh });
		/** 订阅建立前的首次刷新（挂载即出数据，不等事件） */
		runRefresh();
		/** 主进程状态事件订阅 */
		const unsubscribe = subscribeRef.current?.(() => coalescer.schedule());
		/** 兜底低频轮询（事件丢失时仍能收敛） */
		const timer = fallbackMs > 0 ? window.setInterval(runRefresh, fallbackMs) : null;
		return () => {
			disposed = true;
			coalescer.dispose();
			unsubscribe?.();
			if (timer !== null) {
				window.clearInterval(timer);
			}
		};
	}, [enabled, fallbackMs, coalesceMs, sourceKey]);
}
