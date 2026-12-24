/**
 * find 结果解析纯函数测试：字段别名、分数排序、段落折叠与格式化。
 */
import {
	readToolRenderDetails,
	withToolRenderDetails,
} from '../../../../../../agent-chat/src/vendor/shared/ide/toolRenderDetails';
import {
	formatFindCost,
	formatFindElapsed,
	formatFindScore,
	formatFindThreshold,
	isFindResultTool,
	parseFindDetails,
	selectVisibleFindPassages,
	sortFindHits,
	type FindPassageView,
} from '../../../../../../agent-chat/src/utils/findResultDetails';

/** 构造段落样本 */
function passage(start: number): FindPassageView {
	return { start, end: start + 1, score: 0.5, snippet: `line ${start}` };
}

describe('parseFindDetails', () => {
	it('解析真实字段别名并按分数排序', () => {
		const view = parseFindDetails({
			query: 'refresh token',
			tau: 0.25,
			token_count: 900,
			costUsd: 0.5,
			elapsed_ms: 1500,
			hits: [
				{ rel: 'src/low.ts', score: 0.3, ranges: [{ start: 10, end: 12, p: 0.4, text: 'low' }] },
				{ rel: 'src/high.ts', score: 0.8, ranges: [{ start: 1, end: 2, p: 0.9, text: 'high' }] },
			],
		});
		expect(view).not.toBeNull();
		expect(view?.query).toBe('refresh token');
		expect(view?.threshold).toBe(0.25);
		expect(view?.tokens).toBe(900);
		expect(view?.cost).toBe(0.5);
		expect(view?.elapsedMs).toBe(1500);
		expect(view?.hits.map((hit) => hit.path)).toEqual(['src/high.ts', 'src/low.ts']);
		expect(view?.hits[0]?.passages[0]?.snippet).toBe('high');
	});

	it('无 hits 时按路径聚合顶层段落', () => {
		const view = parseFindDetails({
			passages: [
				{ path: 'src/a.ts', start: 1, snippet: 'a1' },
				{ path: 'src/a.ts', start: 5, snippet: 'a5' },
				{ path: 'src/b.ts', start: 3, snippet: 'b3' },
			],
		});
		expect(view?.hits).toHaveLength(2);
		expect(view?.hits[0]?.path).toBe('src/a.ts');
		expect(view?.hits[0]?.passages).toHaveLength(2);
	});

	it('无任何可识别字段返回 null', () => {
		expect(parseFindDetails({ unrelated: 1 })).toBeNull();
		expect(parseFindDetails('not json')).toBeNull();
	});

	it('从真实 details 尾注还原 find 载荷', () => {
		const text = withToolRenderDetails('3 hits', {
			find: { query: 'auth', hits: [{ path: 'src/a.ts', score: 0.9 }] },
		});
		const details = readToolRenderDetails(text);
		const view = parseFindDetails(details?.find);
		expect(view?.query).toBe('auth');
		expect(view?.hits[0]?.path).toBe('src/a.ts');
	});
});

describe('find 结果格式化与折叠', () => {
	it('缺失分数的命中排在末尾', () => {
		const sorted = sortFindHits([
			{ path: 'a', passages: [] },
			{ path: 'b', score: 0.6, passages: [] },
		]);
		expect(sorted.map((hit) => hit.path)).toEqual(['b', 'a']);
	});

	it('段落折叠仅保留前 N 条并给出隐藏数量', () => {
		const passages = [passage(1), passage(2), passage(3), passage(4)];
		const collapsed = selectVisibleFindPassages(passages, false, 3);
		expect(collapsed.visible).toHaveLength(3);
		expect(collapsed.hiddenCount).toBe(1);
		const expanded = selectVisibleFindPassages(passages, true, 3);
		expect(expanded.visible).toHaveLength(4);
		expect(expanded.hiddenCount).toBe(0);
	});

	it('格式化分数、阈值、耗时与费用', () => {
		expect(formatFindScore(0.834)).toBe('0.83');
		expect(formatFindScore(undefined)).toBe('');
		expect(formatFindThreshold(0.2)).toBe('τ 0.20');
		expect(formatFindElapsed(850)).toBe('850ms');
		expect(formatFindElapsed(2500)).toBe('2.5s');
		expect(formatFindCost(0.0123)).toBe('$0.0123');
		expect(formatFindCost(1.5)).toBe('$1.50');
	});

	it('识别 find 与 semantic_search 工具名', () => {
		expect(isFindResultTool('find')).toBe(true);
		expect(isFindResultTool('Semantic_Search')).toBe(true);
		expect(isFindResultTool('read')).toBe(false);
	});
});
