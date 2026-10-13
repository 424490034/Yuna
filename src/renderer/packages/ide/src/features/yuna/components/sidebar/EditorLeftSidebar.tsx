import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { Dropdown } from 'antd';
import {
	useAppShellChromeCore,
	useAppShellGitActions,
	useAppShellGitFiles,
	useAppShellGitMeta,
	useAppShellWorkspace,
} from '../shell/appShellContexts';
import { GitUnavailableState } from '../common/gitBadge';
import { classifyGitUnavailableReason, type GitUnavailableReason } from '../../utils/gitAvailability';
import { useI18n } from '../../i18n';
import {
	IconArrowUpRight,
	IconChevron,
	IconCollapseAll,
	IconExplorer,
	IconExtensions,
	IconGitSCM,
	IconNewFile,
	IconNewFolder,
	IconPlugin,
	IconPlus,
	IconRefresh,
	IconSearch,
} from '../common/icons';
import type { SettingsNavId } from '../settings/SettingsPage';
import {
	WorkspaceExplorer,
	type WorkspaceExplorerActions,
	type WorkspaceExplorerHandle,
	type ExplorerClipboardState,
	type ExplorerFindScope,
} from './WorkspaceExplorer';
import { buildWorkspaceExplorerActions, type WorkspaceExplorerActionDeps } from '../../hooks/useWorkspaceExplorerActions';
import { isExternalFilesDrag, isInternalExplorerDrag } from '../../utils/explorerDropImport';
import { ScmMainGroup } from './ScmMainGroup';
import { ReferenceScmGroup } from './ReferenceScmGroup';
import { ScmGraphView } from './ScmGraphView';
import { ScmProgressBar } from './ScmProgressBar';
import { GitOutputPanel } from './GitOutputPanel';
import { collapseGitLogPanel, expandGitLogPanel, useGitLogPanelExpanded } from '../../hooks/useGitCommandLog';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';
import { SearchPanel } from './SearchPanel';
import { ExtensionsPane } from '../extensions/ExtensionsPane';
import { useReferenceGitActions } from '../../hooks/useReferenceGitActions';
import { useScmWriteActions } from '../../hooks/useScmWriteActions';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import type { EditorTab } from '../editor/EditorTabBar';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../utils/workspaceFolders';

type Shell = NonNullable<Window['yunaShell']>;

/**
 * 在容器内按选择器顺序移动焦点到相邻元素（dir=1 下一个 / -1 上一个；边界夹取）。
 * 非原生可聚焦元素（如组头 div）临时补 tabIndex=-1 以便 focus()。
 */
function focusAdjacentElement(container: HTMLElement, selector: string, dir: 1 | -1): void {
	const els = Array.from(container.querySelectorAll<HTMLElement>(selector));
	if (els.length === 0) {
		return;
	}
	const active = document.activeElement as HTMLElement | null;
	const cur = active ? els.findIndex((el) => el === active || el.contains(active)) : -1;
	const nextIdx = dir === 1 ? Math.min(els.length - 1, cur + 1) : Math.max(0, cur < 0 ? 0 : cur - 1);
	const target = els[nextIdx];
	if (!target) {
		return;
	}
	if (target.tabIndex < 0) {
		target.tabIndex = -1;
	}
	target.focus();
}

/** 资源管理器 Git 刷新：仅订阅 Git Actions（稳定引用），fullStatus 大对象更新时不重渲。 */
const EditorExplorerGitRefreshButton = memo(function EditorExplorerGitRefreshButton() {
	const { t } = useAppShellChromeCore();
	const { refreshGit } = useAppShellGitActions();
	return (
		<button
			type="button"
			className="ref-editor-sidebar-action"
			aria-label={t('app.explorerRefreshAria')}
			title={t('common.refresh')}
			onClick={refreshGit}
		>
			<IconRefresh />
		</button>
	);
});

/** 活动栏 Git 标签：只刷新轻状态，预览由 Git 面板缺口检测后后台补齐。 */
const EditorGitTabButton = memo(function EditorGitTabButton({
	isActive,
	onActivate,
}: {
	isActive: boolean;
	onActivate: () => void;
}) {
	const { t } = useAppShellChromeCore();
	const { refreshGit } = useAppShellGitActions();
	return (
		<button
			type="button"
			className={`ref-editor-sidebar-tab ${isActive ? 'is-active' : ''}`}
			title={t('app.tabGit')}
			aria-label={t('app.tabGit')}
			aria-pressed={isActive}
			onClick={() => {
				onActivate();
				void refreshGit();
			}}
		>
			<IconGitSCM />
		</button>
	);
});

/** Git 面板 props（editor 左栏与 agent 右栏共用同一份数据/回调桥） */
export type EditorGitPaneProps = {
	/** 多根 folder 列表（主项目 + 参考项目；参考项目用于 SCM 分组） */
	shell: Shell | undefined;
	folders: YunaFolder[];
	hasShellAndWorkspace: boolean;
	onExplorerOpenFile: (rel: string) => void;
	onExplorerReferenceOpenFile: (rel: string, rootKey: string) => void;
	setWorkspacePickerOpen: (v: boolean) => void;
	/** 参考组 git 写操作失败提示（沿用 composer 错误 toast 通道） */
	onGitActionError: (msg: string) => void;
	/** 提交画布操作成功提示（复制提交 ID/消息等轻反馈，绿色 toast） */
	onGitActionInfo: (msg: string) => void;
	/** 打开 HEAD diff（Monaco DiffEditor；AppMainWorkspace 经 showFile 通道实现） */
	onOpenScmDiff: (rel: string) => void;
	/** 参考组打开 HEAD diff（rootKey 透传多根 showFile 通道） */
	onOpenScmReferenceDiff: (rel: string, rootKey: string) => void;
	/** 打开合并编辑器（冲突文件三栏解决；rootKey 缺省主项目） */
	onOpenScmMergeEditor: (rel: string, rootKey?: string) => void;
	/** 提交画布点击变更文件：编辑器 tab 打开 hash^ ↔ hash 内联 diff */
	onOpenCommitFile: (rel: string, hash: string, rootKey: string) => void;
	/** 打开聚合多文件差异视图（编辑器区浮层；rootKey 透传多根） */
	onOpenScmMultiDiff: (rels: readonly string[], rootKey: string) => void;
	/** 当前活动编辑器相对路径（自动定位变更行） */
	activeRel: string;
	/** 当前活动编辑器所属 rootKey（自动定位时区分仓库） */
	activeRootKey: string;
};

/** 仅挂载于 Git 视图时订阅 Git context，与 explorer/search 重渲解耦；agent 右栏复用同一组件 */
export const EditorLeftSidebarGitPane = memo(function EditorLeftSidebarGitPane({
	shell,
	folders,
	hasShellAndWorkspace,
	onExplorerOpenFile,
	onExplorerReferenceOpenFile,
	setWorkspacePickerOpen,
	onGitActionError,
	onGitActionInfo,
	onOpenScmDiff,
	onOpenScmReferenceDiff,
	onOpenScmMergeEditor,
	onOpenCommitFile,
	onOpenScmMultiDiff,
	activeRel,
	activeRootKey,
}: EditorGitPaneProps) {
	const { t } = useAppShellChromeCore();
	const { workspace } = useAppShellWorkspace();
	const { refreshGit, refreshReferenceStatus } = useAppShellGitActions();
	const { gitLines, gitStatusOk, diffLoading, gitBranch, gitBranchList, gitBranchListCurrent } = useAppShellGitMeta();
	const {
		gitChangedPaths,
		gitPathStatus,
		diffPreviews,
		loadGitDiffPreviews,
		referenceChangedPaths,
		referenceIsRepo,
		referencePathStatus,
		referenceSyncStatus,
		gitStagedRels,
		gitUnstagedRels,
		gitUntrackedRels,
		gitConflictRels,
		gitSync,
	} = useAppShellGitFiles();
	// info SCM 写操作（暂存/取消/丢弃/pull/fetch/提交/撤销/stash/分支管理）：rootKey 缺省主项目
	const scmActions = useScmWriteActions({
		shell,
		t,
		refreshGit,
	});
	// info 参考组 SCM 写操作（暂存/提交/推送/切分支）：按 rootKey 透传 gitRpc 多根通道
	const referenceGit = useReferenceGitActions({
		shell,
		t,
		refreshStatus: refreshReferenceStatus,
	});
	// info SCM 视图偏好（树/列表、排序键、仓库可见性；模块级 store + 持久化，多实例共享）
	const scmViewPrefs = useScmViewPrefs();
	// 空白区域右键菜单锚点（null = 收起）
	const [viewMenu, setViewMenu] = useState<{ x: number; y: number } | null>(null);

	// 参考项目列表（SCM 分组：主项目组 + 逐参考组，多根 SCM 语义）；失联 folder 跳过
	const referenceFolders = useMemo(
		() => folders.filter((f) => f.kind === 'reference' && f.exists !== false),
		[folders]
	);
	// 参考项目可见列表（过滤被视图偏好隐藏的仓库）
	const visibleReferenceFolders = useMemo(
		() => referenceFolders.filter((ref) => !scmViewPrefs.hiddenRepos.includes(ref.rootKey)),
		[referenceFolders, scmViewPrefs.hiddenRepos]
	);
	// 主项目仓库是否被隐藏
	const mainRepoHidden = scmViewPrefs.hiddenRepos.includes('main');

	// info Git 视图挂载时拉取全部参考根的只读状态（含变更列表；非仓库根记录灰态；失联根不请求）
	useEffect(() => {
		if (!hasShellAndWorkspace) {
			return;
		}
		for (const ref of referenceFolders) {
			void refreshReferenceStatus(ref.rootKey);
		}
	}, [hasShellAndWorkspace, referenceFolders, refreshReferenceStatus]);

	const gitUnavailableReason: GitUnavailableReason = gitStatusOk
		? 'none'
		: classifyGitUnavailableReason(gitLines[0]);
	const hasMissingGitPreviews = gitChangedPaths.some((path) => diffPreviews[path] == null);

	useEffect(() => {
		if (
			!hasShellAndWorkspace ||
			!gitStatusOk ||
			gitChangedPaths.length === 0 ||
			diffLoading ||
			!hasMissingGitPreviews
		) {
			return;
		}
		void loadGitDiffPreviews();
	}, [
		hasShellAndWorkspace,
		workspace,
		gitStatusOk,
		gitChangedPaths,
		diffLoading,
		hasMissingGitPreviews,
		loadGitDiffPreviews,
	]);

	/** 参考组渲染：仓库行（折叠头 + 行内操作）+ 行内提交框 + 三分区分组列表（与主组共用 ScmChangeRow） */
	const renderReferenceGroup = useCallback(
		(ref: YunaFolder) => {
			const paths = referenceChangedPaths[ref.rootKey] ?? [];
			const isRepo = referenceIsRepo[ref.rootKey];
			// info 多仓库常驻展示：仓库根无论有无变更均展示（多根 SCM 聚合语义）；非仓库根灰态
			return (
				<ReferenceScmGroup
					key={ref.rootKey}
					folder={ref}
					shell={shell}
					paths={paths}
					pathStatus={referencePathStatus[ref.rootKey] ?? {}}
					isRepo={isRepo}
					busy={referenceGit.busyByRoot[ref.rootKey] === true}
					actions={referenceGit}
					onOpenFile={onExplorerReferenceOpenFile}
					onOpenChange={onOpenScmReferenceDiff}
					onOpenMergeEditor={onOpenScmMergeEditor}
					copyPath={(rel, rootKey) => {
						const folder = folders.find((f) => f.rootKey === rootKey);
						if (folder) {
							void shell?.invoke('clipboard:writeText', `${folder.absPath}/${rel}`);
						}
					}}
					reveal={(rel, rootKey) => {
						const folder = folders.find((f) => f.rootKey === rootKey);
						if (folder) {
							void shell?.invoke('shell:revealAbsolutePath', `${folder.absPath}/${rel}`);
						}
					}}
					viewMode={scmViewPrefs.viewMode}
					sortKey={scmViewPrefs.sortKey}
					onOpenMultiDiff={(rels, rootKey) => onOpenScmMultiDiff(rels, rootKey)}
					revealRel={scmViewPrefs.autoReveal && activeRootKey === ref.rootKey ? activeRel : undefined}
					sync={referenceSyncStatus[ref.rootKey]}
				/>
			);
		},
		[referenceChangedPaths, referenceIsRepo, referencePathStatus, referenceSyncStatus, referenceGit, onExplorerReferenceOpenFile, onOpenScmReferenceDiff, onOpenScmMergeEditor, folders, shell, scmViewPrefs.viewMode, scmViewPrefs.sortKey, scmViewPrefs.autoReveal, onOpenScmMultiDiff, activeRel, activeRootKey]
	);

	const hasRefChanges = visibleReferenceFolders.some((ref) => (referenceChangedPaths[ref.rootKey] ?? []).length > 0);
	// 主项目显示名（主项目仓库行折叠头展示，与参考仓库行同级同构）
	const mainRepoName = workspace ? (workspace.split(/[\\/]/).filter(Boolean).pop() ?? 'main') : 'main';
	// 提交画布展开态（底部固定 dock 折叠头，默认展开）
	const [graphOpen, setGraphOpen] = useState(true);
	// Git 日志面板展开态（常驻底部命令输出流，默认折叠；可由错误提示的「打开 Git 日志」动作展开）
	const gitLogExpanded = useGitLogPanelExpanded();
	// 提交画布当前展示的仓库（默认主项目；点击选择器切换画布数据源）
	const [graphRootKey, setGraphRootKey] = useState('main');
	// 画布仓库选择列表（主项目 + git 参考仓库；非仓库根不进画布）
	const graphRepos = useMemo(() => {
		const list: Array<{ rootKey: string; name: string }> = [{ rootKey: 'main', name: mainRepoName }];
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

	/** 空白区域右键：目标落在可交互元素/行/组头上时交由各自的菜单处理，仅空白处弹视图与排序菜单 */
	const onPaneContextMenu = useCallback((e: ReactMouseEvent) => {
		const target = e.target as HTMLElement;
		if (
			target.closest(
				'button, input, textarea, .ref-scm-row, .ref-scm-tree-dir-row, .ref-scm-head, .ref-scm-repo-row, .ref-scm-group-head, .ref-scm-section-head, .ref-scm-branch-item-row, .ref-scm-branch-item',
			)
		) {
			return;
		}
		e.preventDefault();
		setViewMenu({ x: e.clientX, y: e.clientY });
	}, []);

	/** 空白区域右键菜单项：存储库子菜单（多仓库可见性切换）+ 视图模式 + 排序键（分组结构对照源码管理视图菜单） */
	const viewMenuItems = useMemo((): ScmMenuItem[] => {
		const items: ScmMenuItem[] = [];
		// 存储库子菜单：仅多仓库时展示；勾选 = 当前可见；仅剩一个可见仓库时禁用隐藏动作
		if (graphRepos.length > 1) {
			const visibleCount = graphRepos.filter((r) => !scmViewPrefs.hiddenRepos.includes(r.rootKey)).length;
			items.push({
				key: 'repositories',
				label: t('scm.viewSort.repositories'),
				children: graphRepos.map((r) => {
					const visible = !scmViewPrefs.hiddenRepos.includes(r.rootKey);
					return {
						key: r.rootKey,
						label: r.name,
						checked: visible,
						disabled: visible && visibleCount <= 1,
						onClick: () => scmViewPrefs.toggleRepoVisibility(r.rootKey),
					};
				}),
			});
		}
		items.push(
			// 视图模式组：树/列表互斥勾选
			{
				key: 'viewTree',
				label: t('scm.viewSort.viewAsTree'),
				checked: scmViewPrefs.viewMode === 'tree',
				separatorBefore: true,
				onClick: () => scmViewPrefs.setViewMode('tree'),
			},
			{
				key: 'viewList',
				label: t('scm.viewSort.viewAsList'),
				checked: scmViewPrefs.viewMode === 'list',
				onClick: () => scmViewPrefs.setViewMode('list'),
			},
			// 排序组：仅列表模式生效（树模式固定目录优先 + 名称），与源码管理视图行为一致
			{
				key: 'sortPath',
				label: t('scm.viewSort.sortByPath'),
				checked: scmViewPrefs.sortKey === 'path',
				disabled: scmViewPrefs.viewMode !== 'list',
				separatorBefore: true,
				onClick: () => scmViewPrefs.setSortKey('path'),
			},
			{
				key: 'sortName',
				label: t('scm.viewSort.sortByName'),
				checked: scmViewPrefs.sortKey === 'name',
				disabled: scmViewPrefs.viewMode !== 'list',
				onClick: () => scmViewPrefs.setSortKey('name'),
			},
			{
				key: 'sortStatus',
				label: t('scm.viewSort.sortByStatus'),
				checked: scmViewPrefs.sortKey === 'status',
				disabled: scmViewPrefs.viewMode !== 'list',
				onClick: () => scmViewPrefs.setSortKey('status'),
			},
			// 恒显行内操作开关（scm.alwaysShowActions）
			{
				key: 'alwaysShowActions',
				label: t('scm.viewSort.alwaysShowActions'),
				checked: scmViewPrefs.alwaysShowActions,
				separatorBefore: true,
				onClick: () => scmViewPrefs.setAlwaysShowActions(!scmViewPrefs.alwaysShowActions),
			},
			// 自动定位活动文件开关（scm.autoReveal）
			{
				key: 'autoReveal',
				label: t('scm.viewSort.autoReveal'),
				checked: scmViewPrefs.autoReveal,
				onClick: () => scmViewPrefs.setAutoReveal(!scmViewPrefs.autoReveal),
			},
		);
		return items;
	}, [t, graphRepos, scmViewPrefs]);

	return (
		<>
			<div className="ref-editor-sidebar-section-bar">
				<div className="ref-editor-sidebar-section-title">
					<span className="ref-editor-sidebar-section-name">{t('app.tabGit')}</span>
				</div>
				{hasShellAndWorkspace ? (
					<div className="ref-editor-sidebar-section-actions">
						{/* info 变更面板视图模式切换（树/列表互斥） */}
						<div className="ref-scm-view-toggle" role="group" aria-label={t('scm.viewSort.viewAsTree')}>
							<button
								type="button"
								className={`ref-scm-view-toggle-btn ${scmViewPrefs.viewMode === 'tree' ? 'is-active' : ''}`}
								aria-pressed={scmViewPrefs.viewMode === 'tree'}
								title={t('scm.viewSort.viewAsTree')}
								onClick={() => scmViewPrefs.setViewMode('tree')}
							>
								⊞
							</button>
							<button
								type="button"
								className={`ref-scm-view-toggle-btn ${scmViewPrefs.viewMode === 'list' ? 'is-active' : ''}`}
								aria-pressed={scmViewPrefs.viewMode === 'list'}
								title={t('scm.viewSort.viewAsList')}
								onClick={() => scmViewPrefs.setViewMode('list')}
							>
								☰
							</button>
						</div>
						{/* info 列表模式排序键子菜单（path/name/status；树模式固定目录优先 + 名称） */}
						<Dropdown
							trigger={['click']}
							// info 挂载到父容器内，避免跨窗口遮挡（Modal getContainer 约定）
							getPopupContainer={(node) => node.parentElement ?? document.body}
							menu={{
								items: [
									{ key: 'path', label: t('scm.viewSort.sortByPath') },
									{ key: 'name', label: t('scm.viewSort.sortByName') },
									{ key: 'status', label: t('scm.viewSort.sortByStatus') },
								],
								selectable: true,
								selectedKeys: [scmViewPrefs.sortKey],
								onClick: ({ key }) => scmViewPrefs.setSortKey(key as 'path' | 'name' | 'status'),
							}}
						>
							<button
								type="button"
								className="ref-editor-sidebar-action"
								aria-label={t('scm.viewSort.sortByPath')}
								title={t('scm.viewSort.sortByPath')}
								disabled={scmViewPrefs.viewMode !== 'list'}
							>
								↕
							</button>
						</Dropdown>
						<button
							type="button"
							className="ref-editor-sidebar-action"
							aria-label={t('app.explorerRefreshAria')}
							title={t('common.refresh')}
							onClick={() => {
								void refreshGit();
								// info 刷新时同步重拉全部参考根的只读状态
								for (const ref of referenceFolders) {
									void refreshReferenceStatus(ref.rootKey);
								}
							}}
						>
							<IconRefresh />
						</button>
					</div>
				) : null}
			</div>
			{/* Git 视图顶部进度条：任一需显示进度的写操作进行中即展示（结束 300ms 防抖收起） */}
			{hasShellAndWorkspace ? <ScmProgressBar /> : null}
			{!hasShellAndWorkspace ? (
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
			) : (
				<div
					className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list"
					// info 空白区域右键弹视图/排序菜单（子行/按钮的右键在其内部自行处理）
					onContextMenu={onPaneContextMenu}
					// info 分组/输入框键盘导览（VS Code：Ctrl+Shift+↑/↓ 聚焦分组、Ctrl+Shift+PageUp/PageDown 聚焦输入框）
					onKeyDown={(e) => {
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
					}}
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
								repoName={mainRepoName}
								shell={shell}
								branch={gitBranch}
								staged={gitStagedRels}
								unstaged={gitUnstagedRels}
								untracked={gitUntrackedRels}
								conflicts={gitConflictRels}
								pathStatus={gitPathStatus}
								branchList={gitBranchList}
								branchListCurrent={gitBranchListCurrent}
								onCheckoutBranch={(name) => void scmActions.checkoutBranch(name)}
								actions={scmActions}
								onRefresh={() => {
									void refreshGit();
									// info 组头刷新与顶栏同语义：同步重拉全部参考根的只读状态
									for (const ref of referenceFolders) {
										void refreshReferenceStatus(ref.rootKey);
									}
								}}
								onOpenFile={onExplorerOpenFile}
								onOpenChange={onOpenScmDiff}
							onOpenMergeEditor={(rel) => onOpenScmMergeEditor(rel, 'main')}
								copyPath={(rel) => {
									void shell?.invoke('clipboard:writeText', `${workspace ?? ''}/${rel}`);
								}}
								reveal={(rel) => {
									void shell?.invoke('shell:revealAbsolutePath', `${workspace ?? ''}/${rel}`);
								}}
								viewMode={scmViewPrefs.viewMode}
								sortKey={scmViewPrefs.sortKey}
								onOpenMultiDiff={(rels) => onOpenScmMultiDiff(rels, 'main')}
								revealRel={scmViewPrefs.autoReveal && activeRootKey === 'main' ? activeRel : undefined}
								sync={gitSync}
							/>
						)
					) : null}
					{/* 参考项目组 × N（与主项目组同级，仓库行各自独立折叠；隐藏的仓库不渲染） */}
					{visibleReferenceFolders.map((ref) => renderReferenceGroup(ref))}
					{/* 全部可见仓库均无变更的空态 */}
					{gitUnavailableReason === 'none' && !mainRepoHidden && gitChangedPaths.length === 0 && !hasRefChanges ? (
						<div className="ref-editor-sidebar-file-list">
							<div className="ref-editor-sidebar-empty">
								<p className="ref-editor-sidebar-empty-copy">{t('app.gitNoChanges')}</p>
							</div>
						</div>
					) : null}
				</div>
			)}
			{/* 提交画布固定底部（独立面板分割区域，不随变更列表滚动；折叠头可收起，多仓库点击选择器切换） */}
			{hasShellAndWorkspace ? (
				<div className="ref-scm-graph-dock">
					<div className="ref-scm-graph-dock-bar">
						<button
							type="button"
							className="ref-scm-graph-dock-toggle"
							aria-expanded={graphOpen}
							onClick={() => setGraphOpen(!graphOpen)}
						>
							<span className={`ref-search-group-chev ${graphOpen ? '' : 'is-collapsed'}`}>▸</span>
							<span className="ref-scm-graph-dock-title">{t('scm.graphView')}</span>
						</button>
						{/* info 提交内容视图模式切换（树/列表互斥） */}
						<div className="ref-scm-view-toggle" role="group" aria-label={t('scm.viewSort.viewAsTree')}>
							<button
								type="button"
								className={`ref-scm-view-toggle-btn ${scmViewPrefs.historyViewMode === 'tree' ? 'is-active' : ''}`}
								aria-pressed={scmViewPrefs.historyViewMode === 'tree'}
								title={t('scm.viewSort.viewAsTree')}
								onClick={() => scmViewPrefs.setHistoryViewMode('tree')}
							>
								⊞
							</button>
							<button
								type="button"
								className={`ref-scm-view-toggle-btn ${scmViewPrefs.historyViewMode === 'list' ? 'is-active' : ''}`}
								aria-pressed={scmViewPrefs.historyViewMode === 'list'}
								title={t('scm.viewSort.viewAsList')}
								onClick={() => scmViewPrefs.setHistoryViewMode('list')}
							>
								☰
							</button>
						</div>
						{graphRepoPickerVisible ? (
							<Dropdown
								trigger={['click']}
								// info 挂载到父容器内，避免跨窗口遮挡（Modal getContainer 约定）
								getPopupContainer={(node) => node.parentElement ?? document.body}
								menu={{
									items: graphRepos.map((r) => ({
										key: r.rootKey,
										label: r.rootKey === activeGraphRoot.rootKey ? `✓ ${r.name}` : r.name,
									})),
									onClick: ({ key }) => setGraphRootKey(String(key)),
								}}
							>
								<button type="button" className="ref-scm-graph-dock-repo" title={t('scm.graphRepoPicker')}>
									{activeGraphRoot.name}
								</button>
							</Dropdown>
						) : null}
					</div>
					{graphOpen ? (
						<ScmGraphView
							key={activeGraphRoot.rootKey}
							shell={shell}
							rootKey={activeGraphRoot.rootKey}
							onActionError={onGitActionError}
							onActionInfo={onGitActionInfo}
							onActionDone={() => void refreshGit()}
							onOpenCommitFile={onOpenCommitFile}
							historyViewMode={scmViewPrefs.historyViewMode}
							sync={activeGraphRoot.rootKey === 'main' ? gitSync : referenceSyncStatus[activeGraphRoot.rootKey]}
						/>
					) : null}
				</div>
			) : null}
			{/* Git 日志面板：常驻底部命令输出流（默认折叠，展开后增量追加并自动滚动） */}
			{hasShellAndWorkspace ? (
				<GitOutputPanel
					shell={shell}
					rootKey={activeGraphRoot.rootKey}
					t={t}
					expanded={gitLogExpanded}
					onToggle={() => (gitLogExpanded ? collapseGitLogPanel() : expandGitLogPanel())}
				/>
			) : null}
			{/* 空白区域右键菜单（存储库可见性 / 树列表切换 / 排序键） */}
			{viewMenu ? <ScmContextMenu x={viewMenu.x} y={viewMenu.y} items={viewMenuItems} onClose={() => setViewMenu(null)} /> : null}
		</>
);
});

/** 仅订阅 Git Files，使资源管理器装饰与左侧栏其它区（search/git tab）在 fullStatus 时解耦 */
const EditorWorkspaceExplorerGate = memo(function EditorWorkspaceExplorerGate({
	shell,
	workspace,
	editorSidebarSelectedRel,
	editorSidebarSelectedRootKey,
	workspaceExplorerActions,
	onExplorerOpenFile,
	treeRef,
	clipboard,
	setClipboard,
	onFindInFolder,
}: {
	shell: Shell;
	workspace: string;
	editorSidebarSelectedRel: string;
	editorSidebarSelectedRootKey: string;
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	onExplorerOpenFile: (rel: string) => void;
	treeRef: React.Ref<WorkspaceExplorerHandle>;
	clipboard: ExplorerClipboardState;
	setClipboard: (c: ExplorerClipboardState) => void;
	onFindInFolder: (dirRel: string) => void;
}) {
	const { gitPathStatus } = useAppShellGitFiles();
	const { treeEpoch } = useAppShellGitMeta();
	return (
		<WorkspaceExplorer
			key={workspace}
			ref={treeRef}
			shell={shell}
			pathStatus={gitPathStatus}
			// info 激活 tab 归属主根时才下发定位（参考项目 tab 定位到对应参考树）
			selectedRel={editorSidebarSelectedRootKey === MAIN_ROOT_KEY ? editorSidebarSelectedRel : ''}
			treeEpoch={treeEpoch}
			onOpenFile={onExplorerOpenFile}
			directoryIconMode="hidden"
			indentBase={0}
			indentStep={8}
			explorerActions={workspaceExplorerActions}
			clipboard={clipboard}
			setClipboard={setClipboard}
			onFindInFolder={onFindInFolder}
		/>
	);
});

interface EditorLeftSidebarProps {
	shell: Shell | undefined;
	workspace: string | null;
	ipcOk: string;
	editorLeftSidebarView: 'explorer' | 'search' | 'git' | 'extensions';
	setEditorLeftSidebarView: (v: 'explorer' | 'search' | 'git' | 'extensions') => void;
	editorExplorerCollapsed: boolean;
	toggleEditorExplorerCollapsed: () => void;
	editorSidebarWorkspaceLabel: string;
	editorSidebarSelectedRel: string;
	/** 激活 tab 归属根键（主根或参考根；驱动资源管理器定位下发到对应树） */
	editorSidebarSelectedRootKey: string;
	editorExplorerScrollRef: RefObject<HTMLDivElement | null>;
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	/** 参考树动作集工厂依赖（参考项渲染处按 rootKey 调纯工厂，操作项与主树一致） */
	referenceActionDeps: WorkspaceExplorerActionDeps;
	/** 资源管理器剪贴板状态（主树与参考树共享） */
	explorerClipboard: ExplorerClipboardState;
	setExplorerClipboard: (c: ExplorerClipboardState) => void;
	/** Find in Folder 范围（null=全工作区） */
	explorerFindScope: ExplorerFindScope;
	setExplorerFindScope: (s: ExplorerFindScope) => void;
	/** 搜索视图 seed 查询（quickOpen % 模式注入） */
	searchSeedQuery: string;
	/** seed 已消费（父层清空 draft） */
	onSearchSeedConsumed: () => void;
	/** openTabs（搜索面板替换跳过判定） */
	openTabs: EditorTab[];
	/** 激活编辑器缓冲替换（AppMainWorkspace 实现） */
	replaceInActiveBuffer: (rootKey: string, rel: string, fn: (text: string) => { text: string; count: number }) => Promise<{ handled: boolean; count: number }>;
	/** 打开匹配行（tab 携带 rootKey 与 revealLine；selection 提供时按匹配区间选中） */
	onOpenMatchAtLine: (
		rel: string,
		rootKey: string,
		line: number,
		selection?: { startColumn: number; endColumn: number },
	) => void;
	/** 全文替换成功后收尾（git/SCM 联动刷新） */
	onAfterContentReplace: () => void;
	/** 搜索结果多光标：把某文件内全部命中放到编辑器光标处 */
	onAddCursorsAtMatches: (rel: string, rootKey: string, matches: Array<{ line: number; startColumn: number; endColumn: number }>) => void;
	/** 轻提示通道（替换计数/跳过提示） */
	notifySearch: (msg: string) => void;
	/** 多根展示名（rootKey → basename） */
	rootNameOf: (rootKey: string) => string;
	fileMenuNewFile: () => void;
	revealWorkspaceInOs: (path: string) => void;
	onExplorerOpenFile: (rel: string) => void;
	setWorkspacePickerOpen: (v: boolean) => void;
	openSettingsPage: (nav: SettingsNavId) => void;
	/** 多根 folder 列表（主项目 + 参考项目） */
	folders: YunaFolder[];
	/** 参考项目增删请求进行中（按钮 loading） */
	referenceActionBusy: boolean;
	/** 添加参考项目（toast 由父层统一反馈），返回成功与否 */
	onAddReferenceFolder: (absPath: string) => Promise<boolean>;
	/** 移除参考项目（toast 由父层统一反馈） */
	onRemoveReferenceFolder: (rootKey: string) => Promise<boolean>;
	/** 打开参考项目内文件（编辑器 tab 携带 rootKey） */
	onExplorerReferenceOpenFile: (rel: string, rootKey: string) => void;
	/** 参考项目只读 git 徽标（rootKey → pathStatus；仅驱动树行徽标） */
	referencePathStatus: Record<string, Record<string, { xy: string; label: string }>>;
	/** 参考项目徽标状态刷新（添加/折叠展开时调用） */
	onRefreshReferenceStatus: (rootKey: string) => void;
	/** Git 面板桥接 props（AppMainWorkspace 统一组装，editor/agent 两布局共用同一份） */
	gitPaneProps: EditorGitPaneProps;
}

export const EditorLeftSidebar = memo(function EditorLeftSidebar({
	shell,
	workspace,
	ipcOk,
	editorLeftSidebarView,
	setEditorLeftSidebarView,
	editorExplorerCollapsed,
	toggleEditorExplorerCollapsed,
	editorSidebarWorkspaceLabel,
	editorSidebarSelectedRel,
	editorSidebarSelectedRootKey,
	editorExplorerScrollRef,
	workspaceExplorerActions,
	referenceActionDeps,
	explorerClipboard,
	setExplorerClipboard,
	explorerFindScope,
	setExplorerFindScope,
	searchSeedQuery,
	onSearchSeedConsumed,
	openTabs,
	replaceInActiveBuffer,
	onOpenMatchAtLine,
	onAfterContentReplace,
	onAddCursorsAtMatches,
	notifySearch,
	rootNameOf,
	revealWorkspaceInOs,
	onExplorerOpenFile,
	setWorkspacePickerOpen,
	openSettingsPage,
	folders,
	referenceActionBusy,
	onAddReferenceFolder,
	onRemoveReferenceFolder,
	onExplorerReferenceOpenFile,
	referencePathStatus,
	onRefreshReferenceStatus,
	gitPaneProps,
}: EditorLeftSidebarProps) {
	const { t } = useI18n();
	const hasShellAndWorkspace = Boolean(shell && workspace);
	// 主项目失联（exists=false）：主树降级灰态提示，不再渲染文件树（不发起 fs 请求）
	const mainFolderMissing = useMemo(
		() => folders.some((f) => f.kind === 'main' && f.exists === false),
		[folders]
	);
	const activateGitView = useCallback(() => {
		setEditorLeftSidebarView('git');
	}, [setEditorLeftSidebarView]);

	// 参考项目列表（主项目不在此渲染，主 section 恒在顶部）
	const referenceFolders = useMemo(() => folders.filter((f) => f.kind === 'reference'), [folders]);
	// 参考项目 section 折叠状态（rootKey 集合，默认展开）
	const [collapsedRefKeys, setCollapsedRefKeys] = useState<ReadonlySet<string>>(new Set());
	// 添加参考项目弹层选择器请求进行中
	const [pickerBusy, setPickerBusy] = useState(false);
	// 主树 ref（标题栏 inline 新建/折叠全部）
	const mainTreeRef = useRef<WorkspaceExplorerHandle>(null);
	// 参考树 ref 集（rootKey → handle；折叠全部联动）
	const refTreeRefsRef = useRef<Map<string, WorkspaceExplorerHandle>>(new Map());

	/** 折叠主树 + 全部参考树（与 VS Code 多根 collapse all 一致） */
	const collapseAllTrees = useCallback(() => {
		mainTreeRef.current?.collapseAll();
		for (const handle of refTreeRefsRef.current.values()) {
			handle.collapseAll();
		}
	}, []);

	/** 目录行「在文件夹中查找」：置范围并切搜索视图 */
	const handleExplorerFindInFolder = useCallback(
		(rootKeyOfTree: string | undefined, dirRel: string) => {
			setExplorerFindScope({ rootKey: rootKeyOfTree ?? 'main', dirRel });
			setEditorLeftSidebarView('search');
		},
		[setExplorerFindScope, setEditorLeftSidebarView]
	);

	/**
	 * 侧栏兜底：拖拽悬停即阻止浏览器默认导航。
	 * 具体投放语义（树根/目录行导入、仓内移动）由资源管理器树内的投放目标处理，本层不做任何添加动作。
	 */
	const handleSidebarDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
		const types = Array.from(e.dataTransfer.types);
		if (isExternalFilesDrag(types) || isInternalExplorerDrag(types)) {
			e.preventDefault();
		}
	}, []);

	/** 侧栏兜底：落在树外的放下仅阻止默认行为（防渲染进程被文件拖放导航走） */
	const handleSidebarDrop = useCallback((e: DragEvent<HTMLDivElement>) => {
		e.preventDefault();
	}, []);

	/** "+" 按钮：原生目录选择 → 添加为参考项目 */
	const handlePickReferenceFolder = useCallback(async () => {
		if (!shell || pickerBusy || referenceActionBusy) {
			return;
		}
		setPickerBusy(true);
		try {
			// info 添加参考项目仅需路径：用纯选择语义 pickDirectory，避免 pickFolder 的挂载副作用把所选目录顶成主项目
			const r = (await shell.invoke('workspace:pickDirectory')) as {
				ok?: boolean;
				canceled?: boolean;
				path?: string;
			};
			if (r?.ok && r.path) {
				await onAddReferenceFolder(r.path);
			}
		} finally {
			setPickerBusy(false);
		}
	}, [shell, pickerBusy, referenceActionBusy, onAddReferenceFolder]);

	/** 切换参考项目 section 折叠 */
	const toggleRefCollapsed = useCallback((rootKey: string) => {
		setCollapsedRefKeys((prev) => {
			const next = new Set(prev);
			if (next.has(rootKey)) {
				next.delete(rootKey);
			} else {
				next.add(rootKey);
			}
			return next;
		});
	}, []);

	return (
		<div className="ref-left-editor-nest">
			<div className="ref-editor-activity-bar" aria-label={t('app.rightSidebarViews')}>
				<button
					type="button"
					className={`ref-editor-sidebar-tab ${editorLeftSidebarView === 'explorer' ? 'is-active' : ''}`}
					title={t('app.tabExplorer')}
					aria-label={t('app.tabExplorer')}
					aria-pressed={editorLeftSidebarView === 'explorer'}
					onClick={() => setEditorLeftSidebarView('explorer')}
				>
					<IconExplorer />
				</button>
				<button
					type="button"
					className={`ref-editor-sidebar-tab ${editorLeftSidebarView === 'search' ? 'is-active' : ''}`}
					title={t('app.tabSearch')}
					aria-label={t('app.tabSearch')}
					aria-pressed={editorLeftSidebarView === 'search'}
					onClick={() => setEditorLeftSidebarView('search')}
				>
					<IconSearch />
				</button>
				<EditorGitTabButton
					isActive={editorLeftSidebarView === 'git'}
					onActivate={activateGitView}
				/>
				{/* info 扩展视图入口：位于源代码管理之下（与 VS Code 活动栏顺序一致） */}
				<button
					type="button"
					className={`ref-editor-sidebar-tab ${editorLeftSidebarView === 'extensions' ? 'is-active' : ''}`}
					title={t('extensions.title')}
					aria-label={t('extensions.title')}
					aria-pressed={editorLeftSidebarView === 'extensions'}
					onClick={() => setEditorLeftSidebarView('extensions')}
				>
					<IconExtensions />
				</button>
				<div className="ref-editor-activity-spacer" aria-hidden />
				<button
					type="button"
					className="ref-editor-sidebar-tab"
					title={t('settings.nav.plugins')}
					aria-label={t('settings.nav.plugins')}
					onClick={() => openSettingsPage('plugins')}
				>
					<IconPlugin />
				</button>
				<button
					type="button"
					className="ref-editor-sidebar-tab"
					title={t('app.openWorkspace')}
					aria-label={t('app.openWorkspace')}
					onClick={() => setWorkspacePickerOpen(true)}
				>
					<IconChevron />
				</button>
			</div>

			<div className="ref-editor-sidebar-pane">
				{editorLeftSidebarView === 'explorer' ? (
					<>
						<div className="ref-editor-sidebar-section-bar">
							<button
								type="button"
								className="ref-editor-sidebar-section-toggle"
								onClick={(event) => {
									event.currentTarget.blur();
									toggleEditorExplorerCollapsed();
								}}
								aria-expanded={!editorExplorerCollapsed}
							>
								<div className="ref-editor-sidebar-section-title">
									<IconChevron className="ref-editor-sidebar-section-chevron" />
									<span
										className={`ref-editor-sidebar-section-name ref-editor-sidebar-section-name--project ${mainFolderMissing ? 'is-missing' : ''}`}
									>
										{editorSidebarWorkspaceLabel}
										{mainFolderMissing ? t('app.folderMissingSuffix') : ''}
									</span>
								</div>
							</button>
							{hasShellAndWorkspace ? (
							<div className="ref-editor-sidebar-section-actions">
								{/* 标题栏按钮与 VS Code 顺序一致：新建文件 / 新建文件夹 / 刷新 / 折叠全部 / 打开工作区 / OS 显示 */}
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('app.fileMenu.newFile')}
									aria-label={t('app.fileMenu.newFile')}
									onClick={() => mainTreeRef.current?.beginCreate('file')}
								>
									<IconNewFile />
								</button>
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('explorer.ctx.newFolder')}
									aria-label={t('explorer.ctx.newFolder')}
									onClick={() => mainTreeRef.current?.beginCreate('dir')}
								>
									<IconNewFolder />
								</button>
								<EditorExplorerGitRefreshButton />
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('explorer.collapseAllTitle')}
									aria-label={t('explorer.collapseAllTitle')}
									onClick={collapseAllTrees}
								>
									<IconCollapseAll />
								</button>
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('app.openWorkspace')}
									aria-label={t('app.openWorkspace')}
									onClick={() => setWorkspacePickerOpen(true)}
								>
									<IconChevron />
								</button>
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('app.workspaceMenuOpenInExplorer')}
									aria-label={t('app.workspaceMenuOpenInExplorer')}
									onClick={() => revealWorkspaceInOs(workspace!)}
								>
									<IconArrowUpRight />
								</button>
							</div>
						) : null}
						</div>
						<div
							ref={editorExplorerScrollRef}
							className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--explorer"
							onDragOver={handleSidebarDragOver}
							onDrop={handleSidebarDrop}
						>
							{hasShellAndWorkspace ? (
								<>
									{/* info 主项目独立分节：折叠仅收起本体文件树，参考项目分节保持可见 */}
									<div
										className={`ref-editor-section-body ${editorExplorerCollapsed ? 'is-collapsed' : ''}`}
									>
										{mainFolderMissing ? (
											// info 主项目失联：灰态提示替代文件树（不发起 fs 请求）
											<div className="ref-explorer-tree">
												<div className="ref-explorer-empty is-missing">{t('app.folderMissingHint')}</div>
											</div>
										) : (
											<EditorWorkspaceExplorerGate
												shell={shell!}
												workspace={workspace!}
												editorSidebarSelectedRel={editorSidebarSelectedRel}
												editorSidebarSelectedRootKey={editorSidebarSelectedRootKey}
												workspaceExplorerActions={workspaceExplorerActions}
												onExplorerOpenFile={onExplorerOpenFile}
												treeRef={mainTreeRef}
												clipboard={explorerClipboard}
												setClipboard={setExplorerClipboard}
												onFindInFolder={(dirRel) => handleExplorerFindInFolder(undefined, dirRel)}
											/>
										)}
									</div>
									{referenceFolders.map((ref) => {
										const refCollapsed = collapsedRefKeys.has(ref.rootKey);
										return (
											<div className="ref-reference-section" key={ref.rootKey}>
											<div className="ref-reference-section-bar">
												<button
													type="button"
													className="ref-editor-sidebar-section-toggle"
													onClick={(event) => {
														event.currentTarget.blur();
														toggleRefCollapsed(ref.rootKey);
														// info 展开时刷新只读徽标（懒加载，避免无谓轮询）；失联 folder 不发起请求
														if (ref.exists !== false && collapsedRefKeys.has(ref.rootKey)) {
															onRefreshReferenceStatus(ref.rootKey);
														}
													}}
													aria-expanded={!refCollapsed}
												>
													<div className="ref-editor-sidebar-section-title">
														<IconChevron className="ref-editor-sidebar-section-chevron" />
														<span
															className={`ref-editor-sidebar-section-name ref-editor-sidebar-section-name--project ${ref.exists === false ? 'is-missing' : ''}`}
														>
															{ref.name}
															{ref.exists === false ? t('app.folderMissingSuffix') : ''}
														</span>
													</div>
												</button>
												{ref.exists !== false ? (
													<div className="ref-editor-sidebar-section-actions">
														{/* info 工具栏与主项目分节语义一致（按子项目自身 rootKey 生效）；失联 folder 不渲染 */}
														<button
															type="button"
															className="ref-editor-sidebar-action"
															title={t('app.fileMenu.newFile')}
															aria-label={t('app.fileMenu.newFile')}
															onClick={() => refTreeRefsRef.current.get(ref.rootKey)?.beginCreate('file')}
														>
															<IconNewFile />
														</button>
														<button
															type="button"
															className="ref-editor-sidebar-action"
															title={t('explorer.ctx.newFolder')}
															aria-label={t('explorer.ctx.newFolder')}
															onClick={() => refTreeRefsRef.current.get(ref.rootKey)?.beginCreate('dir')}
														>
															<IconNewFolder />
														</button>
														<button
															type="button"
															className="ref-editor-sidebar-action"
															title={t('common.refresh')}
															aria-label={t('common.refresh')}
															onClick={() => onRefreshReferenceStatus(ref.rootKey)}
														>
															<IconRefresh />
														</button>
														<button
															type="button"
															className="ref-editor-sidebar-action"
															title={t('explorer.collapseAllTitle')}
															aria-label={t('explorer.collapseAllTitle')}
															onClick={() => refTreeRefsRef.current.get(ref.rootKey)?.collapseAll()}
														>
															<IconCollapseAll />
														</button>
														<button
															type="button"
															className="ref-editor-sidebar-action"
															title={t('app.workspaceMenuOpenInExplorer')}
															aria-label={t('app.workspaceMenuOpenInExplorer')}
															onClick={() => revealWorkspaceInOs(ref.absPath)}
														>
															<IconArrowUpRight />
														</button>
													</div>
												) : null}
												<button
													type="button"
													className="ref-reference-remove"
													title={t('app.referenceRemoveTitle')}
													aria-label={t('app.referenceRemoveTitle')}
													disabled={referenceActionBusy}
													onClick={() => {
														void onRemoveReferenceFolder(ref.rootKey);
													}}
												>
													×
												</button>
											</div>
												{!refCollapsed ? (
													<WorkspaceExplorer
														key={ref.rootKey}
														ref={(handle) => {
															if (handle) {
																refTreeRefsRef.current.set(ref.rootKey, handle);
															} else {
																refTreeRefsRef.current.delete(ref.rootKey);
															}
														}}
														shell={shell!}
														pathStatus={referencePathStatus[ref.rootKey] ?? {}}
														// info 激活 tab 归属本参考根时下发定位（VSCode reveal 语义）
														selectedRel={editorSidebarSelectedRootKey === ref.rootKey ? editorSidebarSelectedRel : ''}
														treeEpoch={0}
														onOpenFile={(rel) => onExplorerReferenceOpenFile(rel, ref.rootKey)}
														directoryIconMode="hidden"
														indentBase={0}
														indentStep={8}
														rootKey={ref.rootKey}
														// info 失联 folder 降级：灰态提示且不发起 fs 请求
														folderMissing={ref.exists === false}
														// info 参考树与主树动作集等价（同一工厂按 rootKey 构造）
														explorerActions={
															ref.exists === false
																? null
																: buildWorkspaceExplorerActions({ ...referenceActionDeps, rootKey: ref.rootKey })
														}
														clipboard={explorerClipboard}
														setClipboard={setExplorerClipboard}
														onFindInFolder={(dirRel) => handleExplorerFindInFolder(ref.rootKey, dirRel)}
													/>
												) : null}
											</div>
										);
									})}
									{/* 参考项目区尾部 "+"：添加参考项目（自标题栏迁入） */}
									<button
										type="button"
										className="ref-reference-add-btn"
										title={t('app.addReferenceFolderTitle')}
										aria-label={t('app.addReferenceFolderTitle')}
										disabled={referenceActionBusy || pickerBusy}
										onClick={() => {
											void handlePickReferenceFolder();
										}}
									>
										<IconPlus />
									</button>
								</>
							) : (
								<div className="ref-editor-sidebar-empty">
									<p className="ref-editor-sidebar-empty-copy">{t('app.explorerPlaceholder')}</p>
									<button
										type="button"
										className="ref-open-workspace ref-open-workspace--inline"
										onClick={() => setWorkspacePickerOpen(true)}
									>
										{t('app.openWorkspace')}
									</button>
									<div className="ref-ipc-hint">{ipcOk}</div>
								</div>
							)}
						</div>
					</>
				) : null}

				{editorLeftSidebarView === 'search' ? (
				<>
					<div className="ref-editor-sidebar-section-bar">
						<div className="ref-editor-sidebar-section-title">
							<span className="ref-editor-sidebar-section-name">{t('app.tabSearch')}</span>
						</div>
					</div>
					{hasShellAndWorkspace ? (
						<SearchPanel
							shell={shell}
							findScope={explorerFindScope}
							onClearFindScope={() => setExplorerFindScope(null)}
							seedQuery={searchSeedQuery}
							onSeedConsumed={onSearchSeedConsumed}
							openTabs={openTabs}
							replaceInActiveBuffer={replaceInActiveBuffer}
							onOpenMatch={onOpenMatchAtLine}
							onAfterReplace={onAfterContentReplace}
							onAddCursorsAtMatches={onAddCursorsAtMatches}
							notify={notifySearch}
							rootNameOf={rootNameOf}
							openSettingsPage={openSettingsPage}
						/>
					) : (
						<div className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list">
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
					)}
				</>
			) : null}

				{editorLeftSidebarView === 'git' ? (
					<EditorLeftSidebarGitPane {...gitPaneProps} />
				) : null}

				{editorLeftSidebarView === 'extensions' ? <ExtensionsPane shell={shell} /> : null}
			</div>
		</div>
	);
});
