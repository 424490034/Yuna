import { createEmptyLiveAgentBlocks } from '../../../../../agent-chat/src/utils/liveAgentBlocks';
import { buildTeamWorkflowItems } from '../../../../../agent-chat/src/utils/teamWorkflowItems';
import type { TeamSessionState } from '../../../../../agent-chat/src/hooks/teamSessionTypes';

/** 构造测试会话（缺省字段兜底） */
function buildSession(overrides: Partial<TeamSessionState> = {}): TeamSessionState {
	return {
		phase: 'planning',
		tasks: [],
		originalUserRequest: '',
		leaderMessage: '',
		leaderWorkflow: null,
		planSummary: '',
		finalSummary: '',
		reviewSummary: '',
		reviewVerdict: null,
		preflightSummary: '',
		preflightVerdict: null,
		planProposal: null,
		planRevisions: [],
		pendingQuestion: null,
		pendingQuestionRequestId: null,
		pendingUserInput: null,
		selectedTaskId: null,
		reviewerTaskId: null,
		roleWorkflowByTaskId: {},
		timelineEntries: [],
		updatedAt: 0,
		...overrides,
	};
}

describe('buildTeamWorkflowItems', () => {
	it('仅凭评审摘要文本不合成评审角色卡片', () => {
		const items = buildTeamWorkflowItems(
			buildSession({
				tasks: [
					{
						id: 'task-1',
						expertId: 'frontend',
						expertAssignmentKey: 'frontend',
						expertName: 'Frontend',
						roleType: 'frontend',
						description: 'Inspect the chat area',
						status: 'completed',
						dependencies: [],
						acceptanceCriteria: [],
						logs: [],
					},
				],
				reviewSummary: 'All tasks completed successfully.',
				reviewVerdict: 'approved',
				preflightSummary: 'The request looked actionable.',
				preflightVerdict: 'ok',
			})
		);

		expect(items.map((item) => item.roleKind)).toEqual(['specialist']);
	});

	it('存在真实评审工作流时保留评审角色卡片', () => {
		const items = buildTeamWorkflowItems(
			buildSession({
				tasks: [
					{
						id: 'task-1',
						expertId: 'frontend',
						expertAssignmentKey: 'frontend',
						expertName: 'Frontend',
						roleType: 'frontend',
						description: 'Inspect the chat area',
						status: 'completed',
						dependencies: [],
						acceptanceCriteria: [],
						logs: [],
					},
				],
				reviewerTaskId: 'reviewer-reviewer',
				reviewSummary: 'Approved after checking the result.',
				reviewVerdict: 'approved',
				roleWorkflowByTaskId: {
					'reviewer-reviewer': {
						taskId: 'reviewer-reviewer',
						expertId: 'reviewer',
						expertName: 'Reviewer',
						roleType: 'reviewer',
						roleKind: 'reviewer',
						streaming: '',
						streamingThinking: '',
						liveBlocks: createEmptyLiveAgentBlocks(),
						messages: [],
						lastTurnUsage: null,
						awaitingReply: false,
						lastUpdatedAt: 0,
					},
				},
			})
		);

		expect(items.map((item) => item.roleKind)).toEqual(['specialist', 'reviewer']);
	});
});
