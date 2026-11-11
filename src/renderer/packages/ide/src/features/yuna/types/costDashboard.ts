// info 消耗统计视图数据类型（与主进程 costDashboardCore 契约一致）
import type { PriceCurrency } from '../../../../../../../shared/ide/petPricing';

/** token 明细 */
export type CostTokenBuckets = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	total: number;
};

/** 费用明细 */
export type CostMoneyBuckets = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	total: number;
};

/** 汇总行 */
export type CostDashboardRow = CostMoneyBuckets & {
	currency: PriceCurrency;
	tokens: CostTokenBuckets;
	turnCount: number;
};

/** 按天行 */
export type CostDashboardDay = CostDashboardRow & { dayKey: string };

/** 按模型行 */
export type CostDashboardModelRow = CostDashboardRow & { modelId: string; providerId: string };

/** 按提供商行 */
export type CostDashboardProviderRow = CostDashboardRow & { providerId: string };

/** 逐事件明细（CSV） */
export type CostDashboardDetailRow = CostMoneyBuckets & {
	at: number;
	modelId: string;
	providerId: string;
	threadId: string;
	mode: string;
	purpose: string;
	tokens: CostTokenBuckets;
};

/** 消耗统计成功响应 */
export type CostDashboardData = {
	ok: true;
	currency: PriceCurrency;
	fromMs: number;
	toMs: number;
	totals: CostDashboardRow;
	daily: CostDashboardDay[];
	byModel: CostDashboardModelRow[];
	byProvider: CostDashboardProviderRow[];
	details: CostDashboardDetailRow[];
};

/** 消耗统计响应（失败含 disabled/no-directory/invalid-range） */
export type CostDashboardResponse =
	| CostDashboardData
	| { ok: false; reason?: 'disabled' | 'no-directory'; error?: string };
