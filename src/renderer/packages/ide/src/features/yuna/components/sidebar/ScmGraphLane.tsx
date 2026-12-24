/**
 * ScmGraphLane — 提交图泳道渲染（SVG 路径 + 节点圆）。
 *
 * 几何来自纯函数模块（泳道宽 11px / 行高 22px / 圆弧半径 5px / 圆半径 4px），
 * 配色走色板 CSS 变量，与源码管理视图的提交图渲染保持同一套度量。
 */
import { memo, useMemo } from 'react';
import { buildGraphLaneGeometry, type GraphLaneRow } from '../../../../../../agent-chat/src/utils/scmGraphRender';
import { SCM_GRAPH_COLOR_COUNT } from '../../../../../../agent-chat/src/utils/scmGraphLayout';

/** 色板槽位 → CSS 变量（泳道与徽章配色） */
export function graphColorVar(slot: number): string {
	const index = ((slot % SCM_GRAPH_COLOR_COUNT) + SCM_GRAPH_COLOR_COUNT) % SCM_GRAPH_COLOR_COUNT;
	return `var(--void-scm-graph-${index + 1})`;
}

type Props = {
	/** 单行视图模型 */
	row: GraphLaneRow;
};

/** 泳道渲染组件（纯展示，无状态） */
export const ScmGraphLane = memo(function ScmGraphLane({ row }: Props) {
	// 几何计算（行模型变化时重算）
	const geometry = useMemo(() => buildGraphLaneGeometry(row), [row]);

	return (
		<svg className="ref-scm-graph-lane" width={geometry.width} height={geometry.height} aria-hidden focusable="false">
			{geometry.paths.map((path, index) => (
				<path
					key={index}
					d={path.d}
					fill="none"
					stroke={graphColorVar(path.colorSlot)}
					strokeWidth={1}
					strokeLinecap="round"
				/>
			))}
			{geometry.circles.map((circle, index) => (
				<circle
					key={index}
					cx={circle.cx}
					cy={circle.cy}
					r={circle.r}
					fill={circle.fillSlot !== undefined ? graphColorVar(circle.fillSlot) : 'none'}
					stroke={circle.strokeSlot !== undefined ? graphColorVar(circle.strokeSlot) : 'none'}
					strokeWidth={circle.strokeWidth ?? 0}
					strokeDasharray={circle.dashed ? '4,2' : undefined}
				/>
			))}
		</svg>
	);
});
