/**
 * scmCommitMenu — 提交动作下拉的一次性动作集合。
 *
 * 一次性动作不改变「记忆动作」（提交/提交并推送），仅在本次提交时携带额外选项生效；
 * 集中定义便于渲染层与测试共享同一份菜单契约。
 */

/** 一次性提交动作携带的提交选项 */
export interface ScmCommitOnceOptions {
	/** 修补上次提交（消息可留空沿用原信息） */
	amend?: boolean;
	/** 追加 Signed-off-by 署名行 */
	signoff?: boolean;
	/** 提交全部：先暂存工作区与未跟踪更改再提交 */
	all?: boolean;
	/** 跳过提交钩子校验（--no-verify） */
	noVerify?: boolean;
}

/** 一次性提交动作定义 */
export interface ScmCommitOnceAction {
	/** 菜单项键 */
	key: string;
	/** 文案 i18n key */
	labelKey: string;
	/** 提交选项（透传给 git:commit） */
	options: ScmCommitOnceOptions;
	/** 是否仅在存在可修补的 HEAD 时展示 */
	requiresAmend?: boolean;
}

/**
 * 提交动作下拉的一次性动作集合。
 *
 * 修补上次提交依赖可修补的 HEAD（提交能力探测），其余动作始终可用。
 */
export const SCM_COMMIT_ONCE_ACTIONS: readonly ScmCommitOnceAction[] = [
	{ key: 'commitAmend', labelKey: 'scm.commitAmend', options: { amend: true }, requiresAmend: true },
	{ key: 'commitSignoff', labelKey: 'scm.commitSignoff', options: { signoff: true } },
	{ key: 'commitAll', labelKey: 'scm.commitAll', options: { all: true } },
	{ key: 'commitNoVerify', labelKey: 'scm.commitNoVerify', options: { noVerify: true } },
];

/**
 * 按可修补能力筛选一次性动作。
 *
 * @param canAmend 是否存在可修补的 HEAD
 */
export function selectCommitOnceActions(canAmend: boolean): ScmCommitOnceAction[] {
	return SCM_COMMIT_ONCE_ACTIONS.filter((action) => !action.requiresAmend || canAmend);
}
