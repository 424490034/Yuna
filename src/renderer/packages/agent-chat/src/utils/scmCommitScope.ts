/**
 * SCM 提交范围：判定一次提交实际会纳入哪些变更（只算口径，不负责渲染）。
 *
 * 约定：
 * - 暂存区非空时按标准 git 语义只提交暂存内容
 * - 暂存区为空且无冲突时走 smart commit：提交前先全量暂存，
 *   把未暂存 + 未跟踪变更一并纳入，避免「以为提交了却没进去」
 * - 未解决的冲突文件不参与自动暂存（自动 add 会把冲突标记一并提交），
 *   必须在变更列表里显式暂存（即显式标记为已解决）
 * - 修补上次提交只提交暂存区，不触发 smart commit
 */

/** smart commit 入参（按路径分区传入，与变更列表四分区一致） */
export interface ResolveCommitScopeParams {
	/** 已暂存路径 */
	staged: readonly string[];
	/** 未暂存路径 */
	unstaged: readonly string[];
	/** 未跟踪路径 */
	untracked: readonly string[];
	/** 冲突路径（未解决） */
	conflicts: readonly string[];
	/** 是否修补上次提交 */
	amend: boolean;
}

/** 提交范围结果 */
export interface CommitScope {
	/** 是否自动全量暂存（提交前先暂存全部未暂存/未跟踪变更） */
	autoStageAll: boolean;
	/** 本次提交实际会包含的文件数（自动全量暂存时为未暂存+未跟踪数，否则为暂存数） */
	commitCount: number;
}

/** 计算提交范围：是否 smart commit + 实际纳入文件数 */
export function resolveCommitScope(params: ResolveCommitScopeParams): CommitScope {
	const { staged, unstaged, untracked, conflicts, amend } = params;
	// 可自动纳入的变更 = 未暂存 + 未跟踪（冲突不参与，避免把冲突标记提交进去）
	const autoStageCandidates = unstaged.length + untracked.length;
	// smart commit 条件：未修补 + 暂存区为空 + 无冲突 + 确实存在可自动纳入的变更
	const autoStageAll = !amend && staged.length === 0 && conflicts.length === 0 && autoStageCandidates > 0;
	return {
		autoStageAll,
		commitCount: autoStageAll ? autoStageCandidates : staged.length,
	};
}
