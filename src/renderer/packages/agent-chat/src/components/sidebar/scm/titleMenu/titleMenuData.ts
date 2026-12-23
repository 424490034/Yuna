/**
 * SCM 标题动作菜单数据：按选择器种类加载本地分支、远端分支、标签、远程与工作树。
 */

import type { TFunction } from '../../../../i18n';
import type {
	ScmBranchListRaw,
	ScmRemoteBranchListRaw,
	ScmRemoteListRaw,
	ScmTagListRaw,
	ScmTitlePickerKind,
	ScmTitlePickerOption,
	ScmWorktreeListRaw,
} from './titleMenuTypes';
import { encodeRemoteTagTarget } from './titleMenuUtils';

/** shell 调用入口（仅依赖 invoke，便于测试注入） */
export interface ScmTitleShell {
	/** 调用主进程通道 */
	invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** 选择器标题映射 */
const PICKER_TITLE_KEYS: Record<ScmTitlePickerKind, string> = {
	merge: 'scm.action.mergeBranch',
	rebase: 'scm.action.rebaseBranch',
	checkout: 'scm.action.checkoutBranch',
	// 检出（分离 HEAD）：选择器标题复用检出分支文案
	checkoutDetached: 'scm.action.checkoutBranch',
	// 从…创建分支：第一步选择起点引用
	branchFrom: 'scm.action.createBranchFrom',
	deleteBranch: 'scm.deleteBranch',
	rename: 'scm.renameBranch',
	deleteRemoteBranch: 'scm.action.deleteRemoteBranch',
	deleteTag: 'scm.deleteTag',
	deleteRemoteTag: 'scm.deleteRemoteTag',
	openWorktree: 'scm.openWorktree',
	deleteWorktree: 'scm.deleteWorktree',
	removeRemote: 'scm.removeRemote',
	pullFrom: 'scm.action.pullFrom',
	// 拉取（变基）：标题复用拉取（变基）动作文案
	pullFromRebase: 'scm.action.pullRebase',
	pushTo: 'scm.action.pushTo',
	// 强制推送第一步标题：选择远端
	pushToForce: 'scm.action.forcePush',
	// 推送第二步标题（键由 i18n 侧补充，缺失时回退键名）
	pushToBranch: 'scm.action.pushToBranch',
	// 强制推送第二步标题：选择待强制覆盖的分支
	pushToBranchForce: 'scm.action.pushToBranch',
	// 关闭存储库标题：选择待关闭的参考根
	closeRepository: 'scm.action.closeRepository',
	// 关闭其他存储库标题：选择保留的参考根
	closeOtherRepositories: 'scm.action.closeOtherRepositories',
};

/** 读取本地分支（成功返回列表，失败返回空列表） */
async function readLocalBranches(
	shell: ScmTitleShell,
	rootKey: string,
): Promise<Array<{ name: string; current: boolean; hash: string }>> {
	const raw = (await shell.invoke('git:listBranchesDetailed', rootKey)) as ScmBranchListRaw | null;
	return (raw?.branches ?? [])
		.filter((row) => Boolean(row.name))
		.map((row) => ({ name: row.name ?? '', current: row.current === true, hash: row.hash ?? '' }));
}

/** 读取远端分支（成功返回完整引用名） */
async function readRemoteBranches(
	shell: ScmTitleShell,
	rootKey: string,
): Promise<Array<{ ref: string; remote: string; hash: string }>> {
	const raw = (await shell.invoke('git:listRemoteBranches', rootKey)) as ScmRemoteBranchListRaw | null;
	return (raw?.branches ?? [])
		.filter((row) => Boolean(row.name) && String(row.name).includes('/') && !row.name?.includes('->'))
		.map((row) => ({
			ref: row.name ?? '',
			remote: row.remote ?? (row.name ?? '').split('/')[0] ?? '',
			hash: row.hash ?? '',
		}));
}

/** 读取标签名列表 */
async function readTags(shell: ScmTitleShell, rootKey: string): Promise<Array<{ name: string; hash: string }>> {
	const raw = (await shell.invoke('git:listTags', rootKey)) as ScmTagListRaw | null;
	return (raw?.tags ?? [])
		.map((row) => ({ name: row.name ?? '', hash: row.hash ?? '' }))
		.filter((row) => Boolean(row.name));
}

/** 读取远程名列表 */
async function readRemotes(shell: ScmTitleShell, rootKey: string): Promise<string[]> {
	const raw = (await shell.invoke('git:listRemotes', rootKey)) as ScmRemoteListRaw | null;
	return (raw?.remotes ?? []).map((row) => row.name ?? '').filter(Boolean);
}

/** 读取工作树列表 */
async function readWorktrees(shell: ScmTitleShell, rootKey: string): Promise<Array<{ path: string; branch: string }>> {
	const raw = (await shell.invoke('git:worktreeList', rootKey)) as ScmWorktreeListRaw | null;
	return (raw?.worktrees ?? [])
		.filter((row) => Boolean(row.path))
		.map((row) => ({ path: row.path ?? '', branch: row.branch ?? row.head ?? '' }));
}

/** 本地分支选项（可排除当前分支） */
function localOptions(
	rows: Array<{ name: string; current: boolean; hash: string }>,
	excludeCurrent: boolean,
): ScmTitlePickerOption[] {
	return rows
		.filter((row) => !excludeCurrent || !row.current)
		.map((row) => ({ value: row.name, label: row.name, description: row.current ? 'HEAD' : undefined, hash: row.hash }));
}

/** 远端分支选项 */
function remoteOptions(rows: Array<{ ref: string; remote: string; hash: string }>): ScmTitlePickerOption[] {
	return rows.map((row) => ({ value: row.ref, label: row.ref, description: row.remote, hash: row.hash }));
}

/** 获取选择器弹窗标题 */
export function getScmTitlePickerTitle(kind: ScmTitlePickerKind, t: TFunction): string {
	return t(PICKER_TITLE_KEYS[kind]);
}

/** 按种类加载选择器候选项 */
export async function loadScmTitlePickerOptions(input: {
	/** shell 调用入口 */
	shell: ScmTitleShell;
	/** 目标仓库根 */
	rootKey: string;
	/** 选择器种类 */
	kind: ScmTitlePickerKind;
	/** 参考根清单（关闭存储库类选择器数据源；缺省为空） */
	referenceRoots?: Array<{ rootKey: string; name: string }>;
}): Promise<ScmTitlePickerOption[]> {
	const { shell, rootKey, kind, referenceRoots = [] } = input;
	switch (kind) {
		case 'merge':
		case 'rebase':
			return localOptions(await readLocalBranches(shell, rootKey), true).concat(
				remoteOptions(await readRemoteBranches(shell, rootKey)),
			);
		case 'checkout':
			return localOptions(await readLocalBranches(shell, rootKey), false).concat(
				remoteOptions(await readRemoteBranches(shell, rootKey)),
			);
		// 检出（分离 HEAD）：候选值直接携带提交哈希，选定后按哈希分离检出
		case 'checkoutDetached':
			return localOptions(await readLocalBranches(shell, rootKey), false)
				.concat(remoteOptions(await readRemoteBranches(shell, rootKey)))
				.filter((option) => Boolean(option.hash))
				.map((option) => ({ value: option.hash ?? '', label: option.label, description: option.description }));
		// 从…创建分支：本地分支+远端分支+标签，统一带提交哈希供建分支起点
		case 'branchFrom': {
			const [locals, remotes, tags] = await Promise.all([
				readLocalBranches(shell, rootKey),
				readRemoteBranches(shell, rootKey),
				readTags(shell, rootKey),
			]);
			return [
				...locals.map((row) => ({
					value: row.hash,
					label: row.name,
					description: row.current ? 'HEAD' : undefined,
					hash: row.hash,
				})),
				...remotes.map((row) => ({
					value: row.hash,
					label: row.ref,
					description: row.remote,
					hash: row.hash,
				})),
				...tags.map((row) => ({
					value: row.hash,
					label: `tags/${row.name}`,
					description: row.name,
					hash: row.hash,
				})),
			];
		}
		case 'rename':
		case 'deleteBranch':
			return localOptions(await readLocalBranches(shell, rootKey), true);
		case 'deleteRemoteBranch':
			return remoteOptions(await readRemoteBranches(shell, rootKey));
		case 'deleteTag':
			return (await readTags(shell, rootKey)).map((tag) => ({ value: tag.name, label: tag.name }));
		case 'deleteRemoteTag': {
			const [tags, remotes] = await Promise.all([readTags(shell, rootKey), readRemotes(shell, rootKey)]);
			return remotes.flatMap((remote) =>
				tags.map((tag) => ({
					value: encodeRemoteTagTarget(remote, tag.name),
					label: `${remote}/${tag.name}`,
					description: tag.name,
				})),
			);
		}
		case 'openWorktree':
		case 'deleteWorktree':
			return (await readWorktrees(shell, rootKey)).map((row) => ({
				value: row.path,
				label: row.path,
				description: row.branch,
			}));
		case 'removeRemote':
			return (await readRemotes(shell, rootKey)).map((name) => ({ value: name, label: name }));
		case 'pullFrom':
		case 'pullFromRebase':
			return remoteOptions(await readRemoteBranches(shell, rootKey));
		case 'pushTo':
		case 'pushToForce':
			return (await readRemotes(shell, rootKey)).map((name) => ({ value: name, label: name }));
		// 推送第二步：列出本地分支（含当前分支）供选择
		case 'pushToBranch':
		case 'pushToBranchForce':
			return localOptions(await readLocalBranches(shell, rootKey), false);
		// 关闭存储库类：候选来自工作区参考根清单（同步数据，不走 git 通道）
		case 'closeRepository':
		case 'closeOtherRepositories':
			return referenceRoots.map((root) => ({ value: root.rootKey, label: root.name }));
		default:
			return [];
	}
}
