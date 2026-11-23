/**
 * 选择性提交 action：只提交目标代理产出的改动，保留用户与其他代理的工作。
 *
 * 入参为单个选项对象；`mode: 'draft'` 仅返回预选摘要，缺省直接提交。
 * `only`/`take`/`drop` 可显式调整路径与行选择，覆盖二进制等无行归属的整文件改动。
 * 编辑日志按 threadId 读取，外部仓库由 gitRpc 层按 options.repo 选择目标。
 */

import { argAt, asString, type GitActionArgs, type GitActionContext } from './gitActionKit';
import type { GitExtendedActionHandler } from './gitOpsRegistry';
import type { IdeGitRpcResp } from './gitRpc';
import { journalForThread } from '../../../aiRuntime/ide/chat/commit/changeJournalService';
import type { Draft } from '../../../aiRuntime/ide/chat/commit/selectiveDraft';
import { createDraft, type ScopeSpec } from '../../../aiRuntime/ide/chat/commit/selectiveDraftCore';
import { commitSelection, type CommitRequest } from '../../../aiRuntime/ide/chat/commit/selectiveCommitCore';
import { renderDraftPreview } from '../../../aiRuntime/ide/chat/commit/selectiveDraftPreviewCore';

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

/** 解析路径列表：字符串或字符串数组，忽略空白项 */
function parsePathList(value: unknown): string[] {
	if (typeof value === 'string') {
		const trimmed = value.trim();
		return trimmed ? [trimmed] : [];
	}
	if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
		return (value as string[]).map((item) => item.trim()).filter(Boolean);
	}
	return [];
}

/** 应用显式路径选择：only 收敛路径，再按 take/drop 调整选择 */
function applySelection(draft: Draft, options: Record<string, unknown>): void {
	const only = parsePathList(options.only);
	if (only.length > 0) {
		draft.only(only);
	}
	for (const target of parsePathList(options.take)) {
		draft.take({ path: target });
	}
	for (const target of parsePathList(options.drop)) {
		draft.drop({ path: target });
	}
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
		applySelection(draft, options);
		const mode = asString(options.mode);
		if (mode === 'draft' || mode === 'preview') {
			const selected = draft.selection().map((change) => change.path);
			const base = {
				ok: true,
				mode,
				head: draft.head,
				branch: draft.branch ?? '',
				paths: draft.paths,
				selected,
				summary: draft.summary(),
			};
			if (mode === 'draft') {
				return base;
			}
			const columns = typeof options.columns === 'number' && options.columns >= 0 ? options.columns : 0;
			const preview = await renderDraftPreview({ draft, columns });
			return { ...base, diff: preview.diff };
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
