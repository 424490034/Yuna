import {
	loadEditorLayout,
	saveEditorLayout,
	type SavedEditorLayout,
} from '../editorLayoutStorage';

describe('editorLayoutStorage', () => {
	beforeEach(() => {
		window.localStorage.clear();
	});

	it('save 后 load 返回同构数据', () => {
		const saved: SavedEditorLayout = {
			version: 1,
			grid: {
				orientation: 'horizontal',
				root: {
					type: 'branch',
					orientation: 'horizontal',
					size: 1,
					children: [
						{ type: 'leaf', id: 'g1', size: 0.5 },
						{ type: 'leaf', id: 'g2', size: 0.5 },
					],
				},
			},
			activeGroupId: 'g2',
			groups: [
				{ id: 'g1', tabIds: ['tab:a'], activeTabId: 'tab:a', mru: ['tab:a'] },
				{ id: 'g2', tabIds: [], activeTabId: null, mru: [] },
			],
		};
		saveEditorLayout(saved);
		expect(loadEditorLayout()).toEqual(saved);
	});

	it('无数据时返回 null', () => {
		expect(loadEditorLayout()).toBeNull();
	});

	it('版本不符返回 null', () => {
		saveEditorLayout({
			version: 2 as unknown as 1,
			grid: { orientation: 'horizontal', root: { type: 'branch', orientation: 'horizontal', size: 1, children: [] } },
			activeGroupId: 'g1',
			groups: [],
		});
		expect(loadEditorLayout()).toBeNull();
	});

	it('损坏 JSON 返回 null（不抛异常）', () => {
		window.localStorage.setItem('yuna:editor-layout-v1', '{broken json');
		expect(loadEditorLayout()).toBeNull();
	});

	it('grid 结构非法返回 null', () => {
		saveEditorLayout({
			version: 1,
			grid: { orientation: 'diagonal', root: { type: 'leaf', id: 'g1', size: 1 } } as unknown as SavedEditorLayout['grid'],
			activeGroupId: 'g1',
			groups: [],
		});
		expect(loadEditorLayout()).toBeNull();
	});
});
