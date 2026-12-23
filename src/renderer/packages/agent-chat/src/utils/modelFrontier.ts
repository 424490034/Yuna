/**
 * modelFrontier — 模型前沿视图组装纯核心
 *
 * 只有全部模型都具备 intelligence 与 speed 双评分时才可绘制散点；任一缺失
 * 都显式降级为列表，不伪造散点。评分数据缺失时保留真实模型行用于列表展示。
 */

/** 单个模型的前沿输入 */
export interface FrontierModelInput {
	/** 模型 id */
	readonly id: string;
	/** 展示名 */
	readonly label: string;
	/** 供应商展示名 */
	readonly providerLabel: string;
	/** intelligence 评分（缺省表示未提供） */
	readonly intelligence?: number;
	/** 速度评分（缺省表示未提供） */
	readonly speed?: number;
}

/** 前沿视图结果 */
export interface ModelFrontierView {
	/** 是否全部模型都具备双评分（决定能否绘制散点） */
	readonly chartable: boolean;
	/** 具备双评分的模型数 */
	readonly scoredCount: number;
	/** 排序后的模型行（评分齐全按 intelligence 降序，否则按展示名） */
	readonly models: readonly FrontierModelInput[];
}

/** 判定一行是否具备 intelligence 与 speed 双评分 */
function hasBothScores(model: FrontierModelInput): boolean {
	return (
		typeof model.intelligence === 'number' &&
		Number.isFinite(model.intelligence) &&
		typeof model.speed === 'number' &&
		Number.isFinite(model.speed)
	);
}

/** 组装前沿视图：双评分齐全才可散点，否则降级列表 */
export function buildModelFrontier(models: readonly FrontierModelInput[]): ModelFrontierView {
	const scoredCount = models.filter(hasBothScores).length;
	const chartable = models.length > 0 && scoredCount === models.length;
	const ordered = [...models].sort((a, b) => {
		const aScored = hasBothScores(a);
		const bScored = hasBothScores(b);
		if (aScored !== bScored) {
			return aScored ? -1 : 1;
		}
		const aInt = a.intelligence;
		const bInt = b.intelligence;
		if (aScored && bScored && aInt !== undefined && bInt !== undefined) {
			const diff = bInt - aInt;
			if (diff !== 0) {
				return diff;
			}
		}
		return a.label.localeCompare(b.label);
	});
	return { chartable, scoredCount, models: ordered };
}
