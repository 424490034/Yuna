import {
	configurationFieldOf,
	readConfigurationDefault,
	readConfigurationTitle,
} from '../../../../../../agent-chat/src/extensions/extConfigurationFields';

describe('configurationFieldOf', () => {
	it('按标量类型映射控件种类', () => {
		expect(configurationFieldOf({ type: 'boolean' })).toEqual({ kind: 'boolean' });
		expect(configurationFieldOf({ type: 'number' })).toEqual({ kind: 'number' });
		expect(configurationFieldOf({ type: 'integer' })).toEqual({ kind: 'number' });
		expect(configurationFieldOf({ type: 'string' })).toEqual({ kind: 'string' });
	});

	it('enum 映射为下拉，enumDescriptions 作为展示文案', () => {
		expect(
			configurationFieldOf({ type: 'string', enum: ['a', 'b'], enumDescriptions: ['甲', ''] })
		).toEqual({
			kind: 'enum',
			options: [
				{ value: 'a', label: '甲' },
				{ value: 'b', label: 'b' },
			],
		});
	});

	it('object / array 显式标为 unsupported（不静默降级为文本框）', () => {
		expect(configurationFieldOf({ type: 'object' })).toEqual({ kind: 'unsupported', reason: 'object' });
		expect(configurationFieldOf({ type: 'array' })).toEqual({ kind: 'unsupported', reason: 'array' });
		// info 「object + null」是 vscode 常见写法：单一非 null 类型仍是 object
		expect(configurationFieldOf({ type: ['object', 'null'] })).toEqual({ kind: 'unsupported', reason: 'object' });
		expect(configurationFieldOf({ type: ['string', 'number'] })).toEqual({ kind: 'unsupported', reason: 'mixed' });
		expect(configurationFieldOf({ properties: { a: { type: 'string' } } })).toEqual({
			kind: 'unsupported',
			reason: 'object',
		});
	});

	it('纯标量多类型按字符串处理；非对象 schema 标为 unsupported', () => {
		expect(configurationFieldOf({ type: ['string', 'null'] })).toEqual({ kind: 'string' });
		expect(configurationFieldOf(undefined)).toEqual({ kind: 'unsupported', reason: 'mixed' });
	});

	it('enum 含非标量项时回落 unsupported（不可用下拉承载）', () => {
		expect(configurationFieldOf({ type: 'string', enum: [{ a: 1 }] })).toEqual({
			kind: 'unsupported',
			reason: 'mixed',
		});
	});

	it('数字与布尔枚举选项保留原始类型，避免保存后类型漂移', () => {
		expect(configurationFieldOf({ type: 'number', enum: [1, 2] })).toEqual({
			kind: 'enum',
			options: [
				{ value: 1, label: '1' },
				{ value: 2, label: '2' },
			],
		});
		expect(configurationFieldOf({ type: 'boolean', enum: [true, false] })).toEqual({
			kind: 'enum',
			options: [
				{ value: true, label: 'true' },
				{ value: false, label: 'false' },
			],
		});
	});
});

describe('readConfigurationDefault / readConfigurationTitle', () => {
	it('读取完整 JSON 默认值，对象/数组/null 不丢失', () => {
		expect(readConfigurationDefault({ type: 'boolean', default: false })).toBe(false);
		expect(readConfigurationDefault({ type: 'number', default: 0 })).toBe(0);
		expect(readConfigurationDefault({ type: 'string', default: '' })).toBe('');
		expect(readConfigurationDefault({ type: 'array', default: [1] })).toEqual([1]);
		expect(readConfigurationDefault({ type: 'object', default: { a: 1 } })).toEqual({ a: 1 });
		expect(readConfigurationDefault({ type: ['string', 'null'], default: null })).toBeNull();
		expect(readConfigurationDefault({ type: 'string' })).toBeUndefined();
		expect(readConfigurationDefault('nope')).toBeUndefined();
	});

	it('标题优先 title，其次 description，最后回落配置键', () => {
		expect(readConfigurationTitle({ title: '开关' }, 'demo.enabled')).toBe('开关');
		expect(readConfigurationTitle({ description: '说明' }, 'demo.enabled')).toBe('说明');
		expect(readConfigurationTitle({}, 'demo.enabled')).toBe('demo.enabled');
	});
});
