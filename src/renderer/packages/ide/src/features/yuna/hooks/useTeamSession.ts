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

function emptySession(): TeamSessionState {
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
		autoSelectSuppressed: false,
		reviewerTaskId: null,
		roleWorkflowByTaskId: {},
		timelineEntries: [],
		updatedAt: Date.now(),
	};
}

const MAX_TASK_LOGS = 50;
const FLUSH_INTERVAL_MS = 250;
/** 稳定空数组：避免无团队轮次时每次渲染产生新引用 */
const EMPTY_TEAM_TURNS: TeamSessionSnapshot[] = [];

function normalizeTeamSummary(raw: string, fallback = ''): string {
	return extractAssistantTextForDisplay(raw, fallback);
}

function normalizeLeaderTimelineText(raw: string): string {
	return extractTeamLeadNarrative(raw) || normalizeTeamSummary(raw);
}

function buildLeaderTimelineEntryId(session: TeamSessionState): string {
	return `team-leader-msg-${session.timelineEntries.length + 1}`;
}

function appendLeaderTimelineEntry(session: TeamSessionState, rawText: string): void {
	const content = normalizeLeaderTimelineText(rawText);
	if (!content) {
		return;
	}
	const lastLeaderEntry = [...session.timelineEntries]
		.reverse()
		.find((entry): entry is Extract<TeamTimelineEntry, { kind: 'leader_message' }> => entry.kind === 'leader_message');
	if (lastLeaderEntry?.content === content) {
		return;
	}
	session.timelineEntries = [
		...session.timelineEntries,
		{
			id: buildLeaderTimelineEntryId(session),
			kind: 'leader_message',
			content,
		},
	];
}

function ensurePlanProposalTimelineEntry(session: TeamSessionState, proposalId: string): void {
	if (session.timelineEntries.some((entry) => entry.kind === 'plan_proposal' && entry.proposalId === proposalId)) {
		return;
	}
	session.timelineEntries = [
		...session.timelineEntries,
		{
			id: `team-plan-proposal-${proposalId}`,
			kind: 'plan_proposal',
			proposalId,
		},
	];
}

function ensurePlanRevisionTimelineEntry(session: TeamSessionState, revisionId: string): void {
	if (session.timelineEntries.some((entry) => entry.kind === 'plan_revision' && entry.revisionId === revisionId)) {
		return;
	}
	session.timelineEntries = [
		...session.timelineEntries,
		{
			id: `team-plan-revision-${revisionId}`,
			kind: 'plan_revision',
			revisionId,
		},
	];
}

function ensureTaskTimelineEntry(session: TeamSessionState, taskId: string): void {
	if (!taskId) {
		return;
	}
	if (session.timelineEntries.some((entry) => entry.kind === 'task_card' && entry.taskId === taskId)) {
		return;
	}
	session.timelineEntries = [
		...session.timelineEntries,
		{
			id: `team-task-card-${taskId}`,
			kind: 'task_card',
			taskId,
		},
	];
}

function clearPendingQuestionState(session: TeamSessionState): void {
	session.pendingQuestion = null;
	session.pendingQuestionRequestId = null;
}

function clearPendingUserInputState(session: TeamSessionState): void {
	session.pendingUserInput = null;
}

function clonePendingUserInput(request: AgentUserInputRequest): AgentUserInputRequest {
	// info 表单模型只读，浅拷贝请求即可避免共享引用被替换
	return { ...request };
}

/** 生成 ask 表单命名字段的问题摘要行 */
function namedQuestionLines(request: AgentUserInputRequest): string[] {
	if (!Array.isArray(request.form?.fields)) {
		return [];
	}
	const questions = fieldQuestions(request.form);
	return request.form.fields
		.filter((field) => field.name)
		.slice(0, 5)
		.map((field) => `- ${questions.get(field) ?? field.name}`);
}

function ensureRoleWorkflow(
	roleWorkflowByTaskId: Record<string, TeamRoleWorkflowState>,
	scope: TeamRoleScope
): TeamRoleWorkflowState {
	const current = roleWorkflowByTaskId[scope.teamTaskId];
	if (current) {
		current.expertId = scope.teamExpertId;
		current.expertName = scope.teamExpertName;
		current.roleType = scope.teamRoleType;
		current.roleKind = scope.teamRoleKind;
		return current;
	}
	const workflow: TeamRoleWorkflowState = {
		taskId: scope.teamTaskId,
		expertId: scope.teamExpertId,
		expertName: scope.teamExpertName,
		roleType: scope.teamRoleType,
		roleKind: scope.teamRoleKind,
		streaming: '',
		streamingThinking: '',
		liveBlocks: createEmptyLiveAgentBlocks(),
		messages: [],
		lastTurnUsage: null,
		awaitingReply: true,
		lastUpdatedAt: Date.now(),
	};
	roleWorkflowByTaskId[scope.teamTaskId] = workflow;
	return workflow;
}

function ensureLeaderWorkflow(
	session: TeamSessionState,
	scope: TeamRoleScope
): TeamRoleWorkflowState {
	const current = session.leaderWorkflow;
	if (current) {
		current.expertId = scope.teamExpertId;
		current.expertName = scope.teamExpertName;
		current.roleType = scope.teamRoleType;
		current.roleKind = 'lead';
		return current;
	}
	const workflow: TeamRoleWorkflowState = {
		taskId: scope.teamTaskId,
		expertId: scope.teamExpertId,
		expertName: scope.teamExpertName,
		roleType: scope.teamRoleType,
		roleKind: 'lead',
		streaming: '',
		streamingThinking: '',
		liveBlocks: createEmptyLiveAgentBlocks(),
		messages: [],
		lastTurnUsage: null,
		awaitingReply: true,
		lastUpdatedAt: Date.now(),
	};
	session.leaderWorkflow = workflow;
	return workflow;
}

function mutateRoleWorkflowPayload(
	session: TeamSessionState,
	payload: ChatStreamPayload,
	scope: TeamRoleScope
): boolean {
	const isLead = scope.teamRoleKind === 'lead';
	const workflow = isLead
		? ensureLeaderWorkflow(session, scope)
		: ensureRoleWorkflow(session.roleWorkflowByTaskId, scope);
	if (!isLead && !session.selectedTaskId && !session.autoSelectSuppressed) {
		session.selectedTaskId = scope.teamTaskId;
	}
	if (scope.teamRoleKind === 'reviewer') {
		session.reviewerTaskId = scope.teamTaskId;
		ensureTaskTimelineEntry(session, scope.teamTaskId);
	}

	switch (payload.type) {
		case 'delta':
			workflow.streaming += payload.text;
			workflow.liveBlocks = applyLiveAgentChatPayload(workflow.liveBlocks, {
				type: 'delta',
				text: payload.text,
			});
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return false;
		case 'team_expert_progress': {
			// info 专家流式增量：优先消费 delta 追加到工作流流式区；无 delta 时作为日志行展示
			const detail = payload.delta ?? payload.message ?? '';
			if (payload.delta) {
				workflow.streaming += payload.delta;
				workflow.liveBlocks = applyLiveAgentChatPayload(workflow.liveBlocks, {
					type: 'delta',
					text: payload.delta,
				});
			} else if (detail) {
				workflow.streaming += `${detail}\n`;
			}
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return false;
		}
		case 'thinking_delta':
			workflow.streamingThinking += payload.text;
			workflow.liveBlocks = applyLiveAgentChatPayload(workflow.liveBlocks, {
				type: 'thinking_delta',
				text: payload.text,
			});
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return false;
		case 'tool_input_delta':
			workflow.liveBlocks = applyLiveAgentChatPayload(workflow.liveBlocks, {
				type: 'tool_input_delta',
				name: payload.name,
				partialJson: payload.partialJson,
				index: payload.index,
			});
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return false;
		case 'tool_progress':
			workflow.liveBlocks = applyLiveAgentChatPayload(workflow.liveBlocks, {
				type: 'tool_progress',
				name: payload.name,
				phase: payload.phase,
				detail: payload.detail,
			});
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return true;
		case 'tool_call':
			workflow.liveBlocks = applyLiveAgentChatPayload(workflow.liveBlocks, {
				type: 'tool_call',
				name: payload.name,
				args: payload.args,
				toolCallId: payload.toolCallId,
			});
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return true;
		case 'tool_result':
			if (payload.name === 'ask_plan_question') {
				clearPendingQuestionState(session);
			}
			if (payload.name === 'ask') {
				clearPendingUserInputState(session);
			}
			workflow.liveBlocks = applyLiveAgentChatPayload(workflow.liveBlocks, {
				type: 'tool_result',
				name: payload.name,
				result: payload.result,
				success: payload.success,
				toolCallId: payload.toolCallId,
			});
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return true;
		case 'tool_render_details':
			workflow.liveBlocks = applyLiveAgentChatPayload(workflow.liveBlocks, {
				type: 'tool_render_details',
				toolCallId: payload.toolCallId,
				...(payload.name ? { name: payload.name } : {}),
				details: payload.details,
			});
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return true;
		case 'done': {
			const leaderNarrative = isLead ? extractTeamLeadNarrative(payload.text) : '';
			const leaderFallback = isLead ? String(payload.text ?? '').trim() : '';
			// info 非 lead 中止路径 done 携带空 text（主进程 scope 收尾补推）：跳过 push 空消息
			// 仅做流式区收尾，避免时间线出现空行噪音
			if (!isLead && !String(payload.text ?? '').trim() && workflow.messages.length > 0) {
				workflow.streaming = '';
				workflow.streamingThinking = '';
				workflow.liveBlocks = createEmptyLiveAgentBlocks();
				workflow.awaitingReply = false;
				workflow.lastUpdatedAt = Date.now();
				return true;
			}
			const nextMessage: ChatMessage = {
				role: 'assistant',
				content: isLead
					? leaderNarrative || session.leaderMessage || leaderFallback
					: payload.text,
			};
			const lastMessage = workflow.messages[workflow.messages.length - 1];
			if (!(lastMessage?.role === nextMessage.role && lastMessage?.content === nextMessage.content)) {
				workflow.messages = [...workflow.messages, nextMessage];
			}
			workflow.streaming = '';
			workflow.streamingThinking = '';
			workflow.liveBlocks = createEmptyLiveAgentBlocks();
			workflow.lastTurnUsage = payload.usage ?? workflow.lastTurnUsage;
			workflow.awaitingReply = false;
			workflow.lastUpdatedAt = Date.now();
			if (isLead) {
				session.leaderMessage = nextMessage.content;
				appendLeaderTimelineEntry(session, nextMessage.content);
			}
			return true;
		}
		case 'error': {
			const nextMessage: ChatMessage = { role: 'assistant', content: `Error: ${payload.message}` };
			const lastMessage = workflow.messages[workflow.messages.length - 1];
			if (!(lastMessage?.role === nextMessage.role && lastMessage?.content === nextMessage.content)) {
				workflow.messages = [...workflow.messages, nextMessage];
			}
			workflow.streaming = '';
			workflow.streamingThinking = '';
			workflow.liveBlocks = createEmptyLiveAgentBlocks();
			workflow.awaitingReply = false;
			workflow.lastUpdatedAt = Date.now();
			if (isLead) {
				session.leaderMessage = nextMessage.content;
				appendLeaderTimelineEntry(session, nextMessage.content);
			}
			return true;
		}
		case 'plan_question_request': {
			const q = payload.question;
			const optionLines = q.options.map((o) => `- ${o.label}`).join('\n');
			const content = `**${q.text}**\n\n${optionLines}`;
			session.pendingQuestion = {
				text: q.text,
				options: q.options.map((o) => ({ ...o })),
				...(q.freeform ? { freeform: true } : {}),
			};
			session.pendingQuestionRequestId = payload.requestId;
			if (!isLead) {
				const nextMessage: ChatMessage = { role: 'assistant', content };
				const lastMessage = workflow.messages[workflow.messages.length - 1];
				if (!(lastMessage?.role === nextMessage.role && lastMessage?.content === nextMessage.content)) {
					workflow.messages = [...workflow.messages, nextMessage];
				}
			}
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return true;
		}
		case 'user_input_request': {
			session.pendingUserInput = clonePendingUserInput(payload.request);
			if (!isLead) {
				const content = [
					`**${payload.request.agentTitle}**`,
					'',
					...namedQuestionLines(payload.request),
				].join('\n');
				const nextMessage: ChatMessage = { role: 'assistant', content };
				const lastMessage = workflow.messages[workflow.messages.length - 1];
				if (!(lastMessage?.role === nextMessage.role && lastMessage?.content === nextMessage.content)) {
					workflow.messages = [...workflow.messages, nextMessage];
				}
			}
			workflow.awaitingReply = true;
			workflow.lastUpdatedAt = Date.now();
			return true;
		}
		default:
			return false;
	}
}

function upsertTask(tasks: TeamTask[], nextTask: TeamTask): TeamTask[] {
	const index = tasks.findIndex((task) => task.id === nextTask.id);
	if (index < 0) {
		return [...tasks, nextTask];
	}
	const copy = [...tasks];
	copy[index] = { ...copy[index]!, ...nextTask };
	return copy;
}

function clampLogs(logs: string[], entry: string): string[] {
	if (!entry) {
		return logs;
	}
	if (logs.length >= MAX_TASK_LOGS) {
		const next = logs.slice(-(MAX_TASK_LOGS - 1));
		next.push(entry);
		return next;
	}
	return [...logs, entry];
}

function snapshotSession(session: TeamSessionState): TeamSessionState {
	const roleWorkflowByTaskId: Record<string, TeamRoleWorkflowState> = {};
	for (const [taskId, workflow] of Object.entries(session.roleWorkflowByTaskId)) {
		roleWorkflowByTaskId[taskId] = {
			...workflow,
			messages: workflow.messages.map((message) => ({ ...message })),
			liveBlocks: {
				blocks: workflow.liveBlocks.blocks.map((block) => ({ ...block })),
			},
		};
	}
	return {
		...session,
		tasks: session.tasks.map((task) => ({ ...task })),
		leaderWorkflow: session.leaderWorkflow
			? {
					...session.leaderWorkflow,
					messages: session.leaderWorkflow.messages.map((message) => ({ ...message })),
					liveBlocks: {
						blocks: session.leaderWorkflow.liveBlocks.blocks.map((block) => ({ ...block })),
					},
				}
			: null,
		planProposal: session.planProposal
			? { ...session.planProposal, tasks: session.planProposal.tasks.map((t) => ({ ...t })) }
			: null,
		planRevisions: session.planRevisions.map((revision) => ({
			...revision,
			tasks: revision.tasks.map((task) => ({ ...task })),
			addedTaskIds: [...revision.addedTaskIds],
			removedTaskIds: [...revision.removedTaskIds],
			keptTaskIds: [...revision.keptTaskIds],
		})),
		pendingQuestion: session.pendingQuestion
			? {
					text: session.pendingQuestion.text,
					options: session.pendingQuestion.options.map((option) => ({ ...option })),
					...(session.pendingQuestion.freeform ? { freeform: true } : {}),
				}
			: null,
		pendingQuestionRequestId: session.pendingQuestionRequestId,
		pendingUserInput: session.pendingUserInput ? clonePendingUserInput(session.pendingUserInput) : null,
		roleWorkflowByTaskId,
		timelineEntries: session.timelineEntries.map((entry) => ({ ...entry })),
	};
}

export function useTeamSession() {
	const i18n = useI18nOptional();
	const [sessionsByThread, setSessionsByThread] = useState<Record<string, TeamSessionState>>({});
	/** 每线程已完成的团队轮次快照（历史时间线混排数据源） */
	const [teamTurnsByThread, setTeamTurnsByThread] = useState<
		Record<string, TeamSessionSnapshot[]>
	>({});

	const sessionsRef = useRef<Record<string, TeamSessionState>>({});
	const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const dirtyThreadsRef = useRef<Set<string>>(new Set());

	const flushDirty = useCallback(() => {
		flushTimerRef.current = null;
		const dirty = dirtyThreadsRef.current;
		if (dirty.size === 0) {
			return;
		}
		const threadIds = [...dirty];
		dirty.clear();
		setSessionsByThread((prev) => {
			const next = { ...prev };
			for (const threadId of threadIds) {
				const live = sessionsRef.current[threadId];
				if (live) {
					next[threadId] = snapshotSession(live);
				} else {
					delete next[threadId];
				}
			}
			return next;
		});
	}, []);

	const scheduleFlush = useCallback(
		(threadId: string, immediate: boolean) => {
			dirtyThreadsRef.current.add(threadId);
			if (immediate) {
				if (flushTimerRef.current) {
					clearTimeout(flushTimerRef.current);
					flushTimerRef.current = null;
				}
				flushDirty();
			} else if (!flushTimerRef.current) {
				flushTimerRef.current = setTimeout(flushDirty, FLUSH_INTERVAL_MS);
			}
		},
		[flushDirty]
	);

	useEffect(() => {
		return () => {
			if (flushTimerRef.current) {
				clearTimeout(flushTimerRef.current);
				flushTimerRef.current = null;
			}
		};
	}, []);

	const applyTeamPayload = useCallback(
		(payload: ChatStreamPayload) => {
			// info 语音回退通知等全局载荷不带 threadId：非团队会话载荷直接忽略
			if (!('threadId' in payload) || !payload.threadId) {
				return;
			}
			const threadId = payload.threadId;

			if (!sessionsRef.current[threadId]) {
				sessionsRef.current[threadId] = emptySession();
			}
			const session = sessionsRef.current[threadId]!;

			if ('teamRoleScope' in payload && payload.teamRoleScope) {
				const needFlush = mutateRoleWorkflowPayload(session, payload, payload.teamRoleScope);
				session.updatedAt = Date.now();
				scheduleFlush(threadId, needFlush);
				return;
			}

			if (!String(payload.type).startsWith('team_')) {
				return;
			}

			let needFlush = true;
			switch (payload.type) {
				case 'team_phase':
					session.phase = payload.phase;
					if (payload.phase === 'delivering' || payload.phase === 'cancelled') {
						clearPendingQuestionState(session);
						clearPendingUserInputState(session);
					}
					break;
				case 'team_task_created': {
					const created: TeamTask = {
						id: payload.task.id,
						expertId: payload.task.expertId,
						expertAssignmentKey: payload.task.expertAssignmentKey,
						expertName: payload.task.expertName,
						roleType: payload.task.roleType,
						description: payload.task.description,
						status: payload.task.status,
						dependencies: payload.task.dependencies ?? [],
						acceptanceCriteria: payload.task.acceptanceCriteria ?? [],
						logs: [],
					};
					session.tasks = upsertTask(session.tasks, created);
					ensureTaskTimelineEntry(session, created.id);
					if (!session.selectedTaskId && !session.autoSelectSuppressed) {
						session.selectedTaskId = created.id;
					}
					break;
				}
				case 'team_expert_started': {
					if (!session.selectedTaskId && !session.autoSelectSuppressed) {
						session.selectedTaskId = payload.taskId;
					}
					const task = session.tasks.find((candidate) => candidate.id === payload.taskId);
					if (task) {
						task.status = 'in_progress';
						task.logs = clampLogs(task.logs, 'Started');
					}
					break;
				}
				case 'team_task_status': {
					// info blocked 观测状态推送（依赖未满足标 blocked，依赖满足后解阻塞）
					const task = session.tasks.find((candidate) => candidate.id === payload.taskId);
					if (task) {
						task.status = payload.status;
					}
					break;
				}
				case 'team_expert_progress': {
					const detail = payload.message ?? payload.delta ?? '';
					const task = session.tasks.find((candidate) => candidate.id === payload.taskId);
					if (task && detail) {
						task.logs = clampLogs(task.logs, detail);
					}
					needFlush = false;
					break;
				}
				case 'team_expert_done': {
					const task = session.tasks.find((candidate) => candidate.id === payload.taskId);
					if (task) {
						const normalizedResult = normalizeTeamSummary(payload.result);
						// info 状态覆盖优先（revision 等终态直达）；缺省按 success 映射
						task.status = payload.status ?? (payload.success ? 'completed' : 'failed');
						task.result = normalizedResult;
						if (normalizedResult) {
							task.logs = clampLogs(task.logs, normalizedResult);
						}
					}
					break;
				}
				case 'team_plan_summary': {
					const normalizedPlanSummary =
						normalizeLeaderTimelineText(payload.summary) || normalizeTeamSummary(payload.summary);
					session.planSummary = normalizedPlanSummary || session.planSummary;
					session.leaderMessage = normalizedPlanSummary || session.leaderMessage;
					appendLeaderTimelineEntry(session, session.leaderMessage);
					break;
				}
				case 'team_review':
					session.reviewVerdict = payload.verdict;
					session.reviewSummary = normalizeTeamSummary(payload.summary);
					if (session.reviewerTaskId) {
						ensureTaskTimelineEntry(session, session.reviewerTaskId);
					}
					break;
				case 'team_lead_final': {
					const normalizedFinal = normalizeLeaderTimelineText(payload.summary) || normalizeTeamSummary(payload.summary);
					if (normalizedFinal) {
						session.finalSummary = normalizedFinal;
						session.leaderMessage = normalizedFinal;
						appendLeaderTimelineEntry(session, normalizedFinal);
					}
					break;
				}
				case 'team_preflight_review':
					session.preflightVerdict = payload.verdict;
					session.preflightSummary = normalizeTeamSummary(payload.summary);
					if (session.reviewerTaskId) {
						ensureTaskTimelineEntry(session, session.reviewerTaskId);
					}
					break;
				case 'team_plan_proposed':
					session.planProposal = {
						proposalId: payload.proposalId,
						summary: extractTeamLeadNarrative(payload.summary) || normalizeTeamSummary(payload.summary),
						tasks: payload.tasks.map((t) => ({
							expert: t.expert,
							expertName: t.expertName,
							roleType: (t.roleType as TeamRoleType) || 'custom',
							task: t.task,
							dependencies: t.dependencies ?? [],
							acceptanceCriteria: t.acceptanceCriteria ?? [],
						})),
						preflightSummary: payload.preflightSummary
							? normalizeTeamSummary(payload.preflightSummary)
							: undefined,
						preflightVerdict: payload.preflightVerdict,
						awaitingApproval: true,
					};
					ensurePlanProposalTimelineEntry(session, payload.proposalId);
					break;
				case 'team_plan_revised': {
					const revision: TeamPlanRevisionState = {
						revisionId: payload.revisionId,
						summary: extractTeamLeadNarrative(payload.summary) || normalizeTeamSummary(payload.summary),
						reason: payload.reason,
						tasks: payload.tasks.map((task) => ({
							id: task.id,
							expertId: task.expertId,
							expert: task.expert,
							expertAssignmentKey: task.expertAssignmentKey,
							expertName: task.expertName,
							roleType: (task.roleType as TeamRoleType) || 'custom',
							task: task.task,
							dependencies: task.dependencies ?? [],
							acceptanceCriteria: task.acceptanceCriteria ?? [],
						})),
						addedTaskIds: [...payload.addedTaskIds],
						removedTaskIds: [...payload.removedTaskIds],
						keptTaskIds: [...payload.keptTaskIds],
					};
					session.planRevisions = [...session.planRevisions, revision];
					ensurePlanRevisionTimelineEntry(session, payload.revisionId);

					const existingById = new Map(session.tasks.map((task) => [task.id, task]));
					const revisedTaskIds = new Set(revision.tasks.map((task) => task.id));
					const settledTasks = session.tasks.filter(
						(task) => !revisedTaskIds.has(task.id) && ['completed', 'failed', 'revision'].includes(task.status)
					);
					const revisedTasks: TeamTask[] = revision.tasks.map((task) => {
						const existing = existingById.get(task.id);
						return {
							id: task.id,
							expertId: task.expertId,
							expertAssignmentKey: task.expertAssignmentKey,
							expertName: task.expertName,
							roleType: task.roleType,
							description: task.task,
							// info 保留 blocked 观测态（IDE 新增）：重建为 pending 会在 syncBlockedStatus
							// 重推前出现一轮状态闪烁；仅 in_progress 延续（执行中被修订保留原状）
							status:
								existing?.status === 'in_progress'
									? 'in_progress'
									: existing?.status === 'blocked'
										? 'blocked'
										: 'pending',
							dependencies: task.dependencies ?? [],
							acceptanceCriteria: task.acceptanceCriteria ?? [],
							result: undefined,
							logs: existing?.logs ?? [],
						};
					});
					session.tasks = [...settledTasks, ...revisedTasks];
					if (
						!session.autoSelectSuppressed &&
						(!session.selectedTaskId || !session.tasks.some((task) => task.id === session.selectedTaskId))
					) {
						session.selectedTaskId = revisedTasks[0]?.id ?? settledTasks[0]?.id ?? null;
					}
					break;
				}
				case 'team_plan_decision':
					if (session.planProposal && session.planProposal.proposalId === payload.proposalId) {
						session.planProposal = {
							...session.planProposal,
							awaitingApproval: false,
							decision: payload.approved ? 'approved' : 'rejected',
						};
					}
					break;
				default:
					return;
			}

			session.updatedAt = Date.now();
			scheduleFlush(threadId, needFlush);
		},
		[scheduleFlush]
	);

	const startTeamSession = useCallback((threadId: string, userRequest: string) => {
		const session = emptySession();
		session.originalUserRequest = userRequest;
		session.updatedAt = Date.now();
		sessionsRef.current[threadId] = session;
		setSessionsByThread((prev) => ({
			...prev,
			[threadId]: snapshotSession(session),
		}));
	}, []);

	const setSelectedTask = useCallback((threadId: string, taskId: string | null) => {
		const session = sessionsRef.current[threadId];
		if (session) {
			session.selectedTaskId = taskId;
			session.updatedAt = Date.now();
		}
		setSessionsByThread((prev) => {
			const current = prev[threadId] ?? emptySession();
			return {
				...prev,
				[threadId]: { ...current, selectedTaskId: taskId, updatedAt: Date.now() },
			};
		});
	}, []);

	/** 关闭中央专家面板：清空选中并抑制后续新任务自动弹出 */
	const dismissTeamTaskPanel = useCallback((threadId: string) => {
		const session = sessionsRef.current[threadId];
		if (session) {
			session.selectedTaskId = null;
			session.autoSelectSuppressed = true;
			session.updatedAt = Date.now();
		}
		setSessionsByThread((prev) => {
			const current = prev[threadId] ?? emptySession();
			return {
				...prev,
				[threadId]: {
					...current,
					selectedTaskId: null,
					autoSelectSuppressed: true,
					updatedAt: Date.now(),
				},
			};
		});
	}, []);

	/** 写入线程全部团队轮次快照（消息加载后调用） */
	const restoreTeamTurns = useCallback(
		(threadId: string, turns: TeamSessionSnapshot[] | null | undefined) => {
			if (!threadId || !Array.isArray(turns)) {
				return;
			}
			setTeamTurnsByThread((prev) => ({ ...prev, [threadId]: turns }));
		},
		[]
	);

	const abortTeamSession = useCallback(
		(threadId: string) => {
			const session = sessionsRef.current[threadId];
			if (!session) {
				return;
			}
			let changed = false;
			for (const task of session.tasks) {
				if (task.status === 'in_progress' || task.status === 'pending') {
					task.status = 'failed';
					if (!task.result) {
						task.result = 'Aborted by user.';
					}
					changed = true;
				}
			}
			for (const workflow of Object.values(session.roleWorkflowByTaskId)) {
				if (workflow.awaitingReply) {
					workflow.awaitingReply = false;
					workflow.streaming = '';
					workflow.streamingThinking = '';
					workflow.liveBlocks = createEmptyLiveAgentBlocks();
					changed = true;
				}
			}
			if (session.leaderWorkflow?.awaitingReply) {
				session.leaderWorkflow.awaitingReply = false;
				session.leaderWorkflow.streaming = '';
				session.leaderWorkflow.streamingThinking = '';
				session.leaderWorkflow.liveBlocks = createEmptyLiveAgentBlocks();
				changed = true;
			}
			if (session.planProposal?.awaitingApproval) {
				session.planProposal = {
					...session.planProposal,
					awaitingApproval: false,
					decision: 'rejected',
				};
				changed = true;
			}
			if (session.pendingQuestion || session.pendingQuestionRequestId) {
				clearPendingQuestionState(session);
				changed = true;
			}
			if (session.pendingUserInput) {
				clearPendingUserInputState(session);
				changed = true;
			}
			if (changed) {
				session.updatedAt = Date.now();
				scheduleFlush(threadId, true);
			}
		},
		[scheduleFlush]
	);

	const markTeamPlanProposalDecided = useCallback(
		(threadId: string, proposalId: string, approved: boolean) => {
			const session = sessionsRef.current[threadId];
			if (!session?.planProposal) return;
			if (session.planProposal.proposalId !== proposalId) return;
			session.planProposal = {
				...session.planProposal,
				awaitingApproval: false,
				decision: approved ? 'approved' : 'rejected',
			};
			session.updatedAt = Date.now();
			scheduleFlush(threadId, true);
		},
		[scheduleFlush]
	);

	const clearPendingQuestion = useCallback(
		(threadId: string) => {
			const session = sessionsRef.current[threadId];
			if (!session) {
				return;
			}
			if (!session.pendingQuestion && !session.pendingQuestionRequestId) {
				return;
			}
			clearPendingQuestionState(session);
			session.updatedAt = Date.now();
			scheduleFlush(threadId, true);
		},
		[scheduleFlush]
	);

	const clearPendingUserInput = useCallback(
		(threadId: string) => {
			const session = sessionsRef.current[threadId];
			if (!session?.pendingUserInput) {
				return;
			}
			clearPendingUserInputState(session);
			session.updatedAt = Date.now();
			scheduleFlush(threadId, true);
		},
		[scheduleFlush]
	);

	const clearTeamSession = useCallback((threadId: string) => {
		if (flushTimerRef.current) {
			clearTimeout(flushTimerRef.current);
			flushTimerRef.current = null;
		}
		dirtyThreadsRef.current.delete(threadId);
		delete sessionsRef.current[threadId];
		setSessionsByThread((prev) => {
			if (!prev[threadId]) {
				return prev;
			}
			const next = { ...prev };
			delete next[threadId];
			return next;
		});
		setTeamTurnsByThread((prev) => {
			if (!prev[threadId]) {
				return prev;
			}
			const next = { ...prev };
			delete next[threadId];
			return next;
		});
	}, []);

	const getTeamSession = useCallback(
		(threadId: string | null): TeamSessionState | null => {
			if (!threadId) {
				return null;
			}
			return sessionsByThread[threadId] ?? null;
		},
		[sessionsByThread]
	);

	/** 读取线程全部团队轮次快照（无记录返回稳定空数组） */
	const getTeamTurns = useCallback(
		(threadId: string | null): TeamSessionSnapshot[] => {
			if (!threadId) {
				return EMPTY_TEAM_TURNS;
			}
			return teamTurnsByThread[threadId] ?? EMPTY_TEAM_TURNS;
		},
		[teamTurnsByThread]
	);

	const restoreTeamSession = useCallback(
		(threadId: string, snapshot: TeamSessionSnapshot) => {
			if (sessionsRef.current[threadId]) {
				return;
			}
			// info 用归档 transcript 重建各专家 workflow（恢复后详情面板完整可见，不再空白）
			const roleWorkflowByTaskId: Record<string, TeamRoleWorkflowState> = {};
			let reviewerTaskId: string | null = null;
			for (const t of snapshot.tasks) {
				if (!Array.isArray(t.transcript) || t.transcript.length === 0) {
					continue;
				}
				const transcriptText = t.transcript
					.map((line) => normalizeTeamSummary(line))
					.filter(Boolean)
					.join('\n\n');
				const roleType = (t.roleType as TeamRoleType) || 'custom';
				const roleKind: 'specialist' | 'reviewer' =
					roleType === 'reviewer' ? 'reviewer' : 'specialist';
				roleWorkflowByTaskId[t.id] = {
					taskId: t.id,
					expertId: t.expertId,
					expertName: t.expertName,
					roleType,
					roleKind,
					streaming: '',
					streamingThinking: '',
					liveBlocks: createEmptyLiveAgentBlocks(),
					messages: transcriptText ? [{ role: 'assistant', content: transcriptText }] : [],
					lastTurnUsage: null,
					awaitingReply: false,
					lastUpdatedAt: Date.now(),
				};
				// info 评审角色回填 reviewerTaskId（评审摘要与 workflow 正确关联）
				if (roleKind === 'reviewer' && reviewerTaskId === null) {
					reviewerTaskId = t.id;
				}
			}
			const session: TeamSessionState = {
				phase: snapshot.phase,
				// info 审批挂起态重建（审批挂起中窗口重载）：phase==='proposing' 且带 pendingProposalId
				// 时重建 planProposal，时间线提案卡重新接上审批卡——否则「等待确认中」无卡可点成死局
				planProposal:
					snapshot.phase === 'proposing' && snapshot.pendingProposalId
						? {
								proposalId: snapshot.pendingProposalId,
								summary: snapshot.planSummary,
								tasks: snapshot.tasks.map((t) => ({
									id: t.id,
									expert: t.expertId,
									expertName: t.expertName,
									roleType: (t.roleType as TeamRoleType) || 'custom',
									task: t.description,
									dependencies: t.dependencies,
									acceptanceCriteria: t.acceptanceCriteria ?? [],
								})),
								preflightSummary: snapshot.preflightSummary || undefined,
								preflightVerdict: snapshot.preflightVerdict ?? undefined,
								awaitingApproval: true,
							}
						: null,
				tasks: snapshot.tasks.map((t) => {
					const normalizedTaskResult = normalizeTeamSummary(t.result ?? '');
					const rawStatus = (t.status as TeamTaskStatus) || 'completed';
					// info 非终态任务收敛：恢复后运行时已不存在，挂起的 pending/in_progress 收敛为 failed 并补说明
					const status: TeamTaskStatus =
						rawStatus === 'pending' || rawStatus === 'in_progress'
							? 'failed'
							: rawStatus;
					const restoredResult =
						normalizedTaskResult ||
						(status === 'failed'
							? i18n?.t('team.restoreInterrupted') ?? '会话恢复后中断，未完成。'
							: '');
					return {
						id: t.id,
						expertId: t.expertId,
						expertAssignmentKey: t.expertAssignmentKey,
						expertName: t.expertName,
						roleType: (t.roleType as TeamRoleType) || 'custom',
						description: t.description,
						status,
						dependencies: t.dependencies,
						acceptanceCriteria: t.acceptanceCriteria ?? [],
						result: restoredResult,
						logs: restoredResult ? [restoredResult] : [],
					};
				}),
				originalUserRequest: snapshot.originalUserRequest ?? '',
				leaderMessage: snapshot.leaderMessage,
				leaderWorkflow: null,
				planSummary: snapshot.planSummary,
				finalSummary: snapshot.finalSummary ?? '',
				reviewSummary: normalizeTeamSummary(snapshot.reviewSummary),
				reviewVerdict: snapshot.reviewVerdict,
				preflightSummary: snapshot.preflightSummary || '',
				preflightVerdict: snapshot.preflightVerdict ?? null,
				planRevisions: [],
				pendingQuestion: null,
				pendingQuestionRequestId: null,
				pendingUserInput: null,
				// info 恢复不自动选中任务：历史线程打开时中央区应保持代码文件（对话在右侧聊天面板），
				// 避免编辑器布局被团队工作流劫持；活动运行中由 payload 回填选中态，点击任务卡可显式选中
				selectedTaskId: null,
				autoSelectSuppressed: false,
				reviewerTaskId,
				roleWorkflowByTaskId,
				timelineEntries: (() => {
					// info 主进程落库条目优先（plan 提案/修订/任务卡），前置补 lead 叙事卡；无落库记录走原 fallback 合成
					const persisted = snapshot.timelineEntries ?? [];
					if (persisted.length > 0) {
						const leaderText = normalizeLeaderTimelineText(snapshot.leaderMessage);
						return [
							...(leaderText
								? [
										{
											id: 'team-leader-msg-restored',
											kind: 'leader_message' as const,
											content: leaderText,
										},
									]
								: []),
							...persisted.map((entry) => ({ ...entry })),
						];
					}
					return [
						...(normalizeLeaderTimelineText(snapshot.leaderMessage)
							? [
									{
										id: 'team-leader-msg-restored',
										kind: 'leader_message' as const,
										content: normalizeLeaderTimelineText(snapshot.leaderMessage),
									},
								]
							: []),
						...snapshot.tasks.map((task) => ({
							id: `team-task-card-${task.id}`,
							kind: 'task_card' as const,
							taskId: task.id,
						})),
					];
				})(),
				updatedAt: Date.now(),
			};
			sessionsRef.current[threadId] = session;
			setSessionsByThread((prev) => ({
				...prev,
				[threadId]: snapshotSession(session),
			}));
		},
		[i18n]
	);

	/**
	 * 恢复进行中团队轮次的专家实时内容（窗口重进 / 切回会话）。
	 * 只回填流式正文/思考/工具块，不改变选中任务（避免劫持编辑器布局）。
	 */
	const restoreTeamLiveTurn = useCallback(
		(threadId: string, liveTurn: LiveTurnSnapshot) => {
			if (liveTurn.roles.length === 0) {
				return;
			}
			if (!sessionsRef.current[threadId]) {
				sessionsRef.current[threadId] = emptySession();
			}
			const session = sessionsRef.current[threadId]!;
			for (const role of liveTurn.roles) {
				const replayed = buildReplayedLiveRole(role);
				const workflow =
					role.scope.teamRoleKind === 'lead'
						? ensureLeaderWorkflow(session, role.scope)
						: ensureRoleWorkflow(session.roleWorkflowByTaskId, role.scope);
				workflow.streaming = replayed.streaming;
				workflow.streamingThinking = replayed.streamingThinking;
				workflow.liveBlocks = replayed.liveBlocks;
				workflow.awaitingReply = true;
				workflow.lastUpdatedAt = liveTurn.updatedAt;
			}
			session.updatedAt = Date.now();
			scheduleFlush(threadId, true);
		},
		[scheduleFlush]
	);

	// info 漂移同步：主进程 team_session_sync 推送（提案挂起时）到达后，仅当本地会话缺失或
	// 挂起提案 id 与主进程不一致（恢复后事件链路漂移、陈旧审批卡）时以主进程快照重建；
	// 一致则忽略（避免运行中会话被快照覆盖实时流式状态）
	const syncTeamSessionIfDrifted = useCallback(
		(threadId: string, snapshot: TeamSessionSnapshot | null | undefined) => {
			if (!snapshot) {
				return;
			}
			const pending = snapshot.pendingProposalId;
			if (!pending) {
				return;
			}
			const local = sessionsRef.current[threadId];
			if (local && local.planProposal?.proposalId === pending) {
				return;
			}
			restoreTeamSession(threadId, snapshot);
		},
		[restoreTeamSession]
	);

	return useMemo(
		() => ({
			sessionsByThread,
			applyTeamPayload,
			startTeamSession,
			setSelectedTask,
			dismissTeamTaskPanel,
			clearTeamSession,
			clearPendingQuestion,
			clearPendingUserInput,
			abortTeamSession,
			getTeamSession,
			getTeamTurns,
			restoreTeamSession,
			restoreTeamTurns,
			restoreTeamLiveTurn,
			syncTeamSessionIfDrifted,
			markTeamPlanProposalDecided,
		}),
		[
			sessionsByThread,
			applyTeamPayload,
			startTeamSession,
			setSelectedTask,
			dismissTeamTaskPanel,
			clearTeamSession,
			clearPendingQuestion,
			clearPendingUserInput,
			abortTeamSession,
			getTeamSession,
			getTeamTurns,
			restoreTeamSession,
			restoreTeamTurns,
			restoreTeamLiveTurn,
			syncTeamSessionIfDrifted,
			markTeamPlanProposalDecided,
		]
	);
}
