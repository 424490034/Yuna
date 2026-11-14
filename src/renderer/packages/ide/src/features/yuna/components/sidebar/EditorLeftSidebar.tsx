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
	IconChevron,
	IconExplorer,
	IconExtensions,
	IconGitSCM,
	IconPlugin,
	IconSearch,
	IconWarning,
} from '../common/icons';
import { useWorkspaceProblems } from '../../hooks/useWorkspaceProblems';
import { EditorLeftSidebarProblemsPane } from './EditorLeftSidebarProblemsPane';
import type { SettingsNavId } from '../settings/SettingsPage';
import { ExplorerTree } from '../../explorer/ExplorerTree';
import { ExplorerOpenEditors } from '../../explorer/components/ExplorerOpenEditors';
import { ExplorerCodicon, CodiconCode } from '../../explorer/ExplorerCodicon';
import { ExplorerIconFonts } from '../../explorer/fileIcons';
import type { ExplorerRevealTarget } from '../../explorer/explorerRevealTarget';
import type { ExplorerSortOrder } from '../../explorer/explorerSort';
import { useExplorerSortPrefs } from '../../explorer/explorerSortPrefs';
import { explorerViewSettingsFromEditorSettings } from '../../explorer/explorerSettings';
import type { EditorSettings } from '../editor/EditorSettingsPanel';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';
import '../../explorer/styles/vscodeExplorerChrome.css';
import type {
	WorkspaceExplorerActions,
	WorkspaceExplorerHandle,
	ExplorerClipboardState,
	ExplorerFindScope,
} from '../../explorer/types';
import { buildWorkspaceExplorerActions, type WorkspaceExplorerActionDeps } from '../../hooks/useWorkspaceExplorerActions';
import { isExternalFilesDrag, isInternalExplorerDrag } from '../../utils/explorerDropImport';
import { ScmMainGroup } from './ScmMainGroup';
import { ReferenceScmGroup } from './ReferenceScmGroup';
import { ScmGraphSection } from './scm/views/ScmGraphSection';
import { ScmRepositoriesSection } from './scm/views/ScmRepositoriesSection';
import { ScmTimelineSection } from './scm/timeline/ScmTimelineSection';
import { ScmProgressBar } from './ScmProgressBar';
import { GitOutputPanel } from './GitOutputPanel';
import { collapseGitLogPanel, expandGitLogPanel, useGitLogPanelExpanded } from '../../hooks/useGitCommandLog';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';
import { ScmCodicon } from './scm/ScmCodicon';
import { buildScmTitleMenuItems } from './scm/scmTitleMenu';
import { useScmTitleMenuActions } from './scm/titleMenu/useScmTitleMenuActions';
import { ScmTitleMenuDialogs } from './scm/titleMenu/ScmTitleMenuDialogs';
import type { ScmChangesCommand, ScmCommitCommand } from './scm/titleMenu/scmActionMenu';
import { SearchPanel } from './SearchPanel';
import { ExtensionsPane } from '../extensions/ExtensionsPane';
import { useReferenceGitActions } from '../../hooks/useReferenceGitActions';
import { useScmWriteActions } from '../../hooks/useScmWriteActions';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import type { ScmRepositoriesRepoInput, ScmRepositoriesRepoView } from './scm/repositories/types';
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

/** 资源管理器刷新按钮：刷新回调由父层注入（git 徽标 + 主树/参考树全量重拉）。 */
const EditorExplorerGitRefreshButton = memo(function EditorExplorerGitRefreshButton({ onRefresh }: { onRefresh: () => void }) {
	const { t } = useAppShellChromeCore();
	return (
		<button
			type="button"
			className="ref-editor-sidebar-action"
			aria-label={t('app.explorerRefreshAria')}
			title={t('common.refresh')}
			onClick={onRefresh}
		>
			<ExplorerCodicon code={CodiconCode.refresh} />
		</button>
	);
});

/** 排序模式下拉（五种模式；modified 需主进程附带 mtime）。 */
const EditorExplorerSortMenu = memo(function EditorExplorerSortMenu() {
	const { t } = useAppShellChromeCore();
	// 排序偏好（模块级外部 store + localStore 持久化）
	const { sortOrder, setSortOrder } = useExplorerSortPrefs();
	// 五种模式菜单项
	const items = useMemo(
		() => [
			{ key: 'default', label: `${sortOrder === 'default' ? '✓ ' : ''}${t('explorer.sortDefault')}` },
			{ key: 'mixed', label: `${sortOrder === 'mixed' ? '✓ ' : ''}${t('explorer.sortMixed')}` },
			{ key: 'filesFirst', label: `${sortOrder === 'filesFirst' ? '✓ ' : ''}${t('explorer.sortFilesFirst')}` },
			{ key: 'type', label: `${sortOrder === 'type' ? '✓ ' : ''}${t('explorer.sortType')}` },
			{
				key: 'modified',
				label: `${sortOrder === 'modified' ? '✓ ' : ''}${t('explorer.sortModified')}`,
			},
		],
		[t, sortOrder],
	);
	/** 模式切换（key 已由菜单约束为合法模式） */
	const handleClick = useCallback(({ key }: { key: string }) => setSortOrder(key as ExplorerSortOrder), [setSortOrder]);
	return (
		<Dropdown
			trigger={['click']}
			// info 挂载到窗口根容器：防跨窗口遮挡，且不被侧栏分节条 overflow 裁剪（Modal getContainer 同约定）
			getPopupContainer={getYunaRootPopupContainer}
			menu={{ items, onClick: handleClick }}
		>
			<button
				type="button"
				className="ref-editor-sidebar-action"
				title={t('explorer.sortTitle')}
				aria-label={t('explorer.sortTitle')}
			>
				<ExplorerCodicon code={CodiconCode.sortPrecedence} />
			</button>
		</Dropdown>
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
	/** 打开文件 HEAD 版本（只读虚拟文档；rootKey 缺省主项目） */
	onOpenScmFileHead: (rel: string, rootKey?: string) => void;
	/** 打开提交级多文件差异（Graph 打开更改） */
	onOpenScmCommitDiff?: (hash: string, rootKey: string) => void;
	/** 打开聚合多文件差异视图（编辑器区浮层；rootKey 透传多根） */
	onOpenScmMultiDiff: (rels: readonly string[], rootKey: string) => void;
	/** 当前活动编辑器相对路径（自动定位变更行） */
	activeRel: string;
	/** 当前活动编辑器所属 rootKey（自动定位时区分仓库） */
	activeRootKey: string;
};

/** Git 面板：编辑器左栏保活挂载（active 门控参考状态刷新与画布重拉）；agent 右栏按需挂载（默认 active） */
export const EditorLeftSidebarGitPane = memo(function EditorLeftSidebarGitPane({
	active = true,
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
	onOpenScmFileHead,
	onOpenScmMultiDiff,
	onOpenScmCommitDiff,
	activeRel,
	activeRootKey,
}: EditorGitPaneProps & { active?: boolean }) {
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
	// 标题 More Actions 菜单锚点（null = 收起）
	const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null);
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
	// 可见仓库数为 1 且未强制显示仓库头时隐藏仓库头行
	const hideRepoHeader =
		!scmViewPrefs.alwaysShowRepositories && visibleReferenceFolders.length + (mainRepoHidden ? 0 : 1) === 1;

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
	/** 在资源管理器视图中定位文件：交由外层左栏切换视图并定位 */
	const revealScmFileInExplorer = useCallback((rel: string, rootKey: string) => {
		if (typeof window === 'undefined') {
			return;
		}
		window.dispatchEvent(new CustomEvent('yuna:scm-reveal-in-explorer', { detail: { rel, rootKey } }));
	}, []);

	// 文件历史分节目标（null = 分节关闭；打开时 SCM 面板内展开 Timeline 分节）
	const [timelineTarget, setTimelineTarget] = useState<{ rootKey: string; rel: string } | null>(null);
	/** 打开文件历史分节（行右键菜单入口；重复打开同一文件由分节 key 重建保证重拉） */
	const handleOpenFileHistory = useCallback((rel: string, rootKey: string) => {
		setTimelineTarget({ rootKey, rel });
	}, []);

	/** 在系统文件管理器中定位文件 */
	const revealScmFileInOs = useCallback(
		(rel: string, rootKey: string) => {
			const base = rootKey === MAIN_ROOT_KEY ? workspace : folders.find((folder) => folder.rootKey === rootKey)?.absPath;
			if (!base || !shell) {
				return;
			}
			void shell.invoke('shell:revealAbsolutePath', `${base}/${rel.replace(/\\/g, '/')}`);
		},
		[folders, shell, workspace],
	);

	const renderReferenceGroup = useCallback(
		(ref: YunaFolder) => {
			const paths = referenceChangedPaths[ref.rootKey] ?? [];
			const isRepo = referenceIsRepo[ref.rootKey];
			// info 多仓库常驻展示：仓库根无论有无变更均展示（多根 SCM 聚合语义）；非仓库根灰态
			return (
				<ReferenceScmGroup
					key={ref.rootKey}
					folder={ref}
					hideRepoHeader={hideRepoHeader}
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
					reveal={(rel, rootKey) => revealScmFileInExplorer(rel, rootKey)}
					revealInOs={(rel, rootKey) => revealScmFileInOs(rel, rootKey)}
					onOpenFileHead={(rel, rootKey) => onOpenScmFileHead(rel, rootKey)}
					onOpenFileHistory={handleOpenFileHistory}
					viewMode={scmViewPrefs.viewMode}
					sortKey={scmViewPrefs.sortKey}
					onOpenMultiDiff={(rels, rootKey) => onOpenScmMultiDiff(rels, rootKey)}
					revealRel={scmViewPrefs.autoReveal && activeRootKey === ref.rootKey ? activeRel : undefined}
					sync={referenceSyncStatus[ref.rootKey]}
				/>
			);
		},
		[referenceChangedPaths, referenceIsRepo, referencePathStatus, referenceSyncStatus, referenceGit, onExplorerReferenceOpenFile, onOpenScmReferenceDiff, onOpenScmMergeEditor, folders, shell, scmViewPrefs.viewMode, scmViewPrefs.sortKey, scmViewPrefs.autoReveal, onOpenScmMultiDiff, onOpenScmFileHead, handleOpenFileHistory, activeRel, activeRootKey, hideRepoHeader, revealScmFileInExplorer, revealScmFileInOs]
	);

	const hasRefChanges = visibleReferenceFolders.some((ref) => (referenceChangedPaths[ref.rootKey] ?? []).length > 0);
	// 主项目显示名（主项目仓库行折叠头展示，与参考仓库行同级同构）
	const mainRepoName = workspace ? (workspace.split(/[\\/]/).filter(Boolean).pop() ?? 'main') : 'main';
	// Git 日志面板展开态（常驻底部命令输出流，默认折叠；可由错误提示的「打开 Git 日志」动作展开）
	const gitLogExpanded = useGitLogPanelExpanded();
	// 提交画布当前展示的仓库（默认主项目；点击选择器切换画布数据源）
	const [graphRootKey, setGraphRootKey] = useState('main');
	// Repositories 工件刷新令牌（Git 状态刷新后自增，驱动分节重拉工件）
	const [repoRefreshSignal, setRepoRefreshSignal] = useState(0);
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
	// Repositories 仓库展示模型（主项目 + 可见参考仓库）
	const repositoryViews = useMemo<ScmRepositoriesRepoView[]>(() => {
		const list: ScmRepositoriesRepoView[] = [];
		if (!mainRepoHidden) {
			list.push({
				rootKey: MAIN_ROOT_KEY,
				name: mainRepoName,
				branch: gitBranch === '—' ? '' : gitBranch,
				sync: {
					hasUpstream: gitSync.hasUpstream,
					ahead: gitSync.ahead,
					behind: gitSync.behind,
					upstream: gitSync.branch,
				},
				totalChanges: gitChangedPaths.length,
			});
		}
		for (const ref of visibleReferenceFolders) {
			const sync = referenceSyncStatus[ref.rootKey];
			list.push({
				rootKey: ref.rootKey,
				name: ref.name,
				branch: sync?.branch ?? '',
				sync: sync
					? {
							hasUpstream: sync.hasUpstream,
							ahead: sync.ahead,
							behind: sync.behind,
							upstream: sync.branch,
						}
					: undefined,
				totalChanges: (referenceChangedPaths[ref.rootKey] ?? []).length,
			});
		}
		return list;
	}, [
		mainRepoHidden,
		mainRepoName,
		gitBranch,
		gitSync,
		gitChangedPaths,
		visibleReferenceFolders,
		referenceSyncStatus,
		referenceChangedPaths,
	]);
	// Repositories 工件加载入参（非仓库根显式标记跳过）
	const repositoryInputs = useMemo<ScmRepositoriesRepoInput[]>(() => {
		const list: ScmRepositoriesRepoInput[] = [];
		if (!mainRepoHidden) {
			list.push({ rootKey: MAIN_ROOT_KEY, name: mainRepoName, isRepo: true });
		}
		for (const ref of visibleReferenceFolders) {
			list.push({
				rootKey: ref.rootKey,
				name: ref.name,
				isRepo: referenceIsRepo[ref.rootKey] !== false,
			});
		}
		return list;
	}, [mainRepoHidden, mainRepoName, visibleReferenceFolders, referenceIsRepo]);
	/** 刷新仓库状态（缺省主项目 + 全部参考根；指定根时仅刷新该根） */
	const refreshRepoStatus = useCallback(
		(rootKey?: string) => {
			if (!rootKey || rootKey === MAIN_ROOT_KEY) {
				void refreshGit();
			}
			if (!rootKey) {
				for (const ref of referenceFolders) {
					void refreshReferenceStatus(ref.rootKey);
				}
				return;
			}
			if (rootKey !== MAIN_ROOT_KEY) {
				void refreshReferenceStatus(rootKey);
			}
		},
		[refreshGit, referenceFolders, refreshReferenceStatus],
	);

	// 分组内联写操作完成后请求刷新对应仓库状态
	useEffect(() => {
		/** 处理分组刷新广播 */
		const onRefreshRoot = (event: Event) => {
			const rootKey = (event as CustomEvent<{ rootKey?: string }>).detail?.rootKey;
			if (rootKey) {
				refreshRepoStatus(rootKey);
			}
		};
		window.addEventListener('yuna:scm-refresh-root', onRefreshRoot);
		return () => window.removeEventListener('yuna:scm-refresh-root', onRefreshRoot);
	}, [refreshRepoStatus]);

	/** 初始化主项目仓库：成功后重拉状态与仓库分节 */
	const initializeRepository = useCallback(async () => {
		if (!shell) {
			return;
		}
		const r = (await shell.invoke('git:initializeRepository', MAIN_ROOT_KEY)) as {
			ok?: boolean;
			error?: string;
			message?: string;
		};
		if (r?.ok === true) {
			refreshRepoStatus(MAIN_ROOT_KEY);
			setRepoRefreshSignal((value) => value + 1);
			return;
		}
		const failure = r?.message ?? r?.error ?? '';
		if (failure) {
			onGitActionError(failure);
		}
	}, [shell, refreshRepoStatus, onGitActionError]);

	/** 空白区域右键：目标落在可交互元素/行/组头上时交由各自的菜单处理，仅空白处弹视图与排序菜单 */
	const onPaneContextMenu = useCallback((e: ReactMouseEvent) => {
		const target = e.target as HTMLElement;
		if (
			target.closest(
				'button, input, textarea, .ref-scm-row, .ref-scm-tree-dir-row, .ref-scm-head, .ref-scm-repo-row, .ref-scm-group-head, .ref-scm-section-head, .ref-scm-branch-item-row, .ref-scm-branch-item, .ref-scmv-section',
			)
		) {
			return;
		}
		e.preventDefault();
		setViewMenu({ x: e.clientX, y: e.clientY });
	}, []);

	/** 广播标题栏动作事件（分组组件按 rootKey 自行响应） */
	const dispatchScmTitleAction = useCallback(
		(name: string, command?: string) => {
			if (typeof window === 'undefined') {
				return;
			}
			window.dispatchEvent(
				new CustomEvent<{ rootKey: string; command?: string }>(name, {
					detail: { rootKey: activeGraphRoot.rootKey, command },
				}),
			);
		},
		[activeGraphRoot.rootKey],
	);

	/** 标题栏网络动作：主项目与参考根分流执行 */
	const runRepoNetworkAction = useCallback(
		(kind: 'sync' | 'pull' | 'push' | 'fetch') => {
			const rootKey = activeGraphRoot.rootKey;
			if (rootKey === MAIN_ROOT_KEY) {
				if (kind === 'sync') {
					void scmActions.sync();
				} else if (kind === 'pull') {
					void scmActions.pull();
				} else if (kind === 'push') {
					void scmActions.push();
				} else {
					void scmActions.fetch();
				}
				return;
			}
			if (kind === 'sync') {
				void referenceGit.sync(rootKey);
			} else if (kind === 'pull') {
				void referenceGit.pull(rootKey);
			} else if (kind === 'push') {
				void referenceGit.push(rootKey);
			} else {
				void referenceGit.fetch(rootKey);
			}
		},
		[activeGraphRoot.rootKey, scmActions, referenceGit],
	);

	/** 视图与排序菜单项（标题 More Actions 子菜单与空白区域右键共用） */
	const viewMenuItems = useMemo(
		(): ScmMenuItem[] =>
			buildScmTitleMenuItems({
				t,
				repos: graphRepos,
				hiddenRepos: scmViewPrefs.hiddenRepos,
				viewMode: scmViewPrefs.viewMode,
				sortKey: scmViewPrefs.sortKey,
				alwaysShowActions: scmViewPrefs.alwaysShowActions,
				autoReveal: scmViewPrefs.autoReveal,
				onToggleRepo: scmViewPrefs.toggleRepoVisibility,
				onViewMode: scmViewPrefs.setViewMode,
				onSortKey: scmViewPrefs.setSortKey,
				onToggleAlwaysShowActions: () => scmViewPrefs.setAlwaysShowActions(!scmViewPrefs.alwaysShowActions),
				onToggleAutoReveal: () => scmViewPrefs.setAutoReveal(!scmViewPrefs.autoReveal),
			}),
		[t, graphRepos, scmViewPrefs],
	);

	// 标题动作网络回调（拉取/推送/抓取/同步共用仓库分流）
	const titleNetworkHandlers = useMemo(
		() => ({
			onSync: () => runRepoNetworkAction('sync'),
			onPull: () => runRepoNetworkAction('pull'),
			onPush: () => runRepoNetworkAction('push'),
			onFetch: () => runRepoNetworkAction('fetch'),
		}),
		[runRepoNetworkAction],
	);
	// 提交子菜单动作派发
	const dispatchCommitCommand = useCallback(
		(command: ScmCommitCommand) => dispatchScmTitleAction('yuna:scm-commit', command),
		[dispatchScmTitleAction],
	);
	// 更改子菜单动作派发
	const dispatchChangesCommand = useCallback(
		(command: ScmChangesCommand) => {
			const eventName =
				command === 'stageAll'
					? 'yuna:scm-stage-all'
					: command === 'unstageAll'
						? 'yuna:scm-unstage-all'
						: 'yuna:scm-discard-all';
			dispatchScmTitleAction(eventName);
		},
		[dispatchScmTitleAction],
	);
	// 显示 Git 输出
	const showGitOutput = useCallback(() => expandGitLogPanel(), []);
	// 发布分支（沿用推送分流）
	const publishBranch = useCallback(() => runRepoNetworkAction('push'), [runRepoNetworkAction]);
	// 打开分组分支列表
	const openBranchList = useCallback(() => dispatchScmTitleAction('yuna:scm-open-branch'), [dispatchScmTitleAction]);
	// 创建分支
	const requestCreateBranch = useCallback(
		() => dispatchScmTitleAction('yuna:scm-create-branch'),
		[dispatchScmTitleAction],
	);
	// 查看储藏列表
	const requestViewStashes = useCallback(
		() => dispatchScmTitleAction('yuna:scm-toggle-stash'),
		[dispatchScmTitleAction],
	);
	// 标题动作成功后刷新仓库状态与 Repositories 分节
	const refreshAfterTitleAction = useCallback(
		(rootKey: string) => {
			refreshRepoStatus(rootKey);
			setRepoRefreshSignal((value) => value + 1);
		},
		[refreshRepoStatus],
	);
	// 关闭存储库类选择器候选（参考根清单；主根不可关闭，不进候选）
	const referenceRootOptions = useMemo(
		() => referenceFolders.map((folder) => ({ rootKey: folder.rootKey, name: folder.name })),
		[referenceFolders],
	);
	// 标题动作菜单（头部网络动作与分组子菜单；弹窗由 ScmTitleMenuDialogs 承载）
	const scmTitleActions = useScmTitleMenuActions({
		shell,
		t,
		rootKey: activeGraphRoot.rootKey,
		viewMenuItems,
		allowNoVerifyCommit: scmViewPrefs.allowNoVerifyCommit,
		network: titleNetworkHandlers,
		onCommitCommand: dispatchCommitCommand,
		onChangesCommand: dispatchChangesCommand,
		onShowGitOutput: showGitOutput,
		onPublishBranch: publishBranch,
		onOpenBranchList: openBranchList,
		onCreateBranch: requestCreateBranch,
		onViewStashes: requestViewStashes,
		onRefresh: refreshAfterTitleAction,
		onError: onGitActionError,
		referenceRoots: referenceRootOptions,
	});
	// More Actions 菜单项
	const moreMenuItems = scmTitleActions.menuItems;

	/** 打开标题 More Actions 菜单（锚定按钮下方） */
	const openMoreMenu = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
		const rect = event.currentTarget.getBoundingClientRect();
		event.currentTarget.blur();
		setMoreMenu({ x: Math.max(8, rect.right - 240), y: rect.bottom + 2 });
	}, []);

	/** 广播全部仓库/分组折叠请求（分组组件监听 window 事件后自行折叠） */
	const requestCollapseAll = useCallback((collapsed: boolean) => {
		if (typeof window === 'undefined') {
			return;
		}
		window.dispatchEvent(new CustomEvent<{ collapsed: boolean }>('yuna:scm-collapse-all', { detail: { collapsed } }));
	}, []);

	return (
		<>
			<div className="ref-editor-sidebar-section-bar">
				<div className="ref-editor-sidebar-section-title">
					<span className="ref-editor-sidebar-section-name">{t('app.tabGit')}</span>
				</div>
				{hasShellAndWorkspace ? (
					<div className="ref-editor-sidebar-section-actions">
						{/* info 标题动作：提交（VS Code SCM 标题导航按钮） */}
						<button
							type="button"
							className="ref-editor-sidebar-action"
							aria-label={t('scm.action.commitChanges')}
							title={t('scm.action.commitChanges')}
							onClick={() => dispatchScmTitleAction('yuna:scm-commit', 'commit')}
						>
							<ScmCodicon name="check" />
						</button>
						{/* info 标题动作：刷新主项目与全部参考根状态 */}
						<button
							type="button"
							className="ref-editor-sidebar-action"
							aria-label={t('app.explorerRefreshAria')}
							title={t('common.refresh')}
							onClick={() => {
								// info 刷新主项目与全部参考根的只读状态，并驱动 Repositories 分节重拉工件
								refreshRepoStatus();
								setRepoRefreshSignal((value) => value + 1);
							}}
						>
							<ScmCodicon name="refresh" />
						</button>
						{graphRepos.length > 1 ? (
							<>
								{/* info 标题动作：折叠全部仓库（分组组件监听 window 事件） */}
								<button
									type="button"
									className="ref-editor-sidebar-action"
									aria-label={t('scm.action.collapseAllRepositories')}
									title={t('scm.action.collapseAllRepositories')}
									onClick={() => requestCollapseAll(true)}
								>
									<ScmCodicon name="collapseAll" />
								</button>
								{/* info 标题动作：展开全部仓库 */}
								<button
									type="button"
									className="ref-editor-sidebar-action"
									aria-label={t('scm.action.expandAllRepositories')}
									title={t('scm.action.expandAllRepositories')}
									onClick={() => requestCollapseAll(false)}
								>
									<ScmCodicon name="expandAll" />
								</button>
							</>
						) : null}
						{/* info 标题动作：More Actions（VS Code 分组子菜单） */}
						<button
							type="button"
							className="ref-editor-sidebar-action"
							aria-label={t('scm.more')}
							title={t('scm.more')}
							aria-haspopup="menu"
							aria-expanded={moreMenu !== null}
							onClick={openMoreMenu}
						>
							<ScmCodicon name="ellipsis" />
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
									<GitUnavailableState
										t={t}
										reason={gitUnavailableReason}
										detail={gitLines[0] ?? ''}
										onInitializeRepository={shell ? () => void initializeRepository() : undefined}
									/>
								</div>
							</div>
						) : (
							<ScmMainGroup
								repoName={mainRepoName}
								hideRepoHeader={hideRepoHeader}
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
									// info 组头刷新与顶栏同语义：重拉全部状态并驱动 Repositories 分节刷新
									refreshRepoStatus();
									setRepoRefreshSignal((value) => value + 1);
								}}
								onOpenFile={onExplorerOpenFile}
								onOpenChange={onOpenScmDiff}
							onOpenMergeEditor={(rel) => onOpenScmMergeEditor(rel, 'main')}
								copyPath={(rel) => {
									void shell?.invoke('clipboard:writeText', `${workspace ?? ''}/${rel}`);
								}}
								reveal={(rel) => revealScmFileInExplorer(rel, 'main')}
								revealInOs={(rel) => revealScmFileInOs(rel, 'main')}
								onOpenFileHead={onOpenScmFileHead}
								onOpenFileHistory={handleOpenFileHistory}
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
					{/* info Graph / Repositories 分节：随变更列表滚动，Graph 默认展开，Repositories 默认折叠 */}
					<ScmGraphSection
						shell={shell}
						rootKey={activeGraphRoot.rootKey}
						repos={graphRepos}
						active={active}
						historyViewMode={scmViewPrefs.historyViewMode}
						onRootKeyChange={setGraphRootKey}
						refreshGit={refreshGit}
						onActionError={onGitActionError}
						onActionInfo={onGitActionInfo}
						onOpenCommitFile={onOpenCommitFile}
						onOpenCommitDiff={
							onOpenScmCommitDiff ? (hash, rootKey) => onOpenScmCommitDiff(hash, rootKey) : undefined
						}
					/>
					{/* info 文件历史分节：行右键「查看文件历史」打开，随变更列表滚动 */}
					<ScmTimelineSection
						shell={shell}
						target={timelineTarget}
						onOpenCommitDiff={
							onOpenScmCommitDiff ? (hash, rootKey) => onOpenScmCommitDiff(hash, rootKey) : undefined
						}
						onActionError={onGitActionError}
					/>
					<ScmRepositoriesSection
						shell={shell}
						repos={repositoryViews}
						repoInputs={repositoryInputs}
						refreshSignal={repoRefreshSignal}
						onRefreshStatus={refreshRepoStatus}
						onActionError={onGitActionError}
					/>
				</div>
			)}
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
			{moreMenu ? <ScmContextMenu x={moreMenu.x} y={moreMenu.y} items={moreMenuItems} onClose={() => setMoreMenu(null)} /> : null}
			{/* 标题动作弹窗：选择器/重命名/远程/标签/工作树/确认 */}
			<ScmTitleMenuDialogs actions={scmTitleActions} />
		</>
	);
});

/** 仅订阅 Git Files，使资源管理器装饰与左侧栏其它区（search/git tab）在 fullStatus 时解耦 */
const EditorWorkspaceExplorerGate = memo(function EditorWorkspaceExplorerGate({
	shell,
	workspace,
	editorSidebarRevealTarget,
	workspaceExplorerActions,
	referenceActionDeps,
	folders,
	referencePathStatus,
	onExplorerOpenFile,
	onExplorerReferenceOpenFile,
	treeRef,
	clipboard,
	setClipboard,
	onFindInFolder,
	onRemoveReferenceFolder,
	editorSettings,
	openTabs,
	onReorderReferenceFolders,
}: {
	shell: Shell;
	workspace: string;
	/** 编辑器激活文件的联动定位目标（autoReveal 开 + 命中已知可达根才有值；null 表示不联动） */
	editorSidebarRevealTarget: ExplorerRevealTarget | null;
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	/** 参考项目动作桥依赖（按 rootKey 现场构造，多根合并树每根一组） */
	referenceActionDeps: WorkspaceExplorerActionDeps;
	/** 多根 folder 列表（首个=主项目，其后参考项目；合并单树顶级节点序列） */
	folders: YunaFolder[];
	referencePathStatus: Record<string, Record<string, { xy: string; label: string }>>;
	onExplorerOpenFile: (rel: string, revealLine?: number, revealEndLine?: number, opts?: { pinned?: boolean; forcePinned?: boolean }) => void;
	onExplorerReferenceOpenFile: (rel: string, rootKey: string, opts?: { pinned?: boolean }) => void;
	treeRef: React.Ref<WorkspaceExplorerHandle>;
	clipboard: ExplorerClipboardState;
	setClipboard: (c: ExplorerClipboardState) => void;
	onFindInFolder: (dirRel: string, rootKey?: string) => void;
	onRemoveReferenceFolder: (rootKey: string) => Promise<boolean>;
	/** 编辑器设置（资源管理器视图配置来源） */
	editorSettings?: EditorSettings;
	/** 打开标签（files.exclude 豁免：已打开文件及其父目录保持可见） */
	openTabs: EditorTab[];
	/** 参考项目重排（多根资源管理器根行拖拽） */
	onReorderReferenceFolders: (orderedRootKeys: string[]) => Promise<unknown>;
}) {
	const { gitPathStatus } = useAppShellGitFiles();
	const { treeEpoch } = useAppShellGitMeta();
	/** 资源管理器视图设置（compactFolders/openMode/expandMode 等） */
	const explorerViewSettings = useMemo(
		() => explorerViewSettingsFromEditorSettings(editorSettings),
		[editorSettings],
	);
	/** 打开文件按根归集（files.exclude 祖先豁免） */
	const visibleRelsByRoot = useMemo(() => {
		const map: Record<string, string[]> = {};
		for (const tab of openTabs) {
			const rel = tab.filePath.trim().replace(/\\/g, '/');
			if (!rel) {
				continue;
			}
			const key = tab.rootKey ?? MAIN_ROOT_KEY;
			(map[key] ??= []).push(rel);
		}
		return map;
	}, [openTabs]);
	/** 可重排根键（仅参考根；主根恒置首） */
	const reorderableRootKeys = useMemo(
		() => folders.filter((f) => f.kind === 'reference').map((f) => f.rootKey),
		[folders]
	);
	/** 根行拖拽重排：按目标前后位置重写参考根顺序 */
	const handleReorderRoots = useCallback(
		(sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => {
			if (sourceRootKey === targetRootKey) {
				return;
			}
			const refs = reorderableRootKeys.filter((key) => key !== sourceRootKey);
			const targetIdx = refs.indexOf(targetRootKey);
			if (targetIdx < 0) {
				return;
			}
			refs.splice(position === 'after' ? targetIdx + 1 : targetIdx, 0, sourceRootKey);
			void onReorderReferenceFolders(refs);
		},
		[reorderableRootKeys, onReorderReferenceFolders]
	);
	// 根行展示名：取目录名（与 VS Code 多根顶层 folder 行一致，不显示完整路径）
	const rootLabel = useMemo(() => {
		const trimmed = workspace.replace(/[\\/]+$/, '');
		return trimmed.split(/[\\/]/).pop() ?? trimmed;
	}, [workspace]);
	/** 多根根清单（主项目置首，参考项目按序跟随；exists=false 渲染灰态根行） */
	const roots = useMemo(
		() => [
			{ rootKey: MAIN_ROOT_KEY, label: rootLabel, exists: folders.some((f) => f.kind === 'main' && f.exists !== false) },
			...folders.filter((f) => f.kind === 'reference').map((f) => ({ rootKey: f.rootKey, label: f.name, exists: f.exists !== false })),
		],
		[folders, rootLabel],
	);
	/** 按根的 git 状态映射（主根全量状态；参考根各自的只读徽标状态） */
	const pathStatusByRoot = useMemo(() => {
		const map: Record<string, Record<string, { xy: string; label: string }>> = { [MAIN_ROOT_KEY]: gitPathStatus };
		folders.forEach((f) => {
			if (f.kind === 'reference') {
				map[f.rootKey] = referencePathStatus[f.rootKey] ?? {};
			}
		});
		return map;
	}, [folders, gitPathStatus, referencePathStatus]);
	/** 按根的动作桥（参考根现场构造；主根用父层动作桥） */
	const actionsByRoot = useMemo(() => {
		const map: Record<string, WorkspaceExplorerActions | null> = { [MAIN_ROOT_KEY]: workspaceExplorerActions };
		folders.forEach((f) => {
			if (f.kind === 'reference' && f.exists !== false) {
				map[f.rootKey] = buildWorkspaceExplorerActions({ ...referenceActionDeps, rootKey: f.rootKey });
			}
		});
		return map;
	}, [folders, referenceActionDeps, workspaceExplorerActions]);
	return (
		<ExplorerTree
			key={workspace}
			ref={treeRef}
			shell={shell}
			roots={roots}
			pathStatus={gitPathStatus}
			pathStatusByRoot={pathStatusByRoot}
			// info 联动定位：命中已知可达根时下发 rel + 归属根键（多根树按根定位到对应子树），未命中传空不定位
			selectedRel={editorSidebarRevealTarget?.rel ?? ''}
			selectedRootKey={editorSidebarRevealTarget?.rootKey}
			fsEpoch={treeEpoch}
			onOpenFile={(rel, rootKey, opts) => {
				if (rootKey && rootKey !== MAIN_ROOT_KEY) {
					onExplorerReferenceOpenFile(rel, rootKey, opts);
				} else {
					onExplorerOpenFile(rel, undefined, undefined, opts ? { ...opts, forcePinned: opts.pinned === true } : undefined);
				}
			}}
			explorerActions={workspaceExplorerActions}
			actionsByRoot={actionsByRoot}
			onRemoveRoot={onRemoveReferenceFolder}
			clipboard={clipboard}
			setClipboard={setClipboard}
			onFindInFolder={onFindInFolder}
			settings={explorerViewSettings}
			revealFocusNoScroll={editorSettings?.explorerAutoReveal === 'focusNoScroll'}
			visibleRelsByRoot={visibleRelsByRoot}
			onReorderRoots={handleReorderRoots}
			reorderableRootKeys={reorderableRootKeys}
		/>
	);
});

interface EditorLeftSidebarProps {
	shell: Shell | undefined;
	workspace: string | null;
	ipcOk: string;
	editorLeftSidebarView: 'explorer' | 'search' | 'git' | 'extensions' | 'problems';
	setEditorLeftSidebarView: (v: 'explorer' | 'search' | 'git' | 'extensions' | 'problems') => void;
	editorExplorerCollapsed: boolean;
	toggleEditorExplorerCollapsed: () => void;
	/** 编辑器激活文件的联动定位目标（autoReveal 开 + 命中已知可达根才有值；null 表示不联动） */
	editorSidebarRevealTarget: ExplorerRevealTarget | null;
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
	/** 参考项目重排（多根资源管理器根行拖拽） */
	onReorderReferenceFolders: (orderedRootKeys: string[]) => Promise<unknown>;
	/** 打开参考项目内文件（编辑器 tab 携带 rootKey；opts.pinned 双击转正固定打开） */
	onExplorerReferenceOpenFile: (rel: string, rootKey: string, opts?: { pinned?: boolean }) => void;
	/** 参考项目只读 git 徽标（rootKey → pathStatus；仅驱动树行徽标） */
	referencePathStatus: Record<string, Record<string, { xy: string; label: string }>>;
	/** 参考项目徽标状态刷新（添加/折叠展开时调用） */
	onRefreshReferenceStatus: (rootKey: string) => void;
	/** Git 面板桥接 props（AppMainWorkspace 统一组装，editor/agent 两布局共用同一份） */
	gitPaneProps: EditorGitPaneProps;
	/** 编辑器设置（资源管理器视图配置来源） */
	editorSettings?: EditorSettings;
	/** 当前活动标签 id（Open Editors 高亮） */
	activeTabId: string | null;
	/** 激活已打开编辑器（Open Editors 行点击） */
	onActivateOpenEditor: (tabId: string) => void;
	/** 关闭已打开编辑器（Open Editors 行关闭按钮） */
	onCloseOpenEditor: (tabId: string) => void;
}

export const EditorLeftSidebar = memo(function EditorLeftSidebar({
	shell,
	workspace,
	ipcOk,
	editorLeftSidebarView,
	setEditorLeftSidebarView,
	editorExplorerCollapsed,
	toggleEditorExplorerCollapsed,
	editorSidebarRevealTarget,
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
	onReorderReferenceFolders,
	onExplorerReferenceOpenFile,
	referencePathStatus,
	onRefreshReferenceStatus,
	gitPaneProps,
	editorSettings,
	activeTabId,
	onActivateOpenEditor,
	onCloseOpenEditor,
}: EditorLeftSidebarProps) {
	const { t } = useI18n();
	// info 问题面板数据流：订阅 Monaco markers 并按工作区归属聚合（错误优先）
	const problemsState = useWorkspaceProblems(folders, workspace);
	const hasShellAndWorkspace = Boolean(shell && workspace);
	// git 刷新动作（资源管理器手动刷新联动 git 徽标重算）
	const { refreshGit } = useAppShellGitActions();
	// 主项目失联（exists=false）：主树降级灰态提示，不再渲染文件树（不发起 fs 请求）
	const mainFolderMissing = useMemo(
		() => folders.some((f) => f.kind === 'main' && f.exists === false),
		[folders]
	);
	const activateGitView = useCallback(() => {
		setEditorLeftSidebarView('git');
	}, [setEditorLeftSidebarView]);
	// SCM 行「在资源管理器视图中显示」的定位目标
	const [scmExplorerReveal, setScmExplorerReveal] = useState<ExplorerRevealTarget | null>(null);
	// 监听 SCM 定位请求：切换到资源管理器并注入定位目标
	useEffect(() => {
		const onReveal = (event: Event) => {
			const detail = (event as CustomEvent<{ rel?: string; rootKey?: string }>).detail;
			if (!detail?.rel) {
				return;
			}
			setEditorLeftSidebarView('explorer');
			setScmExplorerReveal({ rel: detail.rel, rootKey: detail.rootKey ?? 'main' });
		};
		window.addEventListener('yuna:scm-reveal-in-explorer', onReveal);
		return () => window.removeEventListener('yuna:scm-reveal-in-explorer', onReveal);
	}, [setEditorLeftSidebarView]);
	// 外部定位目标变化后恢复资源管理器默认跟随
	useEffect(() => {
		setScmExplorerReveal(null);
	}, [editorSidebarRevealTarget]);

	// 资源管理器标题「…」菜单弹层锚点（null = 收起）
	const [explorerHeaderMenu, setExplorerHeaderMenu] = useState<{ x: number; y: number } | null>(null);
	// 参考项目列表（多根合并树顶级节点序列；主项目置首）
	const referenceFolders = useMemo(() => folders.filter((f) => f.kind === 'reference'), [folders]);
	// 添加参考项目弹层选择器请求进行中
	const [pickerBusy, setPickerBusy] = useState(false);
	// 合并单树 ref（标题栏 inline 新建/折叠全部/手动刷新）
	const mainTreeRef = useRef<WorkspaceExplorerHandle>(null);
	// 保活视图集合（懒挂载：首次访问后常驻；渲染期登记当前视图，保证切换当帧挂载）
	const visitedViewsRef = useRef<ReadonlySet<string>>(new Set(['explorer']));
	if (!visitedViewsRef.current.has(editorLeftSidebarView)) {
		visitedViewsRef.current = new Set(visitedViewsRef.current).add(editorLeftSidebarView);
	}
	const visitedViews = visitedViewsRef.current;

	// 参考项目只读徽标懒刷新：合并树挂载/参考根集合变化时刷新一次（原分节展开时刷新语义收编于此）
	const referenceKeysSig = referenceFolders.map((r) => `${r.rootKey}:${r.exists === false ? 0 : 1}`).join('|');
	const lastRefSigRef = useRef<string | null>(null);
	useEffect(() => {
		if (lastRefSigRef.current === referenceKeysSig) {
			return;
		}
		const isFirst = lastRefSigRef.current === null;
		lastRefSigRef.current = referenceKeysSig;
		if (isFirst) {
			return;
		}
		referenceFolders.forEach((r) => {
			if (r.exists !== false) {
				onRefreshReferenceStatus(r.rootKey);
			}
		});
	}, [referenceKeysSig, referenceFolders, onRefreshReferenceStatus]);

	/** 折叠合并树全部已展开目录（多根单树；与 VS Code 多根 collapse all 一致） */
	const collapseAllTrees = useCallback(() => {
		mainTreeRef.current?.collapseAll();
	}, []);

	/** 手动刷新：git 徽标 + 合并树全量重拉（B10.2 全量重载当前 roots） */
	const refreshAllTrees = useCallback(() => {
		refreshGit();
		mainTreeRef.current?.refresh();
	}, [refreshGit]);

	/** 目录行「在文件夹中查找」：按行所属根置范围并切搜索视图 */
	const handleExplorerFindInFolder = useCallback(
		(dirRel: string, rootKey?: string) => {
			setExplorerFindScope({ rootKey: rootKey ?? 'main', dirRel });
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

	// 标题「…」菜单项：工作区级操作 + 添加参考项目（自参考项目分节「+」迁入，节头保持 4 个工具按钮）
	const explorerHeaderMenuItems = useMemo(
		(): ScmMenuItem[] => [
			{ key: 'openWorkspace', label: t('app.openWorkspace'), onClick: () => setWorkspacePickerOpen(true) },
			{
				key: 'revealInOs',
				label: t('app.workspaceMenuOpenInExplorer'),
				disabled: !workspace,
				onClick: () => {
					if (workspace) {
						revealWorkspaceInOs(workspace);
					}
				},
			},
			{
				key: 'addReference',
				label: t('app.addReferenceFolderTitle'),
				disabled: referenceActionBusy || pickerBusy,
				onClick: () => {
					void handlePickReferenceFolder();
				},
			},
		],
		[t, workspace, revealWorkspaceInOs, setWorkspacePickerOpen, referenceActionBusy, pickerBusy, handlePickReferenceFolder],
	);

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
				{/* info 问题视图入口：读 markers 的只读问题列表 */}
				<button
					type="button"
					className={`ref-editor-sidebar-tab ${editorLeftSidebarView === 'problems' ? 'is-active' : ''}`}
					title={t('app.tabProblems')}
					aria-label={t('app.tabProblems')}
					aria-pressed={editorLeftSidebarView === 'problems'}
					onClick={() => setEditorLeftSidebarView('problems')}
				>
					<IconWarning />
				</button>
				<div className="ref-editor-activity-spacer" aria-hidden />
				<button
					type="button"
					className="ref-editor-sidebar-tab"
					title={t('settings.nav.plugins')}
					aria-label={t('settings.nav.plugins')}
					onClick={() => openSettingsPage('ecosystem')}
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
				{/* 资源管理器（默认视图）：常驻插槽，切换仅隐藏不卸载 */}
				<div className={`ref-editor-pane-slot ${editorLeftSidebarView === 'explorer' ? '' : 'is-hidden'}`}>
					<div className="yuna-explorer-chrome">
						<ExplorerIconFonts />
						{/* 视图标题行：视图名 +「…」工作区操作菜单（面板头部与分节栏分离） */}
						<div className="ref-editor-pane-header">
							<span className="ref-editor-pane-header-title">{t('app.tabExplorer')}</span>
							<button
								type="button"
								className="ref-editor-pane-header-more"
								title={t('app.explorerHeaderMore')}
								aria-label={t('app.explorerHeaderMore')}
								onClick={(event) => {
									const rect = event.currentTarget.getBoundingClientRect();
									event.currentTarget.blur();
									setExplorerHeaderMenu({ x: rect.left, y: rect.bottom + 2 });
								}}
							>
								<ExplorerCodicon code={CodiconCode.ellipsis} />
							</button>
						</div>
						{/* 已打开的编辑器分节（explorer.openEditors；位于工作区文件树上方） */}
						{editorSettings?.explorerOpenEditorsVisible !== false && hasShellAndWorkspace ? (
							<ExplorerOpenEditors
								tabs={openTabs}
								activeTabId={activeTabId}
								onActivate={onActivateOpenEditor}
								onClose={onCloseOpenEditor}
							/>
						) : null}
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
									<ExplorerCodicon code={CodiconCode.chevronDown} className="ref-editor-sidebar-section-chevron" />
									<span
										className={`ref-editor-sidebar-section-name ${mainFolderMissing ? 'is-missing' : ''}`}
									>
										{t('app.explorerWorkspaceSection')}
									</span>
								</div>
							</button>
							{hasShellAndWorkspace ? (
							<div className="ref-editor-sidebar-section-actions">
								{/* 节头工具按钮与主流编辑器一致：排序 / 新建文件 / 新建文件夹 / 刷新 / 折叠全部 */}
								<EditorExplorerSortMenu />
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('app.fileMenu.newFile')}
									aria-label={t('app.fileMenu.newFile')}
									onClick={() => mainTreeRef.current?.beginCreate('file')}
								>
									<ExplorerCodicon code={CodiconCode.newFile} />
								</button>
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('explorer.ctx.newFolder')}
									aria-label={t('explorer.ctx.newFolder')}
									onClick={() => mainTreeRef.current?.beginCreate('dir')}
								>
									<ExplorerCodicon code={CodiconCode.newFolder} />
								</button>
								<EditorExplorerGitRefreshButton onRefresh={refreshAllTrees} />
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('explorer.collapseAllTitle')}
									aria-label={t('explorer.collapseAllTitle')}
									onClick={collapseAllTrees}
								>
									<ExplorerCodicon code={CodiconCode.collapseAll} />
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
								<div className={`ref-editor-section-body ${editorExplorerCollapsed ? 'is-collapsed' : ''}`}>
									{/* info 多根合并单树（VS Code 排列）：主项目 + 参考项目为相邻顶级节点；失联根灰态行内呈现 */}
									<EditorWorkspaceExplorerGate
										shell={shell!}
										workspace={workspace!}
										editorSidebarRevealTarget={scmExplorerReveal ?? editorSidebarRevealTarget}
										workspaceExplorerActions={workspaceExplorerActions}
										referenceActionDeps={referenceActionDeps}
										folders={folders}
										referencePathStatus={referencePathStatus}
										onExplorerOpenFile={onExplorerOpenFile}
										onExplorerReferenceOpenFile={onExplorerReferenceOpenFile}
										treeRef={mainTreeRef}
										clipboard={explorerClipboard}
										setClipboard={setExplorerClipboard}
										onFindInFolder={handleExplorerFindInFolder}
										onRemoveReferenceFolder={onRemoveReferenceFolder}
										editorSettings={editorSettings}
										openTabs={openTabs}
										onReorderReferenceFolders={onReorderReferenceFolders}
									/>
								</div>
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
					</div>
				</div>

				{/* 搜索：懒挂载保活（首次访问后常驻插槽，切换不重置查询与结果） */}
				{visitedViews.has('search') ? (
				<div className={`ref-editor-pane-slot ${editorLeftSidebarView === 'search' ? '' : 'is-hidden'}`}>
					<div className="ref-editor-sidebar-section-bar">
						<div className="ref-editor-sidebar-section-title">
							<span className="ref-editor-sidebar-section-name">{t('app.tabSearch')}</span>
						</div>
					</div>
					{hasShellAndWorkspace ? (
						<SearchPanel
							active={editorLeftSidebarView === 'search'}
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
				</div>
			) : null}

				{/* 源代码管理：懒挂载保活（首次访问后常驻插槽，保留提交草稿与折叠态） */}
				{visitedViews.has('git') ? (
				<div className={`ref-editor-pane-slot ${editorLeftSidebarView === 'git' ? '' : 'is-hidden'}`}>
					<EditorLeftSidebarGitPane {...gitPaneProps} active={editorLeftSidebarView === 'git'} />
				</div>
			) : null}

				{/* 扩展视图：懒挂载保活（首次访问后常驻插槽，保留搜索与详情态） */}
				{visitedViews.has('extensions') ? (
				<div className={`ref-editor-pane-slot ${editorLeftSidebarView === 'extensions' ? '' : 'is-hidden'}`}>
					<ExtensionsPane shell={shell} />
				</div>
			) : null}
			{/* 问题视图：懒挂载保活（首次访问后常驻插槽） */}
			{visitedViews.has('problems') ? (
				<div className={`ref-editor-pane-slot ${editorLeftSidebarView === 'problems' ? '' : 'is-hidden'}`}>
					<EditorLeftSidebarProblemsPane
						problems={problemsState.problems}
						counts={problemsState.counts}
						t={t}
						onOpen={onOpenMatchAtLine}
					/>
				</div>
			) : null}
			</div>
			{/* 视图标题「…」菜单（坐标定位弹层） */}
			{explorerHeaderMenu ? (
				<ScmContextMenu
					x={explorerHeaderMenu.x}
					y={explorerHeaderMenu.y}
					items={explorerHeaderMenuItems}
					onClose={() => setExplorerHeaderMenu(null)}
				/>
			) : null}
		</div>
	);
});
