import { buildGraphLaneGeometry, SWIMLANE_WIDTH, SWIMLANE_HEIGHT, CIRCLE_RADIUS } from '../../../../../../agent-chat/src/utils/scmGraphRender';
import { layoutGraph } from '../../../../../../agent-chat/src/utils/scmGraphLayout';

describe('buildGraphLaneGeometry', () => {
	it('普通提交：单个节点圆 + 贯穿竖线', () => {
		const { rows } = layoutGraph([
			{ hash: 'a', parents: ['b'] },
			{ hash: 'b', parents: [] },
		]);
		const geometry = buildGraphLaneGeometry(rows[0]!);
		// 节点圆：半径 = 基础半径 + 1
		expect(geometry.circles).toHaveLength(1);
		expect(geometry.circles[0]!.r).toBe(CIRCLE_RADIUS + 1);
		expect(geometry.circles[0]!.cx).toBe(SWIMLANE_WIDTH);
		expect(geometry.circles[0]!.cy).toBe(SWIMLANE_WIDTH);
		expect(geometry.circles[0]!.fillSlot).toBe(0);
		// 出线：下半段竖线
		expect(geometry.paths.some((p) => p.d.includes(`V ${SWIMLANE_HEIGHT}`))).toBe(true);
		expect(geometry.height).toBe(SWIMLANE_HEIGHT);
	});

	it('当前分支尖端：节点圆更大（同心外圈）', () => {
		const { rows } = layoutGraph([{ hash: 'a', parents: [], isHead: true }]);
		const geometry = buildGraphLaneGeometry(rows[0]!);
		expect(geometry.circles[0]!.r).toBe(CIRCLE_RADIUS + 3);
	});

	it('合并提交：双层节点圆', () => {
		const { rows } = layoutGraph([{ hash: 'a', parents: ['b', 'c'] }]);
		const geometry = buildGraphLaneGeometry(rows[0]!);
		expect(geometry.circles).toHaveLength(2);
		expect(geometry.circles[0]!.r).toBe(CIRCLE_RADIUS + 2);
		expect(geometry.circles[1]!.r).toBe(CIRCLE_RADIUS - 1);
	});

	it('入泳道承接上一行：绘制上半段入线', () => {
		const { rows } = layoutGraph([
			{ hash: 'a', parents: ['b'] },
			{ hash: 'b', parents: [] },
		]);
		const geometry = buildGraphLaneGeometry(rows[1]!);
		// 入线：0 → 行高一半
		expect(geometry.paths.some((p) => p.d === `M ${SWIMLANE_WIDTH} 0 V ${SWIMLANE_HEIGHT / 2}`)).toBe(true);
	});

	it('画布宽度随泳道数量增长（每列 11px）', () => {
		const { rows } = layoutGraph([
			{ hash: 'a', parents: ['b', 'c'] },
		]);
		const geometry = buildGraphLaneGeometry(rows[0]!);
		expect(geometry.width).toBe(SWIMLANE_WIDTH * (2 + 1));
	});
});
