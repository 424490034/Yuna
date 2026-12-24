import {
	Activity,
	Suspense,
	lazy,
	memo,
	useCallback,
	useRef,
	type ComponentProps,
	type Dispatch,
	type RefObject,
	type SetStateAction,
} from 'react';
import { BrandLogo } from '../common/BrandLogo';
import { ComposerAtMenu } from '../../../../../../agent-chat/src/components/menus/ComposerAtMenu';
import { ComposerUrlCompletionMenu } from '../../../../../../agent-chat/src/components/menus/ComposerUrlCompletionMenu';
import type { UrlCompletionItem } from '../../../../../../agent-chat/src/utils/composerUrlToken';
import {
	ComposerPlusMenu,
	type ComposerMode,
	type ComposerPlusMcpItem,
	type ComposerPlusSkillItem,
	type ComposerPlusKnowledgeBaseItem,
} from '../../../../../../agent-chat/src/components/menus/ComposerPlusMenu';
import { ComposerSlashMenu } from '../../../../../../agent-chat/src/components/menus/ComposerSlashMenu';
import { GitBranchPickerDropdown } from '../menus/GitBranchPickerDropdown';
import { ModelPickerDropdown, type ModelPickerItem } from '../../../../../../agent-chat/src/components/menus/ModelPickerDropdown';
import { OpenWorkspaceModal } from '../sidebar/OpenWorkspaceModal';
import { AsyncJobsPanel } from '../../../../../../agent-chat/src/components/asyncJobs/AsyncJobsPanel';
import { QuickOpenPalette } from '../common/quickOpenPalette';
import { executeExtensionCommand, listExtensionCommands } from '../../extensions/extCommandRuntime';
import { PluginSlotOutlet } from '../../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import type { DshSettingsOnboardingStep } from '../../extensions/dshRuntime/useDshSettingsOnboarding';
import type { QuickOpenSearchFn } from '../../../../../../agent-chat/src/hooks/useWorkspaceManager';
import { SlashCommandsHelpPop } from '../panel/SlashCommandsHelpPop';
import { SettingsErrorBoundary } from './SettingsErrorBoundary';
import type { SettingsPageProps } from '../../../../../../agent-chat/src/components/settings/SettingsPage';
import { SettingsOverlayStackProvider } from '../../../../../../agent-chat/src/components/settings/settingsOverlayStack';
import type { CaretRectSnapshot } from '../../../../../../agent-chat/src/utils/caretRectSnapshot';
import type { AtMenuItem } from '../../../../../../agent-chat/src/utils/composerAtMention';
import type { SlashCommandListRow } from '../../../../../../agent-chat/src/utils/composerSlashCommands';
import { useWebSearchAvailability } from '../../../../../../agent-chat/src/hooks/useWebSearchAvailability';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type { ThinkingLevel } from '../../../../../../agent-chat/src/types/ipcTypes';
import type { ModelSpeedId } from '../../../../../../../../shared/ai/modelSpeedCapability';
import type { StreamingToast } from '../../../../../../agent-chat/src/hooks/useStreamingChat';
// info 编码 CLI ACP 选择器菜单项类型（T20 入口接线）
import type { CodeCliMenuItem } from '../../../../../../agent-chat/src/hooks/useAcpCliMenu';
import { IconArchive, IconArrowUpRight, IconFolderPlus, IconPencil, IconTrash } from '../../../../../../agent-chat/src/components/common/icons';
import type { AgentSidebarWorkspace } from '../../../../../../agent-chat/src/components/sidebar/AgentLeftSidebar';
import { useSessionArchiveUi } from '../../contexts/SessionArchiveUiContext';
import type { ShellLayoutMode } from '../../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import { useAppShellGitActions, useAppShellGitMeta } from '../../../../../../agent-chat/src/components/shell/appShellContexts';
import { DshContextMenuOverlay } from './DshContextMenuOverlay';

const SettingsPage = lazy(() => import('../../../../../../agent-chat/src/components/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));

/** 分支选择器：内部订阅 Git Meta/Actions，避免父组件因 pathStatus/diff 等大对象更新而带动整层 overlays props 失效 */
function GitBranchPickerOverlaySection({
	shell,
	composerGitBranchAnchorRef,
	showTransientToast,
}: {
	shell: Window['yunaShell'] | undefined;
	composerGitBranchAnchorRef: RefObject<HTMLElement | null>;
	showTransientToast: (ok: boolean, text: string, durationMs?: number) => void;
}) {
	const {
		gitBranchPickerOpen,
		gitStatusOk,
		gitBranchList,
		gitBranchListCurrent,
		gitBranch,
	} = useAppShellGitMeta();
	const { refreshGit, onGitBranchListFresh, setGitBranchPickerOpen } = useAppShellGitActions();
	const handleCloseGitBranchPicker = useCallback(
		() => setGitBranchPickerOpen(false),
		[setGitBranchPickerOpen]
	);
	return (
		<GitBranchPickerDropdown
			open={gitBranchPickerOpen}
			onClose={handleCloseGitBranchPicker}
			anchorRef={composerGitBranchAnchorRef}
			shell={shell ?? null}
			repoReady={gitStatusOk}
			branches={gitBranchList}
			listCurrent={gitBranchListCurrent}
			onBranchListFresh={onGitBranchListFresh}
			displayBranch={gitBranch}
			onAfterGitChange={() => void refreshGit()}
			onNotify={showTransientToast}
		/>
	);
}

export type AppShellOverlaysProps = {
	t: TFunction;
	shell: Window['yunaShell'] | undefined;
	workspace: string | null;
	homePath: string;
	workspaceFileList: string[];
	/** 参考项目名映射（rootKey → 展示名；快速打开参考条目 description 前缀用） */
	referenceNames: Record<string, string>;
	homeRecents: string[];
	filePath: string;
	searchWorkspaceSymbolsFn:
		| ((query: string) => Promise<{ name: string; path: string; line: number; kind: string }[]>)
		| undefined;
	applyWorkspacePath: (path: string) => void | Promise<void>;
	openWorkspaceByPath: (path: string) => void | Promise<void | boolean>;
	/** 打开前置决策（editor surface 独立语义）：同根 no-op / 聚焦持有 editor 窗口时返回 false 跳过本窗口挂载 */
	onBeforeOpenWorkspace?: (path: string) => Promise<boolean>;
	/** 工作区浮动菜单 */
	workspaceMenuRef: RefObject<HTMLDivElement | null>;
	activeWorkspaceMenuItem: AgentSidebarWorkspace | null;
	workspaceMenuPosition: { top: number; left: number } | null;
	/** 关闭工作区浮动菜单 */
	closeWorkspaceMenu: () => void;
	revealWorkspaceInOs: (path: string) => void | Promise<void>;
	beginWorkspaceAliasEdit: (path: string) => void;
	removeWorkspaceFromSidebar: (path: string) => void;
	/** 从「···」菜单为该工作区绑定子项目（打开目录选择） */
	onBindReferenceFromMenu: (path: string) => void;
	/** 后台任务抽屉（编辑器对话栏更多菜单与回复操作栏入口） */
	asyncJobsDrawerOpen: boolean;
	/** 抽屉会话过滤：null 表示全局 */
	asyncJobsThreadId: string | null;
	/** 抽屉定位任务 id */
	asyncJobsFocusJobId: string | null;
	handleCloseAsyncJobsDrawer: () => void;
	/** 打开工作区 */
	workspacePickerOpen: boolean;
	handleCloseWorkspacePicker: () => void;
	setWorkspacePickerOpen: Dispatch<SetStateAction<boolean>>;
	/** Quick open */
	quickOpenOpen: boolean;
	handleCloseQuickOpen: () => void;
	quickOpenRecentFiles: string[];
	quickOpenSeed: string;
	/** 快速打开文件搜索（主进程评分 top-K） */
	quickOpenSearchFiles?: QuickOpenSearchFn;
	/** 主进程侧透传的 git 变更相对路径（提权用） */
	quickOpenGitChangedPaths?: string[];
	onExplorerOpenFile: (rel: string, a?: number, b?: number) => void | Promise<void>;
	handleOpenSettingsGeneral: () => void;
	/** 打开归档会话检索 */
	onOpenArchiveSearch?: () => void;
	focusSearchSidebarFromQuickOpen: (q: string) => void;
	goToLineInEditor: (line: number) => void;
	/** 设置全屏 */
	settingsPageOpen: boolean;
	settingsOpenPending: boolean;
	closeSettingsPage: () => void | Promise<void>;
	settingsPageProps: SettingsPageProps;
	/** 当前需要由插件自身接管的设置引导步骤。 */
	onboardingActiveStep: DshSettingsOnboardingStep | null;
	onboardingExplicit: boolean;
	onboardingComplete: () => void;
	onboardingOpenSection: (id: string) => void;
	/** 布局切换遮罩 */
	layoutSwitchPending: boolean;
	layoutSwitchTarget: ShellLayoutMode | null;
	/** Composer 相关浮层 */
	plusMenuOpen: boolean;
	handleClosePlusMenu: () => void;
	plusMenuAnchorRefForDropdown: RefObject<HTMLElement | null>;
	composerMode: ComposerMode;
	setComposerModePersist: (mode: ComposerMode) => void;
	onComposerPickImages: () => Promise<void> | void;
	composerPlusSkills: ComposerPlusSkillItem[];
	onComposerInsertSkill: (slug: string, name: string) => Promise<void> | void;
	handleOpenSettingsRules: () => void;
	composerPlusMcpServers: ComposerPlusMcpItem[];
	onComposerToggleMcpServer: (id: string, nextEnabled: boolean) => Promise<void> | void;
	// info 重试单个错误 MCP server 连接（侧栏错误项可点重试，复用宿主 /mcp/retry 端点）
	onComposerRetryMcpServer?: (id: string) => Promise<void> | void;
	handleOpenSettingsTools: () => void;
	/** Composer 知识库多选：可选列表 / 已选 id / 切换回调 */
	composerKnowledgeBases: ComposerPlusKnowledgeBaseItem[];
	selectedKnowledgeBaseIds: number[];
	onToggleKnowledgeBase: (id: number) => void;
	/** 本轮联网搜索开关（+ 菜单切换；开启时随发送透传 webSearch=true） */
	webSearchEnabled: boolean;
	onToggleWebSearch: (next: boolean) => void;
	/** 编码 CLI ACP 选择器（T20 入口接线：undefined 时隐藏入口；父层按 hasConversation 控制传入） */
	codeCliItems?: CodeCliMenuItem[];
	onSelectCodeCli?: (cliId: string) => void;
	onOpenCodeCliSettings?: () => void;
	/** 当前线程 ACP 绑定的 CLI id（非空 = 智能体+ 行承载选中态） */
	acpActiveCliId?: string | null;
	/** 当前生效人设名称（+ 菜单悬浮展示） */
	activePersonaName?: string;
	/** 打开人设设置页 */
	onOpenPersonaSettings?: () => void;
	composerGitBranchAnchorRef: RefObject<HTMLElement | null>;
	showTransientToast: (ok: boolean, text: string, durationMs?: number) => void;
	modelPickerOpen: boolean;
	handleCloseModelPicker: () => void;
	modelPickerAnchorRefForDropdown: RefObject<HTMLElement | null>;
	modelPickerItems: ModelPickerItem[];
	defaultModel: string;
	onPickDefaultModel: (id: string) => void;
	handleOpenSettingsModels: () => void;
	thinkingByModelId: Record<string, ThinkingLevel>;
	setThinkingByModelId: Dispatch<SetStateAction<Record<string, ThinkingLevel>>>;
	/** per-model 速度档（模型选择器写入；发送时拼接到条目 id 尾部） */
	speedByModelId: Record<string, ModelSpeedId>;
	setSpeedByModelId: Dispatch<SetStateAction<Record<string, ModelSpeedId>>>;
	/** 按模型条目 id 读取可用速度（缺省=全允许） */
	supportedSpeedsByModelId: Record<string, readonly ModelSpeedId[] | undefined>;
	maxContextByModelId: Record<string, boolean>;
	setMaxContextByModelId: Dispatch<SetStateAction<Record<string, boolean>>>;
	multimodalByModelId: Record<string, boolean>;
	setMultimodalByModelId: Dispatch<SetStateAction<Record<string, boolean>>>;
	atMenuOpen: boolean;
	atMenuItems: AtMenuItem[];
	atMenuFileSearchLoading?: boolean;
	/** 知识库子视图面包屑（null 表示主视图） */
	atMenuBreadcrumb?: string | null;
	/** 知识库行尾箭头点击 → 展开文档列表 */
	onAtSubmenu?: (item: AtMenuItem) => void;
	atMenuHighlight: number;
	atCaretRect: CaretRectSnapshot | null;
	setAtMenuHighlight: (i: number) => void;
	applyAtSelection: (item: AtMenuItem) => void;
	closeAtMenu: () => void;
	/** internal-URL 补全菜单状态 */
	urlMenuOpen: boolean;
	urlMenuItems: UrlCompletionItem[];
	urlMenuHighlight: number;
	urlCaretRect: CaretRectSnapshot | null;
	setUrlMenuHighlight: (i: number) => void;
	applyUrlSelection: (item: UrlCompletionItem) => void;
	closeUrlMenu: () => void;
	slashMenuOpen: boolean;
	slashQuery: string;
	slashMenuRows: ComponentProps<typeof ComposerSlashMenu>['rows'];
	slashMenuHighlight: number;
	slashCaretRect: CaretRectSnapshot | null;
	setSlashMenuHighlight: (i: number) => void;
	applySlashSelection: ComponentProps<typeof ComposerSlashMenu>['onSelect'];
	closeSlashMenu: () => void;
	/** 打开技能管理设置页（合并菜单底部「管理技能」入口） */
	onOpenManageSkills: () => void;
	/** 斜杠命令帮助弹层（由 slash 菜单「查看全部」入口触发） */
	slashHelpOpen: boolean;
	slashHelpAnchorRect: DOMRect | null;
	slashHelpRows: SlashCommandListRow[];
	onOpenSlashHelp: (anchorRect: DOMRect) => void;
	onCloseSlashHelp: () => void;
	/** Toast */
	saveToastVisible: boolean;
	saveToastKey: number;
	subAgentBgToast: StreamingToast;
	composerAttachErr: string | null;
	onSubAgentToastClick?: (threadId: string, agentId: string) => void;
	/** 仅凭 threadId 跳转（后台任务/async job toast 无 agentId 时的点击出口；缺失则退化为纯提示） */
	onThreadToastClick?: (threadId: string, jobId?: string) => void;
};

/**
 * 模态、抽屉、Composer 浮层与轻提示；memo 后与主工作区解耦，
 * 流式输出仅改聊天区时若各 overlay 的 props 引用稳定可跳过本 subtree。
 */
export const AppShellOverlays = memo(function AppShellOverlays({
	t,
	shell,
	workspace,
	homePath,
	workspaceFileList,
	referenceNames,
	homeRecents,
	filePath,
	searchWorkspaceSymbolsFn,
	applyWorkspacePath,
	openWorkspaceByPath,
	onBeforeOpenWorkspace,
	workspaceMenuRef,
	activeWorkspaceMenuItem,
	workspaceMenuPosition,
	closeWorkspaceMenu,
	revealWorkspaceInOs,
	beginWorkspaceAliasEdit,
	removeWorkspaceFromSidebar,
	onBindReferenceFromMenu,
	asyncJobsDrawerOpen,
	asyncJobsThreadId,
	asyncJobsFocusJobId,
	handleCloseAsyncJobsDrawer,
	workspacePickerOpen,
	handleCloseWorkspacePicker,
	setWorkspacePickerOpen,
	quickOpenOpen,
	handleCloseQuickOpen,
	quickOpenRecentFiles,
	quickOpenSeed,
	quickOpenSearchFiles,
	quickOpenGitChangedPaths,
	onExplorerOpenFile,
	handleOpenSettingsGeneral,
	onOpenArchiveSearch,
	focusSearchSidebarFromQuickOpen,
	goToLineInEditor,
	settingsPageOpen,
	settingsOpenPending,
	closeSettingsPage,
	settingsPageProps,
	onboardingActiveStep,
	onboardingExplicit,
	onboardingComplete,
	onboardingOpenSection,
	layoutSwitchPending,
	layoutSwitchTarget,
	plusMenuOpen,
	handleClosePlusMenu,
	plusMenuAnchorRefForDropdown,
	composerMode,
	setComposerModePersist,
	onComposerPickImages,
	composerPlusSkills,
	onComposerInsertSkill,
	handleOpenSettingsRules,
	composerPlusMcpServers,
	onComposerToggleMcpServer,
	onComposerRetryMcpServer,
	handleOpenSettingsTools,
	composerKnowledgeBases,
	selectedKnowledgeBaseIds,
	onToggleKnowledgeBase,
	webSearchEnabled,
	onToggleWebSearch,
	codeCliItems,
	onSelectCodeCli,
	onOpenCodeCliSettings,
	acpActiveCliId,
	activePersonaName,
	onOpenPersonaSettings,
	composerGitBranchAnchorRef,
	showTransientToast,
	modelPickerOpen,
	handleCloseModelPicker,
	modelPickerAnchorRefForDropdown,
	modelPickerItems,
	defaultModel,
	onPickDefaultModel,
	handleOpenSettingsModels,
	thinkingByModelId,
	setThinkingByModelId,
	speedByModelId,
	setSpeedByModelId,
	supportedSpeedsByModelId,
	maxContextByModelId,
	setMaxContextByModelId,
	multimodalByModelId,
	setMultimodalByModelId,
	atMenuOpen,
	atMenuItems,
	atMenuFileSearchLoading = false,
	atMenuBreadcrumb = null,
	onAtSubmenu,
	atMenuHighlight,
	atCaretRect,
	setAtMenuHighlight,
	applyAtSelection,
	closeAtMenu,
	urlMenuOpen,
	urlMenuItems,
	urlMenuHighlight,
	urlCaretRect,
	setUrlMenuHighlight,
	applyUrlSelection,
	closeUrlMenu,
	slashMenuOpen,
	slashQuery,
	slashMenuRows,
	slashMenuHighlight,
	slashCaretRect,
	setSlashMenuHighlight,
	applySlashSelection,
	closeSlashMenu,
	onOpenManageSkills,
	slashHelpOpen,
	slashHelpAnchorRect,
	slashHelpRows,
	onOpenSlashHelp,
	onCloseSlashHelp,
	saveToastVisible,
	saveToastKey,
	subAgentBgToast,
	composerAttachErr,
	onSubAgentToastClick,
	onThreadToastClick,
}: AppShellOverlaysProps) {
	/** 思考档位最新全表 ref（写入整表落盘用；invoke 须在 setState updater 外执行） */
	const thinkingByModelIdRef = useRef(thinkingByModelId);
	thinkingByModelIdRef.current = thinkingByModelId;
	// info per-model 速度档 ref：回调内读最新整表（与思考档位同模式）
	const speedByModelIdRef = useRef(speedByModelId);
	speedByModelIdRef.current = speedByModelId;
	/** 更大上下文开关最新全表 ref（语义同上） */
	const maxContextByModelIdRef = useRef(maxContextByModelId);
	maxContextByModelIdRef.current = maxContextByModelId;
	/** 多模态开关最新全表 ref（语义同上） */
	const multimodalByModelIdRef = useRef(multimodalByModelId);
	multimodalByModelIdRef.current = multimodalByModelId;
	/** 联网搜索入口可用性（已开启且存在已填 Key 的搜索源；不可用时不展示入口） */
	const { available: webSearchAvailable } = useWebSearchAvailability();
	/** 当前工作区的归档动作与归档状态。 */
	const archiveUi = useSessionArchiveUi();
	/** 执行扩展命令：命令未注册或处理器抛错时如实提示（不静默吞掉） */
	const handleRunExtensionCommand = useCallback(
		(id: string) => {
			void executeExtensionCommand(id).catch((error: unknown) => {
				const message = error instanceof Error && error.message ? error.message : String(error);
				showTransientToast(false, t('extensions.commandRunFailed', { error: message }));
			});
		},
		[showTransientToast, t]
	);
	return (
		<>
			<DshContextMenuOverlay />
			{activeWorkspaceMenuItem && workspaceMenuPosition ? (
				<div
					ref={workspaceMenuRef}
					className="ref-agent-workspace-menu ref-agent-workspace-menu--floating"
					role="menu"
					style={{
						top: workspaceMenuPosition.top,
						left: workspaceMenuPosition.left,
						transform: 'translateX(-100%)',
					}}
				>
					<button
						type="button"
						className="ref-agent-workspace-menu-item"
						role="menuitem"
						onClick={() => void revealWorkspaceInOs(activeWorkspaceMenuItem.path)}
					>
						<span className="ref-agent-workspace-menu-item-icon" aria-hidden>
							<IconArrowUpRight />
						</span>
						<span className="ref-agent-workspace-menu-item-copy">
							<span className="ref-agent-workspace-menu-item-label">{t('app.workspaceMenuOpenInExplorer')}</span>
						</span>
					</button>
					{archiveUi ? (
						<button
							type="button"
							className="ref-agent-workspace-menu-item"
							role="menuitem"
							disabled={
								archiveUi.archiveAllBusy
								|| !archiveUi.hasArchivableSessions(activeWorkspaceMenuItem.path)
							}
							onClick={() => {
								closeWorkspaceMenu();
								void archiveUi.archiveAll(activeWorkspaceMenuItem.path);
							}}
						>
							<span className="ref-agent-workspace-menu-item-icon" aria-hidden>
								<IconArchive />
							</span>
							<span className="ref-agent-workspace-menu-item-copy">
								<span className="ref-agent-workspace-menu-item-label">
									{t('sessionArchive.actions.archiveAll')}
								</span>
							</span>
						</button>
					) : null}
					<button
						type="button"
						className="ref-agent-workspace-menu-item"
						role="menuitem"
						onClick={() => beginWorkspaceAliasEdit(activeWorkspaceMenuItem.path)}
					>
						<span className="ref-agent-workspace-menu-item-icon" aria-hidden>
							<IconPencil />
						</span>
						<span className="ref-agent-workspace-menu-item-copy">
							<span className="ref-agent-workspace-menu-item-label">{t('app.workspaceMenuEditName')}</span>
						</span>
					</button>
					<button
						type="button"
						className="ref-agent-workspace-menu-item"
						role="menuitem"
						onClick={() => onBindReferenceFromMenu(activeWorkspaceMenuItem.path)}
					>
						<span className="ref-agent-workspace-menu-item-icon" aria-hidden>
							<IconFolderPlus />
						</span>
						<span className="ref-agent-workspace-menu-item-copy">
							<span className="ref-agent-workspace-menu-item-label">{t('app.bindReferenceTitle')}</span>
						</span>
					</button>
					<button
						type="button"
						className="ref-agent-workspace-menu-item is-destructive"
						role="menuitem"
						onClick={() => removeWorkspaceFromSidebar(activeWorkspaceMenuItem.path)}
					>
						<span className="ref-agent-workspace-menu-item-icon" aria-hidden>
							<IconTrash />
						</span>
						<span className="ref-agent-workspace-menu-item-copy">
							<span className="ref-agent-workspace-menu-item-label">{t('app.workspaceMenuRemove')}</span>
						</span>
					</button>
				</div>
			) : null}

			{asyncJobsDrawerOpen ? (
				<section className="ref-drawer ref-drawer--async-jobs">
					<div className="ref-drawer-async-jobs-body">
						<AsyncJobsPanel
							onClose={handleCloseAsyncJobsDrawer}
							threadId={asyncJobsThreadId ?? undefined}
							focusJobId={asyncJobsFocusJobId}
						/>
					</div>
				</section>
			) : null}

			<OpenWorkspaceModal
				open={workspacePickerOpen}
				onClose={handleCloseWorkspacePicker}
				shell={shell}
				homePath={homePath}
				onWorkspaceOpened={(p) => void applyWorkspacePath(p)}
				onBeforeOpen={onBeforeOpenWorkspace}
			/>

			<QuickOpenPalette
				open={quickOpenOpen}
				onClose={handleCloseQuickOpen}
				listExtensionCommands={listExtensionCommands}
				onRunExtensionCommand={handleRunExtensionCommand}
				workspaceOpen={!!workspace}
				workspaceFiles={workspaceFileList}
				recentFilePaths={quickOpenRecentFiles}
				homeRecentFolders={homeRecents}
				activeFilePath={filePath.trim()}
				onOpenFile={(rel, a, b) => void onExplorerOpenFile(rel, a, b)}
				onOpenWorkspaceFolder={(p) => void openWorkspaceByPath(p)}
				onOpenWorkspacePicker={() => setWorkspacePickerOpen(true)}
				onOpenSettings={handleOpenSettingsGeneral}
				onOpenArchiveSearch={onOpenArchiveSearch}
				onFocusSearchSidebar={(q) => focusSearchSidebarFromQuickOpen(q)}
				onGoToLine={goToLineInEditor}
				initialQuery={quickOpenSeed}
				searchWorkspaceSymbols={shell ? searchWorkspaceSymbolsFn : undefined}
				searchFiles={shell ? quickOpenSearchFiles : undefined}
				gitChangedPaths={quickOpenGitChangedPaths ?? []}
				referenceNames={referenceNames}
				t={t}
			/>

			{onboardingActiveStep ? (
				<PluginSlotOutlet
					slotId="settings.onboarding"
					context={{
						threadId: null,
						workspaceRoot: workspace,
						activeWorkflowId: null,
						t,
					}}
					ownerProps={{
						stepId: onboardingActiveStep.id,
						explicit: onboardingExplicit,
						complete: onboardingComplete,
						openSection: onboardingOpenSection,
					}}
					only={onboardingActiveStep.id}
				/>
			) : null}

			<Activity mode={settingsPageOpen || settingsOpenPending ? 'visible' : 'hidden'}>
				<div className="ref-settings-backdrop" role="presentation" onClick={() => void closeSettingsPage()}>
					<div className="ref-settings-mount" onClick={(e) => e.stopPropagation()}>
						<SettingsErrorBoundary
							message={t('common.settingsCrashText')}
							retryLabel={t('common.settingsCrashRetry')}
						>
							<Suspense
								fallback={
									<div className="ref-settings-open-loading" role="status" aria-live="polite">
										<span className="ref-settings-open-loading-spinner" aria-hidden />
										<span>{t('common.loading')}</span>
									</div>
								}
							>
								<SettingsOverlayStackProvider>
									<SettingsPage {...settingsPageProps} />
								</SettingsOverlayStackProvider>
							</Suspense>
						</SettingsErrorBoundary>
					</div>
				</div>
			</Activity>

			{layoutSwitchPending && layoutSwitchTarget === 'editor' ? (
				<div className="ref-layout-switch-loading" role="status" aria-live="polite">
					<div className="ref-layout-switch-loading-card">
						<BrandLogo className="ref-layout-switch-loading-logo" size={34} />
						<div className="ref-layout-switch-loading-copy">
							<strong>{t('app.switchingToEditor')}</strong>
							<span>{t('app.switchingToEditorHint')}</span>
						</div>
						<span className="ref-layout-switch-loading-spinner" aria-hidden />
					</div>
				</div>
			) : null}

			<ComposerPlusMenu
				open={plusMenuOpen}
				onClose={handleClosePlusMenu}
				anchorRef={plusMenuAnchorRefForDropdown}
				mode={composerMode}
				onSelectMode={setComposerModePersist}
				onPickImages={onComposerPickImages}
				skills={composerPlusSkills}
				onInsertSkill={onComposerInsertSkill}
				onOpenSkillSettings={handleOpenSettingsRules}
				mcpServers={composerPlusMcpServers}
				onToggleMcpServer={onComposerToggleMcpServer}
				onRetryMcpServer={onComposerRetryMcpServer}
				onOpenMcpSettings={handleOpenSettingsTools}
				knowledgeBases={composerKnowledgeBases}
				selectedKnowledgeBaseIds={selectedKnowledgeBaseIds}
				onToggleKnowledgeBase={onToggleKnowledgeBase}
				webSearch={webSearchEnabled}
				onToggleWebSearch={webSearchAvailable ? onToggleWebSearch : undefined}
				// info 编码 CLI ACP 选择器（T20：undefined 隐藏入口，父层按 hasConversation 控制）
				codeCliItems={codeCliItems}
				onSelectCodeCli={onSelectCodeCli}
				onOpenCodeCliSettings={onOpenCodeCliSettings}
				acpActiveCliId={acpActiveCliId}
				activePersonaName={activePersonaName}
				onOpenPersonaSettings={onOpenPersonaSettings}
			/>

			<GitBranchPickerOverlaySection
				shell={shell}
				composerGitBranchAnchorRef={composerGitBranchAnchorRef}
				showTransientToast={showTransientToast}
			/>

			<ModelPickerDropdown
				open={modelPickerOpen}
				onClose={handleCloseModelPicker}
				anchorRef={modelPickerAnchorRefForDropdown}
				items={modelPickerItems}
				selectedId={defaultModel}
				onSelectModel={(id) => void onPickDefaultModel(id)}
				onNavigateToSettings={handleOpenSettingsModels}
				onAddModels={handleOpenSettingsModels}
				// info 缺省 high：未配置的模型默认开启思考且强度为高，与主进程 IDE_THINKING_DEFAULT_LEVEL 一致
				getThinkingLevel={(id) => thinkingByModelId[id] ?? 'high'}
				onThinkingLevelChange={(modelId, v) => {
					// info 整表写入（settingsRpc merge 为一级合并，增量单条会覆盖其余模型档位）；
					// info invoke 放在 updater 外：updater 须为纯函数（StrictMode 双调用会重复触发写入）
					const next = { ...thinkingByModelIdRef.current, [modelId]: v };
					thinkingByModelIdRef.current = next;
					setThinkingByModelId(next);
					if (shell) {
						void shell.invoke('settings:set', { models: { thinkingByModelId: next } });
					}
				}}
				// info per-model 速度档：undefined=跟随全局服务等级设置；整表写入语义同思考档位
				getSpeed={(id) => speedByModelId[id]}
				onSpeedChange={(modelId, speed) => {
					const next = { ...speedByModelIdRef.current };
					if (speed) {
						next[modelId] = speed;
					} else {
						// info 回退「默认」时移除字段，防止合并逻辑陈旧残留
						delete next[modelId];
					}
					speedByModelIdRef.current = next;
					setSpeedByModelId(next);
					if (shell) {
						void shell.invoke('settings:set', { models: { speedByModelId: next } });
					}
				}}
				supportedSpeedsByModelId={supportedSpeedsByModelId}
				// info 更大上下文开关缺省关闭；整表写入语义同思考档位
				getMaxContext={(id) => maxContextByModelId[id] === true}
				onMaxContextChange={(modelId, on) => {
					const next = { ...maxContextByModelIdRef.current, [modelId]: on };
					maxContextByModelIdRef.current = next;
					setMaxContextByModelId(next);
					if (shell) {
						void shell.invoke('settings:set', { models: { maxContextByModelId: next } });
					}
				}}
				// info 多模态开关缺省关闭；整表写入语义同思考档位与更大上下文
				getMultimodal={(id) => multimodalByModelId[id] === true}
				onMultimodalChange={(modelId, on) => {
					const next = { ...multimodalByModelIdRef.current, [modelId]: on };
					multimodalByModelIdRef.current = next;
					setMultimodalByModelId(next);
					if (shell) {
						void shell.invoke('settings:set', { models: { multimodalByModelId: next } });
					}
				}}
			/>

			<ComposerAtMenu
				open={atMenuOpen}
				items={atMenuItems}
				fileSearchLoading={atMenuFileSearchLoading}
				highlightIndex={atMenuHighlight}
				caretRect={atCaretRect}
				onHighlight={setAtMenuHighlight}
				onSelect={applyAtSelection}
				onClose={closeAtMenu}
				breadcrumb={atMenuBreadcrumb}
				onSubmenu={onAtSubmenu}
			/>

			<ComposerUrlCompletionMenu
				open={urlMenuOpen}
				items={urlMenuItems}
				highlightIndex={urlMenuHighlight}
				caretRect={urlCaretRect}
				onHighlight={setUrlMenuHighlight}
				onSelect={applyUrlSelection}
				onClose={closeUrlMenu}
			/>

			<ComposerSlashMenu
				open={slashMenuOpen}
				query={slashQuery}
				rows={slashMenuRows}
				highlightIndex={slashMenuHighlight}
				caretRect={slashCaretRect}
				onHighlight={setSlashMenuHighlight}
				onSelect={applySlashSelection}
				onClose={closeSlashMenu}
				onOpenHelp={onOpenSlashHelp}
				onOpenManageSkills={onOpenManageSkills}
			/>

			<SlashCommandsHelpPop
				open={slashHelpOpen}
				anchorRect={slashHelpAnchorRect}
				rows={slashHelpRows}
				onClose={onCloseSlashHelp}
			/>

			{saveToastVisible ? <div key={saveToastKey} className="ref-save-toast">{t('editor.saveToast')}</div> : null}
			{subAgentBgToast ? (
			subAgentBgToast.threadId && subAgentBgToast.agentId && onSubAgentToastClick ? (
				<button
					key={subAgentBgToast.key}
					type="button"
					className={`ref-sub-agent-bg-toast ${subAgentBgToast.ok ? 'is-ok' : 'is-err'}`}
					role="status"
					onClick={() => onSubAgentToastClick(subAgentBgToast.threadId!, subAgentBgToast.agentId!)}
				>
					{subAgentBgToast.text}
				</button>
			) : subAgentBgToast.threadId && onThreadToastClick ? (
				// info 后台任务/async job toast：仅带 threadId，点击跳转对应线程（结果投递卡在该线程消息流内）
				<button
					key={subAgentBgToast.key}
					type="button"
					className={`ref-sub-agent-bg-toast ${subAgentBgToast.ok ? 'is-ok' : 'is-err'}`}
					role="status"
					onClick={() => onThreadToastClick(subAgentBgToast.threadId!, subAgentBgToast.jobId)}
				>
					{subAgentBgToast.text}
				</button>
			) : (
				<div
					key={subAgentBgToast.key}
					className={`ref-sub-agent-bg-toast ${subAgentBgToast.ok ? 'is-ok' : 'is-err'}`}
					role="status"
				>
					{subAgentBgToast.text}
				</div>
			)
		) : null}
			{composerAttachErr ? (
				<div className="ref-sub-agent-bg-toast is-err" role="alert">
					{composerAttachErr}
				</div>
			) : null}
		</>
	);
});
