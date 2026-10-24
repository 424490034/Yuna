/**
 * @jest-environment node
 */
// info strictToolValidation 单元测试 — strict 模式工具 schema 预检 + 单工具隔离
// info 覆盖：enum/const 与 type 矛盾检测；隔离后 tool_choice 兜底；健康工具不受影响

import {
	findStrictToolSchemaViolation,
	quarantineInvalidTools,
} from '../strictToolValidation';

describe('findStrictToolSchemaViolation（schema 矛盾预检）', () => {
	it('enum 值与声明 type 矛盾（string 枚举挂在 null 分支）→ 命中并给出路径', () => {
		const schema = {
			type: 'object',
			properties: {
				branch: {
					anyOf: [
						{ type: 'string', enum: ['a', 'b'] },
						{ type: 'null', enum: ['a'] },
					],
				},
			},
		};
		expect(findStrictToolSchemaViolation(schema)).toBe('#/properties/branch/anyOf/1');
	});

	it('array 节点挂满足 array 类型的 enum → 合法不命中（宽松判定）', () => {
		const schema = {
			type: 'object',
			properties: {
				tags: { type: 'array', enum: [['a']] },
			},
		};
		expect(findStrictToolSchemaViolation(schema)).toBeNull();
	});

	it('健康 schema → null', () => {
		const schema = {
			type: 'object',
			properties: {
				name: { type: 'string', enum: ['a', 'b'] },
				count: { type: 'integer', enum: [1, 2, 3] },
				tags: { type: 'array', items: { type: 'string' } },
				inner: { type: 'object', properties: { ok: { type: 'boolean' } } },
			},
		};
		expect(findStrictToolSchemaViolation(schema)).toBeNull();
	});

	it('integer 节点 enum 全部值均为浮点（无一满足 integer）→ 命中', () => {
		const schema = {
			type: 'object',
			properties: { n: { type: 'integer', enum: [2.5, 3.5] } },
		};
		expect(findStrictToolSchemaViolation(schema)).toBe('#/properties/n');
	});

	it('数组根内的矛盾节点 → 命中带索引路径', () => {
		const schema = [{ type: 'string', enum: [1] }];
		expect(findStrictToolSchemaViolation(schema)).toBe('#/0');
	});
});

describe('quarantineInvalidTools（单工具隔离）', () => {
	const healthyTool = {
		type: 'function',
		name: 'read',
		description: '读文件',
		parameters: { type: 'object', properties: { path: { type: 'string' } } },
		strict: true,
	};
	const brokenTool = {
		type: 'function',
		name: 'broken',
		description: '坏工具',
		parameters: {
			type: 'object',
			properties: { v: { type: 'null', enum: ['x'] } },
		},
		strict: true,
	};

	it('坏工具被隔离，健康工具保留并返回隔离名单', () => {
		const result = quarantineInvalidTools([healthyTool, brokenTool]);
		expect(result.tools).toHaveLength(1);
		expect((result.tools[0] as { name: string }).name).toBe('read');
		expect(result.quarantined).toEqual(['broken']);
	});

	it('全部工具健康 → 原样返回空隔离名单', () => {
		const result = quarantineInvalidTools([healthyTool, healthyTool]);
		expect(result.tools).toHaveLength(2);
		expect(result.quarantined).toEqual([]);
	});

	it('全部工具损坏 → 清空工具列表（宁可不带工具也不能整轮 400）', () => {
		const result = quarantineInvalidTools([brokenTool]);
		expect(result.tools).toHaveLength(0);
		expect(result.quarantined).toEqual(['broken']);
	});

	it('空工具列表 → 空结果', () => {
		const result = quarantineInvalidTools([]);
		expect(result.tools).toEqual([]);
		expect(result.quarantined).toEqual([]);
	});
});
