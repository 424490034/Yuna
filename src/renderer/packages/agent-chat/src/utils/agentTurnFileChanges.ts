import type { FileChangeSummary } from './agentChatSegments';
import {
	findDiffPreviewStats,
	normalizeWorkspaceRelPathForMatch,
	type DiffPreviewStats,
} from './agentFileChangesFromGit';
import { isAsideChatMessage, type ChatMessage } from '../types/threadTypes';

/** 单轮文件改动聚合（折叠条与右侧 ai-changes 面板的数据源） */
export type AgentTurnFileChanges = {
	/** 轮 id：该轮用户消息 id，缺 id 时以消息序号兜底 */
	turnId: string;
	/** 该轮用户输入原文（面板标题） */
	userPrompt: string;
	/** 该轮用户消息在展示列表中的序号 */
	userMessageIndex: number;
	/** 该轮涉及的文件改动（按 path 去重合并） */
	changes: FileChangeSummary[];
	/** 轮级累计新增行数 */
	additions: number;
	/** 轮级累计删除行数 */
	deletions: number;
};

/** git 工作区改动数据包（gitStatusOk / gitChangedPaths / diffPreviews 三元组） */
export type AgentTurnGitPack = {
	gitStatusOk: boolean;
	gitChangedPaths: string[];
	diffPreviews: Record<string, DiffPreviewStats>;
};

/** 按轮审阅改动折叠条显隐参数 */
export type TurnChangesBarVisibilityParams = {
	/** 该轮是否有可展示的改动聚合数据 */
	hasTurnChanges: boolean;
	/** 会话级「审阅改动」开关是否开启 */
	reviewChangesVisible: boolean;
	/** 是否正在等待本轮回复 */
	awaitingReply: boolean;
	/** 是否已渲染独立的 live 助手尾部 */
	hasLiveTail: boolean;
	/** 当前 assistant 消息是否为展示列表最后一条 */
	isLastMessage: boolean;
};

/**
 * 是否渲染按轮「审阅改动」折叠条。
 * 会话级开关关闭时一律不渲染：避免只隐藏了底部汇总卡、消息流里仍留一列改动条；
 * 流式进行中的末条历史消息由 live 尾部承接，其折叠条延后到落定后再出现。
 * @param params 显隐参数
 * @returns 需要渲染时返回 true
 */
export function shouldRenderTurnChangesBar(params: TurnChangesBarVisibilityParams): boolean {
	const { hasTurnChanges, reviewChangesVisible, awaitingReply, hasLiveTail, isLastMessage } = params;
	if (!hasTurnChanges || !reviewChangesVisible) {
		return false;
	}
	return !(awaitingReply && !hasLiveTail && isLastMessage);
}

export type BuildAgentTurnFileChangesOptions = {
	/** 展示用消息列表（旧→新） */
	displayMessages: ChatMessage[];
	/** 单条 assistant 消息的文件改动解析器（调用方注入，便于缓存与测试） */
	extract: (message: ChatMessage) => FileChangeSummary[];
	/** git 工作区数据包 */
	git: AgentTurnGitPack;
	/** main 进程快照持有的可撤销路径（未被任何轮解析认领时附加到最近一轮） */
	snapshotPaths?: ReadonlySet<string>;
	/** 用户手动移除（dismiss）的文件路径集合 */
	dismissedFiles?: ReadonlySet<string>;
};

/** 轮内按 path 合并文件改动：统计累加，diff/startLine 取首次出现值 */
function mergeTurnChanges(list: FileChangeSummary[][]): FileChangeSummary[] {
	const map = new Map<string, FileChangeSummary>();
	for (const changes of list) {
		for (const change of changes) {
			const existing = map.get(change.path);
			if (!existing) {
				map.set(change.path, { ...change });
				continue;
			}
			existing.additions += change.additions;
			existing.deletions += change.deletions;
			if (!existing.diff && change.diff) existing.diff = change.diff;
			if (!existing.startLine && change.startLine) existing.startLine = change.startLine;
		}
	}
	return Array.from(map.values());
}

/**
 * 按轮聚合文件改动。
 *
 * 分组：以真实用户消息（非 aside）为界，其后所有 assistant 消息归入同一轮。
 * git 归因：git 可用时文件以工作区改动为准——同一文件多轮出现时，最近一轮持有
 * git 累计统计（diff 为工作区全量，无法精确回溯每轮增量），早期轮保留解析统计。
 * 快照兜底：未被任何轮解析认领的 snapshotPaths（如历史轮消息被压缩）附加到最近一轮。
 */
export function buildAgentTurnFileChanges(
	options: BuildAgentTurnFileChangesOptions
): AgentTurnFileChanges[] {
	const { displayMessages, extract, git, snapshotPaths, dismissedFiles } = options;
	const dismissed = dismissedFiles ?? new Set<string>();

	// 第一步：分组并解析各轮文件改动（统计为解析口径）
	type DraftTurn = {
		turnId: string;
		userPrompt: string;
		userMessageIndex: number;
		changes: FileChangeSummary[];
	};
	const drafts: DraftTurn[] = [];
	let current: DraftTurn | null = null;
	displayMessages.forEach((message, index) => {
		if (message.role === 'user') {
			if (isAsideChatMessage(message)) {
				return;
			}
			current = {
				turnId: message.id ?? `turn-${index}`,
				userPrompt: message.content,
				userMessageIndex: index,
				changes: [],
			};
			drafts.push(current);
			return;
		}
		if (!current) {
			return;
		}
		const parsed = extract(message).filter((change) => !dismissed.has(change.path));
		if (parsed.length > 0) {
			current.changes.push(...parsed);
		}
	});

	// 轮内按 path 合并，并过滤掉完全无改动的轮
	const mergedDrafts = drafts
		.map((draft) => ({ ...draft, changes: mergeTurnChanges([draft.changes]) }))
		.filter((draft) => draft.changes.length > 0);

	// 第二步：git 归因（新→旧遍历，最近一轮持有 git 累计统计）
	const gitSet = git.gitStatusOk
		? new Set(git.gitChangedPaths.map(normalizeWorkspaceRelPathForMatch))
		: new Set<string>();
	const claimedByGit = new Set<string>();
	for (let i = mergedDrafts.length - 1; i >= 0; i--) {
		const draft = mergedDrafts[i]!;
		draft.changes = draft.changes.flatMap((change) => {
			const normalized = normalizeWorkspaceRelPathForMatch(change.path);
			if (gitSet.size > 0 && !gitSet.has(normalized)) {
				// git 可用但文件已不在工作区改动中：视为已被用户处理，从面板移除（与旧面板口径一致）
				return [];
			}
			const stats = gitSet.size > 0 && !claimedByGit.has(normalized)
				? findDiffPreviewStats(git.diffPreviews, change.path)
				: undefined;
			if (stats) {
				claimedByGit.add(normalized);
			}
			return [
				stats
					? { ...change, additions: stats.additions, deletions: stats.deletions }
					: change,
			];
		});
	}

	// 第三步：快照路径兜底附加到最近一轮（仅 git 可用时携带统计，否则保持 0/0）
	if (snapshotPaths && snapshotPaths.size > 0 && mergedDrafts.length > 0) {
		const known = new Set<string>();
		for (const draft of mergedDrafts) {
			for (const change of draft.changes) {
				known.add(normalizeWorkspaceRelPathForMatch(change.path));
			}
		}
		const latest = mergedDrafts[mergedDrafts.length - 1]!;
		const appended: FileChangeSummary[] = [];
		for (const relPath of snapshotPaths) {
			if (!relPath || dismissed.has(relPath)) {
				continue;
			}
			if (known.has(normalizeWorkspaceRelPathForMatch(relPath))) {
				continue;
			}
			const stats = git.gitStatusOk ? findDiffPreviewStats(git.diffPreviews, relPath) : undefined;
			appended.push({
				path: relPath,
				additions: stats?.additions ?? 0,
				deletions: stats?.deletions ?? 0,
			});
		}
		if (appended.length > 0) {
			latest.changes = [...latest.changes, ...appended];
		}
	}

	// 第四步：汇总轮级统计，丢弃聚合后无改动的轮
	return mergedDrafts
		.map((draft) => ({
			turnId: draft.turnId,
			userPrompt: draft.userPrompt,
			userMessageIndex: draft.userMessageIndex,
			changes: draft.changes,
			additions: draft.changes.reduce((sum, change) => sum + change.additions, 0),
			deletions: draft.changes.reduce((sum, change) => sum + change.deletions, 0),
		}))
		.filter((turn) => turn.changes.length > 0);
}
