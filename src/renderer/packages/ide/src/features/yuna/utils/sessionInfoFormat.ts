import {
	priceCurrencySymbol,
	type PriceCurrency,
} from '../../../../../../../shared/ide/petPricing';

/** 费用四桶 token 形状（与会话费用汇总同口径） */
export interface SessionInfoTokenBuckets {
	/* 缓存命中 token */
	cacheRead: number;
	/* 缓存写入 token */
	cacheWrite: number;
	/* 输入 token */
	input: number;
	/* 输出 token */
	output: number;
}

/** 费用格式化：小额显示占位，其余按币种符号 + 两位小数 */
export function formatSessionCost(amount: number, currency: PriceCurrency): string {
	const symbol = priceCurrencySymbol(currency);
	return amount > 0 && amount < 0.01 ? '<0.01' : `${symbol}${amount.toFixed(2)}`;
}

/** 汇总费用四桶 token；无 token 数据或总量非正时返回 null（不臆造 0） */
export function sumSessionCostTokens(tokens: SessionInfoTokenBuckets | null): number | null {
	if (!tokens) {
		return null;
	}
	const { input, output, cacheRead, cacheWrite } = tokens;
	const total = input + output + cacheRead + cacheWrite;
	return Number.isFinite(total) && total > 0 ? total : null;
}
