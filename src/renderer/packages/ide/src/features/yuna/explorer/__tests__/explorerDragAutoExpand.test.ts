/**
 * explorerDragAutoExpand 单测 — 拖拽悬停自动展开的复原集合计算：
 * 仅本次自动展开且当前仍展开的目录需要折叠，投放目标及祖先链保留，用户手动展开的目录不受影响。
 */

import { computeAutoCollapseKeys, type AutoExpandedEntry } from '../../../../../../agent-chat/src/explorer/explorerDragAutoExpand';

/** 构造自动展开条目 */
function entry(rootKey: string, rel: string): AutoExpandedEntry {
	return { rootKey, rel };
}

describe('computeAutoCollapseKeys', () => {
	it('自动展开且当前仍展开的目录返回折叠', () => {
		expect(computeAutoCollapseKeys([entry('rk', 'src')], new Set(['rk:src']))).toEqual([entry('rk', 'src')]);
	});

	it('自动展开后已被用户手动折叠的目录不再处理', () => {
		expect(computeAutoCollapseKeys([entry('rk', 'src')], new Set())).toEqual([]);
	});

	it('用户手动展开的目录（不在自动集合内）不受影响', () => {
		expect(computeAutoCollapseKeys([entry('rk', 'src')], new Set(['rk:src', 'rk:lib']))).toEqual([entry('rk', 'src')]);
	});

	it('多个自动展开目录保持入参顺序', () => {
		const auto = [entry('rk', 'a'), entry('rk', 'b'), entry('rk', 'c')];
		const expanded = new Set(['rk:c', 'rk:a']);
		expect(computeAutoCollapseKeys(auto, expanded)).toEqual([entry('rk', 'a'), entry('rk', 'c')]);
	});

	it('保留集合内的条目不复原（投放目标及祖先链）', () => {
		const auto = [entry('rk', 'src'), entry('rk', 'src/deep')];
		const expanded = new Set(['rk:src', 'rk:src/deep']);
		expect(computeAutoCollapseKeys(auto, expanded, new Set(['rk:src', 'rk:src/deep']))).toEqual([]);
		expect(computeAutoCollapseKeys(auto, expanded, new Set(['rk:src']))).toEqual([entry('rk', 'src/deep')]);
	});

	it('根键含冒号（参考根路径）时按条目根键原样返回，不被截断', () => {
		const auto = [entry('d:/ref', 'lib')];
		expect(computeAutoCollapseKeys(auto, new Set(['d:/ref:lib']))).toEqual([entry('d:/ref', 'lib')]);
	});

	it('空集合返回空数组', () => {
		expect(computeAutoCollapseKeys([], new Set(['rk:src']))).toEqual([]);
	});
});
