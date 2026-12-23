import {
	memo,
	type ComponentProps,
	type Dispatch,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	type SetStateAction,
} from 'react';
import { AgentLeftSidebar, type AgentLeftSidebarProps } from '../../../../../../agent-chat/src/components/sidebar/AgentLeftSidebar';
import { AgentRightSidebar } from '../../../../../../agent-chat/src/components/sidebar/AgentRightSidebar';
import { AgentChatPanel, type AgentChatPanelProps } from '../../../../../../agent-chat/src/components/panel/AgentChatPanel';
import { DevProfiler } from '../../../../../../agent-chat/src/components/common/devProfiler';
import { EditorLeftSidebar } from '../../../../../../agent-chat/src/components/sidebar/EditorLeftSidebar';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';
import type { ComposerMode } from '../../../../../../agent-chat/src/components/menus/ComposerPlusMenu';
import { EditorChatRail } from '../../../../../../agent-chat/src/components/shell/EditorChatRail';
import { DshOnScreenSessionBridge } from '../../extensions/dshRuntime/DshOnScreenSessionBridge';
import type { ShellLayoutMode } from '../../../../../../agent-chat/src/components/shell/shellLayoutStorage';

export type ShellLeftRailGroupProps = {
	layoutMode: ShellLayoutMode;
	leftSidebarOpen: boolean;
	t: TFunction;
	beginResizeLeft: (e: React.MouseEvent) => void;
	resetRailWidths: () => void;
	agentLeftSidebarProps: AgentLeftSidebarProps;
	editorLeftSidebarProps: ComponentProps<typeof EditorLeftSidebar>;
};

/**
 * 左侧栏 + 左分隔条；display:contents 使子节点仍参与 ref-body 的 grid 布局。
 * memo：流式输出时 agentLeftSidebarProps 通常不变，可跳过左侧整栏 reconcile。
 */
export const ShellLeftRailGroup = memo(function ShellLeftRailGroup({
	layoutMode,
	leftSidebarOpen,
	t,
	beginResizeLeft,
	resetRailWidths,
	agentLeftSidebarProps,
	editorLeftSidebarProps,
}: ShellLeftRailGroupProps) {
	return (
		<div className="ref-shell-left-rail-group" style={{ display: 'contents' }}>
			<aside
				className={`ref-left ${leftSidebarOpen ? '' : 'is-collapsed'} ${
					layoutMode === 'editor' ? 'ref-left--editor-embedded' : 'ref-left--agent-layout'
				}`}
				aria-label={t('app.projectAndAgent')}
			>
				{layoutMode === 'agent' ? (
					<AgentLeftSidebar {...agentLeftSidebarProps} />
				) : (
					<EditorLeftSidebar {...editorLeftSidebarProps} />
				)}
			</aside>

			<div
				className={`ref-resize-handle ${leftSidebarOpen ? '' : 'is-collapsed'}`}
				role="separator"
				aria-orientation="vertical"
				aria-label={t('app.resizeLeftAria')}
				title={t('app.resizeLeftTitle')}
				onMouseDown={leftSidebarOpen ? beginResizeLeft : undefined}
				onDoubleClick={resetRailWidths}
			/>
		</div>
	);
});

export type ShellCenterRightGroupProps = {
	layoutMode: ShellLayoutMode;
	agentRightSidebarOpen: boolean;
	t: TFunction;
	/** 中间主栏：Agent 为 AgentAgentCenterColumn，Editor 为 Suspense+EditorMainPanel（由父组件懒加载） */
	centerMain: ReactNode;
	hasConversation: boolean;
	onPlanNewIdea: (e: KeyboardEvent) => void;
	agentChatPanelProps: Omit<AgentChatPanelProps, 'layout'>;
	agentRightSidebarProps: ComponentProps<typeof AgentRightSidebar>;
	beginResizeRight: (e: React.MouseEvent) => void;
	resetRailWidths: () => void;
	threadsChrono: ThreadInfo[];
	currentId: string | null;
	onSelectThread: (id: string, threadListWorkspace?: string | null) => void | Promise<void>;
	confirmDeleteId: string | null;
	onDeleteThread: (e: React.MouseEvent, id: string, threadListWorkspace?: string | null) => void | Promise<void>;
	editorThreadHistoryOpen: boolean;
	setEditorThreadHistoryOpen: Dispatch<SetStateAction<boolean>>;
	editorChatMoreOpen: boolean;
	setEditorChatMoreOpen: Dispatch<SetStateAction<boolean>>;
	editorHistoryMenuRef: RefObject<HTMLDivElement | null>;
	editorMoreMenuRef: RefObject<HTMLDivElement | null>;
	threadSearch: string;
	setThreadSearch: Dispatch<SetStateAction<string>>;
	todayThreads: ThreadInfo[];
	archivedThreads: ThreadInfo[];
	renderThreadItem: (th: ThreadInfo, threadListWorkspace?: string | null) => ReactNode;
	setComposerModePersist: (mode: ComposerMode) => void;
	onNewThread: () => void | Promise<void>;
	/** 打开编辑器终端面板并切到终端页（与顶部终端入口共用同一会话） */
	openEditorTerminal: () => void;
	/** 打开后台任务抽屉（编辑器对话栏更多菜单入口） */
	openAsyncJobsDrawer: (jobId?: string | null, threadId?: string | null) => void;
	handleCloseEditorChatMore: () => void;
	handleOpenSettingsGeneral: () => void;
};

/**
 * 中间主栏 + 右分隔条 + 右侧栏；display:contents 保持五列 grid。
 * 与左侧解耦：仅此处随消息流式、diff 等高频 props 变化而重渲。
 */
export const ShellCenterRightGroup = memo(function ShellCenterRightGroup({
	layoutMode,
	agentRightSidebarOpen,
	t,
	centerMain,
	hasConversation,
	onPlanNewIdea,
	agentChatPanelProps,
	agentRightSidebarProps,
	beginResizeRight,
	resetRailWidths,
	threadsChrono,
	currentId,
	onSelectThread,
	confirmDeleteId,
	onDeleteThread,
	editorThreadHistoryOpen,
	setEditorThreadHistoryOpen,
	editorChatMoreOpen,
	setEditorChatMoreOpen,
	editorHistoryMenuRef,
	editorMoreMenuRef,
	threadSearch,
	setThreadSearch,
	todayThreads,
	archivedThreads,
	renderThreadItem,
	setComposerModePersist,
	onNewThread,
	openEditorTerminal,
	openAsyncJobsDrawer,
	handleCloseEditorChatMore,
	handleOpenSettingsGeneral,
}: ShellCenterRightGroupProps) {
	return (
		<div className="ref-shell-center-right-group" style={{ display: 'contents' }}>
			{/* info 同步 app-cast 预览所需在屏会话快照（切换会话/卸载时自动更新） */}
			<DshOnScreenSessionBridge sessionId={currentId} />
			{centerMain}

			<div
				className={`ref-resize-handle ${
					layoutMode === 'agent' && !agentRightSidebarOpen ? 'is-collapsed' : ''
				}`}
				role="separator"
				aria-orientation="vertical"
				aria-label={t('app.resizeRightAria')}
				title={t('app.resizeRightTitle')}
				onMouseDown={layoutMode === 'agent' && !agentRightSidebarOpen ? undefined : beginResizeRight}
				onDoubleClick={resetRailWidths}
			/>

			{layoutMode === 'agent' ? (
				<AgentRightSidebar
					{...agentRightSidebarProps}
					onResizeStart={beginResizeRight}
					onResizeReset={resetRailWidths}
				/>
			) : (
				<aside
					className={`ref-right ref-right--editor-chat ref-right--editor-shell ${hasConversation ? 'ref-right--editor-chat--active' : ''}`}
					aria-label={t('app.editorAgentChatRail')}
					onKeyDown={onPlanNewIdea}
				>
					<div className="ref-editor-chat-panel">
						<EditorChatRail
							t={t}
							threadsChrono={threadsChrono}
							currentId={currentId}
							confirmDeleteId={confirmDeleteId}
							onSelectThread={(id) => {
								setEditorThreadHistoryOpen(false);
								void onSelectThread(id);
							}}
							onDeleteThread={onDeleteThread}
							onNewThread={onNewThread}
							historyOpen={editorThreadHistoryOpen}
							setHistoryOpen={(updater) => setEditorThreadHistoryOpen(updater)}
							moreOpen={editorChatMoreOpen}
							setMoreOpen={(updater) => setEditorChatMoreOpen(updater)}
							historyMenuRef={editorHistoryMenuRef}
							moreMenuRef={editorMoreMenuRef}
							threadSearch={threadSearch}
							onThreadSearchChange={setThreadSearch}
							todayThreads={todayThreads}
							archivedThreads={archivedThreads}
							renderThreadItem={renderThreadItem}
							moreMenuItems={[
								{
									key: 'plan',
									label: t('app.planNewIdea'),
									onSelect: () => {
										setComposerModePersist('plan');
										void onNewThread();
									},
								},
								{
									key: 'terminal',
									label: t('app.quickTerminal'),
									onSelect: openEditorTerminal,
								},
								{
									key: 'asyncJobs',
									label: t('agent.asyncJobs.title'),
									onSelect: () => openAsyncJobsDrawer(),
								},
								{
									key: 'settings',
									label: t('app.settings'),
									onSelect: () => {
										handleCloseEditorChatMore();
										handleOpenSettingsGeneral();
									},
								},
							]}
						/>
						<DevProfiler id="AgentChatPanel[editor-rail]">
							<AgentChatPanel layout="editor-rail" {...agentChatPanelProps} />
						</DevProfiler>
					</div>
				</aside>
			)}
		</div>
	);
});
