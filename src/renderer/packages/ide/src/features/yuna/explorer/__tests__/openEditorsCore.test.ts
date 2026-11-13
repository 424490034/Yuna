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
} from '../openEditorsCore';
import type { EditorTab } from '../../components/editor/EditorTabBar';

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
