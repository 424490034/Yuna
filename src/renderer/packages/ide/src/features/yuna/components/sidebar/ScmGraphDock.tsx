import { memo } from 'react';
import { Dropdown } from 'antd';
import type { TFunction } from '../../i18n';
import { IconRefresh } from '../common/icons';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';
import { ScmGraphView } from './ScmGraphView';
import { GitOutputPanel } from './GitOutputPanel';
import type { GraphCommitRef } from '../../types/scmGraph';
import type { GitSyncSummary } from '../../hooks/useGitIntegration';
import type { ScmViewMode } from '../../hooks/useScmViewPrefs';
import { GRAPH_REF_ALL, type ScmGraphRepoOption } from './scmSidebarUtils';

/** shell 句柄（非空别名） */
type Shell = NonNullable<Window['yunaShell']>;

/** 提交画布 dock props */
export interface ScmGraphDockProps {
	/** 文案函数 */
	t: TFunction;
	/** 视图是否激活（画布订阅门控） */
	active: boolean;
	shell: Shell | undefined;
	/** dock 是否展开 */
	graphOpen: boolean;
	/** 切换 dock 展开 */
	onToggleGraph: () => void;
	/** 提交内容视图模式 */
	historyViewMode: ScmViewMode;
	/** 切换提交内容视图模式 */
	onSetHistoryViewMode: (mode: ScmViewMode) => void;
	/** 仓库选择器是否可见 */
	graphRepoPickerVisible: boolean;
	/** 画布仓库选择列表 */
	graphRepos: ScmGraphRepoOption[];
	/** 当前画布仓库 */
	activeGraphRoot: ScmGraphRepoOption;
	/** 切换画布仓库 */
	onSelectGraphRoot: (rootKey: string) => void;
	/** 引用过滤值 */
	graphRefFilter: string;
	/** 切换引用过滤 */
	onSetGraphRefFilter: (value: string) => void;
	/** 历史中出现的引用 */
	graphRefs: GraphCommitRef[];
	/** 画布历史上报引用集合 */
	onRefsChange: (refs: GraphCommitRef[]) => void;
	/** 是否展示待拉取 */
	graphShowIncoming: boolean;
	/** 切换待拉取展示 */
	onSetGraphShowIncoming: (value: boolean) => void;
	/** 是否展示待推送 */
	graphShowOutgoing: boolean;
	/** 切换待推送展示 */
	onSetGraphShowOutgoing: (value: boolean) => void;
	/** 刷新画布历史 */
	onRefreshGraph: () => void;
	/** 画布操作失败提示 */
	onActionError: (msg: string) => void;
	/** 画布操作成功提示 */
	onActionInfo: (msg: string) => void;
	/** 画布操作完成后刷新 git 状态 */
	onRefreshGit: () => void;
	/** 打开提交文件 diff */
	onOpenCommitFile: (rel: string, hash: string, rootKey: string) => void;
	/** 当前仓库同步摘要 */
	graphSync?: GitSyncSummary;
	/** 画布刷新令牌（重挂载触发重新拉取） */
	graphRefreshToken: number;
	/** Git 日志面板是否展开 */
	gitLogExpanded: boolean;
	/** 切换 Git 日志面板 */
	onToggleGitLog: () => void;
}

/** 提交画布固定底部 dock：折叠头 + 仓库/引用/方向/刷新工具条 + 画布 + Git 日志 */
export const ScmGraphDock = memo(function ScmGraphDock({
	t,
	active,
	shell,
	graphOpen,
	onToggleGraph,
	historyViewMode,
	onSetHistoryViewMode,
	graphRepoPickerVisible,
	graphRepos,
	activeGraphRoot,
	onSelectGraphRoot,
	graphRefFilter,
	onSetGraphRefFilter,
	graphRefs,
	onRefsChange,
	graphShowIncoming,
	onSetGraphShowIncoming,
	graphShowOutgoing,
	onSetGraphShowOutgoing,
	onRefreshGraph,
	onActionError,
	onActionInfo,
	onRefreshGit,
	onOpenCommitFile,
	graphSync,
	graphRefreshToken,
	gitLogExpanded,
	onToggleGitLog,
}: ScmGraphDockProps) {
	return (
		<>
			<div className="ref-scm-graph-dock">
				<div className="ref-scm-graph-dock-bar">
					<button
						type="button"
						className="ref-scm-graph-dock-toggle"
						aria-expanded={graphOpen}
						onClick={onToggleGraph}
					>
						<span className={`ref-search-group-chev ${graphOpen ? '' : 'is-collapsed'}`}>▸</span>
						<span className="ref-scm-graph-dock-title">{t('scm.graphView')}</span>
					</button>
					{/* info 提交内容视图模式切换（树/列表互斥） */}
					<div className="ref-scm-view-toggle" role="group" aria-label={t('scm.viewSort.viewAsTree')}>
						<button
							type="button"
							className={`ref-scm-view-toggle-btn ${historyViewMode === 'tree' ? 'is-active' : ''}`}
							aria-pressed={historyViewMode === 'tree'}
							title={t('scm.viewSort.viewAsTree')}
							onClick={() => onSetHistoryViewMode('tree')}
						>
							⊞
						</button>
						<button
							type="button"
							className={`ref-scm-view-toggle-btn ${historyViewMode === 'list' ? 'is-active' : ''}`}
							aria-pressed={historyViewMode === 'list'}
							title={t('scm.viewSort.viewAsList')}
							onClick={() => onSetHistoryViewMode('list')}
						>
							☰
						</button>
					</div>
					{graphRepoPickerVisible ? (
						<Dropdown
							trigger={['click']}
							// info 挂载到窗口根容器：防跨窗口遮挡，且不被 dock 工具条裁剪（Modal getContainer 同约定）
							getPopupContainer={getYunaRootPopupContainer}
							menu={{
								items: graphRepos.map((r) => ({
									key: r.rootKey,
									label: r.rootKey === activeGraphRoot.rootKey ? `✓ ${r.name}` : r.name,
								})),
								onClick: ({ key }) => onSelectGraphRoot(String(key)),
							}}
						>
							<button type="button" className="ref-scm-graph-dock-repo" title={t('scm.graphRepoPicker')}>
								{activeGraphRoot.name}
							</button>
						</Dropdown>
					) : null}
					{/* info 引用过滤选择器（按分支 / 远端 / 标签过滤画布历史） */}
					<Dropdown
						trigger={['click']}
						// info 挂载到窗口根容器：防跨窗口遮挡，且不被 dock 工具条裁剪（Modal getContainer 同约定）
						getPopupContainer={getYunaRootPopupContainer}
						menu={{
							items: [
								{
									key: GRAPH_REF_ALL,
									label: graphRefFilter ? t('scm.graph.allRefs') : `✓ ${t('scm.graph.allRefs')}`,
								},
								...graphRefs.map((ref) => ({
									key: ref.name,
									label: graphRefFilter === ref.name ? `✓ ${ref.name}` : ref.name,
								})),
							],
							onClick: ({ key }) => onSetGraphRefFilter(key === GRAPH_REF_ALL ? '' : String(key)),
						}}
					>
						<button
							type="button"
							className={`ref-scm-graph-dock-ref ${graphRefFilter ? 'is-active' : ''}`}
							title={t('scm.graph.refFilter')}
						>
							{graphRefFilter || t('scm.graph.allRefs')}
						</button>
					</Dropdown>
					{/* info 传入 / 传出变更显示开关 */}
					<button
						type="button"
						className={`ref-scm-graph-dock-btn ${graphShowIncoming ? 'is-active' : ''}`}
						aria-pressed={graphShowIncoming}
						title={t('scm.graph.showIncoming')}
						onClick={() => onSetGraphShowIncoming(!graphShowIncoming)}
					>
						↓
					</button>
					<button
						type="button"
						className={`ref-scm-graph-dock-btn ${graphShowOutgoing ? 'is-active' : ''}`}
						aria-pressed={graphShowOutgoing}
						title={t('scm.graph.showOutgoing')}
						onClick={() => onSetGraphShowOutgoing(!graphShowOutgoing)}
					>
						↑
					</button>
					{/* info 刷新画布历史（重挂载触发重新拉取） */}
					<button
						type="button"
						className="ref-scm-graph-dock-btn"
						title={t('common.refresh')}
						onClick={onRefreshGraph}
					>
						<IconRefresh />
					</button>
				</div>
				{graphOpen ? (
					<ScmGraphView
						key={`${activeGraphRoot.rootKey}:${graphRefreshToken}`}
						active={active}
						shell={shell}
						rootKey={activeGraphRoot.rootKey}
						onActionError={onActionError}
						onActionInfo={onActionInfo}
						onActionDone={onRefreshGit}
						onOpenCommitFile={onOpenCommitFile}
						historyViewMode={historyViewMode}
						sync={graphSync}
						refFilter={graphRefFilter}
						onRefsChange={onRefsChange}
						showIncoming={graphShowIncoming}
						showOutgoing={graphShowOutgoing}
					/>
				) : null}
			</div>
			{/* Git 日志面板：常驻底部命令输出流（默认折叠，展开后增量追加并自动滚动） */}
			<GitOutputPanel
				shell={shell}
				rootKey={activeGraphRoot.rootKey}
				t={t}
				expanded={gitLogExpanded}
				onToggle={onToggleGitLog}
			/>
		</>
	);
});
