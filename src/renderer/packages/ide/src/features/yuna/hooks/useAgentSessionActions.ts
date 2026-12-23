import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { TFunction } from '../../../../../agent-chat/src/i18n';
import type { ChatMessage } from '../../../../../agent-chat/src/types/threadTypes';
import type { AgentRightSidebarView } from '../../../../../agent-chat/src/hooks/useTeamSessionActions';
import type { AgentSessionState } from '../../../../../agent-chat/src/hooks/useAgentSession';
import type {
	AgentSessionSnapshot,
	AgentUserInputSubmission,
} from '../../../../../agent-chat/src/types/agentSessionTypes';

export type UseAgentSessionActionsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	currentId: string | null;
	currentIdRef: MutableRefObject<string | null>;
	t: TFunction;
	agentRightSidebarOpen: boolean;
	agentRightSidebarView: AgentRightSidebarView;
	setSelectedAgent: (threadId: string, agentId: string | null, scopeAgentIds?: string[]) => void;
	getAgentSession: (threadId: string | null) => AgentSessionState | null;
	restoreAgentSession: (
		threadId: string,
		snapshot: AgentSessionSnapshot | null | undefined
	) => void;
	setAgentRightSidebarView: Dispatch<SetStateAction<AgentRightSidebarView>>;
	setAgentRightSidebarOpen: Dispatch<SetStateAction<boolean>>;
	setCurrentId: Dispatch<SetStateAction<string | null>>;
	loadMessages: (
		id: string,
		onLoad?: (
			msgs: ChatMessage[],
			threadId: string,
			extra?: { teamSession?: unknown; agentSession?: unknown }
		) => void
	) => Promise<unknown>;
	onMessagesLoaded: (
		msgs: ChatMessage[],
		threadId: string,
		extra?: { teamSession?: unknown; agentSession?: unknown }
	) => void;
	showTransientToast: (success: boolean, message: string) => void;
};

export type UseAgentSessionActionsResult = {
	onSelectAgentSession: (agentId: string | null, scopeAgentIds?: string[]) => void;
	onSendAgentInput: (agentId: string, message: string, interrupt: boolean) => Promise<boolean>;
	onSubmitAgentUserInput: (
		requestId: string,
		submission: AgentUserInputSubmission
	) => Promise<boolean>;
	onWaitAgent: (agentId: string) => Promise<boolean>;
	onResumeAgent: (agentId: string) => Promise<boolean>;
	onCloseAgent: (agentId: string) => Promise<boolean>;
	onOpenAgentTranscript: (absPath: string) => void;
	/** 主动拉取指定线程的子 agent 会话快照（抽屉打开时刷新，覆盖后台收尾晚于主轮的场景） */
	onRefreshAgentSession: (threadId: string) => Promise<void>;
	onSubAgentToastClick: (threadId: string, agentId: string) => Promise<void>;
};

/**
 * Agent 子会话面板的 7 个交互回调（选 / 发消息 / 提交问询 / 等 / 续 / 关 / 打开 transcript / toast 跳转）。
 *
 * 行为与原 App.tsx 完全一致：
 *  - 所有 IPC 失败都通过 `showTransientToast(false, ...)` 反馈，不阻塞 UI；
 *  - `onSubAgentToastClick` 收到非当前线程的 toast 时切换线程并 reload；
 *  - `onWaitAgent` 固定 30s 超时，区分超时与完成两种 toast 文案。
 */
export function useAgentSessionActions(
	params: UseAgentSessionActionsParams
): UseAgentSessionActionsResult {
	const {
		shell,
		currentId,
		currentIdRef,
		t,
		agentRightSidebarOpen,
		agentRightSidebarView,
		setSelectedAgent,
		getAgentSession,
		restoreAgentSession,
		setAgentRightSidebarView,
		setAgentRightSidebarOpen,
		setCurrentId,
		loadMessages,
		onMessagesLoaded,
		showTransientToast,
	} = params;

	const onSelectAgentSession = useCallback(
		(agentId: string | null, scopeAgentIds?: string[]) => {
			if (!currentId) {
				return;
			}
			if (!agentId) {
				// info 关闭详情时同步清空导航作用域，避免下次打开沿用旧分组
				setSelectedAgent(currentId, null);
				if (agentRightSidebarView === 'agents') {
					setAgentRightSidebarOpen(false);
				}
				return;
			}
			const selectedAgentId = getAgentSession(currentId)?.selectedAgentId ?? null;
			if (
				agentRightSidebarOpen &&
				agentRightSidebarView === 'agents' &&
				selectedAgentId === agentId
			) {
				// info 再次点击同一张卡片视为关闭详情，同时清空导航作用域
				setSelectedAgent(currentId, null);
				setAgentRightSidebarOpen(false);
				return;
			}
			setSelectedAgent(currentId, agentId, scopeAgentIds);
			setAgentRightSidebarView('agents');
			setAgentRightSidebarOpen(true);
		},
		[
			currentId,
			agentRightSidebarOpen,
			agentRightSidebarView,
			getAgentSession,
			setSelectedAgent,
			setAgentRightSidebarView,
			setAgentRightSidebarOpen,
		]
	);

	const onSendAgentInput = useCallback(
		async (agentId: string, message: string, interrupt: boolean) => {
			if (!currentId || !shell) {
				return false;
			}
			const result = (await shell.invoke('agent:sendInput', {
				threadId: currentId,
				agentId,
				message,
				interrupt,
			})) as { ok?: boolean; error?: string; code?: string; message?: string };
			if (!result?.ok) {
				showTransientToast(
					false,
					result?.error || result?.message || result?.code || t('app.chatSendFailed'),
				);
				return false;
			}
			// info 发送成功保持当前卡片分组作用域，避免详情导航回弹到整会话
			const scopeAgentIds = getAgentSession(currentId)?.navScopeAgentIds ?? undefined;
			setSelectedAgent(currentId, agentId, scopeAgentIds);
			showTransientToast(true, t('agent.session.sentToast'));
			return true;
		},
		[currentId, shell, showTransientToast, t, setSelectedAgent, getAgentSession]
	);

	const onSubmitAgentUserInput = useCallback(
		async (requestId: string, submission: AgentUserInputSubmission): Promise<boolean> => {
			if (!currentId || !shell) {
				return false;
			}
			const result = (await shell.invoke('agent:userInputRespond', {
				requestId,
				data: submission.data,
				...(submission.optionNotes?.length
					? { optionNotes: submission.optionNotes }
					: {}),
				...(submission.aborted ? { aborted: true } : {}),
			})) as { ok?: boolean; error?: string; code?: string; message?: string };
			if (!result?.ok) {
				showTransientToast(
					false,
					result?.error || result?.message || result?.code || t('app.chatSendFailed'),
				);
				// info 提交失败返回 false：待答交互据此保留可答状态，不误判已关闭
				return false;
			}
			showTransientToast(true, t('agent.userInput.submittedToast'));
			return true;
		},
		[currentId, shell, showTransientToast, t]
	);

	const onWaitAgent = useCallback(
		async (agentId: string) => {
			if (!currentId || !shell) {
				return false;
			}
			const result = (await shell.invoke('agent:wait', {
				threadId: currentId,
				agentIds: [agentId],
				timeoutMs: 30000,
			})) as {
				ok?: boolean;
				timedOut?: boolean;
				statuses?: Record<string, { status: string }>;
			};
			if (!result?.ok) {
				showTransientToast(false, t('agent.session.waitFailed'));
				return false;
			}
			const status = result.statuses?.[agentId]?.status ?? 'running';
			showTransientToast(
				true,
				result.timedOut
					? t('agent.session.waitTimedOut')
					: t('agent.session.waitDone', { status })
			);
			return true;
		},
		[currentId, shell, showTransientToast, t]
	);

	const onResumeAgent = useCallback(
		async (agentId: string) => {
			if (!currentId || !shell) {
				return false;
			}
			const result = (await shell.invoke('agent:resume', {
				threadId: currentId,
				agentId,
			})) as {
				ok?: boolean;
				error?: string;
				runningTurnActive?: boolean;
				/** true=子任务恢复不适用（避免幽灵态），指引走 Agent 的 resume_agent 重派 */
				subagentResumeHint?: boolean;
			};
			if (!result?.ok) {
				showTransientToast(false, result?.error || t('agent.session.resumeFailed'));
				return false;
			}
			// info 子任务恢复：明确指引 resume_agent 重派（面板重置态对子任务无意义）
			if (result.subagentResumeHint) {
				showTransientToast(true, t('agent.session.resumeSubagentHint'));
				return true;
			}
			// info 无运行中轮次时明确提示（resume 仅重置面板态，续跑需重发消息）
			showTransientToast(
				true,
				result.runningTurnActive
					? t('agent.session.resumeDone')
					: t('agent.session.resumePanelOnly')
			);
			return true;
		},
		[currentId, shell, showTransientToast, t]
	);

	const onCloseAgent = useCallback(
		async (agentId: string) => {
			if (!currentId || !shell) {
				return false;
			}
			const result = (await shell.invoke('agent:close', {
				threadId: currentId,
				agentId,
			})) as { ok?: boolean; error?: string };
			if (!result?.ok) {
				showTransientToast(false, result?.error || t('agent.session.closeFailed'));
				return false;
			}
			showTransientToast(true, t('agent.session.closeDone'));
			return true;
		},
		[currentId, shell, showTransientToast, t]
	);

	const onOpenAgentTranscript = useCallback(
		(absPath: string) => {
			if (!shell || !absPath.trim()) {
				return;
			}
			void shell.invoke('shell:openDefault', absPath.trim());
		},
		[shell]
	);

	// info 主动拉取会话快照并 restore（抽屉打开时刷新，覆盖后台收尾晚于主轮推送的场景）
	const onRefreshAgentSession = useCallback(
		async (threadId: string) => {
			if (!shell || !threadId || !restoreAgentSession) {
				return;
			}
			const result = (await shell.invoke('agent:getSession', threadId)) as
				| { ok: true; session?: AgentSessionSnapshot | null }
				| { ok: false };
			if (result.ok) {
				restoreAgentSession(threadId, result.session ?? null);
			}
		},
		[shell, restoreAgentSession]
	);

	const onSubAgentToastClick = useCallback(
		async (threadId: string, agentId: string) => {
			if (!shell) {
				return;
			}
			if (threadId !== currentIdRef.current) {
				await shell.invoke('threads:select', threadId);
				setCurrentId(threadId);
				await loadMessages(threadId, onMessagesLoaded);
			}
			// info toast 跳转无卡片分组上下文，导航退化为仅展示被点击的 agent
			setSelectedAgent(threadId, agentId, [agentId]);
			setAgentRightSidebarView('agents');
			setAgentRightSidebarOpen(true);
		},
		[
			shell,
			loadMessages,
			onMessagesLoaded,
			setSelectedAgent,
			currentIdRef,
			setCurrentId,
			setAgentRightSidebarView,
			setAgentRightSidebarOpen,
		]
	);

	return {
		onSelectAgentSession,
		onSendAgentInput,
		onSubmitAgentUserInput,
		onWaitAgent,
		onResumeAgent,
		onCloseAgent,
		onOpenAgentTranscript,
		onRefreshAgentSession,
		onSubAgentToastClick,
	};
}
