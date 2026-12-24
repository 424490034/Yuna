import {
	MAX_TOOL_ROUNDS_DEFAULT_OPTION,
	resolveMaxToolRoundsOptionValue,
	parseMaxToolRoundsOptionValue,
	buildMaxToolRoundsOptions,
	withCurrentNumericOption,
} from '../../../../../../agent-chat/src/utils/maxToolRoundsSetting';

describe('resolveMaxToolRoundsOptionValue', () => {
	it('未设置时回落到默认档位', () => {
		expect(resolveMaxToolRoundsOptionValue(undefined)).toBe(MAX_TOOL_ROUNDS_DEFAULT_OPTION);
		expect(resolveMaxToolRoundsOptionValue(null)).toBe(MAX_TOOL_ROUNDS_DEFAULT_OPTION);
	});

	it('0 表示不限制，必须回显为不限制而非默认', () => {
		expect(resolveMaxToolRoundsOptionValue(0)).toBe('0');
	});

	it('已知档位原样回显', () => {
		expect(resolveMaxToolRoundsOptionValue(80)).toBe('80');
		expect(resolveMaxToolRoundsOptionValue(200)).toBe('200');
	});

	it('非档位正数按真实生效值回显，不回落默认', () => {
		expect(resolveMaxToolRoundsOptionValue(60)).toBe('60');
		expect(resolveMaxToolRoundsOptionValue(150.9)).toBe('150');
	});

	it('负数与非法值回落默认档位', () => {
		expect(resolveMaxToolRoundsOptionValue(-1)).toBe(MAX_TOOL_ROUNDS_DEFAULT_OPTION);
		expect(resolveMaxToolRoundsOptionValue(Number.NaN)).toBe(MAX_TOOL_ROUNDS_DEFAULT_OPTION);
		expect(resolveMaxToolRoundsOptionValue(Number.POSITIVE_INFINITY)).toBe(MAX_TOOL_ROUNDS_DEFAULT_OPTION);
		expect(resolveMaxToolRoundsOptionValue('abc')).toBe(MAX_TOOL_ROUNDS_DEFAULT_OPTION);
	});
});

describe('parseMaxToolRoundsOptionValue', () => {
	it('默认档位写回 undefined（交由后端按默认上限处理）', () => {
		expect(parseMaxToolRoundsOptionValue(MAX_TOOL_ROUNDS_DEFAULT_OPTION)).toBeUndefined();
	});

	it('不限制写回 0', () => {
		expect(parseMaxToolRoundsOptionValue('0')).toBe(0);
	});

	it('数字档位写回对应步数', () => {
		expect(parseMaxToolRoundsOptionValue('80')).toBe(80);
	});

	it('非法输入写回 undefined 而非 NaN', () => {
		expect(parseMaxToolRoundsOptionValue('abc')).toBeUndefined();
	});
});

describe('buildMaxToolRoundsOptions', () => {
	const build = (current: unknown) =>
		buildMaxToolRoundsOptions({
			defaultLabel: '默认文案',
			unlimitedLabel: '不限制文案',
			current,
		});

	it('始终包含默认档位与不限制档位', () => {
		const values = build(0).map((o) => o.value);
		expect(values).toContain(MAX_TOOL_ROUNDS_DEFAULT_OPTION);
		expect(values).toContain('0');
	});

	it('当前值为非档位正数时补充自定义项，保证该值可被选中回显', () => {
		const values = build(60).map((o) => o.value);
		expect(values).toContain('60');
	});

	it('当前值为已知档位时不产生重复项', () => {
		const values = build(100).map((o) => o.value);
		expect(values.filter((x) => x === '100')).toHaveLength(1);
	});

	it('当前值非法时不补充自定义项', () => {
		const values = build(Number.NaN).map((o) => o.value);
		expect(values).toEqual(['default', '80', '100', '150', '200', '0']);
	});
});

describe('withCurrentNumericOption', () => {
	const base = [
		{ value: '0', label: '不限制' },
		{ value: '1800000', label: '30m' },
	];

	it('当前值已存在时原样返回', () => {
		expect(withCurrentNumericOption(base, '1800000')).toBe(base);
	});

	it('当前值缺失时追加到末尾', () => {
		expect(withCurrentNumericOption(base, '900000').map((o) => o.value)).toEqual([
			'0',
			'1800000',
			'900000',
		]);
	});

	it('当前值为空串时不追加', () => {
		expect(withCurrentNumericOption(base, '')).toBe(base);
	});
});
