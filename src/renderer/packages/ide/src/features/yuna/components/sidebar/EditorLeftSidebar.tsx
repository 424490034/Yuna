/**
 * EditorLeftSidebar — 编辑器左侧栏：活动栏（badge/拖拽排序/右键/toggle）+ 保活分区插槽。
 *
 * 交互：点击已激活视图收起侧栏（300ms 双击防抖）、图标 HTML5 DnD 重排、
 * 右键隐藏/重置、角标三源聚合（SCM/问题/扩展，数据不可达降级隐藏）。
 */

import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { useAppShellGitActions, useAppShellGitFiles } from '../shell/appShellContexts';
import { IconChevron, IconExplorer, IconExtensions, IconGitSCM, IconPlugin, IconSearch, IconWarning } from '../common/icons';
import { useI18n } from '../../i18n';
import { aggregateActivityBadge, resolveScmActivityBadge } from '../../utils/activityBadge';
import type { ActivityBadge } from '../../utils/activityBadge';
import { useWorkspaceProblems } from '../../hooks/useWorkspaceProblems';
// info 辅助侧栏状态（活动栏「移动到辅助侧栏」打开对应容器）
import { useAuxBarContainers } from '../../hooks/useAuxBarContainers';
import { getAuxViewContainer } from '../auxbar/auxViewContainerRegistry';
import {
	DEFAULT_SIDEBAR_VIEWS,
	readSidebarCollapsed,
	readSidebarHidden,
	readSidebarOrder,
	reorderSidebarViews,
	toggleSidebarHidden,
	writeSidebarCollapsed,
	writeSidebarHidden,
	writeSidebarOrder,
} from './editorLeftSidebarOrder';
import type { SidebarViewId } from './editorLeftSidebarOrder';
import { buildSidebarBadgeSources } from './editorLeftSidebarBadgeData';
import { EditorActivityTabButton } from './EditorActivityTabButton';
import { EditorSidebarContextMenu } from './EditorSidebarContextMenu';
import { EditorExplorerSidebarSection } from './EditorExplorerSidebarSection';
import { EditorSearchSidebarSection } from './EditorSearchSidebarSection';
import { EditorLeftSidebarGitPane } from './EditorScmSidebarSection';
import { EditorExtensionsSidebarSection } from './EditorExtensionsSidebarSection';
import { EditorProblemsSidebarSection } from './EditorProblemsSidebarSection';
import type { EditorLeftSidebarProps } from './editorLeftSidebarTypes';

export { EditorLeftSidebarGitPane } from './EditorScmSidebarSection';
export type { EditorGitPaneProps, EditorLeftSidebarProps } from './editorLeftSidebarTypes';

/** 侧栏视图枚举 */
type EditorLeftSidebarView = EditorLeftSidebarProps['editorLeftSidebarView'];

/** 点击防抖窗口（官方 preventDoubleClickDelay = 300ms） */
const PREVENT_DOUBLE_CLICK_DELAY_MS = 300;

/** 活动栏视图 → 辅助侧栏容器 id 映射（无映射或容器未注册时不提供 Move To 项） */
const AUX_CONTAINER_BY_VIEW: Partial<Record<SidebarViewId, string>> = {
	problems: 'workbench.view.problems',
};

/** 分区插槽激活类名（保活挂载，切换仅隐藏不卸载） */
function paneSlotClassName(current: EditorLeftSidebarView, view: EditorLeftSidebarView): string {
	return `ref-editor-pane-slot ${current === view ? '' : 'is-hidden'}`;
}

/** 编辑器左侧栏：活动栏视图切换骨架 + 常驻/懒挂载分区插槽 */
export const EditorLeftSidebar = memo(function EditorLeftSidebar(props: EditorLeftSidebarProps) {
	const { t } = useI18n();
	const { editorLeftSidebarView, setEditorLeftSidebarView, setWorkspacePickerOpen, openSettingsPage, onToggleSidebarCollapsed } = props;
	// shell 与工作区是否就绪
	const hasShellAndWorkspace = Boolean(props.shell && props.workspace);
	// SCM/问题角标数据（gitFiles 上下文 + markers 聚合）
	const gitFiles = useAppShellGitFiles();
	// 问题计数（与问题面板同一数据流）
	const problemsState = useWorkspaceProblems(props.folders, props.workspace);
	// 视图顺序（持久化归一；未持久化回落默认序）
	const [order, setOrder] = useState<SidebarViewId[]>(() => readSidebarOrder() ?? [...DEFAULT_SIDEBAR_VIEWS]);
	// 隐藏视图集合
	const [hidden, setHidden] = useState<SidebarViewId[]>(() => readSidebarHidden());
	// 侧栏面板折叠态（官方 toggle 语义的内部降级实现）
	const [paneCollapsed, setPaneCollapsed] = useState<boolean>(() => readSidebarCollapsed());
	// 右键菜单状态（坐标 + 视图）
	const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; view: SidebarViewId } | null>(null);
	// 上次点击时间戳（双击防抖；官方按动作实例计时，此处按视图分键）
	const lastRunRef = useRef<Map<string, number>>(new Map());

	// 保活视图集合（懒挂载：首次访问后常驻；渲染期登记当前视图，保证切换当帧挂载）
	const visitedViewsRef = useRef<ReadonlySet<string>>(new Set(['explorer']));
	if (!visitedViewsRef.current.has(editorLeftSidebarView)) {
		visitedViewsRef.current = new Set(visitedViewsRef.current).add(editorLeftSidebarView);
	}
	const visitedViews = visitedViewsRef.current;

	// SCM 角标源聚合（主项目 + 参考项目变更数）
	const badge = useMemo<ActivityBadge | null>(() => {
		const refChangedTotal = Object.values(gitFiles.referenceChangedPaths ?? {}).reduce(
			(total, paths) => total + paths.length,
			0
		);
		return aggregateActivityBadge(
			buildSidebarBadgeSources({
				mainChanged: gitFiles.gitChangedPaths.length,
				referenceChanged: refChangedTotal,
				errorCount: problemsState.counts.error,
				extensionUpdates: null,
			})
		);
	}, [gitFiles.gitChangedPaths, gitFiles.referenceChangedPaths, problemsState.counts.error]);

	// 各视图角标（SCM 图标只承接 SCM 来源，问题/扩展角标不得误挂）
	const badgeFor = useCallback(
		(view: SidebarViewId): ActivityBadge | null => {
			return view === 'git' ? resolveScmActivityBadge(badge) : null;
		},
		[badge]
	);

	// 视图点击：已激活再点收起（toggle 语义），未激活切换视图；300ms 双击防抖（按视图分键）
	const activateView = useCallback(
		(view: EditorLeftSidebarView) => {
			const now = Date.now();
			const last = lastRunRef.current.get(view) ?? 0;
			if (now - last < PREVENT_DOUBLE_CLICK_DELAY_MS) {
				return;
			}
			lastRunRef.current.set(view, now);
			// 已激活视图再点：优先走父级整体显隐回调（缺省降级为面板内折叠）
			if (view === editorLeftSidebarView) {
				if (typeof onToggleSidebarCollapsed === 'function') {
					onToggleSidebarCollapsed();
					return;
				}
				setPaneCollapsed((prev) => {
					writeSidebarCollapsed(!prev);
					return !prev;
				});
				return;
			}
			setEditorLeftSidebarView(view);
		},
		[editorLeftSidebarView, onToggleSidebarCollapsed, setEditorLeftSidebarView]
	);

	// Git 视图激活（保留既有 refreshGit 联动：只刷新轻状态，预览由面板缺口检测后补齐）
	const gitActions = useAppShellGitActions();	const activateGitView = useCallback(() => {
		activateView('git');
		void gitActions.refreshGit();
	}, [activateView, gitActions]);

	// 辅助侧栏共享状态（打开指定容器：显示 + 激活）
	const { openContainer } = useAuxBarContainers();

	// 右键命中的视图是否已有可打开的辅助容器
	const auxContainerIdOf = useCallback((view: SidebarViewId): string | null => {
		const id = AUX_CONTAINER_BY_VIEW[view];
		return id && getAuxViewContainer(id) ? id : null;
	}, []);

	// 移动到辅助侧栏（打开对应容器）
	const handleMoveToAuxBar = useCallback(
		(view: SidebarViewId) => {
			const id = auxContainerIdOf(view);
			if (id) {
				openContainer(id);
			}
		},
		[auxContainerIdOf, openContainer]
	);

	// 拖拽重排：归一后持久化
	const handleDropTo = useCallback(
		(source: SidebarViewId, target: SidebarViewId) => {
			setOrder((prev) => {
				const next = reorderSidebarViews(prev, source, target);
				writeSidebarOrder(next);
				return next;
			});
		},
		[]
	);

	// 切换视图隐藏（官方 pinned count>1 门禁由 toggleSidebarHidden 保证）
	const handleToggleHidden = useCallback((view: SidebarViewId) => {
		setHidden((prev) => {
			const next = toggleSidebarHidden(prev, view);
			writeSidebarHidden(next);
			return next;
		});
	}, []);

	// 重置：顺序回默认、隐藏清空（持久化同步）
	const handleReset = useCallback(() => {
		setOrder([...DEFAULT_SIDEBAR_VIEWS]);
		setHidden([]);
		writeSidebarOrder([...DEFAULT_SIDEBAR_VIEWS]);
		writeSidebarHidden([]);
	}, []);

	// 右键菜单打开
	const openCtxMenu = useCallback((x: number, y: number, view: SidebarViewId) => {
		setCtxMenu({ x, y, view });
	}, []);

	// 右键菜单关闭
	const closeCtxMenu = useCallback(() => {
		setCtxMenu(null);
	}, []);

	// 视图展示名映射（右键菜单文案）
	const viewNameOf = useCallback(
		(view: SidebarViewId): string => {
			const keyMap: Record<SidebarViewId, string> = {
				explorer: 'app.tabExplorer',
				search: 'app.tabSearch',
				git: 'app.tabGit',
				extensions: 'extensions.title',
				problems: 'app.tabProblems',
			};
			return t(keyMap[view]);
		},
		[t]
	);

	// 可见视图序列（隐藏剔除后按 order 排列）
	const visibleViews = useMemo(() => order.filter((v) => !hidden.includes(v)), [order, hidden]);

	// 视图 → 按钮配置（图标与标题；渲染期按 visibleViews 展开）
	const viewButton = useCallback(
		(view: SidebarViewId) => {
			const iconMap: Record<SidebarViewId, React.ReactNode> = {
				explorer: <IconExplorer />,
				search: <IconSearch />,
				git: <IconGitSCM />,
				extensions: <IconExtensions />,
				problems: <IconWarning />,
			};
			const titleMap: Record<SidebarViewId, string> = {
				explorer: t('app.tabExplorer'),
				search: t('app.tabSearch'),
				git: t('app.tabGit'),
				extensions: t('extensions.title'),
				problems: t('app.tabProblems'),
			};
			return (
				<EditorActivityTabButton
					key={view}
					view={view}
					title={titleMap[view]}
					isActive={editorLeftSidebarView === view && !paneCollapsed}
					icon={iconMap[view]}
					badge={badgeFor(view)}
					onActivate={
						view === 'git'
							? activateGitView
							: () => activateView(view as EditorLeftSidebarView)
					}
					onDropTo={handleDropTo}
					onContextMenu={openCtxMenu}
				/>
			);
		},
		[t, editorLeftSidebarView, paneCollapsed, badgeFor, activateView, activateGitView, handleDropTo, openCtxMenu]
	);

	return (
		<div className="ref-left-editor-nest">
			<div className="ref-editor-activity-bar" aria-label={t('app.rightSidebarViews')}>
				{visibleViews.map((view) => viewButton(view))}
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

			<div className={`ref-editor-sidebar-pane ${paneCollapsed ? 'is-pane-collapsed' : ''}`}>
				{/* 资源管理器（默认视图）：常驻插槽，切换仅隐藏不卸载 */}
				<div className={paneSlotClassName(editorLeftSidebarView, 'explorer')}>
					<EditorExplorerSidebarSection {...props} t={t} hasShellAndWorkspace={hasShellAndWorkspace} />
				</div>

				{/* 搜索：懒挂载保活（首次访问后常驻插槽，切换不重置查询与结果） */}
				{visitedViews.has('search') ? (
					<div className={paneSlotClassName(editorLeftSidebarView, 'search')}>
						<EditorSearchSidebarSection
							{...props}
							t={t}
							hasShellAndWorkspace={hasShellAndWorkspace}
							active={editorLeftSidebarView === 'search'}
						/>
					</div>
				) : null}

				{/* 源代码管理：懒挂载保活（首次访问后常驻插槽，保留提交草稿与折叠态） */}
				{visitedViews.has('git') ? (
					<div className={paneSlotClassName(editorLeftSidebarView, 'git')}>
						<EditorLeftSidebarGitPane {...props.gitPaneProps} active={editorLeftSidebarView === 'git'} />
					</div>
				) : null}

				{/* 扩展视图：懒挂载保活（首次访问后常驻插槽，保留搜索与详情态） */}
				{visitedViews.has('extensions') ? (
					<div className={paneSlotClassName(editorLeftSidebarView, 'extensions')}>
						<EditorExtensionsSidebarSection shell={props.shell} />
					</div>
				) : null}
				{/* 问题视图：懒挂载保活（首次访问后常驻插槽） */}
				{visitedViews.has('problems') ? (
					<div className={paneSlotClassName(editorLeftSidebarView, 'problems')}>
						<EditorProblemsSidebarSection
							folders={props.folders}
							workspace={props.workspace}
							onOpenMatchAtLine={props.onOpenMatchAtLine}
						/>
					</div>
				) : null}
			</div>

			{ctxMenu ? (
				<EditorSidebarContextMenu
					x={ctxMenu.x}
					y={ctxMenu.y}
					view={ctxMenu.view}
					hidden={hidden}
					t={t}
					viewNameOf={viewNameOf}
					onClose={closeCtxMenu}
					onToggleHidden={handleToggleHidden}
					onReset={handleReset}
					onMoveToAuxBar={
						auxContainerIdOf(ctxMenu.view)
							? () => handleMoveToAuxBar(ctxMenu.view)
							: undefined
					}
				/>
			) : null}
		</div>
	);
});
