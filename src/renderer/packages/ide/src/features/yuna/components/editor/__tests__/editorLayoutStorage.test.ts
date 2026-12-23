import {
	EDITOR_LAYOUT_KEY,
	editorLayoutStorageKeyFor,
	loadEditorLayout,
	loadEditorLayoutIfNewer,
	pruneSnapshotGhostTabs,
	saveEditorLayout,
	type SavedEditorLayout,
	type SavedEditorLayoutV1,
} from '../editorLayoutStorage';
import { resetLocalStoreForTests, writeLocal } from '../../../../../../../agent-chat/src/utils/localStore';

/** v1 组快照构造（迁移测试输入形态） */
const v1Group = (
	id: string,
	tabIds: string[],
	activeTabId: string | null = tabIds[tabIds.length - 1] ?? null
): SavedEditorLayoutV1['groups'][number] => ({ id, tabIds, activeTabId, mru: [...tabIds] });

/** 测试用布局键（等价于某个工作区根派生键） */
const KEY = editorLayoutStorageKeyFor('D:/code/app') as string;

describe('editorLayoutStorage', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
	});

	it('save 后 load 返回同构数据（v1 快照迁移升级为 v2）', () => {
		const saved: SavedEditorLayoutV1 = {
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
				v1Group('g1', ['tab:a']),
				v1Group('g2', []),
			],
		};
		saveEditorLayout(KEY, saved);
		// info v1 快照读取时迁移为 v2：网格/组身份保持，扩展字段补默认值
		expect(loadEditorLayout(KEY)).toEqual({
			version: 2,
			grid: saved.grid,
			activeGroupId: 'g2',
			groups: [
				{
					id: 'g1',
					tabIds: ['tab:a'],
					activeTabId: 'tab:a',
					mru: ['tab:a'],
					previewTabId: null,
					pinnedTabIds: [],
					stickyTabIds: [],
					locked: false,
				},
				{
					id: 'g2',
					tabIds: [],
					activeTabId: null,
					mru: [],
					previewTabId: null,
					pinnedTabIds: [],
					stickyTabIds: [],
					locked: false,
				},
			],
		});
	});

	it('无数据时返回 null', () => {
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('版本不符返回 null', () => {
		saveEditorLayout(KEY, {
			version: 3 as unknown as SavedEditorLayout['version'],
			grid: { orientation: 'horizontal', root: { type: 'branch', orientation: 'horizontal', size: 1, children: [] } },
			activeGroupId: 'g1',
			groups: [],
		});
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('损坏 JSON 返回 null（不抛异常）', () => {
		writeLocal(KEY, '{broken json');
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('grid 结构非法返回 null', () => {
		saveEditorLayout(KEY, {
			version: 2,
			grid: { orientation: 'diagonal', root: { type: 'leaf', id: 'g1', size: 1 } } as unknown as SavedEditorLayout['grid'],
			activeGroupId: 'g1',
			groups: [],
		});
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('净化重复叶 id：重复叶剔除，保留叶的组数据不动', () => {
		const saved: SavedEditorLayoutV1 = {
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
				v1Group('g2', ['tab:a']),
				v1Group('g3', []),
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
		const saved: SavedEditorLayoutV1 = {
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
			groups: [v1Group('g1', [])],
		};
		saveEditorLayout(KEY, saved);
		expect(loadEditorLayout(KEY)).toBeNull();
	});

	it('活动组指向被剔除的叶时回退首个保留叶', () => {
		const saved: SavedEditorLayoutV1 = {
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
			groups: [v1Group('g1', ['tab:x'])],
		};
		saveEditorLayout(KEY, saved);
		const loaded = loadEditorLayout(KEY);
		expect(loaded?.activeGroupId).toBe('g1');
	});
});

describe('pruneSnapshotGhostTabs', () => {
	/** 组快照构造（mru 缺省复制 tabIds；泛型透传下仅基础字段即可） */
	const group = (
		id: string,
		tabIds: string[],
		activeTabId: string | null = tabIds[tabIds.length - 1] ?? null
	): { id: string; tabIds: string[]; activeTabId: string | null; mru: string[] } => ({ id, tabIds, activeTabId, mru: [...tabIds] });

	/** 存活判定：仅 tab:alive 系列可补建实体（模拟 git 虚拟文档/不可解析 id 的跳过语义） */
	const isAlive = (tid: string): boolean => tid.startsWith('tab:alive');

	it('过滤幽灵 tabId 并保留仍有存活成员的组', () => {
		const pruned = pruneSnapshotGhostTabs(
			[group('g1', ['tab:alive:a', 'tab:git-error:1', 'tab:dead'])],
			isAlive
		);
		expect(pruned).toEqual([group('g1', ['tab:alive:a'], 'tab:alive:a')]);
	});

	it('全部成员皆幽灵的组整体丢弃（与保存侧空组过滤同语义）', () => {
		const pruned = pruneSnapshotGhostTabs(
			[group('g1', ['tab:git-error:1']), group('g2', ['tab:alive:b'])],
			isAlive
		);
		expect(pruned.map((g) => g.id)).toEqual(['g2']);
	});

	it('全部组皆幽灵时返回空数组（调用方回落全新单组）', () => {
		expect(pruneSnapshotGhostTabs([group('g1', ['tab:dead'])], isAlive)).toEqual([]);
	});

	it('活动 tab 失效时回退组内最后一个存活 tab，mru 同步过滤', () => {
		const pruned = pruneSnapshotGhostTabs(
			[
				{
					id: 'g1',
					tabIds: ['tab:alive:a', 'tab:dead'],
					activeTabId: 'tab:dead',
					mru: ['tab:dead', 'tab:alive:a'],
				},
			],
			isAlive
		);
		expect(pruned).toEqual([
			{ id: 'g1', tabIds: ['tab:alive:a'], activeTabId: 'tab:alive:a', mru: ['tab:alive:a'] },
		]);
	});

	it('空组快照原样丢弃且不产生残缺结构', () => {
		expect(pruneSnapshotGhostTabs([group('g1', [])], isAlive)).toEqual([]);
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

describe('editorLayoutStorage 窗口级合并', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
		jest.restoreAllMocks();
	});

	/** 构造单组布局（tab 引用用于区分窗口条目） */
	const layoutWithTab = (tabId: string): SavedEditorLayoutV1 => ({
		version: 1,
		grid: {
			orientation: 'horizontal',
			root: { type: 'branch', orientation: 'horizontal', size: 1, children: [{ type: 'leaf', id: 'g1', size: 1 }] },
		},
		activeGroupId: 'g1',
		groups: [v1Group('g1', [tabId])],
	});

	it('同根多窗分别保存，互不覆盖且各自读回自己的布局', () => {
		const nowSpy = jest.spyOn(Date, 'now');
		nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(2000);
		saveEditorLayout(KEY, layoutWithTab('tab:w1'), 'w1');
		saveEditorLayout(KEY, layoutWithTab('tab:w2'), 'w2');
		expect(loadEditorLayout(KEY, 'w1')?.groups[0].tabIds).toEqual(['tab:w1']);
		expect(loadEditorLayout(KEY, 'w2')?.groups[0].tabIds).toEqual(['tab:w2']);
		// info 新窗口无自有条目时回落最近写入窗口
		expect(loadEditorLayout(KEY, 'w3')?.groups[0].tabIds).toEqual(['tab:w2']);
	});

	it('旧版平铺布局可读，首次窗口写入后升级为窗口级信封', () => {
		const legacy = layoutWithTab('tab:legacy');
		writeLocal(KEY, JSON.stringify(legacy));
		expect(loadEditorLayout(KEY, 'w1')?.groups[0].tabIds).toEqual(['tab:legacy']);
		saveEditorLayout(KEY, layoutWithTab('tab:w1'), 'w1');
		expect(loadEditorLayout(KEY, 'w1')?.groups[0].tabIds).toEqual(['tab:w1']);
		expect(loadEditorLayout(KEY, 'w2')?.groups[0].tabIds).toEqual(['tab:w1']);
	});

	it('聚焦对账仅在 mtime 增量时返回布局', () => {
		const nowSpy = jest.spyOn(Date, 'now');
		nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(2000);
		saveEditorLayout(KEY, layoutWithTab('tab:first'), 'w1');
		expect(loadEditorLayoutIfNewer({ storageKey: KEY, lastMtime: 0, windowId: 'w1' })?.mtime).toBe(1000);
		expect(loadEditorLayoutIfNewer({ storageKey: KEY, lastMtime: 1000, windowId: 'w1' })).toBeNull();
		saveEditorLayout(KEY, layoutWithTab('tab:second'), 'w1');
		const delta = loadEditorLayoutIfNewer({ storageKey: KEY, lastMtime: 1000, windowId: 'w1' });
		expect(delta?.mtime).toBe(2000);
		expect(delta?.layout.groups[0].tabIds).toEqual(['tab:second']);
	});
});
