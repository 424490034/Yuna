import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { ShellLayoutMode } from '../components/shell/shellLayoutStorage';
import type { TFunction } from '../i18n';

export type AgentRightSidebarView =
	| 'git'
	| 'plan'
	| 'file'
	| 'team'
	| 'browser'
	| 'agents'
	| 'ai-changes'
	| 'jobs';

export type UseTeamSessionActionsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	currentId: string | null;
	layoutMode: ShellLayoutMode;
	setSelectedTask: (threadId: string, taskId: string) => void;
	markTeamPlanProposalDecided: (
		threadId: string,
		proposalId: string,
		approved: boolean
	) => void;
	/** 审批打空自愈：拉取主进程最新团队快照并按漂移检测刷新本地会话 */
	syncTeamSessionSnapshot: (threadId: string) => Promise<void>;
	showTransientToast: (ok: boolean, text: string) => void;
	t: TFunction;
	setAgentRightSidebarView: Dispatch<SetStateAction<AgentRightSidebarView>>;
	setAgentRightSidebarOpen: Dispatch<SetStateAction<boolean>>;
};

export type UseTeamSessionActionsResult = {
	onSelectTeamTask: (taskId: string) => void;
	onTeamPlanApprove: (proposalId: string, feedback?: string) => void;
	onTeamPlanReject: (proposalId: string, feedback?: string) => void;
};

/**
 * Team 会话相关的右侧栏交互回调：选中任务 / 通过 / 拒绝 plan 提案。
 *
 * 行为与 App.tsx 完全一致：
 *  - 选中任务时把右侧栏切到 'team' view，agent 布局下顺带把侧栏打开；
 *  - 通过 / 拒绝调用同一个 `team:planApprovalRespond` IPC，并先本地标记已决议；
 *  - 响应 proposal-not-pending（陈旧审批卡，如恢复后提案已超时修订）时拉取最新
 *    快照自愈刷新本地会话，并提示用户基于新方案重新操作。
 */
export function useTeamSessionActions(
	params: UseTeamSessionActionsParams
): UseTeamSessionActionsResult {
	const {
		shell,
		currentId,
		layoutMode,
		setSelectedTask,
		markTeamPlanProposalDecided,
		syncTeamSessionSnapshot,
		showTransientToast,
		t,
		setAgentRightSidebarView,
		setAgentRightSidebarOpen,
	} = params;

	const onSelectTeamTask = useCallback(
		(taskId: string) => {
			if (!currentId) {
				return;
			}
			setSelectedTask(currentId, taskId);
			setAgentRightSidebarView('team');
			if (layoutMode === 'agent') {
				setAgentRightSidebarOpen(true);
			}
		},
		[currentId, setSelectedTask, layoutMode, setAgentRightSidebarView, setAgentRightSidebarOpen]
	);

	// info 响应校验：not-pending（陈旧提案卡）时自愈刷新，返回是否需要提示用户重试
	const respondPlanApproval = useCallback(
		async (proposalId: string, approved: boolean, feedback?: string): Promise<void> => {
			if (!currentId || !shell) return;
			const result = (await shell.invoke('team:planApprovalRespond', {
				proposalId,
				approved,
				feedbackText: feedback,
			})) as { ok?: boolean; error?: string };
			if (result?.ok) {
				return;
			}
			// info 提案已不挂起（恢复后超时修订出 newer 提案/会话已终止）：拉最新快照刷新陈旧审批卡
			if (result?.error === 'proposal-not-pending') {
				await syncTeamSessionSnapshot(currentId);
				showTransientToast(
					false,
					t('team.plan.proposalStale')
				);
			}
		},
		[currentId, shell, syncTeamSessionSnapshot, showTransientToast, t]
	);

	const onTeamPlanApprove = useCallback(
		(proposalId: string, feedback?: string) => {
			if (!currentId || !shell) return;
			markTeamPlanProposalDecided(currentId, proposalId, true);
			void respondPlanApproval(proposalId, true, feedback);
		},
		[currentId, shell, markTeamPlanProposalDecided, respondPlanApproval]
	);

	const onTeamPlanReject = useCallback(
		(proposalId: string, feedback?: string) => {
			if (!currentId || !shell) return;
			markTeamPlanProposalDecided(currentId, proposalId, false);
			void respondPlanApproval(proposalId, false, feedback);
		},
		[currentId, shell, markTeamPlanProposalDecided, respondPlanApproval]
	);

	return { onSelectTeamTask, onTeamPlanApprove, onTeamPlanReject };
}
