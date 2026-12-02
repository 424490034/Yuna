/**
 * 轮询查询 Hook：按固定间隔拉取一条路由，页面只消费结果
 * 面板不需要毫秒级实时，默认 5 秒
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
	SuperAgentError,
	callSuperAgent,
	type RouteCallOptions,
} from '../apis/superAgentClient';
import type { SuperAgentRouteKey, SuperAgentRouteResponse } from '../../../../../../../shared/ide/superagent/api';
import { readSuperAgentEpoch, subscribeSuperAgentEpoch } from './refreshEpoch';

/** 默认轮询间隔（毫秒） */
export const DEFAULT_POLL_MS = 5_000;

/** 查询状态 */
export interface PollState<T> {
	/** 数据（首次加载完成前为 undefined） */
	data: T | undefined;
	/** 是否首次加载中 */
	loading: boolean;
	/** 是否正在后台刷新 */
	refreshing: boolean;
	/** 错误（成功后清空） */
	error: SuperAgentError | null;
	/** 手动立即刷新 */
	refresh: () => void;
}

/** 轮询选项 */
export interface PollOptions<K extends SuperAgentRouteKey> {
	/** 请求参数（路径 / 查询 / 请求体）；变化会重新拉取 */
	call?: RouteCallOptions<K>;
	/** 轮询间隔（毫秒）；传 0 关闭轮询 */
	intervalMs?: number;
	/** 是否启用（false 时不发请求，用于按页懒加载） */
	enabled?: boolean;
}

/**
 * 轮询一条 Super-agent 路由。
 * @param route 路由键
 * @param options 轮询选项
 * @returns 查询状态
 */
export function useSuperAgentPoll<K extends SuperAgentRouteKey>(
	route: K,
	options: PollOptions<K> = {},
): PollState<SuperAgentRouteResponse<K>> {
	const { call, intervalMs = DEFAULT_POLL_MS, enabled = true } = options;
	const [data, setData] = useState<SuperAgentRouteResponse<K> | undefined>(undefined);
	const [loading, setLoading] = useState(enabled);
	const [refreshing, setRefreshing] = useState(false);
	const [error, setError] = useState<SuperAgentError | null>(null);

	/** 是否已挂载（避免卸载后 setState） */
	const mountedRef = useRef(true);
	/** 是否已有数据（区分首次加载与后台刷新） */
	const hasDataRef = useRef(false);
	/** 参数序列化（作为依赖，稳定比较） */
	const callKey = JSON.stringify(call ?? null);
	/** 请求参数的最新引用（load 内读取，避免把 call 对象放进依赖） */
	const callRef = useRef(call);
	callRef.current = call;
	/** 请求序号（丢弃过期响应） */
	const seqRef = useRef(0);
	/** 轮询间隔的最新引用（load 内读取超时计算，避免把 intervalMs 放进依赖） */
	const intervalRef = useRef(intervalMs);
	intervalRef.current = intervalMs;

	/**
	 * 拉取一次数据。
	 * @param silent 是否为后台刷新（不显示首次加载态）
	 */
	const load = useCallback(
		async (silent: boolean): Promise<void> => {
			const seq = seqRef.current + 1;
			seqRef.current = seq;
			if (!silent) {
				setLoading(true);
			} else {
				setRefreshing(true);
			}
			try {
				const result = await callSuperAgent(route, {
					...((callRef.current ?? {}) as RouteCallOptions<K>),
					// info 轮询用短超时（略大于一个周期）：断连时请求在下一个周期前失败且 seq 未过期，
					// 避免 30s 长超时下错误被更新的 seq 丢弃、断连状态永远无法暴露给界面
					timeout: Math.max(intervalRef.current + 3_000, 8_000),
				});
				if (!mountedRef.current || seq !== seqRef.current) {
					return;
				}
				setData(result);
				hasDataRef.current = true;
				setError(null);
			} catch (err) {
				// info 失败不受 seq 过期限制：断连期间每个周期都会发出新请求，
				// 旧请求的超时失败总是「过期」，若按 seq 丢弃则断连状态永远无法置上。
				// 仅在组件已卸载时忽略，其余失败一律记录最新错误。
				if (!mountedRef.current) {
					return;
				}
				setError(err instanceof SuperAgentError ? err : new SuperAgentError('issues', String(err)));
			} finally {
				if (mountedRef.current && seq === seqRef.current) {
					setLoading(false);
					setRefreshing(false);
				}
			}
		},
		// info 参数从 ref 读取；callKey 变化由下面的 effect 负责触发重新拉取
		[route],
	);

	/** 手动立即刷新 */
	const refresh = useCallback(() => {
		void load(true);
	}, [load]);

	/** 最新 load 引用（供轮询计时器调用，避免把 load 放进 effect 依赖导致重建计时器） */
	const loadRef = useRef(load);
	loadRef.current = load;

	useEffect(() => {
		mountedRef.current = true;
		if (!enabled) {
			setLoading(false);
			return () => {
				mountedRef.current = false;
			};
		}
		// info 首次加载与参数变化时重新拉取（已有数据则静默刷新）
		void loadRef.current(hasDataRef.current);
		if (intervalMs <= 0) {
			return () => {
				mountedRef.current = false;
			};
		}
		const timer = setInterval(() => {
			void loadRef.current(true);
		}, intervalMs);
		return () => {
			mountedRef.current = false;
			clearInterval(timer);
		};
	}, [enabled, intervalMs, callKey, route]);

	// info 宿主重启或连接恢复后立刻重拉，不等下一个轮询周期
	useEffect(() => {
		if (!enabled) {
			return;
		}
		let seen = readSuperAgentEpoch();
		return subscribeSuperAgentEpoch(() => {
			const next = readSuperAgentEpoch();
			if (next === seen) {
				return;
			}
			seen = next;
			void loadRef.current(true);
		});
	}, [enabled]);

	return { data, loading, refreshing, error, refresh };
}
