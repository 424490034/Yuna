import { checkNodeVersion, compareSemver, parseSemver } from './lspRuntimeCompat';

describe('parseSemver', () => {
	it('解析三段版本并忽略前缀 v', () => {
		expect(parseSemver('v22.22.2')).toEqual([22, 22, 2]);
		expect(parseSemver('14')).toEqual([14, 0, 0]);
	});

	it('非法段按 0 处理', () => {
		expect(parseSemver('abc.1.x')).toEqual([0, 1, 0]);
	});
});

describe('compareSemver', () => {
	it('按主次补丁依次比较', () => {
		expect(compareSemver('22.22.2', '14.0.0')).toBeGreaterThan(0);
		expect(compareSemver('14.0.0', '14.0.1')).toBeLessThan(0);
		expect(compareSemver('18.0.0', '18.0.0')).toBe(0);
	});
});

describe('checkNodeVersion', () => {
	it('未声明最低版本时直接通过', () => {
		expect(checkNodeVersion(undefined, '1.0.0')).toEqual({ ok: true });
	});

	it('满足要求时通过', () => {
		expect(checkNodeVersion('14.0.0', '22.22.2')).toEqual({ ok: true });
	});

	it('不满足时给出含两侧版本的说明', () => {
		const result = checkNodeVersion('22.22.2', '18.20.0');
		expect(result.ok).toBe(false);
		expect(result.reason).toContain('22.22.2');
		expect(result.reason).toContain('18.20.0');
	});
});
