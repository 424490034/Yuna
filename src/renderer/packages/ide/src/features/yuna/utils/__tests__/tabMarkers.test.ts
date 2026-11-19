import { aggregateTabMarkers, type TabMarkerCounts } from '../tabMarkers';

/** 构造 marker（severity 按 Monaco 数值：Error=8 / Warning=4 / Info=2 / Hint=1） */
const marker = (severity: number, resource = 'file:///d/app/a.ts') => ({
	resource: { toString: () => resource },
	severity,
	message: 'm',
	startLineNumber: 1,
	startColumn: 1,
});

describe('aggregateTabMarkers', () => {
	it('按 path 精确聚合 error/warning 计数', () => {
		const markers = [
			marker(8, 'file:///d/app/a.ts'),
			marker(8, 'file:///d/app/a.ts'),
			marker(4, 'file:///d/app/a.ts'),
			marker(8, 'file:///d/app/b.ts'),
		];
		const counts: TabMarkerCounts = aggregateTabMarkers(markers, 'file:///d/app/a.ts');
		expect(counts).toEqual({ error: 2, warning: 1 });
	});

	it('error 优先：有 error 时 badge 只显示 error 计数（官方 tab badge 语义）', () => {
		const markers = [marker(8, 'file:///d/app/a.ts'), marker(4, 'file:///d/app/a.ts'), marker(4, 'file:///d/app/a.ts')];
		expect(aggregateTabMarkers(markers, 'file:///d/app/a.ts')).toEqual<TabMarkerCounts>({ error: 1, warning: 2 });
	});

	it('path 不匹配 → 双零计数（无 marker 不占位）', () => {
		const markers = [marker(8, 'file:///d/app/b.ts')];
		expect(aggregateTabMarkers(markers, 'file:///d/app/a.ts')).toEqual<TabMarkerCounts>({ error: 0, warning: 0 });
	});

	it('info/hint 不计入（badge 仅 error/warning）', () => {
		const markers = [marker(2, 'file:///d/app/a.ts'), marker(1, 'file:///d/app/a.ts')];
		expect(aggregateTabMarkers(markers, 'file:///d/app/a.ts')).toEqual<TabMarkerCounts>({ error: 0, warning: 0 });
	});

	it('空 marker 列表 → 双零计数', () => {
		expect(aggregateTabMarkers([], 'file:///d/app/a.ts')).toEqual<TabMarkerCounts>({ error: 0, warning: 0 });
	});

	it('未知严重级别（0/16 等）不计入', () => {
		const markers = [marker(0, 'file:///d/app/a.ts'), marker(16, 'file:///d/app/a.ts')];
		expect(aggregateTabMarkers(markers, 'file:///d/app/a.ts')).toEqual<TabMarkerCounts>({ error: 0, warning: 0 });
	});
});
