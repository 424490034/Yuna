import { useEffect, useRef } from 'react';

/** 源代码管理状态刷新入参 */
interface UseScmStatusRefreshParams {
	/** 视图是否激活 */
	active: boolean;
	/** shell 与工作区是否就绪 */
	hasShellAndWorkspace: boolean;
	/** 参考仓库 folder 列表 */
	referenceFolders: Array<{ rootKey: string }>;
	/** 工作区路径 */
	workspace: string | null;
	/** git status 是否可用 */
	gitStatusOk: boolean;
	/** 主项目变更路径 */
	gitChangedPaths: readonly string[];
	/** diff 预览缓存 */
	diffPreviews: Record<string, unknown>;
	/** diff 预览加载中 */
	diffLoading: boolean;
	/** 加载 diff 预览 */
	loadGitDiffPreviews: () => void;
	/** 刷新主项目状态 */
	refreshGit: () => void;
	/** 刷新参考根状态 */
	refreshReferenceStatus: (rootKey: string) => void;
}

/** 源代码管理状态刷新：视图激活拉取参考根、进入视图刷新主项目、补齐缺失 diff 预览 */
export function useScmStatusRefresh({
	active,
	hasShellAndWorkspace,
	referenceFolders,
	workspace,
	gitStatusOk,
	gitChangedPaths,
	diffPreviews,
	diffLoading,
	loadGitDiffPreviews,
	refreshGit,
	refreshReferenceStatus,
}: UseScmStatusRefreshParams): void {
	// info Git 视图可见时拉取全部参考根的只读状态（含变更列表；非仓库根记录灰态；失联根不请求）
	// info 保活挂载下 active false→true（切回视图）重跑，补齐隐藏期间其它视图内的仓库变化
	useEffect(() => {
		if (!active || !hasShellAndWorkspace) {
			return;
		}
		for (const ref of referenceFolders) {
			void refreshReferenceStatus(ref.rootKey);
		}
	}, [active, hasShellAndWorkspace, referenceFolders, refreshReferenceStatus]);

	// info 每次进入源码管理视图自动刷新主项目状态（视图激活即重拉 git 状态，免手动刷新）
	const prevGitPaneActiveRef = useRef(active);
	useEffect(() => {
		const entered = active && !prevGitPaneActiveRef.current;
		prevGitPaneActiveRef.current = active;
		if (entered && hasShellAndWorkspace) {
			void refreshGit();
		}
	}, [active, hasShellAndWorkspace, refreshGit]);

	// 缺失的 diff 预览后台补齐（完整变更覆盖后停止）
	const hasMissingGitPreviews = gitChangedPaths.some((path) => diffPreviews[path] == null);
	useEffect(() => {
		if (!hasShellAndWorkspace || !gitStatusOk || gitChangedPaths.length === 0 || diffLoading || !hasMissingGitPreviews) {
			return;
		}
		void loadGitDiffPreviews();
	}, [hasShellAndWorkspace, workspace, gitStatusOk, gitChangedPaths, diffLoading, hasMissingGitPreviews, loadGitDiffPreviews]);
}
