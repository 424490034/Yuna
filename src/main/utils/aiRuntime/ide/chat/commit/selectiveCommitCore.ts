/**
 * 选择性提交执行：在共享工作区中只提交草稿选中的内容。
 *
 * 私有索引由原生引擎按 HEAD 树（保留 sparse 排除）加补丁构建，再由一次对账提交完成
 * hooks、HEAD CAS 与共享索引安装；整体文件通过原生 blob 差异生成可应用补丁。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { ChangeJournal, JournalAgent } from './changeJournalCore';
import { createDraft } from './selectiveDraftCore';
import type { Draft, SelectedChange } from './selectiveDraft';
import { findConflictPaths, matchesFrozenEntry, renderChangePatch } from './selectiveCommitPatchCore';
import { readTreeEntry } from './selectiveBlobCore';
import { readRepoIdentity, runGitText } from './selectiveRepoCore';
import { isPiNativesError, loadPiNatives, openPiVcsRepo, type PiVcsOperation, type PiVcsRepo } from './piNativesVcs';

/** 构建私有索引到提交之间 HEAD 移动时的重试次数 */
const HEAD_RACE_ATTEMPTS = 3;

/** 提交上下文 */
export interface CommitContext { journal: ChangeJournal | null; agent: JournalAgent; signal?: AbortSignal; }
/** 提交请求 */
export interface CommitRequest {
	subject: string;
	body?: string | readonly string[];
	fixes?: number | string | ReadonlyArray<number | string>;
	/** 替换 HEAD；仅允许本会话选择性提交产生的 HEAD */
	amend?: boolean;
	/** 跳过 pre-commit 与 commit-msg 钩子 */
	noVerify?: boolean;
}
/** 提交结果 */
export interface CommitOutcome { sha: string; subject: string; paths: string[]; parent: string | null; indexNotes: string[]; remainingDraft: Draft; }
/** 冻结整体文件 */
type WholeChange = Extract<SelectedChange, { kind: 'whole' }>;
/** 待提交补丁 */
interface PathPatch { path: string; patch: string; }
/** 组装提交信息：单行主题 + 空行 + 正文 + Fixes 尾注 */
export function composeMessage(request: CommitRequest): string {
	const subject = request.subject.trim();
	if (!subject) {
		throw new Error('Commit subject is empty.');
	}
	if (subject.includes('\n')) {
		throw new Error('Commit subject must be one line; put details in `body`.');
	}
	const body = (typeof request.body === 'string' ? request.body : (request.body ?? []).join('\n')).trim();
	const references =
		request.fixes === undefined ? [] : Array.isArray(request.fixes) ? request.fixes : [request.fixes];
	const fixes = references.map(
		(reference) => `Fixes ${/^\d+$/.test(String(reference)) ? `#${reference}` : reference}`,
	);
	return `${[subject, body, fixes.join('\n')].filter(Boolean).join('\n\n')}\n`;
}
/** 提交短 id 展示 */
function shortSha(sha: string | null): string {
	return sha?.slice(0, 10) ?? '(no commits yet)';
}
/** 拒绝进行中的 Git 操作 */
function rejectOperation(operation: PiVcsOperation): void {
	if (operation === 'unmerged-index') {
		throw new Error('The index has unresolved conflicts; resolve them before using commit().');
	}
	const label = operation === 'am' ? 'git am' : operation;
	throw new Error(
		`A ${label} is in progress; finish or abort it before using commit(). Use plain \`git commit\` for commits within that operation.`,
	);
}
/** 当前 HEAD 的提交 id；未出生时返回 null */
async function readHead(root: string): Promise<string | null> {
	const result = await runGitText(root, ['rev-parse', '--verify', 'HEAD']);
	return result.ok ? result.stdout.trim() : null;
}
/** 读取 amend 目标的父提交 */
async function readAmendParent(root: string, head: string | null): Promise<string> {
	if (head === null) {
		throw new Error('Cannot amend the first commit.');
	}
	const previous = await runGitText(root, ['rev-parse', `${head}^`]);
	if (!previous.ok) {
		throw new Error('Cannot amend the first commit.');
	}
	return previous.stdout.trim();
}
/** 收集选中改动的补丁；整体文件用原生 blob 差异生成 */
async function buildPatches(input: {
	root: string;
	head: string | null;
	changes: readonly SelectedChange[];
	repo: PiVcsRepo;
	signal?: AbortSignal;
}): Promise<{ patches: PathPatch[]; wholeChanges: WholeChange[] }> {
	const patches: PathPatch[] = [];
	const wholeChanges: WholeChange[] = [];
	for (const change of input.changes) {
		if (change.kind === 'text') {
			const patch = await renderChangePatch({ root: input.root, head: input.head, change });
			if (patch) patches.push({ path: change.path, patch });
			continue;
		}
		wholeChanges.push(change);
		const patch = await input.repo.diffBlobs(
			{
				path: change.path,
				oldId: change.before?.id,
				newId: change.after?.id,
				oldMode: change.before?.mode,
				newMode: change.after?.mode,
			},
			true,
			input.signal,
		);
		if (patch) patches.push({ path: change.path, patch });
	}
	return { patches, wholeChanges };
}
/** 提交草稿选中内容 */
export async function commitSelection(
	draft: Draft,
	request: CommitRequest,
	context: CommitContext,
): Promise<CommitOutcome> {
	const message = composeMessage(request);
	const changes = draft.selection();
	if (changes.length === 0) {
		throw new Error('Nothing selected; use take() first.');
	}
	const repo = await readRepoIdentity(draft.root);
	if (!repo) {
		throw new Error(`Not inside a git repository: ${draft.root}`);
	}
	const nativeRepo = await openPiVcsRepo(repo.topLevel);
	if (!nativeRepo) {
		throw new Error(`Not inside a git repository: ${repo.topLevel}`);
	}
	const operation = await nativeRepo.operationKind(context.signal);
	if (operation) {
		rejectOperation(operation);
	}
	const { patches, wholeChanges } = await buildPatches({
		root: repo.topLevel,
		head: draft.head,
		changes,
		repo: nativeRepo,
		signal: context.signal,
	});
	if (patches.length === 0) {
		throw new Error('The selection matches HEAD; nothing to commit.');
	}
	const natives = await loadPiNatives();
	// info 使用原生拼包保证二进制/文件头边界正确，缺失时按换行边界回退
	const joined = natives.vcsJoinPatches
		? natives.vcsJoinPatches(patches.map((entry) => entry.patch))
		: patches.map((entry) => (entry.patch.endsWith('\n') ? entry.patch : `${entry.patch}\n`)).join('');
	const ownCommits = request.amend
		? new Set(
				(context.journal ? await context.journal.read() : []).flatMap((record) =>
					record.type === 'commit' ? [record.sha] : [],
				),
			)
		: undefined;
	const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	const indexPath = path.join(repo.gitDir, `selective-commit-${stamp}.index`);
	let sha: string | undefined;
	let parent = draft.head;
	let indexNotes: string[] = [];
	try {
		for (let attempt = 1; sha === undefined; attempt++) {
			context.signal?.throwIfAborted();
			const head = await readHead(repo.topLevel);
			if (ownCommits && (head === null || !ownCommits.has(head))) {
				throw new Error('HEAD was not made by this session’s selective commit flow; refusing to amend it.');
			}
			if (head !== draft.head) {
				const blocked: string[] = [];
				for (const change of wholeChanges) {
					const entry = head === null ? null : await readTreeEntry(repo.topLevel, head, change.path);
					if (!matchesFrozenEntry(entry, change.before)) {
						blocked.push(change.path);
					}
				}
				if (blocked.length > 0) {
					throw new Error(
						`HEAD moved from ${shortSha(draft.head)} to ${shortSha(head)}, which changed ${blocked.join(
							', ',
						)}; build a new draft.`,
					);
				}
			}
			const amendParent = request.amend ? await readAmendParent(repo.topLevel, head) : null;
			await fs.rm(indexPath, { force: true });
			if (head !== null) {
				await nativeRepo.readTreeKeepingSparse(head, indexPath, context.signal);
			}
			try {
				await nativeRepo.applyPatch(joined, { cached: true, indexPath }, context.signal);
			} catch (error) {
				if (head === draft.head) {
					throw error;
				}
				const blocked =
					head === null
						? []
						: await findConflictPaths({ root: repo.topLevel, gitDir: repo.gitDir, head, patches });
				throw new Error(
					`HEAD moved from ${shortSha(draft.head)} to ${shortSha(head)}, which conflicts with ${
						blocked.join(', ') || 'the selected changes'
					}; build a new draft.`,
				);
			}
			try {
				const reconciled = await nativeRepo.commitReconciled(
					message,
					{
						indexPath,
						expectedHead: head ?? undefined,
						amend: request.amend ?? false,
						noVerify: request.noVerify ?? false,
					},
					joined,
					context.signal,
				);
				sha = reconciled.sha;
				indexNotes = reconciled.indexNotes;
				parent = request.amend ? amendParent : head;
			} catch (error) {
				if (isPiNativesError(error, 'HeadMoved') && attempt < HEAD_RACE_ATTEMPTS) {
					continue;
				}
				throw error;
			}
		}
	} finally {
		await fs.rm(indexPath, { force: true });
	}
	if (sha === undefined) {
		throw new Error('Failed to publish the selective commit.');
	}
	const selectedPaths = changes.map((change) => change.path);
	await context.journal?.recordCommit({
		agent: context.agent.agent,
		...(context.agent.parent !== undefined ? { parent: context.agent.parent } : {}),
		sha,
		paths: selectedPaths,
	});
	const remainingDraft = await createDraft({
		cwd: repo.topLevel,
		journal: context.journal,
		caller: context.agent.agent,
		agents: [...draft.scope],
	});
	return { sha, subject: message.split('\n', 1)[0], paths: selectedPaths, parent, indexNotes, remainingDraft };
}
