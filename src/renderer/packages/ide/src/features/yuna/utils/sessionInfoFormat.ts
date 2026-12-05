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

/** 费用格式化：小额显示占位，其余按币种符号 + 指定小数位（默认两位；tooltip 可提高精度） */
export function formatSessionCost(
	amount: number,
	currency: PriceCurrency,
	fractionDigits = 2,
): string {
	const symbol = priceCurrencySymbol(currency);
	// info 默认两位保持既有阈值；更高精度时同步收窄可见阈值，避免把有值显示成占位
	const minVisible = fractionDigits > 2 ? Number(`1e-${fractionDigits}`) : 0.01;
	return amount > 0 && amount < minVisible
		? `<${minVisible}`
		: `${symbol}${amount.toFixed(fractionDigits)}`;
}

/**
 * fork 基线合计（分叉前 own+subagents 旧花费）。
 * 负值/非有限分项钳制为 0；无基线或合计非正返回 null（不展示假旧花费）。
 *
 * @param baseline fork 花费基线
 * @returns 旧花费合计；无有效旧花费时为 null
 */
export function sumForkBaselineCost(
	baseline: { own: number; subagents: number } | null | undefined,
): number | null {
	if (!baseline) {
		return null;
	}
	const own = Number.isFinite(baseline.own) ? Math.max(0, baseline.own) : 0;
	const subagents = Number.isFinite(baseline.subagents) ? Math.max(0, baseline.subagents) : 0;
	const total = own + subagents;
	return total > 0 ? total : null;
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
