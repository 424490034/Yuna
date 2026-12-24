import { layoutGraph, EMPTY_GRAPH_STATE, SCM_GRAPH_COLOR_COUNT } from '../../../../../../agent-chat/src/utils/scmGraphLayout';

describe('layoutGraph', () => {
	it('线性历史：单泳道延续（首父继承本泳道）', () => {
		const { rows } = layoutGraph([
			{ hash: 'a', parents: ['b'] },
			{ hash: 'b', parents: ['c'] },
			{ hash: 'c', parents: [] },
		]);
		// 首行：入泳道为空，父提交另起 0 号泳道
		expect(rows[0]!.inputSwimlanes).toEqual([]);
		expect(rows[0]!.outputSwimlanes).toEqual([{ id: 'b', colorSlot: 0 }]);
		expect(rows[0]!.circleIndex).toBe(0);
		// 次行：入泳道承接上一行出泳道，父提交继承同槽位
		expect(rows[1]!.inputSwimlanes).toEqual([{ id: 'b', colorSlot: 0 }]);
		expect(rows[1]!.outputSwimlanes).toEqual([{ id: 'c', colorSlot: 0 }]);
		expect(rows[1]!.circleIndex).toBe(0);
		// 根提交：无父则不再产生出泳道
		expect(rows[2]!.inputSwimlanes).toEqual([{ id: 'c', colorSlot: 0 }]);
		expect(rows[2]!.outputSwimlanes).toEqual([]);
	});

	it('分叉：第二父另起新泳道并轮转色板', () => {
		const { rows } = layoutGraph([
			{ hash: 'a', parents: ['b', 'c'] },
			{ hash: 'b', parents: ['d'] },
			{ hash: 'c', parents: ['d'] },
			{ hash: 'd', parents: [] },
		]);
		// 首行：两个父提交各占一条泳道（色板槽位不同）
		expect(rows[0]!.outputSwimlanes).toEqual([
			{ id: 'b', colorSlot: 0 },
			{ id: 'c', colorSlot: 1 },
		]);
		// b 行：自身泳道被首父继承，另一条泳道原样传递
		expect(rows[1]!.inputSwimlanes).toEqual([
			{ id: 'b', colorSlot: 0 },
			{ id: 'c', colorSlot: 1 },
		]);
		expect(rows[1]!.outputSwimlanes).toEqual([
			{ id: 'd', colorSlot: 0 },
			{ id: 'c', colorSlot: 1 },
		]);
		expect(rows[1]!.circleIndex).toBe(0);
		// c 行：自身泳道（1 号）被首父继承，另一条泳道原样传递
		expect(rows[2]!.outputSwimlanes).toEqual([
			{ id: 'd', colorSlot: 0 },
			{ id: 'd', colorSlot: 1 },
		]);
		expect(rows[2]!.circleIndex).toBe(1);
		// 合并点：两条同 id 泳道收敛（出泳道清空）
		expect(rows[3]!.outputSwimlanes).toEqual([]);
		expect(rows[3]!.circleIndex).toBe(0);
	});

	it('色板槽位在色板容量内循环', () => {
		const parents = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
		const { rows } = layoutGraph([{ hash: 'root', parents }]);
		const slots = rows[0]!.outputSwimlanes.map((lane) => lane.colorSlot);
		expect(slots).toEqual([0, 1, 2, 3, 4, 0, 1]);
		expect(Math.max(...slots)).toBeLessThan(SCM_GRAPH_COLOR_COUNT);
	});

	it('增量输入：遗留出泳道与色板游标续算', () => {
		const first = layoutGraph([{ hash: 'a', parents: ['b'] }]);
		expect(first.state.outputSwimlanes).toEqual([{ id: 'b', colorSlot: 0 }]);
		expect(first.state.colorIndex).toBe(0);
		// 下一页：b 承接遗留泳道
		const second = layoutGraph([{ hash: 'b', parents: [] }], first.state);
		expect(second.rows[0]!.inputSwimlanes).toEqual([{ id: 'b', colorSlot: 0 }]);
		expect(second.rows[0]!.circleIndex).toBe(0);
		expect(second.state.outputSwimlanes).toEqual([]);
	});

	it('遗留状态为空时与全量布局一致（EMPTY_GRAPH_STATE 缺省）', () => {
		const { rows } = layoutGraph([{ hash: 'a', parents: ['b'] }], EMPTY_GRAPH_STATE);
		expect(rows[0]!.outputSwimlanes).toEqual([{ id: 'b', colorSlot: 0 }]);
	});

	it('当前分支尖端标记为 HEAD 节点类型', () => {
		const { rows } = layoutGraph([{ hash: 'a', parents: [], isHead: true }]);
		expect(rows[0]!.kind).toBe('HEAD');
	});

	it('非尖端提交标记为普通节点类型', () => {
		const { rows } = layoutGraph([{ hash: 'a', parents: [], isHead: false }]);
		expect(rows[0]!.kind).toBe('node');
	});
});
