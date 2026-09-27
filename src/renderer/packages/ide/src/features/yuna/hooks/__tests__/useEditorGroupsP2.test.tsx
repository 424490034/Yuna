import { act, renderHook } from '@testing-library/react';
import { useGridLayout } from '../../components/editor/grid/useGridLayout';
import { useEditorGroupsCore } from '../useEditorGroups';
import type { EditorTab } from '../../components/editor/EditorTabBar';

/** 构造测试 tab（preview/pinned 按 id 后缀推断） */
const mkTab = (id: string, extra?: Partial<EditorTab>): EditorTab => ({
	id,
	filePath: id.replace('tab:', ''),
	dirty: false,
	...extra,
});

/** 组装 grid + groups */
function setup(initialTabs: EditorTab[] = []) {
	const grid = renderHook(() => useGridLayout('g1'));
	const groups = renderHook(() =>
		useEditorGroupsCore({ openTabs: initialTabs, grid: grid.result.current })
	);
	return { grid, groups };
}

describe('P2：pin / 预览态（组服务层）', () => {
	it('openEditorPreview 替换目标组预览态 tab（池清理由 glue 执行）', () => {
		const { groups } = setup([mkTab('tab:a', { markdownView: undefined })]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a', { preview: true });
		});
		// a 成为预览态活动 tab
		expect(groups.result.current.getGroup('g1')?.previewTabId).toBe('tab:a');
		// 再次以预览态打开 b：a 被替换出组
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b', { preview: true });
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:b']);
		expect(groups.result.current.getGroup('g1')?.previewTabId).toBe('tab:b');
	});

	it('预览替换同步清 mru：被替换 tab 不得残留在 mru（幽灵编辑器根因）', () => {
		const { groups } = setup([mkTab('tab:a')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a', { preview: true });
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b', { preview: true });
		});
		// a 被替换出组后 mru 只剩 b
		expect(groups.result.current.getGroup('g1')?.mru).toEqual(['tab:b']);
		// 关闭 b（组内最后 tab）：activeTabId 回退不得命中悬空的 a
		act(() => {
			groups.result.current.removeEditorFromGroup('g1', 'tab:b');
		});
		expect(groups.result.current.getGroup('g1')?.activeTabId).toBeNull();
		expect(groups.result.current.getGroup('g1')?.mru).toEqual([]);
	});

	it('removeEditorFromGroup 活动回退限定 tabIds 成员（mru 悬空防御）', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		// 关闭 b：a 仍在组内，回退命中 a
		act(() => {
			groups.result.current.removeEditorFromGroup('g1', 'tab:b');
		});
		expect(groups.result.current.getGroup('g1')?.activeTabId).toBe('tab:a');
		expect(groups.result.current.getGroup('g1')?.mru).toEqual(['tab:a']);
	});

	it('pinned tab 不被预览替换', () => {
		const { groups } = setup([mkTab('tab:a')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.pinTab('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b', { preview: true });
		});
		// a 为 pinned 非 preview：b 正常追加，a 不被替换
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:a', 'tab:b']);
		expect(groups.result.current.getGroup('g1')?.previewTabId).toBe('tab:b');
	});

	it('pinTab 置顶并转正预览态；unpinTab 还原排序参与', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a', { preview: true });
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		// keepEditor：预览转正
		act(() => {
			groups.result.current.keepEditor('g1', 'tab:a');
		});
		expect(groups.result.current.getGroup('g1')?.previewTabId).toBeNull();
		// pin b：b 排到队首
		act(() => {
			groups.result.current.pinTab('g1', 'tab:b');
		});
		expect(groups.result.current.getGroup('g1')?.tabIds[0]).toBe('tab:b');
		// unpin 还原
		act(() => {
			groups.result.current.unpinTab('g1', 'tab:b');
		});
		expect(groups.result.current.getGroup('g1')?.tabIds.includes('tab:b')).toBe(true);
	});

	it('批量关闭跳过 pinned tab', () => {
		const { groups } = setup([mkTab('tab:a'), mkTab('tab:b')]);
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.openEditorInGroup('g1', 'tab:b');
		});
		// 登记 pinned（服务判定以组内 pinnedTabIds 为准）
		act(() => {
			groups.result.current.pinTab('g1', 'tab:a');
		});
		act(() => {
			groups.result.current.closeAllEditorsInGroup('g1');
		});
		// pinned 保留
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:a']);
	});

	it('closeSavedEditorsInGroup：关闭干净 tab，脏/pinned 保留', () => {
		const initialTabs = [mkTab('tab:a'), mkTab('tab:b', { dirty: true }), mkTab('tab:c')];
		const { groups } = setup(initialTabs);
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
			groups.result.current.pinTab('g1', 'tab:c');
		});
		act(() => {
			groups.result.current.closeSavedEditorsInGroup('g1', (tabId) =>
				initialTabs.find((t2) => t2.id === tabId)?.dirty === true
			);
		});
		expect(groups.result.current.getGroup('g1')?.tabIds).toEqual(['tab:c', 'tab:b']);
	});
});
