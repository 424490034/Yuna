import { memo, useCallback, useRef } from 'react';
import { useAppShellChromeCore, useAppShellGitActions } from '../shell/appShellContexts';
import { IconChevron, IconExplorer, IconExtensions, IconGitSCM, IconPlugin, IconSearch, IconWarning } from '../common/icons';
import { useI18n } from '../../i18n';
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

/** 分区插槽激活类名（保活挂载，切换仅隐藏不卸载） */
function paneSlotClassName(current: EditorLeftSidebarView, view: EditorLeftSidebarView): string {
	return `ref-editor-pane-slot ${current === view ? '' : 'is-hidden'}`;
}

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

/** 编辑器左侧栏：活动栏视图切换骨架 + 常驻/懒挂载分区插槽 */
export const EditorLeftSidebar = memo(function EditorLeftSidebar(props: EditorLeftSidebarProps) {
	const { t } = useI18n();
	const { editorLeftSidebarView, setEditorLeftSidebarView, setWorkspacePickerOpen, openSettingsPage } = props;
	// shell 与工作区是否就绪
	const hasShellAndWorkspace = Boolean(props.shell && props.workspace);
	const activateGitView = useCallback(() => {
		setEditorLeftSidebarView('git');
	}, [setEditorLeftSidebarView]);

	// 保活视图集合（懒挂载：首次访问后常驻；渲染期登记当前视图，保证切换当帧挂载）
	const visitedViewsRef = useRef<ReadonlySet<string>>(new Set(['explorer']));
	if (!visitedViewsRef.current.has(editorLeftSidebarView)) {
		visitedViewsRef.current = new Set(visitedViewsRef.current).add(editorLeftSidebarView);
	}
	const visitedViews = visitedViewsRef.current;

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
				<EditorGitTabButton isActive={editorLeftSidebarView === 'git'} onActivate={activateGitView} />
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
		</div>
	);
});
