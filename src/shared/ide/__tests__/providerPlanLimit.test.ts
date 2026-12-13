/**
 * providerPlanLimit 单测：登记解析、生效值收敛与超限判定。
 */

import {
	PROVIDER_PLAN_MAX_IN_FLIGHT_ROWS,
	isPlanMaxInFlightExceeded,
	lookupProviderPlanMaxInFlight,
	normalizePlanMaxInFlight,
	resolveEffectivePlanMaxInFlight,
} from '../providerPlanLimit';

describe('lookupProviderPlanMaxInFlight', () => {
	it('命中已登记 provider 计划上限', () => {
		expect(lookupProviderPlanMaxInFlight('coralbricks-subscription')).toBe(1);
	});

	it('大小写与空白归一后仍命中', () => {
		expect(lookupProviderPlanMaxInFlight('  CORALBRICKS-SUBSCRIPTION ')).toBe(1);
	});

	it('未登记或空值返回 undefined', () => {
		expect(lookupProviderPlanMaxInFlight('openai')).toBeUndefined();
		expect(lookupProviderPlanMaxInFlight(undefined)).toBeUndefined();
		expect(lookupProviderPlanMaxInFlight('')).toBeUndefined();
	});

	it('登记表只含合法正上限', () => {
		for (const row of PROVIDER_PLAN_MAX_IN_FLIGHT_ROWS) {
			expect(normalizePlanMaxInFlight(row.maxInFlight)).toBeGreaterThan(0);
		}
	});
});

describe('resolveEffectivePlanMaxInFlight', () => {
	it('设置只可降低不可抬高', () => {
		expect(resolveEffectivePlanMaxInFlight(4, 2)).toBe(2);
		expect(resolveEffectivePlanMaxInFlight(1, 5)).toBe(1);
		expect(resolveEffectivePlanMaxInFlight(1, undefined)).toBe(1);
		expect(resolveEffectivePlanMaxInFlight(undefined, 3)).toBe(3);
	});

	it('非法设置项被忽略', () => {
		expect(resolveEffectivePlanMaxInFlight(1, 0)).toBe(1);
		expect(resolveEffectivePlanMaxInFlight(1, Number.NaN)).toBe(1);
		expect(resolveEffectivePlanMaxInFlight(undefined, undefined)).toBeUndefined();
	});
});

describe('isPlanMaxInFlightExceeded', () => {
	it('设置超过计划上限时判定为超限', () => {
		expect(isPlanMaxInFlightExceeded(1, 3)).toBe(true);
	});

	it('设置不超过计划或计划缺失时非超限', () => {
		expect(isPlanMaxInFlightExceeded(1, 1)).toBe(false);
		expect(isPlanMaxInFlightExceeded(4, 2)).toBe(false);
		expect(isPlanMaxInFlightExceeded(undefined, 8)).toBe(false);
		expect(isPlanMaxInFlightExceeded(1, undefined)).toBe(false);
	});
});
