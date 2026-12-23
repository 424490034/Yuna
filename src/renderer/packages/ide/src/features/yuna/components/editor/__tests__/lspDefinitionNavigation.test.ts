/**
 * lspDefinitionNavigation 单测：单定义直跳、多定义列全、空结果无动作、候选去重排序。
 */
import {
	normalizeDefinitionChoices,
	planDefinitionNavigation,
	type DefinitionChoice,
} from '../../../../../../../agent-chat/src/components/editor/lspDefinitionNavigation';

describe('planDefinitionNavigation', () => {
	it('无命中返回 none（不产生动作）', () => {
		expect(planDefinitionNavigation([])).toEqual({ kind: 'none' });
	});

	it('单定义返回 open 且命中为首个', () => {
		expect(planDefinitionNavigation(['only'])).toEqual({ kind: 'open', hit: 'only' });
	});

	it('多定义返回 list 并保留全部候选（不截断）', () => {
		const plan = planDefinitionNavigation(['a', 'b', 'c']);
		expect(plan).toEqual({ kind: 'list', hits: ['a', 'b', 'c'] });
	});
});

describe('normalizeDefinitionChoices', () => {
	/** 构造候选 */
	function choice(rel: string, line: number, rootKey = 'main'): DefinitionChoice {
		return { rel, line, rootKey };
	}

	it('按根键 / 路径 / 行号稳定排序', () => {
		const out = normalizeDefinitionChoices([
			choice('b.ts', 8),
			choice('a.ts', 9),
			choice('a.ts', 2),
		]);
		expect(out.map((item) => `${item.rel}:${item.line}`)).toEqual(['a.ts:2', 'a.ts:9', 'b.ts:8']);
	});

	it('重复候选去重后只保留一条', () => {
		const out = normalizeDefinitionChoices([choice('a.ts', 1), choice('a.ts', 1), choice('a.ts', 2)]);
		expect(out).toHaveLength(2);
		expect(out.map((item) => item.line)).toEqual([1, 2]);
	});

	it('不同根的同路径候选分别保留', () => {
		const out = normalizeDefinitionChoices([choice('a.ts', 1, 'ref'), choice('a.ts', 1, 'main')]);
		expect(out.map((item) => item.rootKey)).toEqual(['main', 'ref']);
	});
});
