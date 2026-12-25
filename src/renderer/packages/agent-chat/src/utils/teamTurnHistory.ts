/**
 * @file 团队轮次历史混排工具
 * info 把主进程持久化的团队轮次快照还原为会话形状，并按消息锚点分配到对话历史中的位置。
 */
import type {
	TeamSessionSnapshot,
	TeamSessionState,
	TeamTask,
	TeamTaskStatus,
} from '../hooks/teamSessionTypes';
import type { TeamRoleType } from '../types/agentSettingsTypes';
import type { ChatMessage } from '../types/threadTypes';
import { extractAssistantTextForDisplay } from './agentStructuredMessage';
import { extractTeamLeadNarrative } from './teamWorkflowText';

/** 历史轮次锚点分组（无锚点轮次落到 trailing，保持旧行为追加在末尾） */
export type TeamTurnAnchors = {
	/** 用户消息 id → 轮次快照（插在该用户消息之后） */
	afterUserMessageId: Map<string, TeamSessionSnapshot>;
	/** assistant 消息 id → 轮次快照（插在该 assistant 消息之前） */
	beforeAssistantMessageId: Map<string, TeamSessionSnapshot>;
	/** 无锚点轮次（按时间顺序追加在历史末尾） */
	trailing: TeamSessionSnapshot[];
};

/** 空锚点集合 */
export function createEmptyTeamTurnAnchors(): TeamTurnAnchors {
	return {
		afterUserMessageId: new Map(),
		beforeAssistantMessageId: new Map(),
		trailing: [],
	};
}

/** 归一化团队叙事文本（与恢复链路同口径） */
function normalizeLeaderText(raw: string): string {
	return extractTeamLeadNarrative(raw) || String(raw ?? '').trim();
}

/** 快照任务状态归一化：挂起态收敛为失败（历史轮次运行时已不存在） */
function normalizeTaskStatus(rawStatus: string): TeamTaskStatus {
	const status = (rawStatus as TeamTaskStatus) || 'completed';
	return status === 'pending' || status === 'in_progress' ? 'failed' : status;
}

/**
 * 把团队轮次快照还原为渲染会话形状（历史卡片只读：不重建审批提案）
 * @param snapshot 主进程下发的团队轮次快照
 * @returns 供时间线构建复用的会话状态
 */
export function buildTeamSessionFromSnapshot(
	snapshot: TeamSessionSnapshot
): TeamSessionState {
	const tasks: TeamTask[] = snapshot.tasks.map((task) => {
		const status = normalizeTaskStatus(task.status);
		const result = extractAssistantTextForDisplay(task.result ?? '');
		return {
			id: task.id,
			expertId: task.expertId,
			expertAssignmentKey: task.expertAssignmentKey,
			expertName: task.expertName,
			roleType: (task.roleType as TeamRoleType) || 'custom',
			description: task.description,
			status,
			dependencies: task.dependencies,
			acceptanceCriteria: task.acceptanceCriteria ?? [],
			result,
			logs: result ? [result] : [],
		};
	});
	const leaderText = normalizeLeaderText(snapshot.leaderMessage);
	const persistedTimeline = snapshot.timelineEntries ?? [];
	return {
		phase: snapshot.phase,
		tasks,
		originalUserRequest: snapshot.originalUserRequest ?? '',
		leaderMessage: snapshot.leaderMessage,
		leaderWorkflow: null,
		planSummary: snapshot.planSummary,
		finalSummary: snapshot.finalSummary ?? '',
		reviewSummary: extractAssistantTextForDisplay(snapshot.reviewSummary),
		reviewVerdict: snapshot.reviewVerdict,
		preflightSummary: snapshot.preflightSummary || '',
		preflightVerdict: snapshot.preflightVerdict ?? null,
		planProposal: null,
		planRevisions: [],
		pendingQuestion: null,
		pendingQuestionRequestId: null,
		pendingUserInput: null,
		selectedTaskId: null,
		autoSelectSuppressed: true,
		reviewerTaskId: null,
		roleWorkflowByTaskId: {},
		timelineEntries: [
			...(leaderText
				? [
						{
							id: 'team-leader-msg-restored',
							kind: 'leader_message' as const,
							content: leaderText,
						},
					]
				: []),
			...persistedTimeline.map((entry) => ({ ...entry })),
		],
		updatedAt: 0,
	};
}

/**
 * 按消息锚点分配团队轮次
 * @param turns 线程全部团队轮次快照（时间升序）
 * @param messages 当前展示消息
 * @param options.skipLast 跳过最后一轮（team 模式由实时/恢复会话渲染，避免重复）
 * @returns 锚点分组
 */
export function buildTeamTurnAnchors(
	turns: readonly TeamSessionSnapshot[],
	messages: readonly ChatMessage[],
	options?: { skipLast?: boolean }
): TeamTurnAnchors {
	const anchors = createEmptyTeamTurnAnchors();
	const candidates = options?.skipLast ? turns.slice(0, -1) : turns;
	if (candidates.length === 0 || messages.length === 0) {
		return anchors;
	}
	const userIds = new Set<string>();
	const assistantIds = new Set<string>();
	const lastUserIndexByContent = new Map<string, number>();
	messages.forEach((message, index) => {
		if (message.id) {
			if (message.role === 'user') {
				userIds.add(message.id);
			} else {
				assistantIds.add(message.id);
			}
		}
		if (message.role === 'user') {
			lastUserIndexByContent.set(message.content.trim(), index);
		}
	});
	const usedUserIds = new Set<string>();
	for (const turn of candidates) {
		if (turn.userMessageId && userIds.has(turn.userMessageId) && !usedUserIds.has(turn.userMessageId)) {
			usedUserIds.add(turn.userMessageId);
			anchors.afterUserMessageId.set(turn.userMessageId, turn);
			continue;
		}
		if (turn.assistantMessageId && assistantIds.has(turn.assistantMessageId)) {
			anchors.beforeAssistantMessageId.set(turn.assistantMessageId, turn);
			continue;
		}
		// info 旧记录/消息 id 缺失：按原始请求文本匹配最后一条同内容用户消息
		const request = (turn.originalUserRequest ?? '').trim();
		const matchedIndex = request ? lastUserIndexByContent.get(request) : undefined;
		if (matchedIndex !== undefined) {
			const matchedMessage = messages[matchedIndex];
			if (matchedMessage?.id && !usedUserIds.has(matchedMessage.id)) {
				usedUserIds.add(matchedMessage.id);
				anchors.afterUserMessageId.set(matchedMessage.id, turn);
				continue;
			}
		}
		// info 仍无法定位：按时间顺序追加到历史末尾（旧记录兜底，不丢内容）
		anchors.trailing.push(turn);
	}
	return anchors;
}
