/**
 * problemsCore — 问题面板纯核心：Monaco markers → 归一问题列表。
 *
 * 只做数据整形（级别归一、排序、计数），不触碰 Monaco 运行时与 React，
 * 便于单测；面板组件负责订阅 markers 与跳转。
 */

/** 问题严重级别（面板口径） */
export type ProblemSeverity = 'error' | 'warning' | 'info';

/** Monaco MarkerSeverity 取值（Error=8 / Warning=4 / Info=2 / Hint=1） */
const MONACO_SEVERITY = {
	error: 8,
	warning: 4,
} as const;

/** Monaco marker 的最小输入面（避免直接依赖 monaco 类型） */
export interface RawProblemMarker {
	/** 资源 uri（含 toString） */
	resource: { toString(): string };
	/** 严重级别数值 */
	severity: number;
	/** 消息 */
	message: string;
	/** 来源（owner，如扩展 id / 语言服务） */
	source?: string;
	/** 1 起始行号 */
	startLineNumber: number;
	/** 1 起始列号 */
	startColumn: number;
}

/** 归一问题项 */
export interface ProblemItem {
	/** 资源 uri 字符串 */
	resource: string;
	/** 1 起始行号 */
	line: number;
	/** 1 起始列号 */
	column: number;
	/** 严重级别 */
	severity: ProblemSeverity;
	/** 消息 */
	message: string;
	/** 来源 */
	source: string;
}

/** 各级别计数 */
export interface ProblemCounts {
	/** 错误数 */
	error: number;
	/** 警告数 */
	warning: number;
	/** 提示数 */
	info: number;
	/** 总数 */
	total: number;
}

/** 严重级别归一（Error→error，Warning→warning，其余→info） */
export function normalizeSeverity(severity: number): ProblemSeverity {
	if (severity === MONACO_SEVERITY.error) {
		return 'error';
	}
	if (severity === MONACO_SEVERITY.warning) {
		return 'warning';
	}
	return 'info';
}

/** 排序权重（错误优先） */
const SEVERITY_RANK: Record<ProblemSeverity, number> = { error: 0, warning: 1, info: 2 };

/**
 * 聚合 markers 为问题列表。
 *
 * 过滤空消息；错误优先、再按资源/行/列稳定排序，保证面板顺序可预期。
 */
export function buildProblemItems(markers: readonly RawProblemMarker[]): ProblemItem[] {
	const items: ProblemItem[] = [];
	for (const marker of markers) {
		if (typeof marker.message !== 'string' || marker.message.length === 0) {
			continue;
		}
		items.push({
			resource: marker.resource.toString(),
			line: Math.max(1, Math.floor(marker.startLineNumber)),
			column: Math.max(1, Math.floor(marker.startColumn)),
			severity: normalizeSeverity(marker.severity),
			message: marker.message,
			source: typeof marker.source === 'string' ? marker.source : '',
		});
	}
	return items.sort(
		(a, b) =>
			SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
			a.resource.localeCompare(b.resource) ||
			a.line - b.line ||
			a.column - b.column
	);
}

/** 按严重级别计数 */
export function countProblems(items: readonly ProblemItem[]): ProblemCounts {
	const counts: ProblemCounts = { error: 0, warning: 0, info: 0, total: items.length };
	for (const item of items) {
		counts[item.severity] += 1;
	}
	return counts;
}
