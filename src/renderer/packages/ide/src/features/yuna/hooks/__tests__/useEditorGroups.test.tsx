import { act, renderHook } from '@testing-library/react';
import { useGridLayout } from '../../../../../../agent-chat/src/components/editor/grid/useGridLayout';
import { useEditorGroupsCore } from '../../../../../../agent-chat/src/hooks/useEditorGroups';
import type { EditorTab } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';

/** 构造测试 tab */
const mkTab = (id: string): EditorTab => ({ id, filePath: id.replace('tab:', ''), dirty: false });

/** 组装 grid + groups；G 为最新服务 API 引用 */
function setup(initialTabs: EditorTab[] = [], closeEmptyGroups?: boolean) {
	const grid = renderHook(() => useGridLayout('g1'));
	const groups = renderHook(() =>
		useEditorGroupsCore({ openTabs: initialTabs, grid: grid.result.current, closeEmptyGroups })
	);
	return { grid, groups };
}

describe('useEditorGroupsCore', () => {
	it('初始单组 g1，bridgeActiveTabId 为 null', () => {
		const { groups } = setup();
		expect(groups.result.current.groupCount).toBe(1);
		expect(groups.result.current.activeGroupId).toBe('g1');
		expect(groups.result.current.bridgeActiveTabId).toBeNull();
	});

	it('openEditorInGroup 登记并激活组内编辑器（幂等）', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:a', 'tab:b']);
		expect(groups.result.current.bridgeActiveTabId).toBe('tab:b');
	});

	it('addGroup 在锚点旁按方向插入新组（copy 复制锚点活动 tab）', () => {
		const { groups } = setup([mkTab('tab:a')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		let newId = '';
		act(() => {
			newId = groups.result.current.addGroup('g1', 'right', { copy: true });
		});
		expect(groups.result.current.groupCount).toBe(2);
		const newGroup = groups.result.current.getGroup(newId);
		expect(newGroup?.tabIds).toEqual(['tab:a']);
		expect(newGroup?.activeTabId).toBe('tab:a');
		expect(groups.result.current.activeGroupId).toBe(newId);
	});

	it('addGroup 不 copy 时新组为空', () => {
		const { groups } = setup([mkTab('tab:a')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		let newId = '';
		act(() => {
			newId = groups.result.current.addGroup('g1', 'right', {});
		});
		expect(groups.result.current.getGroup(newId)?.tabIds).toEqual([]);
	});

	it('removeGroup 组数下限 1：最后一组清空保留', () => {
		const { groups } = setup();
		act(() => {
			groups.result.current.removeGroup('g1');
		});
		expect(groups.result.current.groupCount).toBe(1);
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual([]);
	});

	it('removeGroup 删除中间组后活动组回退到余组', () => {
		const { groups } = setup();
		let g2 = '';
		let g3 = '';
		act(() => {
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			g3 = groups.result.current.addGroup(g2, 'right', {});
		});
		act(() => {
			groups.result.current.activateGroup(g2);
		});
		act(() => {
			groups.result.current.removeGroup(g2);
		});
		expect(groups.result.current.groupCount).toBe(2);
		expect(['g1', g3]).toContain(groups.result.current.activeGroupId);
	});

	it('setActiveTabId 写活动组 activeTabId + mru 置顶', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		expect(groups.result.current.bridgeActiveTabId).toBe('tab:b');
		expect(groups.result.current.getGroup('g1')?.mru[0]).toBe('tab:b');
	});

	it('removeEditorFromGroup 组内移除 + activeTabId MRU 回退', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b'), mkTab('tab:c')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:c');
		});
		act(() => {
			groups.result.current.removeEditorFromGroup('g1', 'tab:c');
		});
		expect(groups.result.current.bridgeActiveTabId).toBe('tab:b');
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:a', 'tab:b']);
	});

	it('批量关闭同一组全部编辑器：空组自动回收（VS Code closeEmptyGroups 批量关闭链场景）', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		let g2 = '';
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
			groups.result.current.openEditorInGroup('g1', 'tab:b');
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			groups.result.current.openEditorInGroup(g2, 'tab:a');
			groups.result.current.openEditorInGroup(g2, 'tab:b');
		});
		expect(groups.result.current.getGroup(g2)?.tabIds).toEqual(['tab:a', 'tab:b']);
		// 同一事件批内连续移除（右键「关闭全部」走关闭链的同步循环）
		act(() => {
			groups.result.current.removeEditorFromGroup(g2, 'tab:a');
			groups.result.current.removeEditorFromGroup(g2, 'tab:b');
		});
		expect(groups.result.current.getGroup(g2)).toBeUndefined();
		expect(groups.result.current.groupCount).toBe(1);
	});

	it('批量关闭：空组销毁后焦点回退 MRU 次序组', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		let g2 = '';
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
			groups.result.current.openEditorInGroup('g1', 'tab:b');
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			groups.result.current.openEditorInGroup(g2, 'tab:a');
			groups.result.current.openEditorInGroup(g2, 'tab:b');
		});
		// 焦点在 g2（addGroup 后激活）
		expect(groups.result.current.activeGroupId).toBe(g2);
		act(() => {
			groups.result.current.removeEditorFromGroup(g2, 'tab:a');
			groups.result.current.removeEditorFromGroup(g2, 'tab:b');
		});
		expect(groups.result.current.getGroup(g2)).toBeUndefined();
		expect(groups.result.current.activeGroupId).toBe('g1');
	});

	it('批量关闭最后一组：组数下限 1，保留空壳', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		act(() => {
			groups.result.current.removeEditorFromGroup('g1', 'tab:a');
			groups.result.current.removeEditorFromGroup('g1', 'tab:b');
		});
		expect(groups.result.current.groupCount).toBe(1);
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual([]);
	});

	it('closeEmptyGroups=false：批量关闭后空组保留', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')], false);
		let g2 = '';
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
			groups.result.current.openEditorInGroup('g1', 'tab:b');
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			groups.result.current.openEditorInGroup(g2, 'tab:a');
			groups.result.current.openEditorInGroup(g2, 'tab:b');
		});
		act(() => {
			groups.result.current.removeEditorFromGroup(g2, 'tab:a');
			groups.result.current.removeEditorFromGroup(g2, 'tab:b');
		});
		expect(groups.result.current.getGroup(g2)?.tabIds).toEqual([]);
		expect(groups.result.current.groupCount).toBe(2);
	});

	it('moveEditorToGroup 移动 tab 到指定组，目标组激活该 tab', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		let g2 = '';
		act(() => {
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			groups.result.current.moveEditorToGroup('tab:b', { groupId: g2 });
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:a']);
		expect(groups.result.current.getGroup(g2)?.tabIds).toEqual(['tab:b']);
		expect(groups.result.current.getGroup(g2)?.activeTabId).toBe('tab:b');
	});

	it('moveEditorToGroup 按 direction 新建组并移动', () => {
		const { groups } = setup([mkTab('tab:a')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.moveEditorToGroup('tab:a', { direction: 'down' });
		});
		// info VS Code 语义：源组移空自动回收（closeEmptyGroups 默认 true），仅剩目标新组
		expect(groups.result.current.groupCount).toBe(1);
		expect(groups.result.current.activeGroupId).not.toBe('g1');
	});

	it('moveEditorToGroup 焦点跟随目标组（VS Code moveEditor 语义）', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		let g2 = '';
		act(() => {
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		// 激活回 g1 再移动：焦点应随移动切到 g2
		act(() => {
			groups.result.current.activateGroup('g1');
		});
		act(() => {
			groups.result.current.moveEditorToGroup('tab:b', { groupId: g2 });
		});
		expect(groups.result.current.activeGroupId).toBe(g2);
	});

	it('removeGroup 非空组成员并入接管组（VS Code mergeGroup 语义，编辑器不丢）', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		let g2 = '';
		act(() => {
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			groups.result.current.openEditorInGroup(g2, 'tab:b');
		});
		// 激活 g1 → 关闭 g1 → tab:a 应并入 g2 而非丢弃
		act(() => {
			groups.result.current.activateGroup('g1');
		});
		act(() => {
			groups.result.current.removeGroup('g1');
		});
		expect(groups.result.current.groupCount).toBe(1);
		expect(groups.result.current.getGroup(g2)?.tabIds).toEqual(['tab:b', 'tab:a']);
	});

	it('removeGroup 活动组删除后焦点回退 MRU 次序组（非创建序）', () => {
		const { groups } = setup();
		let g2 = '';
		let g3 = '';
		act(() => {
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			g3 = groups.result.current.addGroup(g2, 'right', {});
		});
		// 激活序：g1(初始) → g2 → g3 → g2；此时 MRU = [g2, g3, g1]
		act(() => {
			groups.result.current.activateGroup(g2);
		});
		// 关闭 g2（活动组）→ 接管组应为 MRU 次序的 g3（而非创建序 g1）
		act(() => {
			groups.result.current.removeGroup(g2);
		});
		expect(groups.result.current.activeGroupId).toBe(g3);
	});

	it('copyEditorToGroup 复制 tab 到目标组（源组保留）', () => {
		const { groups } = setup([mkTab('tab:a')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		let g2 = '';
		act(() => {
			g2 = groups.result.current.addGroup('g1', 'right', {});
		});
		act(() => {
			groups.result.current.copyEditorToGroup('tab:a', g2);
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:a']);
		expect(groups.result.current.getGroup(g2)?.tabIds).toEqual(['tab:a']);
	});

	it('reorderTabInGroup 组内重排（活动标签不变）', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b'), mkTab('tab:c')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:c');
		});
		act(() => {
			groups.result.current.reorderTabInGroup('g1', 'tab:b', 0);
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:b', 'tab:a', 'tab:c']);
		expect(groups.result.current.bridgeActiveTabId).toBe('tab:c');
	});

	it('setActiveEditor 激活组内编辑器（含组焦点切换）', () => {
		const { groups } = setup([mkTab('tab:a')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		let g2 = '';
		act(() => {
			g2 = groups.result.current.addGroup('g1', 'right', { copy: true });
		});
		act(() => {
			groups.result.current.activateGroup('g1');
		});
		act(() => {
			groups.result.current.setActiveEditor(g2, 'tab:a');
		});
		expect(groups.result.current.activeGroupId).toBe(g2);
		expect(groups.result.current.getGroup(g2)?.activeTabId).toBe('tab:a');
		expect(groups.result.current.bridgeActiveTabId).toBe('tab:a');
	});
});
