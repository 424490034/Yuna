/**
 * liveTurnReplay — 进行中轮次快照重放（窗口重进 / 切回会话）
 *
 * 主进程累积的片段序列以与实时流完全相同的折叠口径重放出正文、思考与工具卡片，
 * 渲染层无需本地流式缓冲即可恢复「正在生成」的完整 UI。
 */
import type {
	LiveTurnFragment,
	LiveTurnRoleSnapshot,
	LiveTurnSnapshot,
} from '../../../../../../../shared/ide/liveTurn';
import {
	applyLiveAgentChatPayload,
	createEmptyLiveAgentBlocks,
	type LiveAgentBlocksState,
} from './liveAgentBlocks';

/** 单域重放结果（主聊天与团队角色共用） */
export interface ReplayedLiveTurnContent {
	/** 已产出正文 */
	streaming: string;
	/** 已产出思考 */
	streamingThinking: string;
	/** 块级状态（工具卡片与交错正文） */
	liveBlocks: LiveAgentBlocksState;
}

/**
 * 按实时流折叠口径重放片段序列。
 * @param fragments 主进程累积的片段序列
 * @returns 块级状态
 */
export function replayLiveTurnFragments(
	fragments: readonly LiveTurnFragment[],
): LiveAgentBlocksState {
	let state = createEmptyLiveAgentBlocks();
	for (const fragment of fragments) {
		state = applyLiveAgentChatPayload(state, fragment);
	}
	return state;
}

/**
 * 重放主聊天内容（正文/思考取快照累计值，块级状态由片段重建）。
 * @param snapshot 进行中轮次快照
 * @returns 可写回渲染态的内容
 */
export function buildReplayedLiveTurn(snapshot: LiveTurnSnapshot): ReplayedLiveTurnContent {
	return {
		streaming: snapshot.text,
		streamingThinking: snapshot.thinking,
		liveBlocks: replayLiveTurnFragments(snapshot.fragments),
	};
}

/**
 * 重放单个团队角色域内容。
 * @param role 角色域快照
 * @returns 可写回专家工作流的内容
 */
export function buildReplayedLiveRole(role: LiveTurnRoleSnapshot): ReplayedLiveTurnContent {
	return {
		streaming: role.text,
		streamingThinking: role.thinking,
		liveBlocks: replayLiveTurnFragments(role.fragments),
	};
}

/**
 * 快照是否含可恢复内容（空快照不得把 UI 劫持为「进行中」）。
 * @param snapshot 进行中轮次快照
 * @returns 是否有内容
 */
export function hasRestorableLiveTurn(snapshot: LiveTurnSnapshot): boolean {
	if (snapshot.text.trim() || snapshot.thinking.trim()) {
		return true;
	}
	if (snapshot.fragments.length > 0) {
		return true;
	}
	return snapshot.roles.some(
		(role) => role.text.trim() !== '' || role.thinking.trim() !== '' || role.fragments.length > 0,
	);
}

/**
 * 判断重放正文是否应覆盖渲染层当前缓冲。
 *
 * 本地缓冲已包含快照正文（切回瞬间仍有增量到达，本地为快照的超集）时保留本地，
 * 避免快照晚到把内容写回旧状态；本地缓冲为空或只有切回后的尾部增量时用快照覆盖。
 *
 * @param current 渲染层当前正文缓冲
 * @param snapshotText 快照正文
 * @returns 是否覆盖
 */
export function shouldApplyReplayedText(current: string, snapshotText: string): boolean {
	if (snapshotText.length === 0) {
		return true;
	}
	if (current.length < snapshotText.length) {
		return true;
	}
	return !current.startsWith(snapshotText);
}
