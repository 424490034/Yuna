/**
 * gitDecorate — 目录聚合 git 装饰纯函数。
 * 语义遵循 VS Code 文件装饰：删除状态不向父目录传播；
 * 目录色 = 字典序首个可传播后代的状态色（多子装饰合并时靠前者胜出）。
 */

import type { GitPathStatusMap } from './types';

/** 删除状态字母（唯一不向父目录传播的状态） */
const NON_PROPAGATING = new Set(['D']);

/**
 * 聚合目录 → 状态字母。
 * 键先按状态权重排序（git 状态优先于忽略标记），同权重再按字典序；
 * 每个祖先目录保留首个可传播后代的状态。
 * @param pathStatus 文件级 git 状态映射（键为相对根路径；ignored 项 label='I'）
 */
export function aggregateDirStatus(pathStatus: GitPathStatusMap): Map<string, string> {
	const result = new Map<string, string>();
	/** 状态权重：git 跟踪状态（含冲突）高于 .gitignore 忽略标记 */
	const weightOf = (label: string): number => (label.toUpperCase() === 'I' ? 1 : 0);
	const rels = Object.keys(pathStatus).sort((a, b) => {
		const wa = weightOf(pathStatus[a].label);
		const wb = weightOf(pathStatus[b].label);
		return wa !== wb ? wa - wb : a.localeCompare(b);
	});
	for (const rel of rels) {
		const label = pathStatus[rel].label;
		if (NON_PROPAGATING.has(label.toUpperCase())) {
			continue;
		}
		// 逐级祖先目录（含空键根目录：a/b/c.ts → ''、a、a/b）
		const segments = rel.split('/');
		for (let i = 0; i < segments.length; i += 1) {
			const dirRel = segments.slice(0, i).join('/');
			if (!result.has(dirRel)) {
				result.set(dirRel, label);
			}
		}
	}
	return result;
}

/**
 * 查询目录的聚合状态字母（无状态返回空串）。
 * @param aggregated aggregateDirStatus 产物
 * @param dirRel 目录相对路径
 */
export function dirStatusOf(aggregated: Map<string, string>, dirRel: string): string {
	return aggregated.get(dirRel) ?? '';
}

/**
 * 查询目录气泡的 tooltip 标题：取聚合状态中字典序首个（与聚合着色同口径）状态的名称。
 * @param aggregated aggregateDirStatus 产物
 * @param dirRel 目录相对路径
 * @param nameOf 状态字母 → 本地化名称映射
 */
export function dirStatusTitleOf(
	aggregated: Map<string, string>,
	dirRel: string,
	nameOf: (label: string) => string,
): string {
	const label = aggregated.get(dirRel) ?? '';
	return label ? nameOf(label) : '';
}
