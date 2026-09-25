import { act, renderHook } from '@testing-library/react';
import { useGridLayout } from '../../components/editor/grid/useGridLayout';
import { useEditorGroupsCore } from '../useEditorGroups';
import type { EditorTab } from '../../components/editor/EditorTabBar';

/** 构造测试 tab */
const mkTab = (id: string): EditorTab => ({ id, filePath: id.replace('tab:', ''), dirty: false });

/** 组合装配（grid+groups 同容器：grid 更新会触发 groups 重渲染，gridRef 同步最新 API） */
function setup(initialTabs: EditorTab[] = []) {
	const combined = renderHook(() => {
		const grid = useGridLayout('g1');
		const groups = useEditorGroupsCore({ openTabs: initialTabs, grid });
		return { grid, groups };
	});
	return combined;
}

describe('P2：组移动/复制/合并（组服务层）', () => {
	it('moveGroup：grid 与组数组同步换位', () => {
		const r = setup();
		let g2 = '';
		act(() => {
			g2 = r.result.current.groups.addGroup('g1', 'right', {});
		});
		act(() => {
			r.result.current.groups.moveGroup(g2, 'left');
		});
		expect(r.result.current.groups.groups[0].id).toBe(g2);
		expect(r.result.current.groups.groups[1].id).toBe('g1');
	});

	it('copyGroup：深拷贝 tabIds/activeTabId 到新组', () => {
		const r = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			r.result.current.groups.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			r.result.current.groups.openEditorInGroup('g1', 'tab:b');
		});
		let newId = '';
		act(() => {
			newId = r.result.current.groups.copyGroup('g1', 'down');
		});
		const src = r.result.current.groups.getGroup('g1');
		const dst = r.result.current.groups.getGroup(newId);
		expect(dst?.tabIds).toEqual(src?.tabIds);
		expect(dst?.activeTabId).toBe(src?.activeTabId);
		expect(dst?.tabIds).not.toBe(src?.tabIds);
	});

	it('mergeGroup：源组成员并入目标组并移除源组（幂等去重）', () => {
		const r = setup([mkTab('tab:a')]);
		act(() => {
			r.result.current.groups.openEditorInGroup('g1', 'tab:a');
		});
		let g2 = '';
		act(() => {
			g2 = r.result.current.groups.addGroup('g1', 'right', { copy: true });
		});
		act(() => {
			r.result.current.groups.mergeGroup(g2, 'g1');
		});
		expect(r.result.current.groups.groupCount).toBe(1);
		expect(r.result.current.groups.getGroup('g1')?.tabIds).toEqual(['tab:a']);
	});

	it('joinAllGroups：全部并入活动组，其余组移除', () => {
		const r = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			r.result.current.groups.openEditorInGroup('g1', 'tab:a');
		});
		let g2 = '';
		act(() => {
			g2 = r.result.current.groups.addGroup('g1', 'right', {});
		});
		act(() => {
			r.result.current.groups.openEditorInGroup(g2, 'tab:b');
		});
		// 语义：并入「活动组」——把焦点切回 g1 再合并
		act(() => {
			r.result.current.groups.activateGroup('g1');
		});
		act(() => {
			r.result.current.groups.joinAllGroups();
		});
		expect(r.result.current.groups.groupCount).toBe(1);
		expect(r.result.current.groups.groups[0].tabIds).toEqual(['tab:a', 'tab:b']);
	});
});

describe('P2：closeEmptyGroups 自动移除空组', () => {
	it('默认开启：组内最后一个编辑器移除后组自动消失（grid 叶同步删）', () => {
		const r = setup([mkTab('tab:a')]);
		let g2 = '';
		act(() => {
			g2 = r.result.current.groups.addGroup('g1', 'right', {});
		});
		act(() => {
			r.result.current.groups.openEditorInGroup(g2, 'tab:a');
		});
		act(() => {
			r.result.current.groups.removeEditorFromGroup(g2, 'tab:a');
		});
		expect(r.result.current.groups.groupCount).toBe(1);
		expect(r.result.current.grid.getAllLeafIds()).toEqual(['g1']);
	});

	it('关闭：空组保留（水印态）', () => {
		const combined = renderHook(() => {
			const grid = useGridLayout('g1');
			const groups = useEditorGroupsCore({ openTabs: [mkTab('tab:a')], grid, closeEmptyGroups: false });
			return { grid, groups };
		});
		let g2 = '';
		act(() => {
			g2 = combined.result.current.groups.addGroup('g1', 'right', {});
		});
		act(() => {
			combined.result.current.groups.openEditorInGroup(g2, 'tab:a');
		});
		act(() => {
			combined.result.current.groups.removeEditorFromGroup(g2, 'tab:a');
		});
		expect(combined.result.current.groups.groupCount).toBe(2);
	});

	it('最后一组不清除：关闭最后一个编辑器仅清空成员（组数下限 1）', () => {
		const r = setup([mkTab('tab:a')]);
		act(() => {
			r.result.current.groups.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			r.result.current.groups.removeEditorFromGroup('g1', 'tab:a');
		});
		expect(r.result.current.groups.groupCount).toBe(1);
		expect(r.result.current.groups.groups[0].tabIds).toEqual([]);
	});
});
