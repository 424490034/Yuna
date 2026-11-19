import {
	migrateLayoutV1ToV2,
	sanitizeSavedLayoutV2,
} from '../editorLayoutStorage';

/** v1 组快照构造 */
const v1Group = (
	id: string,
	tabIds: string[],
	activeTabId: string | null = tabIds[tabIds.length - 1] ?? null
) => ({
	id,
	tabIds,
	activeTabId,
	mru: [...tabIds],
});

/** v1 布局快照构造（双叶网格） */
const v1Layout = () => ({
	version: 1 as const,
	grid: {
		orientation: 'horizontal' as const,
		root: {
			type: 'branch' as const,
			orientation: 'horizontal' as const,
			size: 1,
			children: [
				{ type: 'leaf' as const, id: 'g1', size: 0.5 },
				{ type: 'leaf' as const, id: 'g2', size: 0.5 },
			],
		},
	},
	activeGroupId: 'g1',
	groups: [v1Group('g1', ['tab:a']), v1Group('g2', ['tab:b'])],
});

describe('migrateLayoutV1ToV2', () => {
	it('v1 快照补默认值升级为 v2（preview/pinned/sticky/locked）', () => {
		const migrated = migrateLayoutV1ToV2(v1Layout());
		expect(migrated).not.toBeNull();
		expect(migrated!.version).toBe(2);
		expect(migrated!.activeGroupId).toBe('g1');
		expect(migrated!.groups[0]).toMatchObject({
			id: 'g1',
			tabIds: ['tab:a'],
			activeTabId: 'tab:a',
			mru: ['tab:a'],
			previewTabId: null,
			pinnedTabIds: [],
			stickyTabIds: [],
			locked: false,
		});
	});

	it('v2 快照原样透传（含扩展字段）', () => {
		const v2 = {
			version: 2 as const,
			grid: {
				orientation: 'horizontal' as const,
				root: { type: 'leaf' as const, id: 'g1', size: 1 },
			},
			activeGroupId: 'g1',
			groups: [
				{
					id: 'g1',
					tabIds: ['tab:a'],
					activeTabId: 'tab:a',
					mru: ['tab:a'],
					previewTabId: 'tab:a',
					pinnedTabIds: ['tab:a'],
					stickyTabIds: ['tab:a'],
					locked: true,
				},
			],
		};
		expect(migrateLayoutV1ToV2(v2)).toEqual(v2);
	});

	it('v1 组缺 mru 字段时迁移补空数组', () => {
		const layout = v1Layout();
		const broken = {
			...layout,
			groups: [
				{ id: 'g1', tabIds: ['tab:a'], activeTabId: 'tab:a' },
				v1Group('g2', ['tab:b']),
			],
		};
		const migrated = migrateLayoutV1ToV2(broken);
		expect(migrated!.groups[0].mru).toEqual(['tab:a']);
	});

	it('不支持的未来版本返回 null（调用方回落单组）', () => {
		const future = { ...v1Layout(), version: 99 as unknown as 1 };
		expect(migrateLayoutV1ToV2(future)).toBeNull();
	});
});

describe('sanitizeSavedLayoutV2', () => {
	it('sticky ∉ tabIds 时剔除该 sticky（引用有效性校验）', () => {
		const v2 = {
			version: 2 as const,
			grid: {
				orientation: 'horizontal' as const,
				root: { type: 'leaf' as const, id: 'g1', size: 1 },
			},
			activeGroupId: 'g1',
			groups: [
				{
					id: 'g1',
					tabIds: ['tab:a'],
					activeTabId: 'tab:a',
					mru: ['tab:a'],
					previewTabId: null,
					pinnedTabIds: ['tab:ghost'],
					stickyTabIds: ['tab:ghost'],
					locked: false,
				},
			],
		};
		const sanitized = sanitizeSavedLayoutV2(v2.grid, v2.groups, v2.activeGroupId);
		expect(sanitized).not.toBeNull();
		expect(sanitized!.groups[0].pinnedTabIds).toEqual([]);
		expect(sanitized!.groups[0].stickyTabIds).toEqual([]);
	});

	it('preview ∉ tabIds 时清空 preview', () => {
		const v2 = {
			version: 2 as const,
			grid: {
				orientation: 'horizontal' as const,
				root: { type: 'leaf' as const, id: 'g1', size: 1 },
			},
			activeGroupId: 'g1',
			groups: [
				{
					id: 'g1',
					tabIds: ['tab:a'],
					activeTabId: 'tab:a',
					mru: ['tab:a'],
					previewTabId: 'tab:gone',
					pinnedTabIds: [],
					stickyTabIds: [],
					locked: false,
				},
			],
		};
		const sanitized = sanitizeSavedLayoutV2(v2.grid, v2.groups, v2.activeGroupId);
		expect(sanitized!.groups[0].previewTabId).toBeNull();
	});

	it('activeTabId 失效时回退组内最后一个成员', () => {
		const v2 = {
			version: 2 as const,
			grid: {
				orientation: 'horizontal' as const,
				root: { type: 'leaf' as const, id: 'g1', size: 1 },
			},
			activeGroupId: 'g1',
			groups: [
				{
					id: 'g1',
					tabIds: ['tab:a', 'tab:b'],
					activeTabId: 'tab:dead',
					mru: ['tab:dead', 'tab:b'],
					previewTabId: null,
					pinnedTabIds: [],
					stickyTabIds: [],
					locked: false,
				},
			],
		};
		const sanitized = sanitizeSavedLayoutV2(v2.grid, v2.groups, v2.activeGroupId);
		expect(sanitized!.groups[0].activeTabId).toBe('tab:b');
		expect(sanitized!.groups[0].mru).toEqual(['tab:b']);
	});

	it('sticky 顺序按 tabIds 序重排（钉住区有序集合不变量）', () => {
		const v2 = {
			version: 2 as const,
			grid: {
				orientation: 'horizontal' as const,
				root: { type: 'leaf' as const, id: 'g1', size: 1 },
			},
			activeGroupId: 'g1',
			groups: [
				{
					id: 'g1',
					tabIds: ['tab:b', 'tab:a'],
					activeTabId: 'tab:a',
					mru: ['tab:a'],
					previewTabId: null,
					pinnedTabIds: ['tab:a', 'tab:b'],
					stickyTabIds: ['tab:a', 'tab:b'],
					locked: false,
				},
			],
		};
		const sanitized = sanitizeSavedLayoutV2(v2.grid, v2.groups, v2.activeGroupId);
		expect(sanitized!.groups[0].stickyTabIds).toEqual(['tab:b', 'tab:a']);
	});

	it('grid 叶被净化剔除后 activeGroupId 回退保留叶', () => {
		const v2 = {
			version: 2 as const,
			grid: {
				orientation: 'horizontal' as const,
				root: {
					type: 'branch' as const,
					orientation: 'horizontal' as const,
					size: 1,
					children: [
						{ type: 'leaf' as const, id: 'gX', size: 0.5 },
						{ type: 'leaf' as const, id: 'g1', size: 0.5 },
					],
				},
			},
			activeGroupId: 'gX',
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
			],
		};
		const sanitized = sanitizeSavedLayoutV2(v2.grid, v2.groups, v2.activeGroupId);
		expect(sanitized!.activeGroupId).toBe('g1');
	});

	it('组数据为空返回 null（回落单组）', () => {
		expect(
			sanitizeSavedLayoutV2(
				{
					orientation: 'horizontal',
					root: { type: 'leaf', id: 'g1', size: 1 },
				},
				[],
				'g1'
			)
		).toBeNull();
	});

	it('v1 legacy 净化入口保持原语义（叶重复剔除/活动组回退）', () => {
		const grid = {
			orientation: 'horizontal' as const,
			root: {
				type: 'branch' as const,
				orientation: 'horizontal' as const,
				size: 1,
				children: [
					{ type: 'leaf' as const, id: 'g2', size: 0.5 },
					{ type: 'leaf' as const, id: 'g2', size: 0.5 },
					{ type: 'leaf' as const, id: 'g3', size: 0.5 },
				],
			},
		};
		const groups = [v1Group('g2', ['tab:a']), v1Group('g3', [])];
		const sanitized = sanitizeSavedLayoutV2(grid, groups, 'g2');
		expect(sanitized).not.toBeNull();
		expect(sanitized!.activeGroupId).toBe('g3');
	});
});
