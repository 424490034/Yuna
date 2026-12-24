import { memo, useCallback, useMemo, useState, type ReactNode, type RefObject } from 'react';
import type { TFunction } from '../../i18n';
import type { ThreadInfo } from '../../types/threadTypes';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { usePluginSlotRegistrations } from '../../extensions/usePluginSlotRegistrations';
import {
	isRenderablePluginSlotRegistration,
	pluginSlotRegistry,
	resolvePluginSlotTitle,
	type PluginSlotContext,
	type PluginSlotRegistration,
} from '../../extensions/pluginSlotsCore';
import { getDshSidebarRightService } from '../../extensions/dshRuntime/dshSidebarRightService';
import { useSessionArchiveUi } from '../../../../ide/src/features/yuna/contexts/SessionArchiveUiContext';
import { useSessionListWatermarks } from '../../../../ide/src/features/yuna/hooks/useSessionListWatermarks';
import { SessionOverflowButton } from '../../../../ide/src/features/yuna/components/sessionArchive/SessionOverflowButton';
import { SessionArchiveFilterMenu } from '../../../../ide/src/features/yuna/components/sessionArchive/SessionArchiveFilterMenu';
import {
	IconArchive,
	IconChevron,
	IconDotsHorizontal,
	IconExplorer,
	IconFolderPlus,
	IconPlus,
	IconPlugin,
	IconRefresh,
	IconSearch,
	IconSettings,
	IconSparkles,
	IconTerminal,
	IconNewItem,
} from '../common/icons';

/** 无关注状态时用的空集合，避免每次渲染新建引用。 */
const EMPTY_ATTENTION_IDS: ReadonlySet<string> = new Set();

/**
 * 读取 panellist 条目对应的 main 面板 key
 *
 * 官方语义：panellist 条目的 id 与 main 面板的 key 对应；缺失时回落注册键。
 *
 * @param registration panellist 槽位注册项
 * @returns 面板 key；缺失为空串
 */
function panellistPanelIdOf(registration: PluginSlotRegistration): string {
	return registration.entryId ?? registration.cellKey ?? registration.options?.id ?? registration.options?.key ?? '';
}

/**
 * 读取动态插件图标提示文案
 *
 * 依次取注册 meta.title 与官方 list 条目的 options.label；均缺失时回落宿主文案。
 *
 * @param registration panellist 槽位注册项
 * @param fallback 兜底文案
 * @returns 提示文案
 */
function panellistTitleOf(registration: PluginSlotRegistration, fallback: string): string {
	const metaTitle = resolvePluginSlotTitle(registration.meta);
	if (metaTitle) {
		return metaTitle;
	}
	const label = registration.options?.label;
	try {
		const value = typeof label === 'function' ? label() : label;
		if (typeof value === 'string' && value.trim()) {
			return value.trim();
		}
	} catch {
		// info 标签读取失败回落宿主文案
	}
	return fallback;
}

/** agent 侧栏参考项目行（树级子节点） */
export type AgentSidebarRefRow = {
	/** 参考项目绝对路径（rootKey） */
	rootKey: string;
	/** 展示名（basename） */
	name: string;
};

export type AgentSidebarWorkspace = {
	path: string;
	name: string;
	parent: string;
	isCurrent: boolean;
	isCollapsed: boolean;
	/** 该分组是否为 .yuna-workspace 文件身份（组合工作区） */
	isWorkspaceFile: boolean;
	/** 参考项目列表（树级子节点；仅主项目目录身份时有效） */
	refs: AgentSidebarRefRow[];
	threadCount: number;
	todayThreads: ThreadInfo[];
	earlierThreads: ThreadInfo[];
};

export type AgentLeftSidebarProps = {
	t: TFunction;
	agentSidebarWorkspaces: AgentSidebarWorkspace[];
	renderThreadItem: (thread: ThreadInfo, threadListWorkspace: string) => ReactNode;
	editingWorkspacePath: string | null;
	editingWorkspaceNameDraft: string;
	workspaceNameInputRef: RefObject<HTMLInputElement | null>;
	onWorkspaceNameDraftChange: (value: string) => void;
	commitWorkspaceAliasEdit: () => void;
	cancelWorkspaceAliasEdit: () => void;
	handleWorkspacePrimaryAction: (path: string) => void;
	/** 项目分组展开/收起：仅切换展开态，不切换工作区 */
	onWorkspaceDisclosureToggle: (path: string) => void;
	workspaceMenuPath: string | null;
	closeWorkspaceMenu: () => void;
	openWorkspaceMenu: (path: string, anchor: HTMLButtonElement) => void;
	onNewThread: () => void;
	onNewThreadForWorkspace: (path: string) => void;
	/** 为指定工作区（主项目）绑定参考项目：弹目录选择框 → addReference(mainPath) */
	onBindReferenceForWorkspace: (mainPath: string) => void;
	/** 移除当前工作区的参考项目（仅当前分组渲染入口） */
	onRemoveReferenceForWorkspace: (rootKey: string) => void;
	/** 绑定请求进行中（按钮禁用防重复） */
	referenceActionBusy: boolean;
	/** 刷新项目数据（folder 列表 + 最近列表 + refs 记忆） */
	onRefreshWorkspaces: () => void | Promise<void>;
	openWorkspacePicker: () => void;
	openQuickOpen: () => void;
	openPluginSettings: () => void;
	openGeneralSettings: (sectionId?: string) => void;
	/** 打开官方引导步骤；由宿主设置壳的内部控制器提供 */
	openDshOnboarding: (id: string) => void;
	/** 设置对话框当前是否打开，传给官方 settings.launcher owner props */
	settingsPageOpen?: boolean;
	openSkillsSettings?: () => void;
	openUniversalTerminal?: () => void;
};

export const AgentLeftSidebar = memo(function AgentLeftSidebar({
	t,
	agentSidebarWorkspaces,
	renderThreadItem,
	editingWorkspacePath,
	editingWorkspaceNameDraft,
	workspaceNameInputRef,
	onWorkspaceNameDraftChange,
	commitWorkspaceAliasEdit,
	cancelWorkspaceAliasEdit,
	handleWorkspacePrimaryAction,
	onWorkspaceDisclosureToggle,
	workspaceMenuPath,
	closeWorkspaceMenu,
	openWorkspaceMenu,
	onNewThread,
	onNewThreadForWorkspace,
	onBindReferenceForWorkspace,
	onRemoveReferenceForWorkspace,
	referenceActionBusy,
	onRefreshWorkspaces,
	openWorkspacePicker,
	openQuickOpen,
	openPluginSettings,
	openGeneralSettings,
	openDshOnboarding,
	settingsPageOpen,
	openSkillsSettings,
	openUniversalTerminal,
}: AgentLeftSidebarProps) {
	/** 归档与关注状态上下文；独立呈现时使用空上下文降级。 */
	const archiveUi = useSessionArchiveUi();
	/** 每个项目的完整会话序列，用于水位线计数。 */
	const watermarkGroups = useMemo(
		() => agentSidebarWorkspaces.map((ws) => ({
			key: ws.path,
			sessions: [...ws.todayThreads, ...ws.earlierThreads],
			collapsed: ws.isCollapsed,
		})),
		[agentSidebarWorkspaces],
	);
	/** 当前侧栏的水位线状态。 */
	const watermarks = useSessionListWatermarks({
		groups: watermarkGroups,
		currentId: archiveUi?.currentId ?? null,
		attentionIds: archiveUi?.attentionIds ?? EMPTY_ATTENTION_IDS,
		disabled: archiveUi?.searchActive === true,
	});
	/** 刷新请求进行中（按钮禁用 + 图标旋转） */
	const [refreshBusy, setRefreshBusy] = useState(false);
	/** 刷新项目数据：请求期间锁定按钮，完成后复位 */
	const handleRefreshWorkspaces = useCallback(async () => {
		if (refreshBusy) return;
		setRefreshBusy(true);
		try {
			await onRefreshWorkspaces();
		} finally {
			setRefreshBusy(false);
		}
	}, [refreshBusy, onRefreshWorkspaces]);
	/** 分组展示名：workspace 文件身份去 .yuna-workspace 后缀 */
	const groupDisplayName = (ws: AgentSidebarWorkspace): string =>
		ws.isWorkspaceFile ? ws.name.replace(/\.yuna-workspace$/i, '') : ws.name;
	/** 设置入口与工作区槽共用当前项目的根路径上下文 */
	const activeWorkspaceRoot = agentSidebarWorkspaces.find((ws) => ws.isCurrent)?.path ?? null;
	/** 动态插件槽上下文（根级：无会话；项目根取当前工作区） */
	const pluginSlotContext = useMemo<PluginSlotContext>(
		() => ({
			threadId: null,
			workspaceRoot: activeWorkspaceRoot,
			activeWorkflowId: null,
			t,
		}),
		[activeWorkspaceRoot, t],
	);
	/** 动态插件面板图标注册项（官方 sidebar.panellist，按 priority/order 排序） */
	const panellistRegistrations = usePluginSlotRegistrations('sidebar.panellist');
	/** 仅保留可渲染的图标注册项 */
	const panellistEntries = useMemo(
		() => panellistRegistrations.filter((registration) =>
			isRenderablePluginSlotRegistration(registration) && panellistPanelIdOf(registration) !== '',
		),
		[panellistRegistrations],
	);
	/**
	 * 点击动态插件图标：打开其对应的 main 面板（宿主右侧栏插件 tab）
	 *
	 * @param registration panellist 槽位注册项
	 */
	const openPluginPanel = useCallback((registration: PluginSlotRegistration): void => {
		const panelId = panellistPanelIdOf(registration);
		if (!panelId) {
			return;
		}
		// info 仅存在匹配 main 面板时打开，避免宿主 openTab 找不到目标时回落到首个插件 tab
		const hasMatchingPanel = pluginSlotRegistry.list('sidebar.right.tab').some((panel) =>
			panel.entryId === panelId
			|| panel.cellKey === panelId
			|| panel.options?.id === panelId
			|| panel.options?.key === panelId
			|| panel.pluginId === panelId,
		);
		if (!hasMatchingPanel) {
			return;
		}
		getDshSidebarRightService().openMainPanel(panelId);
	}, []);
	return (
		<div className="ref-left-agent-nest">
			<div className="ref-left-scroll">
				<div className="ref-project-block ref-project-block--agent">
					<nav className="ref-agent-nav-list" aria-label={t('app.projectAndAgent')}>
						<PluginSlotOutlet
							slotId="sidebar.session.action"
							context={{
								threadId: null,
								workspaceRoot: activeWorkspaceRoot,
								activeWorkflowId: null,
								t,
								wide: true,
							}}
							ownerProps={{ wide: true }}
							fallback={(
								<button type="button" className="ref-agent-nav-item" onClick={onNewThread}>
									<IconPlus className="ref-agent-nav-item-icon" />
									<span>{t('app.newAgent')}</span>
								</button>
							)}
						/>
						<button type="button" className="ref-agent-nav-item" onClick={openQuickOpen}>
							<IconSearch className="ref-agent-nav-item-icon" />
							<span>{t('common.search')}</span>
						</button>
						{openSkillsSettings ? (
							<button type="button" className="ref-agent-nav-item" onClick={openSkillsSettings}>
								<IconSparkles className="ref-agent-nav-item-icon" />
								<span>{t('app.skills')}</span>
							</button>
						) : null}
						<button type="button" className="ref-agent-nav-item" onClick={openPluginSettings}>
							<IconPlugin className="ref-agent-nav-item-icon" />
							<span>{t('settings.nav.plugins')}</span>
						</button>
						{openUniversalTerminal ? (
							<button type="button" className="ref-agent-nav-item" onClick={openUniversalTerminal}>
								<IconTerminal className="ref-agent-nav-item-icon" />
								<span>{t('app.universalTerminal')}</span>
							</button>
						) : null}
					</nav>
					{/* 动态插件：官方 sidebar.panellist 全局面板图标横向成排，避免在纵向侧栏里逐行堆叠 */}
					{panellistEntries.length > 0 ? (
						<div className="ref-agent-plugin-row" role="group" aria-label={t('settings.nav.plugins')}>
							{panellistEntries.map((registration, index) => {
								/** 图标对应的 main 面板 key */
								const panelId = panellistPanelIdOf(registration);
								/** 图标提示文案（读取期解析；缺省回落宿主插件文案） */
								const title = panellistTitleOf(registration, t('settings.nav.plugins'));
								return (
									<button
										key={`${registration.pluginId}#${panelId}#${index}`}
										type="button"
										className="ref-agent-plugin-row-item"
										title={title}
										aria-label={title}
										onClick={() => {
											openPluginPanel(registration);
										}}
									>
										<PluginSlotOutlet
											slotId="sidebar.panellist"
											pluginId={registration.pluginId}
											only={panelId || undefined}
											context={pluginSlotContext}
										/>
									</button>
								);
							})}
						</div>
					) : null}
					<PluginSlotOutlet slotId="sidebar.chat.conversation" context={pluginSlotContext} />

					<div className="ref-agent-sidebar-section">
						<div className="ref-agent-sidebar-section-head">
							<span className="ref-agent-sidebar-section-title">{t('app.sidebarProjects')}</span>
							<div className="ref-agent-sidebar-section-actions">
								<SessionArchiveFilterMenu
									t={t}
									triggerClassName="ref-agent-sidebar-icon-btn"
									align="start"
								/>
								<button
									type="button"
									className="ref-agent-sidebar-icon-btn"
									title={t('app.openWorkspace')}
									aria-label={t('app.openWorkspace')}
									onClick={openWorkspacePicker}
								>
									<IconExplorer />
								</button>
								<button
									type="button"
									className="ref-agent-sidebar-icon-btn"
									title={t('common.refresh')}
									aria-label={t('common.refresh')}
									disabled={refreshBusy}
									onClick={() => {
										void handleRefreshWorkspaces();
									}}
								>
									<IconRefresh className={refreshBusy ? 'is-spinning' : ''} />
								</button>
								<button
									type="button"
									className="ref-agent-sidebar-icon-btn"
									title={t('common.search')}
									aria-label={t('common.search')}
									onClick={openQuickOpen}
								>
									<IconSearch />
								</button>
								<button
									type="button"
									className="ref-agent-sidebar-icon-btn"
									title={t('app.newAgent')}
									aria-label={t('app.newAgent')}
									onClick={onNewThread}
								>
									<IconNewItem />
								</button>
							</div>
						</div>

						<div className="ref-agent-workspace-stack">
							{agentSidebarWorkspaces.length === 0 ? (
								archiveUi?.archiveFilter === 'only' ? (
									<div className="ref-agent-empty-workspace" role="status">
										<span className="ref-agent-empty-workspace-icon" aria-hidden>
											<IconArchive />
										</span>
										<div className="ref-agent-empty-workspace-copy">
											<span className="ref-agent-empty-workspace-title">
												{t('sessionArchive.empty.noneArchived')}
											</span>
										</div>
										<button
											type="button"
											className="ref-agent-empty-workspace-btn"
											onClick={() => archiveUi.setArchiveFilter('default')}
										>
											<span>{t('sessionArchive.empty.viewOthers')}</span>
										</button>
									</div>
								) : (
									<div className="ref-agent-empty-workspace" role="status">
										<span className="ref-agent-empty-workspace-icon" aria-hidden>
											<IconExplorer />
										</span>
										<div className="ref-agent-empty-workspace-copy">
											<span className="ref-agent-empty-workspace-title">{t('app.openWorkspace')}</span>
											<p className="ref-agent-empty-workspace-body">{t('app.explorerPlaceholder')}</p>
										</div>
										<button
											type="button"
											className="ref-agent-empty-workspace-btn"
											onClick={openWorkspacePicker}
										>
											<IconExplorer />
											<span>{t('app.openWorkspace')}</span>
										</button>
									</div>
								)
							) : (
								agentSidebarWorkspaces.map((ws) => {
									const visibleThreads = watermarks.visibleFor(ws.path);
									const hiddenCount = watermarks.hiddenCountFor(ws.path);
									const hasThreads = visibleThreads.length > 0;
									const showThreads = !ws.isCollapsed;
									const isEditingWorkspace = editingWorkspacePath === ws.path;
									return (
										<div
											key={ws.path}
											className={`ref-agent-workspace-group ${ws.isCurrent ? 'is-active' : ''} ${
												ws.isCollapsed ? 'is-collapsed' : ''
											} ${workspaceMenuPath === ws.path ? 'is-menu-open' : ''}`}
										>
											<div className={`ref-agent-workspace-row-shell ${ws.isCurrent ? 'is-active' : ''}`}>
												{isEditingWorkspace ? (
													<div className={`ref-agent-workspace-row is-editing ${ws.isCurrent ? 'is-active' : ''}`}>
														<span
															className={`ref-agent-workspace-disclosure ${
																showThreads ? 'is-open' : ''
															} is-visible`}
															aria-hidden
														>
															<IconChevron className="ref-agent-workspace-disclosure-icon" />
														</span>
														<span className="ref-agent-workspace-row-icon" aria-hidden>
															<IconExplorer />
														</span>
														<span className="ref-agent-workspace-row-copy">
															<input
																ref={workspaceNameInputRef}
																type="text"
																className="ref-agent-workspace-title-input"
																value={editingWorkspaceNameDraft}
																aria-label={t('app.workspaceMenuEditNamePrompt')}
																onChange={(e) => onWorkspaceNameDraftChange(e.target.value)}
																onClick={(e) => e.stopPropagation()}
																onKeyDown={(e) => {
																	if (e.key === 'Enter') {
																		e.preventDefault();
																		commitWorkspaceAliasEdit();
																	} else if (e.key === 'Escape') {
																		e.preventDefault();
																		cancelWorkspaceAliasEdit();
																	}
																}}
																onBlur={commitWorkspaceAliasEdit}
															/>
														</span>
														{ws.threadCount > 0 ? (
															<span className="ref-agent-workspace-row-badge">{ws.threadCount}</span>
														) : null}
													</div>
												) : (
													<div
														className={`ref-agent-workspace-row ${ws.isCurrent ? 'is-active' : ''}`}
														role="button"
														tabIndex={0}
														onClick={() => handleWorkspacePrimaryAction(ws.path)}
														onKeyDown={(event) => {
															// 键盘事件可能从内部箭头按钮冒泡上来：仅处理行自身焦点
															if (event.target !== event.currentTarget) {
																return;
															}
															if (event.key === 'Enter' || event.key === ' ') {
																event.preventDefault();
																handleWorkspacePrimaryAction(ws.path);
															}
														}}
														aria-expanded={!ws.isCollapsed}
													>
														<button
															type="button"
															className={`ref-agent-workspace-disclosure ${
																showThreads ? 'is-open' : ''
															} is-visible`}
															aria-label={
																showThreads
																	? t('app.collapseProjectGroup')
																	: t('app.expandProjectGroup')
															}
															aria-expanded={showThreads}
															onClick={(event) => {
																event.stopPropagation();
																onWorkspaceDisclosureToggle(ws.path);
															}}
														>
															<IconChevron className="ref-agent-workspace-disclosure-icon" />
														</button>
														<span className="ref-agent-workspace-row-icon" aria-hidden>
															<IconExplorer />
														</span>
														<span className="ref-agent-workspace-row-copy">
														<span className="ref-agent-workspace-row-label" title={ws.path}>
															{groupDisplayName(ws)}
															{ws.isWorkspaceFile ? (
																<span className="ref-agent-workspace-file-badge">{t('app.workspaceBadge')}</span>
															) : null}
														</span>
													</span>
													{ws.threadCount > 0 ? (
															<span className="ref-agent-workspace-row-badge">{ws.threadCount}</span>
														) : null}
													</div>
												)}

												<div className="ref-agent-workspace-actions">
													<button
														type="button"
														className="ref-agent-workspace-action-btn"
														title={t('app.bindReferenceTitle')}
														aria-label={t('app.bindReferenceTitle')}
														disabled={referenceActionBusy}
														onClick={(e) => {
															e.stopPropagation();
															if (referenceActionBusy) return;
															onBindReferenceForWorkspace(ws.path);
														}}
													>
														<IconFolderPlus />
													</button>
													<button
														type="button"
														className="ref-agent-workspace-action-btn"
														title={t('app.newAgent')}
														aria-label={t('app.newAgent')}
														onClick={(e) => {
															e.stopPropagation();
															onNewThreadForWorkspace(ws.path);
														}}
													>
														<IconPlus />
													</button>
													<button
														type="button"
														className={`ref-agent-workspace-action-btn ${
															workspaceMenuPath === ws.path ? 'is-active' : ''
														}`}
														title={t('app.editorChatMoreAria')}
														aria-label={t('app.editorChatMoreAria')}
														aria-haspopup="menu"
														aria-expanded={workspaceMenuPath === ws.path}
														onClick={(e) => {
															e.stopPropagation();
															const anchor = e.currentTarget;
															if (workspaceMenuPath === ws.path) {
																closeWorkspaceMenu();
															} else {
																openWorkspaceMenu(ws.path, anchor);
															}
														}}
													>
														<IconDotsHorizontal />
													</button>
												</div>
											</div>

											{/* 项目树：仅子项目（主项目由分组行本身承载；树级连线；展开时可见） */}
											{!ws.isWorkspaceFile && ws.refs.length > 0 ? (
												<div className={`ref-agent-project-tree ${showThreads ? '' : 'is-hidden'}`} aria-hidden={!showThreads}>
													{ws.refs.map((ref, idx) => {
														const isLast = idx === ws.refs.length - 1;
														return (
															<div
																key={ref.rootKey}
																className={`ref-agent-project-tree-ref ${isLast ? 'is-last' : ''} ${
																	ws.isCurrent ? 'is-current-group' : ''
																}`}
															>
																<span className={`ref-agent-project-tree-line ${isLast ? 'is-last' : ''}`} aria-hidden />
																<IconExplorer className="ref-agent-project-tree-icon is-ref" />
																<span className="ref-agent-project-tree-name" title={ref.rootKey}>
																	{ref.name}
																</span>
																{ws.isCurrent ? (
																	<button
																		type="button"
																		className="ref-agent-project-tree-remove"
																		title={t('app.referenceRemoveTitle')}
																		aria-label={t('app.referenceRemoveTitle')}
																		disabled={referenceActionBusy}
																		onClick={(e) => {
																			e.stopPropagation();
																			if (referenceActionBusy) return;
																			onRemoveReferenceForWorkspace(ref.rootKey);
																		}}
																	>
																		×
																	</button>
																) : null}
															</div>
														);
													})}
												</div>
											) : null}

											<div className={`ref-collapse-grid ${showThreads ? 'is-open' : ''}`}>
												<div className="ref-collapse-inner">
													{hasThreads ? (
														<div className="ref-agent-thread-list" aria-hidden={!showThreads}>
															{visibleThreads.map((th) => renderThreadItem(th, ws.path))}
															{watermarks.canToggle(ws.path) ? (
																<SessionOverflowButton
																	t={t}
																	hiddenCount={hiddenCount}
																	expanded={watermarks.expandedFor(ws.path)}
																	onToggle={() => watermarks.toggle(ws.path)}
																/>
															) : null}
														</div>
													) : (
														<div className="ref-agent-workspace-empty" aria-hidden={!showThreads}>
															{t('app.noThreads')}
														</div>
													)}
												</div>
											</div>
										</div>
									);
								})
							)}
						</div>
						{/* info 官方 sidebar.workspaces 槽（第四轮 P1）：工作区栈底部插件扩展面（list） */}
						<PluginSlotOutlet
							slotId="sidebar.workspaces"
							context={{
								threadId: null,
								workspaceRoot: activeWorkspaceRoot,
								activeWorkflowId: null,
								t,
							}}
						/>
					</div>
				</div>
			</div>
			{/* 官方 settings.notice 位于 launcher 上方；窄栏显隐由贡献自身按 wide 决定 */}
			<div className="ref-agent-settings-notice" data-slot="settings.notice">
				<PluginSlotOutlet
					slotId="settings.notice"
					context={{
						threadId: null,
						workspaceRoot: activeWorkspaceRoot,
						activeWorkflowId: null,
						t,
						wide: true,
					}}
					ownerProps={{ openSettings: openGeneralSettings }}
				/>
			</div>
			<div className="ref-left-footer ref-left-footer--agent">
				{/* 官方 sidebar.settings 单值槽：插件占用时替换整个设置入口，否则继续消费 settings.launcher */}
				<div className="ref-agent-footer-stack yuna-scope" data-slot="sidebar.settings">
					<PluginSlotOutlet
						slotId="sidebar.settings"
						context={{
							threadId: null,
							workspaceRoot: activeWorkspaceRoot,
							activeWorkflowId: null,
							t,
						}}
						ownerProps={{ wide: true }}
						fallback={(
							<PluginSlotOutlet
								slotId="settings.launcher"
								context={{
									threadId: null,
									workspaceRoot: activeWorkspaceRoot,
									activeWorkflowId: null,
									t,
								}}
								ownerProps={{
									wide: true,
									settingsOpen: settingsPageOpen === true,
									openSettings: openGeneralSettings,
									openOnboarding: openDshOnboarding,
								}}
								fallback={(
									<div className="ref-agent-settings-anchor" data-slot="settings.launcher">
										<button
											type="button"
											className="ref-agent-settings-link"
											onClick={() => openGeneralSettings()}
										>
											<PluginSlotOutlet
												slotId="settings.trigger"
												context={{
													threadId: null,
													workspaceRoot: activeWorkspaceRoot,
													activeWorkflowId: null,
													t,
													wide: true,
												}}
												ownerProps={{ wide: true }}
												fallback={(
													<>
														<IconSettings className="ref-agent-settings-link-icon" />
														<span>{t('app.settings')}</span>
													</>
												)}
											/>
										</button>
									</div>
								)}
							/>
						)}
					/>
				</div>
				{/* info 官方 sidebar.footer.action 槽（第四轮 P1）：左栏底部插件扩展操作区（list） */}
				<PluginSlotOutlet
					slotId="sidebar.footer.action"
					context={{
						threadId: null,
						workspaceRoot: activeWorkspaceRoot,
						activeWorkflowId: null,
						t,
						wide: true,
					}}
				/>
			</div>
		</div>
	);
});
