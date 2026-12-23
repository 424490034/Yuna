/**
 * 存储库工件数据 — 按仓库延迟加载分支、远端分支、标签、储藏与工作树。
 *
 * 仅由调用方触发 refresh（展开仓库或手动刷新），不做轮询。
 */

import { useCallback, useRef, useState } from 'react';
import {
	buildRepositoryArtifactGroups,
	isNotRepositoryError,
	type GitBranchListResult,
	type GitRemoteBranchListResult,
	type GitStashListResult,
	type GitTagListResult,
	type GitWorktreeListResult,
} from './artifactGroups';
import type {
	ScmRepositoriesByRoot,
	ScmRepositoriesErrorByRoot,
	ScmRepositoriesLoadingByRoot,
	ScmRepositoriesRepoInput,
	ScmRepositoryArtifactGroup,
} from './types';

/** 最小 shell 调用接口（仅依赖 invoke，便于测试注入） */
export interface ScmRepositoriesShellInvoker {
	invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** hook 返回结果 */
export interface ScmRepositoriesDataResult {
	/** 每个仓库的工件分组 */
	byRoot: ScmRepositoriesByRoot;
	/** 每个仓库的加载态 */
	loadingByRoot: ScmRepositoriesLoadingByRoot;
	/** 每个仓库的错误态 */
	errorByRoot: ScmRepositoriesErrorByRoot;
	/** 刷新指定仓库；缺省刷新全部可加载仓库 */
	refresh(rootKey?: string): Promise<void>;
}

/** 读取单个通道结果（非对象响应回退为 null） */
async function readChannel<T>(
	shell: ScmRepositoriesShellInvoker,
	channel: string,
	rootKey: string,
): Promise<T | null> {
	const raw = await shell.invoke(channel, rootKey);
	if (!raw || typeof raw !== 'object') {
		return null;
	}
	return raw as T;
}

/** 存储库工件数据 hook */
export function useScmRepositoriesData(
	shell: ScmRepositoriesShellInvoker | null | undefined,
	repos: readonly ScmRepositoriesRepoInput[],
): ScmRepositoriesDataResult {
	// 每个仓库的工件分组
	const [byRoot, setByRoot] = useState<Record<string, ScmRepositoryArtifactGroup[]>>({});
	// 每个仓库的加载态
	const [loadingByRoot, setLoadingByRoot] = useState<Record<string, boolean>>({});
	// 每个仓库的错误态
	const [errorByRoot, setErrorByRoot] = useState<Record<string, string | null>>({});
	// 每个仓库最近一次请求序号（忽略过期响应）
	const requestSeqRef = useRef<Record<string, number>>({});

	/** 加载单个仓库的全部工件 */
	const loadRoot = useCallback(
		async (rootKey: string) => {
			if (!shell || !rootKey) {
				return;
			}
			const seq = (requestSeqRef.current[rootKey] ?? 0) + 1;
			requestSeqRef.current[rootKey] = seq;
			setLoadingByRoot((prev) => ({ ...prev, [rootKey]: true }));
			setErrorByRoot((prev) => ({ ...prev, [rootKey]: null }));
			try {
				const [branches, remoteBranches, tags, stashes, worktrees] = await Promise.all([
					readChannel<GitBranchListResult>(shell, 'git:listBranchesDetailed', rootKey),
					readChannel<GitRemoteBranchListResult>(shell, 'git:listRemoteBranches', rootKey),
					readChannel<GitTagListResult>(shell, 'git:listTags', rootKey),
					readChannel<GitStashListResult>(shell, 'git:stashList', rootKey),
					readChannel<GitWorktreeListResult>(shell, 'git:worktreeList', rootKey),
				]);
				if (requestSeqRef.current[rootKey] !== seq) {
					return;
				}
				// 非 git 仓库：静默跳过，不展示错误
				if (branches?.ok === false && isNotRepositoryError(branches.error)) {
					setByRoot((prev) => ({ ...prev, [rootKey]: [] }));
					setErrorByRoot((prev) => ({ ...prev, [rootKey]: null }));
					return;
				}
				const failed = [branches, remoteBranches, tags, stashes, worktrees].find(
					(result) => result?.ok === false,
				);
				setByRoot((prev) => ({
					...prev,
					[rootKey]: buildRepositoryArtifactGroups({ branches, remoteBranches, tags, stashes, worktrees }),
				}));
				setErrorByRoot((prev) => ({ ...prev, [rootKey]: failed?.error ?? null }));
			} catch (error) {
				if (requestSeqRef.current[rootKey] !== seq) {
					return;
				}
				const message = error instanceof Error ? error.message : 'load-failed';
				setErrorByRoot((prev) => ({ ...prev, [rootKey]: message }));
			} finally {
				if (requestSeqRef.current[rootKey] === seq) {
					setLoadingByRoot((prev) => ({ ...prev, [rootKey]: false }));
				}
			}
		},
		[shell],
	);

	/** 判断仓库根是否可加载（显式非 git 仓库与空根跳过） */
	const isLoadable = useCallback(
		(rootKey: string): boolean => {
			const repo = repos.find((item) => item.rootKey === rootKey);
			return Boolean(rootKey) && repo !== undefined && repo.isRepo !== false;
		},
		[repos],
	);

	/** 刷新指定仓库；缺省刷新全部可加载仓库 */
	const refresh = useCallback(
		async (rootKey?: string) => {
			if (rootKey) {
				if (isLoadable(rootKey)) {
					await loadRoot(rootKey);
				}
				return;
			}
			const keys = repos
				.filter((repo) => repo.isRepo !== false && repo.rootKey.length > 0)
				.map((repo) => repo.rootKey);
			await Promise.all(keys.map((key) => loadRoot(key)));
		},
		[isLoadable, loadRoot, repos],
	);

	return { byRoot, loadingByRoot, errorByRoot, refresh };
}
