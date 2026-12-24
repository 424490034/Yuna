/**
 * providerPlanLimit — provider 计划并发上限共享核心
 *
 * 订阅型 provider 的套餐对同一凭证的在途请求有硬上限。本模块维护登记表并
 * 提供上限解析、生效值收敛与超限判定；主进程并发租约与渲染层只读展示共用
 * 同一份登记，避免两处维护漂移。无 IO，便于单测。
 */

/** 单条计划并发上限登记 */
export interface ProviderPlanMaxInFlightRow {
	/** 规范 provider id */
	readonly providerId: string;
	/** 计划允许的在途请求上限 */
	readonly maxInFlight: number;
}

/** 已知计划并发上限登记表（按套餐硬性上限登记） */
export const PROVIDER_PLAN_MAX_IN_FLIGHT_ROWS: readonly ProviderPlanMaxInFlightRow[] = [
	{ providerId: 'coralbricks-subscription', maxInFlight: 1 },
];

/** 归一 plan 上限：非法或非正返回 undefined */
export function normalizePlanMaxInFlight(value: number | undefined): number | undefined {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
		return undefined;
	}
	return Math.floor(value);
}

/** 归一 provider token（小写、空白转连字符） */
export function normalizePlanProviderToken(raw: string | undefined): string {
	if (typeof raw !== 'string') {
		return '';
	}
	return raw.trim().toLowerCase().replace(/\s+/g, '-');
}

/** 按规范 provider id 精确查已登记上限（未登记返回 undefined） */
export function lookupProviderPlanMaxInFlight(canonicalProviderId: string | undefined): number | undefined {
	const token = normalizePlanProviderToken(canonicalProviderId);
	if (!token) {
		return undefined;
	}
	const row = PROVIDER_PLAN_MAX_IN_FLIGHT_ROWS.find((entry) => entry.providerId === token);
	return row ? normalizePlanMaxInFlight(row.maxInFlight) : undefined;
}

/** 生效上限：计划登记只降不升（计划优先，设置只能更低） */
export function resolveEffectivePlanMaxInFlight(
	base: number | undefined,
	setting: number | undefined
): number | undefined {
	const registered = normalizePlanMaxInFlight(base);
	const override = normalizePlanMaxInFlight(setting);
	if (registered === undefined) {
		return override;
	}
	if (override === undefined) {
		return registered;
	}
	return Math.min(registered, override);
}

/** 配置是否超过计划上限：设置有效且大于已登记计划上限时为 true */
export function isPlanMaxInFlightExceeded(plan: number | undefined, setting: number | undefined): boolean {
	const registered = normalizePlanMaxInFlight(plan);
	const configured = normalizePlanMaxInFlight(setting);
	return registered !== undefined && configured !== undefined && configured > registered;
}
