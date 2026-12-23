/**
 * SCM Graph 泳道配色：色板槽位映射到主题 CSS 变量。
 */

import { SCM_GRAPH_COLOR_COUNT } from '../../../../utils/scmGraphLayout';

/** 色板槽位 → CSS 变量（负数与溢出槽位循环收敛） */
export function graphColorVar(slot: number): string {
	const index = ((slot % SCM_GRAPH_COLOR_COUNT) + SCM_GRAPH_COLOR_COUNT) % SCM_GRAPH_COLOR_COUNT;
	return `var(--void-scm-graph-${index + 1})`;
}
