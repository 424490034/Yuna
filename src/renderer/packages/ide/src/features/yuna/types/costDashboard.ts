// info 消耗统计视图类型（与主进程 costDashboardCore 契约一致）
import type { PriceCurrency } from '../../../../../../../shared/ide/petPricing';
import type { UsageEventKind } from '../../../../../../../shared/ide/usageEventKind';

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

/** 按周/月桶行 */
export type CostDashboardBucket = CostDashboardRow & {
	bucketKey: string;
	startMs: number;
	endMs: number;
};

/** 按模型行 */
export type CostDashboardModelRow = CostDashboardRow & { modelId: string; providerId: string };

/** 按提供商行 */
export type CostDashboardProviderRow = CostDashboardRow & { providerId: string };

/** 按用途行 */
export type CostDashboardPurposeRow = CostDashboardRow & {
	purpose: string;
	kind: UsageEventKind;
};

/** 按归类行 */
export type CostDashboardKindRow = CostDashboardRow & { kind: UsageEventKind };

/** 模型单价行（每百万 token，已折算全局币种） */
export type CostDashboardPricingRow = {
	providerId: string;
	modelId: string;
	currency: PriceCurrency;
	inputPerMillion: number;
	outputPerMillion: number;
	cacheReadPerMillion: number;
	cacheWritePerMillion: number;
	source: 'settings' | 'catalog';
};

/** 逐事件明细行（CSV） */
export type CostDashboardDetailRow = CostMoneyBuckets & {
	at: number;
	modelId: string;
	providerId: string;
	threadId: string;
	mode: string;
	purpose: string;
	gatewayId?: string;
	gatewayName?: string;
	tokens: CostTokenBuckets;
};

/** 消耗统计成功响应 */
export type CostDashboardData = {
	ok: true;
	/** 主进程缓存状态（fresh/cached/stale） */
	cache?: string;
	/** 是否回退了旧缓存 */
	stale?: boolean;
	currency: PriceCurrency;
	fromMs: number;
	toMs: number;
	totals: CostDashboardRow;
	daily: CostDashboardDay[];
	weekly: CostDashboardBucket[];
	monthly: CostDashboardBucket[];
	byModel: CostDashboardModelRow[];
	byProvider: CostDashboardProviderRow[];
	byPurpose: CostDashboardPurposeRow[];
	byKind: CostDashboardKindRow[];
	pricing: CostDashboardPricingRow[];
	details: CostDashboardDetailRow[];
	duplicatesSkipped: number;
};

/** 消耗统计响应（失败含 disabled/no-directory/invalid-range） */
export type CostDashboardResponse =
	| CostDashboardData
	| {
			ok: false;
			reason?: 'disabled' | 'no-directory' | 'timeout' | 'stopped' | 'stale' | 'error';
			error?: string;
	  };

/** 曲线粒度：日 / 周 / 月 */
export type CostChartGranularity = 'day' | 'week' | 'month';
