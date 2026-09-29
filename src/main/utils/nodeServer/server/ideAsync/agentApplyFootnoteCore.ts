/**
 * agentApplyFootnoteCore — 审阅面板补丁应用结果写入对话区的脚注策略（纯逻辑）
 *
 * 成功应用不写任何脚注：审阅面板清空 pending 条目 + 刷新 git 变更列表已经是成功反馈，
 * 再往助手消息里追加一条「已应用补丁」只会污染对话内容，且会随历史一起进入后续模型上下文。
 * 仅失败落一条汇总脚注，保证对话区可追溯哪些补丁没应用上。
 */

/** 单个补丁的失败信息 */
export interface ApplyFailure {
	/** 工作区相对路径（缺失时以 (unknown) 占位） */
	path: string;
	/** 失败原因（错误码） */
	reason: string;
}

/**
 * 计算本轮补丁应用需要写入对话区的脚注行。
 *
 * @param failures 本轮失败清单
 * @returns 脚注行数组；无失败时为空数组（成功不写脚注）
 */
export function resolveApplyFootnotes(failures: ApplyFailure[]): string[] {
	if (failures.length === 0) {
		return [];
	}
	const list = failures.map((f) => `${f.path || '(unknown)'}（${f.reason}）`).join('；');
	return [`\n[补丁未应用 ${failures.length} 项: ${list}]`];
}
