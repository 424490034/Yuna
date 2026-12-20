/**
 * EditorScmSidebarSection — 源代码管理分区分节：
 * 直接承载 SCM/Git 面板（变更列表、提交输入、历史图谱、多仓与参考仓分组）。
 * 由侧栏容器挂载并保活（active 门控状态刷新与画布重拉）。
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from 'react';
import { useAppShellChromeCore, useAppShellGitActions, useAppShellGitFiles, useAppShellGitMeta, useAppShellWorkspace } from '../shell/appShellContexts';
import { GitUnavailableState } from '../common/gitBadge';
import { classifyGitUnavailableReason, type GitUnavailableReason } from '../../utils/gitAvailability';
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
import { ScmChangesCommand, ScmCommitCommand } from './scm/titleMenu/scmActionMenu';
import { useReferenceGitActions } from '../../hooks/useReferenceGitActions';
import { useScmWriteActions } from '../../hooks/useScmWriteActions';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import { ScmRepositoriesRepoInput, ScmRepositoriesRepoView } from './scm/repositories/types';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../utils/workspaceFolders';
import { getExtHostBootStatus, startExtHostBootstrap, subscribeExtHostBootStatus } from '../../extensions/extHostBoot';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { ForgeReviewExtensionCard } from './forge/ForgeCompatibilitySlots';
import { getDshCurrentSessionSource } from '../../extensions/dshRuntime/dshUiWorkspaceService';

/**
 * 等待扩展宿主（Monaco 服务覆盖）就绪：
 * Agent 布局首次打开源代码管理时扩展宿主尚未初始化，提交框直接创建 Monaco 会抛错并导致整页白屏。
 * 失败/超时后同样放行渲染（提交框自带原生文本框降级），并在后台重试一次，不永久停留 loading。
 */
function useScmExtHostReady(): boolean {
	const [ready, setReady] = useState(() => {
		const initial = getExtHostBootStatus();
		return initial === 'ready' || initial === 'failed';
	});
	useEffect(() => {
		let alive = true;
		/** 同步引导状态：进入终态（ready/failed）后放行渲染 */
		const sync = () => {
			const next = getExtHostBootStatus();
			if (alive && (next === 'ready' || next === 'failed')) {
				setReady(true);
			}
		};
		const unsubscribe = subscribeExtHostBootStatus(sync);
		const initial = getExtHostBootStatus();
		if (initial === 'idle') {
			void startExtHostBootstrap();
		} else if (initial === 'failed') {
			// info 已失败（含超时）：立即放行 SCM 渲染，同时后台重试一次宿主初始化
			void startExtHostBootstrap();
		}
		sync();
		return () => {
			alive = false;
			unsubscribe();
		};
	}, []);
	return ready;
}

import type { EditorGitPaneProps } from './editorLeftSidebarTypes';

export type { EditorGitPaneProps };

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
	const dshCurrentSessionSource = getDshCurrentSessionSource();
	const dshCurrentSession = useSyncExternalStore(
		dshCurrentSessionSource.subscribe,
		dshCurrentSessionSource.getSnapshot,
		dshCurrentSessionSource.getSnapshot,
	);
	const forgeChangesTarget = useMemo(
		() => dshCurrentSession.sessionId
			? { sessionId: dshCurrentSession.sessionId, source: { kind: 'local' as const } }
			: null,
		[dshCurrentSession.sessionId],
	);
	const { refreshGit, refreshReferenceStatus } = useAppShellGitActions();
	// 扩展宿主就绪前不渲染 SCM 面板，避免 Monaco 服务未初始化导致白屏
	const extHostReady = useScmExtHostReady();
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
	// 文件历史分节目标（null = 分节关闭；打开时 SCM 面板内展开 Timeline 分节）
	const [timelineTarget, setTimelineTarget] = useState<{ rootKey: string; rel: string } | null>(null);
	/** 打开文件历史：登记目标文件（同 rel 重开时滚动复位由分节 key 重建实现） */
	const handleOpenFileHistory = useCallback((rel: string, rootKey: string) => {
		setTimelineTarget({ rootKey, rel });
	}, []);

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
					viewMode={scmViewPrefs.viewMode}
					sortKey={scmViewPrefs.sortKey}
					onOpenMultiDiff={(rels, rootKey) => onOpenScmMultiDiff(rels, rootKey)}
					onOpenFileHistory={handleOpenFileHistory}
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
	/** 刷新仓库状态（缺省主项目 + 全部参考根；指定根时仅刷新该根；force 跳过快照门禁） */
	const refreshRepoStatus = useCallback(
		(rootKey?: string, force = false) => {
			if (!rootKey || rootKey === MAIN_ROOT_KEY) {
				void refreshGit({ force });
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
				refreshRepoStatus(rootKey, true);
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
			refreshRepoStatus(MAIN_ROOT_KEY, true);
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
			refreshRepoStatus(rootKey, true);
			setRepoRefreshSignal((value) => value + 1);
		},
		[refreshRepoStatus],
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

	// 扩展宿主未就绪：先展示加载态，避免提交框创建 Monaco 抛错拖垮整页
	if (!extHostReady) {
		return (
			<div className="ref-editor-sidebar-scroll">
				<div className="ref-quick-open-empty">{t('common.loading')}</div>
			</div>
		);
	}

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
								// info 手动刷新必须跳过快照门禁，确保提交后残留改动立即清除
								refreshRepoStatus(undefined, true);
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
						{forgeChangesTarget ? (
							<PluginSlotOutlet
								slotId="forge.changes.toolbar"
								context={{
									threadId: dshCurrentSession.sessionId ?? null,
									workspaceRoot: workspace ?? null,
									activeWorkflowId: null,
									t,
								}}
								ownerProps={{
									target: forgeChangesTarget,
									form: 'bar',
									close: () => undefined,
								}}
							/>
						) : null}						{/* info 标题动作：More Actions（VS Code 分组子菜单） */}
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
				<>
				<div
					className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list ref-editor-sidebar-scroll--scm-changes"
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
					{/* 变更列表独立滚动区：Graph / Repositories 分节固定在下方，不再随仓库列表滚出视口 */}
					<div className="ref-scm-changes-body">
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
									// info 组头刷新与顶栏同语义：强制重拉全部状态并驱动 Repositories 分节刷新
									refreshRepoStatus(undefined, true);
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
								viewMode={scmViewPrefs.viewMode}
								sortKey={scmViewPrefs.sortKey}
							onOpenMultiDiff={(rels) => onOpenScmMultiDiff(rels, 'main')}
							onOpenFileHistory={handleOpenFileHistory}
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
				</div>
				{/* info Graph / Repositories 固定区：脱离变更滚动区，默认 Graph 展开、Repositories 折叠 */}
				<div className="ref-scm-side-dock">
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
					{/* info 文件历史 Timeline 分节：行右键「查看文件历史」时展开（关闭后整节不渲染） */}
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
				</>
			)}
			<ForgeReviewExtensionCard
				t={t}
				sessionId={dshCurrentSession.sessionId ?? null}
				workspaceRoot={workspace ?? null}
			/>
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
