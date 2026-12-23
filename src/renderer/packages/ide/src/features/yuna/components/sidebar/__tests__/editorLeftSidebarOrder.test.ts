/**
 * editorLeftSidebarOrder 单测：活动栏视图顺序归一、拖拽重排与隐藏切换。
 */
import {
	DEFAULT_SIDEBAR_VIEWS,
	normalizeSidebarOrder,
	readSidebarOrder,
	reorderSidebarViews,
	toggleSidebarHidden,
	writeSidebarOrder,
} from '../../../../../../../agent-chat/src/components/sidebar/editorLeftSidebarOrder';
import type { SidebarViewId } from '../../../../../../../agent-chat/src/components/sidebar/editorLeftSidebarOrder';

describe('normalizeSidebarOrder 顺序归一', () => {
	it('空存储返回默认顺序', () => {
		expect(normalizeSidebarOrder(undefined)).toEqual(DEFAULT_SIDEBAR_VIEWS);
	});

	it('持久化值按存储顺序排列，缺失视图按默认序补尾', () => {
		expect(normalizeSidebarOrder(['git', 'explorer'])).toEqual([
			'git',
			'explorer',
			'search',
			'extensions',
			'problems',
		]);
	});

	it('未知视图被剔除', () => {
		expect(normalizeSidebarOrder(['explorer', 'bogus'])).toEqual([
			'explorer',
			'search',
			'git',
			'extensions',
			'problems',
		]);
	});

	it('重复视图只保留首次出现', () => {
		expect(normalizeSidebarOrder(['search', 'search', 'explorer'])).toEqual([
			'search',
			'explorer',
			'git',
			'extensions',
			'problems',
		]);
	});

	it('非法形状（非数组/含非字符串）回落默认', () => {
		expect(normalizeSidebarOrder('bogus')).toEqual(DEFAULT_SIDEBAR_VIEWS);
		expect(normalizeSidebarOrder([1, 2])).toEqual(DEFAULT_SIDEBAR_VIEWS);
	});
});

describe('reorderSidebarViews 拖拽重排', () => {
	it('同视图拖拽不变化', () => {
		expect(reorderSidebarViews(DEFAULT_SIDEBAR_VIEWS, 'search', 'search')).toEqual(
			DEFAULT_SIDEBAR_VIEWS
		);
	});

	it('后项拖到前项之前', () => {
		expect(reorderSidebarViews(DEFAULT_SIDEBAR_VIEWS, 'git', 'explorer')).toEqual([
			'git',
			'explorer',
			'search',
			'extensions',
			'problems',
		]);
	});

	it('前项拖到后项之后', () => {
		expect(reorderSidebarViews(DEFAULT_SIDEBAR_VIEWS, 'explorer', 'git')).toEqual([
			'search',
			'git',
			'explorer',
			'extensions',
			'problems',
		]);
	});

	it('未知视图不参与重排', () => {
		expect(
			reorderSidebarViews(DEFAULT_SIDEBAR_VIEWS, 'bogus' as SidebarViewId, 'explorer')
		).toEqual(DEFAULT_SIDEBAR_VIEWS);
	});
});

describe('toggleSidebarHidden 隐藏切换', () => {
	it('隐藏未隐藏视图', () => {
		expect(toggleSidebarHidden([], 'search')).toEqual(['search']);
	});

	it('重复隐藏同一视图去重', () => {
		expect(toggleSidebarHidden(['search'], 'search')).toEqual([]);
	});

	it('只剩一个可见视图时禁止隐藏（官方 pinned count>1 门禁）', () => {
		const hidden: SidebarViewId[] = ['search', 'git', 'extensions', 'problems'];
		expect(toggleSidebarHidden(hidden, 'explorer')).toEqual(hidden);
	});

	it('还有多个可见视图时允许隐藏', () => {
		const hidden: SidebarViewId[] = ['search', 'git', 'extensions'];
		expect(toggleSidebarHidden(hidden, 'problems')).toEqual([...hidden, 'problems']);
	});
});

describe('readSidebarOrder/writeSidebarOrder 存取', () => {
	beforeEach(() => {
		window.localStorage.clear();
	});

	it('未写入时读出 null', () => {
		expect(readSidebarOrder()).toBeNull();
	});

	it('写入后读出一致（JSON 数组；缺失视图归一补尾）', () => {
		writeSidebarOrder(['git', 'explorer']);
		expect(readSidebarOrder()).toEqual([
			'git',
			'explorer',
			'search',
			'extensions',
			'problems',
		]);
	});

	it('损坏 JSON 读出 null 不抛错', () => {
		window.localStorage.setItem('yuna:editor-left-sidebar-order-v1', '{{bad');
		expect(readSidebarOrder()).toBeNull();
	});
});
