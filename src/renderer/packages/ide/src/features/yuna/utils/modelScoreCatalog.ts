/**
 * 内置模型评分查询：模块加载时一次建索引，名字查询为 O(1)。
 */

import scoreCatalogJson from '../data/modelScoreCatalog.json';
import { modelScoreKeyCandidates, normalizeModelScoreKey, snapshotBaseOf } from './modelScoreKey';

/** 单个模型的两个评分 */
export interface ModelScore {
	readonly intelligence: number;
	readonly speed: number;
}

/** 精简评分目录条目 */
export interface ModelScoreCatalogEntry {
	readonly model: string;
	readonly aliases?: readonly string[];
	readonly intelligence: number;
	readonly speed: number;
}

/** 版本化精简评分目录 */
export interface ModelScoreCatalogV1 {
	readonly version: 1;
	readonly generatedAt: string;
	readonly entries: readonly ModelScoreCatalogEntry[];
	readonly ambiguous?: readonly string[];
}

/** 评分查询入参 */
export interface ModelScoreLookup {
	readonly requestName?: string;
	readonly displayName?: string;
}

/** 评分索引接口 */
export interface ModelScoreIndex {
	resolve(input: ModelScoreLookup): ModelScore | undefined;
}

/** 判断有限且大于 0 的速度 */
function isValidScore(value: number, options: { positive?: boolean } = {}): boolean {
	return Number.isFinite(value) && (options.positive !== true || value > 0);
}

/** 将评分与别名建成只读查找表 */
export function createModelScoreIndex(catalog: ModelScoreCatalogV1): ModelScoreIndex {
	const direct = new Map<string, ModelScore>();
	const conflicts = new Set<string>();
	const blockedSnapshots = new Set<string>();

	/** 写入一个键的评分；同一键出现不同分数时标记冲突并拒绝使用 */
	const put = (key: string, score: ModelScore): void => {
		if (!key || conflicts.has(key)) {
			return;
		}
		const existing = direct.get(key);
		if (!existing) {
			direct.set(key, score);
			return;
		}
		if (existing.intelligence !== score.intelligence || existing.speed !== score.speed) {
			direct.delete(key);
			conflicts.add(key);
		}
	};

	if (catalog.version === 1) {
		for (const entry of catalog.entries) {
			if (!isValidScore(entry.intelligence) || !isValidScore(entry.speed, { positive: true })) {
				continue;
			}
			const score: ModelScore = Object.freeze({ intelligence: entry.intelligence, speed: entry.speed });
			for (const key of modelScoreKeyCandidates(entry.model)) {
				put(key, score);
			}
			for (const alias of entry.aliases ?? []) {
				for (const key of modelScoreKeyCandidates(alias)) {
					put(key, score);
				}
			}
		}
		for (const raw of catalog.ambiguous ?? []) {
			for (const key of modelScoreKeyCandidates(raw)) {
				blockedSnapshots.add(key);
			}
		}
	}

	const snapshotsByBase = new Map<string, Set<string>>();
	for (const key of direct.keys()) {
		const base = snapshotBaseOf(key);
		if (!base) {
			continue;
		}
		let keys = snapshotsByBase.get(base);
		if (!keys) {
			keys = new Set<string>();
			snapshotsByBase.set(base, keys);
		}
		keys.add(key);
	}

	/** 解析一个名称：先精确键，再考虑唯一日期快照继承 */
	const resolveName = (rawName: string | undefined): ModelScore | undefined => {
		if (typeof rawName !== 'string' || rawName.trim().length === 0) {
			return undefined;
		}
		for (const key of modelScoreKeyCandidates(rawName)) {
			const exact = direct.get(key);
			if (exact) {
				return exact;
			}
			// 带日期快照不得反向继承裸名评分
			if (snapshotBaseOf(key) !== undefined || blockedSnapshots.has(key)) {
				continue;
			}
			const snapshotKeys = snapshotsByBase.get(key);
			if (snapshotKeys?.size === 1) {
				const [snapshotKey] = snapshotKeys;
				const inherited = direct.get(snapshotKey);
				if (inherited) {
					return inherited;
				}
			}
		}
		return undefined;
	};

	return {
		resolve(input: ModelScoreLookup): ModelScore | undefined {
			return resolveName(input.requestName) ?? resolveName(input.displayName);
		},
	};
}

/** 构建时生成的评分快照 */
export const MODEL_SCORE_SNAPSHOT: ModelScoreCatalogV1 = scoreCatalogJson as ModelScoreCatalogV1;

/** 模块级单例索引，避免每次渲染重建 Map */
const DEFAULT_SCORE_INDEX = createModelScoreIndex(MODEL_SCORE_SNAPSHOT);

/** 按请求名优先、展示名兜底查询模型评分 */
export function resolveModelScore(input: ModelScoreLookup): ModelScore | undefined {
	return DEFAULT_SCORE_INDEX.resolve(input);
}

/** 导出归一函数供前沿测试与调用方使用 */
export { normalizeModelScoreKey };
