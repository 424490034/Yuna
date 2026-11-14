import { memo, useCallback, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { TFunction } from '../../i18n';
import { GitUnavailableState } from '../common/gitBadge';
import type { GitUnavailableReason } from '../../utils/gitAvailability';
import type { GitPathStatusMap } from '../../explorer/types';
import type { GitSyncSummary } from '../../hooks/useGitIntegration';
import type { ScmViewMode, ScmViewSortKey } from '../../hooks/useScmViewPrefs';
import type { ScmWriteActions } from '../../hooks/useScmWriteActions';
import { ScmMainGroup } from './ScmMainGroup';
import { ScmReferenceGroups, type ScmReferenceGroupsProps } from './ScmReferenceGroups';
import { focusAdjacentElement } from './scmSidebarUtils';

/** shell 句柄（非空别名） */
type Shell = NonNullable<Window['yunaShell']>;

/** 主项目组渲染数据 */
interface ScmMainGroupData {
	/** 主项目显示名 */
	repoName: string;
	/** 当前分支 */
	branch: string;
	staged: string[];
	unstaged: string[];
	untracked: string[];
	conflicts: string[];
	/** 路径 → { xy, label } */
	pathStatus: GitPathStatusMap;
	branchList: string[];
	branchListCurrent: string;
	/** 与上游的领先/落后 */
	sync?: GitSyncSummary;
}

/** 源代码管理变更列表 props */
export interface ScmChangeListPaneProps {
	/** 文案函数 */
	t: TFunction;
	/** shell 与工作区是否就绪 */
	hasShellAndWorkspace: boolean;
	/** 工作区绝对路径（复制/定位拼接） */
	workspace: string | undefined;
	/** shell 句柄（复制/定位通道） */
	shell: Shell | undefined;
	/** 主项目仓库是否被隐藏 */
	mainRepoHidden: boolean;
	/** git 不可用原因 */
	gitUnavailableReason: GitUnavailableReason;
	/** git status 首行（不可用详情） */
	gitLines: string[];
	/** 主项目变更路径 */
	gitChangedPaths: readonly string[];
	/** 参考仓库是否存在变更 */
	hasRefChanges: boolean;
	/** 主项目组数据 */
	main: ScmMainGroupData;
	/** 主项目写操作集合 */
	actions: ScmWriteActions;
	/** 变更列表视图模式 */
	viewMode: ScmViewMode;
	/** 列表模式排序键 */
	sortKey: ScmViewSortKey;
	/** 切换分支 */
	onCheckoutBranch: (name: string) => void;
	/** 组头刷新 */
	onRefresh: () => void;
	/** 打开文件 */
	onOpenFile: (rel: string) => void;
	/** 打开 HEAD diff */
	onOpenChange: (rel: string) => void;
	/** 打开合并编辑器 */
	onOpenMergeEditor: (rel: string) => void;
	/** 打开聚合多文件差异 */
	onOpenMultiDiff: (rels: readonly string[]) => void;
	/** 自动定位目标行 */
	revealRel: string | undefined;
	/** 参考仓库分组数据 */
	reference: ScmReferenceGroupsProps;
	/** 打开工作区选择器 */
	setWorkspacePickerOpen: (v: boolean) => void;
	/** 空白区域右键菜单 */
	onContextMenu: (e: ReactMouseEvent) => void;
}

/** 源代码管理变更列表：主项目组 + 参考组 + 空态 + 分组/输入框键盘导览 */
export const ScmChangeListPane = memo(function ScmChangeListPane({
	t,
	hasShellAndWorkspace,
	workspace,
	shell,
	mainRepoHidden,
	gitUnavailableReason,
	gitLines,
	gitChangedPaths,
	hasRefChanges,
	main,
	actions,
	viewMode,
	sortKey,
	onCheckoutBranch,
	onRefresh,
	onOpenFile,
	onOpenChange,
	onOpenMergeEditor,
	onOpenMultiDiff,
	revealRel,
	reference,
	setWorkspacePickerOpen,
	onContextMenu,
}: ScmChangeListPaneProps) {
	/** 分组/输入框键盘导览（Ctrl+Shift+↑/↓ 聚焦分组、Ctrl+Shift+PageUp/PageDown 聚焦输入框） */
	const handleKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
		if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) {
			return;
		}
		// info 输入控件内不劫持（避免破坏文本选择）
		if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) {
			return;
		}
		if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
			e.preventDefault();
			focusAdjacentElement(e.currentTarget, '.ref-scm-head, .ref-scm-repo-row, .ref-scm-section-head', e.key === 'ArrowDown' ? 1 : -1);
		} else if (e.key === 'PageUp' || e.key === 'PageDown') {
			e.preventDefault();
			focusAdjacentElement(e.currentTarget, '.ref-scm-commit-input', e.key === 'PageDown' ? 1 : -1);
		}
	}, []);

	if (!hasShellAndWorkspace) {
		return (
			<div className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list">
				<div className="ref-editor-sidebar-file-list">
					<div className="ref-editor-sidebar-empty">
						<p className="ref-editor-sidebar-empty-copy">{t('app.explorerPlaceholder')}</p>
						<button
							type="button"
							className="ref-open-workspace ref-open-workspace--inline"
							onClick={() => setWorkspacePickerOpen(true)}
						>
							{t('app.openWorkspace')}
						</button>
					</div>
				</div>
			</div>
		);
	}

	return (
		<div
			className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list"
			// info 空白区域右键弹视图/排序菜单（子行/按钮的右键在其内部自行处理）
			onContextMenu={onContextMenu}
			// info 分组/输入框键盘导览（VS Code：Ctrl+Shift+↑/↓ 聚焦分组、Ctrl+Shift+PageUp/PageDown 聚焦输入框）
			onKeyDown={handleKeyDown}
		>
			{/* info 主项目 git 异常时不再整体屏蔽：参考组仍独立展示（主项目与参考项目同级，各自独立折叠）；主项目被隐藏时不渲染 */}
			{!mainRepoHidden ? (
				gitUnavailableReason !== 'none' ? (
					<div className="ref-editor-sidebar-file-list">
						<div className="ref-editor-sidebar-empty">
							<GitUnavailableState t={t} reason={gitUnavailableReason} detail={gitLines[0] ?? ''} />
						</div>
					</div>
				) : (
					<ScmMainGroup
						repoName={main.repoName}
						shell={shell}
						branch={main.branch}
						staged={main.staged}
						unstaged={main.unstaged}
						untracked={main.untracked}
						conflicts={main.conflicts}
						pathStatus={main.pathStatus}
						branchList={main.branchList}
						branchListCurrent={main.branchListCurrent}
						onCheckoutBranch={onCheckoutBranch}
						actions={actions}
						onRefresh={onRefresh}
						onOpenFile={onOpenFile}
						onOpenChange={onOpenChange}
						onOpenMergeEditor={onOpenMergeEditor}
						copyPath={(rel) => {
							void shell?.invoke('clipboard:writeText', `${workspace ?? ''}/${rel}`);
						}}
						reveal={(rel) => {
							void shell?.invoke('shell:revealAbsolutePath', `${workspace ?? ''}/${rel}`);
						}}
						viewMode={viewMode}
						sortKey={sortKey}
						onOpenMultiDiff={onOpenMultiDiff}
						revealRel={revealRel}
						sync={main.sync}
					/>
				)
			) : null}
			{/* 参考项目组 × N（与主项目组同级，仓库行各自独立折叠；隐藏的仓库不渲染） */}
			<ScmReferenceGroups {...reference} />
			{/* 全部可见仓库均无变更的空态 */}
			{gitUnavailableReason === 'none' && !mainRepoHidden && gitChangedPaths.length === 0 && !hasRefChanges ? (
				<div className="ref-editor-sidebar-file-list">
					<div className="ref-editor-sidebar-empty">
						<p className="ref-editor-sidebar-empty-copy">{t('app.gitNoChanges')}</p>
					</div>
				</div>
			) : null}
		</div>
	);
});
