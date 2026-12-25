import { isValidElement, memo, useMemo, type KeyboardEvent, type ReactNode } from 'react';
import { AgentChatPanel, type AgentChatPanelProps } from '../panel/AgentChatPanel';
import { IconDoc, IconGitSCM, IconGlobe, IconHistory, IconPlugin, IconSessionOverview, IconTeam } from '../common/icons';
import type { TFunction } from '../../i18n';
import { AgentWorkspaceLauncher } from './AgentWorkspaceLauncher';
// info 编码 CLI ACP 会话徽标（T23：五态 + dormant 唤醒 + 模型/模式选择器）
import { AgentChatAcpBadge } from '../panel/AgentChatAcpBadge';
import type { WorkspaceLauncherTool } from './workspaceLaunchers';
import { DevProfiler } from '../common/devProfiler';
import { isDevEnv } from '../panel/devEnv';
// info 插件槽位：会话头部右侧出口（chat.header.right）与右侧栏动态插件 tab（sidebar.right.tab）
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { PluginSlotGroup } from '../../extensions/PluginSlotGroups';
import { usePluginSlotRegistrations } from '../../extensions/usePluginSlotRegistrations';
import {
	resolvePluginSlotTitle,
	type PluginSlotContext,
	type PluginSlotRegistration,
} from '../../extensions/pluginSlotsCore';

export type AgentRightSidebarView =
	| 'git'
	| 'plan'
	| 'file'
	| 'team'
	| 'browser'
	| 'agents'
	| 'ai-changes'
	| 'jobs'
	/** 会话总览标签页 */
	| 'session'
	/** 插件右侧栏 tab（sidebar.right.tab 槽位贡献） */
	| 'plugin-tab';

export type AgentAgentCenterColumnProps = {
	t: TFunction;
	hasConversation: boolean;
	workspace: string | null;
	workspaceBasename: string;
	currentThreadTitle: string;
	onPlanNewIdea: (e: KeyboardEvent) => void;
	hasAgentPlanSidebarContent: boolean;
	agentRightSidebarOpen: boolean;
	agentRightSidebarView: AgentRightSidebarView;
	toggleAgentRightSidebarView: (view: AgentRightSidebarView) => void;
	onOpenWorkspaceFolder: (path: string) => void;
	onOpenBrowserWindow: () => void;
	onLaunchWorkspaceWithTool: (tool: WorkspaceLauncherTool) => void;
	chatPanelProps: Omit<AgentChatPanelProps, 'layout'>;
	/** info 是否渲染右侧栏切换按钮组（缺省渲染） */
	showRailToggleGroup?: boolean;
	/** info 是否渲染工作区启动器按钮（缺省渲染，仅在按钮组可见时生效） */
	showWorkspaceLauncher?: boolean;
	/** info 当前选中的插件 tab 插件 id（null 表示未选中；仅 plugin-tab 视图下非空） */
	activePluginTabId?: string | null;
	/** info 点击 rail 插件 tab 回调（携带插件 id；缺省回落为切换到 plugin-tab 视图） */
	onSelectPluginTab?: (pluginId: string) => void;
};

function truncateHeaderTitle(input: string, maxCodePoints = 18): string {
	const chars = Array.from(input.trim());
	return chars.length <= maxCodePoints
		? input.trim()
		: `${chars.slice(0, Math.max(1, maxCodePoints - 1)).join('')}…`;
}

/**
 * 渲染 rail 插件 tab 图标
 *
 * 官方契约：插件图标组件按 owner props `{size, active}` 渲染（尺寸与选中态由宿主下发）；
 * 旧静态元素形态兼容直出；两者都缺时回落宿主插件图标，不使用占位字形冒充插件身份。
 *
 * @param registration 槽位注册项
 * @param size 图标边长（像素）
 * @param active 是否选中
 * @returns 图标节点
 */
function renderPluginTabIcon(
	registration: PluginSlotRegistration,
	size: number,
	active: boolean,
): ReactNode {
	const meta = registration.meta;
	if (meta?.iconRenderer) {
		try {
			const node = meta.iconRenderer({ size, active });
			if (node !== null && node !== undefined) {
				return node as ReactNode;
			}
		} catch {
			// info 插件图标渲染缺陷不拖垮 rail：回落宿主图标
		}
	}
	if (isValidElement(meta?.icon)) {
		return meta?.icon as ReactNode;
	}
	return <IconPlugin />;
}

/** Agent 布局中间列：上下文条 + 右侧栏切换 + 对话面板；memo 以便在 Git 等兄弟域重渲染时跳过本列 reconciliation */
export const AgentAgentCenterColumn = memo(function AgentAgentCenterColumn({
	t,
	hasConversation,
	workspace,
	workspaceBasename,
	currentThreadTitle,
	onPlanNewIdea,
	hasAgentPlanSidebarContent,
	agentRightSidebarOpen,
	agentRightSidebarView,
	toggleAgentRightSidebarView,
	onOpenWorkspaceFolder,
	onOpenBrowserWindow,
	onLaunchWorkspaceWithTool,
	chatPanelProps,
	showRailToggleGroup = true,
	showWorkspaceLauncher = true,
	activePluginTabId = null,
	onSelectPluginTab,
}: AgentAgentCenterColumnProps) {
	const threadMessagesPending =
		chatPanelProps.currentId != null &&
		chatPanelProps.messagesThreadId !== chatPanelProps.currentId;
	const headerTitle = truncateHeaderTitle(currentThreadTitle);

	// info 插件槽位上下文：由本列现有 props 组装（threadId 取当前会话，工作流 id 缺省 null）
	const headerSlotContext = useMemo<PluginSlotContext>(
		() => ({
			threadId: chatPanelProps.currentId ?? null,
			workspaceRoot: workspace,
			activeWorkflowId: null,
			t,
		}),
		[chatPanelProps.currentId, workspace, t]
	);
	// info 右侧栏动态插件 tab（sidebar.right.tab）：按注册表响应式读取全部贡献，每个插件一个 rail 按钮
	const pluginTabRegistrations = usePluginSlotRegistrations('sidebar.right.tab');
	// info rail 按钮去重：同一插件只保留首个注册项（官方侧栏一行一面板；重复注册不叠加按钮，
	//      也避免 React key 冲突导致「多个按钮都高亮、点哪个都开同一面板」）
	const pluginTabEntries = useMemo(() => {
		const seen = new Set<string>();
		return pluginTabRegistrations.filter((registration) => {
			if (seen.has(registration.pluginId)) {
				return false;
			}
			seen.add(registration.pluginId);
			return true;
		});
	}, [pluginTabRegistrations]);

	if (isDevEnv) {
		console.log(
			`[perf] AgentAgentCenterColumn render: currentId=${chatPanelProps.currentId ?? 'null'} msgsThread=${chatPanelProps.messagesThreadId ?? 'null'}, hasConv=${hasConversation}`
		);
	}

	return (
		<main
			className={`ref-center ref-center--agent-layout ${
				hasConversation || threadMessagesPending ? 'ref-center--chat' : 'ref-center--empty-agent'
			}`}
			aria-label={t('app.commandCenter')}
			onKeyDown={onPlanNewIdea}
		>
			<div className="ref-context-block ref-context-block--agent">
				<div className="ref-context-line">
					<div className="ref-agent-context-pill">
						{/* info 官方 conversation.session.header.leading 槽（第四轮 P1）：头部前置插件面（list） */}
						<PluginSlotOutlet slotId="conversation.session.header.leading" context={headerSlotContext} />
						<PluginSlotGroup
							slotIds={[
								'conversation.session.header',
								'conversation.session.header.actions',
								'conversation.session.header.lineage',
								'conversation.session.header.views.actions',
								'conversation.header',
								'conversation.header.leading',
							]}
							context={headerSlotContext}
						/>
						<span className="ref-agent-context-heading" title={currentThreadTitle}>
							{headerTitle}
						</span>
						<button
							type="button"
							className="ref-agent-context-workspace"
							disabled={!workspace}
							aria-label={workspace ? `${t('ws.openFolder')} ${workspace}` : t('app.noWorkspace')}
							data-tooltip={workspace ? `${t('ws.openFolder')}  ${workspace}` : undefined}
							onClick={() => {
								if (workspace) {
									onOpenWorkspaceFolder(workspace);
								}
							}}
						>
							{workspace ? workspaceBasename : t('app.noWorkspace')}
						</button>
						{/* info 编码 CLI ACP 会话徽标（T23：内部订阅 store，无绑定会话不渲染） */}
						<AgentChatAcpBadge />
					</div>
					{/* info 插件槽位出口：会话头部右侧（chat.header.right），无贡献时内部渲染 null */}
					<div className="ref-context-line-extra">
						<PluginSlotOutlet slotId="chat.header.right" context={headerSlotContext} />
					</div>
				</div>
			</div>

			{showRailToggleGroup ? (
				<div className="ref-agent-rail-toggle-group" aria-label={t('app.rightSidebarViews')}>
					{hasAgentPlanSidebarContent ? (
						<button
							type="button"
							className={`ref-agent-rail-toggle ${agentRightSidebarOpen && agentRightSidebarView === 'plan' ? 'is-open' : ''}`}
							onClick={() => toggleAgentRightSidebarView('plan')}
							title={t('app.tabPlan')}
							aria-label={t('app.tabPlan')}
							aria-pressed={agentRightSidebarOpen && agentRightSidebarView === 'plan'}
							aria-controls="agent-right-sidebar"
						>
							<IconDoc />
						</button>
					) : null}
					{showWorkspaceLauncher ? (
						<AgentWorkspaceLauncher
							t={t}
							workspace={workspace}
							onLaunchTool={onLaunchWorkspaceWithTool}
						/>
					) : null}
					<button
						type="button"
						className={`ref-agent-rail-toggle ${agentRightSidebarOpen && agentRightSidebarView === 'agents' ? 'is-open' : ''}`}
						onClick={() => toggleAgentRightSidebarView('agents')}
						title={t('agent.session.title')}
						aria-label={t('agent.session.title')}
						aria-pressed={agentRightSidebarOpen && agentRightSidebarView === 'agents'}
						aria-controls="agent-right-sidebar"
					>
						<IconTeam />
					</button>
					<button
						type="button"
						className={`ref-agent-rail-toggle ${agentRightSidebarOpen && agentRightSidebarView === 'session' ? 'is-open' : ''}`}
						onClick={() => toggleAgentRightSidebarView('session')}
						title={t('agent.sessionOverview.title')}
						aria-label={t('agent.sessionOverview.title')}
						aria-pressed={agentRightSidebarOpen && agentRightSidebarView === 'session'}
						aria-controls="agent-right-sidebar"
					>
						<IconSessionOverview />
					</button>
					<button
						type="button"
						className="ref-agent-rail-toggle"
						onClick={onOpenBrowserWindow}
						title={t('app.tabBrowser')}
						aria-label={t('app.tabBrowser')}
						aria-pressed={false}
					>
						<IconGlobe />
					</button>
					<button
						type="button"
						className={`ref-agent-rail-toggle ${agentRightSidebarOpen && agentRightSidebarView === 'git' ? 'is-open' : ''}`}
						onClick={() => toggleAgentRightSidebarView('git')}
						title={t('app.tabGit')}
						aria-label={t('app.tabGit')}
						aria-pressed={agentRightSidebarOpen && agentRightSidebarView === 'git'}
						aria-controls="agent-right-sidebar"
					>
						<IconGitSCM />
					</button>
					<button
						type="button"
						className={`ref-agent-rail-toggle ${agentRightSidebarOpen && agentRightSidebarView === 'jobs' ? 'is-open' : ''}`}
						onClick={() => toggleAgentRightSidebarView('jobs')}
						title={t('agent.asyncJobs.title')}
						aria-label={t('agent.asyncJobs.title')}
						aria-pressed={agentRightSidebarOpen && agentRightSidebarView === 'jobs'}
						aria-controls="agent-right-sidebar"
					>
						<IconHistory />
					</button>
					{/* info 动态插件 tab：sidebar.right.tab 每个插件一个按钮，激活态与选中插件 id 绑定 */}
					{pluginTabEntries.map((pluginTabRegistration) => {
						/** rail 插件 tab 提示文案：取注册 meta.title（读取时按当前语言解析），缺省宿主「插件」文案 */
						const title = resolvePluginSlotTitle(pluginTabRegistration.meta) || t('settings.nav.plugins');
						/** 激活判定：右栏展开、处于 plugin-tab 视图且选中 id 为本注册项 */
						const isActive =
							agentRightSidebarOpen &&
							agentRightSidebarView === 'plugin-tab' &&
							activePluginTabId === pluginTabRegistration.pluginId;
						return (
							<button
								key={pluginTabRegistration.pluginId}
								type="button"
								className={`ref-agent-rail-toggle ${isActive ? 'is-open' : ''}`}
								onClick={() => {
									if (onSelectPluginTab) {
										onSelectPluginTab(pluginTabRegistration.pluginId);
									} else {
										toggleAgentRightSidebarView('plugin-tab');
									}
								}}
								title={title}
								aria-label={title}
								aria-pressed={isActive}
								aria-controls="agent-right-sidebar"
							>
								{renderPluginTabIcon(pluginTabRegistration, 18, isActive)}
							</button>
						);
					})}
				</div>
			) : null}

			<DevProfiler id="AgentChatPanel[agent-center]">
				<AgentChatPanel layout="agent-center" {...chatPanelProps} />
			</DevProfiler>
		</main>
	);
}, (prev, next) => {
	// 自定义比较：只关注真正影响渲染的关键 props
	return (
		prev.hasConversation === next.hasConversation &&
		prev.workspace === next.workspace &&
		prev.workspaceBasename === next.workspaceBasename &&
		prev.currentThreadTitle === next.currentThreadTitle &&
		prev.hasAgentPlanSidebarContent === next.hasAgentPlanSidebarContent &&
		prev.agentRightSidebarOpen === next.agentRightSidebarOpen &&
		prev.agentRightSidebarView === next.agentRightSidebarView &&
		(prev.showRailToggleGroup ?? true) === (next.showRailToggleGroup ?? true) &&
		(prev.showWorkspaceLauncher ?? true) === (next.showWorkspaceLauncher ?? true) &&
		prev.activePluginTabId === next.activePluginTabId &&
		prev.onSelectPluginTab === next.onSelectPluginTab &&
		// info 语言切换后 t 引用变化：rail 插件标题按新语言重译
		prev.t === next.t &&
		prev.onOpenWorkspaceFolder === next.onOpenWorkspaceFolder &&
		prev.chatPanelProps === next.chatPanelProps // 引用比较，由 useAgentChatPanelProps 的 useMemo 保证
	);
});
