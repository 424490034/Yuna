/** find 语义检索结果的格式化与段落折叠纯函数。 */
import { FIND_PASSAGE_COLLAPSE_LIMIT, type FindPassageView } from './findResultTypes';

/** 选择可见段落与折叠数量 */
export function selectVisibleFindPassages(
	passages: readonly FindPassageView[],
	expanded: boolean,
	limit = FIND_PASSAGE_COLLAPSE_LIMIT,
): { visible: FindPassageView[]; hiddenCount: number } {
	const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
	if (expanded || passages.length <= safeLimit) {
		return { visible: passages.slice(), hiddenCount: 0 };
	}
	return {
		visible: passages.slice(0, safeLimit),
		hiddenCount: passages.length - safeLimit,
	};
}

/** 分数展示（两位小数） */
export function formatFindScore(score: number | undefined): string {
	return score === undefined || !Number.isFinite(score) ? '' : score.toFixed(2);
}

/** 阈值展示（τ 两位小数） */
export function formatFindThreshold(threshold: number | undefined): string {
	return threshold === undefined || !Number.isFinite(threshold)
		? ''
		: `τ ${threshold.toFixed(2)}`;
}

/** token 数展示 */
export function formatFindTokens(tokens: number | undefined): string {
	return tokens === undefined || !Number.isFinite(tokens) ? '' : String(Math.round(tokens));
}

/** 费用展示（美元，小额保留四位小数） */
export function formatFindCost(cost: number | undefined): string {
	if (cost === undefined || !Number.isFinite(cost)) {
		return '';
	}
	return `$${cost >= 1 ? cost.toFixed(2) : cost.toFixed(4)}`;
}

/** 耗时展示（毫秒/秒自适应） */
export function formatFindElapsed(elapsedMs: number | undefined): string {
	if (elapsedMs === undefined || !Number.isFinite(elapsedMs)) {
		return '';
	}
	return elapsedMs < 1000 ? `${Math.round(elapsedMs)}ms` : `${(elapsedMs / 1000).toFixed(1)}s`;
}

/** 段落行号范围展示 */
export function formatFindPassageRange(
	start: number | undefined,
	end: number | undefined,
): string {
	if (start === undefined) {
		return '';
	}
	if (end === undefined || end === start) {
		return String(start);
	}
	return `${start}-${end}`;
}
