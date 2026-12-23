/** 线程列表版本增量：同版本不重建、变化行增量合并、顺序稳定、详情提示按缺口生成 */
import {
	mergeThreadListIncremental,
	mergeThreadVersions,
	planThreadDetailHints,
	replaceThreadVersions,
	versionRecordsEqual,
} from '../../../../../../agent-chat/src/hooks/threadListVersionState';
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';

/** 构造侧栏线程行 */
function row(id: string, updatedAt: number, extra: Partial<ThreadInfo> = {}): ThreadInfo {
	return {
		id,
		title: id.toUpperCase(),
		updatedAt,
		previewCount: 1,
		hasUserMessages: true,
		...extra,
	};
}

describe('mergeThreadListIncremental', () => {
	it('无变化行且顺序一致时复用原数组引用', () => {
		const prev = [row('a', 1), row('b', 2)];
		const next = mergeThreadListIncremental(prev, [], ['a', 'b'], []);
		expect(next).toBe(prev);
	});

	it('只替换变化行，未变化行保留旧引用与详情字段', () => {
		const prev = [
			row('a', 1, { subtitleFallback: '旧摘要', additions: 3 }),
			row('b', 2, { subtitleFallback: 'B 摘要' }),
		];
		const changed = [row('a', 3, { subtitleFallback: undefined, title: '新标题' })];
		const next = mergeThreadListIncremental(prev, changed, ['a', 'b'], []);
		expect(next).not.toBe(prev);
		expect(next[0]?.title).toBe('新标题');
		expect(next[0]?.updatedAt).toBe(3);
		expect(next[1]).toBe(prev[1]);
	});

	it('updatedAt 未变的变化行保留本地详情，仅覆盖轻量字段', () => {
		const prev = [row('a', 1, { subtitleFallback: '旧摘要', additions: 5 })];
		const changed = [row('a', 1, { previewCount: 9 })];
		const next = mergeThreadListIncremental(prev, changed, ['a'], []);
		expect(next[0]?.previewCount).toBe(9);
		expect(next[0]?.subtitleFallback).toBe('旧摘要');
		expect(next[0]?.additions).toBe(5);
	});

	it('按服务端顺序排列并剔除已删除行', () => {
		const prev = [row('a', 1), row('b', 2), row('c', 3)];
		const changed = [row('c', 4)];
		const next = mergeThreadListIncremental(prev, changed, ['c', 'a', 'b'], []);
		expect(next.map((item) => item.id)).toEqual(['c', 'a', 'b']);
		const pruned = mergeThreadListIncremental(next, [], ['c', 'a'], ['b']);
		expect(pruned.map((item) => item.id)).toEqual(['c', 'a']);
	});

	it('order 为完整顺序：不在顺序中的旧行视为已删除', () => {
		const prev = [row('a', 1), row('b', 2)];
		const next = mergeThreadListIncremental(prev, [], ['a'], []);
		expect(next.map((item) => item.id)).toEqual(['a']);
	});
});

describe('版本映射', () => {
	it('空补丁复用原引用，删除与覆盖按补丁生效', () => {
		const prev = { a: 'v1', b: 'v1' };
		expect(mergeThreadVersions(prev, {}, [])).toBe(prev);
		const next = mergeThreadVersions(prev, { b: 'v2', c: 'v1' }, ['a']);
		expect(next).toEqual({ b: 'v2', c: 'v1' });
	});

	it('全量替换与相等判定', () => {
		const next = replaceThreadVersions({ a: 'v2' });
		expect(next).toEqual({ a: 'v2' });
		expect(versionRecordsEqual({ a: 'v1' }, { a: 'v1' })).toBe(true);
		expect(versionRecordsEqual({ a: 'v1' }, { a: 'v2' })).toBe(false);
		expect(versionRecordsEqual({ a: 'v1' }, { a: 'v1', b: 'v1' })).toBe(false);
	});
});

describe('planThreadDetailHints', () => {
	it('所有行详情已对齐时无需拉取，提示回传当前详情版本', () => {
		const plan = planThreadDetailHints(['a'], { a: 'v1' }, { a: 'v1' });
		expect(plan.needsFetch).toBe(false);
		expect(plan.versionsKnown).toBe(true);
		expect(plan.hints).toEqual([{ id: 'a', version: 'v1' }]);
	});

	it('版本滞后或缺详情时要求拉取，并用空串强制重算', () => {
		const plan = planThreadDetailHints(['a', 'b'], { a: 'v2', b: 'v1' }, { a: 'v1' });
		expect(plan.needsFetch).toBe(true);
		expect(plan.hints).toEqual([
			{ id: 'a', version: 'v1' },
			{ id: 'b', version: '' },
		]);
	});

	it('行版本缺失（旧服务端）时回全量提示', () => {
		const plan = planThreadDetailHints(['a'], {}, {});
		expect(plan.needsFetch).toBe(true);
		expect(plan.versionsKnown).toBe(false);
		expect(plan.hints).toEqual([]);
	});

	it('空列表不发起详情拉取', () => {
		const plan = planThreadDetailHints([], {}, {});
		expect(plan.needsFetch).toBe(false);
		expect(plan.hints).toEqual([]);
	});
});
