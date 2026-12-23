import { act, renderHook } from '@testing-library/react';
import { useGridLayout } from '../../../../../../agent-chat/src/components/editor/grid/useGridLayout';
import {
	computeStickyMoveAdjust,
	computeToggleSelection,
	computeRangeSelection,
	computeUnselectEditor,
	shouldClearSelectionOnMouseUp,
	normalizeStickyTabIds,
	computeStickyCloseCleanup,
	useEditorGroupsCore,
} from '../../../../../../agent-chat/src/hooks/useEditorGroups';

/** 组装 grid + groups */
function setup() {
	const grid = renderHook(() => useGridLayout('g1'));
	const groups = renderHook(() => useEditorGroupsCore({ openTabs: [], grid: grid.result.current }));
	return { grid, groups };
}

/** 向组内灌入 n 个 tab */
function fillTabs(groups: ReturnType<typeof setup>['groups'], groupId: string, ids: string[]): void {
	for (const id of ids) {
		act(() => {
			groups.result.current.openEditorInGroup(groupId, id);
		});
	}
}

describe('sticky 模型（stickTab/unstickTab）', () => {
	it('stickTab：pin + 移入钉住区（tab 栏最左）', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b', 'tab:c']);
		act(() => {
			groups.result.current.stickTab('g1', 'tab:c');
		});
		const g = groups.result.current.getGroup('g1');
		// c 移到最左（sticky 区按插入顺序排列在 tab 栏最左）
		expect(g?.tabIds).toEqual(['tab:c', 'tab:a', 'tab:b']);
		expect(g?.stickyTabIds).toEqual(['tab:c']);
		// stick 语义 = pin + 入钉住区
		expect(g?.pinnedTabIds).toContain('tab:c');
	});

	it('连续 stick 按插入顺序排列在钉住区', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b', 'tab:c', 'tab:d']);
		act(() => {
			groups.result.current.stickTab('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.stickTab('g1', 'tab:d');
		});
		const g = groups.result.current.getGroup('g1');
		expect(g?.tabIds).toEqual(['tab:a', 'tab:d', 'tab:b', 'tab:c']);
		expect(g?.stickyTabIds).toEqual(['tab:a', 'tab:d']);
	});

	it('unstickTab：回普通区首（sticky 之后第一位）', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b', 'tab:c']);
		act(() => {
			groups.result.current.stickTab('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.stickTab('g1', 'tab:b');
		});
		act(() => {
			groups.result.current.unstickTab('g1', 'tab:a');
		});
		const g = groups.result.current.getGroup('g1');
		// sticky 区剩 b；a 回普通区首（sticky 计数 1 → index 1）
		expect(g?.tabIds).toEqual(['tab:b', 'tab:a', 'tab:c']);
		expect(g?.stickyTabIds).toEqual(['tab:b']);
		// unstick 不解除 pin（pin/sticky 独立）
		expect(g?.pinnedTabIds).toContain('tab:a');
	});

	it('重复 stick 幂等（no-op）', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b']);
		act(() => {
			groups.result.current.stickTab('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.stickTab('g1', 'tab:a');
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:a', 'tab:b']);
		expect(groups.result.current.getGroup('g1')?.stickyTabIds).toEqual(['tab:a']);
	});

	it('关闭 sticky tab：sticky 集合同步回收', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b']);
		act(() => {
			groups.result.current.stickTab('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.removeEditorFromGroup('g1', 'tab:a');
		});
		const g = groups.result.current.getGroup('g1');
		expect(g?.stickyTabIds).toEqual([]);
		expect(g?.tabIds).toEqual(['tab:b']);
	});

	it('组外成员 stick no-op（sticky 字段维持缺省）', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a']);
		act(() => {
			groups.result.current.stickTab('g1', 'tab:ghost');
		});
		// no-op：组模型不落地 sticky 字段（undefined 缺省语义）
		expect(groups.result.current.getGroup('g1')?.stickyTabIds).toBeUndefined();
	});
});

describe('computeStickyMoveAdjust（边界拖拽自动增减索引）', () => {
	it('sticky tab 拖出钉住区（toIndex > 边界）：计数减一', () => {
		// 边界=1（一个 sticky），sticky 位 0 拖到 index 2（普通区）
		expect(computeStickyMoveAdjust(0, 2, 1)).toBe(0);
	});

	it('普通 tab 拖入钉住区（toIndex <= 边界）：计数加一', () => {
		// 边界=1（index 0 是 sticky），普通位 2 拖到 index 1（钉住区尾）
		expect(computeStickyMoveAdjust(2, 1, 1)).toBe(2);
	});

	it('sticky 区内移动不动计数', () => {
		expect(computeStickyMoveAdjust(0, 1, 2)).toBe(2);
	});

	it('普通区内移动不动计数', () => {
		expect(computeStickyMoveAdjust(2, 3, 1)).toBe(1);
	});
});

describe('normalizeStickyTabIds / computeStickyCloseCleanup', () => {
	it('normalize：去重 + 过滤非成员 + 按 tabIds 序排列', () => {
		// tabIds 序 = [a, b]：输出按成员在 tabIds 中的位置排序（钉住区有序不变量）
		expect(normalizeStickyTabIds(['tab:b', 'tab:a', 'tab:ghost', 'tab:b'], ['tab:a', 'tab:b'])).toEqual([
			'tab:a',
			'tab:b',
		]);
	});

	it('closeCleanup：从 sticky 集合移除被关闭 tab', () => {
		expect(computeStickyCloseCleanup(['tab:a', 'tab:b'], 'tab:a')).toEqual(['tab:b']);
	});
});

describe('多选模型（toggleSelection/rangeSelection/clearSelection）', () => {
	it('toggleSelection：Ctrl 语义——切换选中态，首位=活动编辑器', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b', 'tab:c']);
		// a 为活动
		expect(groups.result.current.getGroup('g1')?.activeTabId).toBe('tab:c');
		// Ctrl 点 b：selection = [active(c), b]
		act(() => {
			groups.result.current.toggleSelection('g1', 'tab:b');
		});
		expect(groups.result.current.getSelection('g1')).toEqual(['tab:c', 'tab:b']);
		// 再点 b：取消选中
		act(() => {
			groups.result.current.toggleSelection('g1', 'tab:b');
		});
		expect(groups.result.current.getSelection('g1')).toEqual(['tab:c']);
	});

	it('rangeSelection：Shift 语义——anchor 到目标连续区间，目标为活动', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b', 'tab:c', 'tab:d']);
		act(() => {
			groups.result.current.rangeSelection('g1', 'tab:d', 'tab:a');
		});
		expect(groups.result.current.getSelection('g1')).toEqual(['tab:d', 'tab:a', 'tab:b', 'tab:c']);
	});

	it('rangeSelection：anchor 缺省回落活动编辑器', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b', 'tab:c']);
		act(() => {
			groups.result.current.rangeSelection('g1', 'tab:a');
		});
		// anchor=active(c) → 区间 [a..c]，目标 a 为活动首位
		expect(groups.result.current.getSelection('g1')).toEqual(['tab:a', 'tab:b', 'tab:c']);
	});

	it('clearSelection：仅清除多选保留活动', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b']);
		act(() => {
			groups.result.current.toggleSelection('g1', 'tab:b');
		});
		act(() => {
			groups.result.current.clearSelection('g1');
		});
		// 活动为最后灌入的 tab:c… 实际最后 open 的 id 序列为 a、b → 活动=b
		expect(groups.result.current.getSelection('g1')).toEqual(['tab:b']);
	});

	it('setActiveEditor 落在组内时多选收敛为单选（激活语义）', () => {
		const { groups } = setup();
		fillTabs(groups, 'g1', ['tab:a', 'tab:b', 'tab:c']);
		act(() => {
			groups.result.current.toggleSelection('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.setActiveEditor('g1', 'tab:b');
		});
		expect(groups.result.current.getSelection('g1')).toEqual(['tab:b']);
	});
});

describe('多选纯函数', () => {
	it('computeToggleSelection：已选中则移除；未选中追加（active 始终占首位）', () => {
		expect(computeToggleSelection(['tab:a', 'tab:b'], 'tab:b', 'tab:a')).toEqual(['tab:a']);
		expect(computeToggleSelection(['tab:a'], 'tab:c', 'tab:a')).toEqual(['tab:a', 'tab:c']);
		// 切换 active 自身：活动位回落选中集次位（官方 MRU 次选语义），不取消到空
		expect(computeToggleSelection(['tab:a', 'tab:b'], 'tab:a', 'tab:a')).toEqual(['tab:b']);
	});

	it('computeRangeSelection：闭区间展开，目标在首位', () => {
		expect(computeRangeSelection(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['d', 'b', 'c']);
		// 反向区间（target < anchor）同样闭区间展开
		expect(computeRangeSelection(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['a', 'b', 'c']);
	});

	it('computeUnselectEditor：取消选中时活动位回落 MRU 次选', () => {
		// 取消 b（非活动）
		expect(computeUnselectEditor(['tab:a', 'tab:b'], 'tab:b')).toEqual({ activeTabId: 'tab:a', selection: ['tab:a'] });
		// 取消活动 a：活动回落选中集 MRU 次选 b
		expect(computeUnselectEditor(['tab:a', 'tab:b'], 'tab:a')).toEqual({ activeTabId: 'tab:b', selection: ['tab:b'] });
	});

	it('shouldClearSelectionOnMouseUp：无修饰键且多选时清除', () => {
		expect(shouldClearSelectionOnMouseUp(false, false, 2)).toBe(true);
		expect(shouldClearSelectionOnMouseUp(true, false, 2)).toBe(false);
		expect(shouldClearSelectionOnMouseUp(false, true, 2)).toBe(false);
		expect(shouldClearSelectionOnMouseUp(false, false, 1)).toBe(false);
	});
});
