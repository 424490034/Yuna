import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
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
	IconRefresh,
	IconSearch,
	IconWarning,
} from '../common/icons';
import { useWorkspaceProblems } from '../../hooks/useWorkspaceProblems';
import { EditorLeftSidebarProblemsPane } from './EditorLeftSidebarProblemsPane';
import type { SettingsNavId } from '../settings/SettingsPage';
import { ExplorerTree } from '../../explorer/ExplorerTree';
import { EditorOpenEditorsSection } from './EditorOpenEditorsSection';
import type { OpenEditorsGroup } from '../../explorer/openEditorsCore';
import type { OpenEditorsExternalDropPayload } from '../../explorer/openEditorsDrag';
import { ExplorerCodicon, CodiconCode } from '../../explorer/ExplorerCodicon';
import { ExplorerIconFonts } from '../../explorer/fileIcons';
import type { ExplorerRevealTarget } from '../../explorer/explorerRevealTarget';
import {
	getExplorerUndoJournalSnapshot,
	subscribeExplorerUndoJournal,
} from '../../explorer/explorerUndoJournal';
import { useExplorerUndoKeys } from '../../explorer/useExplorerUndoKeys';
import { ExplorerUndoConfirmDialog } from '../../explorer/components/ExplorerRecoveryDialogs';
import { normalizeRel } from '../../explorer/pathUtils';
import type { ExplorerSortOrder } from '../../explorer/explorerSort';
import { useExplorerSortPrefs, useExplorerSortLexicographic } from '../../explorer/explorerSortPrefs';
import { isRowDirtyByOpenTabs, type ExplorerPolicyRow } from '../../explorer/explorerRowPolicy';
import { isReadonlyByGlobs } from '../../explorer/explorerReadonly';
import type { ExplorerSortLexicographic } from '../../explorer/fileComparers';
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
import type { GraphCommitRef } from '../../types/scmGraph';
import type { EditorTab } from '../editor/EditorTabBar';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../utils/workspaceFolders';

type Shell = NonNullable<Window['yunaShell']>;

/** 画布引用过滤的「全部引用」选项键（非空避免与空过滤值冲突） */
const GRAPH_REF_ALL = '__all__';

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

/** 排序模式下拉（六种模式 + 字典序分组；modified 需主进程附带 mtime）。 */
const EditorExplorerSortMenu = memo(function EditorExplorerSortMenu() {
	const { t } = useAppShellChromeCore();
	// 排序偏好（模块级外部 store + localStore 持久化）
	const { sortOrder, setSortOrder } = useExplorerSortPrefs();
	// 字典序偏好（default/upper/lower/unicode）
	const { lexicographic, setLexicographic } = useExplorerSortLexicographic();
	// 排序模式菜单项（勾选当前生效项）
	const items = useMemo(
		() => [
			{ key: 'default', label: `${sortOrder === 'default' ? '✓ ' : ''}${t('explorer.sortDefault')}` },
			{ key: 'mixed', label: `${sortOrder === 'mixed' ? '✓ ' : ''}${t('explorer.sortMixed')}` },
			{ key: 'filesFirst', label: `${sortOrder === 'filesFirst' ? '✓ ' : ''}${t('explorer.sortFilesFirst')}` },
			{ key: 'foldersNestsFiles', label: `${sortOrder === 'foldersNestsFiles' ? '✓ ' : ''}${t('explorer.sortFoldersNestsFiles')}` },
			{ key: 'type', label: `${sortOrder === 'type' ? '✓ ' : ''}${t('explorer.sortType')}` },
			{
				key: 'modified',
				label: `${sortOrder === 'modified' ? '✓ ' : ''}${t('explorer.sortModified')}`,
			},
			// 字典序分组：四项互斥勾选（写入独立持久化键）
			{
				type: 'group' as const,
				label: t('explorer.sortLexicographicGroup'),
				children: [
					{ key: 'lex:default', label: `${lexicographic === 'default' ? '✓ ' : ''}${t('explorer.sortLexicographicDefault')}` },
					{ key: 'lex:upper', label: `${lexicographic === 'upper' ? '✓ ' : ''}${t('explorer.sortLexicographicUpper')}` },
					{ key: 'lex:lower', label: `${lexicographic === 'lower' ? '✓ ' : ''}${t('explorer.sortLexicographicLower')}` },
					{ key: 'lex:unicode', label: `${lexicographic === 'unicode' ? '✓ ' : ''}${t('explorer.sortLexicographicUnicode')}` },
				],
			},
		],
		[t, sortOrder, lexicographic],
	);
	/** 菜单选择：lex: 前缀写字典序偏好，其余按排序模式切换 */
	const handleClick = useCallback(
		({ key }: { key: string }) => {
			if (key.startsWith('lex:')) {
				setLexicographic(key.slice(4) as ExplorerSortLexicographic);
				return;
			}
			setSortOrder(key as ExplorerSortOrder);
		},
		[setSortOrder, setLexicographic],
	);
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
	onOpenScmMultiDiff,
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
	// 画布已加载历史中出现的引用（引用过滤选择器数据源；由 ScmGraphView 上抛）
	const [graphRefs, setGraphRefs] = useState<GraphCommitRef[]>([]);
	// 画布刷新令牌（自增触发画布重挂载，重新拉取历史）
	const [graphRefreshToken, setGraphRefreshToken] = useState(0);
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
							// info 挂载到窗口根容器：防跨窗口遮挡，且不被工具条 overflow 裁剪（Modal getContainer 同约定）
							getPopupContainer={getYunaRootPopupContainer}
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
								// info 挂载到窗口根容器：防跨窗口遮挡，且不被 dock 工具条裁剪（Modal getContainer 同约定）
								getPopupContainer={getYunaRootPopupContainer}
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
						{/* info 引用过滤选择器（按分支 / 远端 / 标签过滤画布历史） */}
						<Dropdown
							trigger={['click']}
							// info 挂载到窗口根容器：防跨窗口遮挡，且不被 dock 工具条裁剪（Modal getContainer 同约定）
							getPopupContainer={getYunaRootPopupContainer}
							menu={{
								items: [
									{
										key: GRAPH_REF_ALL,
										label: scmViewPrefs.graphRefFilter ? t('scm.graph.allRefs') : `✓ ${t('scm.graph.allRefs')}`,
									},
									...graphRefs.map((ref) => ({
										key: ref.name,
										label: scmViewPrefs.graphRefFilter === ref.name ? `✓ ${ref.name}` : ref.name,
									})),
								],
								onClick: ({ key }) => scmViewPrefs.setGraphRefFilter(key === GRAPH_REF_ALL ? '' : String(key)),
							}}
						>
							<button
								type="button"
								className={`ref-scm-graph-dock-ref ${scmViewPrefs.graphRefFilter ? 'is-active' : ''}`}
								title={t('scm.graph.refFilter')}
							>
								{scmViewPrefs.graphRefFilter || t('scm.graph.allRefs')}
							</button>
						</Dropdown>
						{/* info 传入 / 传出变更显示开关 */}
						<button
							type="button"
							className={`ref-scm-graph-dock-btn ${scmViewPrefs.graphShowIncoming ? 'is-active' : ''}`}
							aria-pressed={scmViewPrefs.graphShowIncoming}
							title={t('scm.graph.showIncoming')}
							onClick={() => scmViewPrefs.setGraphShowIncoming(!scmViewPrefs.graphShowIncoming)}
						>
							↓
						</button>
						<button
							type="button"
							className={`ref-scm-graph-dock-btn ${scmViewPrefs.graphShowOutgoing ? 'is-active' : ''}`}
							aria-pressed={scmViewPrefs.graphShowOutgoing}
							title={t('scm.graph.showOutgoing')}
							onClick={() => scmViewPrefs.setGraphShowOutgoing(!scmViewPrefs.graphShowOutgoing)}
						>
							↑
						</button>
						{/* info 刷新画布历史（重挂载触发重新拉取） */}
						<button
							type="button"
							className="ref-scm-graph-dock-btn"
							title={t('common.refresh')}
							onClick={() => setGraphRefreshToken((n) => n + 1)}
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
							onActionError={onGitActionError}
							onActionInfo={onGitActionInfo}
							onActionDone={() => void refreshGit()}
							onOpenCommitFile={onOpenCommitFile}
							historyViewMode={scmViewPrefs.historyViewMode}
							sync={activeGraphRoot.rootKey === 'main' ? gitSync : referenceSyncStatus[activeGraphRoot.rootKey]}
						refFilter={scmViewPrefs.graphRefFilter}
						onRefsChange={setGraphRefs}
						showIncoming={scmViewPrefs.graphShowIncoming}
						showOutgoing={scmViewPrefs.graphShowOutgoing}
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

/** 按根键把相对路径拼成本根绝对路径（未知/失联根返回 null） */
function folderAbsPathOf(folders: readonly YunaFolder[], rootKey: string, relPath: string): string | null {
	const folder = folders.find((f) => f.rootKey === rootKey);
	if (!folder || folder.exists === false || !folder.absPath) {
		return null;
	}
	const base = folder.absPath.replace(/[\\/]+$/, '');
	const rel = normalizeRel(relPath).replace(/^\/+/, '');
	return rel ? `${base}/${rel}` : base;
}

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
	referenceRootsEditable,
	notifyError,
	isReadonlyRel,
	onDontAskDelete,
	focusEditor,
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
	/** 参考根是否可编辑（false 时参考根展示只读锁；undefined 未接线不置锁） */
	referenceRootsEditable?: boolean;
	/** 错误提示通道（粘贴部分失败汇总） */
	notifyError?: (msg: string) => void;
	/** 导入目标只读判定（系统剪贴板导入门禁；缺省按非只读处理） */
	isReadonlyRel?: (rootKey: string, rel: string) => boolean;
	/** 删除确认「不再询问」写回（关闭 explorer.confirmDelete） */
	onDontAskDelete: () => void;
	/** Enter 打开文件后请求编辑器获得焦点 */
	focusEditor: () => void;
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
			const rel = normalizeRel(tab.filePath.trim());
			if (!rel) {
				continue;
			}
			const key = tab.rootKey ?? MAIN_ROOT_KEY;
			(map[key] ??= []).push(rel);
		}
		return map;
	}, [openTabs]);
	/** 只读 glob 配置（files.readonlyInclude / readonlyExclude 设置映射） */
	const readonlyGlobs = useMemo(
		() => ({ include: explorerViewSettings.readonlyInclude, exclude: explorerViewSettings.readonlyExclude }),
		[explorerViewSettings.readonlyInclude, explorerViewSettings.readonlyExclude],
	);
	/** 行级只读判定：直接调用共享只读判定（根级只读由树内规则叠加） */
	const isExplorerRowReadonly = useCallback(
		(row: ExplorerPolicyRow) => isReadonlyByGlobs(row.node.rel, row.node.kind === 'dir', readonlyGlobs),
		[readonlyGlobs],
	);
	/** 行级未保存判定：同根下文件自身或目录后代存在脏标签 */
	const isExplorerRowDirty = useCallback(
		(row: ExplorerPolicyRow) => isRowDirtyByOpenTabs(row, openTabs),
		[openTabs],
	);
	/** 可重排根键（仅参考根；主根恒置首） */
	const reorderableRootKeys = useMemo(
		() => folders.filter((f) => f.kind === 'reference').map((f) => f.rootKey),
		[folders]
	);
	/** 根行拖拽重排：按目标前后位置重写参考根顺序（返回 Promise 供树确认弹窗展示执行期 loading） */
	const handleReorderRoots = useCallback(
		(sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => {
			if (sourceRootKey === targetRootKey) {
				return Promise.resolve();
			}
			const refs = reorderableRootKeys.filter((key) => key !== sourceRootKey);
			const targetIdx = refs.indexOf(targetRootKey);
			if (targetIdx < 0) {
				return Promise.resolve();
			}
			refs.splice(position === 'after' ? targetIdx + 1 : targetIdx, 0, sourceRootKey);
			return onReorderReferenceFolders(refs);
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
	/** 按根键映射绝对路径（树拖出 uri-list 构造：行相对路径拼所属根绝对路径；未知根返回 null） */
	const resolveAbsPath = useCallback(
		(rootKey: string, relPath: string) => folderAbsPathOf(folders, rootKey, relPath),
		[folders],
	);
	/** 取消剪切态：直接清空共享剪贴板（Esc 取消剪切的上层入口） */
	const handleCancelCut = useCallback(() => setClipboard(null), [setClipboard]);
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
			onCancelCut={handleCancelCut}
			onFindInFolder={onFindInFolder}
			settings={explorerViewSettings}
			revealFocusNoScroll={editorSettings?.explorerAutoReveal === 'focusNoScroll'}
			visibleRelsByRoot={visibleRelsByRoot}
			onReorderRoots={handleReorderRoots}
			reorderableRootKeys={reorderableRootKeys}
			resolveAbsPath={resolveAbsPath}
			// info 展开/折叠状态按工作区隔离持久化（缺省 null 时不落盘）
			persistKey={workspace ?? undefined}
			referenceRootsEditable={referenceRootsEditable}
			notifyError={notifyError}
			isReadonlyRow={isExplorerRowReadonly}
			isReadonlyRel={isReadonlyRel}
			isRowDirty={isExplorerRowDirty}
			onDontAskDelete={onDontAskDelete}
			focusEditor={focusEditor}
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
	/** 关闭全部已打开编辑器（逐个走既有关闭链） */
	onCloseAllOpenEditors: (tabIds: readonly string[]) => void;
	/** 保存全部已打开编辑器（仅待保存集合批量落盘） */
	onSaveAllOpenEditors: (tabs: readonly EditorTab[]) => Promise<void> | void;
	/** 保存全部进行中（Open Editors 保存按钮 loading） */
	savingOpenEditors: boolean;
	/** 正在保存的 Open Editors 分组 id（组头保存按钮 loading） */
	savingGroupId?: string | null;
	/** 正在关闭的 Open Editors 分组 id（组头关闭按钮 loading） */
	closingGroupId?: string | null;
	/** Open Editors 行拖拽组内重排（来源 tab 落到目标 tab 前/后） */
	onReorderOpenEditors: (fromTabId: string, toTabId: string, position: 'before' | 'after') => void;
	/** 编辑器分组数据（多组时 Open Editors 按组渲染组头） */
	openEditorGroups?: readonly OpenEditorsGroup[];
	/** 保存指定分组（组内待保存标签逐个落盘） */
	onSaveOpenEditorGroup: (groupId: string) => void;
	/** 关闭指定分组（组内标签逐个走关闭链） */
	onCloseOpenEditorGroup: (groupId: string) => void;
	/** 预览标签固定（清除预览态） */
	onUnpinOpenEditor: (tabId: string) => void;
	/** 外部文件拖入 Open Editors 分组 */
	onDropOpenEditorsExternal: (payload: OpenEditorsExternalDropPayload) => void;
	/** 新建未命名文件（文件菜单同款保存对话框通道） */
	onNewUntitledFile: () => void;
	/** 切换编辑器组布局（单组 ↔ 双列） */
	onToggleEditorGroupLayout: () => void;
	/** 资源管理器树命令句柄（标题按钮与命令面板共用） */
	explorerTreeRef: RefObject<WorkspaceExplorerHandle | null>;
	/** 删除确认「不再询问」写回 */
	onDontAskExplorerDelete: () => void;
	/** Enter 打开文件后聚焦编辑器 */
	focusEditor: () => void;
	/** 参考根是否可编辑（false 时参考根展示只读锁；undefined 未接线不置锁） */
	referenceRootsEditable?: boolean;
	/** 错误提示通道（粘贴部分失败汇总） */
	notifyError?: (msg: string) => void;
	/** 导入目标只读判定（系统剪贴板导入门禁；缺省按非只读处理） */
	isReadonlyRel?: (rootKey: string, rel: string) => boolean;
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
	onCloseAllOpenEditors,
	onSaveAllOpenEditors,
	savingOpenEditors,
	savingGroupId,
	closingGroupId,
	onReorderOpenEditors,
	openEditorGroups,
	onSaveOpenEditorGroup,
	onCloseOpenEditorGroup,
	onUnpinOpenEditor,
	onDropOpenEditorsExternal,
	onNewUntitledFile,
	onToggleEditorGroupLayout,
	explorerTreeRef,
	onDontAskExplorerDelete,
	focusEditor,
	referenceRootsEditable,
	notifyError,
	isReadonlyRel,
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

	// 资源管理器标题「…」菜单弹层锚点（null = 收起）
	const [explorerHeaderMenu, setExplorerHeaderMenu] = useState<{ x: number; y: number } | null>(null);
	// 参考项目列表（多根合并树顶级节点序列；主项目置首）
	const referenceFolders = useMemo(() => folders.filter((f) => f.kind === 'reference'), [folders]);
	// 添加参考项目弹层选择器请求进行中
	const [pickerBusy, setPickerBusy] = useState(false);
	// 侧栏空白区拖入追加参考根进行中（防同批次并发请求）
	const rootDropBusyRef = useRef(false);
	// 合并单树 ref 由上层持有（标题栏 inline 新建/折叠全部/手动刷新与命令面板共用）
	// Open Editors 行绝对路径解析（复用按根拼路径逻辑，供拖出到编辑器区开档）
	const resolveTabAbsPath = useCallback(
		(tab: EditorTab) => folderAbsPathOf(folders, tab.rootKey ?? MAIN_ROOT_KEY, tab.filePath),
		[folders],
	);
	// OS 拖入兜底：uri-list 缺失时经 shell 解析文件绝对路径（解析不到返回 null）
	const resolveDroppedFilePath = useCallback(
		(file: File) => shell?.getPathForFile?.(file) ?? null,
		[shell],
	);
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
		explorerTreeRef.current?.collapseAll();
	}, [explorerTreeRef]);

	/** 手动刷新：git 徽标 + 合并树全量重拉（B10.2 全量重载当前 roots） */
	const refreshAllTrees = useCallback(() => {
		refreshGit();
		explorerTreeRef.current?.refresh();
	}, [refreshGit, explorerTreeRef]);

	/** 撤销/重做菜单执行器（与树键盘共用同一日志执行链路与确认级别） */
	const undoMenu = useExplorerUndoKeys({
		refresh: refreshAllTrees,
		enabled: editorSettings?.explorerEnableUndo !== false,
		confirmUndo: editorSettings?.explorerConfirmUndo,
	});

	/** 日志快照订阅（菜单项可用性随栈变化实时刷新） */
	const undoJournal = useSyncExternalStore(subscribeExplorerUndoJournal, getExplorerUndoJournalSnapshot);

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

	/**
	 * 侧栏空白区拖入：仓外文件夹追加为参考根（树内空白区由树自身承接导入/移动，不在此重复处理）。
	 * 落点位于树容器内时跳过，避免与树内空白区投放语义重叠。
	 */
	const handleSidebarDrop = useCallback(
		(e: DragEvent<HTMLDivElement>) => {
			e.preventDefault();
			const types = Array.from(e.dataTransfer.types);
			if (!isExternalFilesDrag(types) || !shell || !workspace || referenceActionBusy) {
				return;
			}
			// info 树内事件已阻止冒泡；仍以标记属性兜底，避免与树内空白区投放语义重叠
			const target = e.target;
			if (target instanceof HTMLElement && target.closest('[data-explorer-tree]')) {
				return;
			}
			if (rootDropBusyRef.current) {
				return;
			}
			const files = Array.from(e.dataTransfer.files ?? []);
			if (files.length === 0) {
				return;
			}
			const absPaths: string[] = [];
			for (const file of files) {
				const absPath = shell.getPathForFile?.(file) ?? null;
				if (absPath) {
					absPaths.push(absPath);
				}
			}
			if (absPaths.length === 0) {
				return;
			}
			rootDropBusyRef.current = true;
			void (async () => {
				try {
					for (const absPath of absPaths) {
						await onAddReferenceFolder(absPath);
					}
				} finally {
					rootDropBusyRef.current = false;
				}
			})();
		},
		[shell, workspace, referenceActionBusy, onAddReferenceFolder],
	);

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
			{
				key: 'newUntitledFile',
				label: t('explorer.newUntitledFile'),
				disabled: !hasShellAndWorkspace,
				onClick: onNewUntitledFile,
			},
			{
				key: 'toggleEditorGroupLayout',
				label: t('explorer.toggleEditorGroupLayout'),
				disabled: !hasShellAndWorkspace,
				onClick: onToggleEditorGroupLayout,
			},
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
			// info 撤销/重做文件操作：可用性取日志快照，执行与键盘共用同一链路（enableUndo 关闭或栈空时禁用）
			{
				key: 'undoFileOperation',
				label: t('explorer.menuUndo'),
				separatorBefore: true,
				disabled: editorSettings?.explorerEnableUndo === false || !undoJournal.canUndo,
				onClick: undoMenu.runUndo,
			},
			{
				key: 'redoFileOperation',
				label: t('explorer.menuRedo'),
				disabled: editorSettings?.explorerEnableUndo === false || !undoJournal.canRedo,
				onClick: undoMenu.runRedo,
			},
		],
		[
			t,
			workspace,
			revealWorkspaceInOs,
			setWorkspacePickerOpen,
			referenceActionBusy,
			pickerBusy,
			handlePickReferenceFolder,
			hasShellAndWorkspace,
			onNewUntitledFile,
			onToggleEditorGroupLayout,
			editorSettings?.explorerEnableUndo,
			undoJournal.canUndo,
			undoJournal.canRedo,
			undoMenu.runUndo,
			undoMenu.runRedo,
		],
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
							<EditorOpenEditorsSection
								tabs={openTabs}
								activeTabId={activeTabId}
								onActivate={onActivateOpenEditor}
								onClose={onCloseOpenEditor}
								onCloseAll={onCloseAllOpenEditors}
								onSaveAll={onSaveAllOpenEditors}
								saving={savingOpenEditors}
								savingGroupId={savingGroupId}
								closingGroupId={closingGroupId}
								onReorder={onReorderOpenEditors}
								// info 拖出到编辑器区开档：按 tab 归属根拼绝对路径（未知根返回 null 不写 uri-list）
								resolveTabAbsPath={resolveTabAbsPath}
								// info OS 拖入兜底：仅 Files 无 uri-list 时解析文件名路径
								resolveDroppedFilePath={resolveDroppedFilePath}
								// info 多分组视图：组头保存/关闭组与行内固定预览
								groups={openEditorGroups}
								onSaveGroup={onSaveOpenEditorGroup}
								onCloseGroup={onCloseOpenEditorGroup}
								onUnpin={onUnpinOpenEditor}
								onDropExternal={onDropOpenEditorsExternal}
								// info 列表最大可见行数（0 表示不限制）
								minVisible={editorSettings?.explorerOpenEditorsMinVisible ?? 0}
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
									onClick={() => explorerTreeRef.current?.beginCreate('file')}
								>
									<ExplorerCodicon code={CodiconCode.newFile} />
								</button>
								<button
									type="button"
									className="ref-editor-sidebar-action"
									title={t('explorer.ctx.newFolder')}
									aria-label={t('explorer.ctx.newFolder')}
									onClick={() => explorerTreeRef.current?.beginCreate('dir')}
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
										editorSidebarRevealTarget={editorSidebarRevealTarget}
										workspaceExplorerActions={workspaceExplorerActions}
										referenceActionDeps={referenceActionDeps}
										folders={folders}
										referencePathStatus={referencePathStatus}
										onExplorerOpenFile={onExplorerOpenFile}
										onExplorerReferenceOpenFile={onExplorerReferenceOpenFile}
										treeRef={explorerTreeRef}
										clipboard={explorerClipboard}
										setClipboard={setExplorerClipboard}
										onFindInFolder={handleExplorerFindInFolder}
										onRemoveReferenceFolder={onRemoveReferenceFolder}
										editorSettings={editorSettings}
										openTabs={openTabs}
										onReorderReferenceFolders={onReorderReferenceFolders}
										referenceRootsEditable={referenceRootsEditable}
										notifyError={notifyError}
										isReadonlyRel={isReadonlyRel}
										onDontAskDelete={onDontAskExplorerDelete}
										focusEditor={focusEditor}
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
			{/* 撤销/重做确认（explorer.confirmUndo；菜单与键盘共用同一弹窗范式） */}
			<ExplorerUndoConfirmDialog
				pending={undoMenu.pendingConfirm}
				onConfirm={undoMenu.confirmPending}
				onCancel={undoMenu.cancelPending}
			/>
		</div>
	);
});
