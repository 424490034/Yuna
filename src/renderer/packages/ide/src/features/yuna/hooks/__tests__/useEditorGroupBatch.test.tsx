import { act, renderHook } from '@testing-library/react';
import { useGridLayout } from '../../components/editor/grid/useGridLayout';
import { useEditorGroupsCore } from '../useEditorGroups';
import type { EditorTab } from '../../components/editor/EditorTabBar';

/** 构造测试 tab */
const mkTab = (id: string): EditorTab => ({ id, filePath: id.replace('tab:', ''), dirty: false });

/** 组装 grid + groups（result.current 实时读取） */
function setup(initialTabs: EditorTab[] = []) {
	const grid = renderHook(() => useGridLayout('g1'));
	const groups = renderHook(() =>
		useEditorGroupsCore({ openTabs: initialTabs, grid: grid.result.current })
	);
	return { grid, groups };
}

describe('批量关闭（右键菜单服务层）', () => {
	it('closeOtherEditorsInGroup：保留目标 tab，关闭组内其他', () => {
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
			groups.result.current.closeOtherEditorsInGroup('g1', 'tab:b');
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:b']);
		expect(groups.result.current.bridgeActiveTabId).toBe('tab:b');
	});

	it('closeEditorsToTheRightInGroup：关闭目标右侧全部 tab', () => {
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
			groups.result.current.closeEditorsToTheRightInGroup('g1', 'tab:a');
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:a']);
	});

	it('closeAllEditorsInGroup：组内清空（保留组壳）', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		act(() => {
			groups.result.current.closeAllEditorsInGroup('g1');
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual([]);
		expect(groups.result.current.bridgeActiveTabId).toBeNull();
	});
});
