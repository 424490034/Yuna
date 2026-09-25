import {
	addView,
	clampResizeDelta,
	createGrid,
	distributeAll,
	findLeafPath,
	findNode,
	getNeighborViews,
	moveView,
	removeView,
	resizeChildren,
	MIN_LEAF_SIZE_PX,
	type GridBranch,
	type GridLeaf,
} from '../gridModel';

/** 递归收集叶 id（测试辅助，保持前序遍历顺序） */
function leafIds(node: GridBranch): string[] {
	const out: string[] = [];
	const walk = (n: GridBranch): void => {
		for (const c of n.children) {
			if (c.type === 'leaf') out.push(c.id);
			else walk(c);
		}
	};
	walk(node);
	return out;
}

/** 递归收集全部叶 */
function allLeaves(node: GridBranch): GridLeaf[] {
	const out: GridLeaf[] = [];
	const walk = (n: GridBranch): void => {
		for (const c of n.children) {
			if (c.type === 'leaf') out.push(c);
			else walk(c);
		}
	};
	walk(node);
	return out;
}

describe('gridModel', () => {
	describe('createGrid', () => {
		it('生成单叶水平根', () => {
			const root = createGrid('a');
			expect(root.type).toBe('branch');
			expect(root.orientation).toBe('horizontal');
			expect(root.size).toBe(1);
			expect(root.children).toEqual([{ type: 'leaf', id: 'a', size: 1 }]);
		});
	});

	describe('findNode / findLeafPath', () => {
		it('按 id 查找节点', () => {
			const root = createGrid('a');
			expect(findNode(root, 'a')).toEqual({ type: 'leaf', id: 'a', size: 1 });
			expect(findNode(root, 'zzz')).toBeNull();
		});

		it('findLeafPath 返回到叶的 children 索引路径', () => {
			const root = createGrid('a');
			const withB = addView(root, 'a', 'down', 'b');
			// 单叶根正交拆分后根被提升为 vertical branch，b 在根 children[1]
			expect(findLeafPath(withB, 'b')).toEqual([1]);
		});
	});

	describe('addView', () => {
		it('水平根叶子向右加叶：根 children=[旧,新]', () => {
			const root = addView(createGrid('a'), 'a', 'right', 'b');
			expect(root.orientation).toBe('horizontal');
			expect(leafIds(root)).toEqual(['a', 'b']);
		});

		it('水平根叶子向左加叶：新叶在前', () => {
			const root = addView(createGrid('a'), 'a', 'left', 'b');
			expect(leafIds(root)).toEqual(['b', 'a']);
		});

		it('正交方向包裹新分支：单叶水平根向 down 加 → 根提升为 vertical', () => {
			const root = addView(createGrid('a'), 'a', 'down', 'b');
			expect(root.orientation).toBe('vertical');
			expect(leafIds(root)).toEqual(['a', 'b']);
		});

		it('正交方向 up：新叶在前', () => {
			const root = addView(createGrid('a'), 'a', 'up', 'b');
			expect(root.orientation).toBe('vertical');
			expect(leafIds(root)).toEqual(['b', 'a']);
		});

		it('父分支同向时直接插兄弟：vertical 分支内叶子向 down 加不再嵌套', () => {
			let root = addView(createGrid('a'), 'a', 'down', 'b');
			root = addView(root, 'b', 'down', 'c');
			expect(root.orientation).toBe('vertical');
			expect(leafIds(root)).toEqual(['a', 'b', 'c']);
		});

		it('sizing=split：新叶取参考叶一半，参考叶减半', () => {
			const root = createGrid('a');
			const withB = addView(root, 'a', 'right', 'b', 'split');
			const leaves = allLeaves(withB);
			const a = leaves.find((l) => l.id === 'a')!;
			const b = leaves.find((l) => l.id === 'b')!;
			expect(b.size).toBeCloseTo(a.size);
			expect(a.size).toBeCloseTo(0.5);
		});

		it('同向祖先已存在时负向拆分：新叶与参考叶各占一半（size 不得为 0）', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b');
			root = addView(root, 'b', 'right', 'c');
			// [a, b, c] → 对 b 向左拆分出新组 l → [a, l, b, c]，l/b 各约 0.25
			const withL = addView(root, 'b', 'left', 'l');
			const leaves = allLeaves(withL);
			expect(leafIds(withL)).toEqual(['a', 'l', 'b', 'c']);
			const l = leaves.find((x) => x.id === 'l')!;
			const b = leaves.find((x) => x.id === 'b')!;
			expect(l.size).toBeGreaterThan(0.1);
			expect(b.size).toBeGreaterThan(0.1);
			expect(l.size).toBeCloseTo(b.size);
		});

		it('同向祖先已存在时正向拆分：新叶与参考叶对半（回归保护）', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b');
			root = addView(root, 'b', 'right', 'c');
			const withR = addView(root, 'b', 'right', 'r');
			const leaves = allLeaves(withR);
			const b = leaves.find((x) => x.id === 'b')!;
			const r = leaves.find((x) => x.id === 'r')!;
			expect(b.size).toBeCloseTo(r.size);
			expect(b.size).toBeGreaterThan(0.1);
		});

		it('sizing=auto 的均分检测：同层全等时插入后仍均分（VS Code Sizing.Auto 语义）', () => {
			// [a, b] 各 0.5（均分态）→ 对 a 向右拆 c → 三叶应均分各 1/3
			const root = addView(createGrid('a'), 'a', 'right', 'b');
			const withC = addView(root, 'a', 'right', 'c', 'auto');
			const sizes = allLeaves(withC).map((l) => l.size);
			expect(sizes[0]).toBeCloseTo(sizes[1]);
			expect(sizes[1]).toBeCloseTo(sizes[2]);
		});

		it('sizing=distribute：同层全部均分', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b', 'distribute');
			root = addView(root, 'a', 'right', 'c', 'distribute');
			const sizes = allLeaves(root).map((l) => l.size);
			expect(sizes[0]).toBeCloseTo(sizes[1]);
			expect(sizes[1]).toBeCloseTo(sizes[2]);
			expect(sizes.reduce((s, v) => s + v, 0)).toBeCloseTo(1);
		});

		it('默认 sizing=auto 与 split 一致', () => {
			const root = addView(createGrid('a'), 'a', 'right', 'b');
			const withSplit = addView(createGrid('a'), 'a', 'right', 'b', 'split');
			expect(findNode(root, 'a')).toEqual(findNode(withSplit, 'a'));
		});
	});

	describe('removeView', () => {
		it('移除后仅剩单子的 branch 被提升', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b');
			root = addView(root, 'b', 'down', 'c');
			// 结构：[a, vert:[b, c]] → 移除 c → [a, b]（vert 提升为兄弟）→ 根 horizontal
			const removed = removeView(root, 'c');
			expect(removed).not.toBeNull();
			expect(removed!.orientation).toBe('horizontal');
			expect(leafIds(removed!)).toEqual(['a', 'b']);
		});

		it('根仅剩单叶时返回单叶根', () => {
			const root = addView(createGrid('a'), 'a', 'right', 'b');
			const removed = removeView(root, 'b');
			expect(removed).toEqual({ type: 'branch', orientation: 'horizontal', size: 1, children: [{ type: 'leaf', id: 'a', size: 1 }] });
		});

		it('移除最后一个叶返回 null', () => {
			const root = createGrid('a');
			expect(removeView(root, 'a')).toBeNull();
		});

		it('移除不存在的叶返回原树（引用不变）', () => {
			const root = createGrid('a');
			expect(removeView(root, 'zzz')).toBe(root);
		});

		it('auto 份额归还：非均分布局关中间组，份额整块归前邻（VS Code Sizing.Auto）', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b', 'split');
			root = addView(root, 'b', 'right', 'c', 'split');
			// [0.5, 0.25, 0.25] → 关 b（前邻 a 吸收 0.25）→ [0.75, 0.25]
			const removed = removeView(root, 'b')!;
			const leaves = allLeaves(removed);
			expect(leaves[0].size).toBeCloseTo(0.75);
			expect(leaves[1].size).toBeCloseTo(0.25);
		});

		it('auto 份额归还：关首组给后邻', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b', 'split');
			root = addView(root, 'b', 'right', 'c', 'split');
			// [0.5, 0.25, 0.25] → 关 a（无前邻，后邻 b 整块吸收 0.5）→ [0.75, 0.25]
			const removed = removeView(root, 'a')!;
			const leaves = allLeaves(removed);
			expect(leaves[0].size).toBeCloseTo(0.75);
			expect(leaves[1].size).toBeCloseTo(0.25);
		});

		it('auto 份额归还：均分布局关组仍均摊（回归保护）', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b', 'distribute');
			root = addView(root, 'b', 'right', 'c', 'distribute');
			const removed = removeView(root, 'b')!;
			const leaves = allLeaves(removed);
			expect(leaves[0].size).toBeCloseTo(0.5);
			expect(leaves[1].size).toBeCloseTo(0.5);
		});
	});

	describe('moveView', () => {
		it('移动到目标位置（remove+add 复合语义）', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b');
			root = addView(root, 'b', 'right', 'c');
			// [a, b, c] → 把 c 移到 a 左边 → [c, a, b]
			const moved = moveView(root, 'c', 'a', 'left');
			expect(leafIds(moved!)).toEqual(['c', 'a', 'b']);
		});
	});

	describe('getNeighborViews', () => {
		it('向右：同向分支该侧全部叶（近到远），跨 branch 沿方向最近层', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b');
			root = addView(root, 'b', 'down', 'c');
			// 结构：[a, vert:[b, c]]
			expect(getNeighborViews(root, 'a', 'right')).toEqual(['b', 'c']);
			// b 在根层最右，向右无邻居
			expect(getNeighborViews(root, 'b', 'right')).toEqual([]);
			expect(getNeighborViews(root, 'b', 'down')).toEqual(['c']);
			expect(getNeighborViews(root, 'c', 'down')).toEqual([]);
			expect(getNeighborViews(root, 'b', 'left')).toEqual(['a']);
		});

		it('向左/上同理', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b');
			root = addView(root, 'a', 'down', 'top');
			// 结构：[vert:[a, top], b]
			expect(getNeighborViews(root, 'a', 'right')).toEqual(['b']);
			expect(getNeighborViews(root, 'a', 'down')).toEqual(['top']);
			expect(getNeighborViews(root, 'a', 'up')).toEqual([]);
			expect(getNeighborViews(root, 'top', 'up')).toEqual(['a']);
			expect(getNeighborViews(root, 'a', 'left')).toEqual([]);
		});
	});

	describe('resizeChildren', () => {
		it('index 与 index+1 的 size 按 deltaRatio 增减', () => {
			const root = addView(createGrid('a'), 'a', 'right', 'b');
			const resized = resizeChildren(root, [], 0, 0.1);
			const leaves = allLeaves(resized);
			expect(leaves[0].size).toBeCloseTo(0.6);
			expect(leaves[1].size).toBeCloseTo(0.4);
		});

		it('嵌套 branch 按路径定位', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b');
			root = addView(root, 'b', 'down', 'c');
			// 根 [a, vert:[b,c]] → resize 根 index0 → a 与 vert 分支
			const resized = resizeChildren(root, [], 0, 0.2);
			const a = findNode(resized, 'a') as GridLeaf;
			expect(a.size).toBeCloseTo(0.7);
		});
	});

	describe('clampResizeDelta', () => {
		it('delta 使某侧叶子低于最小尺寸时被钳制', () => {
			// 两个叶各 0.5 份，容器 400px，最小 120px → 每侧最小 0.3 份 → delta 上限 ±0.2
			const root = addView(createGrid('a'), 'a', 'right', 'b');
			expect(clampResizeDelta(root, [], 0, 0.1, 400)).toBeCloseTo(0.1);
			expect(clampResizeDelta(root, [], 0, 0.5, 400)).toBeCloseTo(0.2);
			expect(clampResizeDelta(root, [], 0, -0.5, 400)).toBeCloseTo(-0.2);
		});
	});

	describe('distributeAll', () => {
		it('每个 branch 的 children size 归一均分', () => {
			let root = addView(createGrid('a'), 'a', 'right', 'b', 'split');
			root = addView(root, 'a', 'down', 'c');
			const distributed = distributeAll(root);
			// 结构：[vert:[a, c], b] → 根层两份各 0.5；vert 层 a/c 各 0.25（绝对份额）
			const absA = findNode(distributed, 'a') as GridLeaf;
			const absC = findNode(distributed, 'c') as GridLeaf;
			const absB = findNode(distributed, 'b') as GridLeaf;
			expect(absA.size).toBeCloseTo(0.25);
			expect(absC.size).toBeCloseTo(0.25);
			expect(absB.size).toBeCloseTo(0.5);
			// vert 分支自身 size=0.5
			const vertBranch = distributed.children[0] as GridBranch;
			expect(vertBranch.size).toBeCloseTo(0.5);
			expect(distributed.children.length).toBe(2);
		});
	});

	describe('常量', () => {
		it('MIN_LEAF_SIZE_PX 为正数', () => {
			expect(MIN_LEAF_SIZE_PX).toBeGreaterThan(0);
		});
	});
});
