// info 消耗统计读取 hook（只读接口 usageStats:costDashboard；按区间拉取全局币种费用）
import { useCallback, useEffect, useRef, useState } from 'react';
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { resolveUsagePeriodRange, type UsagePeriod } from '../vendor/shared/ide/usagePeriod';
import type { CostDashboardResponse } from '../types/costDashboard';
import { PRICING_CHANGED_EVENT } from './usePricingCurrency';

/** 从窗口地址解析 yunaWinId（与 platformYunaShell 相同口径） */
const readYunaWinId = (): string => {
	try {
		return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
	} catch {
		return '';
	}
};

/** hook 作用域序号（同一窗口内多面板互不中止） */
let costScopeSeq = 0;

/** 消耗统计 hook 返回值 */
export type CostDashboardState = {
	/** 响应（未加载为 null） */
	data: CostDashboardResponse | null;
	/** 是否加载中 */
	loading: boolean;
	/** 手动刷新（绕过缓存） */
	refresh: () => void;
};

/** 按区间读取消耗统计 */
export function useCostDashboard(period: UsagePeriod, refreshToken = 0): CostDashboardState {
	const [data, setData] = useState<CostDashboardResponse | null>(null);
	const [loading, setLoading] = useState(false);
	/** 挂载标记（异步请求避免卸载后写状态） */
	const mountedRef = useRef(true);
	/** 本 hook 的查询作用域（停止构建时按作用域中止） */
	const scopeRef = useRef('');
	/** 请求序号（忽略乱序返回的旧响应） */
	const seqRef = useRef(0);
	/** 上次刷新信号（用于识别外部刷新） */
	const lastTokenRef = useRef<number | null>(null);
	// info 每个 hook 实例独立作用域，避免一个看板关闭时中止另一个在途查询
	if (!scopeRef.current) {
		costScopeSeq += 1;
		scopeRef.current = `cost-${Date.now()}-${costScopeSeq}`;
	}

	/**
	 * 拉取当前区间数据。
	 * @param forceRefresh 是否绕过主进程缓存
	 */
	const fetchData = useCallback(async (forceRefresh: boolean) => {
		if (!mountedRef.current) {
			return;
		}
		const seq = seqRef.current + 1;
		seqRef.current = seq;
		setLoading(true);
		try {
			const { fromMs, toMs } = resolveUsagePeriodRange(period, new Date());
			const response = await axiosInstance.post(NodeIPCServerUrl.IdeChatRpc, {
				action: 'usageStats:costDashboard',
				args: [
					{
						fromMs,
						toMs,
						scope: scopeRef.current,
						refresh: forceRefresh,
					},
				],
				yunaWinId: readYunaWinId(),
			});
			// info 乱序返回：只接受最新一次请求的结果，避免旧数据覆盖新数据
			if (!mountedRef.current || seq !== seqRef.current) {
				return;
			}
			const next = (response.data ?? null) as CostDashboardResponse | null;
			if (next && next.ok) {
				setData(next);
			} else if (next && !next.ok) {
				// info 关闭统计/无目录时清空；超时/停止保留上一份数据，避免看板闪烁
				if (next.reason === 'disabled' || next.reason === 'no-directory') {
					setData(null);
				}
			}
		} catch {
			// info 接口失败保留上一份数据（无数据时维持空态由面板隐藏）
		} finally {
			if (mountedRef.current && seq === seqRef.current) {
				setLoading(false);
			}
		}
	}, [period]);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			// info 关闭面板即停止慢查询，释放 worker 线程
			void axiosInstance
				.post(NodeIPCServerUrl.IdeChatRpc, {
					action: 'usageStats:costDashboardStop',
					args: [{ scope: scopeRef.current }],
					yunaWinId: readYunaWinId(),
				})
				.catch(() => undefined);
		};
	}, []);

	// info 区间或刷新信号变化：刷新信号变化时绕过缓存
	useEffect(() => {
		const tokenChanged = lastTokenRef.current !== null && lastTokenRef.current !== refreshToken;
		lastTokenRef.current = refreshToken;
		void fetchData(tokenChanged);
	}, [fetchData, refreshToken]);

	useEffect(() => {
		// info 价目/币种变更：价目已变化，强制绕过缓存
		const onChanged = (): void => {
			void fetchData(true);
		};
		window.addEventListener(PRICING_CHANGED_EVENT, onChanged);
		return () => {
			window.removeEventListener(PRICING_CHANGED_EVENT, onChanged);
		};
	}, [fetchData]);

	/** 手动刷新 */
	const refresh = useCallback(() => {
		void fetchData(true);
	}, [fetchData]);

	return { data, loading, refresh };
}
