import {
	EDITOR_LAYOUT_KEY,
	editorLayoutStorageKeyFor,
	loadEditorLayout,
	saveEditorLayout,
	type SavedEditorLayout,
} from '../editorLayoutStorage';

/** 测试用布局键（等价于某个工作区根派生键） */
const KEY = editorLayoutStorageKeyFor('D:/code/app') as string;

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
		saveEditorLayout(KEY, saved);
		expect(loadEditorLayout(KEY)).toEqual(saved);
	});

	it('无数据时返回 null', () => {
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('版本不符返回 null', () => {
		saveEditorLayout(KEY, {
			version: 2 as unknown as 1,
			grid: { orientation: 'horizontal', root: { type: 'branch', orientation: 'horizontal', size: 1, children: [] } },
			activeGroupId: 'g1',
			groups: [],
		});
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('损坏 JSON 返回 null（不抛异常）', () => {
		window.localStorage.setItem(KEY, '{broken json');
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('grid 结构非法返回 null', () => {
		saveEditorLayout(KEY, {
			version: 1,
			grid: { orientation: 'diagonal', root: { type: 'leaf', id: 'g1', size: 1 } } as unknown as SavedEditorLayout['grid'],
			activeGroupId: 'g1',
			groups: [],
		});
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('净化重复叶 id：重复叶剔除，保留叶的组数据不动', () => {
		const saved: SavedEditorLayout = {
			version: 1,
			grid: {
				orientation: 'horizontal',
				root: {
					type: 'branch',
					orientation: 'horizontal',
					size: 1,
					children: [
						{ type: 'leaf', id: 'g4', size: 0.25 },
						{ type: 'leaf', id: 'g3', size: 0.25 },
						{ type: 'leaf', id: 'g2', size: 0.25 },
						{ type: 'leaf', id: 'g2', size: 0.25 },
					],
				},
			},
			activeGroupId: 'g2',
			groups: [
				{ id: 'g2', tabIds: ['tab:a'], activeTabId: 'tab:a', mru: ['tab:a'] },
				{ id: 'g3', tabIds: [], activeTabId: null, mru: [] },
			],
		};
		saveEditorLayout(KEY, saved);
		const loaded = loadEditorLayout(KEY);
		expect(loaded).not.toBeNull();
		// g4 无组数据（孤儿叶）剔除；g2 重复（脏数据）全剔；仅剩 g3
		const leaves: string[] = [];
		type WalkNode = { type: string; id?: string; children?: WalkNode[] };
		const walk = (n: WalkNode): void => {
			if (n.type === 'leaf') {
				leaves.push(n.id ?? '');
			} else {
				for (const c of n.children ?? []) {
					walk(c);
				}
			}
		};
		walk(loaded!.grid.root as unknown as WalkNode);
		expect(leaves).toEqual(['g3']);
		expect(loaded!.activeGroupId).toBe('g3');
	});

	it('全部叶均为脏数据时返回 null（回落单组）', () => {
		const saved: SavedEditorLayout = {
			version: 1,
			grid: {
				orientation: 'horizontal',
				root: {
					type: 'branch',
					orientation: 'horizontal',
					size: 1,
					children: [
						{ type: 'leaf', id: 'g9', size: 0.5 },
						{ type: 'leaf', id: 'g9', size: 0.5 },
					],
				},
			},
			activeGroupId: 'g9',
			groups: [{ id: 'g1', tabIds: [], activeTabId: null, mru: [] }],
		};
		saveEditorLayout(KEY, saved);
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('活动组指向被剔除的叶时回退首个保留叶', () => {
		const saved: SavedEditorLayout = {
			version: 1,
			grid: {
				orientation: 'horizontal',
				root: {
					type: 'branch',
					orientation: 'horizontal',
					size: 1,
					children: [
						{ type: 'leaf', id: 'g5', size: 0.5 },
						{ type: 'leaf', id: 'g1', size: 0.5 },
					],
				},
			},
			activeGroupId: 'g5',
			groups: [{ id: 'g1', tabIds: ['tab:x'], activeTabId: 'tab:x', mru: ['tab:x'] }],
		};
		saveEditorLayout(KEY, saved);
		const loaded = loadEditorLayout(KEY);
		expect(loaded?.activeGroupId).toBe('g1');
	});
});

describe('editorLayoutStorageKeyFor', () => {
	it('按规范化工作区根派生唯一键（大小写/分隔符/尾分隔符归一）', () => {
		expect(editorLayoutStorageKeyFor('D:\\Code\\App\\')).toBe(`${EDITOR_LAYOUT_KEY}:d:/code/app`);
	});
	it('同一路径不同写法得到同一键', () => {
		expect(editorLayoutStorageKeyFor('D:/code/app')).toBe(editorLayoutStorageKeyFor('d:\\code\\app'));
	});
	it('无工作区返回 null', () => {
		expect(editorLayoutStorageKeyFor(null)).toBeNull();
		expect(editorLayoutStorageKeyFor('   ')).toBeNull();
	});
});
