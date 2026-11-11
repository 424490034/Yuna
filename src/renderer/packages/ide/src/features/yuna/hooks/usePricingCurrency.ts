// info 全局计价币种与汇率读取 hook（设置快照来源：pet-settings RPC）
import { useCallback, useEffect, useRef, useState } from 'react';
import {
	DEFAULT_PRICING_CURRENCY,
	DEFAULT_USD_TO_CNY,
	normalizePriceCurrency,
	normalizeUsdToCny,
	type PriceCurrency,
} from '../../../../../../../shared/ide/petPricing';
import { useGetPetSettings } from '../apis/petSettings';

/** 价目/币种变更事件（模型计价页保存后广播，预算卡与消耗统计即时刷新） */
export const PRICING_CHANGED_EVENT = 'yuna:pricing-changed';

/** 全局币种状态 */
export type PricingCurrencyState = {
	/** 全局统计币种 */
	currency: PriceCurrency;
	/** 1 USD = ? CNY（<=0 表示未配置） */
	usdToCny: number;
	/** 是否已成功读取设置 */
	loaded: boolean;
};

/** 读取全局计价币种与汇率 */
export function usePricingCurrency(): PricingCurrencyState {
	const [state, setState] = useState<PricingCurrencyState>({
		currency: DEFAULT_PRICING_CURRENCY,
		usdToCny: DEFAULT_USD_TO_CNY,
		loaded: false,
	});
	const [, getPetSettings] = useGetPetSettings();
	/** 挂载标记（事件触发的异步读取避免卸载后写状态） */
	const mountedRef = useRef(true);

	/** 读取一次设置快照（返回取消函数） */
	const load = useCallback(() => {
		let cancelled = false;
		// info 测试环境/未就绪时 fetch 可能不返回 Promise 或同步抛错：守卫后再链式处理
		let request: ReturnType<typeof getPetSettings> | undefined;
		try {
			request = getPetSettings();
		} catch {
			request = undefined;
		}
		if (!request || typeof request.then !== 'function') {
			return () => {
				cancelled = true;
			};
		}
		request
			.then((response) => {
				if (cancelled || !mountedRef.current) {
					return;
				}
				const settings = response.data?.settings?.settings;
				if (response.data?.ok && settings) {
					setState({
						currency: normalizePriceCurrency(settings.pricingCurrency),
						usdToCny: normalizeUsdToCny(settings.usdToCny),
						loaded: true,
					});
				}
			})
			.catch(() => {
				/* 读取失败保留默认美元口径 */
			});
		return () => {
			cancelled = true;
		};
	}, [getPetSettings]);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	useEffect(() => {
		const cleanup = load();
		/** 币种变更事件：重新读取 */
		const onChanged = (): void => {
			load();
		};
		window.addEventListener(PRICING_CHANGED_EVENT, onChanged);
		return () => {
			cleanup();
			window.removeEventListener(PRICING_CHANGED_EVENT, onChanged);
		};
	}, [load]);

	return state;
}
