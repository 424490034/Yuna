import { jsonSchemaToTypeScript } from './ideXdevSchemaRender';

describe('JSON Schema → TS 渲染', () => {
	it('对象属性 + required + 描述注释', () => {
		const result = jsonSchemaToTypeScript({
			type: 'object',
			properties: {
				filename: { type: 'string', description: '记忆索引中的文件名' },
				limit: { type: 'integer' },
			},
			required: ['filename'],
		});
		expect(result).toContain('/** 记忆索引中的文件名 */');
		expect(result).toContain('filename: string;');
		expect(result).toContain('limit?: number;');
	});

	it('enum/const 联合与 anyOf', () => {
		expect(jsonSchemaToTypeScript({ enum: ['a', 'b'] })).toBe('"a" | "b"');
		expect(jsonSchemaToTypeScript({ const: 'fixed' })).toBe('"fixed"');
		expect(jsonSchemaToTypeScript({ anyOf: [{ type: 'string' }, { type: 'number' }] })).toBe('string | number');
	});

	it('数组内联与 Array<T> 降级、$ref 解析', () => {
		expect(jsonSchemaToTypeScript({ type: 'array', items: { type: 'string' } })).toBe('string[]');
		expect(jsonSchemaToTypeScript({ type: 'array', items: { type: 'string' }, description: '' })).toBe('string[]');
		const withRef = jsonSchemaToTypeScript({
			$defs: { Named: { type: 'object', properties: { n: { type: 'string' } } } },
			type: 'array',
			items: { $ref: '#/$defs/Named' },
		});
		expect(withRef).toContain('Array<{');
	});

	it('非对象与 true/false 形态', () => {
		expect(jsonSchemaToTypeScript(true)).toBe('unknown');
		expect(jsonSchemaToTypeScript(false)).toBe('never');
		expect(jsonSchemaToTypeScript('not-a-schema')).toBe('unknown');
	});
});
