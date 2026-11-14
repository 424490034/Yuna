import { useCallback, useMemo, useState } from 'react';
import { collapseGitLogPanel, expandGitLogPanel, useGitLogPanelExpanded } from '../../hooks/useGitCommandLog';
import type { GraphCommitRef } from '../../types/scmGraph';
import type { GitSyncSummary } from '../../hooks/useGitIntegration';
import type { ScmGraphRepoOption } from './scmSidebarUtils';

/** 提交画布状态入参 */
interface UseScmGraphStateParams {
	/** 主项目显示名 */
	mainRepoName: string;
	/** 参考仓库 folder 列表 */
	referenceFolders: Array<{ rootKey: string; name: string }>;
	/** 参考根是否仓库 */
	referenceIsRepo: Record<string, boolean>;
	/** 主项目同步摘要 */
	gitSync?: GitSyncSummary;
	/** 参考根同步摘要 */
	referenceSyncStatus: Record<string, GitSyncSummary>;
}

/** 提交画布状态（仓库选择、引用过滤、刷新令牌、日志面板展开态） */
export function useScmGraphState({
	mainRepoName,
	referenceFolders,
	referenceIsRepo,
	gitSync,
	referenceSyncStatus,
}: UseScmGraphStateParams) {
	// 提交画布展开态（底部固定 dock 折叠头，默认展开）
	const [graphOpen, setGraphOpen] = useState(true);
	// Git 日志面板展开态（常驻底部命令输出流，默认折叠；可由错误提示的「打开 Git 日志」动作展开）
	const gitLogExpanded = useGitLogPanelExpanded();
	// 提交画布当前展示的仓库（默认主项目；点击选择器切换画布数据源）
	const [graphRootKey, setGraphRootKey] = useState('main');
	// 画布已加载历史中出现的引用（引用过滤选择器数据源；由 ScmGraphView 上抛）
	const [graphRefs, setGraphRefs] = useState<GraphCommitRef[]>([]);
	// 画布刷新令牌（自增触发画布重挂载，重新拉取历史）
	const [graphRefreshToken, setGraphRefreshToken] = useState(0);

	// 画布仓库选择列表（主项目 + git 参考仓库；非仓库根不进画布）
	const graphRepos = useMemo((): ScmGraphRepoOption[] => {
		const list: ScmGraphRepoOption[] = [{ rootKey: 'main', name: mainRepoName }];
		for (const ref of referenceFolders) {
			if (referenceIsRepo[ref.rootKey] !== false) {
				list.push({ rootKey: ref.rootKey, name: ref.name });
			}
		}
		return list;
	}, [mainRepoName, referenceFolders, referenceIsRepo]);
	// 当前画布仓库（选择项失效时回落主项目）
	const activeGraphRoot = graphRepos.find((r) => r.rootKey === graphRootKey) ?? graphRepos[0]!;
	// 画布仓库是否多于一个（单仓库隐藏选择器，与 VS Code 一致）
	const graphRepoPickerVisible = graphRepos.length > 1;
	// 当前仓库同步摘要
	const graphSync = activeGraphRoot.rootKey === 'main' ? gitSync : referenceSyncStatus[activeGraphRoot.rootKey];

	/** 切换 Git 日志面板展开态 */
	const handleToggleGitLog = useCallback(() => {
		if (gitLogExpanded) {
			collapseGitLogPanel();
		} else {
			expandGitLogPanel();
		}
	}, [gitLogExpanded]);

	/** 刷新画布历史（重挂载触发重新拉取） */
	const handleRefreshGraph = useCallback(() => {
		setGraphRefreshToken((n) => n + 1);
	}, []);

	/** 切换画布 dock 展开 */
	const handleToggleGraph = useCallback(() => {
		setGraphOpen((open) => !open);
	}, []);

	return {
		graphOpen,
		graphRepos,
		activeGraphRoot,
		graphRepoPickerVisible,
		graphRefs,
		setGraphRefs,
		graphSync,
		graphRefreshToken,
		setGraphRootKey,
		gitLogExpanded,
		handleToggleGitLog,
		handleRefreshGraph,
		handleToggleGraph,
	};
}
