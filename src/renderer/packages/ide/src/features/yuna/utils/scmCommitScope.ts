/**
 * SCM 提交摘要：把「本次提交会包含哪些文件」显式化。
 *
 * 核心约定（与暂存区强一致，勾选态即暂存态）：
 * - 勾选某个文件 = 立即 stage；取消勾选 = 立即 unstage，因此暂存区永远等于勾选集合
 * - 暂存区为空且无冲突时，提交按 smart commit 全量纳入未暂存/未跟踪变更，
 *   此时摘要行显式说明「自动纳入全部 N 个」，避免数量与实际提交内容不一致
 * - 未解决的冲突文件不参与 smart commit 自动暂存（自动 add 会把冲突标记一并提交），
 *   必须由用户显式勾选（即显式 add 标记为已解决）
 */

/** 摘要分组键（与变更列表四分区一一对应） */
export type ScmCommitGroupKey = 'conflict' | 'staged' | 'unstaged' | 'untracked';

/** 摘要条目（included 为勾选态，恒等于「是否在暂存区」） */
export interface ScmCommitSummaryItem {
	/** 仓库相对路径 */
	path: string;
	/** 是否已纳入本次提交（true = 在暂存区） */
	included: boolean;
}

/** 摘要分组（同一文件可同时出现在已暂存与未暂存，表示部分暂存） */
export interface ScmCommitSummaryGroup {
	key: ScmCommitGroupKey;
	items: ScmCommitSummaryItem[];
}

/** 提交摘要结果 */
export interface ScmCommitSummary {
	/** 四个分组（空分组也会返回，渲染侧自行跳过） */
	groups: ScmCommitSummaryGroup[];
	/** 变更总数（按去重路径计，冲突文件计入总数） */
	total: number;
	/** 已勾选（已在暂存区）文件数 */
	included: number;
	/** 暂存区为空且无冲突：提交将自动纳入全部未暂存/未跟踪变更 */
	autoStageAll: boolean;
	/** 本次提交实际会包含的文件数（autoStageAll 时为未暂存+未跟踪数，否则为已勾选数） */
	commitCount: number;
}

/** 构建摘要的入参 */
export interface ScmCommitSummaryParams {
	/** 已暂存路径 */
	staged: readonly string[];
	/** 未暂存路径 */
	unstaged: readonly string[];
	/** 未跟踪路径 */
	untracked: readonly string[];
	/** 冲突路径（未解决） */
	conflicts: readonly string[];
	/** 是否修补上次提交（修补只提交暂存区，不触发 smart commit） */
	amend: boolean;
}

/** 构建提交摘要：分组勾选态 + 数量 + 是否自动全量暂存 */
export function buildCommitSummary(params: ScmCommitSummaryParams): ScmCommitSummary {
	const { staged, unstaged, untracked, conflicts, amend } = params;
	// 暂存路径集合是勾选态的唯一真实来源
	const stagedSet = new Set(staged);
	// 总量按去重路径计（部分暂存文件在两组各出现一次，但只算一个变更）
	const total = new Set<string>([...conflicts, ...staged, ...unstaged, ...untracked]).size;
	// 可自动纳入的变更 = 未暂存 + 未跟踪（冲突不参与，避免把冲突标记提交进去）
	const autoStageCandidates = unstaged.length + untracked.length;
	// smart commit 条件：未修补 + 暂存区为空 + 无冲突 + 确实存在可自动纳入的变更
	const autoStageAll = !amend && stagedSet.size === 0 && conflicts.length === 0 && autoStageCandidates > 0;
	// 分组条目：勾选态统一取自暂存集合，保证跨分组一致
	const toItems = (paths: readonly string[]): ScmCommitSummaryItem[] => paths.map((path) => ({ path, included: stagedSet.has(path) }));
	return {
		groups: [
			{ key: 'conflict', items: toItems(conflicts) },
			{ key: 'staged', items: toItems(staged) },
			{ key: 'unstaged', items: toItems(unstaged) },
			{ key: 'untracked', items: toItems(untracked) },
		],
		total,
		included: stagedSet.size,
		autoStageAll,
		commitCount: autoStageAll ? autoStageCandidates : stagedSet.size,
	};
}

/** 摘要是否需要渲染（无任何变更时不渲染，避免提交框下方多一块空区） */
export function shouldRenderCommitSummary(summary: ScmCommitSummary): boolean {
	return summary.total > 0;
}
