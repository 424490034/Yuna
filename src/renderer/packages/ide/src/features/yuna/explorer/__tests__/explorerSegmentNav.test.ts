/**
 * resolveSegmentNav 单测 — 压缩链分段键盘分派（←/→ 段间移动、Home/End 首末段、边界退化）。
 */

import { resolveSegmentNav } from '../../../../../../agent-chat/src/explorer/behaviorTable';

describe('resolveSegmentNav 压缩链分段导航', () => {
	it('非压缩行（trailLength<=1）恒退化', () => {
		expect(resolveSegmentNav({ action: 'expand-or-descend', trailLength: 1, activeIndex: null })).toEqual({ kind: 'fallback' });
		expect(resolveSegmentNav({ action: 'collapse-or-ascend', trailLength: 1, activeIndex: null })).toEqual({ kind: 'fallback' });
		expect(resolveSegmentNav({ action: 'focus-first', trailLength: 1, activeIndex: null })).toEqual({ kind: 'fallback' });
	});

	it('Home/End 直落首段/末段', () => {
		expect(resolveSegmentNav({ action: 'focus-first', trailLength: 3, activeIndex: 2 })).toEqual({ kind: 'segment', index: 0 });
		expect(resolveSegmentNav({ action: 'focus-last', trailLength: 3, activeIndex: 0 })).toEqual({ kind: 'segment', index: 2 });
	});

	it('未激活时从末段起步：→ 退化，← 回到上一段', () => {
		expect(resolveSegmentNav({ action: 'expand-or-descend', trailLength: 3, activeIndex: null })).toEqual({ kind: 'fallback' });
		expect(resolveSegmentNav({ action: 'collapse-or-ascend', trailLength: 3, activeIndex: null })).toEqual({ kind: 'segment', index: 1 });
	});

	it('中间段：→ 前进，← 后退', () => {
		expect(resolveSegmentNav({ action: 'expand-or-descend', trailLength: 3, activeIndex: 1 })).toEqual({ kind: 'segment', index: 2 });
		expect(resolveSegmentNav({ action: 'collapse-or-ascend', trailLength: 3, activeIndex: 1 })).toEqual({ kind: 'segment', index: 0 });
	});

	it('边界退化为原有树行为（首段 ←、末段 →）', () => {
		expect(resolveSegmentNav({ action: 'collapse-or-ascend', trailLength: 3, activeIndex: 0 })).toEqual({ kind: 'fallback' });
		expect(resolveSegmentNav({ action: 'expand-or-descend', trailLength: 3, activeIndex: 2 })).toEqual({ kind: 'fallback' });
	});

	it('越界索引夹到末段', () => {
		expect(resolveSegmentNav({ action: 'collapse-or-ascend', trailLength: 3, activeIndex: 9 })).toEqual({ kind: 'segment', index: 1 });
	});
});
