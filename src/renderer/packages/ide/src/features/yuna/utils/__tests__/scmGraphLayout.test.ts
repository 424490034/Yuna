import { layoutGraph, EMPTY_GRAPH_STATE } from '../scmGraphLayout';

describe('layoutGraph', () => {
	it('线性历史：单泳道延续', () => {
		const { nodes } = layoutGraph([
			{ hash: 'a', parents: ['b'] },
			{ hash: 'b', parents: ['c'] },
			{ hash: 'c', parents: [] },
		]);
		expect(nodes.map((n) => n.lane)).toEqual([0, 0, 0]);
		expect(nodes[0]!.outLanes).toEqual([0]);
		expect(nodes[2]!.outLanes).toEqual([]);
	});

	it('分叉：第二父占用新泳道并复用', () => {
		// a -> (b, c)；b -> d；c -> d（d 合并两条线）
		const { nodes } = layoutGraph([
			{ hash: 'a', parents: ['b', 'c'] },
			{ hash: 'b', parents: ['d'] },
			{ hash: 'c', parents: ['d'] },
			{ hash: 'd', parents: [] },
		]);
		// a 在泳道 0；出边 [0(第一父 b), 1(第二父 c)]
		expect(nodes[0]!.lane).toBe(0);
		expect(nodes[0]!.outLanes).toEqual([0, 1]);
		// b 在泳道 0；c 在泳道 1
		expect(nodes[1]!.lane).toBe(0);
		expect(nodes[2]!.lane).toBe(1);
		// d 合并：c 行已把槽 1 弯折到槽 0（c.outLanes=[0]），d 仅剩槽 0 入线
		expect(nodes[2]!.outLanes).toEqual([0]);
		expect(nodes[3]!.lane).toBe(0);
		expect(nodes[3]!.inLanes).toEqual([0]);
	});

	it('空闲泳道回收：分支合并后槽位复用', () => {
		// a 分叉出 b(0) 与 c(1)；b 先合并回 d，c 之后合并回 d
		const { nodes } = layoutGraph([
			{ hash: 'a', parents: ['b', 'c'] },
			{ hash: 'b', parents: ['d'] },
			{ hash: 'd', parents: ['e'] },
			{ hash: 'c', parents: ['e'] },
			{ hash: 'e', parents: [] },
		]);
		// d 在泳道 0（继承 b）；c 在泳道 1
		expect(nodes[1]!.lane).toBe(0);
		expect(nodes[2]!.lane).toBe(0);
		expect(nodes[3]!.lane).toBe(1);
		// e 合并：c 行已弯折到槽 0，e 仅剩槽 0 入线
		expect(nodes[3]!.outLanes).toEqual([0]);
		expect(nodes[4]!.inLanes).toEqual([0]);
		expect(nodes[4]!.lane).toBe(0);
	});

	it('增量输入：上一页遗留 lanes 续算', () => {
		const first = layoutGraph([{ hash: 'a', parents: ['b'] }]);
		expect(first.state.lanes).toEqual(['b']);
		// 下一页：b 开头（父代已在遗留状态中预留）
		const second = layoutGraph([{ hash: 'b', parents: [] }], first.state);
		expect(second.nodes[0]!.lane).toBe(0);
		expect(second.nodes[0]!.inLanes).toEqual([0]);
		expect(second.state.lanes).toEqual([]);
	});

	it('根提交（无父）不产生出边且 laneCount 不增', () => {
		const { nodes } = layoutGraph([{ hash: 'root', parents: [] }]);
		expect(nodes[0]!.lane).toBe(0);
		expect(nodes[0]!.outLanes).toEqual([]);
		expect(nodes[0]!.laneCount).toBe(1);
	});

	it('遗留状态为空时与全量布局一致（EMPTY_GRAPH_STATE 缺省）', () => {
		const { nodes } = layoutGraph([{ hash: 'a', parents: ['b'] }], EMPTY_GRAPH_STATE);
		expect(nodes[0]!.lane).toBe(0);
	});
});
