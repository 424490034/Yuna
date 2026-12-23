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
});

describe('readConfigurationDefault / readConfigurationTitle', () => {
	it('读取标量默认值，非标量返回 undefined', () => {
		expect(readConfigurationDefault({ type: 'boolean', default: false })).toBe(false);
		expect(readConfigurationDefault({ type: 'number', default: 0 })).toBe(0);
		expect(readConfigurationDefault({ type: 'string', default: '' })).toBe('');
		expect(readConfigurationDefault({ type: 'array', default: [1] })).toBeUndefined();
		expect(readConfigurationDefault('nope')).toBeUndefined();
	});

	it('标题优先 title，其次 description，最后回落配置键', () => {
		expect(readConfigurationTitle({ title: '开关' }, 'demo.enabled')).toBe('开关');
		expect(readConfigurationTitle({ description: '说明' }, 'demo.enabled')).toBe('说明');
		expect(readConfigurationTitle({}, 'demo.enabled')).toBe('demo.enabled');
	});
});
