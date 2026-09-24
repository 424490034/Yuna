import { resolveAgentMaxStepsFromRaw } from '../agentSettingsResolveCore';

describe('resolveAgentMaxStepsFromRaw', () => {
	it('未设置（undefined/null）回退默认上限（防无限步 token 失控）', () => {
		expect(resolveAgentMaxStepsFromRaw(undefined, 50)).toBe(50);
		expect(resolveAgentMaxStepsFromRaw(null, 50)).toBe(50);
	});

	it('显式数字生效（正数向下取整）', () => {
		expect(resolveAgentMaxStepsFromRaw(30, 50)).toBe(30);
		expect(resolveAgentMaxStepsFromRaw(12.7, 50)).toBe(12);
		expect(resolveAgentMaxStepsFromRaw('30', 50)).toBe(30);
	});

	it('显式逃生口（0/"0"/unlimited/off）不限制', () => {
		expect(resolveAgentMaxStepsFromRaw(0, 50)).toBe(Number.POSITIVE_INFINITY);
		expect(resolveAgentMaxStepsFromRaw('0', 50)).toBe(Number.POSITIVE_INFINITY);
		expect(resolveAgentMaxStepsFromRaw('unlimited', 50)).toBe(Number.POSITIVE_INFINITY);
		expect(resolveAgentMaxStepsFromRaw('off', 50)).toBe(Number.POSITIVE_INFINITY);
		expect(resolveAgentMaxStepsFromRaw(' UNLIMITED ', 50)).toBe(Number.POSITIVE_INFINITY);
	});

	it('无效值（负数/非数字串/空串/布尔/对象）回退默认上限', () => {
		expect(resolveAgentMaxStepsFromRaw(-5, 50)).toBe(50);
		expect(resolveAgentMaxStepsFromRaw('abc', 50)).toBe(50);
		expect(resolveAgentMaxStepsFromRaw('', 50)).toBe(50);
		expect(resolveAgentMaxStepsFromRaw(true, 50)).toBe(50);
		expect(resolveAgentMaxStepsFromRaw({ a: 1 }, 50)).toBe(50);
		expect(resolveAgentMaxStepsFromRaw(['30'], 50)).toBe(50);
	});

	it('fallback 可定制（团队专家默认 25 语义）', () => {
		expect(resolveAgentMaxStepsFromRaw(undefined, 25)).toBe(25);
	});
});
