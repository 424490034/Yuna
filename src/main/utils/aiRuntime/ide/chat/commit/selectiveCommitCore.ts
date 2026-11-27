/**
 * 选择性提交执行：在共享工作区中只提交草稿选中的内容。
 *
 * 提交在私有索引中构建（HEAD 树 + 文本补丁 + 冻结整体文件 blob），再以期望 HEAD 的 CAS 更新引用；
 * 提交后共享索引按提交 delta 同步，其余索引项与工作区保持不变。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { ChangeJournal, JournalAgent } from './changeJournalCore';
import { createDraft } from './selectiveDraftCore';
import type { Draft, SelectedChange } from './selectiveDraft';
import {
	findConflictPaths,
	matchesFrozenEntry,
	renderChangePatch,
	stageWholeChanges,
	syncSharedIndex,
} from './selectiveCommitPatchCore';
import { readTreeEntry } from './selectiveBlobCore';
import { readRepoIdentity, runGitText } from './selectiveRepoCore';

/** 构建私有索引到提交之间 HEAD 移动时的重试次数 */
const HEAD_RACE_ATTEMPTS = 3;

/** 提交上下文 */
export interface CommitContext {
	journal: ChangeJournal | null;
	agent: JournalAgent;
	signal?: AbortSignal;
}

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
export interface CommitOutcome {
	sha: string;
	subject: string;
	paths: string[];
	parent: string | null;
	indexNotes: string[];
	remainingDraft: Draft;
}

/** 冻结整体文件 */
type WholeChange = Extract<SelectedChange, { kind: 'whole' }>;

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

/** 运行 git 钩子；未配置时视为通过 */
async function runHook(root: string, hook: 'pre-commit' | 'commit-msg', env: NodeJS.ProcessEnv, extraArgs: string[] = []): Promise<void> {
	const result = await runGitText(root, ['hook', 'run', hook, ...extraArgs], env);
	if (!result.ok) {
		// info 仓库未配置该钩子时 git 返回 1，属正常态
		if (/cannot find a hook named/i.test(result.stderr)) {
			return;
		}
		throw new Error(`${hook} hook failed: ${result.stderr.trim() || `exit ${result.exitCode}`}`);
	}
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
	const patches: Array<{ path: string; patch: string }> = [];
	const wholeChanges: WholeChange[] = [];
	for (const change of changes) {
		if (change.kind === 'text') {
			const patch = await renderChangePatch({ root: repo.topLevel, head: draft.head, change });
			if (patch) {
				patches.push({ path: change.path, patch });
			}
		} else {
			wholeChanges.push(change);
		}
	}
	const ownCommits = request.amend
		? new Set(
				(context.journal ? await context.journal.read() : []).flatMap((record) =>
					record.type === 'commit' ? [record.sha] : [],
				),
			)
		: undefined;
	const joined = patches.map((entry) => entry.patch).join('');
	const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	const indexPath = path.join(repo.gitDir, `selective-commit-${stamp}.index`);
	const patchFile = path.join(repo.gitDir, `selective-commit-${stamp}.patch`);
	const messageFile = path.join(repo.gitDir, `selective-commit-${stamp}.msg`);
	let sha: string | undefined;
	let parent = draft.head;
	try {
		if (joined) {
			await fs.writeFile(patchFile, joined, 'utf8');
		}
		await fs.writeFile(messageFile, message, 'utf8');
		for (let attempt = 1; sha === undefined; attempt++) {
			context.signal?.throwIfAborted();
			const headResult = await runGitText(repo.topLevel, ['rev-parse', '--verify', 'HEAD']);
			const head = headResult.ok ? headResult.stdout.trim() : null;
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
			await fs.rm(indexPath, { force: true });
			const indexEnv = { GIT_INDEX_FILE: indexPath };
			if (head !== null) {
				const readTree = await runGitText(repo.topLevel, ['read-tree', head], indexEnv);
				if (!readTree.ok) {
					throw new Error(readTree.stderr || 'git read-tree failed');
				}
			}
			if (joined) {
				const applied = await runGitText(
					repo.topLevel,
					['apply', '--cached', '--whitespace=nowarn', '--binary', patchFile],
					indexEnv,
				);
				if (!applied.ok) {
					if (head === draft.head) {
						throw new Error(`Selected changes no longer apply: ${applied.stderr.trim()}`);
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
			}
			await stageWholeChanges(repo.topLevel, indexEnv, wholeChanges);
			if (request.noVerify !== true) {
				await runHook(repo.topLevel, 'pre-commit', indexEnv);
				await runHook(repo.topLevel, 'commit-msg', {}, ['--', messageFile]);
			}
			const tree = await runGitText(repo.topLevel, ['write-tree'], indexEnv);
			if (!tree.ok) {
				throw new Error(tree.stderr || 'git write-tree failed');
			}
			const commitArgs = ['commit-tree', tree.stdout.trim()];
			let amendParent: string | null = null;
			if (request.amend && head !== null) {
				const previous = await runGitText(repo.topLevel, ['rev-parse', `${head}^`]);
				if (!previous.ok) {
					throw new Error('Cannot amend the first commit.');
				}
				amendParent = previous.stdout.trim();
				commitArgs.push('-p', amendParent);
			} else if (head !== null) {
				commitArgs.push('-p', head);
			}
			commitArgs.push('-F', messageFile);
			const commit = await runGitText(repo.topLevel, commitArgs);
			if (!commit.ok) {
				throw new Error(commit.stderr || 'git commit-tree failed');
			}
			const candidate = commit.stdout.trim();
			// info CAS 断言当前 HEAD 未变；首次提交期望引用不存在（全零）
			const zero = '0'.repeat(40);
			const update = await runGitText(repo.topLevel, ['update-ref', 'HEAD', candidate, head ?? zero]);
			if (update.ok) {
				sha = candidate;
				parent = request.amend ? amendParent : head;
				break;
			}
			if (attempt >= HEAD_RACE_ATTEMPTS) {
				throw new Error(`Failed to update HEAD: ${update.stderr.trim()}`);
			}
		}
	} finally {
		await fs.rm(indexPath, { force: true });
		await fs.rm(patchFile, { force: true });
		await fs.rm(messageFile, { force: true });
	}
	const indexNotes = await syncSharedIndex({ root: repo.topLevel, gitDir: repo.gitDir, sha, parent });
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
