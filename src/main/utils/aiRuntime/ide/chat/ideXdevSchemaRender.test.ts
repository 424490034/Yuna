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

describe('$ref 解码与解析会话', () => {
	it('百分号编码的 $defs 键可解析', () => {
		const result = jsonSchemaToTypeScript({
			$defs: { 'my def': { type: 'object', properties: { n: { type: 'string' } } } },
			type: 'array',
			items: { $ref: '#/$defs/my%20def' },
		});
		expect(result).toContain('n?: string');
	});

	it('JSON Pointer ~1 反转义为 /', () => {
		const result = jsonSchemaToTypeScript({
			$defs: { 'a/b': { type: 'object', properties: { p: { type: 'string' } } } },
			type: 'array',
			items: { $ref: '#/$defs/a~1b' },
		});
		expect(result).toContain('p?: string');
	});

	it('~0 先于 ~1 的反转义顺序（键含字面 ~1）', () => {
		const result = jsonSchemaToTypeScript({
			$defs: { 'a~1b': { type: 'object', properties: { q: { type: 'number' } } } },
			type: 'array',
			items: { $ref: '#/$defs/a~01b' },
		});
		expect(result).toContain('q?: number');
	});

	it('非法百分号序列回落原文键查找', () => {
		const result = jsonSchemaToTypeScript({
			$defs: { '10%zz': { type: 'object', properties: { r: { type: 'boolean' } } } },
			type: 'array',
			items: { $ref: '#/$defs/10%zz' },
		});
		expect(result).toContain('r?: boolean');
	});

	it('多段 JSON Pointer 从 def 节点下钻', () => {
		const result = jsonSchemaToTypeScript({
			$defs: { Foo: { type: 'object', properties: { bar: { type: 'number' } } } },
			type: 'array',
			items: { $ref: '#/$defs/Foo/properties/bar' },
		});
		expect(result).toBe('number[]');
	});

	it('同一 $ref 多次出现解析一致（会话缓存）', () => {
		const result = jsonSchemaToTypeScript({
			$defs: { A: { type: 'string' } },
			type: 'object',
			properties: { x: { $ref: '#/$defs/A' }, y: { $ref: '#/$defs/A' } },
		});
		expect(result).toContain('x?: string');
		expect(result).toContain('y?: string');
	});

	it('$ref 自引用环防护不回归', () => {
		const defs = {
			Node: {
				type: 'object',
				properties: { next: { $ref: '#/$defs/Node' } },
			},
		};
		const result = jsonSchemaToTypeScript({
			$defs: defs,
			type: 'array',
			items: { $ref: '#/$defs/Node' },
		});
		expect(result).toContain('next?: Node');
	});
});

describe('allOf 与 anyOf/oneOf 混合合并', () => {
	it('单 allOf 对象成员结构合并为单对象（属性并集）', () => {
		const result = jsonSchemaToTypeScript({
			allOf: [
				{ type: 'object', properties: { a: { type: 'string' } } },
				{ type: 'object', properties: { b: { type: 'number' } } },
			],
		});
		expect(result).toContain('a?: string;');
		expect(result).toContain('b?: number;');
		expect(result).not.toContain('&');
	});

	it('双 allOf 属性冲突后者胜且 required 并集', () => {
		const result = jsonSchemaToTypeScript({
			allOf: [
				{ type: 'object', properties: { x: { type: 'string' } }, required: ['x'] },
				{ type: 'object', properties: { x: { type: 'number' }, y: { type: 'boolean' } }, required: ['y'] },
			],
		});
		expect(result).toContain('x: number;');
		expect(result).toContain('y: boolean;');
		expect(result).not.toContain('x: string');
		expect(result).not.toContain('x?:');
	});

	it('allOf 含非对象成员时保持交叉渲染', () => {
		expect(jsonSchemaToTypeScript({ allOf: [{ type: 'string' }, { type: 'number' }] })).toBe('string & number');
	});

	it('allOf 与 anyOf 同节点：base 与各分支合并为联合', () => {
		const result = jsonSchemaToTypeScript({
			allOf: [{ type: 'object', properties: { base: { type: 'string' } } }],
			anyOf: [
				{ type: 'object', properties: { a: { type: 'number' } } },
				{ type: 'object', properties: { b: { type: 'boolean' } } },
			],
		});
		expect(result).toContain('|');
		expect(result).toContain('base?: string;');
		expect(result).toContain('a?: number;');
		expect(result).toContain('b?: boolean;');
	});

	it('anyOf 分支内含 allOf：分支先结构合并再联合', () => {
		const result = jsonSchemaToTypeScript({
			anyOf: [
				{
					allOf: [
						{ type: 'object', properties: { a: { type: 'string' } } },
						{ type: 'object', properties: { b: { type: 'number' } } },
					],
				},
				{ type: 'string' },
			],
		});
		expect(result).toContain('a?: string;');
		expect(result).toContain('b?: number;');
		expect(result).toContain('| string');
		expect(result).not.toContain('&');
	});

	it('allOf 成员内含 anyOf：交叉保留联合（兼容现状）', () => {
		const result = jsonSchemaToTypeScript({
			allOf: [{ anyOf: [{ type: 'string' }, { type: 'number' }] }, { type: 'object', properties: { a: { type: 'boolean' } } }],
		});
		expect(result).toContain('string | number');
		expect(result).toContain('a?: boolean;');
		expect(result).toContain('&');
	});

	it('oneOf 单独使用不回归', () => {
		expect(jsonSchemaToTypeScript({ oneOf: [{ type: 'string' }, { type: 'number' }] })).toBe('string | number');
	});
});
