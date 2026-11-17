/**
 * 选择性提交 action：只提交目标代理产出的改动，保留用户与其他代理的工作。
 *
 * 入参为单个选项对象；`mode: 'draft'` 仅返回预选摘要，缺省直接提交。
 * 编辑日志按 threadId 读取，外部仓库由 gitRpc 层按 options.repo 选择目标。
 */

import { argAt, asString, type GitActionArgs, type GitActionContext } from './gitActionKit';
import type { GitExtendedActionHandler } from './gitOpsRegistry';
import type { IdeGitRpcResp } from './gitRpc';
import { journalForThread } from '../../../aiRuntime/ide/chat/commit/changeJournalService';
import { createDraft, type ScopeSpec } from '../../../aiRuntime/ide/chat/commit/selectiveDraftCore';
import { commitSelection, type CommitRequest } from '../../../aiRuntime/ide/chat/commit/selectiveCommitCore';

/** 读取选项对象 */
function readOptions(args: GitActionArgs): Record<string, unknown> {
	const value = argAt(args, 0);
	return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** 解析代理范围：字符串、字符串数组或未指定 */
function parseAgents(value: unknown): ScopeSpec {
	if (typeof value === 'string') {
		return value;
	}
	if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
		return value as string[];
	}
	return undefined;
}

/** 解析 Fixes 引用 */
function parseFixes(value: unknown): CommitRequest['fixes'] {
	if (typeof value === 'number' || typeof value === 'string') {
		return value;
	}
	if (Array.isArray(value) && value.every((item) => typeof item === 'number' || typeof item === 'string')) {
		return value as Array<number | string>;
	}
	return undefined;
}

/** 选择性提交处理器 */
async function selectiveCommit(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const options = readOptions(args);
	const threadId = asString(options.threadId).trim();
	if (!threadId) {
		return { ok: false, error: 'missing-thread-id' };
	}
	const caller = asString(options.agentId).trim() || 'main';
	const scope = parseAgents(options.agents);
	try {
		const journal = journalForThread(threadId);
		const draft = await createDraft({ cwd: ctx.cwd, journal, caller, agents: scope });
		if (asString(options.mode) === 'draft') {
			return {
				ok: true,
				mode: 'draft',
				head: draft.head,
				branch: draft.branch ?? '',
				paths: draft.paths,
				selected: draft.selection().map((change) => change.path),
				summary: draft.summary(),
			};
		}
		const subject = asString(options.subject).trim() || asString(options.message).trim();
		if (!subject) {
			return { ok: false, error: 'empty-commit-message' };
		}
		const request: CommitRequest = {
			subject,
			...(typeof options.body === 'string' || Array.isArray(options.body)
				? { body: options.body as string | string[] }
				: {}),
			...(parseFixes(options.fixes) !== undefined ? { fixes: parseFixes(options.fixes) } : {}),
			...(options.amend === true ? { amend: true } : {}),
			...(options.noVerify === true ? { noVerify: true } : {}),
		};
		const outcome = await commitSelection(draft, request, {
			journal,
			agent: caller === 'main' ? { agent: 'main' } : { agent: caller, parent: 'main' },
		});
		return {
			ok: true,
			mode: 'commit',
			sha: outcome.sha,
			subject: outcome.subject,
			parent: outcome.parent,
			paths: outcome.paths,
			remaining: outcome.remainingDraft.paths,
			remainingSelection: outcome.remainingDraft.selection().map((change) => change.path),
			summary: outcome.remainingDraft.summary(),
			indexNotes: outcome.indexNotes,
		};
	} catch (error) {
		return {
			ok: false,
			error: 'selective-commit-failed',
			message: error instanceof Error ? error.message : String(error),
		};
	}
}

/** 选择性提交 action 注册表 */
export const gitOpsSelectiveHandlers: Record<string, GitExtendedActionHandler> = {
	'git:commitSelective': selectiveCommit,
};
