/**
 * problemsCore 纯核单测：级别归一、问题聚合排序、计数。
 */
import { buildProblemItems, countProblems, normalizeSeverity, type RawProblemMarker } from '../../../../../../agent-chat/src/utils/problemsCore';

/** 构造 marker 样例 */
function marker(overrides: Partial<RawProblemMarker> & { severity: number; message: string }): RawProblemMarker {
	return {
		resource: { toString: () => 'file:///a.ts' },
		startLineNumber: 1,
		startColumn: 1,
		...overrides,
	};
}

describe('normalizeSeverity', () => {
	it('Error→error，Warning→warning，其余→info', () => {
		expect(normalizeSeverity(8)).toBe('error');
		expect(normalizeSeverity(4)).toBe('warning');
		expect(normalizeSeverity(2)).toBe('info');
		expect(normalizeSeverity(1)).toBe('info');
	});
});

describe('buildProblemItems', () => {
	it('过滤空消息并归一坐标（下限 1）', () => {
		const items = buildProblemItems([
			marker({ severity: 8, message: '' }),
			marker({ severity: 8, message: 'boom', startLineNumber: 0, startColumn: 0 }),
		]);
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ message: 'boom', line: 1, column: 1, severity: 'error', resource: 'file:///a.ts' });
	});

	it('错误优先，其次按资源/行/列排序', () => {
		const items = buildProblemItems([
			marker({ severity: 2, message: 'info', resource: { toString: () => 'file:///b.ts' }, startLineNumber: 5 }),
			marker({ severity: 8, message: 'err', resource: { toString: () => 'file:///b.ts' }, startLineNumber: 9 }),
			marker({ severity: 8, message: 'err2', resource: { toString: () => 'file:///a.ts' }, startLineNumber: 2 }),
		]);
		expect(items.map((i) => `${i.severity}:${i.resource}:${i.line}`)).toEqual([
			'error:file:///a.ts:2',
			'error:file:///b.ts:9',
			'info:file:///b.ts:5',
		]);
	});

	it('来源缺省为空串', () => {
		expect(buildProblemItems([marker({ severity: 4, message: 'w' })])[0].source).toBe('');
	});
});

describe('countProblems', () => {
	it('按级别统计并给出总数', () => {
		const items = buildProblemItems([
			marker({ severity: 8, message: 'e1' }),
			marker({ severity: 8, message: 'e2' }),
			marker({ severity: 4, message: 'w1' }),
			marker({ severity: 2, message: 'i1' }),
		]);
		expect(countProblems(items)).toEqual({ error: 2, warning: 1, info: 1, total: 4 });
	});
});
