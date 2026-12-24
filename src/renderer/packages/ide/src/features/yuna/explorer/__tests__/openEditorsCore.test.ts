/**
 * openEditorsCore 测试 — 待保存筛选（保存全部数据源）、拖拽落点判定与组内重排下标计算。
 */

import {
	pickSavableTabs,
	isTabSavable,
	isTabWritable,
	dropPositionFromClientY,
	reorderIndexForDrop,
	countDirtyTabs,
	firstDirtyTabId,
	sortTabsForOpenEditors,
	openEditorsTabName,
	openEditorsDirName,
	buildOpenEditorsRows,
	isOpenEditorsGroupedView,
	isOpenEditorsReorderEnabled,
} from '../../../../../../agent-chat/src/explorer/openEditorsCore';
import type { EditorTab } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';

/** 构造基础 tab（可覆写字段） */
function makeTab(overrides: Partial<EditorTab> = {}): EditorTab {
	return {
		id: 'tab:1',
		filePath: 'src/a.ts',
		dirty: false,
		...overrides,
	};
}

describe('isTabSavable / isTabWritable / pickSavableTabs', () => {
	it('干净且无草稿的 tab 不进入待保存集合', () => {
		expect(isTabSavable(makeTab())).toBe(false);
	});

	it('脏标记或存在草稿缓冲的 tab 待保存', () => {
		expect(isTabSavable(makeTab({ dirty: true }))).toBe(true);
		expect(isTabSavable(makeTab({ draft: 'abc' }))).toBe(true);
	});

	it('只读 / 加载失败 / 媒体预览 tab 不可落盘', () => {
		expect(isTabWritable(makeTab({ readonly: true }))).toBe(false);
		expect(isTabWritable(makeTab({ loadError: true }))).toBe(false);
		// 图片路径（非 SVG 文本模式）为媒体预览，无文本缓冲
		expect(isTabWritable(makeTab({ filePath: 'img.png' }))).toBe(false);
		// SVG 以文本打开时可落盘
		expect(isTabWritable(makeTab({ filePath: 'icon.svg', mediaAsText: true }))).toBe(true);
	});

	it('pickSavableTabs 过滤出脏且可落盘的 tab，跳过只读脏 tab', () => {
		const tabs = [
			makeTab({ id: 't1', dirty: true }),
			makeTab({ id: 't2', dirty: true, readonly: true }),
			makeTab({ id: 't3', draft: 'd' }),
			makeTab({ id: 't4' }),
			makeTab({ id: 't5', dirty: true, loadError: true }),
		];
		const picked = pickSavableTabs(tabs);
		expect(picked.map((t) => t.id)).toEqual(['t1', 't3']);
	});
});

describe('dropPositionFromClientY', () => {
	it('光标在行上半区返回 before', () => {
		expect(dropPositionFromClientY(10, 0, 22)).toBe('before');
	});

	it('光标在行下半区返回 after', () => {
		expect(dropPositionFromClientY(20, 0, 22)).toBe('after');
	});
});

describe('reorderIndexForDrop', () => {
	it('向下拖动：before 落点为目标下标', () => {
		expect(reorderIndexForDrop(['a', 'b', 'c'], 'a', 'c', 'before')).toBe(1);
	});

	it('向下拖动：after 落点为目标下标 + 1', () => {
		expect(reorderIndexForDrop(['a', 'b', 'c'], 'a', 'b', 'after')).toBe(1);
	});

	it('向上拖动：before 落点为目标下标', () => {
		expect(reorderIndexForDrop(['a', 'b', 'c'], 'c', 'a', 'before')).toBe(0);
	});

	it('向上拖动：after 落点为目标下标 + 1', () => {
		expect(reorderIndexForDrop(['a', 'b', 'c'], 'c', 'a', 'after')).toBe(1);
	});

	it('来源与目标相同不重排', () => {
		expect(reorderIndexForDrop(['a', 'b'], 'a', 'a', 'before')).toBeNull();
	});

	it('来源或目标不在序列内不重排', () => {
		expect(reorderIndexForDrop(['a', 'b'], 'x', 'b', 'before')).toBeNull();
		expect(reorderIndexForDrop(['a', 'b'], 'a', 'x', 'before')).toBeNull();
	});
});

describe('countDirtyTabs / firstDirtyTabId', () => {
	it('仅统计脏标签数量', () => {
		const tabs = [makeTab({ id: 't1', dirty: true }), makeTab({ id: 't2' }), makeTab({ id: 't3', dirty: true })];
		expect(countDirtyTabs(tabs)).toBe(2);
		expect(countDirtyTabs([])).toBe(0);
	});

	it('首个脏标签取渲染顺序第一项，无脏标签返回 null', () => {
		const tabs = [makeTab({ id: 't1' }), makeTab({ id: 't2', dirty: true }), makeTab({ id: 't3', dirty: true })];
		expect(firstDirtyTabId(tabs)).toBe('t2');
		expect(firstDirtyTabId([makeTab({ id: 't1' })])).toBeNull();
	});
});

describe('sortTabsForOpenEditors', () => {
	it('editorOrder 保持原序且不修改入参', () => {
		const tabs = [makeTab({ id: 't1' }), makeTab({ id: 't2' }), makeTab({ id: 't3' })];
		const sorted = sortTabsForOpenEditors(tabs, 'editorOrder');
		expect(sorted.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
		expect(sorted).not.toBe(tabs);
	});

	it('alphabetical 按展示名（消歧名优先，否则路径末段）', () => {
		const tabs = [
			makeTab({ id: 't1', filePath: 'src/zeta/b.ts' }),
			makeTab({ id: 't2', filePath: 'src/alpha.ts' }),
			makeTab({ id: 't3', filePath: 'x/a.ts', displayName: 'a.ts' }),
		];
		expect(openEditorsTabName(tabs[0])).toBe('b.ts');
		expect(openEditorsTabName(tabs[2])).toBe('a.ts');
		expect(sortTabsForOpenEditors(tabs, 'alphabetical').map((t) => t.id)).toEqual(['t3', 't2', 't1']);
	});

	it('fullPath 按完整相对路径排序', () => {
		const tabs = [
			makeTab({ id: 't1', filePath: 'b/a.ts' }),
			makeTab({ id: 't2', filePath: 'a/z.ts' }),
			makeTab({ id: 't3', filePath: 'a/b.ts' }),
		];
		expect(sortTabsForOpenEditors(tabs, 'fullPath').map((t) => t.id)).toEqual(['t3', 't2', 't1']);
	});

	it('fullPath 排序带根键前缀（多根不交叉）', () => {
		const tabs = [
			makeTab({ id: 't1', rootKey: 'ref', filePath: 'a.ts' }),
			makeTab({ id: 't2', rootKey: 'main', filePath: 'z.ts' }),
		];
		expect(sortTabsForOpenEditors(tabs, 'fullPath').map((t) => t.id)).toEqual(['t2', 't1']);
	});
});

describe('openEditorsDirName', () => {
	it('取路径所在目录并归一反斜杠', () => {
		expect(openEditorsDirName('src/a.ts')).toBe('src');
		expect(openEditorsDirName('a\\b\\c.ts')).toBe('a/b');
		expect(openEditorsDirName('c.ts')).toBe('');
	});
});

describe('buildOpenEditorsRows', () => {
	/** 分组视图测试用标签集 */
	const tabs = [
		makeTab({ id: 't1', filePath: 'a/b.ts' }),
		makeTab({ id: 't2', filePath: 'a/a.ts' }),
		makeTab({ id: 't3', filePath: 'c/d.ts' }),
	];

	it('无分组时按排序模式平铺且不含组头', () => {
		const rows = buildOpenEditorsRows({ tabs, sortOrder: 'alphabetical' });
		expect(rows.every((row) => row.kind === 'tab')).toBe(true);
		expect(rows.map((row) => (row.kind === 'tab' ? row.tab.id : ''))).toEqual(['t2', 't1', 't3']);
	});

	it('仅一个分组时保持平铺', () => {
		const rows = buildOpenEditorsRows({
			tabs,
			groups: [{ groupId: 'g1', label: 'G1', tabIds: ['t3', 't2', 't1'] }],
			sortOrder: 'editorOrder',
		});
		expect(rows.map((row) => row.kind)).toEqual(['tab', 'tab', 'tab']);
	});

	it('多分组时按组顺序输出组头与组内标签（组内按排序模式）', () => {
		const rows = buildOpenEditorsRows({
			tabs,
			groups: [
				{ groupId: 'g2', label: 'G2', tabIds: ['t3'] },
				{ groupId: 'g1', label: 'G1', tabIds: ['t1', 't2'] },
			],
			sortOrder: 'alphabetical',
		});
		expect(rows.map((row) => row.kind)).toEqual(['group', 'tab', 'group', 'tab', 'tab']);
		expect(rows[0]).toMatchObject({ kind: 'group', groupId: 'g2', label: 'G2' });
		expect(rows[1]).toMatchObject({ kind: 'tab', groupId: 'g2', tab: { id: 't3' } });
		expect(rows[2]).toMatchObject({ kind: 'group', groupId: 'g1' });
		// 组内 alphabetical：a.ts 在 b.ts 前
		expect(rows.slice(3).map((row) => (row.kind === 'tab' ? row.tab.id : ''))).toEqual(['t2', 't1']);
	});

	it('同一标签只渲染一次，未归组标签追加在末尾', () => {
		const rows = buildOpenEditorsRows({
			tabs,
			groups: [
				{ groupId: 'g1', label: 'G1', tabIds: ['t1', 't2'] },
				{ groupId: 'g2', label: 'G2', tabIds: ['t1', 't3'] },
			],
			sortOrder: 'editorOrder',
		});
		const tabRows = rows.filter((row) => row.kind === 'tab');
		expect(tabRows.length).toBe(3);
		expect(tabRows[0]).toMatchObject({ groupId: 'g1', tab: { id: 't1' } });
		expect(tabRows[1]).toMatchObject({ groupId: 'g1', tab: { id: 't2' } });
		// t3 归入 g2；重复的 t1 不再出现
		expect(tabRows[2]).toMatchObject({ groupId: 'g2', tab: { id: 't3' } });
	});

	it('未归组标签无组头且追加在分组之后', () => {
		const rows = buildOpenEditorsRows({
			tabs,
			groups: [
				{ groupId: 'g1', label: 'G1', tabIds: ['t1'] },
				{ groupId: 'g2', label: 'G2', tabIds: ['t2'] },
			],
			sortOrder: 'editorOrder',
		});
		const last = rows[rows.length - 1];
		expect(last).toMatchObject({ kind: 'tab', groupId: null, tab: { id: 't3' } });
	});
});

describe('排序单源一致性（行模型即最终顺序）', () => {
	/** 三种排序模式下顺序互不相同的标签集 */
	const tabs = [
		makeTab({ id: 't1', filePath: 'src/zeta.ts' }),
		makeTab({ id: 't2', filePath: 'app/alpha.ts' }),
		makeTab({ id: 't3', filePath: 'lib/mid.ts' }),
	];

	/** 行模型输出的标签 id 序列 */
	const rowTabIds = (order: 'editorOrder' | 'alphabetical' | 'fullPath'): string[] =>
		buildOpenEditorsRows({ tabs, sortOrder: order }).map((row) => (row.kind === 'tab' ? row.tab.id : ''));

	it('三种排序模式的平铺行顺序与排序函数结果一致', () => {
		for (const order of ['editorOrder', 'alphabetical', 'fullPath'] as const) {
			expect(rowTabIds(order)).toEqual(sortTabsForOpenEditors(tabs, order).map((tab) => tab.id));
		}
	});

	it('分组视图组内标签顺序与 group.tabIds 一致（editorOrder）', () => {
		const rows = buildOpenEditorsRows({
			tabs,
			groups: [
				{ groupId: 'g1', label: 'G1', tabIds: ['t3', 't1'] },
				{ groupId: 'g2', label: 'G2', tabIds: ['t2'] },
			],
			sortOrder: 'editorOrder',
		});
		const g1 = rows.filter((row) => row.kind === 'tab' && row.groupId === 'g1');
		expect(g1.map((row) => (row.kind === 'tab' ? row.tab.id : ''))).toEqual(['t3', 't1']);
		// info 分组视图的渲染顺序即分组与组内顺序串联
		expect(rows.map((row) => (row.kind === 'tab' ? row.tab.id : row.groupId))).toEqual([
			'g1',
			't3',
			't1',
			'g2',
			't2',
		]);
	});
});

describe('isOpenEditorsGroupedView / isOpenEditorsReorderEnabled', () => {
	const twoGroups = [
		{ groupId: 'g1', label: 'G1', tabIds: ['t1'] },
		{ groupId: 'g2', label: 'G2', tabIds: ['t2'] },
	];

	it('至少两个分组才进入分组视图', () => {
		expect(isOpenEditorsGroupedView(undefined)).toBe(false);
		expect(isOpenEditorsGroupedView([])).toBe(false);
		expect(isOpenEditorsGroupedView([twoGroups[0]])).toBe(false);
		expect(isOpenEditorsGroupedView(twoGroups)).toBe(true);
	});

	it('重排门禁矩阵：仅编辑器顺序 + 非分组视图启用', () => {
		expect(isOpenEditorsReorderEnabled('editorOrder')).toBe(true);
		expect(isOpenEditorsReorderEnabled('editorOrder', [twoGroups[0]])).toBe(true);
		expect(isOpenEditorsReorderEnabled('editorOrder', twoGroups)).toBe(false);
		expect(isOpenEditorsReorderEnabled('alphabetical')).toBe(false);
		expect(isOpenEditorsReorderEnabled('fullPath')).toBe(false);
		expect(isOpenEditorsReorderEnabled('alphabetical', twoGroups)).toBe(false);
		expect(isOpenEditorsReorderEnabled('fullPath', twoGroups)).toBe(false);
	});
});
