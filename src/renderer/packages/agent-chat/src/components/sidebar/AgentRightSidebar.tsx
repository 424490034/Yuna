import {
	memo,
	useCallback,
	useEffect,
	useMemo,
	useState,
	type Dispatch,
	type ReactNode,
	type RefObject,
	type SetStateAction,
} from 'react';
import { AgentFilePreviewPanel } from './AgentFilePreviewPanel';
import { ChatMarkdown } from '../panel/ChatMarkdown';
import { VoidSelect } from '../common/VoidSelect';
import { IconCloseSmall, IconDoc, IconGlobe, IconSettings } from '../common/icons';
import type { TFunction } from '../../i18n';
import type { PlanTodoItem, ParsedPlan } from '../../utils/planParser';
import type { AgentFilePreviewState } from '../../hooks/useAgentFileReview';
import { useAgentFileRangePreview } from '../../hooks/useAgentFileRangePreview';
import { useAppShellChromeCore, useAppShellSettings } from '../shell/appShellContexts';
import type { TeamSessionState } from '../../hooks/teamSessionTypes';
import { buildTeamWorkflowItems } from '../../utils/teamWorkflowItems';
import { AgentSessionPanel } from '../panel/AgentSessionPanel';
import { AgentSessionOverviewPanel } from '../panel/AgentSessionOverviewPanel';
import type { ComposerContextMeterState } from '../panel/ComposerGitBranchRow';
import { AsyncJobsPanel } from '../asyncJobs/AsyncJobsPanel';
import type { AgentSessionState } from '../../hooks/useAgentSession';
import type { AgentUserInputSubmission } from '../../types/agentSessionTypes';
import { EditorLeftSidebarGitPane, type EditorGitPaneProps } from './EditorLeftSidebar';
import { AgentAiChangesPanel } from './AgentAiChangesPanel';
import { DSH_FORGE_OPEN_CHANGES_EVENT } from '../../extensions/dshRuntime/dshForgeCompatibility';
import type { AgentTurnFileChanges } from '../../utils/agentTurnFileChanges';
import type { AgentRightSidebarView } from '../../hooks/agentRightSidebarView';
// info 插件槽位：右侧栏插件 tab 面板（sidebar.right.tab 槽位的标题与贡献渲染）
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { usePluginSlotRegistrations } from '../../extensions/usePluginSlotRegistrations';
import { resolvePluginSlotTitle, type PluginSlotContext } from '../../extensions/pluginSlotsCore';

export type AgentRightSidebarProps = {
	open: boolean;
	view: AgentRightSidebarView;
	hasAgentPlanSidebarContent: boolean;
	closeSidebar: () => void;
	openView: (view: AgentRightSidebarView) => void;
	/** 打开设置页中的「内置浏览器」配置（侧栏为设置导航；独立窗口由 IPC 唤起主窗口） */
	onOpenBrowserSettings: () => void;
	planPreviewTitle: string;
	planPreviewMarkdown: string;
	planDocumentMarkdown: string;
	planFileRelPath: string | null;
	planFilePath: string | null;
	agentPlanBuildModelId: string;
	setAgentPlanBuildModelId: Dispatch<SetStateAction<string>>;
	awaitingReply: boolean;
	agentPlanEffectivePlan: ParsedPlan | null;
	onPlanBuild: (modelId: string) => void;
	planReviewIsBuilt: boolean;
	agentPlanTodoDoneCount: number;
	agentPlanTodos: PlanTodoItem[];
	onPlanAddTodo: () => void;
	planTodoDraftOpen: boolean;
	planTodoDraftInputRef: RefObject<HTMLInputElement | null>;
	planTodoDraftText: string;
	setPlanTodoDraftText: Dispatch<SetStateAction<string>>;
	onPlanAddTodoSubmit: () => void;
	onPlanAddTodoCancel: () => void;
	onPlanTodoToggle: (id: string) => void;
	agentFilePreview: AgentFilePreviewState | null;
	openFileInTab: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	onAcceptAgentFilePreviewHunk: (patch: string) => void;
	onRevertAgentFilePreviewHunk: (patch: string) => void;
	agentFilePreviewBusyPatch: string | null;
	teamSession: TeamSessionState | null;
	onSelectTeamExpert: (taskId: string) => void;
	workspaceRoot: string | null;
	onOpenTeamAgentFile: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	revertedPaths: ReadonlySet<string>;
	revertedChangeKeys: ReadonlySet<string>;
	agentSession: AgentSessionState | null;
	currentThreadId: string | null;
	onSelectAgentSession: (agentId: string | null) => void;
	/** 面板内切换子任务（顶部导航 chips；不改右栏开合状态） */
	onSelectAgent: (agentId: string) => void;
	onSendAgentInput: (agentId: string, message: string, interrupt: boolean) => Promise<boolean>;
	onSubmitAgentUserInput: (requestId: string, submission: AgentUserInputSubmission) => Promise<boolean>;
	onWaitAgent: (agentId: string) => Promise<boolean>;
	onResumeAgent: (agentId: string) => Promise<boolean>;
	onCloseAgent: (agentId: string) => Promise<boolean>;
	onOpenAgentTranscript: (absPath: string) => void;
	onRefreshAgentSession: (threadId: string) => Promise<void>;
	/** Git 面板桥接 props（源代码管理直接复用 editor 的 GitPane，共用同一份数据/回调） */
	scmPaneBridge: EditorGitPaneProps;
	/** ai-changes 面板：按轮聚合的文件改动（旧→新） */
	aiChangesTurns: AgentTurnFileChanges[];
	/** 面板当前定位的轮 id（用户从折叠条点击进入时携带） */
	aiChangesActiveTurnId: string | null;
	/** 定位文件路径（折叠条点击文件进入时携带） */
	aiChangesFocusPath: string | null;
	/** 定位变更计数：重复点击同一文件时递增以触发滚动定位 */
	aiChangesFocusNonce: number;
	/** main 进程仍持有快照、可真实撤销的相对路径集合（撤销按钮置灰依据） */
	revertableSnapshotPaths: ReadonlySet<string>;
	/** 撤销失败提示文案；非空时批量操作条展示一行警告 */
	revertNotice: string | null;
	onDismissRevertNotice: () => void;
	/** 轮级批量 Keep/Revert 执行中（按钮 loading 置灰） */
	turnReviewBusy: boolean;
	/** 轮级批量保留 */
	onKeepTurnEdits: (relPaths: string[]) => Promise<number>;
	/** 轮级批量撤销 */
	onRevertTurnEdits: (relPaths: string[]) => Promise<number>;
	/** info 选中插件 tab 的插件 id（null/未传回落首个 sidebar.right.tab 注册项） */
	pluginTabPluginId?: string | null;
	/** 会话总览面板：当前模型展示名（缺失不显示模型行） */
	sessionModelLabel?: string | null;
	/** 会话总览面板：上下文计量状态（缺失时上下文分区显示空态或事件内权威值） */
	sessionContextMeter?: ComposerContextMeterState | null;
	/** info 右侧栏宽度拖拽入口（plugin-tab 面板左缘可见拖拽条复用同一 rail 宽度体系） */
	onResizeStart?: (e: React.MouseEvent) => void;
	/** info 右侧栏宽度双击重置入口（与主分隔条双击重置行为一致） */
	onResizeReset?: () => void;
};

/** 右侧栏头部 icon tabs：plan 入口 + 关闭按钮（各 agent 侧栏视图共用） */
export function RightSidebarTabs({
	t,
	hasPlan,
	openView,
	closeSidebar,
	extraActions,
	hideClose,
}: {
	t: TFunction;
	hasPlan: boolean;
	openView: (view: AgentRightSidebarView) => void;
	closeSidebar: () => void;
	extraActions?: ReactNode;
	/** 隐藏内置关闭按钮（关闭入口由面板操作区承载时使用） */
	hideClose?: boolean;
}) {
	return (
		<div className="ref-right-icon-tabs" aria-label={t('app.rightSidebarViews')}>
			{hasPlan ? (
				<button
					type="button"
					aria-label={t('app.tabPlan')}
					title={t('app.tabPlan')}
					className="ref-right-icon-tab"
					onClick={() => openView('plan')}
				>
					<IconDoc />
				</button>
			) : null}
			{extraActions}
			{hideClose ? null : (
				<button
					type="button"
					aria-label={t('common.close')}
					title={t('common.close')}
					className="ref-right-icon-tab"
					onClick={closeSidebar}
				>
					<IconCloseSmall />
				</button>
			)}
		</div>
	);
}

/** Plan 面板：`modelPickerItems` 来自 Settings context，避免仅模型列表变化时整份 sidebar props 失效。 */
const AgentRightSidebarPlanPanel = memo(function AgentRightSidebarPlanPanel({
	hasAgentPlanSidebarContent,
	closeSidebar,
	openView,
	planPreviewTitle,
	planPreviewMarkdown,
	planDocumentMarkdown,
	planFileRelPath,
	planFilePath,
	agentPlanBuildModelId,
	setAgentPlanBuildModelId,
	awaitingReply,
	agentPlanEffectivePlan,
	onPlanBuild,
	planReviewIsBuilt,
	agentPlanTodoDoneCount,
	agentPlanTodos,
	onPlanAddTodo,
	planTodoDraftOpen,
	planTodoDraftInputRef,
	planTodoDraftText,
	setPlanTodoDraftText,
	onPlanAddTodoSubmit,
	onPlanAddTodoCancel,
	onPlanTodoToggle,
}: {
	hasAgentPlanSidebarContent: boolean;
	closeSidebar: () => void;
	openView: (view: AgentRightSidebarView) => void;
	planPreviewTitle: string;
	planPreviewMarkdown: string;
	planDocumentMarkdown: string;
	planFileRelPath: string | null;
	planFilePath: string | null;
	agentPlanBuildModelId: string;
	setAgentPlanBuildModelId: Dispatch<SetStateAction<string>>;
	awaitingReply: boolean;
	agentPlanEffectivePlan: ParsedPlan | null;
	onPlanBuild: (modelId: string) => void;
	planReviewIsBuilt: boolean;
	agentPlanTodoDoneCount: number;
	agentPlanTodos: PlanTodoItem[];
	onPlanAddTodo: () => void;
	planTodoDraftOpen: boolean;
	planTodoDraftInputRef: RefObject<HTMLInputElement | null>;
	planTodoDraftText: string;
	setPlanTodoDraftText: Dispatch<SetStateAction<string>>;
	onPlanAddTodoSubmit: () => void;
	onPlanAddTodoCancel: () => void;
	onPlanTodoToggle: (id: string) => void;
}) {
	const { t } = useAppShellChromeCore();
	const { modelPickerItems } = useAppShellSettings();

	return (
		<div className="ref-agent-plan-doc-shell">
			{planPreviewMarkdown ? (
				<section className="ref-agent-plan-doc" aria-label={t('app.tabPlan')}>
					<div className="ref-agent-plan-doc-toolbar">
						<div className="ref-agent-plan-doc-title-stack">
							<span className="ref-agent-plan-doc-label">{t('app.tabPlan')}</span>
							<span className="ref-agent-plan-doc-title">{planPreviewTitle || t('app.planSidebarWaiting')}</span>
							{planFileRelPath || planFilePath ? (
								<span className="ref-agent-plan-doc-path">{planFileRelPath ?? planFilePath}</span>
							) : null}
						</div>
						<div className="ref-agent-plan-doc-toolbar-actions">
							<RightSidebarTabs
								t={t}
								hasPlan={hasAgentPlanSidebarContent}
								openView={openView}
								closeSidebar={closeSidebar}
							/>
						</div>
					</div>
					<div className="ref-agent-plan-doc-scroll">
						<div className="ref-agent-plan-doc-surface">
							<div className="ref-agent-plan-doc-surface-tools">
								<VoidSelect
									variant="compact"
									className="ref-agent-plan-model-inline"
									ariaLabel={t('plan.review.model')}
									value={agentPlanBuildModelId}
									disabled={modelPickerItems.length === 0}
									onChange={setAgentPlanBuildModelId}
									options={[
										{ value: '', label: t('plan.review.pickModel'), disabled: true },
										...modelPickerItems.map((m) => ({ value: m.id, label: m.label })),
									]}
								/>
								<button
									type="button"
									className="ref-agent-plan-build-btn"
									disabled={
										awaitingReply ||
										!agentPlanEffectivePlan ||
										!agentPlanBuildModelId.trim() ||
										modelPickerItems.length === 0
									}
									onClick={() => onPlanBuild(agentPlanBuildModelId)}
								>
									{t('plan.review.build')}
								</button>
								{planReviewIsBuilt ? (
									<span className="ref-agent-plan-built-chip" role="status">
										{t('app.planEditorBuilt')}
									</span>
								) : null}
							</div>
							<div className="ref-agent-plan-doc-markdown ref-agent-plan-preview-markdown">
								<ChatMarkdown content={planDocumentMarkdown} />
							</div>
							<div className="ref-agent-plan-doc-todos">
								<div className="ref-agent-plan-doc-todos-head">
									<div className="ref-agent-plan-doc-todos-title-wrap">
										<span className="ref-agent-plan-doc-todos-title">
											{t('plan.review.todo', {
												done: String(agentPlanTodoDoneCount),
												total: String(agentPlanTodos.length),
											})}
										</span>
										<span className="ref-agent-plan-doc-todos-note">{t('plan.review.label')}</span>
									</div>
									<button
										type="button"
										className="ref-agent-plan-doc-add-todo-btn ref-agent-plan-add-todo-btn"
										disabled={!agentPlanEffectivePlan}
										onClick={onPlanAddTodo}
									>
										{t('plan.review.addTodo')}
									</button>
								</div>
								{planTodoDraftOpen ? (
									<div className="ref-agent-plan-doc-todo-draft">
										<input
											ref={planTodoDraftInputRef}
											type="text"
											className="ref-agent-plan-doc-todo-draft-input"
											value={planTodoDraftText}
											placeholder={t('plan.review.addTodoPrompt')}
											onChange={(e) => setPlanTodoDraftText(e.target.value)}
											onKeyDown={(e) => {
												if (e.key === 'Enter') {
													e.preventDefault();
													onPlanAddTodoSubmit();
												} else if (e.key === 'Escape') {
													e.preventDefault();
													onPlanAddTodoCancel();
												}
											}}
										/>
										<div className="ref-agent-plan-doc-todo-draft-actions">
											<button
												type="button"
												className="ref-plan-brief-review-btn"
												onClick={onPlanAddTodoCancel}
											>
												{t('common.cancel')}
											</button>
											<button
												type="button"
												className="ref-agent-plan-build-btn ref-agent-plan-build-btn--draft"
												disabled={!planTodoDraftText.trim()}
												onClick={onPlanAddTodoSubmit}
											>
												{t('common.save')}
											</button>
										</div>
									</div>
								) : null}
								<div className="ref-agent-plan-doc-todos-list">
									{agentPlanTodos.length > 0 ? (
										agentPlanTodos.map((todo) => (
											<button
												key={todo.id}
												type="button"
												className={`ref-plan-todo ${todo.status === 'completed' ? 'is-done' : ''}`}
												onClick={() => onPlanTodoToggle(todo.id)}
											>
												<input
													type="checkbox"
													checked={todo.status === 'completed'}
													readOnly
													tabIndex={-1}
												/>
												<span className="ref-plan-todo-text">{todo.content}</span>
											</button>
										))
									) : (
										<div className="ref-agent-plan-doc-empty-todos">{t('plan.review.todoEmpty')}</div>
									)}
								</div>
							</div>
						</div>
					</div>
				</section>
			) : (
				<section className="ref-agent-plan-status-card ref-agent-plan-status-card--doc" aria-live="polite">
					<div className="ref-agent-plan-doc-toolbar">
						<div className="ref-agent-plan-doc-title-stack">
							<span className="ref-agent-plan-doc-label">{t('app.tabPlan')}</span>
							<span className="ref-agent-plan-status-title">{t('app.planSidebarWaiting')}</span>
						</div>
						<RightSidebarTabs
							t={t}
							hasPlan={hasAgentPlanSidebarContent}
							openView={openView}
							closeSidebar={closeSidebar}
						/>
					</div>
					<div className="ref-agent-plan-status-main">
						<div className="ref-agent-plan-status-title">{t('app.planSidebarWaiting')}</div>
						<p className="ref-agent-plan-status-body">{t('app.planSidebarDescription')}</p>
					</div>
				</section>
			)}
		</div>
	);
});

const AgentRightSidebarFilePanel = memo(function AgentRightSidebarFilePanel({
	hasAgentPlanSidebarContent,
	closeSidebar,
	openView,
	agentFilePreview,
	openFileInTab,
	workspaceRoot,
	onAcceptAgentFilePreviewHunk,
	onRevertAgentFilePreviewHunk,
	agentFilePreviewBusyPatch,
}: {
	hasAgentPlanSidebarContent: boolean;
	closeSidebar: () => void;
	openView: (view: AgentRightSidebarView) => void;
	agentFilePreview: AgentFilePreviewState | null;
	openFileInTab: AgentRightSidebarProps['openFileInTab'];
	workspaceRoot: string | null;
	onAcceptAgentFilePreviewHunk: (patch: string) => void;
	onRevertAgentFilePreviewHunk: (patch: string) => void;
	agentFilePreviewBusyPatch: string | null;
}) {
	const { shell, t } = useAppShellChromeCore();
	// info 大文本按字节区间续读：首窗口截断时滚动/点击继续加载，避免整文件进入渲染层
	const rangePreview = useAgentFileRangePreview({ shell: shell ?? undefined, preview: agentFilePreview });
	const agentFilePreviewTitle =
		agentFilePreview?.relPath?.split('/').pop() || agentFilePreview?.relPath || t('app.filePreview');
	const absolutePreviewPath = agentFilePreview
		? workspaceRoot
			? `${workspaceRoot.replace(/[\\/]+$/, '')}/${agentFilePreview.relPath.replace(/^[\\/]+/, '')}`
			: agentFilePreview.relPath
		: '';

	return agentFilePreview ? (
		<div className="ref-agent-review-shell">
			<div className="ref-agent-review-head">
				<div className="ref-agent-review-title-stack">
					<span className="ref-agent-review-kicker">{t('app.filePreview')}</span>
					<span className="ref-agent-review-title">{agentFilePreviewTitle}</span>
				</div>
				<RightSidebarTabs
					t={t}
					hasPlan={hasAgentPlanSidebarContent}
					openView={openView}
					closeSidebar={closeSidebar}
				/>
			</div>
			<div className="ref-right-panel-stage">
				<AgentFilePreviewPanel
					filePath={agentFilePreview.relPath}
					content={rangePreview.content}
					diff={agentFilePreview.diff}
					loading={agentFilePreview.loading}
					readError={agentFilePreview.readError}
					isBinary={agentFilePreview.isBinary}
					previewKind={agentFilePreview.previewKind}
					fileSize={agentFilePreview.fileSize}
					unsupportedReason={agentFilePreview.unsupportedReason}
					rootKey={agentFilePreview.rootKey}
					revealLine={agentFilePreview.revealLine}
					revealEndLine={agentFilePreview.revealEndLine}
					onOpenInEditor={
						agentFilePreview.isBinary || agentFilePreview.unsupportedReason
							? undefined
							: () =>
									openFileInTab(
										agentFilePreview.relPath,
										agentFilePreview.revealLine,
										agentFilePreview.revealEndLine,
										{
											diff: agentFilePreview.diff,
											allowReviewActions: agentFilePreview.reviewMode === 'snapshot',
										}
									)
					}
					onOpenWithDefault={() => {
						void shell?.invoke('shell:openDefault', agentFilePreview.relPath);
					}}
					onCopyPath={() => {
						void shell?.invoke('clipboard:writeText', absolutePreviewPath);
					}}
					onAcceptHunk={
						agentFilePreview.reviewMode === 'snapshot'
							? (patch) => onAcceptAgentFilePreviewHunk(patch)
							: undefined
					}
					onRevertHunk={
						agentFilePreview.reviewMode === 'snapshot'
							? (patch) => onRevertAgentFilePreviewHunk(patch)
							: undefined
					}
					busyHunkPatch={agentFilePreviewBusyPatch}
					rangeHasMore={rangePreview.hasMore}
					rangeLoading={rangePreview.loadingMore}
					rangeError={rangePreview.rangeError}
					rangeBinaryDetected={rangePreview.binaryDetected}
					onLoadMore={rangePreview.loadMore}
					previewToken={agentFilePreview.previewToken}
				/>
			</div>
		</div>
	) : (
		<div className="ref-agent-review-shell">
			<div className="ref-agent-review-head">
				<div className="ref-agent-review-title-stack">
					<span className="ref-agent-review-kicker">{t('app.filePreview')}</span>
					<span className="ref-agent-review-title">{t('app.filePreview')}</span>
				</div>
				<RightSidebarTabs
					t={t}
					hasPlan={hasAgentPlanSidebarContent}
					openView={openView}
					closeSidebar={closeSidebar}
				/>
			</div>
			<div className="ref-right-panel-stage">
				<div className="ref-agent-plan-status-main">
					<div className="ref-agent-plan-status-title">{t('app.filePreview')}</div>
					<p className="ref-agent-plan-status-body">{t('app.selectFileToView')}</p>
				</div>
			</div>
		</div>
	);
});

const AgentRightSidebarBrowserLauncherPanel = memo(function AgentRightSidebarBrowserLauncherPanel({
	hasAgentPlanSidebarContent,
	closeSidebar,
	openView,
	onOpenBrowserSettings,
}: {
	hasAgentPlanSidebarContent: boolean;
	closeSidebar: () => void;
	openView: (view: AgentRightSidebarView) => void;
	onOpenBrowserSettings: () => void;
}) {
	const { t, shell } = useAppShellChromeCore();
	const [opening, setOpening] = useState(false);

	const openBrowserWindow = useCallback(async () => {
		if (!shell || opening) {
			return;
		}
		setOpening(true);
		try {
			await shell.invoke('browser:openWindow');
			closeSidebar();
		} catch {
			/* keep the launcher visible so the user can retry */
		} finally {
			setOpening(false);
		}
	}, [closeSidebar, opening, shell]);

	return (
		<div className="ref-agent-review-shell ref-browser-sidebar-launcher">
			<div className="ref-agent-review-head">
				<div className="ref-agent-review-title-stack">
					<span className="ref-agent-review-kicker">{t('app.tabBrowser')}</span>
					<span className="ref-agent-review-title">{t('app.browserDetachedSidebarTitle')}</span>
				</div>
				<RightSidebarTabs
					t={t}
					hasPlan={hasAgentPlanSidebarContent}
					openView={openView}
					closeSidebar={closeSidebar}
					extraActions={
						<button
							type="button"
							aria-label={t('app.browserSettings')}
							title={t('app.browserSettings')}
							className="ref-right-icon-tab"
							onClick={onOpenBrowserSettings}
						>
							<IconSettings />
						</button>
					}
				/>
			</div>
			<div className="ref-right-panel-stage">
				<div className="ref-agent-plan-status-main ref-browser-sidebar-launcher-main">
					<div className="ref-browser-sidebar-launcher-icon" aria-hidden="true">
						<IconGlobe />
					</div>
					<div className="ref-agent-plan-status-title">{t('app.browserDetachedSidebarTitle')}</div>
					<p className="ref-agent-plan-status-body">{t('app.browserDetachedSidebarBody')}</p>
					<div className="ref-browser-sidebar-launcher-actions">
						<button
							type="button"
							className="ref-browser-error-btn"
							onClick={() => void openBrowserWindow()}
							disabled={!shell || opening}
						>
							{opening ? t('app.browserOpeningWindow') : t('app.browserOpenWindow')}
						</button>
						<button type="button" className="ref-browser-mini-btn" onClick={onOpenBrowserSettings}>
							{t('app.browserSettings')}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
});

export const AgentRightSidebar = memo(function AgentRightSidebar({
	open,
	view,
	hasAgentPlanSidebarContent,
	closeSidebar,
	openView,
	onOpenBrowserSettings,
	planPreviewTitle,
	planPreviewMarkdown,
	planDocumentMarkdown,
	planFileRelPath,
	planFilePath,
	agentPlanBuildModelId,
	setAgentPlanBuildModelId,
	awaitingReply,
	agentPlanEffectivePlan,
	onPlanBuild,
	planReviewIsBuilt,
	agentPlanTodoDoneCount,
	agentPlanTodos,
	onPlanAddTodo,
	planTodoDraftOpen,
	planTodoDraftInputRef,
	planTodoDraftText,
	setPlanTodoDraftText,
	onPlanAddTodoSubmit,
	onPlanAddTodoCancel,
	onPlanTodoToggle,
	agentFilePreview,
	openFileInTab,
	onAcceptAgentFilePreviewHunk,
	onRevertAgentFilePreviewHunk,
	agentFilePreviewBusyPatch,
	teamSession,
	onSelectTeamExpert: _onSelectTeamExpert,
	workspaceRoot,
	onOpenTeamAgentFile,
	revertedPaths,
	revertedChangeKeys,
	agentSession,
	currentThreadId,
	onSendAgentInput,
	onWaitAgent,
	onResumeAgent,
	onCloseAgent,
	onOpenAgentTranscript,
	onRefreshAgentSession,
	onSelectAgent,
	scmPaneBridge,
	aiChangesTurns,
	aiChangesActiveTurnId,
	aiChangesFocusPath,
	aiChangesFocusNonce,
	revertableSnapshotPaths,
	revertNotice,
	onDismissRevertNotice,
	turnReviewBusy,
	onKeepTurnEdits,
	onRevertTurnEdits,
	pluginTabPluginId,
	sessionModelLabel = null,
	sessionContextMeter = null,
	onResizeStart,
	onResizeReset,
}: AgentRightSidebarProps) {
	const { t } = useAppShellChromeCore();
	useEffect(() => {
		const openForgeChanges = (event: Event): void => {
			const target = (event as CustomEvent<{ target?: { sessionId?: string } }>).detail?.target;
			if (target?.sessionId && currentThreadId && target.sessionId !== currentThreadId) return;
			openView('git');
		};
		window.addEventListener(DSH_FORGE_OPEN_CHANGES_EVENT, openForgeChanges);
		return () => window.removeEventListener(DSH_FORGE_OPEN_CHANGES_EVENT, openForgeChanges);
	}, [currentThreadId, openView]);

	// info 插件 tab 面板数据源：无条件调用（hook 不能进分支），仅 view==='plugin-tab' 分支消费
	const pluginTabRegistrations = usePluginSlotRegistrations('sidebar.right.tab');
	// info 插件 tab 槽位上下文：当前线程 id / 工作区根目录由既有 props 组装，工作流 id 缺省 null
	const pluginTabContext = useMemo<PluginSlotContext>(
		() => ({ threadId: currentThreadId, workspaceRoot, activeWorkflowId: null, t }),
		[currentThreadId, workspaceRoot, t]
	);

	let content: ReactNode;

	if (view === 'ai-changes') {
		content = (
			<AgentAiChangesPanel
				turns={aiChangesTurns}
				activeTurnId={aiChangesActiveTurnId}
				focusPath={aiChangesFocusPath}
				focusNonce={aiChangesFocusNonce}
				headerTabs={
					<RightSidebarTabs
						t={t}
						hasPlan={hasAgentPlanSidebarContent}
						openView={openView}
						closeSidebar={closeSidebar}
					/>
				}
				revertableSnapshotPaths={revertableSnapshotPaths}
				revertNotice={revertNotice}
				onDismissRevertNotice={onDismissRevertNotice}
				busy={turnReviewBusy}
				onKeepFiles={(paths) => void onKeepTurnEdits(paths)}
				onRevertFiles={(paths) => void onRevertTurnEdits(paths)}
			/>
		);
	} else if (view === 'plan') {
		content = (
			<AgentRightSidebarPlanPanel
				hasAgentPlanSidebarContent={hasAgentPlanSidebarContent}
				closeSidebar={closeSidebar}
				openView={openView}
				planPreviewTitle={planPreviewTitle}
				planPreviewMarkdown={planPreviewMarkdown}
				planDocumentMarkdown={planDocumentMarkdown}
				planFileRelPath={planFileRelPath}
				planFilePath={planFilePath}
				agentPlanBuildModelId={agentPlanBuildModelId}
				setAgentPlanBuildModelId={setAgentPlanBuildModelId}
				awaitingReply={awaitingReply}
				agentPlanEffectivePlan={agentPlanEffectivePlan}
				onPlanBuild={onPlanBuild}
				planReviewIsBuilt={planReviewIsBuilt}
				agentPlanTodoDoneCount={agentPlanTodoDoneCount}
				agentPlanTodos={agentPlanTodos}
				onPlanAddTodo={onPlanAddTodo}
				planTodoDraftOpen={planTodoDraftOpen}
				planTodoDraftInputRef={planTodoDraftInputRef}
				planTodoDraftText={planTodoDraftText}
				setPlanTodoDraftText={setPlanTodoDraftText}
				onPlanAddTodoSubmit={onPlanAddTodoSubmit}
				onPlanAddTodoCancel={onPlanAddTodoCancel}
				onPlanTodoToggle={onPlanTodoToggle}
			/>
		);
	} else if (view === 'file') {
		content = (
			<AgentRightSidebarFilePanel
				hasAgentPlanSidebarContent={hasAgentPlanSidebarContent}
				closeSidebar={closeSidebar}
				openView={openView}
				agentFilePreview={agentFilePreview}
				openFileInTab={openFileInTab}
				workspaceRoot={workspaceRoot}
				onAcceptAgentFilePreviewHunk={onAcceptAgentFilePreviewHunk}
				onRevertAgentFilePreviewHunk={onRevertAgentFilePreviewHunk}
				agentFilePreviewBusyPatch={agentFilePreviewBusyPatch}
			/>
		);
	} else if (view === 'browser') {
		content = (
			<AgentRightSidebarBrowserLauncherPanel
				hasAgentPlanSidebarContent={hasAgentPlanSidebarContent}
				closeSidebar={closeSidebar}
				openView={openView}
				onOpenBrowserSettings={onOpenBrowserSettings}
			/>
		);
	} else if (view === 'agents') {
		content = (
			<AgentSessionPanel
				t={t}
				session={agentSession}
				threadId={currentThreadId}
				onClose={closeSidebar}
				workspaceRoot={workspaceRoot}
				onOpenAgentFile={onOpenTeamAgentFile}
				revertedPaths={revertedPaths}
				revertedChangeKeys={revertedChangeKeys}
				onSendAgentInput={onSendAgentInput}
				onWaitAgent={onWaitAgent}
				onResumeAgent={onResumeAgent}
				onCloseAgent={onCloseAgent}
				onOpenAgentTranscript={onOpenAgentTranscript}
				onRefreshAgentSession={onRefreshAgentSession}
				onSelectAgent={onSelectAgent}
			/>
		);
	} else if (view === 'jobs') {
		// info 收起时卸载面板，停止轮询与事件订阅
		content = open ? (
			<div className="ref-async-jobs-shell">
				{hasAgentPlanSidebarContent ? (
					<RightSidebarTabs
						t={t}
						hasPlan
						openView={openView}
						closeSidebar={closeSidebar}
						hideClose
					/>
				) : null}
				<AsyncJobsPanel onClose={closeSidebar} />
			</div>
		) : null;
	} else if (view === 'team') {
		const workflowItems = buildTeamWorkflowItems(teamSession);
		content = (
			<div className="ref-team-sidebar-shell">
				<button
					type="button"
					className="ref-team-sidebar-close"
					onClick={closeSidebar}
					aria-label={t('common.close')}
					title={t('common.close')}
				>
					<IconCloseSmall />
				</button>
				{workflowItems.length ? (
					<div className="ref-team-right-sidebar-layout">
						null
					</div>
				) : (
					<div className="ref-team-sidebar-empty">
						<div className="ref-agent-plan-status-main">
							<div className="ref-agent-plan-status-title">{t('composer.mode.team')}</div>
							<p className="ref-agent-plan-status-body">{t('settings.team.empty')}</p>
						</div>
					</div>
				)}
			</div>
		);
	} else if (view === 'session') {
		// info 会话总览：仅展开时挂载，收起后卸载以停止事件订阅与后台任务轮询
		content = open ? (
			<AgentSessionOverviewPanel
				t={t}
				threadId={currentThreadId}
				workspaceRoot={workspaceRoot}
				modelLabel={sessionModelLabel}
				contextMeter={sessionContextMeter}
				agentSession={agentSession}
				onSelectAgent={onSelectAgent}
				onOpenAgentsView={() => openView('agents')}
				onOpenJobsView={() => openView('jobs')}
				onClose={closeSidebar}
			/>
		) : null;
	} else if (view === 'plugin-tab') {
		// info 选中插件：优先取宿主传入的 pluginTabPluginId，未选中/找不到时回落首个注册项
		const selectedPluginTab =
			pluginTabRegistrations.find(
				(registration) => registration.pluginId === pluginTabPluginId,
			) ?? pluginTabRegistrations[0] ?? null;
		// info 插件 tab 面板：头部提示取选中注册项的 title，正文仅渲染选中插件贡献（收起时卸载）
		const pluginTabTitle = resolvePluginSlotTitle(selectedPluginTab?.meta) || t('settings.nav.plugins');
		const selectedPluginTabId = selectedPluginTab?.pluginId ?? null;
		/** 选中插件 tab 的 keyed 格键（官方 main 面板经 key 寻址） */
		const selectedPluginTabCellKey = selectedPluginTab?.cellKey ?? selectedPluginTab?.options?.key;
		/** 选中插件 tab 的条目过滤键（Outlet 按 entryId 优先、缺省回落 cellKey 过滤） */
		const selectedPluginTabEntryId = selectedPluginTab?.entryId ?? selectedPluginTab?.cellKey;
		content = open ? (
			<div className="ref-plugin-tab-shell">
				{/* info 左缘拖拽条：与主分隔条共用 rail 宽度状态，提供足够命中区域 */}
				{onResizeStart ? (
					<div
						className="ref-plugin-tab-resize-handle"
						role="separator"
						aria-orientation="vertical"
						aria-label={t('app.resizeRightAria')}
						title={t('app.resizeRightTitle')}
						onMouseDown={onResizeStart}
						onDoubleClick={onResizeReset}
					/>
				) : null}
				{/* info 关闭按钮：复用团队侧栏关闭按钮外观，关闭右栏 */}
				<button
					type="button"
					className="ref-team-sidebar-close ref-plugin-tab-close"
					onClick={closeSidebar}
					aria-label={t('common.close')}
					title={t('common.close')}
				>
					<IconCloseSmall />
				</button>
				{hasAgentPlanSidebarContent ? (
					<RightSidebarTabs
						t={t}
						hasPlan
						openView={openView}
						closeSidebar={closeSidebar}
						hideClose
					/>
				) : null}
				<div className="ref-plugin-tab-head" title={pluginTabTitle}>
					{pluginTabTitle}
				</div>
				<div className="ref-plugin-tab-body">
					{selectedPluginTabId ? (
						<PluginSlotOutlet
							slotId="sidebar.right.tab"
							context={pluginTabContext}
							pluginId={selectedPluginTabId}
							entryKey={selectedPluginTabCellKey}
							only={selectedPluginTabEntryId}
						/>
					) : null}
				</div>
			</div>
		) : null;
	} else {
		// info 源代码管理复用 editor 的 GitPane（同一份 scmPaneBridge 桥接 props，避免重复实现）；
		// open && view==='git' 条件渲染保持卸载语义（右栏收起时不空转订阅）
		content =
			open && view === 'git' ? (
				<div className="ref-agent-scm-pane">
					<EditorLeftSidebarGitPane {...scmPaneBridge} />
				</div>
			) : null;
	}

	return (
		<aside
			id="agent-right-sidebar"
			className={`ref-right ref-right--agent-layout ${open ? 'is-open' : 'is-collapsed'}`}
			aria-label={t('app.rightSidebar')}
			aria-hidden={!open}
		>
			{content}
		</aside>
	);
});
