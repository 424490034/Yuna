// info 消耗统计读取 hook（只读接口 usageStats:costDashboard；按区间拉取全局币种费用）
import { useCallback, useEffect, useRef, useState } from 'react';
import { axiosInstance } from '../../../config/setupAxios';
import { NodeIPCServerUrl } from '../../../consts/request';
import { resolveUsagePeriodRange, type UsagePeriod } from '../../../../../../../shared/ide/usagePeriod';
import type { CostDashboardResponse } from '../types/costDashboard';
import { PRICING_CHANGED_EVENT } from './usePricingCurrency';

/** 从窗口地址解析 yunaWinId（与 platformYunaShell 同款口径） */
const readYunaWinId = (): string => {
	try {
		return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
	} catch {
		return '';
	}
};

/** 消耗统计 hook 返回值 */
export type CostDashboardState = {
	/** 响应（未加载为 null） */
	data: CostDashboardResponse | null;
	/** 是否加载中 */
	loading: boolean;
	/** 手动刷新 */
	refresh: () => void;
};

/** 按区间读取消耗统计 */
export function useCostDashboard(period: UsagePeriod, refreshToken = 0): CostDashboardState {
	const [data, setData] = useState<CostDashboardResponse | null>(null);
	const [loading, setLoading] = useState(false);
	/** 挂载标记（异步请求避免卸载后写状态） */
	const mountedRef = useRef(true);

	// info 拉取当前区间数据（区间边界在请求时按本地时区计算）
	const fetchData = useCallback(async () => {
		if (!mountedRef.current) {
			return;
		}
		// info refreshToken 仅用于触发依赖变更（不参与请求参数）
		void refreshToken;
		setLoading(true);
		try {
			const { fromMs, toMs } = resolveUsagePeriodRange(period, new Date());
			const response = await axiosInstance.post(NodeIPCServerUrl.IdeChatRpc, {
				action: 'usageStats:costDashboard',
				args: [{ fromMs, toMs }],
				yunaWinId: readYunaWinId(),
			});
			if (!mountedRef.current) {
				return;
			}
			setData((response.data ?? null) as CostDashboardResponse | null);
		} catch {
			// info 统计关闭/接口失败：保留空态由面板隐藏
			setData(null);
		} finally {
			if (mountedRef.current) {
				setLoading(false);
			}
		}
	}, [period, refreshToken]);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	useEffect(() => {
		void fetchData();
		/** 价目/币种变更：重新拉取统计 */
		const onChanged = (): void => {
			void fetchData();
		};
		window.addEventListener(PRICING_CHANGED_EVENT, onChanged);
		return () => {
			window.removeEventListener(PRICING_CHANGED_EVENT, onChanged);
		};
	}, [fetchData]);

	/** 手动刷新 */
	const refresh = useCallback(() => {
		void fetchData();
	}, [fetchData]);

	return { data, loading, refresh };
}
