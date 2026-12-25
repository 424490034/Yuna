import { createEmptyLiveAgentBlocks } from '../../../../../agent-chat/src/utils/liveAgentBlocks';
import {
	buildTeamConversationTimeline,
	normalizeTeamLeaderText,
	shouldHideTeamPlanProposalSummary,
} from '../../../../../agent-chat/src/utils/teamChatTimeline';
import type { TeamPlanProposalState, TeamSessionState } from '../../../../../agent-chat/src/hooks/teamSessionTypes';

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

/** 构造测试计划提案 */
function buildProposal(summary: string): TeamPlanProposalState {
	return {
		proposalId: 'proposal-1',
		summary,
		tasks: [],
		awaitingApproval: true,
	};
}

describe('teamChatTimeline', () => {
	it('lead 开场消息保持在任务卡之前，更新的 lead 回复尾随在卡片之后', () => {
		const session = buildSession({
			tasks: [
				{
					id: 'task-1',
					expertId: 'frontend',
					expertName: 'Frontend',
					roleType: 'frontend',
					description: 'Inspect chat timeline rendering',
					status: 'pending',
					dependencies: [],
					acceptanceCriteria: [],
					logs: [],
				},
			],
			leaderMessage: '我已经拿到结果，接下来给你汇总。',
			leaderWorkflow: {
				taskId: 'team-lead',
				expertId: 'lead',
				expertName: 'Leader',
				roleType: 'team_lead',
				roleKind: 'lead',
				streaming: '',
				streamingThinking: '',
				liveBlocks: createEmptyLiveAgentBlocks(),
				messages: [{ role: 'assistant', content: '我先安排前端同学检查聊天区时间线。' }],
				lastTurnUsage: null,
				awaitingReply: false,
				lastUpdatedAt: 0,
			},
			timelineEntries: [
				{ id: 'leader-1', kind: 'leader_message', content: '我先安排前端同学检查聊天区时间线。' },
				{ id: 'task-1', kind: 'task_card', taskId: 'task-1' },
			],
		});

		const timeline = buildTeamConversationTimeline(session, [{ role: 'user', content: '修一下 team 时间线' }]);

		expect(timeline.entries.map((entry) => entry.kind)).toEqual(['leader_message', 'task_card']);
		expect(timeline.currentLeaderMessage).toBe('我已经拿到结果，接下来给你汇总。');
	});

	it('最终 assistant 消息已展示同内容时隐藏重复的 lead 终局摘要', () => {
		const session = buildSession({
			phase: 'delivering',
			leaderMessage: '请先明确目标范围，再继续 team 分派。',
			leaderWorkflow: {
				taskId: 'team-lead',
				expertId: 'lead',
				expertName: 'Leader',
				roleType: 'team_lead',
				roleKind: 'lead',
				streaming: '',
				streamingThinking: '',
				liveBlocks: createEmptyLiveAgentBlocks(),
				messages: [{ role: 'assistant', content: '请先明确目标范围，再继续 team 分派。' }],
				lastTurnUsage: null,
				awaitingReply: false,
				lastUpdatedAt: 0,
			},
			timelineEntries: [
				{ id: 'leader-1', kind: 'leader_message', content: '请先明确目标范围，再继续 team 分派。' },
			],
		});

		const timeline = buildTeamConversationTimeline(session, [
			{ role: 'user', content: '优化一下项目' },
			{ role: 'assistant', content: '请先明确目标范围，再继续 team 分派。' },
		]);

		expect(timeline.entries).toEqual([]);
		expect(timeline.currentLeaderMessage).toBe('');
	});

	it('规范化提案摘要并在 lead 文本已展示同内容时隐藏', () => {
		const seenLeaderTexts = new Set(['请先明确你想优化的是性能、代码质量还是用户体验。']);

		expect(
			shouldHideTeamPlanProposalSummary(
				buildProposal('请先明确你想优化的是性能、代码质量还是用户体验。'),
				seenLeaderTexts
			)
		).toBe(true);
		expect(normalizeTeamLeaderText('请先明确你想优化的是性能、代码质量还是用户体验。')).toBe(
			'请先明确你想优化的是性能、代码质量还是用户体验。'
		);
	});

	it('计划审批前保留评审卡片且不出现待执行角色卡片', () => {
		const session = buildSession({
			planProposal: {
				proposalId: 'proposal-1',
				summary: '我先拆 3 个专家方向。',
				tasks: [
					{
						expert: 'game_designer',
						expertName: 'Game Designer',
						roleType: 'custom',
						task: '设计 3 个高话题玩法方向',
						acceptanceCriteria: ['给出 3 个方案'],
					},
				],
				preflightSummary: '当前信息足够推进。',
				preflightVerdict: 'ok',
				awaitingApproval: true,
			},
			timelineEntries: [{ id: 'proposal-1', kind: 'plan_proposal', proposalId: 'proposal-1' }],
		});

		const timeline = buildTeamConversationTimeline(session, [{ role: 'user', content: '做个爆款游戏' }]);

		expect(timeline.entries.map((entry) => entry.kind)).toEqual(['plan_proposal']);
	});

	it('用户批准计划后展示待执行角色卡片', () => {
		const session = buildSession({
			planProposal: {
				proposalId: 'proposal-1',
				summary: '我先拆 3 个专家方向。',
				tasks: [
					{
						expert: 'game_designer',
						expertName: 'Game Designer',
						roleType: 'custom',
						task: '设计 3 个高话题玩法方向',
						acceptanceCriteria: ['给出 3 个方案'],
					},
				],
				awaitingApproval: false,
				decision: 'approved',
			},
			timelineEntries: [{ id: 'proposal-1', kind: 'plan_proposal', proposalId: 'proposal-1' }],
		});

		const timeline = buildTeamConversationTimeline(session, [{ role: 'user', content: '做个爆款游戏' }]);

		expect(timeline.entries.map((entry) => entry.kind)).toEqual(['plan_proposal', 'task_card']);
	});
});
