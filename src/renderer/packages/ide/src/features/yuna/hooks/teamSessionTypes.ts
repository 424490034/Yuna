import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatMessage } from '../types/threadTypes';
import type { ChatStreamPayload, TeamRoleScope, TurnTokenUsage } from '../types/ipcTypes';
import type { AgentUserInputRequest } from '../types/agentSessionTypes';
import { fieldQuestions } from '../../../../../../../shared/ide/askForm/data';
import {
	applyLiveAgentChatPayload,
	createEmptyLiveAgentBlocks,
	type LiveAgentBlocksState,
} from '../utils/liveAgentBlocks';
import { extractAssistantTextForDisplay } from '../utils/agentStructuredMessage';
import { buildReplayedLiveRole } from '../utils/liveTurnReplay';
import type { LiveTurnSnapshot } from '../../../../../../../shared/ide/liveTurn';
import { useI18nOptional } from '../i18n';
import type { PlanQuestion } from '../utils/planParser';
import { extractTeamLeadNarrative } from '../utils/teamWorkflowText';

// 团队会话的类型定义（旧 Team UI 用；v2 数据面已关闭）
export type TeamSessionPhase =
	| 'researching'
	| 'planning'
	| 'preflight'
	| 'proposing'
	| 'executing'
	| 'reviewing'
	| 'synthesizing'
	| 'delivering'
	| 'cancelled';

export type TeamPlanProposedTask = {
	expert: string;
	expertName: string;
	roleType: TeamRoleType;
	task: string;
	dependencies?: string[];
	acceptanceCriteria?: string[];
};

export type TeamPlanRevisedTask = TeamPlanProposedTask & {
	id: string;
	expertId: string;
	expertAssignmentKey?: string;
};

export type TeamPlanProposalState = {
	proposalId: string;
	summary: string;
	tasks: TeamPlanProposedTask[];
	preflightSummary?: string;
	preflightVerdict?: 'ok' | 'needs_clarification';
	/** true while awaiting user approval; false after decision */
	awaitingApproval: boolean;
	decision?: 'approved' | 'rejected';
};

export type TeamPlanRevisionState = {
	revisionId: string;
	summary: string;
	reason: string;
	tasks: TeamPlanRevisedTask[];
	addedTaskIds: string[];
	removedTaskIds: string[];
	keptTaskIds: string[];
};

export type TeamTaskStatus = 'pending' | 'blocked' | 'in_progress' | 'completed' | 'failed' | 'revision';
export type TeamRoleType = 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
export type TeamTimelineEntry =
	| {
			id: string;
			kind: 'leader_message';
			content: string;
	  }
	| {
			id: string;
			kind: 'plan_proposal';
			proposalId: string;
	  }
	| {
			id: string;
			kind: 'plan_revision';
			revisionId: string;
	  }
	| {
			id: string;
			kind: 'task_card';
			taskId: string;
	  };

export type TeamSessionSnapshot = {
	phase: TeamSessionPhase;
	/** 原始用户请求（历史团队轮次无消息锚点时的回退定位） */
	originalUserRequest?: string;
	/** 本轮用户消息 id（历史时间线锚定） */
	userMessageId?: string;
	/** 本轮 assistant 终态消息 id（历史时间线锚定） */
	assistantMessageId?: string;
	tasks: Array<{
		id: string;
		expertId: string;
		expertAssignmentKey?: string;
		expertName: string;
		roleType: string;
		description: string;
		status: string;
		dependencies: string[];
		acceptanceCriteria: string[];
		result?: string;
		/** 专家完整输出归档（记录中有才下发；恢复后详情面板重建用） */
		transcript?: string[];
	}>;
	planSummary: string;
	leaderMessage: string;
	reviewSummary: string;
	reviewVerdict: 'approved' | 'revision_needed' | null;
	finalSummary?: string;
	/** 挂起中的计划提案 id（审批挂起期间窗口重载后重建审批卡；无挂起不下发） */
	pendingProposalId?: string;
	/** 预检结论（记录有值才下发） */
	preflightVerdict?: 'ok' | 'needs_clarification';
	/** 预检摘要（记录有值才下发） */
	preflightSummary?: string;
	timelineEntries?: TeamTimelineEntry[];
};

export type TeamTask = {
	id: string;
	expertId: string;
	expertAssignmentKey?: string;
	expertName: string;
	roleType: TeamRoleType;
	description: string;
	status: TeamTaskStatus;
	dependencies: string[];
	acceptanceCriteria?: string[];
	result?: string;
	logs: string[];
};

export type TeamRoleWorkflowState = {
	taskId: string;
	expertId: string;
	expertName: string;
	roleType: TeamRoleType;
	roleKind: 'specialist' | 'reviewer' | 'lead';
	streaming: string;
	streamingThinking: string;
	liveBlocks: LiveAgentBlocksState;
	messages: ChatMessage[];
	lastTurnUsage: TurnTokenUsage | null;
	awaitingReply: boolean;
	lastUpdatedAt: number;
};

export type TeamSessionState = {
	phase: TeamSessionPhase;
	tasks: TeamTask[];
	originalUserRequest: string;
	leaderMessage: string;
	leaderWorkflow: TeamRoleWorkflowState | null;
	planSummary: string;
	finalSummary: string;
	reviewSummary: string;
	reviewVerdict: 'approved' | 'revision_needed' | null;
	preflightSummary: string;
	preflightVerdict: 'ok' | 'needs_clarification' | null;
	planProposal: TeamPlanProposalState | null;
	planRevisions: TeamPlanRevisionState[];
	pendingQuestion: PlanQuestion | null;
	pendingQuestionRequestId: string | null;
	pendingUserInput: AgentUserInputRequest | null;
	selectedTaskId: string | null;
	/** 用户主动关闭中央专家面板后抑制新任务自动选中（新团队会话开始时重置） */
	autoSelectSuppressed?: boolean;
	reviewerTaskId: string | null;
	roleWorkflowByTaskId: Record<string, TeamRoleWorkflowState>;
	timelineEntries: TeamTimelineEntry[];
	updatedAt: number;
};


