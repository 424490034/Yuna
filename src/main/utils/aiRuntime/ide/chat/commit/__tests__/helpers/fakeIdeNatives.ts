/**
 * 原生 Git 引擎测试替身：在模块边界用真实 git 命令模拟对账提交语义，
 * 供流程夹具验证私有索引、HEAD CAS、hooks 与共享索引安装；真实原生用例单独覆盖。
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type {
	PiApplyOptions,
	PiBlobChange,
	PiCommitOptions,
	IdeNativesModule,
	PiReconciledCommit,
	PiVcsOperation,
	PiVcsRepo,
} from '../../ideNativesVcs';

/** 固定提交身份 */
const FIXED_ENV: Readonly<Record<string, string>> = {
	GIT_AUTHOR_NAME: 'Fixture',
	GIT_AUTHOR_EMAIL: 'fixture@example.com',
	GIT_COMMITTER_NAME: 'Fixture',
	GIT_COMMITTER_EMAIL: 'fixture@example.com',
	GIT_CONFIG_NOSYSTEM: '1',
};

/** git 命令结果 */
interface GitRun {
	status: number | null;
	stdout: string;
	stderr: string;
}

/** 执行 git 命令 */
function runGit(root: string, args: readonly string[], env: NodeJS.ProcessEnv = {}, input?: string): GitRun {
	const result = spawnSync('git', ['-C', root, ...args], {
		env: { ...process.env, ...FIXED_ENV, ...env },
		encoding: 'utf8',
		input,
		maxBuffer: 64 * 1024 * 1024,
		windowsHide: true,
	});
	return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** 执行 git 命令，失败即抛原生形态错误 */
function runGitOk(root: string, args: readonly string[], env: NodeJS.ProcessEnv = {}, input?: string): string {
	const result = runGit(root, args, env, input);
	if (result.status !== 0) {
		throw vcsError('Cli', result.stderr.trim() || `git ${args[0]} failed`);
	}
	return result.stdout;
}

/** 构造原生形态的 VcsError */
function vcsError(code: string, message: string, stdout = '', stderr = ''): Error {
	const error = new Error(message);
	Object.assign(error, { name: 'VcsError', code, stdout, stderr });
	return error;
}

/** 读取 git 目录 */
function gitDirOf(root: string): string {
	return runGitOk(root, ['rev-parse', '--absolute-git-dir']).trim();
}

/** 探测进行中的操作 */
function detectOperation(root: string): PiVcsOperation | null {
	const gitDir = gitDirOf(root);
	if (fs.existsSync(path.join(gitDir, 'MERGE_HEAD'))) return 'merge';
	if (fs.existsSync(path.join(gitDir, 'CHERRY_PICK_HEAD'))) return 'cherry-pick';
	if (fs.existsSync(path.join(gitDir, 'REVERT_HEAD'))) return 'revert';
	if (fs.existsSync(path.join(gitDir, 'rebase-merge')) || fs.existsSync(path.join(gitDir, 'rebase-apply'))) {
		return fs.existsSync(path.join(gitDir, 'rebase-apply', 'applying')) ? 'am' : 'rebase';
	}
	return runGit(root, ['ls-files', '-u']).stdout.trim() ? 'unmerged-index' : null;
}

/** 用 mktree 写入树对象 */
function mktree(root: string, entries: readonly string[]): string {
	const input = entries.map((entry) => `${entry}\0`).join('');
	return runGitOk(root, ['mktree', '-z'], {}, input).trim();
}

/** 为单一路径构建嵌套树；blob 为空时返回空树 */
function nestedTree(root: string, rel: string, blob: { mode: string; id: string } | null): string {
	if (!blob) return mktree(root, []);
	const parts = rel.split('/');
	let tree = mktree(root, [`${blob.mode} blob ${blob.id}\t${parts[parts.length - 1]}`]);
	for (let index = parts.length - 2; index >= 0; index--) {
		tree = mktree(root, [`040000 tree ${tree}\t${parts[index]}`]);
	}
	return tree;
}

/** 渲染两个树对象之间的补丁 */
function diffTrees(root: string, oldTree: string, newTree: string, forceBinary = false): string {
	if (oldTree === newTree) return '';
	const attrs = forceBinary ? writeBinaryAttrs(root) : null;
	const args = attrs
		? ['-c', 'core.quotepath=false', '-c', `core.attributesFile=${attrs.replace(/\\/g, '/')}`, 'diff-tree', '-r', '-p', '--binary', '--no-color', oldTree, newTree]
		: ['-c', 'core.quotepath=false', 'diff-tree', '-r', '-p', '--binary', '--no-color', oldTree, newTree];
	return runGitOk(root, args);
}

/** 写入临时属性文件，强制按二进制生成补丁（仅测试替身使用） */
function writeBinaryAttrs(root: string): string {
	const file = path.join(gitDirOf(root), 'fake-diff-attrs');
	fs.writeFileSync(file, '* binary\n', 'utf8');
	return file;
}

/** 按 diff --git 边界拆分选择补丁 */
function splitPatches(selection: string): string[] {
	return selection
		.split(/(?=^diff --git )/m)
		.map((part) => part.trimStart())
		.filter(Boolean);
}

/** 从补丁片段提取路径 */
function patchPath(patch: string): string {
	const match = /^diff --git a\/(.+) b\/(.+)$/m.exec(patch);
	return match ? match[2] : 'selection';
}

/** 把选择补丁应用到临时共享索引，返回保留他人暂存的说明 */
function reconcileSelection(root: string, tempIndex: string, selection: string): string[] {
	const notes: string[] = [];
	for (const patch of splitPatches(selection)) {
		const applied = runGit(root, ['apply', '--cached', '--whitespace=nowarn', '--binary', '-'], { GIT_INDEX_FILE: tempIndex }, patch);
		if (applied.status === 0) continue;
		const reversed = runGit(
			root,
			['apply', '--cached', '--reverse', '--check', '--binary', '-'],
			{ GIT_INDEX_FILE: tempIndex },
			patch,
		);
		if (reversed.status === 0) continue;
		notes.push(`${patchPath(patch)}: its shared-index entry holds someone else's staged changes and was left as is.`);
	}
	return notes;
}

/** 运行提交钩子 */
function runHook(root: string, hook: string, env: NodeJS.ProcessEnv, extraArgs: string[] = []): void {
	const result = runGit(root, ['hook', 'run', hook, ...extraArgs], env);
	if (result.status === 0) return;
	if (/cannot find a hook named/i.test(result.stderr)) return;
	throw vcsError('Cli', `${hook} hook failed: ${result.stderr.trim() || `exit ${result.status}`}`);
}

/** 写入共享索引；锁冲突转为可读错误 */
function installSharedIndex(gitDir: string, tempIndex: string): void {
	fs.copyFileSync(tempIndex, path.join(gitDir, 'index'));
	fs.rmSync(tempIndex, { force: true });
}

/** 提交并对账 */
async function commitReconciled(
	root: string,
	message: string,
	options: PiCommitOptions,
	selection: string,
): Promise<PiReconciledCommit> {
	const gitDir = gitDirOf(root);
	const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	const messageFile = path.join(gitDir, `fake-commit-${stamp}.msg`);
	const tempIndex = path.join(gitDir, `fake-shared-${stamp}.index`);
	const lockFile = path.join(gitDir, 'index.lock');
	fs.writeFileSync(messageFile, message, 'utf8');
	try {
		const selectedTree = runGitOk(root, ['write-tree'], { GIT_INDEX_FILE: options.indexPath }).trim();
		if (!options.noVerify) {
			const indexEnv = { GIT_INDEX_FILE: options.indexPath };
			runHook(root, 'pre-commit', indexEnv);
			runHook(root, 'commit-msg', {}, ['--', messageFile]);
		}
		const tree = runGitOk(root, ['write-tree'], { GIT_INDEX_FILE: options.indexPath }).trim();
		const hookPatch = diffTrees(root, selectedTree, tree);
		const head = runGit(root, ['rev-parse', '--verify', 'HEAD']);
		const current = head.status === 0 ? head.stdout.trim() : null;
		if (options.expectedHead !== undefined && current !== options.expectedHead) {
			throw vcsError('HeadMoved', `HEAD moved from ${options.expectedHead} to ${current ?? '(none)'}`);
		}
		let parentArgs: string[] = [];
		if (options.amend) {
			if (current === null) throw vcsError('Cli', 'cannot amend an unborn HEAD');
			parentArgs = ['-p', runGitOk(root, ['rev-parse', `${current}^`]).trim()];
		} else if (current !== null) {
			parentArgs = ['-p', current];
		}
		const candidate = runGitOk(root, ['commit-tree', tree, ...parentArgs, '-F', messageFile]).trim();
		let lockHandle: number | undefined;
		try {
			try {
				lockHandle = fs.openSync(lockFile, 'wx');
			} catch {
				throw vcsError('Io', 'Unable to create index.lock: File exists', '', 'fatal: Unable to create index.lock: File exists');
			}
			const sharedIndex = path.join(gitDir, 'index');
			if (fs.existsSync(sharedIndex)) fs.copyFileSync(sharedIndex, tempIndex);
			else runGitOk(root, ['read-tree', '--empty'], { GIT_INDEX_FILE: tempIndex });
			const notes = reconcileSelection(root, tempIndex, selection);
			if (hookPatch) notes.push(...reconcileSelection(root, tempIndex, hookPatch));
			const zero = '0'.repeat(40);
			const update = runGit(root, ['update-ref', 'HEAD', candidate, options.expectedHead ?? zero]);
			if (update.status !== 0) {
				throw vcsError('HeadMoved', update.stderr.trim() || 'HEAD moved');
			}
			installSharedIndex(gitDir, tempIndex);
			return { sha: candidate, indexNotes: notes };
		} finally {
			if (lockHandle !== undefined) {
				fs.closeSync(lockHandle);
				fs.rmSync(lockFile, { force: true });
			}
			fs.rmSync(tempIndex, { force: true });
		}
	} finally {
		fs.rmSync(messageFile, { force: true });
	}
}

/** 创建原生仓库替身 */
function createRepo(root: string): PiVcsRepo {
	return {
		operationKind: async () => detectOperation(root),
		readTreeKeepingSparse: async (treeish, indexPath) => {
			const result = runGit(root, ['read-tree', treeish], { GIT_INDEX_FILE: indexPath });
			if (result.status !== 0) throw vcsError('Cli', result.stderr.trim() || 'git read-tree failed');
		},
		applyPatch: async (patch, options: PiApplyOptions) => {
			const env = options.indexPath ? { GIT_INDEX_FILE: options.indexPath } : {};
			const result = runGit(root, ['apply', '--cached', '--whitespace=nowarn', '--binary', '-'], env, patch);
			if (result.status !== 0) throw vcsError('PatchFailed', result.stderr.trim() || 'patch failed');
		},
		diffBlobs: async (change: PiBlobChange, binary?: boolean) => {
			const before = change.oldId && change.oldMode ? { id: change.oldId, mode: change.oldMode } : null;
			const after = change.newId && change.newMode ? { id: change.newId, mode: change.newMode } : null;
			return diffTrees(root, nestedTree(root, change.path, before), nestedTree(root, change.path, after), binary === true);
		},
		commitReconciled: async (message, options, selection) => commitReconciled(root, message, options, selection),
	};
}

/** 创建原生模块替身 */
export function createFakeIdeNativesModule(): IdeNativesModule {
	return {
		vcsGitDiscover: (dir) => {
			const top = runGit(dir, ['rev-parse', '--show-toplevel']);
			return top.status === 0 ? createRepo(top.stdout.trim()) : null;
		},
	};
}
